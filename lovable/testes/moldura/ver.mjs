// Uso: PUBLICADO=pasta_do_publicar.py LISTA=lista_da_caixa.csv node ver.mjs   (com `npx vite` rodando nesta pasta)
// Abre o aplicativo de ensaio (a moldura de verdade, com cabeçalho e barra parecidos com os do app) e confere.
import { createRequire } from 'node:module';
const T = new URL('../../../app/testes/', import.meta.url).pathname;
const require = createRequire(T);
const puppeteer = require('puppeteer-core');
import fs from 'node:fs';
const BASE = 'http://localhost:5199';
const LOCAIS = [[/three(@0\.128\.0|\.js\/r128)\/(build\/)?three\.min\.js$/, 'node_modules/three/build/three.min.js'], [/maplibre-gl[@/]4\.7\.1\/(dist\/)?maplibre-gl\.js$/, 'node_modules/maplibre-gl/dist/maplibre-gl.js'],
  [/maplibre-gl[@/]4\.7\.1\/(dist\/)?maplibre-gl\.css$/, 'node_modules/maplibre-gl/dist/maplibre-gl.css'],
  [/pdf(js-dist@|\.js\/)3\.11\.174\/(build\/)?pdf\.min\.js$/, 'node_modules/pdfjs-dist/build/pdf.min.js'], [/pdf(js-dist@|\.js\/)3\.11\.174\/(build\/)?pdf\.worker\.min\.js$/, 'node_modules/pdfjs-dist/build/pdf.worker.min.js']];
const navegador = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
let ok = 0, falhas = 0; const problemas = [];
const confere = (nome, cond, det = '') => { cond ? ok++ : falhas++; console.log(`${cond ? 'ok ' : 'FALHOU'} ${nome}${cond ? '' : ' -> ' + JSON.stringify(det)}`); };
async function abrir(caminho, largura, altura) {
  const pagina = await navegador.newPage();
  await pagina.setViewport({ width: largura, height: altura, deviceScaleFactor: 1 });
  await pagina.setRequestInterception(true);
  pagina.on('request', (r) => {
    const u = r.url();
    if (u.includes('fonts.googleapis.com') || u.includes('fonts.gstatic.com')) return r.respond({ status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '' });
    for (const [re, arq] of LOCAIS) if (re.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(T + arq) });
    // o balde de verdade entrega o .gz como arquivo comum (sem Content-Encoding); o servidor de ensaio não
    if (u.endsWith('.json.gz')) return r.respond({ status: 200, contentType: 'application/gzip', body: fs.readFileSync((process.env.PUBLICADO || '/home/claude/publicado') + '/dados/data/' + u.split('/').pop()) });
    r.continue();
  });
  pagina.on('console', (m) => { if (m.type() === 'error') problemas.push(caminho + ' console: ' + m.text().slice(0, 200)); });
  pagina.on('pageerror', (e) => problemas.push(caminho + ' erro: ' + String(e).slice(0, 200)));
  pagina.on('requestfailed', (r) => { if (!/favicon|googleapis|google\.com|gstatic/.test(r.url())) problemas.push(caminho + ' pedido: ' + r.url().slice(0, 140) + ' ' + (r.failure()?.errorText || '')); });
  pagina.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) problemas.push(caminho + ' ' + r.status() + ': ' + r.url().slice(0, 140)); });
  await pagina.goto(BASE + caminho, { waitUntil: 'domcontentloaded', timeout: 60000 });
  return pagina;
}
const medidas = (pagina) => pagina.evaluate(() => {
  const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), w: Math.round(b.width), h: Math.round(b.height) }; };
  const f = document.querySelector('iframe');
  return { cab: r(document.getElementById('cabecalho-app')), nav: r(document.getElementById('barra-app')), moldura: r(f), alto: innerHeight, largo: innerWidth, rola: document.documentElement.scrollHeight > innerHeight + 1, src: f?.getAttribute('src') };
});
const dentro = async (pagina) => { const h = await pagina.waitForSelector('iframe', { timeout: 20000 }); return h.contentFrame(); };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. landing, visitante, computador
let p = await abrir('/radar-leiloes-landing-page?usuario=', 1440, 900);
let f = await dentro(p); await espera(3500);
let m = await medidas(p);
confere('landing: cabeçalho em cima, barra embaixo, moldura no meio, sem rolagem da página', m.cab.t === 0 && m.nav.b === m.alto && m.moldura.t === m.cab.b && m.moldura.b === m.nav.t && m.moldura.w === m.largo && !m.rola, m);
let d = await f.evaluate(() => ({ hospedado: !!(window.RADAR_CFG && RADAR_CFG.hospedado), vista: RADAR_CFG.vista, texto: document.body.innerText.replace(/\s+/g, ' ').slice(0, 160), pai: location.pathname }));
confere('landing: a página do Radar abriu por dentro, na vista da home', d.hospedado && d.vista === 'inicio' && d.pai === '/radar/index.html' && d.texto.length > 40, d);
await p.screenshot({ path: '/tmp/moldura-landing.png' });
await p.close();

