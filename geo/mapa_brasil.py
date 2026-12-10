#!/usr/bin/env python3
"""Recorta o mapa-base do país que roda dentro da página, sem serviço externo.

A origem é o mapa mundial público do Protomaps (dados do OpenStreetMap). Para
caber numa página, o recorte é uma pirâmide que afina onde não há imóveis:

  pais.pmtiles      zoom 0 a 7, o país inteiro (com folga para os vizinhos)
  r9-NN.pmtiles     zoom 8 e 9, só nos quadrados que têm imóveis
  r12-NN.pmtiles    zoom 10 a 12, idem
  d14-NN.pmtiles    zoom 14 (nível de rua), no quadrado de cada imóvel e
                    nos vizinhos que ficam a até ALCANCE metros dele

O zoom 13 fica de fora: a página mostra o 12 ampliado. Onde falta um
quadrado, a página mostra o de cima. Cada arquivo fica abaixo do limite do
GitHub; o recorte final para a página (camadas e cobertura) é feito depois,
pelo geo/empacotar_brasil.py.

Uso:
  mapa_brasil.py PASTA_DAS_COORDENADAS PASTA_DE_SAIDA
"""

import collections
import csv
import datetime
import glob
import json
import math
import pathlib
import subprocess
import sys

BBOX_PAIS = "-77,-36,-31,8"          # oeste, sul, leste, norte
Z_PAIS = 7
Z_RUA = 14
ALCANCE = {"numero": 1500, "lote": 1500, "quadra": 1500, "numero_proximo": 1500,
           "logradouro": 1500, "bairro": 800}        # metros em volta do imóvel com nível de rua
LIMITE_ARQUIVO = 80_000_000          # o GitHub recusa arquivo acima de 100 MB
POR_PARTE = {14: 3000, 12: 1200, 9: 400}   # quadrados do nível de referência por arquivo, antes de medir


def quadrado(lat, lon, z):
    n = 2 ** z
    fx = (lon + 180.0) / 360.0 * n
    fy = (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n
    return fx, fy


def limites(z, x, y):
    n = 2 ** z
    oeste = x / n * 360.0 - 180.0
    leste = (x + 1) / n * 360.0 - 180.0
    norte = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    sul = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / n))))
    return oeste, sul, leste, norte


def regiao(z, quadrados, caminho, folga=2e-6):
    """Grava a região como retângulos: cada linha de quadrados vizinhos vira um só."""
    por_linha = collections.defaultdict(list)
    for x, y in quadrados:
        por_linha[y].append(x)
    feicoes = []
    for y, xs in sorted(por_linha.items()):
        xs.sort()
        inicio = anterior = xs[0]
        for x in xs[1:] + [None]:
            if x is not None and x == anterior + 1:
                anterior = x
                continue
            o, s, _, n = limites(z, inicio, y)
            _, _, l, _ = limites(z, anterior, y)
            o, s, l, n = o + folga, s + folga, l - folga, n - folga
            feicoes.append({"type": "Feature", "properties": {},
                            "geometry": {"type": "Polygon",
                                         "coordinates": [[[o, s], [l, s], [l, n], [o, n], [o, s]]]}})
            inicio = anterior = x
    pathlib.Path(caminho).write_text(json.dumps({"type": "FeatureCollection", "features": feicoes}),
                                     encoding="utf-8")
    return len(feicoes)


def rodar(cmd):
    print("$", " ".join(cmd), flush=True)
    r = subprocess.run(cmd, capture_output=True, text=True)
    linhas = [l for l in (r.stdout + r.stderr).splitlines() if "fetching chunks" not in l]
    print("\n".join(linhas[-6:]), flush=True)
    return r.returncode == 0


