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
    navegar: function (v, h) { window.__navegou.push([v, h]); }, pedidoMcf: function (p) { (window.__mcf = window.__mcf || []).push(p); } };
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
confere(await quadro.evaluate(() => !document.querySelector('#aba-mercado') && !document.querySelector('#est-resumo')), 'sem o estudo de mercado configurado no aplicativo, a ficha não mostra a aba Mercado');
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
// a primeira análise de matrícula de um imóvel fica para todos, sem CPF e sem nomes de devedores; outra só depois de 90 dias
r = await quadro.evaluate(async id => {
  const ida = await window.Nuvem.compartilharMatricula(id, { confere: true, veredito: 'grave', resumo: 'Proprietário de CPF 123.456.789-00.', devedores: ['FULANO DE TAL'], onus: [{ tipo: 'penhora', situacao: 'ativo', quem: 'Prefeitura' }], legivel: 'boa', em: Date.now() });
  const volta = await window.Nuvem.compartilharMatricula(id, { confere: true, veredito: 'limpa', onus: [] });
  const nova = await window.Nuvem.perguntar('Leia a matrícula de novo.', { imovel: id }).then(() => 'respondeu', x => x.code);
  return { ida, volta, trava: window.Nuvem.matriculaTrava(id), comum: window.Nuvem.matriculaComum(id), nova };
}, ID);
e = await estado(pg);
const linhaMat = e.comum.filter(l => l.colecao === 'matricula');
confere(r.ida && r.ida.ok && linhaMat.length === 1 && !('devedores' in linhaMat[0].dados) && !/\d{3}\.\d{3}\.\d{3}-\d{2}/.test(JSON.stringify(linhaMat[0].dados)) && linhaMat[0].dados.veredito === 'grave' && r.trava &&
  r.volta && r.volta.erro === 'ja_analisada' && r.comum.veredito === 'grave' && r.nova === 'ja_analisada',
  'a análise da matrícula fica para todos (sem CPF e sem devedores); outra análise do mesmo imóvel é recusada por 90 dias', { r, linhaMat });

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
// "Quero que a MCF resolva pra mim": a coluna mostra que é pago e as regras; soltar o imóvel pede confirmação, grava o pedido e avisa o aplicativo
({ pg, quadro } = await abrir('?vista=radar&usuario=comum', '#meus-imoveis', { semente: `function (s) { s.tabelas().radar_meus_imoveis.push({ user_id: '${COMUM}', imovel_id: '${ID}', dados: { etapa: 'olho', em: 5 }, atualizado_em: 'x' }); }` }));
await espera(2500);
r = await quadro.evaluate(() => { const c = document.querySelector('.q-coluna.q-mcf'); return c ? c.textContent : ''; });
confere(/Quero que a MCF resolva pra mim/.test(r) && /Serviço pago/.test(r) && /Arremate assistido4% do arremate, mínimo R\$ 5\.500|Arremate assistido.*4% do arremate, mínimo R\$ 5\.500/.test(r) && /só paga percentual se arrematar/.test(r) && /Solte o imóvel aqui/.test(r),
  'o quadro tem a coluna "Quero que a MCF resolva pra mim", marcada como serviço pago, com preços e regras', r.slice(0, 300));
await quadro.evaluate(() => { const d = document.querySelector('.q-mcf-regras'); if (d) d.open = true; }); await espera(300); await pg.screenshot({ path: '/tmp/est-20-mcf-coluna.png' });
await quadro.evaluate(id => { const sel = document.querySelector('select[data-mover="' + id + '"]'); sel.value = 'mcf'; sel.dispatchEvent(new Event('change', { bubbles: true })); }, ID);
await espera(300);
r = await quadro.evaluate(() => ({ modal: (document.querySelector('.q-modal') || {}).textContent || '' }));
await pg.screenshot({ path: '/tmp/est-21-mcf-confirma.png' });
confere(/Este é um serviço pago/.test(r.modal) && /Nada é cobrado agora/.test(r.modal), 'antes de mandar, a página avisa que é serviço pago', r.modal);
await quadro.evaluate(() => document.querySelector('.q-modal [data-q="sim"]').click());
await espera(1800);
e = await estado(pg);
r = await quadro.evaluate(() => ({ col: (document.querySelector('.q-coluna.q-mcf') || {}).textContent || '' }));
const avisos = await pg.evaluate(() => window.__mcf || []);
const linhaMcf = e.meus.find(l => l.user_id === COMUM && l.imovel_id === ID);
confere(linhaMcf && linhaMcf.dados.etapa === 'mcf' && linhaMcf.dados.mcf.status === 'pedido' && linhaMcf.dados.mcf.etapa_antes === 'olho' && /^\d{4}-/.test(linhaMcf.dados.mcf.pedido_em) &&
  avisos.length === 1 && avisos[0].imovel === ID && /Pedido enviado em/.test(r.col),
  'o pedido fica gravado no imóvel (etapa mcf, data e etapa de antes) e o aplicativo é avisado na hora', { linha: linhaMcf && linhaMcf.dados, avisos });
await quadro.evaluate(id => { const sel = document.querySelector('select[data-mover="' + id + '"]'); sel.value = 'analise'; sel.dispatchEvent(new Event('change', { bubbles: true })); }, ID);
await espera(1800);
e = await estado(pg);
const retirado = e.meus.find(l => l.user_id === COMUM && l.imovel_id === ID);
confere(retirado.dados.etapa === 'analise' && retirado.dados.mcf.status === 'retirado' && retirado.dados.mcf.retirado_em, 'tirar o imóvel da coluna fica registrado como retirado', retirado.dados);
await pg.close();

// outra pessoa abre um imóvel com matrícula já analisada: vê a análise, não paga outra, e a pendência grave entra na nota
({ pg, quadro } = await abrir('?vista=radar&usuario=comum', '#imovel-' + ID, { semente: `function (s) { s.tabelas().radar_imovel_dados.push({ colecao: 'matricula', imovel_id: '${ID}', dados: { confere: true, veredito: 'grave', resumo: 'Análise de outra pessoa.', onus: [{ tipo: 'indisponibilidade de bens', situacao: 'ativo', quem: 'Justiça do Trabalho', ato: 'AV-9', valor: '', data: '', obs: '' }], legivel: 'boa', em: Date.now() - 864e5, compartilhada_em: new Date(Date.now() - 10 * 864e5).toISOString() } }); }` }));
await espera(2500);
await quadro.evaluate(() => document.querySelector('#aba-matricula').click()); await espera(600);
r = await quadro.evaluate(id => ({ t: document.querySelector('#painel').textContent, soltar: !!document.querySelector('#ia-arquivo'), apagar: !!document.querySelector('#mat-apagar'), nota: window.__E.porId.get(id).nota, meu: window.Nuvem.item(id) }), ID);
confere(/guardada para todos que abrem este imóvel/.test(r.t) && /Uma nova análise fica liberada em/.test(r.t) && /Análise de outra pessoa/.test(r.t) && !r.soltar && !r.apagar && r.nota <= 39 && !(r.meu && r.meu.mat),
  'quem abre o imóvel depois vê a análise de matrícula que já existe, sem pagar outra, e a pendência grave trava a nota', { nota: r.nota, soltar: r.soltar, apagar: r.apagar, t: r.t.slice(0, 300) });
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

