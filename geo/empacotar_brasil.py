#!/usr/bin/env python3
"""Reparte o mapa-base do país em pacotes pequenos, para a página baixar só o que mostra.

Entrada: a pasta que o geo/mapa_brasil.py gera (pais.pmtiles, r9-*, r12-*, d14-*)
e as coordenadas dos imóveis (para escolher até onde vai o nível de rua).

Saída, tudo em JSON (o formato que a página publicada aceita):
  base.json        zoom 0 a 5, o país inteiro (carrega junto com a página)
  p-NN.json        zoom 6 e 7, por região
  r-NN.json        zoom 8 e 9, só onde há imóveis
  m-NN.json        zoom 10 a 12, idem
  d-NN.json        zoom 14 (nível de rua), em volta dos imóveis
  indice.json      diz em que pacote está cada pedaço

Cada pacote é um dicionário "z/x/y" -> quadrado vetorial (MVT) compactado com
gzip e escrito em base64. Para caber, cada zoom leva só o que a página desenha
nele: as matas e os pastos (que no mapa escuro quase não aparecem) saem até o
zoom 12, os caminhos de pedestre e os prédios só entram no nível de rua.
Vizinhos de pacote são juntados até TAMANHO_PACOTE, para não virar uma
multidão de arquivos.

Com --nomes, grava também os nomes escritos no mapa que têm acento: servem
para devolver os acentos que a lista da Caixa não traz.

Uso:
  empacotar_brasil.py PASTA_DO_MAPA PASTA_DAS_COORDENADAS PASTA_DE_SAIDA
                      [--rua METROS] [--nomes geo/nomes-br.json] [--marca 1210]
"""

import argparse
import base64
import collections
import csv
import glob
import gzip
import json
import math
import pathlib
import sys

from pmtiles.reader import MmapSource, Reader, all_tiles
from pmtiles.tile import Compression, TileType

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from empacotar_mapa import Nomes  # noqa: E402

NIVEIS = [
    {"nome": "base", "zmin": 0, "zmax": 5, "zchave": 0, "prefixo": "base"},
    {"nome": "pais", "zmin": 6, "zmax": 7, "zchave": 4, "prefixo": "p"},
    {"nome": "regiao", "zmin": 8, "zmax": 9, "zchave": 6, "prefixo": "r"},
    {"nome": "medio", "zmin": 10, "zmax": 12, "zchave": 9, "prefixo": "m"},
    {"nome": "rua", "zmin": 14, "zmax": 14, "zchave": 11, "prefixo": "d"},
]
TAMANHO_PACOTE = 1_700_000      # bytes de cada arquivo, já em base64 (mais ou menos)

CAMADAS_USADAS = {"earth", "landcover", "landuse", "water", "buildings", "roads", "boundaries", "places"}
# usos do solo que a página pinta (mapa.js) ou que a cena 3D usa (cena.js)
USO_URBANO = {"residential", "commercial", "pedestrian", "hospital", "school", "university", "college",
              "industrial", "railway", "military", "aerodrome", "airfield", "naval_base", "beach", "bare_rock",
              "park", "grass", "garden", "golf_course", "recreation_ground", "pitch", "playground", "cemetery",
              "pier"}
USO_MATO = {"wood", "forest", "national_park", "nature_reserve", "protected_area", "scrub", "wetland",
            "meadow", "grassland"}


# ---------- leitura e escrita de protobuf, só o que o MVT usa
def varint(b, i):
    r = s = 0
    while True:
        c = b[i]
        i += 1
        r |= (c & 0x7F) << s
        s += 7
        if not c & 0x80:
            return r, i


def escrever_varint(n):
    saida = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            saida.append(b | 0x80)
        else:
            saida.append(b)
            return bytes(saida)


def campos(b):
    """(número, tipo, início do campo, início do valor, fim) de cada campo de uma mensagem."""
    i = 0
    while i < len(b):
        inicio = i
        chave, i = varint(b, i)
        tipo = chave & 7
        if tipo == 0:
            _, j = varint(b, i)
            yield chave >> 3, tipo, inicio, i, j
            i = j
        elif tipo == 2:
            n, i = varint(b, i)
            yield chave >> 3, tipo, inicio, i, i + n
            i += n
        elif tipo == 5:
            yield chave >> 3, tipo, inicio, i, i + 4
            i += 4
        elif tipo == 1:
            yield chave >> 3, tipo, inicio, i, i + 8
            i += 8
        else:
            raise ValueError("campo protobuf inesperado")


