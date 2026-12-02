#!/usr/bin/env python3
"""Localiza os imóveis de um estado usando o CNEFE 2022 do IBGE.

O CNEFE (Cadastro Nacional de Endereços para Fins Estatísticos) traz a
coordenada de cada endereço visitado no Censo 2022. Este programa casa o
endereço de cada imóvel da lista da Caixa com o CNEFE, nesta ordem:

  numero          rua encontrada e número exato
  numero_proximo  rua encontrada, número mais próximo na mesma rua
  logradouro      rua encontrada, ponto central do trecho no bairro
  bairro          só o bairro foi encontrado
  municipio       só o município

Uso:
  geocodificar.py --lista dados/caixa/atual/RJ.csv --cnefe ARQUIVO.csv \
                  --municipios geo/municipios-rj.json --saida PASTA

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
}
PARTICULAS = {"DE", "DA", "DO", "DAS", "DOS", "E"}

RE_ENDERECO = re.compile(r"^(.*?),\s*N[\.º°o]?\s*(?:([0-9]+)[A-Z]?|S\s*/?\s*N)\b", re.IGNORECASE)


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
        partes.append(t)
    return " ".join(partes)


def nucleo(nome_normalizado):
    """Nome sem o tipo (RUA, AVENIDA...) e sem partículas, para comparar."""
    toks = nome_normalizado.split()
    while toks and toks[0] in TIPOS:
        toks = toks[1:]
    toks = [t for t in toks if t not in PARTICULAS]
    return " ".join(toks)


def partir_endereco(endereco):
    """'RUA X, N. 459, Apto 304' -> ('RUA X', 459). Sem número -> (rua, None)."""
    m = RE_ENDERECO.match(endereco)
    if m:
        rua, num = m.group(1), m.group(2)
        return rua.strip(), (int(num) if num and int(num) > 0 else None)
    return endereco.split(",")[0].strip(), None


def achar_coluna(colunas, *pedacos):
    for c in colunas:
        if all(p in c.upper() for p in pedacos):
            return c
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lista", required=True)
    ap.add_argument("--cnefe", required=True)
    ap.add_argument("--municipios", required=True)
    ap.add_argument("--saida", required=True)
    args = ap.parse_args()

    saida = pathlib.Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)

    # ---------- lista da Caixa
    municipios = json.loads(pathlib.Path(args.municipios).read_text(encoding="utf-8"))
    cod_por_nome = {normalizar(m["nome"]): m["codigo"] for m in municipios}
    apelidos = {"PARATI": "PARATY", "TRAJANO DE MORAIS": "TRAJANO DE MORAES"}
    with open(args.lista, encoding="utf-8", newline="") as f:
        imoveis = list(csv.DictReader(f))
    sem_municipio = collections.Counter()
    for im in imoveis:
        nome = normalizar(im["cidade"])
        nome = apelidos.get(nome, nome)
        im["_mun"] = cod_por_nome.get(nome)
        if im["_mun"] is None:
            achou = process.extractOne(nome, list(cod_por_nome), scorer=fuzz.ratio, score_cutoff=88)
            if achou:
                im["_mun"] = cod_por_nome[achou[0]]
            else:
                sem_municipio[im["cidade"]] += 1
        rua, num = partir_endereco(im["endereco"])
        im["_rua"] = normalizar(rua)
        im["_nucleo"] = nucleo(im["_rua"])
        im["_num"] = num
        im["_bairro"] = normalizar(re.sub(r"\(.*?\)", " ", im["bairro"]))
    print(f"imóveis: {len(imoveis)}; cidades sem código: {dict(sem_municipio)}", flush=True)

    # ---------- CNEFE
    con = duckdb.connect()
    con.execute("PRAGMA threads=4")
    descricao = con.execute(
        f"DESCRIBE SELECT * FROM read_csv('{args.cnefe}', delim=';', header=true, all_varchar=true, sample_size=2000)"
    ).fetchall()
    colunas = [d[0] for d in descricao]
    print("colunas do CNEFE:", colunas, flush=True)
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
        print("ERRO: colunas não encontradas no CNEFE:", faltando)
        sys.exit(1)

    def col(c, padrao="''"):
        return f'"{c}"' if c else padrao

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
               {col(c_setor)} AS setor
        FROM read_csv('{args.cnefe}', delim=';', header=true, all_varchar=true, ignore_errors=true)
    """)
    con.execute("DELETE FROM cnefe WHERE lat IS NULL OR lon IS NULL OR lat = 0 OR lon = 0")
    total = con.execute("SELECT count(*) FROM cnefe").fetchone()[0]
    print(f"endereços do CNEFE com coordenada: {total}", flush=True)
    print("amostra:", con.execute("SELECT * FROM cnefe LIMIT 3").fetchall(), flush=True)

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
    print(f"ruas distintas: {len(ruas)}; bairros distintos: {len(bairros)}", flush=True)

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
    bairro_idx = collections.defaultdict(dict)
    for mun, loc, n, la, lo in bairros:
        nb = normalizar(loc)
        atual = bairro_idx[mun].get(nb)
        if atual is None or n > atual[0]:
            bairro_idx[mun][nb] = (n, la, lo)

    # ---------- casar ruas
    cache = {}

    def casar_rua(mun, rua, nuc, bairro):
        chave = (mun, rua, bairro)
        if chave in cache:
            return cache[chave]
        res = None
        if mun in por_nome:
            if rua in por_nome[mun]:
                res = (por_nome[mun][rua], 100, "exata")
            elif nuc and nuc in por_nucleo[mun]:
                cands = por_nucleo[mun][nuc]
                mesmos = [c for c in cands if c["loc"] == bairro]
                res = (max(mesmos or cands, key=lambda c: c["n"]), 97, "sem_tipo")
            elif nuc and len(nuc) >= 5:
                nomes = list(por_nucleo[mun].keys())
                # nome cortado pela Caixa: aceita prefixo longo
                if len(rua) >= 38:
                    pref = [k for k in nomes if k.startswith(nuc[:30])]
                    if pref:
                        cands = [c for k in pref for c in por_nucleo[mun][k]]
                        res = (max(cands, key=lambda c: c["n"]), 93, "prefixo")
                if res is None:
                    achados = process.extract(nuc, nomes, scorer=fuzz.ratio, score_cutoff=86, limit=5)
                    achados += process.extract(nuc, nomes, scorer=fuzz.token_sort_ratio,
                                               score_cutoff=95, limit=5)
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
                    if melhor:
                        res = (melhor[1], melhor[2], "aproximada")
        cache[chave] = res
        return res

    for im in imoveis:
        im["_casada"] = casar_rua(im["_mun"], im["_rua"], im["_nucleo"], im["_bairro"]) if im["_mun"] else None

    usadas = sorted({(im["_mun"], im["_casada"][0]["bruto"]) for im in imoveis if im["_casada"]})
    print(f"ruas casadas: {len(usadas)}", flush=True)
    con.execute("CREATE TABLE usadas (mun VARCHAR, logr VARCHAR)")
    con.executemany("INSERT INTO usadas VALUES (?, ?)", usadas)
    pontos = con.execute("""
        SELECT c.mun, c.logr, c.num, median(c.lat), median(c.lon), count(*) AS n,
               count(*) FILTER (WHERE c.especie = '1') AS domicilios, mode(c.cep), mode(c.setor), mode(c.loc)
        FROM cnefe c JOIN usadas u ON c.mun = u.mun AND c.logr = u.logr
        WHERE c.num IS NOT NULL AND c.num > 0
        GROUP BY 1, 2, 3
    """).fetchall()
    trechos = con.execute("""
        SELECT c.mun, c.logr, c.loc, median(c.lat), median(c.lon), count(*), mode(c.cep)
        FROM cnefe c JOIN usadas u ON c.mun = u.mun AND c.logr = u.logr
        GROUP BY 1, 2, 3
    """).fetchall()
    por_numero = collections.defaultdict(dict)
    for mun, logr, num, la, lo, n, dom, cep, setor, loc in pontos:
        por_numero[(mun, logr)][num] = (la, lo, n, dom, cep, setor, loc)
    por_trecho = collections.defaultdict(dict)
    for mun, logr, loc, la, lo, n, cep in trechos:
        por_trecho[(mun, logr)][normalizar(loc or "")] = (la, lo, n, cep)

    # ---------- coordenada de cada imóvel
    campos = ["numero_imovel", "lat", "lon", "precisao", "logradouro_cnefe", "bairro_cnefe",
              "numero_usado", "diferenca_numero", "cep", "setor", "enderecos_no_numero",
              "domicilios_no_numero", "nota_rua", "como_casou"]
    linhas = []
    contagem = collections.Counter()
    for im in imoveis:
        out = dict.fromkeys(campos, "")
        out["numero_imovel"] = im["numero_imovel"]
        mun, casada = im["_mun"], im["_casada"]
        if casada:
            rua, nota, como = casada
            chave = (mun, rua["bruto"])
            out.update(logradouro_cnefe=rua["bruto"], nota_rua=nota, como_casou=como, cep=rua["cep"] or "")
            numeros = por_numero.get(chave, {})
            num = im["_num"]
            escolhido = None
            if num and num in numeros:
                escolhido, prec, dif = num, "numero", 0
            elif num and numeros:
                mesma_paridade = [k for k in numeros if k % 2 == num % 2] or list(numeros)
                perto = min(mesma_paridade, key=lambda k: abs(k - num))
                if abs(perto - num) <= 300:
                    escolhido, prec, dif = perto, "numero_proximo", abs(perto - num)
            if escolhido is not None:
                la, lo, n, dom, cep, setor, loc = numeros[escolhido]
                out.update(lat=la, lon=lo, precisao=prec, numero_usado=escolhido, diferenca_numero=dif,
                           cep=cep or out["cep"], setor=setor or "", enderecos_no_numero=n,
                           domicilios_no_numero=dom, bairro_cnefe=loc or "")
            else:
                trechos_rua = por_trecho.get(chave, {})
                if im["_bairro"] in trechos_rua:
                    la, lo, n, cep = trechos_rua[im["_bairro"]]
                    out.update(cep=cep or out["cep"], bairro_cnefe=im["_bairro"])
                else:
                    la, lo = rua["lat"], rua["lon"]
                    out.update(bairro_cnefe=rua["loc"])
                out.update(lat=la, lon=lo, precisao="logradouro")
        if not out["precisao"] and mun:
            b = bairro_idx[mun].get(im["_bairro"])
            if b is None and im["_bairro"] and bairro_idx[mun]:
                achou = process.extractOne(im["_bairro"], list(bairro_idx[mun]), scorer=fuzz.ratio,
                                           score_cutoff=88)
                if achou:
                    b = bairro_idx[mun][achou[0]]
            if b:
                out.update(lat=b[1], lon=b[2], precisao="bairro")
            elif mun in centros:
                out.update(lat=centros[mun][0], lon=centros[mun][1], precisao="municipio")
        if not out["precisao"]:
            out["precisao"] = "nao_localizado"
        if out["lat"] != "":
            out["lat"] = round(out["lat"], 6)
            out["lon"] = round(out["lon"], 6)
        contagem[out["precisao"]] += 1
        linhas.append(out)

    with open(saida / "RJ_coordenadas.csv", "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=campos, lineterminator="\n")
        w.writeheader()
        w.writerows(linhas)

    relatorio = {"imoveis": len(imoveis), "precisao": dict(contagem),
                 "enderecos_cnefe": total, "ruas_cnefe": len(ruas),
                 "cidades_sem_codigo": dict(sem_municipio)}
    (saida / "relatorio_geo.json").write_text(json.dumps(relatorio, ensure_ascii=False, indent=2) + "\n",
                                               encoding="utf-8")
    print(json.dumps(relatorio, ensure_ascii=False, indent=2))

    # amostra para conferência manual
    print("--- amostra de imóveis não casados por número:")
    vistos = 0
    for im, out in zip(imoveis, linhas):
        if out["precisao"] in ("bairro", "municipio", "nao_localizado"):
            print("  ", out["precisao"], "|", im["cidade"], "|", im["bairro"], "|", im["endereco"][:70])
            vistos += 1
            if vistos >= 40:
                break
    print("--- amostra de ruas casadas por aproximação:")
    vistos = 0
    for im, out in zip(imoveis, linhas):
        if out["como_casou"] in ("aproximada", "prefixo"):
            print("  ", out["nota_rua"], "|", im["_rua"], "=>", out["logradouro_cnefe"])
            vistos += 1
            if vistos >= 40:
                break


if __name__ == "__main__":
    main()