// ---------- 5. o estudo de mercado (aba Mercado): pedir, acompanhar, ler e levar para a conta
const ZAP = 'https://www.zapimoveis.com.br/venda/apartamentos/rj+niteroi+centro/', FIPE = 'https://www.fipe.org.br/pt-br/indices/fipezap/';
const NOTAS = (ks, v) => Object.fromEntries(ks.map(k => [k, v]));
const ESTUDO = {
  partes: {
    venda: { nota: 70, fontes: [{ t: 'ZAP Imóveis', url: ZAP }, { t: 'malandra', url: 'javascript:alert(1)' }], dados: {
      m2: { min: 6600, provavel: 7340, max: 8100 }, valor: { min: 620000, provavel: 690000, max: 760000 }, area_usada: 94, qual_area: 'privativa',
      comparaveis: [{ p: 650000, a: 90, q: 2, onde: 'Rua Jornalista Moacir Padilha, Centro', fonte: 'ZAP', url: ZAP }, { p: 720000, a: 98, q: 2, onde: 'Centro', fonte: 'ZAP', url: ZAP },
        { p: 700000, a: 95, q: 3, onde: 'Centro', fonte: 'Viva Real', url: 'https://www.vivareal.com.br/venda/rj/niteroi/centro/' }, { p: 810000, a: 100, q: 3, onde: 'Ingá', fonte: 'Imobiliária local', url: '' }],
      indices: [{ o_que: 'Preço médio do m² em Niterói', valor: 'R$ 7.600 por m²', fonte: 'FipeZAP', url: FIPE }], liquidez: 'media', prazo_venda: '6 a 12 meses', confianca: 'media', porque_confianca: 'Quatro anúncios parecidos no bairro.',
      notas: NOTAS(['dados', 'parecidos', 'preco', 'tendencia', 'liquidez'], 14), resumo: 'Apartamentos parecidos <img src=x onerror="window.__xss=1"> pedem perto de R$ 7.340 por m².', alertas: ['Preço de anúncio, não de venda fechada.'] } },
    aluguel: { nota: 60, fontes: [], dados: { mensal: { min: 2400, provavel: 2800, max: 3300 }, m2: { min: 26, provavel: 30, max: 35 }, comparaveis: [{ p: 2700, a: 90, q: 2, onde: 'Centro', fonte: 'QuintoAndar', url: 'https://www.quintoandar.com.br/alugar/imovel/centro-niteroi-rj-brasil' }],
      temporada: { cabe: false, diaria: null, ocupacao_pct: null, receita_mes: null, obs: '' }, procura: 'alta', tempo_para_alugar: '1 a 2 meses', quem_aluga: 'Quem trabalha no Centro e estudantes.',
      despesas: { condominio_mes: 950, iptu_ano: 2100, obs: '' }, confianca: 'media', porque_confianca: '', notas: NOTAS(['procura', 'renda', 'estabilidade', 'despesas', 'dados'], 12), resumo: 'Aluguel perto de R$ 2.800.', alertas: [] } },
    bairro: { nota: 50, fontes: [], dados: { perfil: 'Centro comercial e residencial.', padrao: 'medio', perto: { transporte: 'Barcas e terminal de ônibus.', escolas: 'Várias.', saude: 'Hospital perto.', comercio: 'Farto.' },
      seguranca: { leitura: 'Não achei dado oficial do bairro.', fonte: '' }, riscos: [{ o_que: 'Ruas do entorno alagam em chuva forte.', gravidade: 'media', fonte: 'Prefeitura' }], mudancas: ['Reforma da orla.'], fortes: ['Perto das barcas.'], fracos: ['Barulho.'],
      confianca: 'baixa', porque_confianca: '', notas: NOTAS(['servicos', 'seguranca', 'acesso', 'padrao', 'futuro'], 10), resumo: 'Bairro central, bem servido.', alertas: [] } },
    mercado: { nota: 55, fontes: [{ t: 'Índice FipeZAP', url: FIPE }], dados: { momento: 'equilibrado', variacao_12m_pct: 6.2, de_onde_variacao: 'FipeZAP, Niterói', oferta: 'Muita oferta.', procura: 'Estável.',
      juros: { selic_pct: 12.25, financiamento: 'a partir de 10,99% ao ano', fonte: 'Caixa' }, lancamentos: 'Poucos.', epoca: '', perspectiva: 'estavel', porque_perspectiva: 'Juros altos.', confianca: 'media', porque_confianca: '',
      notas: NOTAS(['oferta', 'precos', 'economia', 'ritmo', 'credito'], 11), resumo: 'Mercado equilibrado.', alertas: [] } },
    investimento: { nota: 65, fontes: [], dados: { caminhos: [{ qual: 'revender', leitura: 'favoravel', porque: 'O lance fica bem abaixo do valor.', precisa: ['Desocupar rápido.'] }, { qual: 'alugar', leitura: 'depende', porque: 'Renda mediana.', precisa: [] }],
      melhor: 'revender', riscos: [{ o_que: 'Pode estar ocupado.', gravidade: 'alta', como_reduzir: 'Ver na rua antes do lance.' }], conferir: ['Ler a matrícula.', 'Levantar o condomínio atrasado.'],
      notas: NOTAS(['ganho', 'renda', 'valorizacao', 'risco', 'saida'], 13), parecer: 'O lance mínimo fica bem abaixo do valor estimado, mas a renda de aluguel é mediana.', leitura: 'favoravel' } }
  },
  resultado: { v: '1', nota: 61, grau: 'B', leitura: 'depende', alertas: ['Poucos anúncios parecidos foram achados: a faixa de valor tem base fraca.'],
    valor: { min: 620000, provavel: 690000, max: 760000 }, mensal: { min: 2400, provavel: 2800, max: 3300 },
    partes: { venda: { nota: 70, peso: 25, st: 'ok' }, aluguel: { nota: 60, peso: 20, st: 'ok' }, bairro: { nota: 50, peso: 20, st: 'ok' }, mercado: { nota: 55, peso: 15, st: 'ok' }, investimento: { nota: 65, peso: 20, st: 'ok' } } }
};
const semente5 = (extra = '', cfg = {}) => `function (s) { s.tabelas().radar_config.push({ id: true, avaliador: ${JSON.stringify(cfg)} }); Object.assign(window.__sb_cfg.estudo, ${JSON.stringify({ passo: 2500, ...ESTUDO })}); ${extra} }`;
const linhaPronta = (mais = {}) => ({ id: 'estudo-1', imovel_id: ID, pedido_por: ADMIN, status: 'pronto', fase: 3, rodadas: 1, entrada: { i: ID, p: 471485.11 },
  ...Object.fromEntries(Object.entries(ESTUDO.partes).map(([a, p]) => [a, { st: 'ok', tent: 1, ...p }])), resultado: { ...ESTUDO.resultado, faltou: [] },
  uso: { entrada: 310000, saida: 9000, cache_lido: 90000, cache_gravado: 40000, buscas: 13, ms: 240000 }, criado_em: new Date(Date.now() - 3 * 864e5).toISOString(), atualizado_em: new Date(Date.now() - 3 * 864e5).toISOString(), terminado_em: new Date(Date.now() - 3 * 864e5).toISOString(), ...mais });
