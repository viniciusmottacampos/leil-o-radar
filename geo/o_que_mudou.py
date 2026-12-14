#!/usr/bin/env python3
"""Depois de uma lista nova: que estados precisam passar pelo localizador de novo.

Um estado entra quando recebeu imóvel novo, quando a Caixa mudou o endereço de algum, ou quando
há imóvel da lista sem linha no arquivo de coordenadas (uma rodada anterior que não conseguiu
baixar o cadastro do IBGE, por exemplo).

Uso: o_que_mudou.py --repo RAIZ --anterior PASTA_DADOS_DE_ANTES
Imprime {"ufs": [...], "novos": n, "endereco_alterado": n, "sem_posicao": n}. Só biblioteca padrão.
"""

import argparse
import csv
import json
import pathlib

UFS = ("AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS "
       "SC SE SP TO").split()
ONDE = ("cidade", "bairro", "endereco")


def ler(caminho, chave="numero_imovel"):
    if not caminho.exists():
        return {}
    with caminho.open(encoding="utf-8", newline="") as f:
        return {r[chave]: r for r in csv.DictReader(f)}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--repo", required=True)
    ap.add_argument("--anterior", required=True)
    args = ap.parse_args()
    repo, antes = pathlib.Path(args.repo), pathlib.Path(args.anterior)
    ufs, novos, mudou, sem = [], 0, 0, 0
    for uf in UFS:
        agora = ler(repo / "dados" / "caixa" / "atual" / f"{uf}.csv")
        velha = ler(antes / "caixa" / "atual" / f"{uf}.csv")
        coord = ler(repo / "dados" / "geo" / f"{uf}_coordenadas.csv")
        n = sum(1 for i in agora if i not in velha)
        m = sum(1 for i, r in agora.items() if i in velha and any(r.get(c) != velha[i].get(c) for c in ONDE))
        s = sum(1 for i in agora if i in velha and i not in coord)
        novos, mudou, sem = novos + n, mudou + m, sem + s
        if n or m or s:
            ufs.append(uf)
    print(json.dumps({"ufs": ufs, "novos": novos, "endereco_alterado": mudou, "sem_posicao": sem}))


if __name__ == "__main__":
    main()
