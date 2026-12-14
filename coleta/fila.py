#!/usr/bin/env python3
"""A fila de listas enviadas pelo aplicativo e o relato do que foi feito com cada uma.

Quem administra o aplicativo (MCF Capital App) envia a lista da Caixa pela tela do Admin. O
processamento roda aqui, no GitHub Actions: pergunta ao aplicativo se há lista esperando,
processa e conta o resultado num arquivo (estado.json, no ramo "estado") que o aplicativo lê.

  fila.py ver    --fila URL --estado ARQ --saida ARQ   há lista para processar agora?
  fila.py marcar --estado ARQ --id UUID --status S [--detalhe TEXTO] [--resumo ARQ.json]
                 [--versao V] [--substituidas UUID ...]

"ver" grava em --saida {"tem": bool, "id", "url", "nome", "data_geracao", "outras": [...]}.
Situações: processando, publicada, recusada, erro, substituida. Só usa a biblioteca padrão.
"""

import argparse
import datetime
import json
import pathlib
import re
import sys
import urllib.parse
import urllib.request

UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.I)
SITUACOES = ("processando", "publicada", "recusada", "erro", "substituida")
PARADA_DEPOIS_DE_H = 3      # "processando" há mais tempo que isso: a rodada morreu, pode tentar de novo
GUARDAR = 60


def agora():
    return datetime.datetime.now(datetime.timezone.utc)


def ler_estado(arq):
    p = pathlib.Path(arq)
    if p.exists():
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(d.get("listas"), dict):
                return d
        except (ValueError, AttributeError):
            pass
    return {"listas": {}}


def gravar_estado(arq, estado):
    itens = sorted(estado["listas"].items(), key=lambda kv: kv[1].get("em", ""))[-GUARDAR:]
    estado = {"atualizado_em": agora().strftime("%Y-%m-%dT%H:%M:%SZ"), "listas": dict(itens)}
    pathlib.Path(arq).write_text(json.dumps(estado, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def ver(args):
    saida = {"tem": False}
    pedido = urllib.request.Request(args.fila, headers={"Accept": "application/json", "User-Agent": "radar-leiloes"})
    with urllib.request.urlopen(pedido, timeout=40) as r:
        fila = json.loads(r.read().decode("utf-8"))
    ident = str(fila.get("id") or "")
    if ident:
        origem = urllib.parse.urlsplit(args.fila)
        url = str(fila.get("url") or "")
        partes = urllib.parse.urlsplit(url)
        # o arquivo só pode vir do mesmo aplicativo que respondeu à fila, da pasta das listas
        if not UUID.match(ident) or partes.scheme != "https" or partes.netloc != origem.netloc \
                or not partes.path.startswith("/storage/v1/object/sign/radar-privado/listas/"):
            raise SystemExit("a fila respondeu fora do formato esperado")
        ja = ler_estado(args.estado)["listas"].get(ident)
        parada = False
        if ja and ja.get("status") == "processando":
            try:
                desde = datetime.datetime.strptime(ja.get("em", ""), "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc)
                parada = (agora() - desde).total_seconds() > PARADA_DEPOIS_DE_H * 3600
            except ValueError:
                parada = True
        if ja and not parada:
            print(f"a lista {ident} já tem relato ({ja.get('status')}); o aplicativo ainda vai ler", file=sys.stderr)
        else:
            saida = {"tem": True, "id": ident, "url": url, "nome": str(fila.get("nome") or "")[:120],
                     "data_geracao": str(fila.get("data_geracao") or ""),
                     "outras": [o for o in (fila.get("outras") or []) if isinstance(o, str) and UUID.match(o)][:20]}
    pathlib.Path(args.saida).write_text(json.dumps(saida), encoding="utf-8")
    print("tem lista" if saida["tem"] else "nada na fila", file=sys.stderr)


def marcar(args):
    estado = ler_estado(args.estado)
    em = agora().strftime("%Y-%m-%dT%H:%M:%SZ")
    for outra in args.substituidas or []:
        if UUID.match(outra) and outra != args.id:
            estado["listas"][outra] = {"status": "substituida", "detalhe": "Chegou uma lista mais nova antes de esta ser processada.", "em": em}
    if args.id:
        if not UUID.match(args.id) or args.status not in SITUACOES:
            raise SystemExit("id ou situação inválidos")
        item = {"status": args.status, "em": em}
        if args.detalhe:
            item["detalhe"] = args.detalhe.strip()[:600]
        if args.resumo and pathlib.Path(args.resumo).exists():
            item["resumo"] = json.loads(pathlib.Path(args.resumo).read_text(encoding="utf-8"))
        if args.versao:
            item["versao"] = args.versao
        if args.status == "publicada" and args.versao:
            for outra, e in estado["listas"].items():
                if outra != args.id and e.get("status") == "publicada" and e.get("versao") != args.versao:
                    e["status"] = "substituida"
        estado["listas"].pop(args.id, None)
        estado["listas"][args.id] = item
    gravar_estado(args.estado, estado)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="acao", required=True)
    a = sub.add_parser("ver")
    a.add_argument("--fila", required=True)
    a.add_argument("--estado", required=True)
    a.add_argument("--saida", required=True)
    b = sub.add_parser("marcar")
    b.add_argument("--estado", required=True)
    b.add_argument("--id", default="")
    b.add_argument("--status", default="")
    b.add_argument("--detalhe", default="")
    b.add_argument("--resumo", default="")
    b.add_argument("--versao", default="")
    b.add_argument("--substituidas", nargs="*")
    args = ap.parse_args()
    (ver if args.acao == "ver" else marcar)(args)


if __name__ == "__main__":
    main()
