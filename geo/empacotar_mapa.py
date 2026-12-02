#!/usr/bin/env python3
"""Reparte o mapa-base em pacotes pequenos, para a página baixar só o que mostra.

Entrada: a pasta que o mapa_base.sh gera (estado.pmtiles, d10-*.pmtiles).
Saída, em quatro níveis, tudo em JSON (o formato que a página publicada aceita):
  base.json         zoom 0 a 8, o estado inteiro (carrega junto com a página)
  z9.json           zoom 9, o estado inteiro (carrega ao aproximar)
  m9-X-Y.json       zoom 10 a 12, um pacote por quadrado de zoom 9
  d11-X-Y.json      zoom 13 e 14, um pacote por quadrado de zoom 11
  indice.json       diz em que pacote está cada pedaço

Cada pacote é um dicionário "z/x/y" -> quadrado vetorial (MVT) compactado com
gzip e escrito em base64. As camadas que o desenho do mapa não usa ficam de fora.

Com --nomes, grava também os nomes escritos no mapa (ruas, bairros, lugares)
que têm acento: servem para devolver os acentos que a lista da Caixa não traz.

Uso:
  empacotar_mapa.py PASTA_DE_ENTRADA PASTA_DE_SAIDA [--nomes geo/nomes-UF.json]
"""

import base64
import collections
import gzip
import json
import pathlib
import re
import sys
import unicodedata

from pmtiles.reader import MmapSource, Reader, all_tiles
from pmtiles.tile import Compression, TileType

NIVEIS = [
    {"nome": "base", "zmin": 0, "zmax": 8, "zchave": 0, "prefixo": "base"},
    {"nome": "regiao", "zmin": 9, "zmax": 9, "zchave": 0, "prefixo": "z9"},
    {"nome": "medio", "zmin": 10, "zmax": 12, "zchave": 9, "prefixo": "m9"},
    {"nome": "detalhe", "zmin": 13, "zmax": 14, "zchave": 11, "prefixo": "d11"},
]
CAMADAS_USADAS = {"earth", "landcover", "landuse", "water", "buildings", "roads", "boundaries", "places"}


def nivel_de(z):
    for n in NIVEIS:
        if n["zmin"] <= z <= n["zmax"]:
            return n
    return None


def varint(b, i):
    r = s = 0
    while True:
        c = b[i]
        i += 1
        r |= (c & 0x7F) << s
        s += 7
        if not c & 0x80:
            return r, i


def nome_da_camada(corpo):
    j = 0
    while j < len(corpo):
        k, j = varint(corpo, j)
        if k & 7 == 2:
            m, j = varint(corpo, j)
            if k >> 3 == 1:
                return corpo[j:j + m].decode("utf-8")
            j += m
        elif k & 7 == 0:
            _, j = varint(corpo, j)
        else:
            break
    return ""


def so_camadas_usadas(quadrado_gzip):
    """Tira do quadrado as camadas que o estilo não desenha (sem mexer nas outras)."""
    dados = gzip.decompress(quadrado_gzip)
    saida = bytearray()
    i = 0
    while i < len(dados):
        inicio = i
        chave, i = varint(dados, i)
        if chave & 7 != 2:
            raise ValueError("quadrado com campo inesperado")
        n, i = varint(dados, i)
        corpo = dados[i:i + n]
        i += n
        if chave >> 3 != 3 or nome_da_camada(corpo) in CAMADAS_USADAS:
            saida += dados[inicio:i]
    return gzip.compress(bytes(saida), 9, mtime=0)


def campos(b):
    """Percorre os campos de uma mensagem protobuf: (número, tipo, valor)."""
    i = 0
    while i < len(b):
        chave, i = varint(b, i)
        tipo = chave & 7
        if tipo == 0:
            v, i = varint(b, i)
        elif tipo == 2:
            n, i = varint(b, i)
            v = b[i:i + n]
            i += n
        elif tipo == 5:
            v = b[i:i + 4]
            i += 4
        elif tipo == 1:
            v = b[i:i + 8]
            i += 8
        else:
            raise ValueError("campo protobuf inesperado")
        yield chave >> 3, tipo, v


