#!/usr/bin/env bash
# Contornos do país para a página: o Brasil, os 27 estados e os municípios que
# têm imóveis na lista (mais todos os do RJ, onde a história da home se passa).
#
# Origem: malha municipal do IBGE no projeto tbrugz/geodata-br (geojs-100-mun.json).
# Uso: malha_brasil.sh MALHA_DO_PAIS.json CODIGOS.json PASTA_DO_MAPSHAPER
#   CODIGOS.json: lista dos códigos IBGE dos municípios a manter
#   PASTA_DO_MAPSHAPER: onde estão node_modules/.bin/mapshaper e os pacotes @turf
set -euo pipefail
ENTRADA="$1"; CODIGOS="$2"; FERR="$3"
AQUI="$(cd "$(dirname "$0")" && pwd)"
T=$(mktemp -d)
M="$FERR/node_modules/.bin/mapshaper"
python3 "$AQUI/corrigir_malha.py" "$ENTRADA" "$T/corrigido.json"
echo "const cods = new Set(require('$CODIGOS')); module.exports = { cods };" > "$T/filtro.js"
"$M" "$T/corrigido.json" -clean -each 'cuf=String(id).slice(0,2)' -dissolve cuf -simplify 6% keep-shapes \
  -o "$AQUI/estados-br.geojson" precision=0.001 format=geojson
"$M" "$T/corrigido.json" -clean -dissolve -simplify 4% keep-shapes -o "$AQUI/brasil.geojson" precision=0.001 format=geojson
"$M" "$T/corrigido.json" -require "$T/filtro.js" alias=F -filter 'F.cods.has(String(id))' -simplify 12% keep-shapes \
  -o "$T/municipios.json" precision=0.001 format=geojson
# o simplificador some com polígonos muito toscos da origem (Taboão da Serra): volta o original
python3 - "$T/corrigido.json" "$T/municipios.json" "$AQUI/municipios-br.geojson" <<'PY'
import json, sys
orig = {str(f["properties"]["id"]): f["geometry"] for f in json.load(open(sys.argv[1]))["features"]}
d = json.load(open(sys.argv[2]))
def arred(c):
    return [arred(x) for x in c] if isinstance(c[0], list) else [round(c[0], 3), round(c[1], 3)]
for f in d["features"]:
    if not f.get("geometry"):
        g = orig[str(f["properties"]["id"])]
        f["geometry"] = {"type": g["type"], "coordinates": arred(g["coordinates"])}
        print("devolvido o contorno original de", f["properties"]["name"])
json.dump(d, open(sys.argv[3], "w"), ensure_ascii=False, separators=(",", ":"))
PY
# os módulos do turf são procurados ao lado do script: roda uma cópia dele dentro da pasta das ferramentas
cp "$AQUI/folga.mjs" "$FERR/folga-temporaria.mjs"
node "$FERR/folga-temporaria.mjs" "$AQUI/brasil.geojson" "$AQUI/brasil_folga.geojson" | head -1
rm -f "$FERR/folga-temporaria.mjs"
ls -la "$AQUI"/*-br.geojson "$AQUI"/brasil*.geojson
rm -rf "$T"
