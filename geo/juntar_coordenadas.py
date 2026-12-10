#!/usr/bin/env python3
"""Junta as coordenadas de uma rodada nova com as que o repositório já tinha.

Quando a lista da Caixa é atualizada, o localizador (geo/geocodificar.py) roda de
novo para o estado inteiro. Em endereço ambíguo (rua de nome repetido, quadra e
lote que existem em dois bairros), duas rodadas iguais podem desempatar de jeito
diferente, e o imóvel "pula" no mapa sem que nada tenha mudado. Para o ponto de um
imóvel não se mexer à toa entre uma lista e outra:

  - imóvel que já estava na lista, com o mesmo endereço: fica com a posição que
    tinha, a não ser que a rodada nova tenha chegado mais perto (precisão melhor);
  - imóvel novo, ou com endereço alterado pela Caixa: vale a rodada nova;
  - imóvel que saiu da lista: sai do arquivo.

Uso:
  juntar_coordenadas.py --repo RAIZ --novas PASTA_DA_RODADA --anterior PASTA_DADOS_DE_ANTES

  PASTA_DA_RODADA: a pasta coordenadas/ da branch geo-saida
  PASTA_DADOS_DE_ANTES: a pasta dados/ como estava antes da lista nova
      (git archive REVISAO dados | tar x -C PASTA)

Só usa a biblioteca padrão do Python.
"""

import argparse
import collections
import csv
import json
import pathlib

UFS = ("AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS "
       "SC SE SP TO").split()
# quanto menor, mais perto do imóvel (mesma escala da página, motor/montar_dados.py)
NIVEL = {"numero": 0, "lote": 0, "numero_proximo": 1, "quadra": 1, "logradouro": 2,
         "bairro": 3, "municipio": 4}
VIZINHO_PERTO = 20


def nivel(linha):
    if not linha or not linha.get("lat"):
        return 9
    p = linha.get("precisao") or ""
    if p == "numero_proximo":
        try:
            if abs(int(float(linha.get("diferenca_numero") or 0))) > VIZINHO_PERTO:
                return 2
        except ValueError:
            return 2
    return NIVEL.get(p, 9)


def ler(caminho):
    if not caminho.exists():
        return [], []
    with caminho.open(encoding="utf-8", newline="") as f:
        leitor = csv.DictReader(f)
        return list(leitor), list(leitor.fieldnames or [])


def endereco(r):
    return (r.get("cidade", ""), r.get("bairro", ""), r.get("endereco", ""))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--repo", required=True)
    ap.add_argument("--novas", required=True)
    ap.add_argument("--anterior", required=True)
    args = ap.parse_args()
    repo, novas, antes = pathlib.Path(args.repo), pathlib.Path(args.novas), pathlib.Path(args.anterior)

    total = collections.Counter()
    for uf in UFS:
        lista, _ = ler(repo / "dados" / "caixa" / "atual" / f"{uf}.csv")
        if not lista:
            continue
        lista_antes = {r["numero_imovel"]: r for r in ler(antes / "caixa" / "atual" / f"{uf}.csv")[0]}
        coord_antes = {r["numero_imovel"]: r for r in ler(antes / "geo" / f"{uf}_coordenadas.csv")[0]}
        linhas_novas, campos = ler(novas / f"{uf}_coordenadas.csv")
        coord_novas = {r["numero_imovel"]: r for r in linhas_novas}
        if not campos:
            _, campos = ler(antes / "geo" / f"{uf}_coordenadas.csv")
        conta = collections.Counter()
        saida = []
        for r in lista:
            numero = r["numero_imovel"]
            velha, nova = coord_antes.get(numero), coord_novas.get(numero)
            mesmo_endereco = numero in lista_antes and endereco(lista_antes[numero]) == endereco(r)
            if velha and velha.get("lat") and mesmo_endereco:
                if nova and nivel(nova) < nivel(velha):
                    escolhida, caso = nova, "melhorou"
                else:
                    escolhida = velha
                    igual = nova and (nova.get("lat"), nova.get("lon")) == (velha.get("lat"), velha.get("lon"))
                    caso = "igual" if igual else "mantida"
            elif nova:
                escolhida = nova
                caso = "nova" if numero not in lista_antes else "endereco_mudou" if not mesmo_endereco else "achou_agora"
            elif velha:
                escolhida, caso = velha, "so_a_antiga"
            else:
                conta["sem_coordenada"] += 1
                continue
            conta[caso] += 1
            saida.append({c: escolhida.get(c, "") for c in campos})
        destino = repo / "dados" / "geo" / f"{uf}_coordenadas.csv"
        destino.parent.mkdir(parents=True, exist_ok=True)
        with destino.open("w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=campos, lineterminator="\n")
            w.writeheader()
            w.writerows(saida)
        relatorio = novas / f"{uf}_relatorio.json"
        if relatorio.exists():
            (repo / "dados" / "geo" / f"{uf}_relatorio.json").write_text(
                relatorio.read_text(encoding="utf-8"), encoding="utf-8")
        total.update(conta)
        print(f"{uf}: {len(saida)} de {len(lista)} imóveis; {dict(conta)}", flush=True)
    print(json.dumps(dict(total), ensure_ascii=False))


if __name__ == "__main__":
    main()
