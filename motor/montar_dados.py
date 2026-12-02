#!/usr/bin/env python3
"""Monta a base que a página do Radar lê.

Junta, para um estado:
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
  montar_dados.py --uf RJ --repo . --saida PASTA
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
    "Terreno": 2,
    "Sala": 3, "Loja": 3, "Galpão": 3, "Comercial": 3, "Prédio": 3, "Outros": 3,
}
NOME_GRUPO = ["apartamento", "casa", "terreno", "comercial"]
PRECISAO = {"numero": 0, "numero_proximo": 1, "logradouro": 2, "bairro": 3, "municipio": 4}
MINUSCULAS = {"de", "da", "do", "das", "dos", "e"}
SIGLAS = {"BL", "QD", "LT", "CS", "AP", "SL", "PAL", "KM", "RJ", "BR", "II", "III", "IV",
          "VI", "VII", "VIII", "IX", "XI", "SN", "LJ", "PA", "TR", "GL", "CJ", "COND"}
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--uf", required=True)
    ap.add_argument("--repo", required=True)
    ap.add_argument("--saida", required=True)
    args = ap.parse_args()

    repo = pathlib.Path(args.repo)
    saida = pathlib.Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)
    uf = args.uf.upper()

    with open(repo / "dados" / "caixa" / "atual" / f"{uf}.csv", encoding="utf-8", newline="") as f:
        lista = list(csv.DictReader(f))
    with open(repo / "dados" / "geo" / f"{uf}_coordenadas.csv", encoding="utf-8", newline="") as f:
        coords = {r["numero_imovel"]: r for r in csv.DictReader(f)}
    status = json.loads((repo / "dados" / "caixa" / "status.json").read_text(encoding="utf-8"))
    nomes_mun = {}
    arq_mun = repo / "geo" / f"municipios-{uf.lower()}.json"
    if arq_mun.exists():
        for m in json.loads(arq_mun.read_text(encoding="utf-8")):
            nomes_mun[chave(m["nome"])] = m["nome"]
    nomes_mun.setdefault("PARATI", "Paraty")
    arq_nomes = repo / "geo" / f"nomes-{uf.lower()}.json"
    nomes = json.loads(arq_nomes.read_text(encoding="utf-8")) if arq_nomes.exists() else {}
    palavras, lugares = nomes.get("palavras", {}), nomes.get("lugares", {})

    cidades, tipos, modalidades = [], [], []

    def indice(tabela, valor):
        if valor not in tabela:
            tabela.append(valor)
        return tabela.index(valor)

    registros = []
    for r in lista:
        d = ler_descricao(r["descricao"])
        grupo = GRUPO_POR_TIPO.get(d["tipo"], 3)
        ar = area_de_referencia(grupo, d)
        preco, aval = num(r["preco"]), num(r["valor_avaliacao"])
        c = coords.get(r["numero_imovel"], {})
        cid_chave = chave(r["cidade"])
        cidade = nomes_mun.get(cid_chave, titulo(r["cidade"]))
        m = re.match(r"^(.*?),\s*N[\.º°o]?\s*(?:([0-9]+)[A-Z]?|S\s*/?\s*N)\b", r["endereco"], re.I)
        rua = chave(m.group(1) if m else r["endereco"].split(",")[0])
        numero = int(m.group(2)) if m and m.group(2) and int(m.group(2)) > 0 else None
        minimo = 50 if grupo == 2 else 15
        registros.append({
            "_cid": cid_chave, "_bairro": chave(re.sub(r"\(.*?\)", " ", r["bairro"])),
            "_predio": (cid_chave, rua, numero) if numero else None,
            "_rua": rua, "_numero": numero,
            "_m2": aval / ar if ar >= minimo and aval > 0 else None,
            "i": r["numero_imovel"],
            "c": indice(cidades, cidade),
            "b": lugares.get(chave(r["bairro"])) or titulo(r["bairro"], palavras),
            "e": titulo(r["endereco"], palavras),
            "la": round(float(c["lat"]), 5) if c.get("lat") else None,
            "lo": round(float(c["lon"]), 5) if c.get("lon") else None,
            "pz": PRECISAO.get(c.get("precisao"), 4),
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
    with open(saida / "imoveis.json", "w", encoding="utf-8") as f:
        f.write("[\n")
        f.write(",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in limpos))
        f.write("\n]\n")

    info_uf = status["ufs"].get(uf, {})
    meta = {
        "uf": uf,
        "data_geracao": info_uf.get("data_geracao"),
        "coletado_em": info_uf.get("ultima_coleta_boa"),
        "imoveis": len(limpos),
        "cidades": cidades, "tipos": tipos, "modalidades": modalidades,
        "grupos": NOME_GRUPO,
        "precisao": dict(collections.Counter(r["pz"] for r in limpos)),
        "nivel_referencia": {str(k): v for k, v in sorted(niveis.items())},
    }
    (saida / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n",
                                     encoding="utf-8")
    malha = repo / "geo" / "malha"
    if (malha / "municipios.geojson").exists():
        linhas = []
        mun = json.loads((malha / "municipios.geojson").read_text(encoding="utf-8"))
        for f in mun["features"]:
            linhas.append({"type": "Feature", "geometry": f["geometry"],
                           "properties": {"t": "m", "cod": f["properties"]["id"], "nome": f["properties"]["name"]}})
        est = json.loads((malha / "estado.geojson").read_text(encoding="utf-8"))
        geo = est["geometries"][0] if est["type"] == "GeometryCollection" else est["features"][0]["geometry"]
        partes = geo["coordinates"] if geo["type"] == "MultiPolygon" else [geo["coordinates"]]
        linhas.append({"type": "Feature", "geometry": geo, "properties": {"t": "e", "cod": "estado"}})
        fora = [[[-60, -35], [-25, -35], [-25, -10], [-60, -10], [-60, -35]]] + [p[0] for p in partes]
        linhas.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": fora},
                       "properties": {"t": "x", "cod": "fora"}})
        if (malha / "estado_folga.geojson").exists():
            folga = json.loads((malha / "estado_folga.geojson").read_text(encoding="utf-8"))
            linhas.append({"type": "Feature", "geometry": folga, "properties": {"t": "f", "cod": "folga"}})
        with open(saida / "malha.json", "w", encoding="utf-8") as f:
            f.write("[\n" + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in linhas) + "\n]\n")

    ref = repo / "motor" / f"referencias-{uf.lower()}.json"
    if ref.exists():
        (saida / "referencias.json").write_text(ref.read_text(encoding="utf-8"), encoding="utf-8")
    print(json.dumps({k: v for k, v in meta.items() if k not in ("cidades",)}, ensure_ascii=False, indent=1))
    desc_real = [1 - r["p"] / r["vr"] for r in limpos if r["vr"] > 0]
    print("desconto sobre a referência: mediana %.1f%%, p90 %.1f%%" % (
        100 * statistics.median(desc_real), 100 * sorted(desc_real)[int(len(desc_real) * .9)]))
    print("tamanho imoveis.json: %.2f MB" % ((saida / "imoveis.json").stat().st_size / 1e6))


if __name__ == "__main__":
    main()
