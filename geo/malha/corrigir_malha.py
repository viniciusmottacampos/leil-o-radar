"""A malha de municípios de origem traz as ilhas como anéis soltos do mesmo
polígono. Aqui cada anel vira um polígono próprio (ou furo, se estiver dentro
de outro), como o GeoJSON pede.

Uso: corrigir_malha.py ENTRADA.geojson SAIDA.geojson
"""
import json
import sys


def dentro(pt, anel):
    x, y = pt
    d = False
    for i in range(len(anel)):
        x1, y1 = anel[i][:2]
        x2, y2 = anel[i - 1][:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            d = not d
    return d


def area(anel):
    return abs(sum(anel[i][0] * anel[i - 1][1] - anel[i - 1][0] * anel[i][1] for i in range(len(anel)))) / 2


g = json.load(open(sys.argv[1], encoding="utf-8"))
mudou = 0
for f in g["features"]:
    geo = f["geometry"]
    polys = geo["coordinates"] if geo["type"] == "MultiPolygon" else [geo["coordinates"]]
    aneis = sorted((r for p in polys for r in p if len(r) >= 4), key=area, reverse=True)
    novos = []                      # cada item: [externo, furo, furo...]
    for anel in aneis:
        pai = next((n for n in novos if dentro(anel[0], n[0])), None)
        if pai is not None:
            pai.append(anel)        # está dentro de um anel maior: é furo
        else:
            novos.append([anel])
    if len(novos) != len(polys) or any(len(p) > 1 for p in polys):
        mudou += 1
    f["geometry"] = {"type": "MultiPolygon", "coordinates": novos} if len(novos) > 1 else {"type": "Polygon", "coordinates": novos[0]}
json.dump(g, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False)
print("municípios corrigidos:", mudou, "de", len(g["features"]))
