// Banco de provas da cena 3D: desenha vários pontos da rolagem numa folha só.
// Uso: node banco-da-cena.mjs PASTA_DA_PAGINA SAIDA.png "0,0.1,0.2" [largura] [altura] [colunas] [id do imóvel] [explorar: e,az,el,sel;...]
// (rode de uma pasta com puppeteer-core e three@0.128.0 instalados; a elevação no modo explorar é em graus)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import puppeteer from 'puppeteer-core';
const [RAIZ, saida, ps = '0,0.03,0.1,0.19', lw = '640', lh = '400', col = '3', id = '8444419291742', explorar = ''] = process.argv.slice(2);
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const pagina = `<!DOCTYPE html><html><body style="margin:0;background:#222;font:12px sans-serif;color:#fff">
<canvas id="gl" style="position:absolute;left:-9999px"></canvas><div id="grade" style="display:grid;grid-template-columns:repeat(${col},${lw}px);gap:4px;padding:4px"></div>
<script src="/three.min.js"></script><script src="/src/motor.js"></script><script src="/src/mapa.js"></script><script src="/src/cena.js"></script>
<script>
(async function () {
  try {
    const [ims, meta, ref, malha, indice] = await Promise.all(['data/imoveis.json','data/meta.json','data/referencias.json','data/malha.json','mapa/indice.json'].map(u => fetch('/' + u).then(r => r.json())));
    const ctx = Motor.contexto(meta, ref), prem = Object.assign({}, Motor.PADRAO);
    ims.forEach(im => { im.nota = Motor.resumir(im, prem, ctx).nota; im.loc = im.la + ',' + im.lo; });
    const tela = document.getElementById('gl'), eng = Cena.criar(THREE, tela, {});
    const t0 = performance.now();
    eng.definirEstado(malha); eng.definirPontos(ims, Motor.FORTE);
    Mapa.Pacotes.indice = indice;
    const im = ims.find(i => i.i === '${id}');
    const qs = Cena.quadradosEmVolta(im.lo, im.la, 700);
    await Promise.all(qs.map(q => Mapa.Pacotes.pegar(q.z, q.x, q.y).then(b => { q.dados = b ? Cena.lerQuadrado(new Uint8Array(b), { roads: 1, water: 1 }) : null; })));
    const ent = Cena.entorno(im, qs), rua = eng.definirImovel(im, ent);
    window.info = { rua, vias: ent.vias.length, aguas: ent.aguas.length, preparo: Math.round(performance.now() - t0) };
    const W = ${lw}, H = ${lh}, grade = document.getElementById('grade');
    eng.tamanho(W, H, 1);
    const lista = '${explorar}' ? '${explorar}'.split(';').map(s => { const a = s.split(','); return { modo: 'explorar', e: +a[0], az: +a[1], el: +a[2], sel: a[3] || null, rot: s }; })
      : '${ps}'.split(',').map(p => ({ modo: 'historia', p: +p, t: 2.2, calmo: false, mx: 0, my: 0, rot: 'p=' + p }));
    for (const v of lista) {
      const a = performance.now(); eng.quadro(v); const ms = performance.now() - a;
      const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(tela, 0, 0, W, H);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.font = '12px sans-serif'; x.fillText(v.rot + '  d=' + Math.round(eng.distancia()) + ' m  ' + ms.toFixed(0) + ' ms', 8, 16);
      if (v.modo === 'historia') ['terreno','fundacao','paredes','interior','telhado','porta'].forEach(id => { const q = eng.ancora(id); if (q && q[2]) { x.fillStyle = '#f0f'; x.fillRect(q[0] - 3, q[1] - 3, 6, 6); } });
      grade.appendChild(c);
    }
    window.pronto = true;
  } catch (e) { window.erro = String(e && e.stack || e); window.pronto = true; }
})();
</script></body></html>`;
const TIPOS = { '.js': 'text/javascript', '.json': 'application/json' };
const servidor = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x').pathname;
  if (u === '/banco.html') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(pagina); }
  const p = u === '/three.min.js' ? path.resolve('node_modules/three/build/three.min.js') : u.startsWith('/src/') ? path.join(SRC, u.slice(5)) : path.join(RAIZ, u);
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
await new Promise(r => servidor.listen(0, '127.0.0.1', r));
const nav = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--hide-scrollbars'] });
const pg = await nav.newPage();
const n = (explorar ? explorar.split(';') : ps.split(',')).length, c = +col;
await pg.setViewport({ width: c * (+lw + 4) + 4, height: Math.ceil(n / c) * (+lh + 4) + 4, deviceScaleFactor: 1 });
pg.on('console', m => console.log('console', m.type(), m.text().slice(0, 300)));
pg.on('pageerror', e => console.log('erro', String(e).slice(0, 400)));
await pg.goto(`http://127.0.0.1:${servidor.address().port}/banco.html`);
await pg.waitForFunction(() => window.pronto, { timeout: 120000 });
console.log(JSON.stringify(await pg.evaluate(() => ({ erro: window.erro || null, info: window.info }))));
await pg.screenshot({ path: saida });
await nav.close(); servidor.close();
