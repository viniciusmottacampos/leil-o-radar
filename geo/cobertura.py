#!/usr/bin/env python3
"""O que o mapa publicado cobre no nível de rua, e quantos imóveis ficaram de fora.

Recortar o mapa é a parte mais pesada de uma atualização: são quase 200 MB que o aplicativo copia e
que cada pessoa volta a baixar. Por isso o mapa não é refeito a cada lista: só quando os imóveis
que entraram sem as ruas em volta passam de um número, ou quando o recorte ficou velho.

  cobertura.py gravar --coordenadas dados/geo --saida dados/geo/mapa-cobertura.json --marca 1210
                      [--rua 600] [--dia AAAA-MM-DD]
      guarda os quadrados de rua (zoom 14) do recorte que acabou de ser feito

  cobertura.py faltam --coordenadas dados/geo --cobertura dados/geo/mapa-cobertura.json
      imprime {"faltam": n, "dias": d, "recortar": bool, "motivo": "..."}

Usa as mesmas contas do geo/empacotar_brasil.py (por isso precisa do pacote pmtiles instalado).
"""

import argparse
import datetime
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from empacotar_brasil import posicoes, quadrado_f, rua_em_volta  # noqa: E402

FALTAM_PARA_RECORTAR = 120      # imóveis sem as ruas em volta
DIAS_PARA_RECORTAR = 7          # com algum imóvel de fora, o recorte não passa disso


def hoje():
    return datetime.datetime.now(datetime.timezone.utc).date()


def gravar(args):
    quadrados = sorted(x * 16384 + y for x, y in rua_em_volta(args.coordenadas, args.rua))
    doc = {"marca": args.marca, "cortado_em": args.dia or hoje().isoformat(), "rua_m": args.rua, "quadrados": quadrados}
    pathlib.Path(args.saida).write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8")
    print(json.dumps({"quadrados": len(quadrados), "cortado_em": doc["cortado_em"], "marca": args.marca}))


def faltam(args):
    arq = pathlib.Path(args.cobertura)
    if not arq.exists():
        print(json.dumps({"faltam": -1, "dias": -1, "recortar": True, "motivo": "ainda não há registro do que o mapa cobre"}))
        return
    doc = json.loads(arq.read_text(encoding="utf-8"))
    tem = set(doc["quadrados"])
    fora = 0
    for lat, lon, precisao in posicoes(args.coordenadas):
        if precisao == "municipio":
            continue
        fx, fy = quadrado_f(lat, lon, 14)
        if int(fx) * 16384 + int(fy) not in tem:
            fora += 1
    dias = (hoje() - datetime.date.fromisoformat(doc["cortado_em"])).days
    if fora >= FALTAM_PARA_RECORTAR:
        recortar, motivo = True, f"{fora} imóveis sem as ruas em volta"
    elif fora and dias >= DIAS_PARA_RECORTAR:
        recortar, motivo = True, f"recorte de {dias} dias atrás e {fora} imóveis sem as ruas em volta"
    else:
        recortar, motivo = False, (f"{fora} imóveis sem as ruas em volta; o mapa é refeito ao passar de {FALTAM_PARA_RECORTAR} "
                                   f"ou quando o recorte fizer {DIAS_PARA_RECORTAR} dias") if fora else "o mapa cobre todos os imóveis"
    print(json.dumps({"faltam": fora, "dias": dias, "recortar": recortar, "motivo": motivo, "marca": doc.get("marca")}, ensure_ascii=False))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="acao", required=True)
    g = sub.add_parser("gravar")
    g.add_argument("--coordenadas", required=True)
    g.add_argument("--saida", required=True)
    g.add_argument("--marca", required=True)
    g.add_argument("--rua", type=float, default=600)
    g.add_argument("--dia", default="")
    f = sub.add_parser("faltam")
    f.add_argument("--coordenadas", required=True)
    f.add_argument("--cobertura", required=True)
    args = ap.parse_args()
    (gravar if args.acao == "gravar" else faltam)(args)


if __name__ == "__main__":
    main()
