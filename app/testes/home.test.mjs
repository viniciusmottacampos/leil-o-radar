// Home do Radar: confere a história por rolagem, os cartões que funcionam e a passagem para o sistema.
// Uso: node testar-home.mjs PASTA_DA_PAGINA
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const raiz = path.resolve(process.argv[2]);
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json' };
const LOCAIS = [[/three(@0\.128\.0|\.js\/r128)\/(build\/)?three\.min\.js$/, 'node_modules/three/build/three.min.js', 'three'], [/maplibre-gl[@/]4\.7\.1\/(dist\/)?maplibre-gl\.js$/, 'node_modules/maplibre-gl/dist/maplibre-gl.js', 'maplibre']];
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/ https://cdnjs.cloudflare.com https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data: blob:; connect-src 'self'; worker-src blob:; child-src blob:";
const espera = ms => new Promise(r => setTimeout(r, ms));
let falhas = 0;
const confere = (cond, texto, extra) => { console.log((cond ? 'ok   ' : 'FALHA') + ' ' + texto + (cond || extra === undefined ? '' : '  -> ' + JSON.stringify(extra))); if (!cond) falhas++; };

function servir(op = {}) {
  return new Promise(ok => {
    const s = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/hospedeiro.html') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(`<!DOCTYPE html><html><body style="margin:0"><iframe id="q" sandbox="allow-scripts allow-popups allow-forms" src="${op.dentro}" style="border:0;width:1280px;height:800px"></iframe></body></html>`); }
      const p = path.join(raiz, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
      if (!p.startsWith(raiz) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404, { 'access-control-allow-origin': '*' }); return res.end(); }
      const cab = { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream', 'access-control-allow-origin': '*' };
      if (op.csp && p.endsWith('index.html')) cab['content-security-policy'] = CSP;
      res.writeHead(200, cab);
      if (p.endsWith('index.html')) return res.end(fs.readFileSync(p, 'utf8').replace('var E = {', 'var E = window.__E = {'));
      fs.createReadStream(p).pipe(res);
    });
    s.listen(0, '127.0.0.1', () => ok(s));
  });
}
async function abrir(op = {}) {
  const s = await servir(op), base = `http://127.0.0.1:${s.address().port}/`;
  let s2 = null, entrada = base + 'index.html' + (op.hash || '');
  if (op.moldura) { s2 = await servir({ ...op, dentro: entrada }); entrada = `http://127.0.0.1:${s2.address().port}/hospedeiro.html`; }
  const nav = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
    args: ['--no-sandbox', '--hide-scrollbars', '--site-per-process'].concat(op.semGl ? ['--disable-gpu', '--disable-3d-apis'] : ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist']) });
  const pg = await nav.newPage();
  await pg.setViewport({ width: op.w || 1440, height: op.h || 810, hasTouch: !!op.toque, isMobile: !!op.toque });
  if (op.calmo) await pg.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  const pedidos = [], problemas = [];
  await pg.setRequestInterception(true);
  pg.on('request', r => {
    const u = r.url();
    if (u.includes('fonts.googleapis.com')) return r.respond({ status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '' });
    for (const [re, arq, nome] of LOCAIS) if (re.test(u)) { pedidos.push(nome); if ((op.falhar || []).includes(nome)) return r.abort(); return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.resolve(arq)) }); }
    if (!u.startsWith('http://127.0.0.1') && !u.startsWith('data:') && !u.startsWith('blob:') && !u.startsWith('about:')) { problemas.push('pedido para fora: ' + u); return r.abort(); }
    r.continue();
  });
  pg.on('console', m => { if (m.type() === 'error' && !/GPU stall|GL Driver|ERR_FAILED|Failed to load resource/.test(m.text())) problemas.push('console: ' + m.text().slice(0, 240)); });
  pg.on('pageerror', e => problemas.push('erro na página: ' + String(e).slice(0, 300)));
  await pg.goto(entrada, { waitUntil: 'domcontentloaded' });
  const quadro = () => op.moldura ? (pg.frames().find(f => f.url().includes('index.html')) || pg.mainFrame()) : pg.mainFrame();
  await espera(600);
  await quadro().waitForFunction(() => window.__E && window.__E.pronto, { timeout: 60000 });
  return { pg, quadro, pedidos, problemas, fechar: async () => { await nav.close(); s.close(); if (s2) s2.close(); } };
}
const cenaPronta = q => q.waitForFunction(() => document.documentElement.classList.contains('cena-pronta') || document.documentElement.classList.contains('sem-cena'), { timeout: 60000 });
const rolar = (q, p) => q.evaluate(p => { const r = document.querySelector('#inicio'), h = document.querySelector('#historia'); r.scrollTop = h.offsetTop + p * (h.offsetHeight - r.clientHeight); }, p);

