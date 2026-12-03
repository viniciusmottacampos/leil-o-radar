// Banco de provas da cena 3D: desenha vários quadros numa folha só, direto no motor (sem a página).
// Uso: node banco-da-cena.mjs PASTA_DA_PAGINA SAIDA.png "quadros" [largura] [altura] [colunas] [id do imóvel]
// quadros, separados por ponto e vírgula:
//   0.31                      história, nesse ponto da rolagem (ou cena+fração: predio+0.5)
//   x:e,az,el[,peça]          explorar (elevação em graus)
//   r:recurso,k,t[,peça]      recurso da sanfona (endereco, referencia, custo, teto, vocacao, nota)
//   f:reg,e,az,el[,peça]      ficha (reg: 0 imóvel, 1 região; e: 0 inteiro, 1 em peças)
// (rode de uma pasta com puppeteer-core e three@0.128.0 instalados)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import puppeteer from 'puppeteer-core';
const [RAIZ, saida, quadros = '0;0.1;predio+0.5', lw = '640', lh = '400', col = '3', id = '1444405687454'] = process.argv.slice(2);
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const pagina = `<!DOCTYPE html><html><body style="margin:0;background:#222;font:12px sans-serif;color:#fff">
<canvas id="gl" style="position:absolute;left:-9999px"></canvas><div id="grade" style="display:grid;grid-template-columns:repeat(${col},${lw}px);gap:4px;padding:4px"></div>
<script src="/three.min.js"></script><script src="/src/motor.js"></script><script src="/src/mapa.js"></script><script src="/src/cena.js"></script>
<script>
(async function () {
  try {
    const [ims, meta, ref, malha, indice] = await Promise.all(['data/imoveis.json','data/meta.json','data/referencias.json','data/malha.json','mapa/indice.json'].map(u => fetch('/' + u).then(r => r.json())));
    const ctx = Motor.contexto(meta, ref), prem = Object.assign({}, Motor.PADRAO);
    ims.forEach(im => { Motor.completar(im); im.uf = (meta.cidades_uf || [])[im.c] || meta.uf; im.nota = Motor.resumir(im, prem, ctx).nota; im.loc = im.la + ',' + im.lo; });
    const tela = document.getElementById('gl'), eng = Cena.criar(THREE, tela, {});
    const t0 = performance.now();
    eng.definirEstado(malha); eng.definirPontos(ims, Motor.FORTE);
    Mapa.Pacotes.indice = indice;
    const im = ims.find(i => i.i === '${id}');
    const qs = Cena.quadradosEmVolta(im.lo, im.la, 2700);
    await Promise.all(qs.map(q => Mapa.Pacotes.pegar(q.z, q.x, q.y).then(b => { q.dados = b ? Cena.lerQuadrado(new Uint8Array(b), Cena.CAMADAS) : null; }, () => { q.dados = null; })));
    const ent = Cena.entorno(im, qs), k = Math.cos(im.la * Math.PI / 180) * 111320, viz = [];
    ims.forEach(o => { if (o === im || o.loc === im.loc) return; const x = (o.lo - im.lo) * k, z = -(o.la - im.la) * 110574; if (x * x + z * z < 2600 * 2600) viz.push({ x, z, forte: o.nota >= Motor.FORTE }); });
    const mq = Cena.maqueteDe(im), med = eng.definirMaquete(mq);
    const rua = eng.definirImovel(im, ent, { rua: im.e.split(', n.')[0], vizinhos: viz, frente: med.frente });
    const praia = Cena.maisPerto(ent.areas.filter(a => a.tipo === 'praia'));
    window.info = { rua, vias: ent.vias.length, aguas: ent.aguas.length, areas: ent.areas.length, predios: ent.predios.length, lugares: ent.lugares.length, vizinhos: viz.length, praia: praia && Math.round(praia.d), maquete: mq, quadrados: qs.filter(q => q.dados).length + '/' + qs.length, preparo: Math.round(performance.now() - t0) };
    const W = ${lw}, H = ${lh}, grade = document.getElementById('grade');
    eng.tamanho(W, H, 1);
    const lista = ${JSON.stringify(quadros)}.split(';').map(s => {
      s = s.trim();
      if (s.startsWith('x:')) { const a = s.slice(2).split(','); return { modo: 'explorar', e: +a[0], az: +a[1], el: +a[2], sel: a[3] || null, rot: s }; }
      if (s.startsWith('r:')) { const a = s.slice(2).split(','); return { modo: 'recurso', qual: a[0], k: +a[1], t: +a[2] || 0, sel: a[3] || null, nota: im.nota, niveis: { min: 0.57, inv: 0.72, mor: 0.91 }, ret: { x: 40, y: 30, w: W - 120, h: H - 60 }, rot: s }; }
      if (s.startsWith('f:')) { const a = s.slice(2).split(','); return { modo: 'ficha', reg: +a[0], e: +a[1], az: +a[2], el: +a[3], sel: a[4] || null, t: 1, rot: s }; }
      const m = /^([a-z]+)\\+(-?[\\d.]+)$/.exec(s);
      return { modo: 'historia', p: m ? Cena.P(m[1], +m[2]) : +s, t: 2.2, calmo: false, mx: 0, my: 0, rot: s };
    });
    for (const v of lista) {
      const a = performance.now(); eng.quadro(v); const ms = performance.now() - a;
      const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(tela, 0, 0, W, H);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.font = '12px sans-serif';
      x.fillText(v.rot + (v.modo === 'historia' ? '  p=' + v.p.toFixed(3) : '') + '  d=' + Math.round(eng.distancia()) + ' m  ' + ms.toFixed(0) + ' ms', 8, 16);
      eng.pecas().forEach(pc => { const q = eng.ancora(pc.id); if (q && q[2]) { x.fillStyle = '#f0f'; x.fillRect(q[0] - 3, q[1] - 3, 6, 6); x.fillText(pc.id, q[0] + 6, q[1] + 4); } });
      const pr = eng.pontoDaRua(); if (pr && pr[2] && eng.distancia() < 3000) { x.fillStyle = '#0ff'; x.fillRect(pr[0] - 3, pr[1] - 3, 6, 6); }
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
const n = quadros.split(';').length, c = +col;
await pg.setViewport({ width: c * (+lw + 4) + 4, height: Math.ceil(n / c) * (+lh + 4) + 4, deviceScaleFactor: 1 });
pg.on('console', m => { if (!/GPU stall|GL Driver/.test(m.text())) console.log('console', m.type(), m.text().slice(0, 300)); });
pg.on('pageerror', e => console.log('erro', String(e).slice(0, 400)));
await pg.goto(`http://127.0.0.1:${servidor.address().port}/banco.html`);
await pg.waitForFunction(() => window.pronto, { timeout: 180000 });
console.log(JSON.stringify(await pg.evaluate(() => ({ erro: window.erro || null, info: window.info }))));
await pg.screenshot({ path: saida });
await nav.close(); servidor.close();