const tela = q => q.evaluate(() => { const t = s => (document.querySelector(s) || {}).textContent || ''; return { abas: [...document.querySelectorAll('#abas [role=tab]')].map(b => b.textContent.trim()), aba: (document.querySelector('#abas [aria-selected=true]') || {}).textContent,
  estudo: t('#painel'), resumo: t('#est-resumo'), erro: t('#est-erro'), pedir: !!document.querySelector('#est-pedir'), refazer: t('#est-refazer'), retomar: !!document.querySelector('#est-retomar'), usar: !!document.querySelector('#est-usar'),
  partes: [...document.querySelectorAll('.est-partes li')].map(li => li.className + ':' + li.querySelector('span').textContent), girando: !!document.querySelector('#aba-mercado .pingo.girando'), pingo: (document.querySelector('#aba-mercado .pingo') || {}).className || '',
  veredito: t('#veredito-final'), usos: [...document.querySelectorAll('#usos .uso')].map(u => u.getAttribute('data-chave') + ':' + (u.classList.contains('melhor') ? 'melhor' : '') + ':' + (u.querySelector('.uso-teto small') || {}).textContent), completa: t('#completa'),
  lote: t('.lote-info'), nota: +(t('.lote-titulo .nota') || 0), final: t('#est-final'), base: t('#est-base'), cartao: t('.cartao.ativo'), pesquisa: [...document.querySelectorAll('#painel .pesq li')].map(li => li.textContent), teias: document.querySelectorAll('#painel svg.teia').length, eixos: document.querySelectorAll('#painel .eixo').length,
  titulo: t('.parecer-t'), dobras: [...document.querySelectorAll('#painel details.dobra > summary')].map(x => x.textContent), links: [...document.querySelectorAll('#painel a[href]')].map(a => a.getAttribute('href') + '|' + a.rel + '|' + a.target) }; });
const naAba = (q, aba) => q.evaluate(a => { document.querySelector('#aba-' + a).click(); }, aba);
const foto = (p, nome) => p.screenshot({ path: '/tmp/est-' + nome + '.png' }).catch(() => {});

({ pg, quadro } = await abrir('?vista=radar&usuario=admin', '#imovel-' + ID, { semente: semente5() }));
r = await tela(quadro);
const notaBasica = r.nota;
confere(r.abas.join() === 'Resumo,Mercado,Viabilidade,Matrícula,Dívidas,Fotos,Plano', 'dentro do aplicativo, com o estudo ligado, a ficha ganha a aba Mercado, logo depois do Resumo', r.abas);
confere(/Este imóvel ainda não foi estudado/.test(r.resumo) && /Estudar este imóvel/.test(r.resumo) && r.pedir && /Conta básica, só com os números da Caixa/.test(r.estudo) && !r.veredito && /abaixo da avaliação/.test(r.lote) && /valor de referência/.test(r.lote),
  'sem estudo, o Resumo abre com o convite para estudar o imóvel e avisa que a conta é básica', r.resumo);
await naAba(quadro, 'mercado'); await espera(700);
r = await tela(quadro);
confere(r.aba === 'Mercado' && r.pedir && !r.refazer && /Cinco agentes de pesquisa levantam/.test(r.estudo) && /estimativa com fontes, não um laudo/.test(r.estudo), 'sem estudo, a aba explica o que é e mostra o botão de pedir', r.estudo.slice(0, 300));
await foto(pg, '1-pedir');
await quadro.evaluate(() => document.querySelector('#est-pedir').click());
await espera(900);
e = await estado(pg);
const pedidoE = e.funcoes.filter(x => x.nome === 'radar-avaliador');
confere(pedidoE.length === 1 && JSON.stringify(pedidoE[0].corpo) === JSON.stringify({ acao: 'pedir', imovel: ID, refazer: false }), 'o pedido leva só o número do imóvel: nenhum texto da página vai para a IA', pedidoE);
r = await tela(quadro);
confere(r.partes.length === 5 && r.partes.slice(0, 4).every(x => x === 'rodando:pesquisando') && r.partes[4] === ':espera os outros quatro' && r.girando && !r.pedir, 'em andamento: quatro agentes pesquisando, o quinto esperando, e a aba avisa', r.partes);
await foto(pg, '2-andamento');
await espera(3300);
r = await tela(quadro);
confere(r.partes.filter(x => x === 'ok:pronto').length === 3 && r.partes[0] === 'rodando:pesquisando', 'a tela acompanha: três partes prontas, a venda ainda pesquisando', r.partes);
await quadro.waitForFunction(() => !!document.querySelector('#painel .parecer'), { timeout: 20000 });
await espera(600);
r = await tela(quadro);
confere(r.titulo === 'Leitura dos agentes: sinais mistos' && /O lance mínimo fica bem abaixo do valor estimado/.test(r.estudo) && /Nota dos agentes: 61 de 100 \(B\)/.test(r.estudo) && /não é laudo de avaliação nem recomendação de compra/.test(r.estudo),
  'pronto: a leitura dos agentes vem com a nota deles e o aviso de que é estimativa', r.titulo);
confere(r.pesquisa.join('|') === '5agentes|13buscas|2fontes lidas|4anúncios de venda|1anúncios de aluguel' && /zapimoveis\.com\.br/.test(r.estudo) && r.eixos === 2 && r.teias === 5,
  'a pesquisa aparece desenhada: os números, os sites, o eixo de preços, o do aluguel e a teia de cada parte', { pesquisa: r.pesquisa, eixos: r.eixos, teias: r.teias });
confere(new RegExp('A nota final deste imóvel é ' + r.nota + '\\.').test(r.final) && r.nota > 0 && r.nota !== notaBasica && /A ficha inteira já parte destes valores/.test(r.base) && !r.usar,
  'o estudo pronto já entra na ficha inteira: a nota do topo vira a nota final, sem botão para levar os valores', { final: r.final, nota: r.nota, antes: notaBasica });
confere(/abaixo do valor de mercado/.test(r.lote) && /Vale perto deR\$\s725\.000reformado, pelo estudo/.test(r.lote) && /Nota dos agentes do estudo de mercado/.test(r.lote) && r.nota === 61 && /Estudado/.test(r.cartao),
  'o topo da ficha e o cartão da lista passam a comparar com o valor de mercado (reformado, com a reforma leve da conta)', { lote: r.lote.slice(0, 400), cartao: r.cartao });
