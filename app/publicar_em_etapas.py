#!/usr/bin/env python3
"""Planeja a troca do mapa da página publicada em etapas.

O mapa passa de 180 MB, e uma versão publicada da página aceita no máximo
256 MiB: o mapa novo não cabe ao lado do antigo. Este programa reparte a troca em
etapas que cabem, e em cada uma a página no ar fica coerente:

  - os pacotes novos têm outro nome (empacotar_brasil.py --marca), então sobem sem
    passar por cima dos antigos;
  - cada etapa leva um índice misto: os pedaços do mapa cujo pacote novo já subiu
    apontam para ele, os outros continuam no pacote antigo;
  - o pacote antigo que o índice não usa mais sai na mesma etapa.

Uso:
  publicar_em_etapas.py INDICE_NO_AR PASTA_MONTADA PASTA_DO_PLANO [--no-ar ARQUIVO ...]

  INDICE_NO_AR     o mapa/indice.json que está publicado agora
  PASTA_MONTADA    a página nova, pronta (com mapa/indice.json e os pacotes novos)
  PASTA_DO_PLANO   onde gravar NN/indice.json de cada etapa e o plano.json
  --no-ar          pacotes novos que já subiram numa tentativa anterior

Cada etapa do plano.json é uma publicação: "subir" (arquivos), "indice" (vai como
mapa/indice.json) e "remover" (caminhos que saem). Os arquivos de data/ sobem com a
primeira etapa. Só usa a biblioteca padrão do Python.
"""

import argparse
import json
import pathlib

TETO = 256 * 1024 * 1024          # o máximo que uma versão publicada guarda
FOLGA = 6_000_000                 # distância que o plano mantém do teto
POR_CHAMADA = 56_000_000          # uma publicação aceita até 64 MiB


def arquivos_de(indice):
    """nome do pacote -> bytes, na ordem em que os níveis aparecem (rua por último no índice, primeiro aqui)."""
    vistos = {}
    for nivel in reversed(indice["niveis"]):
        for nome, tamanho in sorted({(v[0], v[1]) for v in nivel["pacotes"].values()}):
            vistos.setdefault(nome, tamanho)
    return vistos


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("indice_no_ar")
    ap.add_argument("pasta")
    ap.add_argument("plano")
    ap.add_argument("--no-ar", nargs="*", default=[])
    args = ap.parse_args()
    pasta, saida = pathlib.Path(args.pasta), pathlib.Path(args.plano)
    velho = json.loads(pathlib.Path(args.indice_no_ar).read_text(encoding="utf-8"))
    novo = json.loads((pasta / "mapa" / "indice.json").read_text(encoding="utf-8"))
    velhos, novos = arquivos_de(velho), arquivos_de(novo)
    for nome in novos:
        novos[nome] = (pasta / "mapa" / nome).stat().st_size
    repetidos = sorted(n for n in set(velhos) & set(novos) if n != "base.json")
    if repetidos:
        raise SystemExit("pacote novo com o nome de um antigo (" + ", ".join(repetidos[:4]) +
                         "...): empacote de novo com --marca, para os dois conviverem")
    chave_velha = {n["nome"]: n["pacotes"] for n in velho["niveis"]}
    fora_do_mapa = sum(f.stat().st_size for f in pasta.rglob("*") if f.is_file() and f.parent.name != "mapa")
    fora_do_mapa = int(fora_do_mapa * 1.1)           # os dados antigos podem ser um pouco maiores que os novos

    no_ar = dict(velhos)
    subiram = set()
    for nome in args.no_ar:
        nome = pathlib.Path(nome).name
        no_ar[nome] = novos[nome]
        subiram.add(nome)
    fila = [n for n in novos if n not in subiram]

    def indice_misto():
        d = {"versao": novo.get("versao", ""), "niveis": []}
        for nivel in novo["niveis"]:
            pacotes = {}
            for chave, v in nivel["pacotes"].items():
                if v[0] in subiram:
                    pacotes[chave] = v
                elif chave in chave_velha.get(nivel["nome"], {}):
                    pacotes[chave] = chave_velha[nivel["nome"]][chave]
            d["niveis"].append({"nome": nivel["nome"], "zmin": nivel["zmin"], "zmax": nivel["zmax"],
                                "zchave": nivel["zchave"], "pacotes": pacotes})
        d["total_bytes"] = sum({v[0]: v[1] for n in d["niveis"] for v in n["pacotes"].values()}.values())
        return d

    def total():
        return sum(no_ar.values()) + fora_do_mapa + 100_000

    plano = []
    print(f"no ar agora: {total() / 1e6:.1f} MB; teto {TETO / 1e6:.1f} MB")
    while True:
        lote, tamanho = [], 0
        while fila and tamanho + novos[fila[0]] <= POR_CHAMADA and total() + tamanho + novos[fila[0]] <= TETO - FOLGA:
            tamanho += novos[fila[0]]
            lote.append(fila.pop(0))
        if fila and not lote:
            raise SystemExit(f"não cabe nem {fila[0]} ({novos[fila[0]] / 1e6:.1f} MB) abaixo do teto: "
                             "tire antes do ar algum nível do mapa antigo")
        for nome in lote:
            no_ar[nome] = novos[nome]
            subiram.add(nome)
        indice = indice_misto() if fila else novo
        usados = {v[0] for n in indice["niveis"] for v in n["pacotes"].values()}
        assert usados <= set(no_ar), sorted(usados - set(no_ar))[:5]
        remover = sorted(n for n in no_ar if n not in usados and n not in novos)
        for nome in remover:
            del no_ar[nome]
        numero = len(plano) + 1
        (saida / f"{numero:02d}").mkdir(parents=True, exist_ok=True)
        arq = saida / f"{numero:02d}" / "indice.json"
        arq.write_text(json.dumps(indice, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        plano.append({
            "etapa": numero,
            "subir": [{"as": f"mapa/{n}", "path": str((pasta / "mapa" / n).resolve())} for n in lote],
            "indice": str(arq.resolve()),
            "remover": [f"mapa/{n}" for n in remover],
            "com_os_dados": numero == 1,
            "ultima": not fila,
        })
        print(f"etapa {numero}: sobem {len(lote)} pacotes ({tamanho / 1e6:.1f} MB), saem {len(remover)} antigos; "
              f"fica {total() / 1e6:.1f} MB")
        if not fila:
            break
    assert set(no_ar) == set(novos), "sobrou pacote antigo no ar"
    (saida / "plano.json").write_text(json.dumps(plano, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(plano)} publicações; no fim ficam {len(no_ar)} pacotes de mapa")


if __name__ == "__main__":
    main()