def texto_do_valor(b):
    for num, tipo, _, a, f in campos(b):
        if num == 1 and tipo == 2:
            return b[a:f].decode("utf-8", "replace")
    return None


def filtrar_camada(corpo, quer):
    """Devolve a camada só com as feições cujo 'kind' passa em quer(kind)."""
    chaves, valores, partes, feicoes = [], [], [], []
    for num, tipo, ini, a, f in campos(corpo):
        if num == 3:
            chaves.append(corpo[a:f].decode("utf-8"))
        elif num == 4:
            valores.append(texto_do_valor(corpo[a:f]))
        if num == 2:
            feicoes.append((ini, a, f))
            partes.append(None)              # lugar da feição, decidido abaixo
        else:
            partes.append(corpo[ini:f])
    i_kind = chaves.index("kind") if "kind" in chaves else -1
    saida, k = bytearray(), 0
    for p in partes:
        if p is not None:
            saida += p
            continue
        ini, a, f = feicoes[k]
        k += 1
        kind = None
        if i_kind >= 0:
            feicao = corpo[a:f]
            for num, tipo, _, ta, tf in campos(feicao):
                if num == 2 and tipo == 2:
                    tags, j = feicao[ta:tf], 0
                    while j < len(tags):
                        kk, j = varint(tags, j)
                        vv, j = varint(tags, j)
                        if kk == i_kind:
                            kind = valores[vv]
                            break
                    break
        if quer(kind):
            saida += corpo[ini:f]
    return bytes(saida)


def nome_da_camada(corpo):
    for num, tipo, _, a, f in campos(corpo):
        if num == 1 and tipo == 2:
            return corpo[a:f].decode("utf-8")
    return ""


def regra(z):
    """O que fica em cada zoom: {camada: None (inteira) | função(kind) -> bool}. Camada ausente sai."""
    if z >= 14:
        return {"earth": None, "water": None, "boundaries": None, "places": None, "buildings": None,
                "roads": None, "landuse": lambda k: k in USO_URBANO or k in USO_MATO}
    r = {"earth": None, "water": None, "boundaries": None, "places": None, "landcover": None,
         "landuse": lambda k: k in USO_URBANO,
         "roads": lambda k: k not in ("path",)}
    return r


def enxugar(quadrado_gzip, z):
    dados = gzip.decompress(quadrado_gzip)
    r = regra(z)
    saida = bytearray()
    for num, tipo, ini, a, f in campos(dados):
        if num != 3 or tipo != 2:
            saida += dados[ini:f]
            continue
        corpo = dados[a:f]
        nome = nome_da_camada(corpo)
        if nome not in CAMADAS_USADAS or nome not in r:
            continue
        if r[nome] is not None:
            corpo = filtrar_camada(corpo, r[nome])
        saida += escrever_varint((3 << 3) | 2) + escrever_varint(len(corpo)) + corpo
    return gzip.compress(bytes(saida), 9, mtime=0)


