#!/usr/bin/env python3
"""Localiza os imóveis de um estado usando o CNEFE 2022 do IBGE.

O CNEFE (Cadastro Nacional de Endereços para Fins Estatísticos) traz a
coordenada de cada endereço visitado no Censo 2022. Este programa casa o
endereço de cada imóvel da lista da Caixa com o CNEFE, nesta ordem:

  numero          rua encontrada e número exato
  lote            quadra e lote encontrados (na rua ou no bairro)
  quadra          quadra encontrada na rua: ponto central da quadra
  numero_proximo  rua encontrada, número mais próximo na mesma rua
  logradouro      rua encontrada, ponto central do trecho no bairro
  bairro          só o bairro foi encontrado
  municipio       só o município

Nome de rua repetido na mesma cidade ("Rua 4", "Rua A") só vale com o bairro
junto: sem o bairro, o imóvel desce para o nível seguinte em vez de cair na
rua errada.

Uso:
  geocodificar.py --uf GO --lista dados/caixa/atual/GO.csv --cnefe ARQUIVO.csv \
                  --municipios geo/municipios-br.json --saida PASTA

Precisa de duckdb e rapidfuzz.
"""

import argparse
import collections
import csv
import json
import pathlib
import re
import sys
import unicodedata

import duckdb
from rapidfuzz import fuzz, process

ABREV = {
    "R": "RUA", "AV": "AVENIDA", "AVN": "AVENIDA", "AVE": "AVENIDA",
    "EST": "ESTRADA", "ESTR": "ESTRADA", "ETR": "ESTRADA",
    "TV": "TRAVESSA", "TRAV": "TRAVESSA", "TRV": "TRAVESSA",
    "PCA": "PRACA", "PC": "PRACA", "ROD": "RODOVIA", "AL": "ALAMEDA",
    "LGO": "LARGO", "LG": "LARGO", "BC": "BECO", "LAD": "LADEIRA",
    "DR": "DOUTOR", "DRA": "DOUTORA", "PROF": "PROFESSOR", "PROFA": "PROFESSORA",
    "CEL": "CORONEL", "CAP": "CAPITAO", "GEN": "GENERAL", "MAL": "MARECHAL",
    "MAR": "MARECHAL", "ALM": "ALMIRANTE", "ENG": "ENGENHEIRO", "PRES": "PRESIDENTE",
    "GOV": "GOVERNADOR", "SEN": "SENADOR", "DEP": "DEPUTADO", "VER": "VEREADOR",
    "PE": "PADRE", "STA": "SANTA", "STO": "SANTO", "DES": "DESEMBARGADOR",
    "MIN": "MINISTRO", "BRIG": "BRIGADEIRO", "TEN": "TENENTE", "SGT": "SARGENTO",
    "SARG": "SARGENTO", "MAJ": "MAJOR", "CMTE": "COMANDANTE", "COMTE": "COMANDANTE",
    "VISC": "VISCONDE", "BAR": "BARAO", "PREF": "PREFEITO", "JORN": "JORNALISTA",
    "NSA": "NOSSA", "SRA": "SENHORA", "SR": "SENHOR", "JR": "JUNIOR",
    "CONS": "CONSELHEIRO", "EMB": "EMBAIXADOR", "MONS": "MONSENHOR", "FREI": "FREI",
    # comuns em nome de bairro
    "JD": "JARDIM", "JARD": "JARDIM", "PQ": "PARQUE", "PQE": "PARQUE", "VL": "VILA",
    "CJ": "CONJUNTO", "CONJ": "CONJUNTO", "RES": "RESIDENCIAL", "RESID": "RESIDENCIAL",
    "LOT": "LOTEAMENTO", "LOTEAM": "LOTEAMENTO", "ST": "SETOR", "SET": "SETOR",
    "CHAC": "CHACARA", "CH": "CHACARA", "COND": "CONDOMINIO", "HAB": "HABITACIONAL",
    "NUC": "NUCLEO", "DIST": "DISTRITO", "IND": "INDUSTRIAL", "BRO": "BAIRRO",
}
NUMEROS = {
    "UM": "1", "DOIS": "2", "TRES": "3", "QUATRO": "4", "CINCO": "5", "SEIS": "6",
    "SETE": "7", "OITO": "8", "NOVE": "9", "DEZ": "10", "ONZE": "11", "DOZE": "12",
    "TREZE": "13", "QUATORZE": "14", "CATORZE": "14", "QUINZE": "15",
    "DEZESSEIS": "16", "DEZESSETE": "17", "DEZOITO": "18", "DEZENOVE": "19",
    "VINTE": "20", "TRINTA": "30", "QUARENTA": "40", "CINQUENTA": "50",
}
TIPOS = {
    "RUA", "AVENIDA", "ESTRADA", "TRAVESSA", "PRACA", "RODOVIA", "ALAMEDA", "VIA",
    "CAMINHO", "LARGO", "BECO", "VILA", "LADEIRA", "SERVIDAO", "ACESSO", "VARIANTE",
    "BOULEVARD", "TRAVESSAO", "VIELA", "PASSAGEM", "PARQUE", "RAMAL", "PASSARELA",
    "LINHA", "CORREDOR", "ESCADARIA", "MARGINAL", "CALCADAO", "RUELA", "VEREDA",
}
PARTICULAS = {"DE", "DA", "DO", "DAS", "DOS", "E"}

