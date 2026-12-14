#!/usr/bin/env python3
"""Prepara o que o aplicativo hospedeiro (MCF Capital App) copia para si: os dados e o mapa
prontos, com um manifesto.

Uso:
  publicar.py --data PASTA/data --saida PASTA
              (--mapa PASTA/mapa [--ramo-mapa NOME] | --manifesto-anterior ARQ)
              [--mercado dados/mercado.json] [--lista-id UUID]

  --data                a pasta data/ que o motor/montar_dados.py gravou
  --mercado             as pesquisas de preço de mercado do repositório: viram data/mercado.json
                        (o app/montar.py faz o mesmo quando monta a página solta)
  --mapa                a pasta com os pacotes do mapa (geo/empacotar_brasil.py): o mapa vai junto
  --manifesto-anterior  sem mapa novo: o manifesto que está publicado, de onde o mapa é reaproveitado
  --saida               recebe  dados/  (manifesto.json e data/: é o ramo "publicado")
                                mapa/   (só com --mapa: é o ramo do recorte, mapa-<marca>)

O manifesto lista cada arquivo com tamanho e SHA-256; o aplicativo confere um por um antes de
trocar a versão no ar. Os arquivos grandes de data/ vão também compactados (.gz), e a página
hospedada abre o compactado. A versão sai do conteúdo: publicar a mesma coisa dá a mesma versão.
O mapa tem identificação própria (marca do recorte + resumo do conteúdo): duas versões seguidas
dos dados com o mesmo mapa não fazem o aplicativo copiar o mapa de novo.
Só usa a biblioteca padrão do Python.
"""

import argparse
import datetime
import gzip
import hashlib
import io
import json
import pathlib
import re
import shutil

GZ_A_PARTIR_DE = 300_000


def sha(b):
    return hashlib.sha256(b).hexdigest()


def resumo(arquivos):
    return hashlib.sha256("\n".join(f"{a['caminho']} {a['sha256']}" for a in arquivos).encode()).hexdigest()


def compactar(b):
    saida = io.BytesIO()
    with gzip.GzipFile(fileobj=saida, mode="wb", compresslevel=9, mtime=0) as f:      # sem hora: o mesmo conteúdo dá o mesmo arquivo
        f.write(b)
    return saida.getvalue()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--data", required=True)
    ap.add_argument("--saida", required=True)
    ap.add_argument("--mapa", default="")
    ap.add_argument("--ramo-mapa", default="")
    ap.add_argument("--manifesto-anterior", default="")
    ap.add_argument("--mercado", default="")
    ap.add_argument("--lista-id", default="")
    args = ap.parse_args()
    if bool(args.mapa) == bool(args.manifesto_anterior):
        raise SystemExit("informe --mapa (mapa novo) ou --manifesto-anterior (reaproveitar o mapa publicado), um dos dois")
    data, saida = pathlib.Path(args.data), pathlib.Path(args.saida)
    for sub in ("dados", "mapa"):
        if (saida / sub).exists():
            shutil.rmtree(saida / sub)
    (saida / "dados" / "data").mkdir(parents=True)

    arquivos, gz = [], []

    def entra(caminho, conteudo, pasta):
        (saida / pasta / caminho).write_bytes(conteudo)
        arquivos.append({"caminho": caminho, "bytes": len(conteudo), "sha256": sha(conteudo)})

    conteudos = {f.name: f.read_bytes() for f in data.glob("*.json")}
    if args.mercado:
        arq = pathlib.Path(args.mercado)
        pesquisas = json.loads(arq.read_text(encoding="utf-8")) if arq.exists() else {}
        conteudos["mercado.json"] = json.dumps(pesquisas, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    for nome in ("imoveis.json", "meta.json", "malha.json", "referencias.json", "mercado.json"):
        if nome not in conteudos:
            raise SystemExit(f"falta data/{nome}")
    for nome in sorted(conteudos):
        b = conteudos[nome]
        json.loads(b)                                   # arquivo quebrado não sai daqui
        entra(f"data/{nome}", b, "dados")
        if len(b) >= GZ_A_PARTIR_DE:
            entra(f"data/{nome}.gz", compactar(b), "dados")
            gz.append(f"data/{nome}")

    if args.mapa:
        pasta_mapa = pathlib.Path(args.mapa)
        (saida / "mapa" / "mapa").mkdir(parents=True)
        indice = json.loads((pasta_mapa / "indice.json").read_text(encoding="utf-8"))
        pacotes = sorted({v[0] for n in indice["niveis"] for v in n["pacotes"].values()} | {"indice.json"})
        do_mapa = len(arquivos)
        for nome in pacotes:
            entra(f"mapa/{nome}", (pasta_mapa / nome).read_bytes(), "mapa")
        marcas = sorted({m.group(1) for p in pacotes for m in [re.search(r"-(\w+)\.json$", p)] if m and p != "indice.json"})
        marca = marcas[-1] if marcas else str(indice.get("versao", "0"))
        mapa = {"id": f"{marca}-{resumo(arquivos[do_mapa:])[:8]}", "ramo": args.ramo_mapa or f"mapa-{marca}"}
        (saida / "mapa" / "LEIA-ME.md").write_text(
            f"Pacotes do mapa-base do Radar (recorte {mapa['id']}), gerados por geo/empacotar_brasil.py. "
            "O aplicativo copia daqui o que o manifesto do ramo `publicado` indica.\n", encoding="utf-8")
    else:
        velho = json.loads(pathlib.Path(args.manifesto_anterior).read_text(encoding="utf-8"))
        mapa = velho["mapa"]
        arquivos += [a for a in velho["arquivos"] if a["caminho"].startswith("mapa/")]
        if not any(a["caminho"] == "mapa/indice.json" for a in arquivos):
            raise SystemExit("o manifesto anterior não tem o mapa")

    meta = json.loads((data / "meta.json").read_text(encoding="utf-8"))
    versao = f"{str(meta.get('data_geracao', '')).replace('-', '')}-{resumo(arquivos)[:10]}"
    manifesto = {
        "formato": 2,
        "versao": versao,
        "gerado_em": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "lista": {"data_geracao": meta.get("data_geracao"), "imoveis": meta.get("imoveis")},
        "lista_id": args.lista_id or None,
        "gz": gz,
        "mapa": mapa,
        "arquivos": arquivos,
    }
    (saida / "dados" / "manifesto.json").write_text(json.dumps(manifesto, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    total = sum(a["bytes"] for a in arquivos)
    print(json.dumps({"versao": versao, "mapa": mapa, "mapa_novo": bool(args.mapa), "arquivos": len(arquivos), "MB": round(total / 1e6, 1),
                      "dados_MB": round(sum(a["bytes"] for a in arquivos if a["caminho"].startswith("data/")) / 1e6, 1), "gz": gz}, ensure_ascii=False))


if __name__ == "__main__":
    main()
