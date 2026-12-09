#!/usr/bin/env python3
"""Monta a página do Radar numa pasta pronta para publicar.

Junta folha de estilo e scripts dentro do index.html e copia, se pedido, os
pacotes do mapa. Os dados (pasta data/) vêm do motor/montar_dados.py.

Uso:
  montar.py --saida PASTA [--mapa PASTA_DOS_PACOTES]

A página tem duas vistas no mesmo arquivo: a home (apresentação, com a cena
3D) e o sistema. O sistema tem o radar (mapa e lista), a ficha de cada imóvel
(ficha.js: o lote, a viabilidade, as dívidas, as fotos e o plano de compra,
com um palco 3D no topo) e o quadro Meus imóveis (carteira.js). O que cada
pessoa guarda passa pelo nuvem.js. A cena 3D é uma só (cena.js) e serve a home
(home.js) e a ficha (palco.js).
As duas bibliotecas de fora, MapLibre GL
JS 4.7.1 (mapa) e three.js r128 (cena 3D), vêm de CDN com a versão fixada e a
soma de conferência no próprio código.

A pasta de saída precisa ter também as letras do mapa, feitas uma vez com o
app/letras.py: fonts/noto-regular.json e fonts/noto-medium.json (faixas 0-255,
256-511 e 8192-8447 das fontes Noto Sans do protomaps/basemaps-assets).
"""

import argparse
import pathlib
import json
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
    for marca, arquivo in (("/*{{CSS}}*/", "style.css"), ("/*{{CSS_FICHA}}*/", "ficha.css"), ("/*{{CSS_HOME}}*/", "home.css"),
                           ("/*{{MOTOR}}*/", "motor.js"), ("/*{{MAPA}}*/", "mapa.js"), ("/*{{NUVEM}}*/", "nuvem.js"),
                           ("/*{{APP}}*/", "app.js"), ("/*{{FICHA}}*/", "ficha.js"), ("/*{{CARTEIRA}}*/", "carteira.js"),
                           ("/*{{CENA}}*/", "cena.js"), ("/*{{PALCO}}*/", "palco.js"), ("/*{{HOME}}*/", "home.js")):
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

    # pesquisas de preço de mercado feitas por agente (dados/mercado.json, por número do imóvel): vão junto, enxutas
    mercado = pathlib.Path(__file__).resolve().parent.parent / "dados" / "mercado.json"
    (saida / "data").mkdir(parents=True, exist_ok=True)
    (saida / "data" / "mercado.json").write_text(
        json.dumps(json.loads(mercado.read_text(encoding="utf-8")) if mercado.exists() else {}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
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