confere(/Vale perto de.*R\$\s690\.000/.test(r.estudo) && /31,7% abaixo/.test(r.estudo) && /19,1% acima do estudo/.test(r.estudo) && /R\$\s2\.800 por mês/.test(r.estudo) && /um ano dá 7,1% do lance mínimo/.test(r.estudo),
  'as contas usam o lance mínimo e a avaliação de hoje frente aos valores do estudo', r.estudo.slice(0, 900));
confere(r.dobras.length === 6 && /^Valor de venda70 de 100/.test(r.dobras[0]) && /^Leitura como investimento65 de 100/.test(r.dobras[4]) && /De onde vem a nota 61/.test(r.dobras[5]), 'cada levantamento tem a sua dobra, com a nota, e a nota é explicada', r.dobras);
confere(r.pingo.includes('v-atencao') && !r.girando, 'a aba mostra a leitura do estudo', r.pingo);
const xss = await quadro.evaluate(() => ({ rodou: window.__xss === 1, img: !!document.querySelector('#painel img[src="x"]'), texto: document.querySelector('#painel').textContent.includes('<img src=x onerror') }));
confere(!xss.rodou && !xss.img && xss.texto, 'o que vem do estudo entra como texto, não como código', xss);
confere(r.links.length >= 4 && r.links.every(l => /^https:\/\/[^|]+\|noopener noreferrer\|_blank$/.test(l)) && !r.links.some(l => /javascript/i.test(l)) && /Imobiliária local \(sem link conferido\)/.test(r.estudo),
  'fontes e anúncios só viram link quando o endereço é https; o resto fica sem link', r.links);
confere(/Consumo: 13 buscas, 440 mil tokens lidos e 9 mil escritos/.test(r.estudo) && /Refazer o estudo/.test(r.refazer), 'quem administra vê o consumo e pode refazer', r.refazer);
await foto(pg, '3-pronto');
await quadro.evaluate(() => { document.querySelectorAll('#painel details.dobra').forEach(d => { d.open = true; }); const c = document.querySelector('#ficha .ficha-corpo'); c.scrollTop = c.scrollHeight * 0.33; });
await espera(300); await foto(pg, '4-partes');
await quadro.evaluate(() => { const c = document.querySelector('#ficha .ficha-corpo'); c.scrollTop = c.scrollHeight * 0.62; }); await espera(200); await foto(pg, '5-partes');
await quadro.evaluate(() => { const c = document.querySelector('#ficha .ficha-corpo'); c.scrollTop = c.scrollHeight; }); await espera(200); await foto(pg, '6-fim');
e = await estado(pg);
confere(!e.meus.some(l => l.imovel_id === ID && l.user_id === ADMIN && (l.dados.venda || l.dados.aluguel)), 'nada é gravado nas premissas da pessoa: quem manda é o estudo, até ela escrever outro valor', e.meus);
await naAba(quadro, 'viabilidade'); await espera(700);
r = await quadro.evaluate(() => ({ t: document.querySelector('#painel').textContent, mer: !!document.querySelector('#mercado'), de: (document.querySelector('#de-onde') || {}).textContent || '', cens: [...document.querySelectorAll('[data-cen]')].map(b => b.textContent) }));
confere(/Venda considerada\s*R\$\s725\.000\s*o valor do estudo, reformado/.test(r.t), 'a conta da Viabilidade usa sozinha a venda do estudo, reformado', r.t.slice(0, 500));
confere(!r.mer && /Venda.*como está, R\$\s690\.000; reformado com a reforma leve, mais perto do topo da faixa \(de R\$\s620\.000 a R\$\s760\.000\)R\$\s725\.000/.test(r.de) && /Aluguel.*como está, R\$\s2\.800.*R\$\s3\.050 por mês/.test(r.de) && /Custo do mês parado.*R\$\s1\.125/.test(r.de) && r.cens.join() === 'Revender,Alugar,Morar',
  'a Viabilidade diz de onde vêm a venda, o aluguel e o custo do mês (condomínio e IPTU do estudo); sem temporada onde o estudo diz que não cabe', { de: r.de, cens: r.cens });
await quadro.evaluate(() => document.querySelector('#de-onde').scrollIntoView({ block: 'start' })); await espera(300); await foto(pg, '11-viab-de-onde');
await naAba(quadro, 'resumo'); await espera(500);
r = await tela(quadro);
confere(/Um imóvel assim vale perto de R\$\s690\.000 como está e de R\$\s725\.000 depois da reforma leve/.test(r.veredito) && /abaixo do valor reformado/.test(r.veredito) && /A vocação dele é revender: dá para ir até R\$\s4\d\d\.\d00 no lance\./.test(r.veredito) && /Nota dos agentes, de 0 a 100/.test(r.veredito) && /Leitura dos agentes.*O lance mínimo fica bem abaixo/.test(r.veredito),
  'o Resumo abre com a conclusão: a nota final, o valor de mercado, o gasto e a vocação com o teto', r.veredito.slice(0, 600));
confere(r.usos.length === 3 && r.usos[0] === 'revender:melhor:Lance até' && r.usos.includes('morar::Lance até') && r.usos.includes('alugar::Só fecha com lance até') && /agentes: a favor/.test(r.estudo),
  'cada uso tem o seu teto de lance; com o valor reformado, a revenda (que o estudo apontou) fecha pelo mínimo e vira a vocação', r.usos);
confere(/Depois da reforma.*A conta leva uma reforma leve \(R\$\s37\.600 em 94 m²\).*Venda\s*R\$\s690\.000como está\s*R\$\s725\.000reformado.*Aluguel\s*R\$\s2\.800 por mêscomo está\s*R\$\s3\.050 por mêsreformado/.test(r.estudo),
  'o Resumo mostra o imóvel como está e reformado, na venda e no aluguel', (r.estudo.match(/Depois da reforma.{0,500}/) || [''])[0]);
confere(/O que já entrou na análise1 de 4/.test(r.completa) && /Matrículafalta analisar/.test(r.completa) && /Dívidasfalta levantar/.test(r.completa) && /A nota é a dos agentes\. Se a matrícula tiver pendência grave, ela cai para 39/.test(r.completa),
  'o Resumo mostra o que já entrou na análise e o que falta', r.completa);
confere(/A pesquisa por trás destes números/.test(r.estudo) && r.pesquisa.length === 5 && /Pontos fortes.*Perto das barcas/.test(r.estudo) && /Pontos fracos.*Barulho/.test(r.estudo) && /Segurança do entorno/.test(r.estudo) && r.teias === 1 && r.eixos === 1 && /Riscos que o estudo levantou.*Pode estar ocupado/.test(r.estudo),
  'o Resumo traz a pesquisa em números, o lugar (teia, pontos fortes e fracos, segurança) e os riscos do estudo', { pesquisa: r.pesquisa, teias: r.teias, eixos: r.eixos });
