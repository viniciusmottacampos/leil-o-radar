#!/usr/bin/env python3
"""Valida as listas da Caixa e atualiza o repositório.

Recebe os arquivos como a Caixa publica, em qualquer combinação:
  - a lista de um estado (Lista_imoveis_SP.csv);
  - a lista nacional, da opção "Todos" (Lista_imoveis_geral.csv);
  - cópias com outro nome (por exemplo "Lista_imoveis_RJ (1).csv").
O estado de cada imóvel vem da coluna UF, não do nome do arquivo.

Para cada estado:
  - lista vazia, sem cabeçalho ou suspeita (encolheu demais) é descartada,
    e o repositório fica com a última versão boa;
  - a versão normalizada vai para dados/caixa/atual/UF.csv (UTF-8, ordenada);
  - o que mudou vai para dados/caixa/mudancas/AAAA-MM-DD.csv
    (imóvel novo, imóvel que saiu, preço/avaliação/desconto/modalidade alterados);
  - dados/caixa/status.json guarda a situação de cada estado.

Uso:
  processar_listas.py --brutas PASTA_OU_ARQUIVOS... --repo RAIZ_DO_REPOSITORIO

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
RE_GERACAO = re.compile(r"Data de gera\S+o:\s*;?\s*(\d{2})/(\d{2})/(\d{4})", re.IGNORECASE)
RE_UF_NO_NOME = re.compile(r"Lista_imoveis_([A-Z]{2})(?![A-Za-z])")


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
    """Lê uma lista da Caixa. Devolve (situacao, data_geracao_iso, registros)."""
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
                dia, mes, ano = achou.groups()
                data_geracao = f"{ano}-{mes}-{dia}"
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
        inicio = [c.strip() for c in campos[:9]]
        numero = inicio[0]
        uf = inicio[1].upper()
        if not numero or not numero[0].isdigit() or uf not in UFS:
            continue
        registros.append({
            "numero_imovel": numero,
            "uf": uf,
            "cidade": inicio[2],
            "bairro": inicio[3],
            "endereco": " ".join(inicio[4].split()),
            "preco": numero_br(inicio[5]),
            "valor_avaliacao": numero_br(inicio[6]),
            "desconto_pct": numero_br(inicio[7]),
            "financiamento": inicio[8],
            "descricao": " ".join(";".join(campos[9:-2]).split()),
            "modalidade": campos[-2].strip(),
            "link": campos[-1].strip(),
        })
    if not registros:
        return "vazia", data_geracao, []
    return "ok", data_geracao, registros


def arquivos_de_entrada(entradas):
    arquivos = []
    for entrada in entradas:
        p = pathlib.Path(entrada)
        if p.is_dir():
            arquivos.extend(sorted(f for f in p.iterdir()
                                   if f.is_file() and f.suffix.lower() == ".csv"))
        elif p.is_file():
            arquivos.append(p)
    return arquivos


def juntar_por_uf(arquivos):
    """Agrupa os imóveis por estado, escolhendo a fonte mais recente de cada um.

    Devolve (por_uf, vazias, lidos): por_uf[uf] = (data_geracao, registros);
    vazias = estados cujo arquivo próprio veio vazio; lidos = relato por arquivo.
    """
    candidatos = {}
    vazias = set()
    lidos = []
    for arq in arquivos:
        situacao, data_geracao, registros = ler_bruta(arq)
        lidos.append({"arquivo": arq.name, "situacao": situacao,
                      "data_geracao": data_geracao, "imoveis": len(registros)})
        if situacao != "ok":
            achou = RE_UF_NO_NOME.search(arq.name)
            if achou and achou.group(1) in UFS:
                vazias.add(achou.group(1))
            continue
        grupos = {}
        for r in registros:
            grupos.setdefault(r["uf"], {})[r["numero_imovel"]] = r
        for uf, por_numero in grupos.items():
            chave = (data_geracao or "", len(por_numero))
            if uf not in candidatos or chave > candidatos[uf][0]:
                candidatos[uf] = (chave, data_geracao,
                                  [por_numero[n] for n in sorted(por_numero)])
    por_uf = {uf: (c[1], c[2]) for uf, c in candidatos.items()}
    return por_uf, vazias - set(por_uf), lidos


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


COLUNAS_MUDANCAS = ["data_coleta", "uf", "numero_imovel", "mudanca", "campo",
                    "valor_anterior", "valor_novo", "cidade", "bairro",
                    "preco_atual", "modalidade_atual", "link"]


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


def titulo_da_coleta(resumo):
    """Uma linha para o título do commit."""
    t = resumo["totais"]
    partes = []
    if t["carga_inicial"]:
        partes.append(f"primeira carga de {t['carga_inicial']} estado(s)")
    if t["novos"] or t["removidos"] or t["alterados"]:
        partes.append(f"{t['novos']} novos, {t['removidos']} removidos, "
                      f"{t['alterados']} alterações")
    if not partes:
        partes.append("sem mudanças")
    problemas = t["vazias"] + t["suspeitas"] + t.get("antigas", 0)
    if problemas:
        partes.append(f"{problemas} estado(s) com lista vazia ou suspeita")
    return f"Coleta {resumo['data_coleta']}: " + "; ".join(partes)


NOMES_SITUACAO = {
    "ok": "atualizado", "carga_inicial": "primeira carga",
    "sem_mudanca": "sem mudanças", "vazia": "lista vazia (mantida a anterior)",
    "suspeita": "lista suspeita (mantida a anterior)", "ausente": "não veio",
    "antiga": "lista mais antiga que a guardada (mantida a guardada)",
}


def markdown_da_coleta(resumo):
    """Relato legível da coleta, para o resumo da execução."""
    t = resumo["totais"]
    linhas = [f"## {titulo_da_coleta(resumo)}", "",
              f"Imóveis no repositório: **{resumo['total_imoveis_no_repositorio']}**", "",
              "| Estado | Situação | Imóveis | Novos | Removidos | Alterações |",
              "| --- | --- | ---: | ---: | ---: | ---: |"]
    for uf, d in resumo["ufs"].items():
        if d["situacao"] == "ausente":
            continue
        linhas.append(f"| {uf} | {NOMES_SITUACAO.get(d['situacao'], d['situacao'])} | "
                      f"{d.get('imoveis', '')} | {d.get('novos', '')} | "
                      f"{d.get('removidos', '')} | {d.get('alterados', '')} |")
    if t["ausentes"]:
        linhas += ["", f"Estados que não vieram nesta coleta: {t['ausentes']}."]
    linhas += ["", "Arquivos lidos:"]
    for a in resumo["arquivos"]:
        linhas.append(f"- `{a['arquivo']}`: {a['situacao']}, {a['imoveis']} imóveis"
                      + (f", gerado em {a['data_geracao']}" if a["data_geracao"] else ""))
    return "\n".join(linhas) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--brutas", required=True, nargs="+",
                    help="pasta com as listas baixadas, ou os próprios arquivos")
    ap.add_argument("--repo", required=True, help="raiz do repositório")
    ap.add_argument("--data", help="data da coleta (AAAA-MM-DD); padrão: hoje em São Paulo")
    ap.add_argument("--titulo", help="arquivo onde gravar o título da coleta (uma linha)")
    ap.add_argument("--markdown", help="arquivo onde gravar o relato da coleta em Markdown")
    args = ap.parse_args()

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

    por_uf, vazias, lidos = juntar_por_uf(arquivos_de_entrada(args.brutas))

    todas_mudancas = []
    resumo = {"data_coleta": data_coleta, "arquivos": lidos, "ufs": {}, "totais": {
        "atualizadas": 0, "carga_inicial": 0, "sem_mudanca": 0, "vazias": 0,
        "suspeitas": 0, "antigas": 0, "ausentes": 0, "novos": 0, "removidos": 0, "alterados": 0}}

    for uf in UFS:
        info = status["ufs"].setdefault(uf, {})
        if uf not in por_uf:
            situacao = "vazia" if uf in vazias else "ausente"
            resumo["totais"]["vazias" if situacao == "vazia" else "ausentes"] += 1
            info["situacao_ultima_coleta"] = situacao
            info["ultima_tentativa"] = data_coleta
            resumo["ufs"][uf] = {"situacao": situacao}
            continue

        data_geracao, registros = por_uf[uf]
        linha = {"situacao": "ok", "data_geracao": data_geracao, "imoveis": len(registros)}
        destino = pasta_atual / f"{uf}.csv"
        anterior = ler_normalizada(destino)

        # lista gerada antes da que já está guardada: não volta no tempo
        if anterior is not None and data_geracao and info.get("data_geracao") and data_geracao < info["data_geracao"]:
            linha["situacao"] = "antiga"
            linha["data_guardada"] = info["data_geracao"]
            resumo["totais"]["antigas"] += 1
            info["ultima_tentativa"] = data_coleta
            resumo["ufs"][uf] = linha
            continue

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
    if args.titulo:
        pathlib.Path(args.titulo).write_text(titulo_da_coleta(resumo) + "\n", encoding="utf-8")
    if args.markdown:
        pathlib.Path(args.markdown).write_text(markdown_da_coleta(resumo), encoding="utf-8")
    json.dump(resumo, sys.stdout, ensure_ascii=False, indent=2)
    print()


if __name__ == "__main__":
    main()