// 2. sistema, pessoa logada, computador
p = await abrir('/radar-leiloes?usuario=comum', 1440, 900);
f = await dentro(p); await espera(6000);
m = await medidas(p);
confere('sistema: moldura entre o cabeçalho e a barra', m.moldura.t === m.cab.b && m.moldura.b === m.nav.t && !m.rola, m);
d = await f.evaluate(() => ({ vista: RADAR_CFG.vista, hash: location.hash, texto: document.body.innerText.replace(/\s+/g, ' ').slice(0, 220), mapa: !!document.querySelector('.maplibregl-canvas, canvas') }));
confere('sistema: abriu no radar com a lista', d.vista === 'radar' && d.hash === '#radar' && /im[óo]ve/i.test(d.texto), d);
confere('sistema: o endereço do app acompanha (#radar)', (await p.evaluate(() => location.pathname + location.hash)) === '/radar-leiloes#radar');
// abrir a ficha de um imóvel pelo endereço de dentro e ver o endereço do app acompanhar
await f.evaluate(() => { location.hash = '#imovel-1444414872480'; });
await espera(2500);
confere('sistema: ficha aberta espelha no endereço do app', (await p.evaluate(() => location.hash)) === '#imovel-1444414872480', await p.evaluate(() => location.href));
await p.screenshot({ path: '/tmp/moldura-ficha.png' });
// abrir direto num endereço de ficha
await p.close();
p = await abrir('/radar-leiloes#imovel-1444414872480', 1440, 900);
f = await dentro(p); await espera(4000);
d = await f.evaluate(() => ({ hash: location.hash, texto: document.body.innerText.replace(/\s+/g, ' ').slice(0, 5000) }));
confere('sistema: link direto de um imóvel abre a ficha dele', d.hash === '#imovel-1444414872480' && /Itaipua/i.test(d.texto), { hash: d.hash, tem: /Itaipua/i.test(d.texto) });
await p.close();

// 3. celular
p = await abrir('/radar-leiloes', 390, 844);
f = await dentro(p); await espera(5000);
m = await medidas(p);
confere('celular: moldura entre o cabeçalho e a barra, largura inteira', m.moldura.t === m.cab.b && m.moldura.b === m.nav.t && m.moldura.w === 390 && !m.rola, m);
await p.screenshot({ path: '/tmp/moldura-celular.png' });
await p.close();

// 4. ainda sem dados: aviso, e atalho do Admin só para quem administra
p = await abrir('/radar-leiloes?usuario=admin&dados=nao', 1200, 800);
await espera(800);
d = await p.evaluate(() => ({ texto: document.querySelector('main').innerText, moldura: !!document.querySelector('iframe') }));
confere('sem dados: aviso no lugar da moldura, com atalho para o Admin', !d.moldura && /sendo preparada/.test(d.texto) && /Admin/.test(d.texto), d);
await p.close();

// 5. Admin: tela de envio da lista
p = await abrir('/admin/radar-leiloes?usuario=admin', 1280, 900);
await espera(800);
d = await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 600));
confere('admin: mostra o que está no ar', /No ar agora/.test(d) && /21\.400/.test(d) && /09\/12\/2026/.test(d), d);
const entrada = await p.$('input[type=file]');
await entrada.uploadFile(process.env.LISTA);
await espera(2500);
let est = await p.evaluate(() => ({ listas: window.__sb_estado.tabelas().radar_listas, subidas: window.__sb_estado.reg.subidas, texto: document.body.innerText.replace(/\s+/g, ' ') }));
if (!est.listas.length) { await p.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /enviar/i.test(x.innerText) && !x.disabled); if (b) b.click(); }); await espera(2500); est = await p.evaluate(() => ({ listas: window.__sb_estado.tabelas().radar_listas, subidas: window.__sb_estado.reg.subidas, texto: document.body.innerText.replace(/\s+/g, ' ') })); }
const l = est.listas[0] || {};
confere('admin: a lista de 09/12 é aceita, sobe para a pasta privada e entra na fila', est.listas.length === 1 && est.subidas.length === 1 && /^listas\//.test(est.subidas[0].caminho) && l.data_geracao === '2026-12-09' && l.imoveis === 21401 && l.status === 'pendente' && /Na fila/.test(est.texto), { l, subidas: est.subidas, trecho: est.texto.slice(0, 300) });
await p.screenshot({ path: '/tmp/moldura-admin.png' });
await p.close();

console.log(`\n${ok} ok, ${falhas} falhas, ${problemas.length} problemas no console ou na rede`);
problemas.slice(0, 12).forEach((x) => console.log('  ' + x));
await navegador.close();
process.exit(falhas || problemas.length ? 1 : 0);
