#!/usr/bin/env python3
"""Monta a base que a página do Radar lê.

Junta, para os estados pedidos (todos, por padrão):
  - a lista da Caixa (dados/caixa/atual/UF.csv);
  - as coordenadas (dados/geo/UF_coordenadas.csv);
e calcula o que não depende das premissas do usuário:
  - tipo, áreas, quartos e vagas, tirados da descrição;
  - a referência de valor por m², usando só imóveis realmente parecidos da
    própria lista: os do mesmo endereço ou, na mesma rua e a até 300 números
    de distância, os do mesmo tipo, com os mesmos quartos e tamanho parecido.
    Sem parecidos, vale a avaliação da Caixa.

As contas que dependem de premissas (custos, lance máximo, nota) ficam na
página, para o usuário poder mexer.

Uso:
  montar_dados.py --uf BR --repo . --saida PASTA      (BR: todos os estados da pasta)
  montar_dados.py --uf RJ,SP --repo . --saida PASTA
"""

import argparse
import collections
import csv
import json
import pathlib
import re
import statistics
import unicodedata

GRUPO_POR_TIPO = {
    "Apartamento": 0,
    "Casa": 1, "Sobrado": 1,
    "Terreno": 2, "Gleba": 2, "Gleba Urbana": 2, "Imóvel rural": 2,
    "Sala": 3, "Loja": 3, "Galpão": 3, "Comercial": 3, "Prédio": 3, "Outros": 3,
}
NOME_GRUPO = ["apartamento", "casa", "terreno", "comercial"]
# 0: número ou lote exato; 1: número vizinho ou quadra; 2: rua; 3: bairro; 4: cidade
PRECISAO = {"numero": 0, "lote": 0, "conferido": 0, "numero_proximo": 1, "quadra": 1, "numero_distante": 2, "logradouro": 2,
            "bairro": 3, "municipio": 4}
