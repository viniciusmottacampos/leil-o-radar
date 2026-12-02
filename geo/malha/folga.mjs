// Contorno do estado com 4 km de folga, bem simplificado: serve para saber
// que nomes do mapa ficam dentro do estado (cidades do litoral incluídas).
import fs from 'node:fs';
import { buffer } from '@turf/buffer';
import { simplify } from '@turf/simplify';
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon';
const [entrada, saida, malha] = process.argv.slice(2);
const est = JSON.parse(fs.readFileSync(entrada, 'utf8'));
const geo = est.type === 'GeometryCollection' ? est.geometries[0] : est.features[0].geometry;
let b = buffer({ type: 'Feature', properties: {}, geometry: geo }, 4, { units: 'kilometers', steps: 4 });
b = simplify(b, { tolerance: 0.012, highQuality: true });
const arred = c => c.map(r => r.map(p => [+p[0].toFixed(3), +p[1].toFixed(3)]));
b.geometry.coordinates = b.geometry.type === 'Polygon' ? arred(b.geometry.coordinates) : b.geometry.coordinates.map(arred);
fs.writeFileSync(saida, JSON.stringify(b.geometry) + '\n');
const pontos = (b.geometry.type === 'Polygon' ? b.geometry.coordinates : b.geometry.coordinates.flat()).reduce((n, r) => n + r.length, 0);
console.log(b.geometry.type, 'vértices', pontos, 'bytes', fs.statSync(saida).size);
// confere: sedes do litoral e da divisa
const testes = { 'Cabo Frio': [-42.019, -22.879], 'Arraial do Cabo': [-42.027, -22.966], 'Paraty': [-44.713, -23.218], 'Angra dos Reis': [-44.318, -23.007], 'Búzios': [-41.882, -22.747], 'Rio de Janeiro': [-43.2, -22.9],
  'Niterói': [-43.104, -22.883], 'Campos': [-41.324, -21.754], 'Itaperuna': [-41.888, -21.205], 'Resende': [-44.447, -22.469], 'São João da Barra': [-41.051, -21.64], 'Mangaratiba': [-44.041, -22.96],
  'Juiz de Fora (MG)': [-43.35, -21.764], 'Cachoeiro (ES)': [-41.113, -20.849], 'Ubatuba (SP)': [-45.071, -23.434], 'Além Paraíba (MG)': [-42.704, -21.888], 'Bananal (SP)': [-44.323, -22.684] };
for (const [n, p] of Object.entries(testes)) console.log((booleanPointInPolygon(p, b) ? 'dentro' : 'fora  '), n);
