#!/usr/bin/env python3
"""Junta as letras do mapa (arquivos .pbf de cada faixa) num JSON por fonte.

A página publicada só aceita alguns tipos de arquivo; JSON é um deles.
Entrada: PASTA/<fonte>/<faixa>.pbf (ou .bin). Saída: PASTA_SAIDA/<fonte>.json

Uso:
  letras.py PASTA_DE_ENTRADA PASTA_DE_SAIDA
"""

import base64
import json
import pathlib
import sys


def main():
    entrada, saida = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
    saida.mkdir(parents=True, exist_ok=True)
    for pasta in sorted(p for p in entrada.iterdir() if p.is_dir()):
        faixas = {}
        for arq in sorted(pasta.iterdir()):
            if arq.suffix in (".pbf", ".bin"):
                faixas[arq.stem] = base64.b64encode(arq.read_bytes()).decode("ascii")
        if not faixas:
            continue
        doc = {"formato": "radar-letras", "conteudo": "desenhos das letras do mapa (SDF), fonte Noto Sans",
               "codificacao": "base64", "faixas": faixas}
        (saida / f"{pasta.name}.json").write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="ascii")
        print(pasta.name, sorted(faixas), f"{(saida / (pasta.name + '.json')).stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