# Nomes de cidade que a Caixa escreve de um jeito e o IBGE de outro.
APELIDOS = {
    ("RJ", "PARATI"): "PARATY",
    ("RJ", "TRAJANO DE MORAIS"): "TRAJANO DE MORAES",
    ("RN", "ASSU"): "ACU",
    ("PA", "SANTA ISABEL DO PARA"): "SANTA IZABEL DO PARA",
    # povoado que a Caixa lista como cidade; o bairro do anúncio (Rendeiras) é de Caruaru
    ("PE", "TERRA VERMELHA"): "CARUARU",
}
BRASILIA = "5300108"     # no DF a Caixa lista regiões administrativas; o IBGE só tem Brasília

RE_ENDERECO = re.compile(
    r"^(.*?),\s*N[\.º°o]?\s*(?:([0-9]+)(?:\s*-\s*([0-9]{1,3})\b)?[A-Z]?|S\s*/?\s*N|-)(?![0-9A-Z])", re.IGNORECASE)
# Quadra e lote escritos no endereço. Marca sozinha ("Q", "L") só vale com número depois.
RE_QUADRA = re.compile(r"\b(?:QUADRA|QUAD|QDRA|QDA|QD)(?:[\s\.\-:]+|(?=\d))([A-Z]{0,4}[\s\-]?\d{1,4}[A-Z]?|[A-Z]{1,2})(?![A-Z0-9])"
                       r"|\bQ(?:[\s\.\-:]+|(?=\d))(\d{1,4}[A-Z]?)(?![A-Z0-9])")
RE_LOTE = re.compile(r"\b(?:LOTES|LOTE|LTS|LT)(?:[\s\.\-:]+|(?=\d))([A-Z]{0,2}[\s\-]?\d{1,4}(?:\s?-\s?[A-Z]|[A-Z])?|[A-Z]{1,2})(?![A-Z0-9])"
                     r"|\bL(?:[\s\.\-:]+|(?=\d))(\d{1,4}[A-Z]?)(?![A-Z0-9])")
NAO_E_QUADRA = {"DE", "DA", "DO", "E", "EM", "NO", "NA", "SN", "S", "N", "A", "O"}
RE_QL_NA_RUA = re.compile(r"\b(?:QUADRA|QUAD|QDRA|QDA|QD|Q|LOTES|LOTE|LTS|LT|L)[\s\.\-:]*\d+[A-Z]?\b")

PERTO = 0.003         # graus: até uns 330 m, é o mesmo lugar
PERTO_DO_BAIRRO = 0.02   # uns 2 km do centro do bairro do imóvel
ESP_LOTE = 0.002      # espalhamento máximo de um grupo que vale como "lote"
ESP_QUADRA = 0.004    # idem para "quadra"


def sem_acento(s):
    return "".join(c for c in unicodedata.normalize("NFD", s)
                   if unicodedata.category(c) != "Mn")


def normalizar(texto):
    """Maiúsculas, sem acento, sem pontuação, abreviações e números por extenso."""
    s = re.sub(r"[^A-Z0-9 ]", " ", sem_acento((texto or "").upper()))
    partes = []
    for t in s.split():
        t = ABREV.get(t, t)
        t = NUMEROS.get(t, t)
        if t.isdigit():
            t = str(int(t))                    # "RUA 04" e "RUA 4" são a mesma rua
        partes.append(t)
    return " ".join(partes)


def nucleo(nome_normalizado):
    """Nome sem o tipo (RUA, AVENIDA...) e sem partículas, para comparar."""
    toks = nome_normalizado.split()
    while toks and toks[0] in TIPOS:
        toks = toks[1:]
    toks = [t for t in toks if t not in PARTICULAS]
    return " ".join(toks)


def chave_ql(valor):
    """'B-05' -> 'B5', '21-A' -> '21A', '03' -> '3'. A mesma regra roda em SQL no CNEFE."""
    s = re.sub(r"[^0-9A-Z]", "", sem_acento((valor or "").upper()))
    return re.sub(r"(^|[A-Z])0+([0-9])", r"\1\2", s)


SQL_QL = ("nullif(regexp_replace(regexp_replace(upper(coalesce({e}, '')), '[^0-9A-Z]', '', 'g'), "
          "'(^|[A-Z])0+([0-9])', '\\1\\2', 'g'), '')")


def quadra_e_lote(endereco):
    """Tira a quadra e o lote de 'RUA 4, N. SN, QD B-05, LT 03' -> ('B5', '3')."""
    s = re.sub(r"N[º°]\s*", " ", sem_acento((endereco or "").upper()))
    q = l = ""
    for m in RE_QUADRA.finditer(s):
        v = chave_ql(m.group(1) or m.group(2))
        if v and v not in NAO_E_QUADRA:
            q = v
            break
    for m in RE_LOTE.finditer(s):
        v = chave_ql(m.group(1) or m.group(2))
        if v and v not in NAO_E_QUADRA:
            l = v
            break
    return q, l


