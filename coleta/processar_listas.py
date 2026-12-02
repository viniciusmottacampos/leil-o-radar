#!/usr/bin/env python3
"""Valida as listas brutas da Caixa e atualiza o repositório.

Para cada estado:
  - lê a lista bruta (Lista_imoveis_UF.csv, como a Caixa publica);
  - descarta lista vazia, sem cabeçalho ou suspeita (encolheu demais), mantendo
    no repositório a última versão boa;
  - grava a versão normalizada em dados/caixa/atual/UF.csv (UTF-8, ordenada);
  - registra o que mudou em dados/caixa/mudancas/AAAA-MM-DD.csv
    (imóvel novo, imóvel que saiu, preço/avaliação/desconto/modalidade alterados);
  - atualiza dados/caixa/status.json.

Uso:
  processar_listas.py --brutas PASTA_COM_AS_LISTAS --repo RAIZ_DO_REPOSITORIO

Só usa a biblioteca padrão do Python.
"""

import argparse
import csv
import datetime
import json
import pathlib
import re
import sys
from zoneinfo import ZoneInfo

UFS = ("AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS "
       "SC SE SP TO").split()

COLUNAS = ["numero_imovel", "uf", "cidade", "bairro", "endereco", "preco",
           "valor_avaliacao", "desconto_pct", "financiamento", "descricao",
           "modalidade", "link"]

# Campos cuja alteração interessa ao produto (alerta de queda de preço etc.).
CAMPOS_MONITORADOS = ["preco", "valor_avaliacao", "desconto_pct",
                      "financiamento", "modalidade"]

# Se a lista nova tiver menos que esta fração da anterior, é tratada como suspeita.
FRACAO_MINIMA = 0.5
MINIMO_PARA_SUSPEITAR = 50

RE_CABECALHO = re.compile(r"^\s*N.{0,2}\s*do\s+im", re.IGNORECASE)
RE_GERACAO = re.compile(r"Data de gera\S+o:\s*;?\s*(\d{2}/\d{2}/\d{4})", re.IGNORECASE)


def numero_br(texto):
    """'60.322,76' -> '60322.76'. Devolve o texto original se não for número."""
    t = texto.strip()
    if not t:
        return ""
    if "," in t:
        t = t.replace(".", "").replace(",", ".")
    try:
        float(t)
    except ValueError:
        return texto.strip()
    return t


def ler_bruta(caminho):
    """Lê uma lista bruta da Caixa. Devolve (situacao, data_geracao, linhas)."""
    if not caminho.exists():
        return "ausente", None, []
    bruto = caminho.read_bytes()
    if not bruto.strip():
        return "vazia", None, []
    texto = bruto.decode("cp1252", errors="replace")
    linhas = texto.splitlines()

    data_geracao = None
    indice_cabecalho = None
    for i, linha in enumerate(linhas[:15]):
        if data_geracao is None:
            achou = RE_GERACAO.search(linha)
            if achou:
                data_geracao = achou.group(1)
        if RE_CABECALHO.match(linha):
            indice_cabecalho = i
            break
    if indice_cabecalho is None:
        return "sem_cabecalho", data_geracao, []

    registros = []
    for linha in linhas[indice_cabecalho + 1:]:
        if not linha.strip():
            continue
        campos = linha.split(";")
        if len(campos) < 12:
            continue
        # A descrição é o único campo de texto livre: se tiver ';', junta o miolo.
        fixos_inicio = [c.strip() for c in campos[:9]]
        modalidade = campos[-2].strip()
        link = campos[-1].strip()
        descricao = ";".join(campos[9:-2]).strip()
        numero = fixos_inicio[0]
        if not numero or not numero[0].isdigit():
            continue
        registros.append({
            "numero_imovel": numero,
            "uf": fixos_inicio[1],
            "cidade": fixos_inicio[2],
            "bairro": fixos_inicio[3],
            "endereco": " ".join(fixos_inicio[4].split()),
            "preco": numero_br(fixos_inicio[5]),
            "valor_avaliacao": numero_br(fixos_inicio[6]),
            "desconto_pct": numero_br(fixos_inicio[7]),
            "financiamento": fixos_inicio[8],
            "descricao": " ".join(descricao.split()),
            "modalidade": modalidade,
            "link": link,
        })
    if not registros:
        return "vazia", data_geracao, []
    # Um mesmo número pode se repetir na lista; fica a última ocorrência.
    por_numero = {r["numero_imovel"]: r for r in registros}
    ordenados = [por_numero[n] for n in sorted(por_numero)]
    return "ok", data_geracao, ordenados


def ler_normalizada(caminho):
    if not caminho.exists():
        return None
    with caminho.open(encoding="utf-8", newline="") as f:
        return {r["numero_imovel"]: r for r in csv.DictReader(f)}


def gravar_normalizada(caminho, registros):
    caminho.parent.mkdir(parents=True, exist_ok=True)
    with caminho.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUNAS, lineterminator="\n")
        w.writeheader()
        w.writerows(registros)