def main():
    pasta_coord, saida = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
    mapa = saida / "mapa"
    mapa.mkdir(parents=True, exist_ok=True)
    trabalho = pathlib.Path("/tmp/mapa-brasil")
    trabalho.mkdir(parents=True, exist_ok=True)

    # ---------- versão do mapa mundial
    fonte = versao = None
    for i in range(12):
        d = (datetime.datetime.utcnow() - datetime.timedelta(days=i)).strftime("%Y%m%d")
        url = f"https://build.protomaps.com/{d}.pmtiles"
        if subprocess.run(["pmtiles", "show", url], capture_output=True).returncode == 0:
            fonte, versao = url, d
            break
    if not fonte:
        print("Nenhuma versão recente do mapa mundial encontrada.")
        sys.exit(1)
    print("== versão do mapa mundial:", versao, flush=True)

    # ---------- onde há imóveis
    rua, medio = set(), set()
    usados = collections.Counter()
    pontos = []
    for arq in sorted(glob.glob(str(pasta_coord / "*_coordenadas.csv"))):
        with open(arq, encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                if not r["lat"] or r["precisao"] == "nao_localizado":
                    continue
                pontos.append((float(r["lat"]), float(r["lon"]), r["precisao"]))
    # posições conferidas por gente (dados/correcoes-de-posicao.json): o mapa cobre o ponto certo também
    conferidas = pasta_coord.parent / "correcoes-de-posicao.json"
    if conferidas.exists():
        for v in json.loads(conferidas.read_text(encoding="utf-8")).values():
            if isinstance(v, dict) and "lat" in v and "lon" in v:
                pontos.append((float(v["lat"]), float(v["lon"]), "numero"))
                usados["conferido"] += 1
    for lat, lon, precisao in pontos:
        usados[precisao] += 1
        fx, fy = quadrado(lat, lon, 12)
        medio.add((int(fx), int(fy)))
        alcance = ALCANCE.get(precisao)
        if alcance is None:
            continue
        fx, fy = quadrado(lat, lon, Z_RUA)
        x, y = int(fx), int(fy)
        lado = 40075016.686 * math.cos(math.radians(lat)) / 2 ** Z_RUA
        dxs = [0] + ([-1] if (fx - x) * lado < alcance else []) + ([1] if (x + 1 - fx) * lado < alcance else [])
        dys = [0] + ([-1] if (fy - y) * lado < alcance else []) + ([1] if (y + 1 - fy) * lado < alcance else [])
        for dx in dxs:
            for dy in dys:
                rua.add((x + dx, y + dy))
    medio |= {(x >> 2, y >> 2) for x, y in rua}
    regional = {(x >> 3, y >> 3) for x, y in medio}
    print(f"imóveis usados: {dict(usados)}", flush=True)
    print(f"quadrados: z14 {len(rua)}; z13 {len({(x >> 1, y >> 1) for x, y in rua})}; z12 {len(medio)}; "
          f"z11 {len({(x >> 1, y >> 1) for x, y in medio})}; z10 {len({(x >> 2, y >> 2) for x, y in medio})}; "
          f"z9 {len(regional)}; z8 {len({(x >> 1, y >> 1) for x, y in regional})}", flush=True)
    (mapa / "quadrados.json").write_text(json.dumps(
        {"z14": sorted(rua), "z12": sorted(medio), "z9": sorted(regional)}), encoding="utf-8")

    arquivos = []

    def extrair(nome, args):
        destino = mapa / nome
        if not rodar(["pmtiles", "extract", fonte, str(destino)] + args + ["--download-threads=8"]):
            print("FALHOU:", nome, flush=True)
            return 0
        tam = destino.stat().st_size
        print(f"== {nome}: {tam / 1e6:.1f} MB", flush=True)
        return tam

    # ---------- país inteiro
    tam = extrair("pais.pmtiles", [f"--bbox={BBOX_PAIS}", f"--maxzoom={Z_PAIS}"])
    arquivos.append({"arquivo": "pais.pmtiles", "bytes": tam, "zmin": 0, "zmax": Z_PAIS})

    # ---------- zooms regionais, médios e de rua, só onde há imóveis, em partes
    def em_partes(prefixo, z, quadrados, zmin, zmax):
        grupos = collections.defaultdict(list)
        for x, y in sorted(quadrados):
            grupos[(x >> (z - 7), y >> (z - 7))].append((x, y))      # blocos do tamanho de um quadrado z7
        partes, atual = [], []
        for _, qs in sorted(grupos.items()):
            if atual and len(atual) + len(qs) > POR_PARTE[z]:
                partes.append(atual)
                atual = []
            atual = atual + qs
        if atual:
            partes.append(atual)
        fila, numero = list(partes), 0
        while fila:
            parte = fila.pop(0)
            numero += 1
            nome = f"{prefixo}-{numero:02d}.pmtiles"
            n = regiao(z, parte, trabalho / f"{nome}.geojson")
            print(f"{nome}: {len(parte)} quadrados z{z}, {n} retângulos", flush=True)
            tam = extrair(nome, [f"--region={trabalho / (nome + '.geojson')}", f"--minzoom={zmin}", f"--maxzoom={zmax}"])
            if tam > LIMITE_ARQUIVO and len(parte) > 50:
                (mapa / nome).unlink()
                numero -= 1
                meio = len(parte) // 2
                fila = [parte[:meio], parte[meio:]] + fila
                continue
            arquivos.append({"arquivo": nome, "bytes": tam, "zmin": zmin, "zmax": zmax, "quadrados": len(parte), "z": z})

    em_partes("r9", 9, regional, 8, 9)
    em_partes("r12", 12, medio, 10, 12)
    em_partes("d14", Z_RUA, rua, Z_RUA, Z_RUA)

    (mapa / "mapa.json").write_text(json.dumps({
        "versao": versao, "bbox_pais": BBOX_PAIS, "alcance_m": ALCANCE,
        "quadrados": {"z14": len(rua), "z12": len(medio), "z9": len(regional)},
        "arquivos": arquivos, "total_bytes": sum(a["bytes"] for a in arquivos)}, indent=1), encoding="utf-8")
    print(json.dumps({"total_MB": round(sum(a["bytes"] for a in arquivos) / 1e6, 1),
                      "arquivos": [(a["arquivo"], round(a["bytes"] / 1e6, 1)) for a in arquivos]}), flush=True)


if __name__ == "__main__":
    main()