def partir_endereco(endereco, cidade=""):
    """'RUA X, N. 459, Apto 304' -> ('RUA X', 459). Sem número -> (rua, None)."""
    m = RE_ENDERECO.match(endereco)
    if not m:
        return endereco.split(",")[0].strip(), None
    rua, num, resto = m.group(1), m.group(2), m.group(3)
    n = int(num) if num else 0
    if num and resto and cidade == "BAURU":
        n = int(num + resto.zfill(2))        # em Bauru, "3-25" é quarteirão 3, número 25
    return rua.strip(), (n if n > 0 else None)


def nomes_da_rua(rua_bruta):
    """Formas de procurar a rua: o nome principal e os que vêm entre parênteses
    ('RUA X (ANTIGA RUA D)'), sem pedaços que não são do nome."""
    s = sem_acento((rua_bruta or "").upper())
    extras = [re.sub(r"^\s*(ANTIGA|ANTIGO|ANT|ATUAL|EX)\b\.?", " ", p) for p in re.findall(r"\(([^)]*)\)", s)]
    principal = re.sub(r"\([^)]*\)?", " ", s)
    formas = []
    for i_forma, bruto in enumerate([principal] + extras):
        t = re.split(r"\b(?:ESQUINA|ESQ)\b", bruto)[0]
        limpo = RE_QL_NA_RUA.sub(" ", t)
        n = normalizar(limpo if len(limpo.split()) >= 2 else t)
        if i_forma and len(n.split()) < 2:        # entre parênteses, só vale o que parece nome de rua
            continue
        if n and n not in formas:
            formas.append(n)
        # 'CONDOMINIO TAL RUA ASAFE' -> também tenta a partir de 'RUA ASAFE'
        toks = n.split()
        for i in range(1, len(toks) - 1):
            if toks[i] in ("RUA", "AVENIDA", "TRAVESSA", "ALAMEDA", "ESTRADA"):
                resto = " ".join(toks[i:])
                if resto not in formas:
                    formas.append(resto)
                break
    return formas


def achar_coluna(colunas, *pedacos):
    for c in colunas:
        if all(p in c.upper() for p in pedacos):
            return c
    return None