# "Número mais próximo na mesma rua" só vale como vizinho quando a diferença é pequena. Em loteamento que se orienta
# por quadra e lote, o número do anúncio às vezes nem existe no cadastro, e o mais próximo fica a centenas de metros:
# aí o ponto vale como "achamos a rua, não o número" e a ficha avisa que a posição é aproximada.
VIZINHO_PERTO = 20
UFS = ("AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO").split()
MINUSCULAS = {"de", "da", "do", "das", "dos", "e"}
SIGLAS = {"BL", "QD", "LT", "CS", "AP", "SL", "PAL", "KM", "BR", "II", "III", "IV",
          "VI", "VII", "VIII", "IX", "XI", "SN", "LJ", "TR", "GL", "CJ", "COND", "QR", "QS", "QN",
          "SQN", "SQS", "SHIS", "SHIN", "CSB", "CNB", "QNM", "QNN", "SRTVN", "SRTVS"} | set(
    "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split())
APELIDOS = {("RJ", "PARATI"): "PARATY", ("RJ", "TRAJANO DE MORAIS"): "TRAJANO DE MORAES",
            ("RN", "ASSU"): "ACU", ("PA", "SANTA ISABEL DO PARA"): "SANTA IZABEL DO PARA",
            ("PE", "TERRA VERMELHA"): "CARUARU"}     # povoado listado como cidade; o bairro (Rendeiras) é de Caruaru
MINIMO_PARECIDOS = 3      # no mesmo endereço ou na mesma rua
MINIMO_BAIRRO = 8         # para mostrar a mediana do bairro (só contexto)
VIZINHANCA_NUMEROS = 300  # diferença máxima de numeração na mesma rua


def sem_acento(s):
    return "".join(c for c in unicodedata.normalize("NFD", s)
                   if unicodedata.category(c) != "Mn")


def chave(texto):
    return re.sub(r"\s+", " ", re.sub(r"[^A-Z0-9 ]", " ", sem_acento((texto or "").upper()))).strip()


def titulo(texto, palavras=None):
    """'RUA DOUTOR IBERICO, N. 697, BL 02' -> 'Rua Doutor Ibérico, n. 697, BL 02'.

    A lista da Caixa vem sem acentos. `palavras` (sem acento -> com acento) vem
    dos nomes escritos no mapa-base e devolve os acentos quando não há dúvida.
    """
    palavras = palavras or {}
    saida = []
    for i, palavra in enumerate(re.split(r"(\s+|,|\(|\)|/|-)", texto.strip())):
        base = palavra.strip(".")
        if not palavra.strip() or palavra in ",()/-":
            saida.append(palavra)
        elif base.upper() in SIGLAS or re.fullmatch(r"[A-Z]?\d+[A-Z]?", base.upper()):
            saida.append(palavra.upper())
        elif base.upper() == "N" and palavra.endswith("."):
            saida.append("n.")
        elif palavra.lower() in MINUSCULAS and i > 0:
            saida.append(palavra.lower())
        elif base.upper() in palavras:
            saida.append(palavra.upper().replace(base.upper(), palavras[base.upper()]))
        else:
            saida.append(palavra[:1].upper() + palavra[1:].lower())
    return re.sub(r"\s+,", ",", "".join(saida)).strip(" ,")


def num(texto):
    try:
        return float(texto)
    except (TypeError, ValueError):
        return 0.0


def ler_descricao(desc):
    def area(rotulo):
        m = re.search(r"([\d.]+) de área " + rotulo, desc)
        return float(m.group(1)) if m else 0.0

    def inteiro(padrao):
        m = re.search(padrao, desc)
        return int(m.group(1)) if m else 0

    tipo = desc.split(",")[0].strip()
    extras = []
    for palavra, nome in (("varanda", "varanda"), ("sacada", "sacada"), ("Terraco", "terraço"),
                          ("a.serv", "área de serviço"), ("DCE", "dependência"),
                          ("WC Emp", "dependência")):
        if palavra in desc and nome not in extras:
            extras.append(nome)
    return {
        "tipo": tipo,
        "at": area("total"), "ap": area("privativa"), "ate": area("do terreno"),
        "quartos": inteiro(r"(\d+) qto"), "vagas": inteiro(r"(\d+) vaga"),
        "salas": inteiro(r"(\d+) sala"), "extras": extras,
    }


def area_de_referencia(grupo, d):
    if grupo == 2:
        return d["ate"] or d["at"] or d["ap"]
    return d["ap"] or d["at"] or (d["ate"] if grupo == 3 else 0.0)


def ler_csv(caminho):
    with open(caminho, encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--uf", default="BR")
    ap.add_argument("--repo", required=True)
    ap.add_argument("--saida", required=True)
    args = ap.parse_args()

    repo = pathlib.Path(args.repo)
    # posições conferidas por gente, por número do imóvel: {"NÚMERO": {"lat": ..., "lon": ..., "como": "...", "em": "aaaa-mm-dd"}}
    arq_corr = repo / "dados" / "correcoes-de-posicao.json"
    correcoes = {}
    if arq_corr.exists():
        for numero, v in json.loads(arq_corr.read_text(encoding="utf-8")).items():
            if isinstance(v, dict) and -34.0 <= float(v.get("lat", 99)) <= 5.5 and -74.5 <= float(v.get("lon", 99)) <= -28.0:
                correcoes[str(numero)] = {"lat": float(v["lat"]), "lon": float(v["lon"])}
    print(f"posições conferidas à mão: {len(correcoes)}", flush=True)
    saida = pathlib.Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)
    pasta_lista = repo / "dados" / "caixa" / "atual"
    if args.uf.upper() == "BR":
        ufs = [u for u in UFS if (pasta_lista / f"{u}.csv").exists()]
    else:
        ufs = [u.strip().upper() for u in args.uf.split(",") if u.strip()]

    status = json.loads((repo / "dados" / "caixa" / "status.json").read_text(encoding="utf-8"))
    municipios = json.loads((repo / "geo" / "municipios-br.json").read_text(encoding="utf-8"))
    por_nome = {(m["uf"], chave(m["nome"])): m for m in municipios}
    estados = json.loads((repo / "geo" / "estados-br.json").read_text(encoding="utf-8"))
    arq_nomes = repo / "geo" / "nomes-br.json"
    if not arq_nomes.exists():
        arq_nomes = repo / "geo" / "nomes-rj.json"
    nomes = json.loads(arq_nomes.read_text(encoding="utf-8")) if arq_nomes.exists() else {}
    palavras, lugares = nomes.get("palavras", {}), nomes.get("lugares", {})

    cidades, cidades_uf, cidades_cod, tipos, modalidades = [], [], [], [], []
    cidades_m = []                           # o município do IBGE de cada cidade (ou None)
    pos_cidade = {}

    def indice(tabela, valor):
        if valor not in tabela:
            tabela.append(valor)
        return tabela.index(valor)

    def cidade_de(uf, bruto):
        k = chave(bruto)
        k = APELIDOS.get((uf, k), k)
        if uf == "DF":                       # a Caixa lista as regiões administrativas; o IBGE só tem Brasília
            m = por_nome.get(("DF", "BRASILIA"))
            nome = m["nome"] if k == "BRASILIA" else titulo(bruto, palavras)
        else:
            m = por_nome.get((uf, k))
            nome = m["nome"] if m else titulo(bruto, palavras)
        chave_c = (uf, nome)
        if chave_c not in pos_cidade:
            pos_cidade[chave_c] = len(cidades)
            cidades.append(nome)
            cidades_uf.append(uf)
            cidades_cod.append(m["codigo"] if m else "")
            cidades_m.append(m)
        return pos_cidade[chave_c]

    registros = []
    sem_localizar = 0
    datas, coletas = [], []
    for uf in ufs:
        lista = ler_csv(pasta_lista / f"{uf}.csv")
        arq_coord = repo / "dados" / "geo" / f"{uf}_coordenadas.csv"
        coords = {r["numero_imovel"]: r for r in ler_csv(arq_coord)} if arq_coord.exists() else {}
        info = status["ufs"].get(uf, {})
        if info.get("data_geracao"):
            datas.append(info["data_geracao"])
        if info.get("ultima_coleta_boa"):
            coletas.append(info["ultima_coleta_boa"])
        for r in lista:
            d = ler_descricao(r["descricao"])
            grupo = GRUPO_POR_TIPO.get(d["tipo"], 3)
            ar = area_de_referencia(grupo, d)
            preco, aval = num(r["preco"]), num(r["valor_avaliacao"])
            c = coords.get(r["numero_imovel"])
            ci = cidade_de(uf, r["cidade"])
            if c is None:
                # ainda não passou pelo localizador (entrou numa lista em que o cadastro de endereços do IBGE
                # não respondeu): aparece no centro do município, como posição aproximada, até a próxima rodada
                mm = cidades_m[ci]
                c = {"lat": mm["lat"], "lon": mm["lon"], "precisao": "municipio"} if mm else {}
                if mm:
                    sem_localizar += 1
            cid_chave = uf + "|" + chave(cidades[ci])
            m = re.match(r"^(.*?),\s*N[\.º°o]?\s*(?:([0-9]+)[A-Z]?|S\s*/?\s*N)\b", r["endereco"], re.I)
            rua = chave(m.group(1) if m else r["endereco"].split(",")[0])
            numero = int(m.group(2)) if m and m.group(2) and int(m.group(2)) > 0 else None
            minimo = 50 if grupo == 2 else 15
            if not c.get("lat"):
                continue                     # sem lugar nenhum no mapa (cidade desconhecida): fica de fora
            prec = c.get("precisao") or "municipio"
            if prec == "numero_proximo":
                try:
                    longe = abs(int(float(c.get("diferenca_numero") or 0))) > VIZINHO_PERTO
                except ValueError:
                    longe = True
                if longe:
                    prec = "numero_distante"
            certo = correcoes.get(r["numero_imovel"])          # posição conferida por uma pessoa: vale mais que o cadastro
            if certo:
                c = dict(c, lat=certo["lat"], lon=certo["lon"])
                prec = "conferido"
            registros.append({
                "_cid": cid_chave, "_bairro": chave(re.sub(r"\(.*?\)", " ", r["bairro"])),
                "_predio": (cid_chave, rua, numero) if numero else None,
                "_rua": rua, "_numero": numero, "_precisao": prec,
                "_m2": aval / ar if ar >= minimo and aval > 0 else None,
                "i": r["numero_imovel"],
                "c": ci,
                "b": lugares.get(chave(r["bairro"])) or titulo(r["bairro"], palavras),
                "e": titulo(r["endereco"], palavras),
                "la": round(float(c["lat"]), 5),
                "lo": round(float(c["lon"]), 5),
                "pz": PRECISAO.get(prec, 4),
                **({"cf": 1} if prec == "conferido" else {}),       # posição conferida por gente
                "cep": c.get("cep") or "",
                "un": int(c["domicilios_no_numero"]) if c.get("precisao") == "numero"
                      and (c.get("domicilios_no_numero") or "0").isdigit() else 0,
                "t": indice(tipos, d["tipo"]),
                "g": grupo,
                "ar": round(ar, 2), "ap": round(d["ap"], 2), "at": round(d["at"], 2),
                "ate": round(d["ate"], 2),
                "q": d["quartos"], "v": d["vagas"], "x": d["extras"],
                "p": round(preco, 2), "a": round(aval, 2), "d": round(num(r["desconto_pct"]), 2),
                "f": 1 if r["financiamento"].strip().lower().startswith("s") else 0,
                "m": indice(modalidades, r["modalidade"]),
            })
        print(f"{uf}: {len(lista)} imóveis", flush=True)

    # ---------- referência de valor por m² (só imóveis parecidos da própria lista)
    por_predio = collections.defaultdict(list)
    por_rua = collections.defaultdict(list)
    por_bairro = collections.defaultdict(list)
    no_endereco = collections.Counter()
    for r in registros:
        if r["_predio"]:
            no_endereco[r["_predio"]] += 1
        if r["_m2"] is None:
            continue
        if r["_predio"]:
            por_predio[(r["_predio"], r["g"])].append(r["_m2"])
            por_rua[(r["_cid"], r["_rua"], r["g"])].append((r["_numero"], r["ar"], r["q"], r["_m2"]))
        por_bairro[(r["_cid"], r["_bairro"], r["g"])].append(r["_m2"])

    niveis = collections.Counter()
    grupos_endereco = {}
    for r in registros:
        # nível 0: mesmo endereço; 1: mesma rua, bem perto e do mesmo tamanho; 2: sem parecidos
        r["rm"], r["rn"], r["rl"] = 0, 0, 2
        valores = por_predio.get((r["_predio"], r["g"]), []) if r["_predio"] else []
        if len(valores) >= MINIMO_PARECIDOS:
            r["rm"], r["rn"], r["rl"] = round(statistics.median(valores), 2), len(valores), 0
        elif r["_numero"] and r["ar"] > 0:
            vizinhos = [m2 for numero, area, quartos, m2 in por_rua.get((r["_cid"], r["_rua"], r["g"]), [])
                        if abs(numero - r["_numero"]) <= VIZINHANCA_NUMEROS and quartos == r["q"]
                        and 0.75 <= area / r["ar"] <= 1 / 0.75]
            if len(vizinhos) >= MINIMO_PARECIDOS:
                r["rm"], r["rn"], r["rl"] = round(statistics.median(vizinhos), 2), len(vizinhos), 1
        ajustado = r["rm"] * r["ar"] if r["rm"] and r["ar"] else 0
        # Fica o menor entre a avaliação da Caixa e o valor pelos parecidos.
        r["vr"] = round(min(r["a"], ajustado) if ajustado and r["a"] else (r["a"] or ajustado), 2)
        # Mediana do bairro: só para contexto, não entra no valor de referência.
        do_bairro = por_bairro.get((r["_cid"], r["_bairro"], r["g"]), [])
        r["mb"] = round(statistics.median(do_bairro), 2) if len(do_bairro) >= MINIMO_BAIRRO else 0
        r["nbb"] = len(do_bairro) if len(do_bairro) >= MINIMO_BAIRRO else 0
        r["nb"] = no_endereco[r["_predio"]] if r["_predio"] else 1
        # Número do grupo de imóveis no mesmo endereço (0 = está sozinho).
        if r["_predio"] and r["nb"] > 1:
            r["pg"] = grupos_endereco.setdefault(r["_predio"], len(grupos_endereco) + 1)
        else:
            r["pg"] = 0
        niveis[r["rl"]] += 1

    limpos = [{k: v for k, v in r.items() if not k.startswith("_")} for r in registros]
    # Os valores de sempre ficam de fora (a página os põe de volta, Motor.completar): o arquivo fica 1/4 menor.
    PADRAO = {"ate": 0, "rm": 0, "rn": 0, "mb": 0, "nbb": 0, "pg": 0, "un": 0, "x": [], "v": 0, "q": 0,
              "cep": "", "nb": 1, "f": 0, "d": 0, "rl": 2}
    enxutos = []
    for r in limpos:
        o = {k: v for k, v in r.items() if not (k in PADRAO and v == PADRAO[k])}
        for k in ("ar", "ap", "at", "ate", "p", "a", "vr", "mb", "rm"):
            if isinstance(o.get(k), float) and o[k] == int(o[k]):
                o[k] = int(o[k])
        if "ap" in o and o["ap"] == o.get("ar"):
            del o["ap"]
        if "at" in o and o["at"] == o.get("ar"):
            del o["at"]
        if "vr" in o and o["vr"] == o.get("a"):
            del o["vr"]
        enxutos.append(o)
    with open(saida / "imoveis.json", "w", encoding="utf-8") as f:
        f.write("[\n")
        f.write(",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in enxutos))
        f.write("\n]\n")

    por_uf = collections.Counter(cidades_uf[r["c"]] for r in limpos)
    meta = {
        "uf": "BR" if len(ufs) > 1 else ufs[0],
        "data_geracao": max(datas) if datas else None,
        "coletado_em": max(coletas) if coletas else None,
        "imoveis": len(limpos),
        "estados": {u: {"nome": estados[u]["nome"], "imoveis": por_uf[u]} for u in ufs if por_uf[u]},
        "cidades": cidades, "cidades_uf": cidades_uf, "cidades_cod": cidades_cod,
        "tipos": tipos, "modalidades": modalidades,
        "grupos": NOME_GRUPO,
        "precisao": dict(collections.Counter(r["pz"] for r in limpos)),
        "precisao_nome": dict(collections.Counter(r["_precisao"] for r in registros)),
        "nivel_referencia": {str(k): v for k, v in sorted(niveis.items())},
    }
    if sem_localizar:
        meta["sem_localizar"] = sem_localizar         # entraram no centro do município, à espera do localizador
    (saida / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    # ---------- contornos: o país, os estados, os municípios com imóveis e o estado da história (RJ)
    malha = repo / "geo" / "malha"
    linhas = []

    def geometria(arq):
        d = json.loads((malha / arq).read_text(encoding="utf-8"))
        if d["type"] == "FeatureCollection":
            return d["features"]
        if d["type"] == "GeometryCollection":
            return [{"geometry": g, "properties": {}} for g in d["geometries"]]
        return [{"geometry": d, "properties": {}}]

    if (malha / "municipios-br.geojson").exists():
        tem = set(cidades_cod)
        for f in geometria("municipios-br.geojson"):
            cod = str(f["properties"]["id"])
            uf_cod = next((u for u, e in estados.items() if e["codigo"] == cod[:2]), "")
            if cod not in tem and uf_cod != "RJ":
                continue
            linhas.append({"type": "Feature", "geometry": f["geometry"],
                           "properties": {"t": "m", "cod": cod, "nome": f["properties"]["name"], "uf": uf_cod}})
        for f in geometria("estados-br.geojson"):
            sig = next(u for u, e in estados.items() if e["codigo"] == str(f["properties"]["cuf"]))
            linhas.append({"type": "Feature", "geometry": f["geometry"],
                           "properties": {"t": "u", "cod": "uf-" + sig, "uf": sig, "nome": estados[sig]["nome"]}})
        pais = geometria("brasil.geojson")[0]["geometry"]
        linhas.append({"type": "Feature", "geometry": pais, "properties": {"t": "p", "cod": "pais"}})
        est = geometria("estado.geojson")[0]["geometry"]
        linhas.append({"type": "Feature", "geometry": est, "properties": {"t": "e", "cod": "estado", "uf": "RJ"}})
        partes = pais["coordinates"] if pais["type"] == "MultiPolygon" else [pais["coordinates"]]
        fora = [[[-100, -60], [-10, -60], [-10, 20], [-100, 20], [-100, -60]]] + [p[0] for p in partes]
        linhas.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": fora},
                       "properties": {"t": "x", "cod": "fora"}})
        folga = geometria("brasil_folga.geojson")[0]["geometry"]
        linhas.append({"type": "Feature", "geometry": folga, "properties": {"t": "f", "cod": "folga"}})
        with open(saida / "malha.json", "w", encoding="utf-8") as f:
            f.write("[\n" + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in linhas) + "\n]\n")

    ref = repo / "motor" / "referencias-br.json"
    if ref.exists():
        (saida / "referencias.json").write_text(ref.read_text(encoding="utf-8"), encoding="utf-8")
    print(json.dumps({k: v for k, v in meta.items() if k not in ("cidades", "cidades_uf", "cidades_cod")},
                     ensure_ascii=False, indent=1))
    desc_real = [1 - r["p"] / r["vr"] for r in limpos if r["vr"] > 0]
    print("desconto sobre a referência: mediana %.1f%%, p90 %.1f%%" % (
        100 * statistics.median(desc_real), 100 * sorted(desc_real)[int(len(desc_real) * .9)]))
    print("tamanho imoveis.json: %.2f MB; malha.json: %.2f MB" % (
        (saida / "imoveis.json").stat().st_size / 1e6, (saida / "malha.json").stat().st_size / 1e6))


if __name__ == "__main__":
    main()
