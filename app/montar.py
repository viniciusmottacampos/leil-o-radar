#!/usr/bin/env python3
"""Monta a página do Radar numa pasta pronta para publicar.

Junta folha de estilo e scripts dentro do index.html e copia, se pedido, os
pacotes do mapa. Os dados (pasta data/) vêm do motor/montar_dados.py.

Uso:
  montar.py --saida PASTA [--mapa PASTA_DOS_PACOTES]
  montar.py --saida PASTA --alvo mcf

Com --alvo mcf sai a página que roda dentro do MCF Capital App: só o index.html
(com o hospede.js, que liga a página ao login e ao banco do aplicativo) e as
letras do mapa. Os dados e os pacotes do mapa não vão junto: o aplicativo guarda
os dois e informa o endereço.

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


# Hospedada, quem lê a matrícula é a IA do aplicativo, com o login dele: o texto da página diz isso.
# Cada troca precisa achar o trecho o número de vezes indicado, para uma mudança de texto não passar em branco.
TEXTOS_MCF = {
    "ficha.js": [
        ("Quem faz é um agente do Claude, a pedido de quem cuida da página; a página sozinha não acessa outros sites.",
         "Quem faz é um agente de pesquisa, a pedido de quem cuida do aplicativo; a página sozinha não acessa outros sites.", 1),
        (" por um agente do Claude, na internet aberta.", " por um agente de pesquisa, na internet aberta.", 1),
        ("Análise automática feita pelo Claude sobre o arquivo que você escolheu.", "Análise automática feita por IA sobre o arquivo que você escolheu.", 1),
        ("<p>O Claude lê a matrícula inteira e devolve a análise. Usa a sua conta do Claude.</p>", "<p>A IA lê a matrícula inteira e devolve a análise.</p>", 1),
        ("<p>O Claude está analisando a matrícula de outro imóvel (", "<p>A IA está analisando a matrícula de outro imóvel (", 1),
        ("A análise automática só funciona com a página aberta dentro do Claude, na sua conta.", "A análise automática só funciona para quem entrou com a conta.", 1),
        ("'Pedido copiado: cole na conversa com o Claude'", "'Pedido copiado'", 1),
        ("'A análise da matrícula só funciona com a página aberta dentro do Claude'", "'A análise da matrícula só funciona para quem entrou com a conta'", 1),
        ("not_granted: 'Sem a sua permissão para usar o Claude nesta página, a análise fica desligada nesta visita.'", "not_granted: 'Entre com a sua conta para usar a análise automática.'", 1),
        ("session_expired: 'Sua sessão no Claude expirou. Entre de novo e tente outra vez.'", "session_expired: 'Sua sessão expirou. Entre de novo e tente outra vez.'", 1),
        ("rate_limited: 'Você chegou ao limite de uso do Claude por agora. Tente mais tarde.'", "rate_limited: 'O limite de análises por agora foi atingido. Tente mais tarde.'", 1),
        ("images_unavailable: 'Aqui não dá para mandar imagens ao Claude, e este PDF é escaneado. Abra a página no aplicativo do Claude.'",
         "images_unavailable: 'Aqui não dá para mandar imagens à IA, e este PDF é escaneado. Tente pelo computador.'", 1),
        ("'O Claude não aceitou as imagens.", "'A IA não aceitou as imagens.", 1),
        ("'O Claude não devolveu uma análise aproveitável. Tente de novo.'", "'A IA não devolveu uma análise aproveitável. Tente de novo.'", 3),
        ("passo('O Claude está analisando a matrícula'", "passo('A IA está analisando a matrícula'", 1),
        ("passo('O Claude está escrevendo a análise'", "passo('A IA está escrevendo a análise'", 1),
        ("passo('O Claude está lendo a matrícula em partes'", "passo('A IA está lendo a matrícula em partes'", 2),
        # O aplicativo ganhou um quadro próprio que levanta dados de quem perdeu o imóvel: lá dentro a frase não é mais verdade.
        (" A busca é pelo nome, na consulta pública de cada tribunal. O Radar não pesquisa a vida da pessoa.</p>'", " A busca é pelo nome, na consulta pública de cada tribunal.</p>'", 1),
    ],
    "app.js": [
        ("fica guardado na sua conta do Claude, quando a página abre com ela, ou só neste navegador.", "fica guardado na sua conta, quando você entra com ela, ou só neste navegador.", 1),
        ("o Claude lê todos os atos, na sua conta, e devolve", "a IA lê todos os atos e devolve", 1),
    ],
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", required=True)
    ap.add_argument("--mapa")
    ap.add_argument("--alvo", choices=("artefato", "mcf"), default="artefato")
    args = ap.parse_args()

    aqui = pathlib.Path(__file__).resolve().parent / "src"
    saida = pathlib.Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)

    html = (aqui / "index.html").read_text(encoding="utf-8")
    for marca, arquivo in (("/*{{CSS}}*/", "style.css"), ("/*{{CSS_FICHA}}*/", "ficha.css"), ("/*{{CSS_HOME}}*/", "home.css"),
                           ("/*{{HOSPEDE}}*/", "hospede.js"),
                           ("/*{{MOTOR}}*/", "motor.js"), ("/*{{MAPA}}*/", "mapa.js"), ("/*{{NUVEM}}*/", "nuvem.js"),
                           ("/*{{APP}}*/", "app.js"), ("/*{{FICHA}}*/", "ficha.js"), ("/*{{ENTORNO}}*/", "entorno.js"), ("/*{{CARTEIRA}}*/", "carteira.js"),
                           ("/*{{CENA}}*/", "cena.js"), ("/*{{PALCO}}*/", "palco.js"), ("/*{{HOME}}*/", "home.js")):
        texto = (aqui / arquivo).read_text(encoding="utf-8")
        if arquivo == "hospede.js" and args.alvo != "mcf":
            texto = "/* página solta: sem hospedeiro */"
        if args.alvo == "mcf":
            for antes, depois, vezes in TEXTOS_MCF.get(arquivo, []):
                if texto.count(antes) != vezes:
                    raise SystemExit(f"{arquivo}: esperava {vezes}x o trecho {antes[:60]!r}, achei {texto.count(antes)}")
                texto = texto.replace(antes, depois)
        if "</script" in texto.lower() or "</style" in texto.lower():
            raise SystemExit(f"{arquivo}: tem fechamento de script ou style no meio do texto")
        if html.count(marca) != 1:
            raise SystemExit(f"index.html: marca {marca} deveria aparecer uma vez")
        html = html.replace(marca, texto)
    (saida / "index.html").write_text(html, encoding="utf-8")

    if args.alvo == "mcf":
        faltando = [c for c in ("fonts/noto-regular.json", "fonts/noto-medium.json") if not (saida / c).exists()]
        print(f"index.html (hospedada): {len(html) / 1024:.0f} KB")
        if faltando:
            raise SystemExit("faltam na pasta de saída: " + ", ".join(faltando))
        return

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