confere(r.dobras.some(x => /Por que a nota é 61/.test(x)) && /Valor de venda.*peso 25.*de 100/.test(r.estudo) && /a nota do imóvel é a dos agentes/.test(r.estudo), 'a nota é explicada pelas partes do estudo', r.dobras);
r.confira = await quadro.evaluate(() => (document.querySelector('#confira') || {}).textContent || '');
confere(/Avaliação da Caixa 19% acima do mercado/.test(r.confira) && /A conta aqui usa o valor do estudo\.\s*Ver o estudo/.test(r.confira) && !/só a avaliação da Caixa|Metro quadrado bem acima/.test(r.confira),
  'com estudo, "Confira antes de dar o lance" compara a avaliação da Caixa com o mercado e deixa de falar da referência da lista', r.confira.slice(0, 600));
await foto(pg, '10-resumo');
// o entorno no mapa: o anúncio de venda que traz rua vira etiqueta na rua dele; o quadro conta o que está à vista
const entorno = () => quadro.evaluate(() => { const q = document.querySelector('#entorno'); return { visivel: !!q && !q.hidden, texto: q ? q.textContent : '', tags: [...document.querySelectorAll('.ent-tag')].map(t => t.className + ':' + t.textContent),
  pilhas: [...document.querySelectorAll('.ent-pilha')].map(p => p.className.replace(/\s*maplibregl\S*/g, '') + ':' + [...p.children].map(c => c.textContent).join('|')),
  det: (document.querySelector('.ent-det') || {}).textContent || '', link: (document.querySelector('.ent-det a') || { getAttribute() { return ''; } }).getAttribute('href'), temMapa: !!(window.maplibregl && document.querySelector('#mapa canvas')) }; });
await quadro.waitForFunction(() => { const q = document.querySelector('#entorno'); return q && !q.hidden && document.querySelectorAll('.ent-tag').length > 0; }, { timeout: 20000 }).catch(() => {});
let en = await entorno();
confere(en.visivel && en.tags.length === 1 && /^ent-tag venda:R\$\s650 mil$/.test(en.tags[0]) && en.pilhas.length === 1 && /^ent-pilha propria:Nesta rua\|R\$\s650 mil$/.test(en.pilhas[0]) && /Anúncios de venda1 de 4/.test(en.texto) && /Anúncios de aluguel0 de 1/.test(en.texto) && /Segurançapede atenção/.test(en.texto) && /na cor da segurança \(nota 10 de 20\)/.test(en.texto) && /4 anúncios ficaram fora/.test(en.texto),
  'no mapa, o anúncio da rua do imóvel vira etiqueta em cima dele, na pilha "Nesta rua"; os sem rua ficam fora, e o quadro diz quantos', en);
// a regra de lugar, com ruas de mentira: os da rua do imóvel ficam no imóvel; os de outra rua, juntos, no ponto dela mais perto; sem rua, ou de rua que o mapa não tem, ficam fora
const lugar = await quadro.evaluate(() => {
  const En = window.Entorno, im = { lo: -43.1, la: -22.9, e: 'Rua das Flores, n. 10, Apto 1' }, an = (tipo, onde, p) => ({ tipo, p, onde, rua: En.ruaDe(onde) });
  const lista = [an('venda', 'Rua das Flores, 200 (Centro)', 300000), an('venda', 'R. das Flores', 320000), an('aluguel', 'Av. Dr. Paulo Lima, Centro', 1500), an('venda', 'Avenida Doutor Paulo Lima', 350000), an('venda', 'Centro', 280000), an('venda', 'Rua Que Não Existe', 290000), an('aluguel', 'Travessa do Porto, 12', 1300)];
  const linha = (lat, lon0, lon1) => Array.from({ length: 81 }, (_, i) => [lon0 + (lon1 - lon0) * i / 80, lat]);
  const ruas = new Map([['AVENIDA DOUTOR PAULO LIMA', linha(-22.901, -43.105, -43.095)], ['RUA DAS FLORES', linha(-22.9, -43.105, -43.095)], ['TRAVESSA DO PORTO', linha(-22.9012, -43.105, -43.095)]]), mem = {};
  En.posicionar(im, lista, ruas, mem);
  const de = a => ({ g: a.grupo, mesma: a.mesma, pos: a.pos && a.pos.map(v => +v.toFixed(5)).join(','), dist: Math.round(a.dist) });
  const antes = lista.map(de), guardado = Object.keys(mem).sort().join();
  En.posicionar(im, lista, new Map(), mem);                              // sem as ruas (o mapa andou): quem tinha lugar fica onde estava
  // medindo na tela: um ponto que taparia o imóvel é pulado
  const umSo = [an('venda', 'Avenida Doutor Paulo Lima', 350000)], escala = p => [(p[0] + 43.1) * 50000, (p[1] + 22.9) * -50000];   // 0,001 grau = 50 px: o ponto logo abaixo do imóvel taparia o círculo dele
  En.posicionar(im, umSo, ruas, {}, escala);
  // e, com o pedaço do mapa à vista, o ponto escolhido fica dentro dele (aqui, só o lado leste está à vista)
  const outro = [an('venda', 'Avenida Doutor Paulo Lima', 350000)];
  En.posicionar(im, outro, ruas, {}, escala, { x0: -60, x1: 500, y0: -500, y1: 500 });
  // um canto tomado (o quadro, os botões de zoom) também é pulado: com o lado leste perto tomado, o ponto vai mais para leste
  const canto = [an('venda', 'Avenida Doutor Paulo Lima', 350000)];
  En.posicionar(im, canto, ruas, {}, escala, { x0: -60, x1: 500, y0: -500, y1: 500, fora: [{ x0: 60, x1: 140, y0: 0, y1: 100 }] });
  return { antes, depois: lista.map(de), guardado, naTela: de(umSo[0]), naArea: de(outro[0]), noCanto: de(canto[0]), semTela: antes[3] };
});
const dx = s => Math.abs(+s.pos.split(',')[0] + 43.1);
confere(lugar.antes[0].g === '#imovel' && lugar.antes[1].g === '#imovel' && lugar.antes[0].mesma && lugar.antes[0].pos === '-43.1,-22.9' && lugar.antes[0].dist === 0 &&
  lugar.antes[2].g === 'DOUTOR PAULO LIMA' && lugar.antes[3].g === 'DOUTOR PAULO LIMA' && lugar.antes[2].pos === lugar.antes[3].pos && lugar.antes[2].dist >= 100 && lugar.antes[2].dist <= 125 &&
  lugar.antes[4].pos === null && lugar.antes[5].pos === null && lugar.antes[6].g === 'DO PORTO' && lugar.antes[6].pos !== lugar.antes[2].pos && lugar.antes[6].dist >= 130 &&
  lugar.guardado === 'DO PORTO,DOUTOR PAULO LIMA' && JSON.stringify(lugar.antes) === JSON.stringify(lugar.depois),
  'o lugar de cada anúncio: rua do imóvel no imóvel, outra rua num ponto só (abreviada ou por extenso), sem rua fica fora, e o lugar não muda quando o mapa anda', lugar);
