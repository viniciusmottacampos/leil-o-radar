// A página hospedada (montar.py --alvo mcf) dentro de um aplicativo de mentira: moldura, login, banco e arquivos
// do Supabase (supabase-falso.js), dados e mapa lidos de outro endereço e a troca entre as duas rotas.
// Uso: node hospede.test.mjs PASTA_HOSPEDADA PASTA_DA_PAGINA_SOLTA   (a segunda empresta data/ e mapa/)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import puppeteer from 'puppeteer-core';
const hospedada = path.resolve(process.argv[2]), solta = path.resolve(process.argv[3]);
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.gz': 'application/gzip', '.png': 'image/png' };
const LOCAIS = [[/three(@0\.128\.0|\.js\/r128)\/(build\/)?three\.min\.js$/, 'node_modules/three/build/three.min.js'], [/maplibre-gl[@/]4\.7\.1\/(dist\/)?maplibre-gl\.js$/, 'node_modules/maplibre-gl/dist/maplibre-gl.js'],
  [/pdf(js-dist@|\.js\/)3\.11\.174\/(build\/)?pdf\.min\.js$/, 'node_modules/pdfjs-dist/build/pdf.min.js'], [/pdf(js-dist@|\.js\/)3\.11\.174\/(build\/)?pdf\.worker\.min\.js$/, 'node_modules/pdfjs-dist/build/pdf.worker.min.js']];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGNkYPjPgA0wYRUdtBIAO5wBD1G6GBsAAAAASUVORK5CYII=', 'base64');
const ID = '1444405687454';
const ADMIN = 'aaaaaaaa-0000-4000-8000-000000000001', COMUM = 'bbbbbbbb-0000-4000-8000-000000000002';
const espera = ms => new Promise(r => setTimeout(r, ms));
let falhas = 0;
const confere = (cond, texto, extra) => { console.log((cond ? 'ok   ' : 'FALHA') + ' ' + texto + (cond || extra === undefined ? '' : '  -> ' + JSON.stringify(extra))); if (!cond) falhas++; };

