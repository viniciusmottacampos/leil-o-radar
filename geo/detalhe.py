#!/usr/bin/env python3
"""Monta os pacotes de mapa detalhado só onde há imóveis.

Passo 1 (regiao): lê as coordenadas e grava a região a detalhar, formada
pelos quadrados de mapa (zoom 14) que contêm imóveis e pelos vizinhos.

Passo 2 (dividir): recebe o arquivo detalhado já extraído e o divide em
pacotes pequenos, agrupados por área, para a página baixar só o que o
usuário abrir. Grava um índice dizendo qual pacote cobre cada quadrado.

Uso:
  detalhe.py regiao COORDENADAS.csv PASTA_TRABALHO
  detalhe.py dividir DETALHE.pmtiles PASTA_TRABALHO PASTA_SAIDA ZOOM_MIN LIMITE_BYTES
"""

import collections
import csv
import json
import math
import pathlib
import subprocess
import sys

Z = 14


def quadrado(lat, lon, z):
    n = 2 ** z
    x = int((lon + 180.0) / 360.0 * n)
    y = int((1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n)
    return x, y


def limites(z, x, y):
    n = 2 ** z
    oeste = x / n * 360.0 - 180.0
    leste = (x + 1) / n * 360.0 - 180.0
    norte = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / n))))
    sul = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + 1) / n))))
    return oeste, sul, leste, norte


def poligono(z, x, y, folga=2e-6):
    o, s, l, n = limites(z, x, y)
    o, s, l, n = o + folga, s + folga, l - folga, n - folga
    return {"type": "Feature", "properties": {},
            "geometry": {"type": "Polygon",
                         "coordinates": [[[o, s], [l, s], [l, n], [o, n], [o, s]]]}}


def gravar_regiao(quadrados, caminho):
    fc = {"type": "FeatureCollection", "features": [poligono(Z, x, y) for x, y in sorted(quadrados)]}
    pathlib.Path(caminho).write_text(json.dumps(fc), encoding="utf-8")


def regiao(arq_coordenadas, pasta):
    pasta = pathlib.Path(pasta)
    pasta.mkdir(parents=True, exist_ok=True)
    quadrados = set()
    usados = 0
    with open(arq_coordenadas, encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            if r["precisao"] not in ("numero", "numero_proximo", "logradouro", "bairro"):
                continue
            x, y = quadrado(float(r["lat"]), float(r["lon"]), Z)
            usados += 1
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    quadrados.add((x + dx, y + dy))
    gravar_regiao(quadrados, pasta / "regiao.geojson")
    (pasta / "quadrados.json").write_text(json.dumps(sorted(quadrados)), encoding="utf-8")
    print(f"imóveis usados: {usados}; quadrados z{Z}: {len(quadrados)}")


def dividir(arq_detalhe, pasta, saida, zoom_min, limite):
    pasta, saida = pathlib.Path(pasta), pathlib.Path(saida)
    saida.mkdir(parents=True, exist_ok=True)
    quadrados = [tuple(q) for q in json.loads((pasta / "quadrados.json").read_text())]
    pacotes = []

    def extrair(grupo, nome):
        reg = pasta / f"{nome}.geojson"
        gravar_regiao(grupo, reg)
        destino = saida / f"{nome}.pmtiles"
        cmd = ["pmtiles", "extract", str(arq_detalhe), str(destino), f"--region={reg}",
               f"--minzoom={zoom_min}"]
        r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0:
            cmd = cmd[:-1]
            r = subprocess.run(cmd, capture_output=True, text=True)
        if r.returncode != 0:
            print("falha ao extrair", nome, r.stderr[-400:])
            return None
        return destino

    def processar(grupo, nivel, nome):
        destino = extrair(grupo, nome)
        if destino is None:
            return
        tam = destino.stat().st_size
        if tam > limite and nivel < 12:
            destino.unlink()
            filhos = collections.defaultdict(set)
            desloc = Z - (nivel + 1)
            for x, y in grupo:
                filhos[(x >> desloc, y >> desloc)].add((x, y))
            for (fx, fy), sub in sorted(filhos.items()):
                processar(sub, nivel + 1, f"d{nivel + 1}-{fx}-{fy}")
            return
        z12 = sorted({f"12/{x >> 2}/{y >> 2}" for x, y in grupo})
        pacotes.append({"arquivo": destino.name, "bytes": tam, "quadrados12": z12})
        print(f"  {destino.name}: {tam / 1e6:.1f} MB, {len(grupo)} quadrados z{Z}")

    grupos = collections.defaultdict(set)
    for x, y in quadrados:
        grupos[(x >> 4, y >> 4)].add((x, y))
    for (gx, gy), grupo in sorted(grupos.items()):
        processar(grupo, 10, f"d10-{gx}-{gy}")

    indice = {"zoom_min": zoom_min, "zoom_max": Z, "pacotes": pacotes,
              "total_bytes": sum(p["bytes"] for p in pacotes)}
    (saida / "detalhe.json").write_text(json.dumps(indice, ensure_ascii=False), encoding="utf-8")
    print(f"pacotes: {len(pacotes)}; total {indice['total_bytes'] / 1e6:.1f} MB")


if __name__ == "__main__":
    if sys.argv[1] == "regiao":
        regiao(sys.argv[2], sys.argv[3])
    elif sys.argv[1] == "dividir":
        dividir(sys.argv[2], sys.argv[3], sys.argv[4], int(sys.argv[5]), int(sys.argv[6]))
    else:
        print(__doc__)
        sys.exit(2)
