# Malha do país

Contornos usados pela página e pela cena 3D:

| Arquivo | O que é |
| --- | --- |
| `brasil.geojson` | o contorno do país (placa da cena 3D e brilho do mapa) |
| `brasil_folga.geojson` | o país com 4 km de folga: diz que nomes do mapa ficam do lado de dentro |
| `estados-br.geojson` | os 27 estados (divisas e cor por quantidade de imóveis) |
| `municipios-br.geojson` | os municípios que têm ou já tiveram imóveis na lista, mais todos os do RJ |
| `codigos-com-imoveis.json` | os códigos IBGE desses municípios (a cada lista nova entram os que apareceram; nenhum sai) |
| `estado.geojson`, `municipios.geojson`, `estado_folga.geojson` | o RJ da primeira versão (a placa do estado na história) |

Origem: malha municipal do IBGE no projeto `tbrugz/geodata-br`
(`geojson/geojs-100-mun.json`), simplificada. De perto, as divisas vêm do
mapa-base (OpenStreetMap).

Como refazer (precisa de `mapshaper` e dos pacotes `@turf/buffer`,
`@turf/simplify` e `@turf/boolean-point-in-polygon` numa pasta de ferramentas):

```
bash geo/malha/malha_brasil.sh geojs-100-mun.json geo/malha/codigos-com-imoveis.json PASTA_DAS_FERRAMENTAS
```

O `corrigir_malha.py` roda antes de tudo porque a origem traz as ilhas como
anéis soltos do mesmo polígono; sem ele, Rio, Paraty, Angra e Mangaratiba
viram só uma ilha. Taboão da Serra vem com um contorno tão tosco que o
simplificador some com ele: o script devolve o contorno original.