confere(dx(lugar.semTela) < 0.0002 && dx(lugar.naTela) >= 0.0014 - 1e-9 && lugar.naTela.dist < 200 && +lugar.naTela.pos.split(',')[0] < -43.1 && +lugar.naArea.pos.split(',')[0] > -43.1 && lugar.naArea.dist < 200 && +lugar.noCanto.pos.split(',')[0] > +lugar.naArea.pos.split(',')[0] + 0.001,
  'com a medida da tela, a pilha de outra rua não tapa o imóvel e fica no pedaço do mapa que está à vista', { semTela: lugar.semTela, naTela: lugar.naTela, naArea: lugar.naArea, noCanto: lugar.noCanto });
await foto(pg, '17-mapa-entorno');
await quadro.evaluate(() => document.querySelector('.ent-tag').click()); await espera(400);
en = await entorno();
confere(/Anúncio de venda, (numa rua a \d+ m do imóvel|na mesma rua do imóvel)/.test(en.det) && /R\$\s650\.000/.test(en.det) && /Rua Jornalista Moacir Padilha, Centro/.test(en.det) && /^https:\/\/www\.zapimoveis/.test(en.link), 'tocar na etiqueta mostra o anúncio no quadro, com o link de onde veio', en.det);
await foto(pg, '18-mapa-anuncio');
await quadro.evaluate(() => document.querySelector('#entorno [data-cam="venda"]').click()); await espera(400);
en = await entorno();
confere(en.tags.length === 0 && en.visivel, 'o quadro liga e desliga as etiquetas de cada tipo', en.tags);
await quadro.evaluate(() => document.querySelector('#entorno [data-cam="venda"]').click()); await espera(400);
await quadro.evaluate(() => { const c = document.querySelector('#ficha .ficha-corpo'), b = document.querySelector('#usos'); c.scrollTop += b.getBoundingClientRect().top - c.getBoundingClientRect().top - 60; }); await espera(300); await foto(pg, '12-usos');
await quadro.evaluate(() => { const c = document.querySelector('#ficha .ficha-corpo'), b = document.querySelector('#pesquisa'); c.scrollTop += b.getBoundingClientRect().top - c.getBoundingClientRect().top - 60; }); await espera(300); await foto(pg, '13-pesquisa-lugar');
await quadro.evaluate(() => document.querySelector('#usos [data-uso="alugar"]').click()); await espera(900);
r = await quadro.evaluate(() => ({ aba: (document.querySelector('#abas [aria-selected=true]') || {}).textContent, cen: (document.querySelector('[data-cen][aria-pressed=true]') || {}).textContent, t: document.querySelector('#painel').textContent }));
confere(r.aba === 'Viabilidade' && r.cen === 'Alugar' && /Aluguel estimado, por mês\s*R\$\s3\.050/.test(r.t) && /Aluguel do estudo de mercado \(de R\$\s2\.400 a R\$\s3\.300\), reformado: como está, perto de R\$\s2\.800/.test(r.t), '"Abrir a conta" de um uso leva à Viabilidade naquele cenário, com o aluguel do estudo', { aba: r.aba, cen: r.cen });
await naAba(quadro, 'mercado'); await espera(400);
await quadro.evaluate(() => document.querySelector('#est-refazer').click()); await espera(200);
r = await tela(quadro); e = await estado(pg);
confere(/Pedir mesmo\?/.test(r.refazer) && e.funcoes.filter(x => x.nome === 'radar-avaliador').length === 1, 'refazer pede confirmação antes de gastar outro estudo', r.refazer);
await quadro.evaluate(() => document.querySelector('#est-refazer').click()); await espera(900);
r = await tela(quadro); e = await estado(pg);
confere(e.funcoes.filter(x => x.nome === 'radar-avaliador').slice(-1)[0].corpo.refazer === true && r.partes.length === 5 && r.girando, 'confirmado, o estudo novo começa', r.partes);
await quadro.evaluate(() => document.querySelector('#fechar-ficha, [data-fechar]').click()); await espera(600);
en = await entorno();
confere(!en.visivel && en.tags.length === 0, 'fechando a ficha, o entorno sai do mapa', en);
await pg.close();

// quem não administra: lê o estudo de todos, mas não pede nem refaz
({ pg, quadro } = await abrir('?vista=radar&usuario=comum', '#imovel-' + ID, { semente: semente5(`s.tabelas().radar_estudos.push(${JSON.stringify(linhaPronta())});`) }));
r = await tela(quadro);
confere(r.abas.includes('Mercado') && /vale perto de R\$\s690\.000/.test(r.veredito) && r.pingo.includes('v-atencao') && r.usos.length === 3 && /Estudado/.test(r.cartao), 'pessoa comum abre o imóvel já com a ficha em cima do estudo que existe', r.veredito.slice(0, 200));
await naAba(quadro, 'mercado'); await espera(600);
r = await tela(quadro);
confere(r.titulo === 'Leitura dos agentes: sinais mistos' && !r.refazer && !r.pedir && !/Consumo:/.test(r.estudo) && !r.usar && /A ficha inteira já parte destes valores/.test(r.base), 'ela lê tudo, sem botão de refazer nem consumo', { refazer: r.refazer });
await pg.close();
({ pg, quadro } = await abrir('?vista=radar&usuario=comum', '#imovel-' + ID, { semente: semente5() }));
await naAba(quadro, 'mercado'); await espera(600);
r = await tela(quadro);
confere(!r.pedir && /só quem administra o aplicativo pede/.test(r.estudo), 'sem estudo, a pessoa comum não tem botão de pedir na aba Mercado', r.estudo.slice(0, 300));
await naAba(quadro, 'resumo'); await espera(400);
r = await tela(quadro);
confere(!r.pedir && /ainda não foi estudado/.test(r.resumo) && /só quem administra o aplicativo pede o estudo/.test(r.resumo), 'e o Resumo explica que o imóvel ainda não foi estudado, sem botão', r.resumo);
await pg.close();
({ pg, quadro } = await abrir('?vista=radar&usuario=comum', '#imovel-' + ID, { semente: semente5('', { quem: 'aprovados' }) }));
await naAba(quadro, 'mercado'); await espera(600);
r = await tela(quadro);
confere(r.pedir, 'com o estudo aberto às contas aprovadas, a pessoa comum pode pedir', r.estudo.slice(0, 200));
await pg.evaluate(() => { window.__sb_cfg.estudo.recusa = { status: 429, erro: 'limite_do_dia' }; });
await quadro.evaluate(() => document.querySelector('#est-pedir').click()); await espera(700);
r = await tela(quadro);
confere(/limite de estudos por hoje/.test(r.erro) && r.pedir, 'recusa por limite do dia vira um aviso claro, e o botão continua lá', r.erro);
await pg.close();

