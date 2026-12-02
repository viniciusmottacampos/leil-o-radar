// Reproduz condições parecidas com as do visualizador de artefatos (moldura isolada, regras de
// conteúdo, página escondida, biblioteca que não chega) e confere: a lista tem de funcionar sempre,
// e o mapa tem de ficar pronto assim que as condições permitirem.
// Precisa de: npm install puppeteer-core maplibre-gl@4.7.1 e de um Chrome em /usr/bin/google-chrome.
// Rode da pasta onde está o node_modules.
// Uso: node app/testes/abertura.test.mjs PASTA_DA_PAGINA [parte do nome do cenário ...]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const raiz = process.argv[2];
const quais = process.argv.slice(3);
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/ https://cdnjs.cloudflare.com https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data: blob:; connect-src 'self'; worker-src 'self' blob:; media-src data: blob:";
const BIB = fs.readFileSync(path.resolve('node_modules/maplibre-gl/dist/maplibre-gl.js'));
const espera = ms => new Promise(r => setTimeout(r, ms));
let falhas = 0;

function servidor(opcoes) {
  return new Promise(ok => {
    const s = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/hospedeiro.html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end(`<!DOCTYPE html><html><body style="margin:0"><iframe id="q" sandbox="allow-scripts allow-popups allow-forms" src="${opcoes.dentro}" style="border:0;width:1280px;height:800px;${opcoes.estiloMoldura || ''}"></iframe></body></html>`);
      }
      const p = path.join(raiz, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
      if (!p.startsWith(path.resolve(raiz)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404, { 'access-control-allow-origin': '*' }); return res.end('nao achei'); }
      const cab = { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream', 'access-control-allow-origin': '*' };
      if (opcoes.csp && p.endsWith('index.html')) cab['content-security-policy'] = CSP;
      if (opcoes.semDados && p.endsWith('imoveis.json')) { res.writeHead(500, cab); return res.end('{}'); }
      res.writeHead(200, cab);
      fs.createReadStream(p).pipe(res);
    });
    s.listen(0, '127.0.0.1', () => ok(s));
  });
}

async function ler(quadro) {
  try {
    return await Promise.race([quadro.evaluate(() => { const c = document.querySelector('#carregando'); return {
      tela: c.hidden ? 'mapa à mostra' : (c.querySelector('.anel').hidden ? 'mensagem' : 'girando'), texto: c.hidden ? '' : c.innerText.replace(/\s*\n\s*/g, ' | ').trim().slice(0, 210),
      cartoes: document.querySelectorAll('.cartao').length, canvas: !!document.querySelector('#mapa canvas'), deNovo: !document.querySelector('#mapa-de-novo').hidden }; }),
      espera(4000).then(() => ({ tela: 'sem resposta' }))]);
  } catch (e) { return { tela: 'erro ao ler', erro: String(e).slice(0, 160) }; }
}
async function buscaFunciona(quadro) {
  return quadro.evaluate(async () => { const b = document.querySelector('#busca'); b.focus(); b.value = 'niteroi'; b.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 100)); const s = document.querySelector('#sugestoes button'); if (!s) return 'sem sugestões'; s.click(); await new Promise(r => setTimeout(r, 300));
    const n = document.querySelectorAll('.cartao').length, t = document.querySelector('#contagem').innerText.replace(/\n/g, ' '); document.querySelector('.cartao').click(); await new Promise(r => setTimeout(r, 300));
    const f = !document.querySelector('#ficha').hidden; document.querySelector('#fechar-ficha').click(); document.querySelector('#limpar-tudo').click(); return n + ' cartões (' + t + '), ficha ' + (f ? 'abre' : 'NÃO abre'); });
}