const APP = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Aplicativo de mentira</title>
<style>html,body{margin:0;height:100%;background:#111}#topo{height:64px;background:#222}#baixo{position:fixed;left:0;right:0;bottom:0;height:72px;background:#222}
#meio{position:fixed;top:64px;bottom:72px;left:0;right:0}iframe{width:100%;height:100%;border:0;display:block}</style></head><body>
<div id="topo"></div><div id="meio"></div><div id="baixo"></div>
<script src="/supabase-falso.js"></script>
<script>
  var P = new URLSearchParams(location.search);
  window.__eu = P.get('usuario') === 'admin' ? { id: '${ADMIN}', admin: true } : P.get('usuario') === 'comum' ? { id: '${COMUM}', admin: false } : null;
  if (window.__semente) window.__semente(window.__sb_estado);
  window.__navegou = [];
  window.__RADAR_HOSPEDE__ = { versao: 1, vista: P.get('vista') || 'radar', supabase: window.__sb, usuario: window.__eu,
    dados: { data: '/fora/data/', mapa: '/fora/mapa/', fotos: '/fora/fotos/', gz: P.get('gz') === '0' ? [] : ['data/imoveis.json', 'data/malha.json'] },
    navegar: function (v, h) { window.__navegou.push([v, h]); } };
  var f = document.createElement('iframe'); f.id = 'radar'; f.src = '/radar/index.html' + location.hash;
  document.getElementById('meio').appendChild(f);
</script></body></html>`;

const pedidos = [], gz = new Map(), problemas = [];
const servidor = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); let p = decodeURIComponent(u.pathname);
  pedidos.push(p);
  const manda = (corpo, tipo) => { res.writeHead(200, { 'content-type': tipo }); res.end(corpo); };
  if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
  if (p === '/app/') return manda(APP, TIPOS['.html']);
  if (p === '/radar-leiloes') return manda('<!doctype html><title>rota do aplicativo</title><p id="rota">rota do aplicativo</p>', TIPOS['.html']);
  if (p === '/supabase-falso.js') return manda(fs.readFileSync(new URL('./supabase-falso.js', import.meta.url)), TIPOS['.js']);
  if (p.startsWith('/fora/fotos/')) return manda(PNG, TIPOS['.png']);
  let arq = null;
  if (p.startsWith('/radar/')) arq = path.join(hospedada, p.slice(7) || 'index.html');
  else if (p.startsWith('/fora/data/') || p.startsWith('/fora/mapa/')) arq = path.join(solta, p.slice(6));
  if (arq && arq.endsWith('.json.gz') && fs.existsSync(arq.slice(0, -3))) {
    if (!gz.has(arq)) gz.set(arq, zlib.gzipSync(fs.readFileSync(arq.slice(0, -3))));
    return manda(gz.get(arq), TIPOS['.gz']);
  }
  if (!arq || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) { problemas.push('não existe: ' + p); res.writeHead(404); return res.end(); }
  if (arq.endsWith('index.html')) return manda(fs.readFileSync(arq, 'utf8').replace('var E = {', 'var E = window.__E = {'), TIPOS['.html']);
  res.writeHead(200, { 'content-type': TIPOS[path.extname(arq)] || 'application/octet-stream' }); fs.createReadStream(arq).pipe(res);
});
await new Promise(r => servidor.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${servidor.address().port}/`;
const nav = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--hide-scrollbars', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });

async function abrir(consulta, hash = '', op = {}) {
  const ctx = op.ctx || await nav.createBrowserContext();
  const pg = await ctx.newPage();
  await pg.setViewport({ width: op.w || 1440, height: op.h || 900 });
  await pg.setRequestInterception(true);
  pg.on('request', r => {
    const u = r.url();
    if (u.includes('fonts.googleapis.com')) return r.respond({ status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '' });
    for (const [re, arq] of LOCAIS) if (re.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.resolve(arq)) });
    if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')) { problemas.push('pedido para fora: ' + u); return r.abort(); }
    r.continue();
  });
  pg.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|GL Driver/.test(m.text())) problemas.push(`console ${m.type()}: ${m.text().slice(0, 300)}`); });
  pg.on('pageerror', e => problemas.push('erro na página: ' + String(e).slice(0, 400)));
  if (op.semente) await pg.evaluateOnNewDocument(`if (window.top === window) window.__semente = ${op.semente};`);
  pedidos.length = 0;
  await pg.goto(base + (op.direto || 'app/' + consulta) + hash, { waitUntil: 'domcontentloaded' });
  if (op.direto) return { pg, ctx };
  const quadro = await (async () => { for (let i = 0; i < 100; i++) { const f = pg.frames().find(x => x.url().includes('/radar/index.html')); if (f) return f; await espera(100); } throw new Error('a moldura não abriu'); })();
  if (!op.semEspera) { await quadro.waitForFunction(() => window.__E && window.__E.pronto, { timeout: 60000 }); await espera(1500); }
  return { pg, quadro, ctx };
}
const estado = pg => pg.evaluate(() => ({ meus: window.__sb_estado.tabelas().radar_meus_imoveis, comum: window.__sb_estado.tabelas().radar_imovel_dados, ia: window.__sb_estado.tabelas().radar_ia_pedidos,
  subidas: window.__sb_estado.reg.subidas, apagados: window.__sb_estado.reg.apagados, funcoes: window.__sb_estado.reg.funcoes, navegou: window.__navegou }));

// ---------- 1. quem administra, no sistema
let { pg, quadro } = await abrir('?vista=radar&usuario=admin', '#imovel-' + ID), r, e;
r = await quadro.evaluate(() => ({ n: window.__E.imoveis.length, meta: window.__E.meta.imoveis, vista: window.__E.vista, aberta: !document.querySelector('#ficha').hidden, cfg: !!window.RADAR_CFG.hospedado,
  S: JSON.parse(JSON.stringify(window.Nuvem.estado())), alto: window.innerHeight, classe: document.documentElement.classList.contains('v-radar') }));
confere(r.n > 20000 && r.n === r.meta && r.vista === 'radar' && r.classe && r.aberta, 'no sistema, a página abre dentro da moldura com a lista inteira e a ficha do endereço', r);
confere(r.alto === 900 - 64 - 72, 'a página ocupa só o espaço entre o cabeçalho e a barra de baixo do aplicativo', r.alto);
confere(pedidos.includes('/fora/data/imoveis.json.gz') && !pedidos.includes('/fora/data/imoveis.json') && pedidos.includes('/fora/data/meta.json') && !pedidos.some(p => p.startsWith('/radar/data/')),
  'os dados vêm do endereço que o aplicativo informa, e o arquivo grande chega compactado', pedidos.filter(p => p.includes('data/')));
await quadro.waitForFunction(() => window.__E.mapa && window.__E.mapa.loaded && window.__E.mapa.loaded(), { timeout: 60000 }).catch(() => {});
await espera(1500);
confere(pedidos.includes('/fora/mapa/indice.json') && pedidos.some(p => /^\/fora\/mapa\/(base|[dmpr]-\d+)/.test(p)) && !pedidos.some(p => p.startsWith('/radar/mapa/')) && pedidos.some(p => p.startsWith('/radar/fonts/')),
  'o mapa vem do mesmo lugar, e as letras do mapa vêm com a página', pedidos.filter(p => p.includes('mapa/') || p.includes('fonts/')).slice(0, 6));