// estudo que saiu faltando uma parte, estudo antigo e preço que mudou
({ pg, quadro } = await abrir('?vista=radar&usuario=admin', '#imovel-' + ID, { semente: semente5(`window.__sb_cfg.estudo.falha = 'aluguel'; window.__sb_cfg.estudo.passo = 300;`) }));
await naAba(quadro, 'mercado'); await espera(500);
await quadro.evaluate(() => document.querySelector('#est-pedir').click());
await quadro.waitForFunction(() => !!document.querySelector('#painel .parecer'), { timeout: 20000 }); await espera(400);
r = await tela(quadro);
confere(/Não saiu: aluguel\./.test(r.estudo) && r.retomar && r.dobras.length === 5 && !/Aluguel perto de/.test(r.estudo), 'estudo parcial: mostra o que saiu, diz o que faltou e oferece tentar de novo', r.dobras);
await foto(pg, '7-parcial');
await pg.evaluate(() => { window.__sb_cfg.estudo.falha = ''; });
await quadro.evaluate(() => document.querySelector('#est-retomar').click());
await espera(600);
e = await estado(pg);
confere(JSON.stringify(e.funcoes.filter(x => x.nome === 'radar-avaliador').slice(-1)[0].corpo) === JSON.stringify({ acao: 'continuar', estudo: 'estudo-1', forcar: true }), 'tentar de novo manda retomar o mesmo estudo', e.funcoes.slice(-1));
await quadro.waitForFunction(() => !!document.querySelector('#painel .parecer') && !document.querySelector('#est-faltou'), { timeout: 20000 }); await espera(300);
r = await tela(quadro);
confere(r.dobras.length === 6 && /Aluguel perto de/.test(r.estudo) && !r.retomar, 'retomado, o estudo fica completo', r.dobras);
await pg.close();
({ pg, quadro } = await abrir('?vista=radar&usuario=admin', '#imovel-' + ID, { semente: semente5(`s.tabelas().radar_estudos.push(${JSON.stringify(linhaPronta({ terminado_em: new Date(Date.now() - 45 * 864e5).toISOString(), entrada: { i: ID, p: 500000 } }))});`) }));
await naAba(quadro, 'mercado'); await espera(600);
r = await tela(quadro);
confere(/Este estudo tem 45 dias/.test(r.estudo) && /Pedir um estudo novo/.test(r.refazer) && /O lance mínimo mudou depois do estudo: era R\$\s500\.000/.test(r.estudo), 'estudo antigo avisa a idade e convida a pedir outro; preço que mudou é avisado', r.refazer);
await pg.close();

// estudo parado no meio: a página manda continuar
({ pg, quadro } = await abrir('?vista=radar&usuario=comum', '#imovel-' + ID, { semente: semente5(`window.__sb_cfg.estudo.passo = 300; window.__sb_cfg.estudo.aoContinuar = 'anda';
  s.tabelas().radar_estudos.push(${JSON.stringify({ ...linhaPronta(), status: 'rodando', fase: 1, venda: null, aluguel: null, bairro: null, mercado: null, investimento: null, resultado: null, uso: null, terminado_em: null, atualizado_em: new Date(Date.now() - 300000).toISOString() })});`) }));
await naAba(quadro, 'mercado');
await quadro.waitForFunction(() => !!document.querySelector('#painel .parecer'), { timeout: 20000 });
e = await estado(pg);
confere(e.funcoes.some(x => x.nome === 'radar-avaliador' && x.corpo.acao === 'continuar' && x.corpo.forcar === false && x.corpo.estudo === 'estudo-1'), 'estudo parado há minutos: quem abre a ficha faz o estudo continuar, e ele termina', e.funcoes);
await pg.close();

// a matrícula entra na nota final: pendência grave trava a nota, e matrícula limpa tira o "provisória"
const comMatricula = v => semente5(`s.tabelas().radar_estudos.push(${JSON.stringify(linhaPronta())}); s.tabelas().radar_meus_imoveis.push({ user_id: '${ADMIN}', imovel_id: '${ID}', dados: { mat: { v: 2, em: Date.now(), confere: true, veredito: '${v}', legivel: 'boa', resumo: 'Leitura de ensaio.', onus: ${v === 'limpa' ? '[]' : "[{ tipo: 'indisponibilidade de bens', ato: 'AV-9', quem: 'Justiça do Trabalho', valor: '', data: '', situacao: 'ativo', obs: '' }]"} } } });`);
({ pg, quadro } = await abrir('?vista=radar&usuario=admin', '#imovel-' + ID, { semente: comMatricula('grave') }));
await espera(900);
r = await tela(quadro);
confere(r.nota === 39 && /Nota dos agentes do estudo de mercado, travada pela matrícula/.test(r.lote) && /Matrículapendência grave/.test(r.completa) && /2 de 4/.test(r.completa), 'matrícula com pendência grave trava a nota dos agentes em 39', { nota: r.nota, completa: r.completa });
r = await quadro.evaluate(() => { const d = [...document.querySelectorAll('#painel details.dobra')].find(x => /Por que a nota é/.test(x.textContent)); return d ? d.textContent : ''; });
confere(/Os agentes deram 61, mas a matrícula tem pendência que pode travar a compra: a nota fica em 39/.test(r), 'e a explicação da nota diz por quê', r.slice(0, 300));
await pg.close();
({ pg, quadro } = await abrir('?vista=radar&usuario=admin', '#imovel-' + ID, { semente: comMatricula('limpa') }));
await espera(900);
r = await tela(quadro);
confere(r.nota === 61 && !/provisória/.test(r.lote) && !/provisória/.test(r.veredito) && /Matrículasem pendência ativa/.test(r.completa), 'matrícula limpa: a nota fica a dos agentes', { nota: r.nota, completa: r.completa });
await pg.close();

// no celular
({ pg, quadro } = await abrir('?vista=radar&usuario=admin', '#imovel-' + ID, { w: 390, h: 844, semente: semente5(`s.tabelas().radar_estudos.push(${JSON.stringify(linhaPronta())});`) }));
await naAba(quadro, 'mercado'); await espera(900);
r = await quadro.evaluate(() => { const p = document.querySelector('#painel'), rol = document.querySelector('#abas .abas-rol'), sel = document.querySelector('#aba-mercado').getBoundingClientRect(), caixa = rol.getBoundingClientRect();
  return { larguraDoc: document.documentElement.scrollWidth, janela: window.innerWidth, transborda: [...p.querySelectorAll('*')].filter(x => x.getBoundingClientRect().right > window.innerWidth + 1).length, abaVisivel: sel.left >= caixa.left - 1 && sel.right <= caixa.right + 1, titulo: (document.querySelector('.parecer-t') || {}).textContent }; });