def comparar(anterior, novos, uf, data_coleta):
    """Lista de mudanças entre a versão anterior (dict) e a nova (lista)."""
    mudancas = []
    atual = {r["numero_imovel"]: r for r in novos}

    def base(r, tipo, campo="", de="", para=""):
        return {
            "data_coleta": data_coleta, "uf": uf,
            "numero_imovel": r["numero_imovel"], "mudanca": tipo,
            "campo": campo, "valor_anterior": de, "valor_novo": para,
            "cidade": r["cidade"], "bairro": r["bairro"],
            "preco_atual": r["preco"], "modalidade_atual": r["modalidade"],
            "link": r["link"],
        }

    for numero, r in atual.items():
        if numero not in anterior:
            mudancas.append(base(r, "novo"))
            continue
        antes = anterior[numero]
        for campo in CAMPOS_MONITORADOS:
            if antes.get(campo, "") != r[campo]:
                mudancas.append(base(r, "alterado", campo, antes.get(campo, ""), r[campo]))
    for numero, antes in anterior.items():
        if numero not in atual:
            mudancas.append(base(antes, "removido"))
    return mudancas


COLUNAS_MUDANCAS = ["data_coleta", "uf", "numero_imovel", "mudanca", "campo",
                    "valor_anterior", "valor_novo", "cidade", "bairro",
                    "preco_atual", "modalidade_atual", "link"]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--brutas", required=True, help="pasta com as Lista_imoveis_UF.csv baixadas")
    ap.add_argument("--repo", required=True, help="raiz do repositório")
    ap.add_argument("--data", help="data da coleta (AAAA-MM-DD); padrão: hoje em São Paulo")
    args = ap.parse_args()

    brutas = pathlib.Path(args.brutas)
    repo = pathlib.Path(args.repo)
    agora = datetime.datetime.now(ZoneInfo("America/Sao_Paulo"))
    data_coleta = args.data or agora.strftime("%Y-%m-%d")

    pasta_atual = repo / "dados" / "caixa" / "atual"
    pasta_mudancas = repo / "dados" / "caixa" / "mudancas"
    arq_status = repo / "dados" / "caixa" / "status.json"

    status = {"ufs": {}}
    if arq_status.exists():
        status = json.loads(arq_status.read_text(encoding="utf-8"))
        status.setdefault("ufs", {})

    todas_mudancas = []
    resumo = {"data_coleta": data_coleta, "ufs": {}, "totais": {
        "atualizadas": 0, "carga_inicial": 0, "sem_mudanca": 0, "vazias": 0,
        "suspeitas": 0, "ausentes": 0, "novos": 0, "removidos": 0, "alterados": 0}}

    for uf in UFS:
        situacao, data_geracao, registros = ler_bruta(brutas / f"Lista_imoveis_{uf}.csv")
        info = status["ufs"].setdefault(uf, {})
        linha = {"situacao": situacao, "data_geracao": data_geracao,
                 "imoveis": len(registros)}

        if situacao != "ok":
            chave = {"ausente": "ausentes"}.get(situacao, "vazias")
            resumo["totais"][chave] += 1
            info["situacao_ultima_coleta"] = situacao
            info["ultima_tentativa"] = data_coleta
            resumo["ufs"][uf] = linha
            continue

        destino = pasta_atual / f"{uf}.csv"
        anterior = ler_normalizada(destino)

        if (anterior is not None and len(anterior) >= MINIMO_PARA_SUSPEITAR
                and len(registros) < FRACAO_MINIMA * len(anterior)):
            linha["situacao"] = "suspeita"
            linha["imoveis_anterior"] = len(anterior)
            resumo["totais"]["suspeitas"] += 1
            info["situacao_ultima_coleta"] = "suspeita"
            info["ultima_tentativa"] = data_coleta
            resumo["ufs"][uf] = linha
            continue

        if anterior is None:
            linha["situacao"] = "carga_inicial"
            resumo["totais"]["carga_inicial"] += 1
        else:
            mudancas = comparar(anterior, registros, uf, data_coleta)
            contagem = {"novo": 0, "removido": 0, "alterado": 0}
            for m in mudancas:
                contagem[m["mudanca"]] += 1
            linha.update(novos=contagem["novo"], removidos=contagem["removido"],
                         alterados=contagem["alterado"])
            resumo["totais"]["novos"] += contagem["novo"]
            resumo["totais"]["removidos"] += contagem["removido"]
            resumo["totais"]["alterados"] += contagem["alterado"]
            todas_mudancas.extend(mudancas)
            if mudancas:
                resumo["totais"]["atualizadas"] += 1
            else:
                linha["situacao"] = "sem_mudanca"
                resumo["totais"]["sem_mudanca"] += 1

        gravar_normalizada(destino, registros)
        info.update(data_geracao=data_geracao, imoveis=len(registros),
                    ultima_coleta_boa=data_coleta, ultima_tentativa=data_coleta,
                    situacao_ultima_coleta="ok")
        resumo["ufs"][uf] = linha

    if todas_mudancas:
        pasta_mudancas.mkdir(parents=True, exist_ok=True)
        arq = pasta_mudancas / f"{data_coleta}.csv"
        existentes = []
        if arq.exists():
            with arq.open(encoding="utf-8", newline="") as f:
                existentes = list(csv.DictReader(f))
        with arq.open("w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=COLUNAS_MUDANCAS, lineterminator="\n")
            w.writeheader()
            w.writerows(existentes + todas_mudancas)

    status["atualizado_em"] = agora.isoformat(timespec="seconds")
    status["total_imoveis"] = sum(v.get("imoveis", 0) for v in status["ufs"].values())
    arq_status.parent.mkdir(parents=True, exist_ok=True)
    arq_status.write_text(json.dumps(status, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
                          encoding="utf-8")

    resumo["total_imoveis_no_repositorio"] = status["total_imoveis"]
    json.dump(resumo, sys.stdout, ensure_ascii=False, indent=2)
    print()


if __name__ == "__main__":
    main()
