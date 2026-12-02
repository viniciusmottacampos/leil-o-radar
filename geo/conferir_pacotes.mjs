// Abre por inteiro os pacotes JSON que acompanham a página (mapa e letras) e diz o que há dentro.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
const raiz = process.argv[2];

for (const arq of fs.readdirSync(path.join(raiz, 'fonts'))) {
  const doc = JSON.parse(fs.readFileSync(path.join(raiz, 'fonts', arq), 'utf8'));
  const campos = Object.keys(doc).join(',');
  for (const [faixa, b64] of Object.entries(doc.faixas)) {
    const buf = Buffer.from(b64, 'base64'); const pilhas = []; let sobra = 0;
    new Pbf(buf).readFields((tag, _, pbf) => {
      if (tag !== 1) { sobra++; return; }
      const p = { nome: '', faixa: '', letras: 0, bytes: 0 };
      pbf.readMessage((t, o, b) => { if (t === 1) o.nome = b.readString(); else if (t === 2) o.faixa = b.readString(); else if (t === 3) { o.letras++; const fim = b.readVarint() + b.pos; o.bytes += fim - b.pos; b.pos = fim; } else b.skip(b.type); }, p);
      pilhas.push(p);
    });
    console.log(`fonts/${arq} [${campos}] faixa ${faixa}: ${buf.length} bytes, ${pilhas.length} conjunto, "${pilhas[0].nome}" ${pilhas[0].faixa}, ${pilhas[0].letras} letras, campos estranhos ${sobra}, só base64: ${/^[A-Za-z0-9+/=]+$/.test(b64)}`);
  }
}

const indice = JSON.parse(fs.readFileSync(path.join(raiz, 'mapa/indice.json'), 'utf8'));
const esperadas = new Set(['boundaries', 'buildings', 'earth', 'landcover', 'landuse', 'places', 'roads', 'water']);
const camadas = {}; let quadrados = 0, feicoes = 0, arquivos = 0, bytes = 0, foraDoLugar = 0, chavesRuins = 0; const estranhas = new Set(), camposDoc = new Set();
const noDisco = new Set(fs.readdirSync(path.join(raiz, 'mapa')).filter(f => f !== 'indice.json'));
for (const nivel of indice.niveis) for (const [chave, [arquivo, tamanho]] of Object.entries(nivel.pacotes)) {
  arquivos++; noDisco.delete(arquivo);
  const texto = fs.readFileSync(path.join(raiz, 'mapa', arquivo), 'utf8');
  if (Buffer.byteLength(texto) !== tamanho) throw new Error('tamanho diferente do índice: ' + arquivo);
  bytes += tamanho;
  const doc = JSON.parse(texto);
  Object.keys(doc).forEach(k => camposDoc.add(k + '=' + (typeof doc[k] === 'string' ? doc[k] : typeof doc[k])));
  const [zc, xc, yc] = chave.split('/').map(Number);
  for (const [zxy, b64] of Object.entries(doc.quadrados)) {
    if (!/^\d+\/\d+\/\d+$/.test(zxy) || !/^[A-Za-z0-9+/=]+$/.test(b64)) { chavesRuins++; continue; }
    const [z, x, y] = zxy.split('/').map(Number);
    if (z < nivel.zmin || z > nivel.zmax || (nivel.zchave && ((x >> (z - zc)) !== xc || (y >> (z - zc)) !== yc))) foraDoLugar++;
    const vt = new VectorTile(new Pbf(zlib.gunzipSync(Buffer.from(b64, 'base64'))));
    quadrados++;
    for (const nome of Object.keys(vt.layers)) { const cam = vt.layers[nome]; camadas[nome] = (camadas[nome] || 0) + cam.length; feicoes += cam.length; if (!esperadas.has(nome)) estranhas.add(nome); for (let i = 0; i < cam.length; i += 97) cam.feature(i).loadGeometry(); }
  }
}
console.log(`mapa: ${arquivos} pacotes (${(bytes / 1e6).toFixed(2)} MB), ${quadrados} quadrados abertos, ${feicoes} feições`);
console.log('campos dos pacotes:', [...camposDoc].join(' | '));
console.log('camadas:', JSON.stringify(camadas));
console.log('camadas fora do esperado:', [...estranhas], '| quadrados fora do pacote certo:', foraDoLugar, '| chaves ou textos ruins:', chavesRuins, '| arquivos fora do índice:', [...noDisco]);