confere(r.larguraDoc <= r.janela && r.transborda === 0 && r.abaVisivel && /Leitura dos agentes/.test(r.titulo), 'no celular: nada passa da largura da tela e a aba escolhida fica à vista', r);
await foto(pg, '8-celular');
await quadro.evaluate(() => { document.querySelectorAll('#painel details.dobra').forEach(d => { d.open = true; }); const c = document.querySelector('#ficha .ficha-corpo'); c.scrollTop = c.scrollHeight * 0.3; }); await espera(300);
r = await quadro.evaluate(() => [...document.querySelector('#painel').querySelectorAll('*')].filter(x => x.getBoundingClientRect().right > window.innerWidth + 1).length);
confere(r === 0, 'no celular, com todas as dobras abertas, nada passa da largura', r);
await foto(pg, '9-celular-partes');
await naAba(quadro, 'resumo'); await espera(700);
r = await quadro.evaluate(() => ({ fora: [...document.querySelector('#painel').querySelectorAll('*')].filter(x => x.getBoundingClientRect().right > window.innerWidth + 1).map(x => x.className || x.tagName).slice(0, 6), veredito: !!document.querySelector('#veredito-final .vf-nota'), usos: document.querySelectorAll('#usos .uso').length }));
confere(r.fora.length === 0 && r.veredito && r.usos === 3, 'no celular, o Resumo em cima do estudo cabe na tela: veredito, usos, pesquisa e lugar', r);
await quadro.evaluate(() => { const c = document.querySelector('#ficha .ficha-corpo'), b = document.querySelector('#veredito-final'); c.scrollTop += b.getBoundingClientRect().top - c.getBoundingClientRect().top - 50; }); await espera(300); await foto(pg, '14-celular-resumo');
await quadro.evaluate(() => { const c = document.querySelector('#ficha .ficha-corpo'), b = document.querySelector('#usos'); c.scrollTop += b.getBoundingClientRect().top - c.getBoundingClientRect().top - 50; }); await espera(300); await foto(pg, '15-celular-usos');
await quadro.evaluate(() => { const c = document.querySelector('#ficha .ficha-corpo'), b = document.querySelector('#pesquisa'); c.scrollTop += b.getBoundingClientRect().top - c.getBoundingClientRect().top - 50; }); await espera(300); await foto(pg, '16-celular-pesquisa');
await pg.close();

// telas com um estudo de verdade (opcional): RADAR_ESTUDO_REAL aponta para a linha de radar_estudos em JSON.
// Serve para conferir a ficha com textos do tamanho real; o imóvel da tela é o do ensaio, então as contas não são as do estudo.
if (process.env.RADAR_ESTUDO_REAL) {
  const bruto = JSON.parse(fs.readFileSync(process.env.RADAR_ESTUDO_REAL, 'utf8')), linha = bruto.rows ? bruto.rows[0] : bruto;
  // se o imóvel do estudo está na lista do ensaio, as telas são as dele (contas e mapa de verdade); senão, as do imóvel do ensaio
  const naLista = JSON.parse(fs.readFileSync(path.join(solta, 'data/imoveis.json'), 'utf8')).some(x => x.i === String(linha.imovel_id));
  const ID = naLista ? String(linha.imovel_id) : '1444405687454', real = { ...linha, id: 'estudo-real', imovel_id: ID, pedido_por: ADMIN };
  console.log('estudo de verdade: telas no imóvel ' + ID + (naLista ? ', o do próprio estudo' : ', o do ensaio (as contas não são as do estudo)'));
  const rolar = (q, sel, folga = 50) => q.evaluate((s, f) => { const c = document.querySelector('#ficha .ficha-corpo'), b = document.querySelector(s); if (c && b) c.scrollTop += b.getBoundingClientRect().top - c.getBoundingClientRect().top - f; }, sel, folga);
  const [largPc, altPc] = (process.env.RADAR_TELA_PC || '1440x900').split('x').map(Number);      // RADAR_TELA_PC=1366x768 confere outra tela de computador
  for (const [nome, w, h] of [['pc', largPc, altPc], ['cel', 390, 844]]) {
    ({ pg, quadro } = await abrir('?vista=radar&usuario=admin', '#imovel-' + ID, { w, h, semente: semente5(`s.tabelas().radar_estudos.push(${JSON.stringify(real)});`) }));
    await espera(2500);
    const fora = () => quadro.evaluate(() => [...document.querySelector('#painel').querySelectorAll('*')].filter(x => x.getBoundingClientRect().right > window.innerWidth + 1).map(x => (x.className && x.className.baseVal !== undefined ? x.className.baseVal : x.className) || x.tagName).slice(0, 5));
    let k = 0; const tela2 = async rot => { await espera(350); await pg.screenshot({ path: `/tmp/real-${nome}-${++k}-${rot}.png` }); };
    await rolar(quadro, '#veredito-final'); await tela2('veredito');
    await rolar(quadro, '#usos'); await tela2('usos');
    await rolar(quadro, '#reformado'); await tela2('reformado');
    await rolar(quadro, '#pesquisa'); await tela2('pesquisa');
    await rolar(quadro, '#lugar .pfs'); await tela2('lugar');
    await rolar(quadro, '#confira'); await tela2('confira');
    confere((await fora()).length === 0, `estudo de verdade (${nome}): o Resumo cabe na largura`, await fora());
    if (nome === 'pc') {                                   // o entorno no mapa, com as ruas de verdade
      await quadro.waitForFunction(() => document.querySelectorAll('.ent-tag').length > 0, { timeout: 20000 }).catch(() => {});
      await espera(1500);
      const en = await quadro.evaluate(() => ({ tags: [...document.querySelectorAll('.ent-tag')].map(t => t.className.replace(/maplibregl\S*/g, '').trim() + ':' + t.textContent), quadro: (document.querySelector('#entorno') || {}).textContent || '' }));
      console.log('estudo de verdade: no mapa', JSON.stringify(en));
      if (process.env.RADAR_VER_RUAS) console.log('ruas que o mapa conhece em volta:', (await quadro.evaluate(() => new Promise(ok => window.Radar.quando(api => { const fs = api.i.E.mapa.querySourceFeatures('base', { sourceLayer: 'roads', filter: ['has', 'name'] }); ok([...new Set(fs.map(x => x.properties.name))].sort()); })))).join(' | '));
      await rolar(quadro, '#veredito-final'); await tela2('mapa');
      if (en.tags.length) { await quadro.evaluate(() => document.querySelector('.ent-tag').click()); await espera(500); await tela2('mapa-anuncio'); console.log('estudo de verdade: anúncio tocado', await quadro.evaluate(() => (document.querySelector('.ent-det') || {}).textContent || '')); }
    }
    await naAba(quadro, 'mercado'); await espera(700); await tela2('mercado');
    await quadro.evaluate(() => { document.querySelectorAll('#painel details.dobra').forEach(d => { d.open = true; }); });
    for (const a of ['venda', 'aluguel', 'bairro', 'mercado', 'investimento']) { await rolar(quadro, '#est-' + a, 60); await tela2('parte-' + a); }
    confere((await fora()).length === 0, `estudo de verdade (${nome}): a aba Mercado, com tudo aberto, cabe na largura`, await fora());
    await naAba(quadro, 'viabilidade'); await espera(600); await rolar(quadro, '#de-onde'); await tela2('viabilidade');
    await pg.close();
  }
}

await nav.close(); servidor.close();
const graves = problemas.filter(p => !/favicon/.test(p));
console.log(`\nfalhas: ${falhas}  problemas no console ou na rede: ${graves.length}`);
graves.slice(0, 12).forEach(p => console.log('  ' + p));
process.exit(falhas || graves.length ? 1 : 0);
