#!/usr/bin/env bash
# Monta o mapa-base do RJ que roda dentro da página, sem depender de serviço
# externo: recorta o estado do mapa mundial público do Protomaps (dados do
# OpenStreetMap) e, só onde há imóveis, recorta também o nível de rua.
#
# Uso: mapa_base.sh PASTA_SAIDA   (espera PASTA_SAIDA/RJ_coordenadas.csv)

set -uo pipefail
SAIDA="$1"
mkdir -p "$SAIDA/mapa" /tmp/det

BUILD=""
for i in 0 1 2 3 4 5 6 7 8 9; do
  d=$(date -u -d "-$i day" +%Y%m%d)
  if pmtiles show "https://build.protomaps.com/$d.pmtiles" > /tmp/show.txt 2> /tmp/show.err; then
    BUILD=$d
    break
  fi
done
if [ -z "$BUILD" ]; then
  echo "Nenhuma versão recente do mapa mundial encontrada."
  cat /tmp/show.err
  exit 1
fi
echo "== versão do mapa mundial: $BUILD"
head -40 /tmp/show.txt
SRC="https://build.protomaps.com/$BUILD.pmtiles"
pmtiles show --metadata "$SRC" > "$SAIDA/mapa/metadados.json" 2>/dev/null || true
echo "$BUILD" > "$SAIDA/mapa/versao.txt"

# Estado inteiro, até o zoom em que as vias principais aparecem.
BBOX="-44.95,-23.42,-40.90,-20.72"
ZE=11
pmtiles extract "$SRC" "$SAIDA/mapa/estado.pmtiles" --bbox="$BBOX" --maxzoom=$ZE --download-threads=8
TAM=$(stat -c %s "$SAIDA/mapa/estado.pmtiles")
echo "== estado z0-$ZE: $TAM bytes"
if [ "$TAM" -gt 30000000 ]; then
  ZE=10
  pmtiles extract "$SRC" "$SAIDA/mapa/estado.pmtiles" --bbox="$BBOX" --maxzoom=$ZE --download-threads=8
  TAM=$(stat -c %s "$SAIDA/mapa/estado.pmtiles")
  echo "== estado z0-$ZE: $TAM bytes"
fi
ZD=$((ZE + 1))

# Nível de rua, só nos quadrados com imóveis.
python3 geo/detalhe.py regiao "$SAIDA/RJ_coordenadas.csv" /tmp/det
MAXZ=14
extrair_detalhe() {
  pmtiles extract "$SRC" /tmp/detalhe.pmtiles --region=/tmp/det/regiao.geojson \
    --minzoom=$ZD --maxzoom=$1 --download-threads=8 \
  || pmtiles extract "$SRC" /tmp/detalhe.pmtiles --region=/tmp/det/regiao.geojson \
    --maxzoom=$1 --download-threads=8
}
extrair_detalhe $MAXZ
TAMD=$(stat -c %s /tmp/detalhe.pmtiles)
echo "== detalhe até z$MAXZ: $TAMD bytes"
if [ "$TAMD" -gt 110000000 ]; then
  MAXZ=13
  extrair_detalhe $MAXZ
  TAMD=$(stat -c %s /tmp/detalhe.pmtiles)
  echo "== detalhe até z$MAXZ: $TAMD bytes"
fi
pmtiles show /tmp/detalhe.pmtiles | head -30

python3 geo/detalhe.py dividir /tmp/detalhe.pmtiles /tmp/det "$SAIDA/mapa" $ZD 14000000
echo "{\"versao\": \"$BUILD\", \"zoom_estado\": $ZE, \"zoom_detalhe_max\": $MAXZ}" > "$SAIDA/mapa/mapa.json"
ls -la "$SAIDA/mapa"
