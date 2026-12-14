#!/usr/bin/env python3
"""Confere os dados montados para a página contra o arquivo da Caixa, linha a linha.

É a última barreira antes de publicar: se a página fosse mostrar preço, avaliação, desconto,
financiamento, modalidade ou estado diferente do arquivo, ou imóvel que não está nele, para aqui.

Uso:
  conferir_publicacao.py --data PASTA/data [--lista ARQUIVO_DA_CAIXA.csv ...] [--anterior PASTA/data]
                         [--ufs "RJ SP ..."] [--resumo ARQ.json]

Com --ufs, só esses estados são comparados com o arquivo (os que a coleta aceitou). Sem --lista, confere só a coerência dos dados montados. Com --anterior (a pasta data/ que está
no ar), conta quem entrou, quem saiu e quem mudou de preço, avaliação, desconto, financiamento
ou modalidade. Só usa a biblioteca padrão.
"""

import argparse
import collections
import json
import pathlib
import sys

FORA_TOLERADO = 25          # imóveis do arquivo que podem ficar fora da página (cidade que não é município no IBGE)
MINIMO_NO_PAIS = 3000       # menos que isso na página inteira: algo se perdeu


def num(t):
    t = t.strip()
    return float(t.replace(".", "").replace(",", ".")) if "," in t else float(t)


def ler_lista(caminho):
    texto = pathlib.Path(caminho).read_bytes().decode("cp1252")
    linhas = texto.splitlines()
    inicio = next((n for n, l in enumerate(linhas) if l.replace(" ", "").lower().startswith(("n°doimóvel;uf", "nºdoimóvel;uf"))), None)
    if inicio is None:
        raise SystemExit(f"{caminho}: não achei o cabeçalho das colunas da lista da Caixa")
    caixa = {}
    for l in linhas[inicio + 1:]:
        if not l.strip():
            continue
        c = l.split(";")
        i = c[0].strip()
        if i in caixa:
            raise SystemExit(f"{caminho}: o imóvel {i} aparece duas vezes")
        caixa[i] = {"uf": c[1].strip(), "preco": num(c[5]), "aval": num(c[6]), "desc": float(c[7].strip().replace(",", ".")),
                    "fin": c[8].strip().lower().startswith("s"), "mod": c[-2].strip()}
    return caixa


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--data", required=True)
    ap.add_argument("--lista", nargs="*", default=[])
    ap.add_argument("--anterior", default="")
    ap.add_argument("--ufs", default="", help="estados do arquivo que entraram (separados por espaço); padrão: todos os do arquivo")
    ap.add_argument("--resumo", default="")
    args = ap.parse_args()
    pasta = pathlib.Path(args.data)
    imoveis = json.loads((pasta / "imoveis.json").read_text(encoding="utf-8"))
    meta = json.loads((pasta / "meta.json").read_text(encoding="utf-8"))
    for nome in ("malha.json", "referencias.json"):
        json.loads((pasta / nome).read_text(encoding="utf-8"))
    pag = {r["i"]: r for r in imoveis}
    falhas = []
    if len(pag) != len(imoveis):
        falhas.append("há número de imóvel repetido nos dados montados")
    if meta.get("imoveis") != len(imoveis):
        falhas.append(f"meta.json diz {meta.get('imoveis')} imóveis e imoveis.json tem {len(imoveis)}")
    if meta.get("uf") == "BR" and len(imoveis) < MINIMO_NO_PAIS:
        falhas.append(f"só {len(imoveis)} imóveis no país inteiro")
    soma = sum(v.get("imoveis", 0) for v in meta.get("estados", {}).values())
    if soma != len(imoveis):
        falhas.append(f"a soma por estado ({soma}) não bate com o total ({len(imoveis)})")
    for r in imoveis[:: max(1, len(imoveis) // 400)]:
        if not (r.get("p", 0) > 0 and 0 <= r["c"] < len(meta["cidades"]) and 0 <= r["m"] < len(meta["modalidades"])):
            falhas.append(f"imóvel {r['i']} com campo fora do esperado")
            break

    relato = {"total": len(imoveis), "data_geracao": meta.get("data_geracao")}
    if args.lista:
        caixa = {}
        for arq in args.lista:
            caixa.update(ler_lista(arq))
        ufs = {c["uf"] for c in caixa.values()}
        if args.ufs.strip():
            ufs &= set(args.ufs.split())
            caixa = {i: c for i, c in caixa.items() if c["uf"] in ufs}
        da_pagina = {i: r for i, r in pag.items() if meta["cidades_uf"][r["c"]] in ufs}
        fora = sorted(set(caixa) - set(da_pagina))
        sobra = sorted(set(da_pagina) - set(caixa))
        if len(fora) > FORA_TOLERADO:
            falhas.append(f"{len(fora)} imóveis do arquivo ficaram fora da página (ex.: {', '.join(fora[:5])})")
        if sobra:
            falhas.append(f"{len(sobra)} imóveis na página que não estão no arquivo (ex.: {', '.join(sobra[:5])})")
        erros = collections.Counter()
        for i, r in da_pagina.items():
            c = caixa.get(i)
            if not c:
                continue
            if abs(r["p"] - c["preco"]) > 0.005: erros["preço"] += 1
            if abs(r["a"] - c["aval"]) > 0.005: erros["avaliação"] += 1
            if abs(r.get("d", 0) - c["desc"]) > 0.005: erros["desconto"] += 1
            if bool(r.get("f", 0)) != c["fin"]: erros["financiamento"] += 1
            if meta["modalidades"][r["m"]] != c["mod"]: erros["modalidade"] += 1
        if erros:
            falhas.append("campos diferentes do arquivo: " + ", ".join(f"{k} em {v}" for k, v in erros.items()))
        relato.update(no_arquivo=len(caixa), estados_no_arquivo=len(ufs), fora_da_pagina=fora)
    velha = pathlib.Path(args.anterior) if args.anterior else None
    if velha and (velha / "imoveis.json").exists() and (velha / "meta.json").exists():
        antes = {r["i"]: r for r in json.loads((velha / "imoveis.json").read_text(encoding="utf-8"))}
        mod_antes = json.loads((velha / "meta.json").read_text(encoding="utf-8"))["modalidades"]

        def condicao(r, modalidades):
            return (r.get("p"), r.get("a"), r.get("d", 0), bool(r.get("f", 0)), modalidades[r["m"]])
        juntos = set(antes) & set(pag)
        relato.update(novos=len(set(pag) - set(antes)), removidos=len(set(antes) - set(pag)),
                      alterados=sum(1 for i in juntos if condicao(antes[i], mod_antes) != condicao(pag[i], meta["modalidades"])))
    relato["falhas"] = falhas
    if args.resumo:
        pathlib.Path(args.resumo).write_text(json.dumps({k: relato[k] for k in ("total", "novos", "removidos", "alterados") if k in relato}), encoding="utf-8")
    print(json.dumps(relato, ensure_ascii=False))
    if falhas:
        sys.exit(1)


if __name__ == "__main__":
    main()
