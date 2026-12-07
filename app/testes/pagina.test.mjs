// Sobe a página montada num servidor local e confere no Chrome sem janela.
// Uso: node testar.mjs PASTA_DA_PAGINA PASTA_DAS_FOTOS
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const [raiz, fotos] = process.argv.slice(2);
fs.mkdirSync(fotos, { recursive: true });
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.bin': 'application/octet-stream', '.woff2': 'font/woff2' };
const FONTE = path.resolve('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');

const servidor = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__fonte.woff2') { res.writeHead(200, { 'content-type': 'font/woff2' }); return fs.createReadStream(FONTE).pipe(res); }
  let p = path.join(raiz, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
  if (!p.startsWith(path.resolve(raiz)) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('nao achei'); }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' });
  if (p.endsWith('index.html')) {
    // só no teste: deixa o estado da página à vista
    return res.end(fs.readFileSync(p, 'utf8').replace('var E = {', 'var E = window.__E = {'));
  }
  fs.createReadStream(p).pipe(res);
});
await new Promise(r => servidor.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${servidor.address().port}/`;

const navegador = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--hide-scrollbars']
});
const problemas = [];
async function abrir(largura, altura, hash) {
  const pg = await navegador.newPage();
  await pg.setViewport({ width: largura, height: altura, deviceScaleFactor: 1 });
  await pg.setRequestInterception(true);
  pg.on('request', r => {
    const u = r.url();
    if (u.includes('fonts.googleapis.com')) return r.respond({ status: 200, contentType: 'text/css', body: `@font-face{font-family:"Inter";src:url(${base}__fonte.woff2) format("woff2");font-weight:100 900;}` });
    if (u.startsWith('https://cdn.jsdelivr.net/npm/')) {   // as bibliotecas vêm do pacote npm da mesma versão
      const m = /npm\/(maplibre-gl|pmtiles)@[\d.]+\/(dist\/[\w.-]+)$/.exec(u);
      if (m) return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.resolve('node_modules', m[1], m[2])) });
    }
    if (/three(@0\.128\.0|\.js\/r128)\/(build\/)?three\.min\.js$/.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.resolve('node_modules/three/build/three.min.js')) });
    if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')) { problemas.push('pedido para fora: ' + u); return r.abort(); }
    r.continue();
  });
  pg.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|GL Driver/.test(m.text())) problemas.push(`console ${m.type()}: ${m.text().slice(0, 300)}`); });
  pg.on('pageerror', e => problemas.push('erro na página: ' + String(e).slice(0, 400)));
  pg.on('requestfailed', r => { if (r.url().startsWith(base)) problemas.push('falhou: ' + r.url() + ' ' + (r.failure() && r.failure().errorText)); });
  pg.on('response', r => { if (r.status() >= 400 && r.url().startsWith(base)) problemas.push(`resposta ${r.status()}: ${r.url().replace(base, '')}`); });
  await pg.goto(base + 'index.html' + (hash || '#radar'), { waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(() => document.querySelector('#carregando') && document.querySelector('#carregando').hidden, { timeout: 60000 });
  await pg.evaluate(() => { window.__errosMapa = []; window.__E.mapa.on('error', e => window.__errosMapa.push(String(e.error && e.error.message || e.error).slice(0, 160))); });
  return pg;
}
const espera = ms => new Promise(r => setTimeout(r, ms));
const parado = pg => pg.evaluate(() => new Promise(ok => { const m = window.__E.mapa; const t = setTimeout(ok, 15000); const f = () => { if (m.loaded() && !m.isMoving()) { clearTimeout(t); ok(); } else m.once('idle', f); }; f(); }));
const confere = (cond, texto) => { console.log((cond ? 'ok   ' : 'FALHA') + ' ' + texto); if (!cond) problemas.push('FALHA: ' + texto); };

// ---------- tela larga
const pg = await abrir(1440, 900);
await parado(pg); await espera(1800);
let r = await pg.evaluate(() => ({ cartoes: document.querySelectorAll('#lista .cartao').length, contagem: document.querySelector('#contagem').innerText, selo: document.querySelector('#selo-data').textContent,
  filtrados: __E.filtrados.length, total: __E.meta.imoveis, lista: __E.lista.length, zoom: __E.mapa.getZoom().toFixed(2), terra: __E.mapa.queryRenderedFeatures({ layers: ['terra'] }).length,
  grupos: __E.mapa.queryRenderedFeatures({ layers: ['grupo'] }).length, cidades: __E.mapa.queryRenderedFeatures({ layers: ['cidade-cor'] }).length,
  estados: __E.mapa.queryRenderedFeatures({ layers: ['uf-cor'] }).length, fonte: getComputedStyle(document.body).fontFamily,
  fonteOk: document.fonts.check('16px Inter') }));
console.log('inicial', JSON.stringify(r));
const TOTAL = r.total;
confere(r.cartoes === 60 && r.filtrados === TOTAL && TOTAL > 20000, 'lista inicial com 60 cartões e todos os ' + TOTAL + ' imóveis do país filtrados');
confere(r.terra > 0 && r.grupos > 0 && r.estados >= 20, 'mapa-base, grupos e estados desenhados no mapa do país');
await pg.screenshot({ path: path.join(fotos, '1-inicial.png') });

// filtro por tipo
await pg.click('#chips-tipo .chip[data-g="0"]');
r = await pg.evaluate(() => ({ f: __E.filtrados.length, so: __E.filtrados.every(i => i.g === 0), aptos: __E.imoveis.filter(i => i.g === 0).length }));
confere(r.f === r.aptos && r.f > 10000 && r.so, 'chip Apartamento deixa só os ' + r.aptos + ' apartamentos');
await pg.click('#chips-tipo .chip[data-g="0"]');

// busca por bairro
await pg.type('#busca', 'copacabana');
await espera(150);
r = await pg.evaluate(() => [...document.querySelectorAll('#sugestoes button')].map(b => b.innerText.replace(/\n/g, ' | ')));
console.log('sugestões', JSON.stringify(r));
await pg.keyboard.press('Enter');
await parado(pg); await espera(400);
r = await pg.evaluate(() => ({ f: __E.filtrados.length, regiao: __E.filtro.regiao, aviso: document.querySelector('#avisos').innerText, zoom: __E.mapa.getZoom().toFixed(1), lista: __E.lista.length }));
console.log('busca', JSON.stringify(r));
confere(r.f > 0 && r.regiao && r.lista === r.f, 'busca por Copacabana filtra a região e a lista acompanha');
await pg.screenshot({ path: path.join(fotos, '2-copacabana.png') });

// texto livre, sem acento
await pg.evaluate(() => document.querySelector('#avisos button[data-tirar="regiao"]').click());
await pg.evaluate(() => { const b = document.querySelector('#busca'); b.value = ''; });
await pg.type('#busca', 'nova iguacu');
await espera(150);
r = await pg.evaluate(() => [...document.querySelectorAll('#sugestoes button')].map(b => b.innerText.replace(/\n/g, ' | ')).slice(0, 3));
console.log('sugestões 2', JSON.stringify(r));
confere(r[0] && r[0].startsWith('Nova Iguaçu'), 'busca sem acento acha Nova Iguaçu');
await pg.evaluate(() => { const b = document.querySelector('#busca'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); });
await pg.type('#busca', 'estrada do campinho 5150');
await pg.keyboard.press('Enter');
await parado(pg); await espera(300);
r = await pg.evaluate(() => ({ f: __E.filtrados.length, tokens: __E.filtro.tokens, um: __E.filtrados[0] && __E.filtrados[0].e }));
console.log('texto livre', JSON.stringify(r));
confere(r.f > 0 && /Campinho, n\. 5150/.test(r.um), 'busca por rua e número acha o endereço');
// busca por estado: a sugestão "estado" filtra só os imóveis dele
await pg.evaluate(() => { const b = document.querySelector('#busca'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); });
await pg.type('#busca', 'goias');
await espera(150);
r = await pg.evaluate(() => [...document.querySelectorAll('#sugestoes button')].map(b => b.innerText.replace(/\n/g, ' | ')).slice(0, 3));
console.log('sugestões estado', JSON.stringify(r));
await pg.keyboard.press('Enter');
await parado(pg); await espera(300);
r = await pg.evaluate(() => ({ f: __E.filtrados.length, todosGO: __E.filtrados.every(i => i.uf === 'GO'), go: __E.imoveis.filter(i => i.uf === 'GO').length, regiao: __E.filtro.regiao,
  primeiro: __E.lista[0] && document.querySelector('#lista .cartao .onde').innerText.split('\n')[0] }));
console.log('estado', JSON.stringify(r));
confere(r.f === r.go && r.todosGO && r.regiao && r.regiao.uf === 'GO' && /, GO$/.test(r.primeiro || ''), 'busca por "goias" sugere o estado e filtra os imóveis de Goiás, com a UF no cartão');
// um imóvel de outro estado abre a ficha com o palco 3D e as ruas de lá
await pg.evaluate(() => { const o = __E.imoveis.find(i => i.uf === 'SP' && i.cid === 'São Paulo' && i.pz === 0 && i.g === 0); location.hash = 'imovel-' + o.i; });
await pg.waitForFunction(() => document.querySelector('#ficha-palco') && document.querySelector('#ficha-palco').getAttribute('data-estado') === 'pronto', { timeout: 30000 });
await espera(2500);
await pg.evaluate(() => document.querySelector('#aba-viabilidade').click());
await espera(300);
r = await pg.evaluate(() => ({ uf: __E.aberto && __E.aberto.uf, onde: document.querySelector('.lote-info').innerText, itbi: [...document.querySelectorAll('#conta tr')].map(t => t.innerText).find(t => /^ITBI/.test(t)) || '',
  maq: __palco.estado().maq && __palco.estado().maq.tipo }));
console.log('ficha SP', JSON.stringify(r));
confere(r.uf === 'SP' && /São Paulo, SP/.test(r.onde) && r.maq === 'apto', 'ficha de um apartamento em São Paulo abre com o palco 3D e a UF no endereço');
confere(/3(,0)?% para a prefeitura, alíquota de São Paulo/.test(r.itbi), 'em São Paulo o ITBI usa a alíquota da cidade (3%)', r.itbi);
await pg.keyboard.press('Escape');
await espera(400);
await pg.evaluate(() => { const b = document.querySelector('#limpar-tudo'); if (b && !b.hidden) b.click(); });
await parado(pg); await espera(300);
await pg.evaluate(() => document.querySelector('#limpar-tudo').click());
await pg.evaluate(() => document.querySelector('#ferr-estado').click());
await espera(1200); await parado(pg); await espera(300);

// ficha
await pg.click('#lista .cartao');
await espera(1400); await parado(pg); await espera(500);
r = await pg.evaluate(() => { const f = document.querySelector('#ficha'), im = __E.aberto, R = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(Math.round(v));
  return { aberta: !f.hidden, titulo: f.querySelector('h2').innerText, blocos: [...f.querySelectorAll('.bloco h3')].map(h => h.innerText), abas: [...f.querySelectorAll('#abas [role="tab"]')].map(b => b.textContent.trim()),
  escolhida: f.querySelector('#abas [aria-selected="true"]').dataset.aba, preco: f.querySelector('.lote-preco b').innerText === R(im.p), etapa: f.querySelectorAll('.caminho li.agora').length, conta: f.querySelectorAll('#lote-conta > div').length,
  hash: location.hash, rotulos: [...f.querySelectorAll('.regua .rot')].map(x => x.innerText), link: f.querySelector('.ficha-pe a.botao').href, largura: f.querySelector('.ficha-corpo').scrollWidth - f.querySelector('.ficha-corpo').clientWidth }; });
console.log('ficha', JSON.stringify(r));
confere(r.aberta && r.preco && r.etapa === 1 && r.conta === 3 && r.abas.length === 5 && r.escolhida === 'resumo' && r.blocos.length >= 3 && /^#imovel-\d+$/.test(r.hash) && r.largura <= 0 && /venda-imoveis\.caixa\.gov\.br/.test(r.link),
  'ficha abre como lote (preço mínimo, etapa da venda, conta em três números), com as cinco abas, endereço próprio e sem rolagem lateral');
// o palco 3D da ficha: abre com a maquete, troca de vista e mostra a conta em peças
await pg.waitForFunction(() => document.querySelector('#ficha-palco').getAttribute('data-estado') === 'pronto', { timeout: 30000 });
await espera(2600);
r = await pg.evaluate(() => { const c = document.querySelector('#ficha-palco'), t = document.querySelector('#gl'); return { dentro: t.parentNode.id, larg: t.width > 100 && t.height > 100, vista: c.querySelector('.fp-abas [aria-selected="true"]').dataset.v, leg: c.querySelector('#fp-legenda').textContent,
  quem: Cena.situacao.quem, id: Cena.situacao.id === __E.aberto.i, maq: __palco.estado().maq.tipo, grupo: __E.aberto.g, topo: c.getBoundingClientRect().top, titulo: document.querySelector('.lote-info').getBoundingClientRect().top > c.getBoundingClientRect().bottom - 2 }; });
console.log('palco', JSON.stringify(r));
confere(r.dentro === 'fp-tela' && r.larg && r.vista === 'imovel' && r.quem === 'ficha' && r.id && /aquete ilustrativa/.test(r.leg) && r.titulo, 'a ficha abre com o palco 3D: maquete do imóvel no topo e o título logo abaixo');
confere((r.grupo === 1 && r.maq === 'casa') || (r.grupo === 2 && r.maq === 'terreno') || ((r.grupo === 0 || r.grupo === 3) && r.maq === 'apto'), 'a maquete é do tipo do imóvel');
await pg.screenshot({ path: path.join(fotos, '3-ficha.png') });
await pg.evaluate(() => document.querySelector('.fp-abas [data-v="conta"]').click());
await espera(2800);
r = await pg.evaluate(() => { const c = document.querySelector('#ficha-palco'), ps = [...c.querySelectorAll('#fp-pecas button')], D = Motor.detalhar(__E.aberto, __E.prem, __E.ctx);
  const R = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(Math.round(v));
  return { pecas: ps.map(b => b.textContent), visivel: !c.querySelector('#fp-pecas').hidden, marcada: ps.filter(b => b.getAttribute('aria-pressed') === 'true').length, leg: c.querySelector('#fp-legenda').textContent, rot: c.querySelector('#fp-rot').textContent, e: __palco.estado().e,
    lance: ps.length && ps[0].textContent.startsWith('Lance'), valores: [R(D.noMinimo.lance), R(D.noMinimo.itbi), R(D.noMinimo.cartorio + D.noMinimo.leiloeiro), R(D.noMinimo.reforma), R(D.noMinimo.desocupacao)] }; });
console.log('palco conta', JSON.stringify(r));
confere(r.visivel && r.pecas.length >= 4 && r.lance && r.marcada === 1 && r.e > 0.95 && r.valores.some(v => r.leg.includes(v) || r.rot.includes(v)), 'a vista Conta separa a maquete em peças, cada uma com o custo que o motor calculou');
await pg.screenshot({ path: path.join(fotos, '3b-ficha-conta.png') });
r = await pg.evaluate(() => { const bs = [...document.querySelectorAll('#fp-pecas button')], b = bs.find(x => x.textContent.startsWith('Reforma')) || bs[bs.length - 1]; b.click(); return { p: b.dataset.p, sel: __palco.estado().sel, fixo: __palco.estado().fixo, leg: document.querySelector('#fp-legenda').textContent }; });
confere(r.p === r.sel && r.fixo, 'tocar numa peça escolhe o custo e para o revezamento');
await pg.evaluate(() => document.querySelector('.fp-abas [data-v="regiao"]').click());
await espera(2600);
r = await pg.evaluate(() => ({ leg: document.querySelector('#fp-legenda').textContent, reg: __palco.estado().reg, pecas: document.querySelector('#fp-pecas').hidden, viz: __palco.estado().viz.filter(v => v.d <= 1000).length }));
console.log('palco regiao', JSON.stringify(r));
confere(r.reg > 0.95 && r.pecas && (r.viz ? r.leg.includes(String(r.viz)) && /da lista a 1 km/.test(r.leg) : /Nenhum outro/.test(r.leg)), 'a vista Região conta os outros imóveis da lista a 1 km');
await pg.screenshot({ path: path.join(fotos, '3c-ficha-regiao.png') });
await pg.evaluate(() => document.querySelector('.fp-abas [data-v="conta"]').click());
await espera(1200);
// simular lance, na aba Viabilidade
await pg.evaluate(() => document.querySelector('#aba-viabilidade').click());
await espera(300);
const totalAntes = await pg.evaluate(() => document.querySelector('#conta tr.total td:last-child').innerText);
await pg.evaluate(() => { const s = document.querySelector('#lance'); s.value = +s.min + (+s.max - +s.min) * 0.5; s.dispatchEvent(new Event('input', { bubbles: true })); });
r = await pg.evaluate(() => { const R = v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(Math.round(v)), v = Motor.viabilidade(__E.aberto, __E.prem, __E.ctx, { cenario: 'revender', lance: __E.lance });
  return { total: document.querySelector('#conta tr.total td:last-child').innerText, lance: document.querySelector('#lance-v').innerText, sobra: document.querySelector('.resultado .topo b').innerText, motor: R(v.lucro), hoje: R(v.hoje), tabela: document.querySelectorAll('.lances tbody tr').length, grade: document.querySelectorAll('.grade tbody td').length }; });
console.log('lance', JSON.stringify(r));
confere(r.total !== totalAntes && r.total === r.hoje && r.sobra === r.motor, 'mexer no lance refaz a conta, e a sobra na tela é a do motor');
confere(r.tabela >= 4 && r.grade === 12, 'a aba Viabilidade traz a tabela de lances e a grade de venda por prazo');
// premissas
r = await pg.evaluate(() => { const antes = __E.aberto.nota; const d = document.querySelector('#premissas'); d.open = true; const s = document.querySelector('#p-reforma'); s.value = '3'; s.dispatchEvent(new Event('change', { bubbles: true }));
  return { antes, depois: __E.aberto.nota, aberto: document.querySelector('#premissas').open, guardado: localStorage.getItem('radar-premissas-v1') }; });
console.log('premissas', JSON.stringify(r));
confere(r.depois < r.antes && r.aberto && r.guardado.includes('"reforma":3'), 'reforma pesada baixa a nota, painel continua aberto e a premissa fica guardada');
await espera(400);
r = await pg.evaluate(() => { const D = Motor.detalhar(__E.aberto, __E.prem, __E.ctx), b = [...document.querySelectorAll('#fp-pecas button')].find(x => x.textContent.startsWith('Reforma'));
  return { dentro: document.querySelector('#gl') && document.querySelector('#gl').parentNode.id, estado: document.querySelector('#ficha-palco').getAttribute('data-estado'), vista: document.querySelector('.fp-abas [aria-selected="true"]').dataset.v, chip: b && b.textContent, reforma: D.noMinimo.reforma }; });
console.log('palco depois da premissa', JSON.stringify(r));
confere(r.dentro === 'fp-tela' && r.estado === 'pronto' && r.vista === 'conta' && r.chip && r.chip.includes(Math.round(r.reforma / 1000) + ' mil'), 'mudar uma premissa redesenha a ficha sem perder o palco, e a peça mostra o valor novo');
await pg.evaluate(() => document.querySelector('#restaurar').click());
// rolar a ficha até o fim para a foto
await pg.evaluate(() => { const c = document.querySelector('.ficha-corpo'); c.scrollTop = 620; });
await espera(200);
await pg.screenshot({ path: path.join(fotos, '4-ficha-meio.png') });
await pg.evaluate(() => { const c = document.querySelector('.ficha-corpo'); c.scrollTop = 1500; });
await espera(200);
await pg.screenshot({ path: path.join(fotos, '5-ficha-fim.png') });
// em volta (raio), pelo botão do Resumo
await pg.evaluate(() => document.querySelector('#aba-resumo').click());
await espera(300);
await pg.evaluate(() => document.querySelector('#em-volta').click());
await espera(600);
await pg.screenshot({ path: path.join(fotos, '6-raio-varrendo.png') });
await parado(pg); await espera(1800);
r = await pg.evaluate(() => ({ raio: __E.filtro.raio, f: __E.filtrados.length, ordem: __E.ordem, aviso: document.querySelector('#avisos').innerText, maxDist: Math.max(...__E.filtrados.map(i => i.dist)) }));
console.log('raio', JSON.stringify(r));
confere(r.raio && r.raio.km === 2 && r.maxDist <= 2 && r.ordem === 'perto', 'raio de 2 km em volta do imóvel filtra por distância');
await pg.screenshot({ path: path.join(fotos, '7-raio.png') });
await pg.keyboard.press('Escape');
r = await pg.evaluate(() => ({ aberta: !document.querySelector('#ficha').hidden, hash: location.hash }));
confere(!r.aberta && r.hash === '#radar', 'Esc fecha a ficha e o endereço volta para #radar');
await pg.evaluate(() => document.querySelector('#limpar-tudo').click());
r = await pg.evaluate(() => ({ f: __E.filtrados.length, busca: document.querySelector('#busca').value }));
confere(r.f === TOTAL && r.busca === '', 'limpar filtros volta a todos os imóveis');

// área sem ruas detalhadas: tem de cair no quadrado de cima, sem erro
await pg.evaluate(() => __E.mapa.jumpTo({ center: [-41.9, -21.25], zoom: 14 }));
await parado(pg); await espera(800); await parado(pg); await espera(1500); await parado(pg);
r = await pg.evaluate(() => ({ terra: __E.mapa.queryRenderedFeatures({ layers: ['terra'] }).length, erros: window.__errosMapa.length, amostra: window.__errosMapa.slice(0, 4), pacotes: [...window.Mapa.Pacotes.abertos.keys()].length }));
console.log('sem detalhe', JSON.stringify(r));
confere(r.terra > 0, 'longe dos imóveis o mapa usa o quadrado de zoom menor');
// rua a rua no Rio
await pg.evaluate(() => __E.mapa.jumpTo({ center: [-43.186, -22.969], zoom: 15.2 }));
await parado(pg); await espera(1200);
r = await pg.evaluate(() => ({ ruas: __E.mapa.queryRenderedFeatures({ layers: ['via-menor'] }).length, rotulos: __E.mapa.queryRenderedFeatures({ layers: ['rot-rua'] }).length, pontos: __E.mapa.queryRenderedFeatures({ layers: ['ponto'] }).length, erros: window.__errosMapa.length, amostra: window.__errosMapa.slice(-3) }));
console.log('rua a rua', JSON.stringify(r));
confere(r.ruas > 0 && r.rotulos > 0, 'no zoom de rua aparecem ruas e nomes');
await pg.screenshot({ path: path.join(fotos, '8-ruas.png') });
await pg.evaluate(() => document.querySelector('#abrir-sobre').click());
await espera(200);
await pg.screenshot({ path: path.join(fotos, '9-sobre.png') });
await pg.close();

// ---------- link direto para um imóvel
const id = JSON.parse(fs.readFileSync(path.join(raiz, 'data/imoveis.json'), 'utf8'))[4321].i;
const pg2 = await abrir(1440, 900, '#imovel-' + id);
await espera(1500);
r = await pg2.evaluate(() => ({ aberta: !document.querySelector('#ficha').hidden, id: __E.aberto && __E.aberto.i }));
confere(r.aberta && r.id === id, 'endereço com #imovel abre direto a ficha');
await pg2.waitForFunction(() => document.querySelector('#ficha-palco') && document.querySelector('#ficha-palco').getAttribute('data-estado') === 'pronto', { timeout: 30000 }).catch(() => {});
r = await pg2.evaluate(() => ({ estado: document.querySelector('#ficha-palco').getAttribute('data-estado'), dentro: document.querySelector('#gl').parentNode.id, home: !!__home.cena() }));
confere(r.estado === 'pronto' && r.dentro === 'fp-tela', 'pelo link direto o palco 3D da ficha também abre');
await pg2.close();

// ---------- planilha (com o recurso de salvar simulado)
const pg3 = await navegador.newPage();
await pg3.setViewport({ width: 1440, height: 900 });
await pg3.setRequestInterception(true);
pg3.on('request', r => { const u = r.url(); const m = /cdn\.jsdelivr\.net\/npm\/(maplibre-gl|pmtiles)@[\d.]+\/(dist\/[\w.-]+)$/.exec(u);
  if (m) return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.resolve('node_modules', m[1], m[2])) });
  if (u.includes('fonts.googleapis.com')) return r.respond({ status: 200, contentType: 'text/css', body: '' });
  r.continue(); });
await pg3.evaluateOnNewDocument(() => { window.claude = { use: async n => n === 'downloads' ? { save: async r => { window.__salvo = r; return { status: 'saved' }; } } : null }; });
await pg3.goto(base + 'index.html#radar', { waitUntil: 'domcontentloaded' });
await pg3.waitForFunction(() => document.querySelector('#carregando').hidden && !document.querySelector('#baixar-lista').hidden, { timeout: 60000 });
await pg3.type('#busca', 'niteroi'); await pg3.keyboard.press('Enter'); await espera(1500);
await pg3.click('#baixar-lista'); await espera(400);
r = await pg3.evaluate(() => { const t = window.__salvo.data.replace(/^\uFEFF/, '').trim().split('\r\n'); return { nome: window.__salvo.filename, linhas: t.length, colunas: [...new Set(t.map(l => l.split(';').length))], cab: t[0].slice(0, 90), um: t[1], aviso: document.querySelector('#toast').textContent }; });
console.log('planilha', JSON.stringify(r));
confere(r.linhas > 50 && r.colunas.length === 1 && r.colunas[0] === 26 && /\.csv$/.test(r.nome), 'planilha sai com uma linha por imóvel e 26 colunas em todas (com a UF)');
await pg3.close();

// ---------- celular
const pm = await abrir(390, 844);
await parado(pm); await espera(1800);
await pm.screenshot({ path: path.join(fotos, '10-celular.png') });
await pm.click('#lista .cartao');
await espera(1500);
r = await pm.evaluate(() => { const f = document.querySelector('#ficha'); const c = f.querySelector('.ficha-corpo'); return { largura: f.getBoundingClientRect().width, sobra: c.scrollWidth - c.clientWidth, doc: document.documentElement.scrollWidth }; });
console.log('celular', JSON.stringify(r));
confere(r.largura === 390 && r.sobra <= 0 && r.doc <= 390, 'no celular a ficha ocupa a tela e nada vaza para o lado');
await pm.screenshot({ path: path.join(fotos, '11-celular-ficha.png') });
await pm.close();

await navegador.close(); servidor.close();
console.log('\nproblemas:', problemas.length); problemas.slice(0, 30).forEach(p => console.log(' -', p));