confere(r.S.onde === 'conta' && r.S.nuvem && r.S.fotos && r.S.ia && r.S.lido, 'com login de quem administra: grava na conta, lê o que é de todos, sobe fotos e tem a análise por IA', r.S);

await quadro.evaluate(id => { window.Nuvem.gravar(id, { etapa: 'olho', nota: 'conferir condomínio' }); }, ID);
await espera(1600);
e = await estado(pg);
confere(e.meus.length === 1 && e.meus[0].user_id === ADMIN && e.meus[0].imovel_id === ID && e.meus[0].dados.etapa === 'olho' && e.meus[0].dados.nota === 'conferir condomínio' && typeof e.meus[0].atualizado_em === 'string',
  'o que a pessoa guarda do imóvel vai para radar_meus_imoveis, uma linha por pessoa e imóvel', e.meus);
await quadro.evaluate(id => { window.Nuvem.gravar(id, { nota: 'mudou' }); }, ID);
await espera(1600);
e = await estado(pg);
confere(e.meus.length === 1 && e.meus[0].dados.nota === 'mudou' && e.meus[0].dados.etapa === 'olho', 'gravar de novo atualiza a mesma linha', e.meus);

r = await quadro.evaluate(async id => { const b = await (await fetch('/fora/fotos/semente.png')).blob(); const lista = await window.Nuvem.subirFoto(id, new File([b], 'frente.png', { type: 'image/png' })); return lista; }, ID);
e = await estado(pg);
const fotoId = r && r[0] && r[0].id;
confere(r.length === 1 && /^f[a-z0-9]{14,}\.png$/.test(fotoId) && r[0].url === '/fora/fotos/' + fotoId && e.subidas.length === 1 && e.subidas[0].balde === 'radar' && e.subidas[0].caminho === 'fotos/' + fotoId,
  'a foto sobe para o balde do aplicativo e o endereço dela aponta para lá', { r, subidas: e.subidas });
confere(e.comum.length === 1 && e.comum[0].colecao === 'fotos' && e.comum[0].imovel_id === ID && e.comum[0].dados.itens[0].id === fotoId && e.comum[0].atualizado_por === ADMIN,
  'a lista de fotos do imóvel fica em radar_imovel_dados, na coleção fotos', e.comum);
r = await quadro.evaluate(id => new Promise(ok => { const i = new Image(); i.onload = () => ok(i.naturalWidth); i.onerror = () => ok(0); i.src = window.Nuvem.capa(id).url; }), ID);
confere(r === 8, 'a foto guardada abre na página', r);

await quadro.evaluate(id => window.Nuvem.gravarPosicao(id, { la: -22.9, lo: -43.1 }), ID);
e = await estado(pg);
confere(e.comum.some(l => l.colecao === 'locais' && l.imovel_id === ID && l.dados.la === -22.9 && l.dados.lo === -43.1), 'a posição conferida vai para a coleção locais', e.comum.map(l => l.colecao));

r = await quadro.evaluate(async () => { const t0 = Date.now(); let escreveu = 0; const b = await (await fetch('/fora/fotos/pagina.png')).blob();
  const v = await window.Nuvem.perguntar('Leia a matrícula.', { images: [b, b], modelTier: 'complex', onText: () => { escreveu++; } }); return { v, ms: Date.now() - t0, escreveu }; });
e = await estado(pg);
const chamada = e.funcoes.find(f => f.nome === 'radar-ia' && f.corpo.pedido);
confere(r.v && r.v.matricula === '45.678' && r.ms >= 2500 && chamada && chamada.corpo.texto === 'Leia a matrícula.' && chamada.corpo.nivel === 'complex' && chamada.corpo.imagens.length === 2,
  'a pergunta à IA vira um pedido na função do aplicativo e a página espera a resposta', { r, chamada });
confere(chamada && chamada.corpo.imagens.every(c => c.startsWith('ia/' + ADMIN + '/' + chamada.corpo.pedido + '/')) && e.subidas.filter(s => s.balde === 'radar-privado').length === 2,
  'as imagens da pergunta sobem para uma pasta só da pessoa, no balde privado', chamada && chamada.corpo.imagens);
