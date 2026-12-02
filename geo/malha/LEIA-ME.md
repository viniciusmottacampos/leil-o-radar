# Malha do estado

Contornos usados pela página no zoom do estado inteiro: municípios, estado e
o estado com folga (para saber que nomes do mapa ficam do lado de dentro).

Origem: malha municipal do RJ do projeto `tbrugz/geodata-br` (IBGE), já
simplificada. Ela serve para o zoom do estado; de perto, as divisas vêm do
mapa-base (OpenStreetMap).

Como refazer:

```
python3 geo/malha/corrigir_malha.py rj-municipios.geojson rj-corrigido.geojson
npx mapshaper rj-corrigido.geojson -clean -dissolve -o geo/malha/estado.geojson precision=0.0001
npx mapshaper rj-corrigido.geojson -clean -simplify 60% keep-shapes -o geo/malha/municipios.geojson precision=0.0001
node geo/malha/folga.mjs geo/malha/estado.geojson geo/malha/estado_folga.geojson   # precisa de @turf/buffer e @turf/simplify
```

O primeiro passo existe porque a origem traz as ilhas como anéis soltos do
mesmo polígono; sem ele, Rio, Paraty, Angra e Mangaratiba viram só uma ilha.
