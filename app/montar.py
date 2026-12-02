#!/usr/bin/env python3
"""Monta a página do Radar numa pasta pronta para publicar.

Junta folha de estilo e scripts dentro do index.html e copia, se pedido, os
pacotes do mapa. Os dados (pasta data/) vêm do motor/montar_dados.py.

Uso:
  montar.py --saida PASTA [--mapa PASTA_DOS_PACOTES]

A biblioteca do mapa (MapLibre GL JS 4.7.1) vem do cdn.jsdelivr.net, com a
versão fixada e a soma de conferência no index.html.

A pasta de saída precisa ter também as letras do mapa, feitas uma vez com o
app/letras.py: fonts/noto-regular.json e fonts/noto-medium.json (faixas 0-255,
256-511 e 8192-8447 das fontes Noto Sans do protomaps/basemaps-assets).
"""

import argparse
import pathlib
import shutil


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", required=True)
    ap.add_argument("--mapa")
    args = ap.parse_args()

    aqui = pathlib.Path(__file__).resolve().parent / "src"
    saida = pathlib.Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)

    html = (aqui / "index.html").read_text(encoding="utf-8")
    for marca, arquivo in (("/*{{CSS}}*/", "style.css"), ("/*{{MOTOR}}*/", "motor.js"),
                           ("/*{{MAPA}}*/", "mapa.js"), ("/*{{APP}}*/", "app.js")):
        texto = (aqui / arquivo).read_text(encoding="utf-8")
        if "</script" in texto.lower() or "</style" in texto.lower():
            raise SystemExit(f"{arquivo}: tem fechamento de script ou style no meio do texto")
        if html.count(marca) != 1:
            raise SystemExit(f"index.html: marca {marca} deveria aparecer uma vez")
        html = html.replace(marca, texto)
    (saida / "index.html").write_text(html, encoding="utf-8")

    if args.mapa:
        destino = saida / "mapa"
        if destino.exists():
            shutil.rmtree(destino)
        shutil.copytree(args.mapa, destino)

    faltando = [c for c in ("data/imoveis.json",
                            "data/meta.json", "data/referencias.json", "data/malha.json", "mapa/indice.json",
                            "mapa/base.json", "fonts/noto-regular.json", "fonts/noto-medium.json")
                if not (saida / c).exists()]
    tamanho = sum(f.stat().st_size for f in saida.rglob("*") if f.is_file())
    arquivos = sum(1 for f in saida.rglob("*") if f.is_file())
    print(f"index.html: {len(html) / 1024:.0f} KB; pasta: {arquivos} arquivos, {tamanho / 1e6:.1f} MB")
    if faltando:
        raise SystemExit("faltam na pasta de saída: " + ", ".join(faltando))


if __name__ == "__main__":
    main()