def nomes_da_camada(corpo):
    """Devolve (nome, tipo de lugar) de cada feição da camada que tem nome."""
    chaves, valores, feicoes = [], [], []
    for num, tipo, v in campos(corpo):
        if num == 3:
            chaves.append(v.decode("utf-8"))
        elif num == 4:
            texto = None
            for n2, t2, v2 in campos(v):
                if n2 == 1 and t2 == 2:
                    texto = v2.decode("utf-8", "replace")
            valores.append(texto)
        elif num == 2:
            feicoes.append(v)
    if "name" not in chaves:
        return
    i_nome = chaves.index("name")
    i_tipo = chaves.index("kind") if "kind" in chaves else -1
    for f in feicoes:
        marcas = []
        for num, tipo, v in campos(f):
            if num == 2 and tipo == 2:
                j = 0
                while j < len(v):
                    x, j = varint(v, j)
                    marcas.append(x)
        nome = lugar = None
        for k in range(0, len(marcas) - 1, 2):
            if marcas[k] == i_nome:
                nome = valores[marcas[k + 1]]
            elif marcas[k] == i_tipo:
                lugar = valores[marcas[k + 1]]
        if nome:
            yield nome, lugar


def sem_acento(texto):
    t = "".join(c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", re.sub(r"[^A-Z0-9 ]+", " ", t.upper())).strip()


def tem_acento(texto):
    return any(ord(c) > 127 for c in texto)


class Nomes:
    """Conta as formas de cada palavra e de cada nome de lugar que aparecem no mapa."""

    CAMADAS = ("roads", "places", "pois", "water", "earth")

    def __init__(self):
        self.palavras = collections.defaultdict(collections.Counter)
        self.lugares = collections.defaultdict(collections.Counter)
        self.vistos = set()

    def ler(self, quadrado_gzip):
        dados = gzip.decompress(quadrado_gzip)
        for num, tipo, corpo in campos(dados):
            if num != 3 or tipo != 2:
                continue
            camada = nome_da_camada(corpo)
            if camada not in self.CAMADAS:
                continue
            for nome, lugar in nomes_da_camada(corpo):
                if len(nome) > 80:
                    continue
                if camada == "places" and lugar in ("neighbourhood", "macrohood", "locality"):
                    self.lugares[sem_acento(nome)][nome] += 1
                if (camada, nome) in self.vistos:        # cada nome conta uma vez por camada
                    continue
                self.vistos.add((camada, nome))
                for palavra in re.split(r"[\s\-/,.()]+", nome):
                    if len(palavra) >= 2:
                        self.palavras[sem_acento(palavra)][palavra] += 1

    def resultado(self):
        # A lista da Caixa vem sem acento nenhum. A pergunta é só: qual é a forma acentuada certa?
        palavras = {}
        for chave, formas in self.palavras.items():
            if not chave or " " in chave or any(c.isdigit() for c in chave):
                continue
            juntas = collections.Counter()               # junta "José", "josé", "JOSÉ"
            for forma, vezes in formas.items():
                if tem_acento(forma):
                    juntas[forma[:1].upper() + forma[1:].lower()] += vezes
            if not juntas:
                continue
            melhor, vezes = max(juntas.items(), key=lambda x: x[1])
            if sem_acento(melhor) != chave:
                continue
            if vezes / sum(formas.values()) < 0.6 or vezes / sum(juntas.values()) < 0.75:
                continue
            if (len(chave) <= 2 and vezes < 50) or (len(chave) == 3 and vezes < 2):
                continue
            palavras[chave] = melhor
        lugares = {}
        for chave, formas in self.lugares.items():
            melhor = max(formas.items(), key=lambda x: x[1])[0]
            if tem_acento(melhor) and sem_acento(melhor) == chave:
                lugares[chave] = melhor
        return {"palavras": palavras, "lugares": lugares}


def main():
    args = [a for a in sys.argv[1:] if a != "--nomes"]
    arq_nomes = pathlib.Path(sys.argv[sys.argv.index("--nomes") + 1]) if "--nomes" in sys.argv else None
    if arq_nomes:
        args.remove(str(arq_nomes))
    entrada, saida = pathlib.Path(args[0]), pathlib.Path(args[1])
    saida.mkdir(parents=True, exist_ok=True)
    nomes = Nomes() if arq_nomes else None

    quadrados = {}
    versao = ""
    achou_estado = False
    for caminho in sorted(entrada.glob("*.pmtiles")):
        with open(caminho, "rb") as f:
            leitor = Reader(MmapSource(f))
            h = leitor.header()
            if h["tile_type"] != TileType.MVT or h["tile_compression"] != Compression.GZIP:
                raise SystemExit(f"{caminho.name}: formato inesperado")
            achou_estado = achou_estado or caminho.name == "estado.pmtiles"
            for zxy, dados in all_tiles(leitor.get_bytes):
                if nomes and zxy[0] in (12, 14):          # 12 para bairros, 14 para ruas
                    nomes.ler(bytes(dados))
                quadrados[zxy] = so_camadas_usadas(bytes(dados))
    if not achou_estado:
        raise SystemExit("faltou o estado.pmtiles")
    if (entrada / "mapa.json").exists():
        versao = json.loads((entrada / "mapa.json").read_text(encoding="utf-8")).get("versao", "")

    grupos = collections.defaultdict(dict)
    for (z, x, y), dados in quadrados.items():
        n = nivel_de(z)
        if n is None:
            continue
        d = z - n["zchave"]
        chave = (n["nome"], x >> d, y >> d) if n["zchave"] else (n["nome"], 0, 0)
        grupos[chave][(z, x, y)] = dados

    por_nivel = {n["nome"]: {} for n in NIVEIS}
    total = 0
    for (nome, gx, gy), itens in sorted(grupos.items()):
        n = next(n for n in NIVEIS if n["nome"] == nome)
        arquivo = f"{n['prefixo']}.json" if not n["zchave"] else f"{n['prefixo']}-{gx}-{gy}.json"
        linhas = [f'"{z}/{x}/{y}":"{base64.b64encode(itens[(z, x, y)]).decode("ascii")}"'
                  for z, x, y in sorted(itens)]
        texto = ('{"formato":"radar-quadrados","conteudo":"mapa vetorial (MVT)","compactacao":"gzip",'
                 '"codificacao":"base64","quadrados":{\n' + ",\n".join(linhas) + "\n}}\n")
        (saida / arquivo).write_text(texto, encoding="ascii")
        tamanho = (saida / arquivo).stat().st_size
        total += tamanho
        por_nivel[nome][f"{n['zchave']}/{gx}/{gy}"] = [arquivo, tamanho]

    indice = {"versao": versao, "niveis": [
        {"nome": n["nome"], "zmin": n["zmin"], "zmax": n["zmax"], "zchave": n["zchave"],
         "pacotes": por_nivel[n["nome"]]} for n in NIVEIS], "total_bytes": total}
    (saida / "indice.json").write_text(json.dumps(indice, ensure_ascii=False, separators=(",", ":")) + "\n",
                                       encoding="utf-8")
    for n in indice["niveis"]:
        tamanhos = [t for _, t in n["pacotes"].values()]
        print(f"{n['nome']}: {len(tamanhos)} pacotes, {sum(tamanhos) / 1e6:.2f} MB, "
              f"maior {max(tamanhos) / 1e6:.2f} MB")
    print(f"total {total / 1e6:.2f} MB, {len(quadrados)} quadrados")
    if nomes:
        r = nomes.resultado()
        arq_nomes.write_text(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"nomes com acento: {len(r['palavras'])} palavras, {len(r['lugares'])} lugares")


if __name__ == "__main__":
    main()