await pg.evaluate(() => { window.__sb_cfg.demora = 8000; });
r = await quadro.evaluate(() => new Promise(ok => { const c = new AbortController(); window.Nuvem.perguntar('Outra.', { signal: c.signal }).then(() => ok('respondeu'), x => ok(x.code)); setTimeout(() => c.abort(), 2200); }));
e = await estado(pg);
confere(r === 'cancelled' && e.funcoes.some(f => f.corpo.cancelar) && e.ia.some(l => l.status === 'cancelado'), 'parar a leitura no meio cancela o pedido do outro lado', { r, ia: e.ia.map(l => l.status) });
await pg.evaluate(() => { window.__sb_cfg.demora = 300; window.__sb_cfg.erroDaIa = 'invalid_json'; });
r = await quadro.evaluate(() => window.Nuvem.perguntar('Com defeito.', {}).then(() => 'respondeu', x => x.code));
confere(r === 'invalid_json', 'erro da IA chega com o código que a página sabe explicar', r);
await pg.evaluate(() => { window.__sb_cfg.erroDaIa = ''; window.__sb_estado.falhas.funcao = 429; });
r = await quadro.evaluate(() => window.Nuvem.perguntar('Sem limite.', {}).then(() => 'respondeu', x => x.code));
confere(r === 'rate_limited', 'limite de uso da IA vira o aviso de limite', r);
await pg.evaluate(() => { window.__sb_estado.falhas.funcao = 0; });

r = await quadro.evaluate(async id => { const lista = await window.Nuvem.tirarFoto(id, window.Nuvem.capa(id).id); return lista.length; }, ID);
e = await estado(pg);
confere(r === 0 && e.apagados.some(a => a.balde === 'radar' && a.caminho === 'fotos/' + fotoId) && !e.comum.some(l => l.colecao === 'fotos'), 'tirar a foto apaga o arquivo e a linha da coleção', { r, apagados: e.apagados });

await quadro.evaluate(() => { document.querySelector('#ficha .fechar, #fechar-ficha, [data-fechar]') && document.querySelector('#ficha .fechar, #fechar-ficha, [data-fechar]').click(); location.hash = 'meus-imoveis'; });
await espera(600);
r = await quadro.evaluate(() => ({ hash: location.hash, vista: window.__E.vista }));
e = await estado(pg);
confere(r.hash === '#meus-imoveis' && r.vista === 'radar' && e.navegou.length === 0, 'andar dentro do sistema (radar, ficha, Meus imóveis) não troca de rota no aplicativo', { r, navegou: e.navegou });
await quadro.evaluate(() => { document.querySelector('.marca h1 a[href="#inicio"]').click(); });
await espera(500);
r = await quadro.evaluate(() => ({ vista: window.__E.vista, classe: document.documentElement.classList.contains('v-radar') }));
e = await estado(pg);
confere(e.navegou.length === 1 && e.navegou[0][0] === 'inicio' && r.vista === 'radar' && r.classe, 'voltar para a apresentação pede a outra rota ao aplicativo, sem trocar de vista aqui', { navegou: e.navegou, r });
await pg.close();

// ---------- 2. de volta: o que está na conta reaparece
({ pg, quadro } = await abrir('?vista=radar&usuario=comum', '', { semente: `function (s) { s.tabelas().radar_meus_imoveis.push({ user_id: '${COMUM}', imovel_id: '${ID}', dados: { etapa: 'olho', nota: 'da conta', em: 5 }, atualizado_em: 'x' }, { user_id: '${ADMIN}', imovel_id: '8555512345678', dados: { etapa: 'olho', em: 5 } }); s.tabelas().radar_imovel_dados.push({ colecao: 'fotos', imovel_id: '${ID}', dados: { itens: [{ id: 'fabcdefgh12345.jpg', em: 1 }], em: 1 } }, { colecao: 'locais', imovel_id: '${ID}', dados: { la: -22.95, lo: -43.05, em: 1 } }); }` }));
r = await quadro.evaluate(id => ({ hash: location.hash, S: JSON.parse(JSON.stringify(window.Nuvem.estado())), item: window.Nuvem.item(id), todos: window.Nuvem.todos().length, capa: window.Nuvem.capa(id), pos: window.Nuvem.posicao(id), im: (() => { const im = window.__E.porId.get(id); return { la: im.la, lo: im.lo, pz: im.pz }; })() }), ID);
confere(r.hash === '#radar' && r.item && r.item.nota === 'da conta' && r.todos === 1, 'sem endereço, o sistema abre no radar; o que a pessoa guardou volta da conta, e só o que é dela', r);
confere(r.S.onde === 'conta' && !r.S.fotos && r.S.ia, 'pessoa comum: grava na conta e usa a IA, mas não sobe fotos para todos', r.S);
confere(r.capa && r.capa.url === '/fora/fotos/fabcdefgh12345.jpg' && r.pos && r.pos.la === -22.95 && r.im.la === -22.95 && r.im.pz === 0, 'fotos e posição conferida, que são de todos, chegam para qualquer pessoa logada', r);
r = await quadro.evaluate(id => window.Nuvem.gravarPosicao(id, { la: -22.9, lo: -43.1 }).then(() => 'gravou', x => x.code), ID);
confere(r === 'sem_recurso', 'pessoa comum não muda a posição que vale para todos', r);
await pg.evaluate(() => { window.__sb_estado.falhas.gravar = true; });
await quadro.evaluate(id => { window.Nuvem.gravar(id, { nota: 'sem permissão' }); }, ID);
await espera(1700);
r = await quadro.evaluate(id => ({ S: window.Nuvem.estado().onde, nota: window.Nuvem.item(id).nota }), ID);
confere(r.S === 'navegador' && r.nota === 'sem permissão', 'se a gravação na conta é recusada, a anotação continua valendo neste navegador', r);
await pg.close();