// ---------- 1. a home abre, enche os números e conta a história
{
  const t = await abrir(); const q = t.quadro();
  await cenaPronta(q); await espera(2200);
  let r = await q.evaluate(() => { const n = k => document.querySelector('[data-n="' + k + '"]').textContent.trim(); const im = __home.casa(), D = Motor.detalhar(im, __E.prem, __E.ctx);
    const R = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(Math.round(v));
    return { vista: __E.vista, classes: document.documentElement.className, imoveis: n('t-imoveis'), fortes: n('t-fortes'), precisao: n('t-precisao'), titulo: n('titulo'), casa: im.e, nota: n('nota'),
      tetos: n('tetos').includes(R(D.tetoMorar)) && n('tetos').includes(R(D.tetoInvestir)), total: n('conta').includes(R(D.noMinimo.total)), ref: n('referencia').includes(R(im.vr)),
      regua: !!document.querySelector('#h-regua .regua'), cartoes: document.querySelectorAll('#h-lista .cartao').length, atalhos: document.querySelectorAll('#h-cidades-atalho button').length,
      resumo: document.querySelector('#h-resumo').textContent.includes(im.i), caixa: document.querySelector('#h-caixa').href, ficha: document.querySelector('#h-ficha').getAttribute('href'),
      mapaDoSistema: !!document.querySelector('#mapa canvas'), fortesContadas: __E.imoveis.filter(i => i.nota >= Motor.FORTE).length }; });
  console.log('home', JSON.stringify(r));
  confere(r.vista === 'inicio' && /cena-pronta/.test(r.classes) && !/v-radar/.test(r.classes), 'abre na home com a cena 3D pronta');
  confere(r.imoveis === '8.296' && r.fortes === '813' && +r.fortes === r.fortesContadas && r.precisao === '78%', 'números gerais vêm dos dados', r);
  confere(r.tetos && r.total && r.ref && /^Nota \d+\./.test(r.nota), 'os números da história são os do motor para aquele imóvel');
  confere(r.regua && r.cartoes === 3 && r.atalhos === 5 && r.resumo, 'régua, lista, atalhos e resumo preenchidos');
  confere(/venda-imoveis\.caixa\.gov\.br.*hdnimovel=\d+/.test(r.caixa) && /^#imovel-\d+$/.test(r.ficha), 'botões levam ao anúncio da Caixa e à ficha');
  confere(!r.mapaDoSistema && !t.pedidos.includes('maplibre'), 'na home o mapa do sistema ainda não foi criado');
  // cada cena mostra o seu texto, e a peça certa ganha etiqueta
  const cenas = await q.evaluate(() => Object.keys(Cena.ROTEIRO));
  let ruins = [];
  for (const c of cenas) {
    const meio = await q.evaluate(c => { const r = Cena.ROTEIRO[c]; return c === 'abertura' ? 0 : (r[0] + Math.min(1, r[1])) / 2; }, c);
    await rolar(q, meio); await espera(650);
    const v = await q.evaluate(c => { const el = document.querySelector('.copy[data-cena="' + c + '"]'), outros = [...document.querySelectorAll('.copy')].filter(x => x !== el && +x.style.opacity > 0.05).length;
      const peca = document.querySelector('#h-peca'), r = el.getBoundingClientRect(); return { o: +el.style.opacity, outros, peca: +peca.style.opacity > 0.5 ? peca.textContent : '', dentro: r.top >= 40 && r.bottom <= innerHeight + 2, d: Math.round(__home.cena().distancia()) }; }, c);
    const querPeca = ['terreno', 'fundacao', 'paredes', 'interior', 'telhado', 'porta'].includes(c);
    if (!(v.o > 0.98 && v.outros === 0 && v.dentro && (!!v.peca === querPeca))) ruins.push([c, v]);
  }
  confere(ruins.length === 0, 'as 13 cenas mostram só o seu texto, dentro da tela, com a etiqueta da peça nas 6 cenas da casa', ruins);
  r = await q.evaluate(() => ({ p: __home.S.p, nav: document.querySelector('#h-nav').className, trilha: document.querySelectorAll('#h-trilha button').length, atual: [...document.querySelectorAll('#h-trilha button')].findIndex(b => b.getAttribute('aria-current')) }));
  confere(r.trilha === 13 && r.atual === 12 && /dark/.test(r.nav), 'trilha com 13 pontos acompanha a rolagem');
  // outro imóvel
  const antes = await q.evaluate(() => __home.casa().i);
  await q.evaluate(() => document.querySelector('#h-outro').click()); await espera(2500);
  r = await q.evaluate(() => ({ id: __home.casa().i, titulo: document.querySelector('[data-n="endereco"]').textContent, ficha: document.querySelector('#h-ficha').getAttribute('href'), resumo: document.querySelector('#h-resumo').textContent }));
  confere(r.id !== antes && r.ficha === '#imovel-' + r.id && r.resumo.includes(r.id), 'o botão troca o imóvel da história e refaz textos e links');
  // simulador
  r = await q.evaluate(() => { const s = document.querySelector('#h-lance'), a = document.querySelector('#h-lance-frase').textContent, x0 = document.querySelector('#h-regua .seu-lance').style.left; s.value = +s.min + (+s.max - +s.min) * 0.6; s.dispatchEvent(new Event('input', { bubbles: true }));
    return { mudou: document.querySelector('#h-lance-frase').textContent !== a, x0, x1: document.querySelector('#h-regua .seu-lance').style.left, v: document.querySelector('#h-lance-v').textContent }; });
  confere(r.mudou && r.x0 !== r.x1 && /^R\$/.test(r.v), 'o simulador de lance da home refaz a conta e move a marca na régua');
  // peça por peça
  await q.evaluate(() => { const r = document.querySelector('#inicio'); r.scrollTop = document.querySelector('#explorar').offsetTop + 260; }); await espera(1500);
  const caixa = await q.evaluate(() => { const b = document.querySelector('#x-pin').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, dono: document.querySelector('#gl').parentNode.id }; });
  await t.pg.mouse.move(caixa.x, caixa.y - 60); await espera(500); await t.pg.mouse.move(caixa.x + 4, caixa.y - 56); await espera(700);
  r = await q.evaluate(() => ({ sel: __home.X.sel, rot: document.querySelector('#x-label').textContent, o: document.querySelector('#x-label').style.opacity }));
  confere(caixa.dono === 'x-pin' && !!r.sel && r.rot.length > 3 && +r.o === 1, 'no peça por peça, passar o mouse numa peça mostra o nome e o que ela é na conta', r);
  r = await q.evaluate(() => { const f = document.querySelector('#x-range'); f.value = 0; f.dispatchEvent(new Event('input', { bubbles: true })); return __home.X.alvo; });
  await espera(1500);
  confere(r === 0 && (await q.evaluate(() => __home.X.e)) < 0.05, 'a barra junta a casa de novo');
  // busca da home leva ao sistema
  await q.evaluate(() => { document.querySelector('#h-busca-1').value = 'niteroi'; document.querySelector('#h-busca-1').closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await q.waitForFunction(() => document.querySelector('#carregando').hidden, { timeout: 60000 }); await espera(800);
  r = await q.evaluate(() => ({ vista: __E.vista, hash: location.hash, regiao: __E.filtro.regiao && __E.filtro.regiao.nome, f: __E.filtrados.length, mapa: !!__E.mapa, busca: document.querySelector('#busca').value, inicio: getComputedStyle(document.querySelector('#inicio')).display }));
  console.log('busca', JSON.stringify(r));
  confere(r.vista === 'radar' && r.hash === '#radar' && r.regiao === 'Niterói' && r.f > 0 && r.mapa && r.inicio === 'none', 'buscar na home abre o sistema já filtrado e o mapa nasce nessa hora');
  // volta para a home pelo nome
  await q.evaluate(() => document.querySelector('.marca h1 a').click()); await espera(900);
  r = await q.evaluate(() => ({ vista: __E.vista, app: getComputedStyle(document.querySelector('#app')).display, topo: document.querySelector('#inicio').scrollTop > 100 }));
  confere(r.vista === 'inicio' && r.app === 'none' && r.topo, 'o nome no sistema volta para a home, no ponto em que ela estava');
  // cartão da lista abre a ficha
  const k = await q.evaluate(() => { const c = document.querySelector('#h-lista .cartao'); c.click(); return __E.imoveis[+c.dataset.k].i; }); await espera(1200);
  r = await q.evaluate(() => ({ hash: location.hash, aberta: !document.querySelector('#ficha').hidden, id: __E.aberto && __E.aberto.i, filtro: __E.filtro.regiao }));
  confere(r.hash === '#imovel-' + k && r.aberta && r.id === k, 'cartão da home abre a ficha daquele imóvel');
  await q.evaluate(() => { location.hash = 'inicio'; }); await espera(500);
  r = await q.evaluate(() => ({ vista: __E.vista, aberta: !document.querySelector('#ficha').hidden }));
  confere(r.vista === 'inicio' && !r.aberta, 'voltar para a home fecha a ficha');
  // atalho de filtro
  await q.evaluate(() => [...document.querySelectorAll('#h-filtros button')].find(b => b.textContent === 'Casas').click()); await espera(900);
  r = await q.evaluate(() => ({ vista: __E.vista, so: __E.filtrados.every(i => i.g === 1), f: __E.filtrados.length, chip: document.querySelector('#chips-tipo .chip[data-g="1"]').getAttribute('aria-pressed'), regiao: __E.filtro.regiao }));
  confere(r.vista === 'radar' && r.so && r.f > 100 && r.chip === 'true' && !r.regiao, 'atalho "Casas" abre o sistema só com casas', r);
  await q.evaluate(() => { location.hash = 'inicio'; }); await espera(400);
  await q.evaluate(() => [...document.querySelectorAll('#h-filtros button')].find(b => b.textContent === 'Só as fortes').click()); await espera(900);
  r = await q.evaluate(() => ({ f: __E.filtrados.length, chips: document.querySelectorAll('.chip[aria-pressed="true"]').length }));
  confere(r.f === 813 && r.chips === 0, 'atalho "Só as fortes" troca o filtro anterior pelas 813', r);
  await q.evaluate(() => { location.hash = 'inicio'; }); await espera(400);
  await q.evaluate(() => document.querySelector('#h-sobre').click()); await espera(600);
  r = await q.evaluate(() => ({ vista: __E.vista, sobre: !document.querySelector('#sobre').hidden }));
  confere(r.vista === 'radar' && r.sobre, '"Como a conta é feita" abre a explicação no sistema');
  confere(t.problemas.length === 0, 'sem erros na página', t.problemas.slice(0, 5));
  await t.fechar();
}
// ---------- 2. link direto do sistema não carrega a cena 3D
{
  const t = await abrir({ hash: '#radar' }); const q = t.quadro();
  await q.waitForFunction(() => document.querySelector('#carregando').hidden, { timeout: 60000 }); await espera(1500);
  const r = await q.evaluate(() => ({ vista: __E.vista, tres: !!window.THREE, cena: !!__home.cena(), classes: document.documentElement.className }));
  confere(r.vista === 'radar' && !r.tres && !r.cena && !t.pedidos.includes('three'), 'quem abre direto no sistema não baixa a biblioteca 3D', r);
  await q.evaluate(() => document.querySelector('.marca h1 a').click());
  await cenaPronta(q); await espera(800);
  confere(await q.evaluate(() => !!__home.cena() && __E.vista === 'inicio'), 'indo para a home depois, a cena nasce');
  await t.fechar();
}
// ---------- 3. dentro de moldura isolada, com as regras de conteúdo do visualizador
{
  const t = await abrir({ moldura: true, csp: true }); const q = t.quadro();
  await cenaPronta(q); await espera(2500);
  const r = await q.evaluate(() => ({ classes: document.documentElement.className, rua: document.querySelector('#h-rua').textContent, imoveis: document.querySelector('[data-n="t-imoveis"]').textContent, diario: __E.diario.slice(-4) }));
  confere(/cena-pronta/.test(r.classes) && r.rua.length > 2 && r.imoveis === '8.296', 'em moldura isolada a home abre com cena, ruas e números', r);
  confere(t.problemas.length === 0, 'sem pedidos barrados nem erros na moldura', t.problemas.slice(0, 5));
  await t.fechar();
}
// ---------- 4. sem aceleração gráfica
{
  const t = await abrir({ semGl: true }); const q = t.quadro(); await espera(1500);
  let r = await q.evaluate(() => ({ classes: document.documentElement.className, visiveis: [...document.querySelectorAll('.copy')].filter(c => getComputedStyle(c).opacity === '1' && c.getBoundingClientRect().height > 20).length, aviso: getComputedStyle(document.querySelector('.aviso-cena')).display, imoveis: document.querySelector('[data-n="t-imoveis"]').textContent, largura: document.querySelector('#inicio').scrollWidth - document.querySelector('#inicio').clientWidth }));
  confere(/sem-cena/.test(r.classes) && r.visiveis === 13 && r.aviso === 'block' && r.imoveis === '8.296' && r.largura <= 0 && !t.pedidos.includes('three'), 'sem WebGL a história vira texto, com aviso, e o resto funciona', r);
  await q.evaluate(() => { location.hash = 'radar'; }); await espera(1500);
  r = await q.evaluate(() => ({ cartoes: document.querySelectorAll('#lista .cartao').length, msg: document.querySelector('#carregando').innerText }));
  confere(r.cartoes === 60 && /aceleração gráfica/.test(r.msg), 'sem WebGL o sistema mostra a lista e explica como ligar o mapa');
  await t.fechar();
}
// ---------- 5. a biblioteca 3D não chega
{
  const t = await abrir({ falhar: ['three'] }); const q = t.quadro();
  await cenaPronta(q); await espera(500);
  const r = await q.evaluate(() => ({ classes: document.documentElement.className, diario: __E.diario.filter(l => /3D/.test(l)) }));
  confere(/sem-cena/.test(r.classes) && t.pedidos.filter(p => p === 'three').length === 3, 'se a biblioteca 3D falha nos três endereços, a home cai para o texto', r);
  await t.fechar();
}
// ---------- 6. celular e movimento reduzido
{
  const t = await abrir({ w: 390, h: 844, toque: true, calmo: true }); const q = t.quadro();
  await cenaPronta(q); await espera(2000);
  let ruins = [];
  for (const p of [0, 0.2, 0.33, 0.486, 0.638, 0.714, 0.863, 0.924, 0.99]) {
    await rolar(q, p); await espera(350);
    const v = await q.evaluate(() => { const el = [...document.querySelectorAll('.copy')].find(c => +c.style.opacity > 0.98); if (!el) return { sem: true }; const r = el.getBoundingClientRect(); return { cena: el.dataset.cena, topo: Math.round(r.top), baixo: Math.round(r.bottom), dir: Math.round(r.right), vaza: document.querySelector('#inicio').scrollWidth - document.querySelector('#inicio').clientWidth }; });
    if (v.sem || v.topo < 52 || v.baixo > 846 || v.dir > 390 || v.vaza > 0) ruins.push([p, v]);
  }
  confere(ruins.length === 0, 'no celular cada texto cabe na tela, sem vazar para o lado', ruins);
  const r = await q.evaluate(() => { const rolo = document.querySelector('#inicio'); rolo.scrollTop = rolo.scrollHeight; return { doc: document.documentElement.scrollWidth, vaza: rolo.scrollWidth - rolo.clientWidth, tiles: [...document.querySelectorAll('.tile')].filter(t => t.scrollWidth > t.clientWidth + 1).length }; });
  confere(r.doc <= 390 && r.vaza <= 0 && r.tiles === 0, 'no celular nenhuma seção vaza para o lado', r);
  confere(t.problemas.length === 0, 'sem erros no celular', t.problemas.slice(0, 5));
  await t.fechar();
}
console.log('\nfalhas:', falhas);
process.exit(falhas ? 1 : 0);