# ---------- quais quadrados de rua entram
def quadrado_f(lat, lon, z):
    n = 2 ** z
    return (lon + 180.0) / 360.0 * n, (1.0 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2.0 * n


def posicoes(pasta_coord):
    """(lat, lon, precisão) de cada imóvel localizado, mais as posições conferidas por gente
    (correcoes-de-posicao.json, ao lado da pasta das coordenadas): o mapa cobre o ponto certo também."""
    pasta_coord = pathlib.Path(pasta_coord)
    for arq in sorted(glob.glob(str(pasta_coord / "*_coordenadas.csv"))):
        with open(arq, encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                if r["lat"] and r["precisao"] != "nao_localizado":
                    yield float(r["lat"]), float(r["lon"]), r["precisao"]
    conferidas = pasta_coord.parent / "correcoes-de-posicao.json"
    if conferidas.exists():
        for v in json.loads(conferidas.read_text(encoding="utf-8")).values():
            if isinstance(v, dict) and "lat" in v and "lon" in v:
                yield float(v["lat"]), float(v["lon"]), "numero"


def rua_em_volta(pasta_coord, metros):
    """Quadrados z14 a até `metros` de algum imóvel localizado pelo menos no bairro."""
    quer = set()
    for lat, lon, precisao in posicoes(pasta_coord):
        if precisao == "municipio":
            continue
        fx, fy = quadrado_f(lat, lon, 14)
        lado = 40075016.686 * math.cos(math.radians(lat)) / 2 ** 14
        alcance = metros if precisao != "bairro" else min(metros, 400)
        m = alcance / lado
        for x in range(int(math.floor(fx - m)), int(math.floor(fx + m)) + 1):
            for y in range(int(math.floor(fy - m)), int(math.floor(fy + m)) + 1):
                # distância do imóvel até o quadrado (zero se está dentro)
                dx = max(x - fx, 0, fx - (x + 1))
                dy = max(y - fy, 0, fy - (y + 1))
                if math.hypot(dx, dy) <= m:
                    quer.add((x, y))
    return quer


def quadrados_dos_imoveis(pasta_coord, z):
    q = set()
    for lat, lon, _ in posicoes(pasta_coord):
        fx, fy = quadrado_f(lat, lon, z)
        q.add((int(fx), int(fy)))
    return q


def morton(x, y):
    r = 0
    for i in range(16):
        r |= ((x >> i) & 1) << (2 * i) | ((y >> i) & 1) << (2 * i + 1)
    return r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mapa")
    ap.add_argument("coordenadas")
    ap.add_argument("saida")
    ap.add_argument("--rua", type=float, default=600, help="metros em volta de cada imóvel com nível de rua")
    ap.add_argument("--nomes", default="")
    ap.add_argument("--marca", default="", help="sufixo no nome dos pacotes (por exemplo o dia do recorte, 1210): com nome "
                                                "novo, os pacotes sobem ao lado dos antigos e o índice troca tudo de uma vez")
    args = ap.parse_args()
    sufixo = f"-{args.marca}" if args.marca else ""
    entrada, saida = pathlib.Path(args.mapa), pathlib.Path(args.saida)
    saida.mkdir(parents=True, exist_ok=True)
    for velho in saida.glob("*.json"):
        velho.unlink()

    rua = rua_em_volta(args.coordenadas, args.rua)
    # zooms 10 a 12: o quadrado de cada imóvel e os que ficam por cima do nível de rua escolhido
    medio = {12: quadrados_dos_imoveis(args.coordenadas, 12) | {(x >> 2, y >> 2) for x, y in rua}}
    medio[11] = {(x >> 1, y >> 1) for x, y in medio[12]}
    medio[10] = {(x >> 1, y >> 1) for x, y in medio[11]}
    print(f"quadrados de rua escolhidos: {len(rua)} (até {args.rua:.0f} m dos imóveis); "
          f"zoom 12: {len(medio[12])}, 11: {len(medio[11])}, 10: {len(medio[10])}", flush=True)
    nomes = Nomes() if args.nomes else None

    quadrados = {}
    bruto = collections.Counter()
    for caminho in sorted(entrada.glob("*.pmtiles")):
        with open(caminho, "rb") as f:
            leitor = Reader(MmapSource(f))
            h = leitor.header()
            if h["tile_type"] != TileType.MVT or h["tile_compression"] != Compression.GZIP:
                raise SystemExit(f"{caminho.name}: formato inesperado")
            for (z, x, y), dados in all_tiles(leitor.get_bytes):
                if (z, x, y) in quadrados or z == 13:
                    continue
                if z == 14 and (x, y) not in rua:
                    continue
                if z in medio and (x, y) not in medio[z]:
                    continue
                dados = bytes(dados)
                if nomes and z in (12, 14):
                    nomes.ler(dados)
                bruto[z] += len(dados)
                quadrados[(z, x, y)] = enxugar(dados, z)
        print(f"  {caminho.name}: {len(quadrados)} quadrados até aqui", flush=True)

    por_z = collections.Counter()
    for (z, x, y), d in quadrados.items():
        por_z[z] += len(d)
    print("zoom  quadrados  antes(MB)  depois(MB)")
    for z in sorted(por_z):
        print(f"{z:4d} {sum(1 for k in quadrados if k[0] == z):10d} {bruto[z] / 1e6:10.2f} {por_z[z] / 1e6:10.2f}")

    # ---------- pacotes: agrupa pela chave do nível e junta chaves vizinhas até o tamanho do pacote
    indice = {"versao": "", "niveis": []}
    mapa_json = entrada / "mapa.json"
    if mapa_json.exists():
        indice["versao"] = json.loads(mapa_json.read_text(encoding="utf-8")).get("versao", "")
    total, arquivos = 0, 0
    for n in NIVEIS:
        por_chave = collections.defaultdict(dict)
        for (z, x, y), d in quadrados.items():
            if n["zmin"] <= z <= n["zmax"]:
                s = z - n["zchave"]
                por_chave[(x >> s, y >> s)][(z, x, y)] = d
        pacotes, grupo, tam, numero = {}, {}, 0, 0

        def gravar(grupo, numero):
            nome = f"{n['prefixo']}.json" if n["zchave"] == 0 else f"{n['prefixo']}-{numero:02d}{sufixo}.json"
            itens = {}
            for chave, qs in grupo.items():
                itens.update(qs)
            linhas = [f'"{z}/{x}/{y}":"{base64.b64encode(itens[(z, x, y)]).decode("ascii")}"'
                      for z, x, y in sorted(itens)]
            texto = ('{"formato":"radar-quadrados","conteudo":"mapa vetorial (MVT)","compactacao":"gzip",'
                     '"codificacao":"base64","quadrados":{\n' + ",\n".join(linhas) + "\n}}\n")
            (saida / nome).write_text(texto, encoding="ascii")
            b = (saida / nome).stat().st_size
            for chave in grupo:
                pacotes[f"{n['zchave']}/{chave[0]}/{chave[1]}"] = [nome, b]
            return b

        ordem = sorted(por_chave, key=lambda c: morton(c[0], c[1]))
        for chave in ordem:
            b64 = sum(len(d) for d in por_chave[chave].values()) * 4 // 3 + 40 * len(por_chave[chave])
            if grupo and (n["zchave"] != 0) and tam + b64 > TAMANHO_PACOTE:
                numero += 1
                total += gravar(grupo, numero)
                arquivos += 1
                grupo, tam = {}, 0
            grupo[chave] = por_chave[chave]
            tam += b64
        if grupo:
            numero += 1
            total += gravar(grupo, numero)
            arquivos += 1
        tamanhos = collections.Counter()
        for nome, b in pacotes.values():
            tamanhos[nome] = b
        print(f"{n['nome']}: {len(pacotes)} chaves em {len(tamanhos)} arquivos, {sum(tamanhos.values()) / 1e6:.2f} MB, "
              f"maior {max(tamanhos.values()) / 1e6:.2f} MB", flush=True)
        indice["niveis"].append({"nome": n["nome"], "zmin": n["zmin"], "zmax": n["zmax"], "zchave": n["zchave"],
                                 "pacotes": pacotes})
    indice["total_bytes"] = total
    (saida / "indice.json").write_text(json.dumps(indice, ensure_ascii=False, separators=(",", ":")) + "\n",
                                       encoding="utf-8")
    print(f"total {total / 1e6:.2f} MB em {arquivos} arquivos (mais o índice, "
          f"{(saida / 'indice.json').stat().st_size / 1e3:.0f} KB)")
    if nomes:
        r = nomes.resultado()
        # O recorte muda a cada lista (sai o entorno dos imóveis que saíram). O que o arquivo já sabia e não
        # apareceu desta vez fica, para um endereço não perder o acento de uma atualização para a outra.
        arq_nomes = pathlib.Path(args.nomes)
        if arq_nomes.exists():
            antes = json.loads(arq_nomes.read_text(encoding="utf-8"))
            for parte in ("palavras", "lugares"):
                r[parte] = dict(sorted({**antes.get(parte, {}), **r[parte]}.items()))
        arq_nomes.write_text(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"nomes com acento: {len(r['palavras'])} palavras, {len(r['lugares'])} lugares")


if __name__ == "__main__":
    main()