// ---------- 3. visitante sem login, na apresentação
let ctx;
({ pg, quadro, ctx } = await abrir('?vista=inicio&gz=0', ''));
r = await quadro.evaluate(() => ({ vista: window.__E.vista, classe: document.documentElement.classList.contains('v-radar'), S: JSON.parse(JSON.stringify(window.Nuvem.estado())), n: window.__E.imoveis.length }));
confere(r.vista === 'inicio' && !r.classe && r.n > 20000 && r.S.onde === 'navegador' && !r.S.ia && !r.S.fotos && r.S.lido, 'na apresentação, sem login: a página abre, lê o que é de todos e guarda só neste navegador', r);
confere(pedidos.includes('/fora/data/imoveis.json') && !pedidos.includes('/fora/data/imoveis.json.gz'), 'sem arquivo compactado combinado, a página pede o arquivo comum', pedidos.filter(p => p.includes('imoveis')));
await quadro.evaluate(() => { document.querySelector('a.btn[href="#radar"]').click(); });
await espera(500);
r = await quadro.evaluate(() => ({ vista: window.__E.vista, classe: document.documentElement.classList.contains('v-radar') }));
e = await estado(pg);
confere(e.navegou.length === 1 && e.navegou[0][0] === 'radar' && e.navegou[0][1] === '#radar' && r.vista === 'inicio' && !r.classe, '"Abrir o Radar" pede a rota do sistema ao aplicativo', { navegou: e.navegou, r });
r = await quadro.evaluate(() => { const f = document.querySelector('form[role="search"], #h-busca, .h-busca form, form'); const c = f && f.querySelector('input'); if (!c) return 'sem busca na home'; c.value = 'Niterói'; f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); return sessionStorage.getItem('radar-entrada'); });
confere(typeof r === 'string' && JSON.parse(r).b === 'Niterói', 'a busca feita na apresentação fica guardada para o sistema usar', r);
await pg.close();
({ pg, quadro } = await abrir('?vista=radar&usuario=comum', '#radar', { ctx, semente: `function () { try { sessionStorage.setItem('radar-entrada', JSON.stringify({ b: 'Niterói' })); } catch (e) {} }` }));
r = await quadro.evaluate(() => ({ busca: document.querySelector('#busca').value, sobrou: sessionStorage.getItem('radar-entrada'), mostrados: window.__E.visiveis ? window.__E.visiveis.length : -1, total: window.__E.imoveis.length, hash: location.hash }));
confere(/niter/i.test(r.busca) && r.sobrou === null && r.hash === '#radar', 'o sistema aplica a busca que veio da apresentação e esquece o pedido', r);
await pg.close();

// ---------- 4. a página aberta fora do aplicativo
({ pg } = await abrir('', '#imovel-' + ID, { direto: 'radar/index.html' }));
await espera(1500);
r = await pg.evaluate(() => ({ caminho: location.pathname, hash: location.hash, rota: !!document.querySelector('#rota') }));
confere(r.caminho === '/radar-leiloes' && r.hash === '#imovel-' + ID && r.rota, 'aberta direto, fora da moldura, a página leva para a rota do aplicativo com o mesmo endereço', r);
await pg.close();

await nav.close(); servidor.close();
const graves = problemas.filter(p => !/favicon/.test(p));
console.log(`\nfalhas: ${falhas}  problemas no console ou na rede: ${graves.length}`);
graves.slice(0, 12).forEach(p => console.log('  ' + p));
process.exit(falhas || graves.length ? 1 : 0);