def escolher(cands, bairro, extra="", limite=None, centro=None):
    """Entre os candidatos (um por bairro do CNEFE), fica com o do bairro do imóvel.
    Sem bairro igual, só aceita se não houver dúvida de lugar."""
    if limite is not None:
        cands = [c for c in cands if c["esp"] <= limite]
    if not cands:
        return None
    mesmos = [c for c in cands if c["loc"] and c["loc"] in (bairro, extra)]
    if mesmos:
        return max(mesmos, key=lambda c: c["n"])
    if len(cands) == 1:
        return cands[0]
    if (max(c["la"] for c in cands) - min(c["la"] for c in cands) <= PERTO
            and max(c["lo"] for c in cands) - min(c["lo"] for c in cands) <= PERTO):
        return max(cands, key=lambda c: c["n"])
    for alvo in (bairro, extra):
        if alvo:
            achou = process.extractOne(alvo, [c["loc"] for c in cands], scorer=fuzz.token_set_ratio, score_cutoff=90)
            if achou:
                return max((c for c in cands if c["loc"] == achou[0]), key=lambda c: c["n"])
    if centro:
        def longe(c):
            return max(abs(c["la"] - centro[0]), abs(c["lo"] - centro[1]))
        ordem = sorted(cands, key=longe)
        if longe(ordem[0]) <= PERTO_DO_BAIRRO and longe(ordem[1]) > 2 * longe(ordem[0]):
            return ordem[0]
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--uf", required=True)
    ap.add_argument("--lista", required=True)
    ap.add_argument("--cnefe", required=True)
    ap.add_argument("--municipios", required=True)
    ap.add_argument("--saida", required=True)
    args = ap.parse_args()

    uf = args.uf.upper()
    saida = pathlib.Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)

    # ---------- lista da Caixa
    municipios = [m for m in json.loads(pathlib.Path(args.municipios).read_text(encoding="utf-8"))
                  if m.get("uf", uf) == uf]
    cod_por_nome = {normalizar(m["nome"]): m["codigo"] for m in municipios}
    with open(args.lista, encoding="utf-8", newline="") as f:
        imoveis = list(csv.DictReader(f))
    sem_municipio = collections.Counter()
    for im in imoveis:
        nome = normalizar(im["cidade"])
        nome = APELIDOS.get((uf, nome), nome)
        im["_ra"] = ""
        if uf == "DF":
            im["_mun"] = BRASILIA
            im["_ra"] = "" if nome == "BRASILIA" else nome
        else:
            im["_mun"] = cod_por_nome.get(nome)
            if im["_mun"] is None:
                achou = process.extractOne(nome, list(cod_por_nome), scorer=fuzz.ratio, score_cutoff=88)
                if achou:
                    im["_mun"] = cod_por_nome[achou[0]]
                else:
                    sem_municipio[im["cidade"]] += 1
        rua, num = partir_endereco(im["endereco"], normalizar(im["cidade"]))
        im["_formas"] = nomes_da_rua(rua)
        im["_num"] = num
        im["_bairro"] = normalizar(re.sub(r"\(.*?\)", " ", im["bairro"]))
        im["_q"], im["_l"] = quadra_e_lote(im["endereco"])
    codigos = sorted({im["_mun"] for im in imoveis if im["_mun"]})
    print(f"[{uf}] imóveis: {len(imoveis)}; municípios: {len(codigos)}; cidades sem código: {dict(sem_municipio)}; "
          f"com número: {sum(1 for im in imoveis if im['_num'])}; com quadra: {sum(1 for im in imoveis if im['_q'])}; "
          f"com lote: {sum(1 for im in imoveis if im['_l'])}", flush=True)

    # ---------- CNEFE (só os municípios da lista)
    con = duckdb.connect()
    con.execute("PRAGMA threads=4")
    descricao = con.execute(
        f"DESCRIBE SELECT * FROM read_csv('{args.cnefe}', delim=';', header=true, all_varchar=true, sample_size=2000)"
    ).fetchall()
    colunas = [d[0] for d in descricao]
    c_mun = achar_coluna(colunas, "COD_MUNICIPIO")
    c_cep = achar_coluna(colunas, "CEP")
    c_loc = achar_coluna(colunas, "LOCALIDADE")
    c_tipo = achar_coluna(colunas, "TIPO_SEGLOGR")
    c_tit = achar_coluna(colunas, "TITULO_SEGLOGR")
    c_nome = achar_coluna(colunas, "NOM_SEGLOGR")
    c_num = achar_coluna(colunas, "NUM_ENDERECO")
    c_lat = achar_coluna(colunas, "LATITUDE")
    c_lon = achar_coluna(colunas, "LONGITUDE")
    c_esp = achar_coluna(colunas, "COD_ESPECIE")
    c_setor = achar_coluna(colunas, "COD_SETOR")
    faltando = [n for n, c in [("municipio", c_mun), ("tipo", c_tipo), ("nome", c_nome),
                               ("numero", c_num), ("lat", c_lat), ("lon", c_lon)] if c is None]
    if faltando:
        print("ERRO: colunas não encontradas no CNEFE:", faltando, colunas)
        sys.exit(1)
    pares = []
    for i in range(1, 9):
        n, v = achar_coluna(colunas, f"NOM_COMP_ELEM{i}"), achar_coluna(colunas, f"VAL_COMP_ELEM{i}")
        if n and v:
            pares.append((n, v))

    def col(c, padrao="''"):
        return f'"{c}"' if c else padrao

    def complemento(prefixo, siglas):
        if not pares:
            return "NULL"
        casos = []
        for n, v in pares:
            e = f'upper(trim(coalesce("{n}", \'\')))'
            casos.append(f"WHEN {e} LIKE '{prefixo}%' OR {e} IN ({', '.join(repr(s) for s in siglas)}) THEN \"{v}\"")
        return SQL_QL.format(e="CASE " + " ".join(casos) + " END")

    lista_mun = ", ".join(f"'{c}'" for c in codigos) or "''"
    con.execute(f"""
        CREATE TABLE cnefe AS
        SELECT {col(c_mun)} AS mun,
               {col(c_cep)} AS cep,
               upper(trim(coalesce({col(c_loc)}, ''))) AS loc,
               upper(trim(concat_ws(' ', nullif(trim({col(c_tipo)}), ''),
                                         nullif(trim({col(c_tit)}), ''),
                                         nullif(trim({col(c_nome)}), '')))) AS logr,
               try_cast({col(c_num)} AS INTEGER) AS num,
               try_cast(replace({col(c_lat)}, ',', '.') AS DOUBLE) AS lat,
               try_cast(replace({col(c_lon)}, ',', '.') AS DOUBLE) AS lon,
               {col(c_esp)} AS especie,
               {col(c_setor)} AS setor,
               {complemento('QUADRA', ['QD', 'Q', 'QDA'])} AS q,
               {complemento('LOTE', ['LT', 'L'])} AS l
        FROM read_csv('{args.cnefe}', delim=';', header=true, all_varchar=true, ignore_errors=true)
        WHERE {col(c_mun)} IN ({lista_mun})
    """)
    con.execute("DELETE FROM cnefe WHERE lat IS NULL OR lon IS NULL OR lat = 0 OR lon = 0")
    total, com_q, com_l = con.execute("SELECT count(*), count(q), count(l) FROM cnefe").fetchone()
    print(f"[{uf}] endereços do CNEFE nos municípios da lista: {total}; com quadra: {com_q}; com lote: {com_l}", flush=True)
    if pares:
        n1 = pares[0][0]
        print(f"[{uf}] complementos mais comuns:", con.execute(
            f"SELECT upper(trim(\"{n1}\")), count(*) FROM read_csv('{args.cnefe}', delim=';', header=true, "
            f"all_varchar=true, ignore_errors=true) WHERE \"{n1}\" IS NOT NULL AND trim(\"{n1}\") <> '' "
            "GROUP BY 1 ORDER BY 2 DESC LIMIT 12").fetchall(), flush=True)

    ESP = "greatest(max(lat) - min(lat), max(lon) - min(lon))"
    ruas = con.execute("""
        SELECT mun, logr, count(*) AS n, median(lat), median(lon), mode(loc), mode(cep)
        FROM cnefe WHERE logr <> '' GROUP BY 1, 2
    """).fetchall()
    bairros = con.execute("""
        SELECT mun, loc, count(*) AS n, median(lat), median(lon)
        FROM cnefe WHERE loc <> '' GROUP BY 1, 2
    """).fetchall()
    centros = dict((m, (la, lo)) for m, la, lo in con.execute(
        "SELECT mun, median(lat), median(lon) FROM cnefe GROUP BY 1").fetchall())
    print(f"[{uf}] ruas distintas: {len(ruas)}; bairros distintos: {len(bairros)}", flush=True)

    # índices por município
    por_nome = collections.defaultdict(dict)      # mun -> nome normalizado -> rua (a mais numerosa)
    por_nucleo = collections.defaultdict(lambda: collections.defaultdict(list))
    for mun, logr, n, la, lo, loc, cep in ruas:
        nn = normalizar(logr)
        r = {"bruto": logr, "norm": nn, "nucleo": nucleo(nn), "n": n, "lat": la, "lon": lo,
             "loc": normalizar(loc or ""), "cep": cep}
        atual = por_nome[mun].get(nn)
        if atual is None or n > atual["n"]:
            por_nome[mun][nn] = r
        if r["nucleo"]:
            por_nucleo[mun][r["nucleo"]].append(r)
    bairro_idx = collections.defaultdict(dict)                              # mun -> bairro normalizado -> (n, lat, lon)
    bairro_bruto = collections.defaultdict(lambda: collections.defaultdict(set))   # mun -> normalizado -> formas brutas
    for mun, loc, n, la, lo in bairros:
        nb = normalizar(loc)
        bairro_bruto[mun][nb].add(loc)
        atual = bairro_idx[mun].get(nb)
        if atual is None or n > atual[0]:
            bairro_idx[mun][nb] = (n, la, lo)

    # ---------- casar ruas
    cache = {}

    def casar_exato(mun, rua, bairro):
        if rua in por_nome[mun]:
            return (por_nome[mun][rua], 100, "exata")
        nuc = nucleo(rua)
        if nuc and nuc in por_nucleo[mun]:
            cands = por_nucleo[mun][nuc]
            mesmos = [c for c in cands if c["loc"] == bairro]
            return (max(mesmos or cands, key=lambda c: c["n"]), 97, "sem_tipo")
        return None

    def casar_parecido(mun, rua, bairro):
        nuc = nucleo(rua)
        if not nuc or len(nuc) < 5:
            return None
        nomes = list(por_nucleo[mun].keys())
        if len(rua) >= 38:                        # nome cortado pela Caixa: aceita prefixo longo
            pref = [k for k in nomes if k.startswith(nuc[:30])]
            if pref:
                cands = [c for k in pref for c in por_nucleo[mun][k]]
                return (max(cands, key=lambda c: c["n"]), 93, "prefixo")
        achados = process.extract(nuc, nomes, scorer=fuzz.ratio, score_cutoff=86, limit=5)
        achados += process.extract(nuc, nomes, scorer=fuzz.token_sort_ratio, score_cutoff=95, limit=5)
        melhor = None
        for nome, nota, _ in achados:
            for c in por_nucleo[mun][nome]:
                mesmo_bairro = c["loc"] == bairro
                # Nome parecido só vale sozinho se for muito parecido;
                # abaixo disso, precisa estar no mesmo bairro.
                if nota < 91 and not mesmo_bairro:
                    continue
                chave_ord = (nota + (4 if mesmo_bairro else 0), c["n"])
                if melhor is None or chave_ord > melhor[0]:
                    melhor = (chave_ord, c, nota)
        return (melhor[1], melhor[2], "aproximada") if melhor else None

    def casar_rua(mun, formas, bairro):
        chave = (mun, tuple(formas), bairro)
        if chave in cache:
            return cache[chave]
        res = None
        if mun in por_nome:
            for rua in formas:
                res = casar_exato(mun, rua, bairro)
                if res:
                    break
            if res is None:
                for rua in formas:
                    res = casar_parecido(mun, rua, bairro)
                    if res:
                        break
        cache[chave] = res
        return res

    for im in imoveis:
        im["_casada"] = casar_rua(im["_mun"], im["_formas"], im["_bairro"]) if im["_mun"] else None

    usadas = sorted({(im["_mun"], im["_casada"][0]["bruto"]) for im in imoveis if im["_casada"]})
    print(f"[{uf}] ruas casadas: {len(usadas)}", flush=True)
    con.execute("CREATE TABLE usadas (mun VARCHAR, logr VARCHAR)")
    if usadas:
        con.executemany("INSERT INTO usadas VALUES (?, ?)", usadas)

    def cand(loc, la, lo, n, esp, **mais):
        d = {"loc": normalizar(loc or ""), "la": la, "lo": lo, "n": n, "esp": esp or 0.0}
        d.update(mais)
        return d

    # números de cada rua, separados por bairro (para não misturar ruas de mesmo nome)
    numeros = collections.defaultdict(lambda: collections.defaultdict(list))
    for mun, logr, loc, num, la, lo, n, dom, cep, setor, esp in con.execute(f"""
        SELECT c.mun, c.logr, c.loc, c.num, median(c.lat), median(c.lon), count(*),
               count(*) FILTER (WHERE c.especie = '1'), mode(c.cep), mode(c.setor), {ESP}
        FROM cnefe c JOIN usadas u ON c.mun = u.mun AND c.logr = u.logr
        WHERE c.num IS NOT NULL AND c.num > 0
        GROUP BY 1, 2, 3, 4
    """).fetchall():
        numeros[(mun, logr)][num].append(cand(loc, la, lo, n, esp, dom=dom, cep=cep, setor=setor, bruto=loc))
    por_trecho = collections.defaultdict(dict)
    for mun, logr, loc, la, lo, n, cep in con.execute("""
        SELECT c.mun, c.logr, c.loc, median(c.lat), median(c.lon), count(*), mode(c.cep)
        FROM cnefe c JOIN usadas u ON c.mun = u.mun AND c.logr = u.logr
        GROUP BY 1, 2, 3
    """).fetchall():
        por_trecho[(mun, logr)][normalizar(loc or "")] = (la, lo, n, cep)

    # Rua de nome repetido: vários números iguais em lugares distantes.
    repetida = set()
    for chave_rua, nums in numeros.items():
        longe = 0
        for cs in nums.values():
            if len(cs) > 1 and (max(c["la"] for c in cs) - min(c["la"] for c in cs) > PERTO
                                or max(c["lo"] for c in cs) - min(c["lo"] for c in cs) > PERTO):
                longe += 1
        if longe >= 3 and longe >= 0.1 * len(nums):
            repetida.add(chave_rua)
    print(f"[{uf}] ruas de nome repetido na mesma cidade: {len(repetida)} de {len(numeros)}", flush=True)

    # quadra e lote na rua casada
    lote_rua = collections.defaultdict(list)      # (mun, logr, q, l) -> candidatos por bairro
    quadra_rua = collections.defaultdict(list)    # (mun, logr, q)
    so_lote_rua = collections.defaultdict(list)   # (mun, logr, l), para endereço sem quadra
    for mun, logr, loc, q, l, la, lo, n, esp in con.execute(f"""
        SELECT c.mun, c.logr, c.loc, c.q, c.l, median(c.lat), median(c.lon), count(*), {ESP}
        FROM cnefe c JOIN usadas u ON c.mun = u.mun AND c.logr = u.logr
        WHERE c.q IS NOT NULL OR c.l IS NOT NULL
        GROUP BY 1, 2, 3, 4, 5
    """).fetchall():
        if q and l:
            lote_rua[(mun, logr, q, l)].append(cand(loc, la, lo, n, esp))
        if l:
            so_lote_rua[(mun, logr, l)].append(cand(loc, la, lo, n, esp))
    for mun, logr, loc, q, la, lo, n, esp in con.execute(f"""
        SELECT c.mun, c.logr, c.loc, c.q, median(c.lat), median(c.lon), count(*), {ESP}
        FROM cnefe c JOIN usadas u ON c.mun = u.mun AND c.logr = u.logr
        WHERE c.q IS NOT NULL
        GROUP BY 1, 2, 3, 4
    """).fetchall():
        quadra_rua[(mun, logr, q)].append(cand(loc, la, lo, n, esp))

    # quadra e lote no bairro (quando a rua não ajuda)
    def bairro_do_cnefe(im):
        mun = im["_mun"]
        if not mun or mun not in bairro_idx:
            return None
        for alvo in (im["_bairro"], im["_ra"]):
            if alvo and alvo in bairro_idx[mun]:
                return alvo
        for alvo in (im["_bairro"], im["_ra"]):
            if alvo:
                achou = process.extractOne(alvo, list(bairro_idx[mun]), scorer=fuzz.ratio, score_cutoff=88)
                if achou:
                    return achou[0]
        return None

    cache_bairro = {}
    for im in imoveis:
        ch = (im["_mun"], im["_bairro"], im["_ra"])
        if ch not in cache_bairro:
            cache_bairro[ch] = bairro_do_cnefe(im)
        im["_bairro_cnefe"] = cache_bairro[ch]

    quer = sorted({(im["_mun"], b) for im in imoveis if im["_q"] and im["_bairro_cnefe"]
                   for b in bairro_bruto[im["_mun"]][im["_bairro_cnefe"]]})
    con.execute("CREATE TABLE bq (mun VARCHAR, loc VARCHAR)")
    if quer:
        con.executemany("INSERT INTO bq VALUES (?, ?)", quer)
    lote_bairro = collections.defaultdict(list)     # (mun, bairro normalizado, q, l)
    quadra_bairro = collections.defaultdict(list)   # (mun, bairro normalizado, q)
    for mun, loc, q, l, la, lo, n, esp in con.execute(f"""
        SELECT c.mun, c.loc, c.q, c.l, median(c.lat), median(c.lon), count(*), {ESP}
        FROM cnefe c JOIN bq b ON c.mun = b.mun AND c.loc = b.loc
        WHERE c.q IS NOT NULL AND c.l IS NOT NULL
        GROUP BY 1, 2, 3, 4
    """).fetchall():
        lote_bairro[(mun, normalizar(loc), q, l)].append(cand(loc, la, lo, n, esp))
    for mun, loc, q, la, lo, n, esp in con.execute(f"""
        SELECT c.mun, c.loc, c.q, median(c.lat), median(c.lon), count(*), {ESP}
        FROM cnefe c JOIN bq b ON c.mun = b.mun AND c.loc = b.loc
        WHERE c.q IS NOT NULL
        GROUP BY 1, 2, 3
    """).fetchall():
        quadra_bairro[(mun, normalizar(loc), q)].append(cand(loc, la, lo, n, esp))
    print(f"[{uf}] quadra e lote: {len(lote_rua)} lotes e {len(quadra_rua)} quadras nas ruas casadas; "
          f"{len(lote_bairro)} lotes e {len(quadra_bairro)} quadras nos bairros", flush=True)

    # ---------- coordenada de cada imóvel
    campos = ["numero_imovel", "lat", "lon", "precisao", "logradouro_cnefe", "bairro_cnefe",
              "numero_usado", "diferenca_numero", "cep", "setor", "enderecos_no_numero",
              "domicilios_no_numero", "nota_rua", "como_casou"]
    linhas = []
    contagem = collections.Counter()
    como = collections.Counter()
    for im in imoveis:
        out = dict.fromkeys(campos, "")
        out["numero_imovel"] = im["numero_imovel"]
        mun, casada = im["_mun"], im["_casada"]
        bairro, ra, q, l, num = im["_bairro"], im["_ra"], im["_q"], im["_l"], im["_num"]
        centro = None
        if mun and im["_bairro_cnefe"]:
            centro = bairro_idx[mun][im["_bairro_cnefe"]][1:]

        def ficar(c, precisao, jeito):
            out.update(lat=c["la"], lon=c["lo"], precisao=precisao, bairro_cnefe=c.get("bruto") or c["loc"],
                       enderecos_no_numero=c["n"])
            como[jeito] += 1

        if casada:
            rua, nota, jeito_rua = casada
            chave = (mun, rua["bruto"])
            out.update(logradouro_cnefe=rua["bruto"], nota_rua=nota, como_casou=jeito_rua, cep=rua["cep"] or "")
            nums = numeros.get(chave, {})
            # 1. número exato
            if num and num in nums:
                c = escolher(nums[num], bairro, ra, centro=centro)
                if c:
                    ficar(c, "numero", "numero")
                    out.update(numero_usado=num, diferenca_numero=0, cep=c["cep"] or out["cep"],
                               setor=c["setor"] or "", domicilios_no_numero=c["dom"])
            # 2. quadra e lote na rua
            if not out["precisao"] and l:
                cs = lote_rua.get((mun, rua["bruto"], q, l)) if q else so_lote_rua.get((mun, rua["bruto"], l))
                c = escolher(cs or [], bairro, ra, ESP_LOTE, centro)
                if c:
                    ficar(c, "lote", "lote_na_rua")
            # 3. quadra e lote no bairro
            if not out["precisao"] and q and l and im["_bairro_cnefe"]:
                c = escolher(lote_bairro.get((mun, im["_bairro_cnefe"], q, l), []), bairro, ra, ESP_LOTE)
                if c:
                    ficar(c, "lote", "lote_no_bairro")
            # 4. quadra na rua
            if not out["precisao"] and q:
                c = escolher(quadra_rua.get((mun, rua["bruto"], q), []), bairro, ra, ESP_QUADRA, centro)
                if c:
                    ficar(c, "quadra", "quadra_na_rua")
            # 5. número mais próximo (em rua de nome repetido, só dentro do bairro)
            if not out["precisao"] and num and nums:
                no_bairro = [k for k, cs in nums.items() if any(c["loc"] and c["loc"] in (bairro, ra) for c in cs)]
                fonte = no_bairro or ([] if chave in repetida else list(nums))
                if fonte:
                    mesma_paridade = [k for k in fonte if k % 2 == num % 2] or fonte
                    perto = min(mesma_paridade, key=lambda k: abs(k - num))
                    if abs(perto - num) <= 300:
                        c = escolher(nums[perto], bairro, ra, centro=centro)
                        if c:
                            ficar(c, "numero_proximo", "numero_proximo")
                            out.update(numero_usado=perto, diferenca_numero=abs(perto - num),
                                       cep=c["cep"] or out["cep"], setor=c["setor"] or "",
                                       domicilios_no_numero=c["dom"])
            # 6. quadra no bairro
            if not out["precisao"] and q and im["_bairro_cnefe"]:
                c = escolher(quadra_bairro.get((mun, im["_bairro_cnefe"], q), []), bairro, ra, ESP_QUADRA)
                if c:
                    ficar(c, "quadra", "quadra_no_bairro")
            # 7. a rua: o trecho dela no bairro; a rua inteira só se o nome não se repete
            if not out["precisao"]:
                trechos_rua = por_trecho.get(chave, {})
                alvo = next((b for b in (bairro, ra, im["_bairro_cnefe"]) if b and b in trechos_rua), None)
                if alvo:
                    la, lo, n, cep = trechos_rua[alvo]
                    out.update(lat=la, lon=lo, precisao="logradouro", cep=cep or out["cep"], bairro_cnefe=alvo)
                    como["trecho_no_bairro"] += 1
                elif centro and trechos_rua:
                    # o bairro do imóvel não está entre os trechos da rua: vale o trecho mais perto dele
                    nome, t = min(trechos_rua.items(),
                                  key=lambda kv: max(abs(kv[1][0] - centro[0]), abs(kv[1][1] - centro[1])))
                    if max(abs(t[0] - centro[0]), abs(t[1] - centro[1])) <= PERTO_DO_BAIRRO:
                        out.update(lat=t[0], lon=t[1], precisao="logradouro", cep=t[3] or out["cep"], bairro_cnefe=nome)
                        como["trecho_perto_do_bairro"] += 1
                elif chave not in repetida:
                    out.update(lat=rua["lat"], lon=rua["lon"], precisao="logradouro", bairro_cnefe=rua["loc"])
                    como["rua_inteira"] += 1
        else:
            # rua não encontrada: quadra e lote no bairro ainda podem resolver
            if q and l and im["_bairro_cnefe"]:
                c = escolher(lote_bairro.get((mun, im["_bairro_cnefe"], q, l), []), bairro, ra, ESP_LOTE)
                if c:
                    ficar(c, "lote", "lote_no_bairro")
                    out["como_casou"] = "sem_rua"
            if not out["precisao"] and q and im["_bairro_cnefe"]:
                c = escolher(quadra_bairro.get((mun, im["_bairro_cnefe"], q), []), bairro, ra, ESP_QUADRA)
                if c:
                    ficar(c, "quadra", "quadra_no_bairro")
                    out["como_casou"] = "sem_rua"
        if not out["precisao"] and mun:
            b = bairro_idx[mun].get(im["_bairro_cnefe"]) if im["_bairro_cnefe"] else None
            if b:
                out.update(lat=b[1], lon=b[2], precisao="bairro", bairro_cnefe=im["_bairro_cnefe"])
            elif mun in centros:
                out.update(lat=centros[mun][0], lon=centros[mun][1], precisao="municipio")
        if not out["precisao"]:
            out["precisao"] = "nao_localizado"
        if out["lat"] != "":
            out["lat"] = round(out["lat"], 6)
            out["lon"] = round(out["lon"], 6)
        contagem[out["precisao"]] += 1
        linhas.append(out)

    with open(saida / f"{uf}_coordenadas.csv", "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=campos, lineterminator="\n")
        w.writeheader()
        w.writerows(linhas)

    relatorio = {"uf": uf, "imoveis": len(imoveis), "precisao": dict(contagem), "como": dict(como),
                 "enderecos_cnefe": total, "ruas_cnefe": len(ruas), "ruas_repetidas": len(repetida),
                 "cidades_sem_codigo": dict(sem_municipio)}
    (saida / f"{uf}_relatorio.json").write_text(json.dumps(relatorio, ensure_ascii=False, indent=2) + "\n",
                                                encoding="utf-8")
    print(json.dumps(relatorio, ensure_ascii=False), flush=True)

    # amostra para conferência manual
    print(f"[{uf}] --- amostra de imóveis que ficaram no bairro, na cidade ou sem lugar:")
    vistos = 0
    for im, out in zip(imoveis, linhas):
        if out["precisao"] in ("bairro", "municipio", "nao_localizado"):
            print("  ", out["precisao"], "|", im["cidade"], "|", im["bairro"], "|", im["endereco"][:80],
                  "| rua:", out["logradouro_cnefe"] or "-")
            vistos += 1
            if vistos >= 25:
                break
    print(f"[{uf}] --- amostra de ruas casadas por aproximação:")
    vistos = 0
    for im, out in zip(imoveis, linhas):
        if out["como_casou"] in ("aproximada", "prefixo"):
            print("  ", out["nota_rua"], "|", im["_formas"][0] if im["_formas"] else "", "=>", out["logradouro_cnefe"])
            vistos += 1
            if vistos >= 15:
                break
    print(f"[{uf}] --- amostra de quadra e lote:")
    vistos = 0
    for im, out in zip(imoveis, linhas):
        if out["precisao"] in ("lote", "quadra"):
            print("  ", out["precisao"], "|", im["cidade"], "|", im["bairro"], "|", im["endereco"][:70],
                  "=>", out["logradouro_cnefe"] or "-", "|", out["bairro_cnefe"], "|", out["lat"], out["lon"])
            vistos += 1
            if vistos >= 12:
                break


if __name__ == "__main__":
    main()