async function rodar(nome, op) {
  const s1 = await servidor(op);
  const base = `http://127.0.0.1:${s1.address().port}/`;
  let s2 = null, entrada = base + 'index.html';
  if (op.moldura) { s2 = await servidor({ ...op, dentro: base + 'index.html' }); entrada = `http://127.0.0.1:${s2.address().port}/hospedeiro.html`; }
  const navegador = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--site-per-process'] });
  const pg = await navegador.newPage();
  await pg.setViewport({ width: 1300, height: 820 });
  const avisos = [];
  await pg.setRequestInterception(true);
  pg.on('request', r => {
    const u = r.url();
    const m = /(cdn\.jsdelivr\.net|unpkg\.com|cdnjs\.cloudflare\.com).*maplibre-gl\.js$/.exec(u);
    if (m) { const qual = m[1].includes('jsdelivr') ? 'jsdelivr' : m[1].includes('unpkg') ? 'unpkg' : 'cdnjs';
      if ((op.travar || []).includes(qual)) return;                       // nunca responde
      if ((op.falhar || []).includes(qual)) return r.abort();
      return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: BIB }); }
    if (u.includes('fonts.googleapis.com')) { if (op.fonteTravada) return; return r.respond({ status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '' }); }
    r.continue();
  });
  pg.on('console', m => { if (m.type() === 'error') avisos.push(`[console] ${m.text().slice(0, 200)}`); });
  pg.on('pageerror', e => avisos.push('[erro] ' + String(e).slice(0, 260)));
  pg.goto(entrada, { waitUntil: 'domcontentloaded' }).catch(e => avisos.push('[goto] ' + String(e).slice(0, 120)));
  let outra = null;
  if (op.fundo) { await espera(150); outra = await navegador.newPage(); await outra.goto('about:blank'); await outra.bringToFront(); }
  await espera(op.espera || 7000);
  const quadro = () => op.moldura ? (pg.frames().find(f => f.url().includes('index.html')) || pg.mainFrame()) : pg.mainFrame();
  const antes = await ler(quadro());
  let busca = '';
  if (antes.cartoes) busca = await buscaFunciona(quadro()).catch(e => 'erro: ' + String(e).slice(0, 120));
  let depois = null;
  if (op.fundo) { await pg.bringToFront(); await espera(3500); depois = await ler(quadro()); }
  if (op.mostrarDepois) { await pg.evaluate(() => { document.querySelector('#q').style.display = 'block'; }); await espera(3500); depois = await ler(quadro()); }
  if (op.esperaFinal) { await espera(op.esperaFinal); depois = await ler(quadro()); }
  const fim = depois || antes;
  const listaOk = op.semDados ? antes.cartoes === 0 && antes.tela === 'mensagem' : antes.cartoes === 60 && /ficha abre/.test(busca);
  const mapaOk = op.mapaEsperado === 'mensagem' ? fim.tela === 'mensagem' : fim.tela === 'mapa à mostra' && fim.canvas;
  if (!listaOk || !mapaOk) falhas++;
  console.log(`\n=== ${nome}: lista ${listaOk ? 'ok' : 'FALHOU'}, mapa ${mapaOk ? 'ok' : 'FALHOU'}`);
  console.log('   logo ao abrir: ' + JSON.stringify(antes) + (busca ? '\n   busca por Niterói: ' + busca : ''));
  if (depois) console.log('   depois: ' + JSON.stringify(depois));
  const diario = await quadro().evaluate(() => { document.querySelector('#abrir-sobre').click(); const d = document.querySelector('#diario'); return d ? d.textContent.split('\n').slice(0, -1).join(' / ') : 'sem diário'; }).catch(() => 'sem diário');
  console.log('   diário: ' + diario.slice(0, 560));
  [...new Set(avisos)].filter(a => !/favicon|404 \(Not Found\)/.test(a)).slice(0, 5).forEach(a => console.log('   ' + a));
  await navegador.close(); s1.close(); if (s2) s2.close();
}

const cenarios = {
  normal: {},
  'moldura isolada com regras de conteúdo': { moldura: true, csp: true },
  'aba em segundo plano por 8 s': { fundo: true, espera: 8000 },
  'moldura escondida ao abrir': { moldura: true, estiloMoldura: 'display:none', espera: 8000, mostrarDepois: true },
  'biblioteca travada no primeiro endereço': { travar: ['jsdelivr'], espera: 6000, esperaFinal: 14000 },
  'biblioteca falha nos dois primeiros': { falhar: ['jsdelivr', 'unpkg'], espera: 7000 },
  'biblioteca não chega por nenhum': { falhar: ['jsdelivr', 'unpkg', 'cdnjs'], espera: 6000, mapaEsperado: 'mensagem' },
  'fonte do Google travada': { fonteTravada: true, espera: 7000 },
  'dados não chegam': { semDados: true, espera: 5000, mapaEsperado: 'mensagem' },
};
for (const [nome, op] of Object.entries(cenarios)) if (!quais.length || quais.some(q => nome.includes(q))) await rodar(nome, op);
console.log('\ncenários com falha:', falhas);
