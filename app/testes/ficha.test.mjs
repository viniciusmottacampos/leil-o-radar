// A ficha como lote, as cinco abas, as dívidas, o quadro Meus imóveis e, com dublês dos recursos da página
// publicada (conta, banco, arquivos e Claude), as fotos e a leitura da matrícula.
// Uso: node ficha.test.mjs PASTA_DA_PAGINA [PASTA_DAS_FOTOS]
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import puppeteer from 'puppeteer-core';
const raiz = path.resolve(process.argv[2]), fotos = process.argv[3] || '';
if (fotos) fs.mkdirSync(fotos, { recursive: true });
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' };
const LOCAIS = [[/three(@0\.128\.0|\.js\/r128)\/(build\/)?three\.min\.js$/, 'node_modules/three/build/three.min.js'], [/maplibre-gl[@/]4\.7\.1\/(dist\/)?maplibre-gl\.js$/, 'node_modules/maplibre-gl/dist/maplibre-gl.js'],
  [/pdf(js-dist@|\.js\/)3\.11\.174\/(build\/)?pdf\.min\.js$/, 'node_modules/pdfjs-dist/build/pdf.min.js'], [/pdf(js-dist@|\.js\/)3\.11\.174\/(build\/)?pdf\.worker\.min\.js$/, 'node_modules/pdfjs-dist/build/pdf.worker.min.js']];
// a mesma política da página publicada: nada de imagem, quadro ou pedido para outro endereço
const CSP = "default-src 'none'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/ https://cdnjs.cloudflare.com https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; worker-src blob:; child-src blob:";
const DUBLE = fs.readFileSync(new URL('./claude-falso.js', import.meta.url), 'utf8');
const ID = '1444405687454';                      // apartamento em Niterói, compra direta, aceita financiamento
const espera = ms => new Promise(r => setTimeout(r, ms));
let falhas = 0;
const confere = (cond, texto, extra) => { console.log((cond ? 'ok   ' : 'FALHA') + ' ' + texto + (cond || extra === undefined ? '' : '  -> ' + JSON.stringify(extra))); if (!cond) falhas++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-'));

const servidor = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/_blob/ruim')) { res.writeHead(404); return res.end(); }            // um arquivo negado ou já apagado
  if (u.pathname.startsWith('/_blob/')) { res.writeHead(200, { 'content-type': 'image/png' }); return fs.createReadStream(path.join(tmp, 'foto.png')).pipe(res); }
  const p = path.join(raiz, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname));
  if (!p.startsWith(raiz) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  const cab = { 'content-type': TIPOS[path.extname(p)] || 'application/octet-stream' };
  if (p.endsWith('index.html')) { cab['content-security-policy'] = CSP; res.writeHead(200, cab); return res.end(fs.readFileSync(p, 'utf8').replace('var E = {', 'var E = window.__E = {')); }
  res.writeHead(200, cab); fs.createReadStream(p).pipe(res);
});
await new Promise(r => servidor.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${servidor.address().port}/`;
const nav = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--hide-scrollbars', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const problemas = [];

async function abrir(op = {}) {
  const ctx = await nav.createBrowserContext();          // cada página começa sem nada guardado
  const pg = await ctx.newPage();
  await pg.setViewport({ width: op.w || 1440, height: op.h || 900, hasTouch: !!op.toque, isMobile: !!op.toque });
  await pg.setRequestInterception(true);
  pg.on('request', r => {
    const u = r.url();
    if (u.includes('fonts.googleapis.com')) return r.respond({ status: 200, contentType: 'text/css', headers: { 'access-control-allow-origin': '*' }, body: '' });
    for (const [re, arq] of LOCAIS) if (re.test(u)) return r.respond({ status: 200, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.resolve(arq)) });
    if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')) { problemas.push('pedido para fora: ' + u); return r.abort(); }
    r.continue();
  });
  pg.on('console', m => {
    if (m.type() === 'error' && /status of 404/.test(m.text()) && /\/_blob\/ruim/.test((m.location() || {}).url || '')) return;   // o 404 que o próprio teste provoca
    if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall|GL Driver/.test(m.text())) problemas.push(`console ${m.type()}: ${m.text().slice(0, 300)}`);
  });
  pg.on('pageerror', e => problemas.push('erro na página: ' + String(e).slice(0, 400)));
  if (op.duble) await pg.evaluateOnNewDocument(DUBLE);
  if (op.semente) await pg.evaluateOnNewDocument(op.semente);          // o que já existe no banco quando a página abre
  await pg.goto(base + 'index.html' + (op.hash || '#imovel-' + ID), { waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(() => window.__E && window.__E.pronto, { timeout: 60000 });
  await espera(1200);
  return pg;
}
const clicar = (pg, sel) => pg.evaluate(s => { const el = document.querySelector(s); if (!el) throw new Error('não achei ' + s); el.click(); }, sel);
const escrever = (pg, sel, v) => pg.evaluate((s, v) => { const el = document.querySelector(s); if (!el) throw new Error('não achei ' + s); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, sel, v);
const foto = async (pg, nome) => { if (fotos) await pg.screenshot({ path: path.join(fotos, nome + '.png') }); };
const REAIS = `v => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(Math.round(v))`;

// ---------- 1. o lote e as abas
let pg = await abrir(), r;
r = await pg.evaluate(() => { const f = document.querySelector('#ficha'), c = f.querySelector('.ficha-corpo'), a = f.querySelector('#abas').getBoundingClientRect(), cr = c.getBoundingClientRect();
  return { aberta: !f.hidden, lote: !!f.querySelector('.lote .lote-preco b'), selo: f.querySelector('.selo-desc b').textContent, regra: f.querySelector('.lote-regra').textContent.length > 40,
    abasNaTela: a.top >= cr.top && a.bottom <= cr.bottom + 1, abaixoDoLote: f.querySelector('#painel').getBoundingClientRect().top > cr.bottom, pe: [...f.querySelectorAll('.ficha-pe .botao')].map(b => b.textContent) }; });
confere(r.aberta && r.lote && /^\d+%$/.test(r.selo) && r.regra && r.pe.length === 2, 'a ficha abre como lote: preço, selo de desconto, regra da modalidade e dois botões no rodapé', r);
confere(r.abasNaTela && r.abaixoDoLote, 'as abas ficam à vista mesmo com o conteúdo delas abaixo da dobra', r);
const MARCAS = { resumo: '.regua', viabilidade: '#lance', dividas: '#m-iptu', fotos: '.saidas a', plano: '#seguir' };
for (const [aba, marca] of Object.entries(MARCAS)) {
  await clicar(pg, '#aba-' + aba); await espera(aba === 'resumo' ? 900 : 250);
  r = await pg.evaluate((aba, marca) => { const c = document.querySelector('#ficha .ficha-corpo'), p = document.querySelector('#painel');
    return { sel: document.querySelector('#abas [aria-selected="true"]').dataset.aba, marca: !!document.querySelector('#painel ' + marca), rotulo: p.getAttribute('aria-labelledby'), visivel: p.getBoundingClientRect().top < c.getBoundingClientRect().bottom - 60, largura: c.scrollWidth - c.clientWidth }; }, aba, marca);
  confere(r.sel === aba && r.marca && r.rotulo === 'aba-' + aba && r.visivel && r.largura <= 0, 'aba ' + aba + ': abre, mostra o conteúdo e não vaza para o lado', r);
}

// a ficha pode ser repintada no meio da descida suave até a aba (chegou uma foto, uma imagem falhou): a descida não pode parar no lote
await pg.evaluate(() => { document.querySelector('#ficha .ficha-corpo').scrollTop = 0; }); await espera(150);
await clicar(pg, '#aba-dividas'); await espera(60);
await pg.evaluate(() => Ficha.pintar(false)); await espera(700);
r = await pg.evaluate(() => { const c = document.querySelector('#ficha .ficha-corpo'), a = document.querySelector('#abas'); return { topo: Math.round(a.getBoundingClientRect().top - c.getBoundingClientRect().top), rolou: Math.round(c.scrollTop) }; });
confere(r.topo <= 2 && r.rolou > 300, 'repintar a ficha no meio da descida até a aba não deixa a pessoa parada no lote', r);

// ---------- 2. viabilidade: cada cenário mostra o número do motor
await clicar(pg, '#aba-viabilidade'); await espera(200);
for (const [cen, fin] of [['revender', 0], ['revender', 1], ['alugar', 0], ['alugar', 1], ['morar', 0], ['morar', 1]]) {
  await clicar(pg, `#ficha [data-cen="${cen}"]`); await clicar(pg, `#ficha [data-fin="${fin}"]`); await espera(120);
  r = await pg.evaluate(new Function('cen', 'fin', `const R = ${REAIS}; const im = __E.aberto, v = Motor.viabilidade(im, __E.prem, __E.ctx, { cenario: cen, financiado: !!fin, lance: __E.lance });
    const topo = document.querySelector('.resultado .topo b').textContent, kpis = [...document.querySelectorAll('.resultado .kpis b')].map(b => b.textContent);
    const total = document.querySelector('#conta tr.total td:last-child').textContent, teto = Motor.tetoParaMeta(im, __E.prem, __E.ctx, { cenario: cen, financiado: !!fin });
    return { topo, esperado: cen === 'revender' ? R(v.lucro) : cen === 'morar' ? R(Math.abs(v.eco)) : R(v.aluguel), total, hoje: R(v.hoje), capital: cen === 'morar' ? true : kpis.includes(R(v.capital)), parcela: !fin || kpis.some(k => k === R(v.fin.primeira) || k === R(Math.abs(v.sobraMes || 0))),
      teto: document.querySelector('.nota-pe.topo b').textContent === R(teto), linhaTeto: document.querySelectorAll('.lances tr.teto').length, grafico: !!document.querySelector(cen === 'revender' ? '.fatias i' : cen === 'alugar' ? '.anos i' : '.resultado') };`), cen, fin);
  confere(r.topo === r.esperado && r.total === r.hoje && r.capital && r.parcela && r.teto && r.linhaTeto <= 1 && r.grafico, `viabilidade ${cen}${fin ? ' financiado' : ' à vista'}: número principal, total, teto e gráfico batem com o motor`, r);
}
await clicar(pg, '#ficha [data-cen="revender"]'); await clicar(pg, '#ficha [data-fin="0"]');
await foto(pg, 'f1-viabilidade');

// ---------- 3. dívidas: a regra do anúncio reparte entre você e a Caixa, e o valor entra na conta
await clicar(pg, '#aba-dividas'); await espera(200);
const antes = await pg.evaluate(() => ({ nota: __E.aberto.nota, total: Motor.detalhar(__E.aberto, __E.prem, __E.ctx).noMinimo.total, pingo: !!document.querySelector('#aba-dividas .pingo'), regra: document.querySelector('[data-regra][aria-pressed="true"]').dataset.regra, teto: __E.aberto.a * 0.1 }));
await escrever(pg, '#m-cond', '95.000'); await escrever(pg, '#m-iptu', '12000'); await espera(200);
r = await pg.evaluate(new Function(`const R = ${REAIS}; const im = __E.aberto, it = Nuvem.item(im.i), dv = Motor.dividas(im, __E.ctx, it.div), D = Motor.detalhar(im, Radar.premDe ? Radar.premDe(im) : __E.prem, __E.ctx);
  return { div: it.div, comprador: dv.comprador, caixa: dv.caixa, soma: [...document.querySelectorAll('.div-soma b')].map(b => b.textContent), esperado: [R(dv.comprador), R(dv.caixa)], nota: im.nota,
    gasto: document.querySelector('#lote-conta b').textContent, pingo: !!document.querySelector('#aba-dividas .pingo'), lista: it.lista, barras: document.querySelectorAll('.div-barra .dv-voce').length };`));
confere(antes.regra === 'anuncio' && antes.pingo && r.div.cond === 95000 && r.div.iptu === 12000 && Math.abs(r.comprador - (antes.teto + 12000)) < 1 && Math.abs(r.caixa - (95000 - antes.teto)) < 1, 'regra do anúncio: condomínio com você até 10% da avaliação, o resto com a Caixa; IPTU pequeno fica com você', r);
confere(r.soma[0] === r.esperado[0] && r.soma[1] === r.esperado[1] && !r.pingo && r.barras === 2 && r.lista.iptu && r.lista.cond, 'a aba mostra a divisão, tira o aviso e marca os dois itens da lista de conferência', r);
r = await pg.evaluate(new Function('antes', `const R = ${REAIS}; const im = __E.aberto, dv = Motor.dividas(im, __E.ctx, Nuvem.item(im.i).div); return { gasto: document.querySelector('#lote-conta b').textContent, esperado: R(antes.total - __E.prem.dividas + dv.comprador), nota: im.nota };`), antes);
confere(r.gasto === r.esperado && r.nota < antes.nota, 'a dívida informada entra no gasto total do lote e baixa a nota', r);
await clicar(pg, '#ficha [data-regra="comprador"]'); await espera(150);
r = await pg.evaluate(() => Motor.dividas(__E.aberto, __E.ctx, Nuvem.item(__E.aberto.i).div));
confere(r.regra === 'comprador' && r.comprador === 107000 && r.caixa === 0, 'trocar para "Tudo com você" põe as duas dívidas inteiras na conta', r);
await clicar(pg, '#ficha [data-regra="anuncio"]'); await espera(150);
await clicar(pg, '#div-pior'); await espera(150);
r = await pg.evaluate(() => { const dv = Motor.dividas(__E.aberto, __E.ctx, Nuvem.item(__E.aberto.i).div); return { comprador: dv.comprador, pior: dv.piorCaso, teto: dv.teto }; });
confere(Math.abs(r.comprador - (2 * Math.floor(r.teto) - 1)) < 2 && r.comprador <= r.pior, 'o pior caso da regra do anúncio fica logo abaixo de duas vezes o teto', r);
await foto(pg, 'f2-dividas');
await clicar(pg, '#div-limpar'); await espera(150);
r = await pg.evaluate(() => ({ nota: __E.aberto.nota, div: Nuvem.item(__E.aberto.i).div, pingo: !!document.querySelector('#aba-dividas .pingo') }));
confere(r.nota === antes.nota && r.pingo && r.div.iptu === undefined && r.div.cond === undefined, 'limpar volta a conta e a nota ao que eram', r);
// num leilão, o padrão é tudo com o comprador
r = await pg.evaluate(() => { const l = __E.imoveis.find(i => __E.ctx.modLeiloeiro[i.m] && i.g === 0), dv = Motor.dividas(l, __E.ctx, {}); return { regra: dv.regra, padrao: dv.padrao, pior: dv.piorCaso }; });
confere(r.regra === 'comprador' && r.padrao === 'comprador' && r.pior === null, 'em leilão a regra padrão é o comprador pagar tudo, sem teto', r);

// ---------- 4. acompanhar: entra no quadro, com teto, lista e notas
await clicar(pg, '#pe-seguir'); await espera(250);
r = await pg.evaluate(() => ({ etapa: (Nuvem.item(__E.aberto.i) || {}).etapa, conta: document.querySelector('.nav-sis [data-conta]').textContent, cartao: !!document.querySelector('#lista .cartao .no-quadro'), pe: document.querySelector('#pe-seguir').textContent, guardado: !!localStorage.getItem('radar-carteira-v1') }));
confere(r.etapa === 'olho' && r.conta === '1' && r.cartao && r.pe === 'De olho' && r.guardado, 'Acompanhar põe o imóvel em "De olho", conta no menu e marca o cartão da lista', r);
await clicar(pg, '#aba-plano'); await espera(200);
await clicar(pg, '#usar-teto'); await espera(150);
await pg.evaluate(() => { const c = document.querySelector('[data-feito="matricula"]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); });
await pg.evaluate(() => { document.querySelector('#nota-txt').value = 'Corretor disse que está vazio. <b>negrito</b>'; }); await clicar(pg, '#nota-guardar'); await espera(150);
r = await pg.evaluate(() => { const it = Nuvem.item(__E.aberto.i), teto = Motor.tetoParaMeta(__E.aberto, __E.prem, __E.ctx, { cenario: 'revender' });
  return { teto: it.teto, conta: Math.floor(teto / 100) * 100, lista: Object.keys(it.lista).sort(), notas: it.notas.length, diario: document.querySelector('.diario p').textContent, semMarcacao: !document.querySelector('.diario b'), aba: document.querySelector('#aba-plano small').textContent, lance: __E.lance }; });
confere(r.teto === r.conta && r.lance === r.teto && r.lista.join() === 'matricula,teto' && r.notas === 1 && /<b>negrito<\/b>/.test(r.diario) && r.semMarcacao && r.aba === '2/8', 'o plano guarda o teto da conta, a lista de conferência e a nota (como texto, sem virar marcação)', r);
await foto(pg, 'f3-plano');

// ---------- 5. o quadro
await pg.evaluate(() => { location.hash = 'meus-imoveis'; }); await espera(600);
r = await pg.evaluate(() => ({ tela: document.querySelector('#app').classList.contains('no-quadro'), colunas: [...document.querySelectorAll('.q-coluna')].map(c => c.dataset.etapa + ':' + c.querySelectorAll('.q-cartao').length).join(' '), resumo: document.querySelector('#q-resumo').innerText, ficha: document.querySelector('#ficha').hidden, menu: document.querySelector('.nav-sis [aria-current="page"]').textContent }));
confere(r.tela && /^olho:1 analise:0 lance:0 arrematei:0 posse:0 reforma:0 fim:0$/.test(r.colunas) && /^1 imóvel/.test(r.resumo) && r.ficha && /Meus imóveis/.test(r.menu), 'o endereço #meus-imoveis abre o quadro com o cartão em "De olho"', r);
await pg.evaluate(() => { const s = document.querySelector('.q-cartao [data-mover]'); s.value = 'arrematei'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await espera(300);
r = await pg.evaluate(() => ({ col: document.querySelector('.q-cartao').closest('.q-coluna').dataset.etapa, resumo: document.querySelector('#q-resumo').innerText, saiu: document.querySelector('.q-cartao .q-num').innerText }));
confere(r.col === 'arrematei' && /1 arrematado/.test(r.resumo) && /Já saiu/.test(r.saiu), 'mover o cartão para "Arrematei" troca a coluna, conta no resumo e passa a mostrar o que já saiu', r);
// arrastar e soltar: o cartão vai para a coluna onde cai
r = await pg.evaluate(() => { const c = document.querySelector('.q-cartao'), col = document.querySelector('.q-coluna[data-etapa="reforma"]'), dt = new DataTransfer();
  c.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); col.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
  const alvo = col.classList.contains('alvo'); col.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); c.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt })); return { alvo }; });
await espera(300);
const etapa = await pg.evaluate(id => Nuvem.item(id).etapa, ID);
confere(r.alvo && etapa === 'reforma', 'arrastar o cartão para outra coluna muda a etapa', { ...r, etapa });
await foto(pg, 'f4-quadro');
await clicar(pg, '#q-modo-lista'); await espera(200);
r = await pg.evaluate(() => ({ linhas: document.querySelectorAll('.q-tabela tbody tr').length, etapa: document.querySelector('.q-tabela select').value }));
confere(r.linhas === 1 && r.etapa === 'reforma', 'o modo Lista mostra o mesmo imóvel numa tabela', r);
await clicar(pg, '#q-modo-quadro'); await espera(200);
await clicar(pg, '.q-cartao'); await espera(1500);
r = await pg.evaluate(() => ({ aberta: !document.querySelector('#ficha').hidden, aba: document.querySelector('#abas [aria-selected="true"]').dataset.aba, previsto: !!document.querySelector('.tabela.pr'), hash: location.hash }));
confere(r.aberta && r.aba === 'plano' && r.previsto && /^#imovel-/.test(r.hash), 'abrir o cartão leva à ficha, na aba Meu plano, com o previsto e realizado', r);
await escrever(pg, '#r-lance', '480.000'); await espera(200);
r = await pg.evaluate(() => ({ real: Nuvem.item(__E.aberto.i).real, frase: document.querySelector('.tabela.pr + .nota-pe').textContent }));
confere(r.real.lance === 480000 && /saíram R\$\s480\.000/.test(r.frase) && /a (mais|menos)\.|bateu\./.test(r.frase), 'o realizado guarda o valor e compara com o previsto', r);
await pg.keyboard.press('Escape'); await espera(300);
r = await pg.evaluate(() => ({ hash: location.hash, tela: document.querySelector('#app').classList.contains('no-quadro') }));
confere(r.hash === '#meus-imoveis' && r.tela, 'fechar a ficha aberta pelo quadro volta para o quadro', r);
// o que foi guardado continua lá depois de recarregar
await pg.reload({ waitUntil: 'domcontentloaded' }); await pg.waitForFunction(() => window.__E && window.__E.pronto, { timeout: 60000 }); await espera(900);
r = await pg.evaluate(id => ({ cartoes: document.querySelectorAll('.q-cartao').length, it: Nuvem.item(id), onde: document.querySelector('#q-onde').textContent }), ID);
confere(r.cartoes === 1 && r.it.etapa === 'reforma' && r.it.real.lance === 480000 && /neste navegador/.test(r.onde), 'depois de recarregar, o quadro volta com tudo o que foi guardado neste navegador', r);
await pg.browserContext().close();

// ---------- 6. com os recursos da página publicada (dublês): conta, fotos e leitura da matrícula
{ // arquivos de teste: uma foto e duas matrículas (uma com texto, outra só imagem)
  const aux = await nav.newPage();
  await aux.setViewport({ width: 800, height: 600 });
  await aux.setContent('<body style="margin:0;background:linear-gradient(135deg,#7aa2c7,#e8d9b5)"><div style="font:700 60px sans-serif;padding:200px 120px;color:#fff">FACHADA</div>');
  fs.writeFileSync(path.join(tmp, 'foto.png'), await aux.screenshot({ type: 'png' }));
  const ato = (n, t) => `<p><b>${n}</b> ${t}</p>`, cheio = '<p>Texto da certidão, repetido para dar corpo à página.</p>'.repeat(14);
  await aux.setContent(`<meta charset="utf-8"><style>body{font:13px/1.5 serif;margin:40px}.q{page-break-after:always}</style><div class="q"><h3>REGISTRO DE IMÓVEIS, 2º OFÍCIO DE NITERÓI. MATRÍCULA 45.678</h3>
    <p>Apartamento 301 do Bloco 03, Rua Jornalista Moacir Padilha, nº 70, Centro, Niterói/RJ, com 94,00 m². Inscrição municipal nº 123.456-7.</p>${ato('R-2', 'ALIENAÇÃO FIDUCIÁRIA em favor da CAIXA ECONÔMICA FEDERAL.')}${cheio}</div>
    <div>${ato('AV-3', 'PENHORA. Exequente: CONDOMÍNIO DO EDIFÍCIO CAMBOINHAS. Valor: R$ 38.450,22.')}${ato('AV-4', 'PENHORA. Execução fiscal. Exequente: MUNICÍPIO DE NITERÓI. Valor: R$ 9.870,10.')}${cheio}</div>`);
  fs.writeFileSync(path.join(tmp, 'matricula.pdf'), await aux.pdf({ format: 'A4' }));
  await aux.setViewport({ width: 794, height: 1123 });
  fs.writeFileSync(path.join(tmp, 'pagina.jpg'), await aux.screenshot({ type: 'jpeg', quality: 70 }));
  await aux.close();
}
pg = await abrir({ duble: true });
await pg.waitForFunction(() => Nuvem.estado().pronto, { timeout: 15000 });
r = await pg.evaluate(() => Nuvem.estado());
confere(r.onde === 'conta' && r.nuvem && r.fotos && r.ia, 'com a página publicada, os dados vão para a conta e as fotos e a leitura por IA aparecem', r);
await clicar(pg, '#pe-seguir'); await espera(1300);
r = await pg.evaluate(id => ({ doc: window.__dubles.banco.get('data/users/pessoa-1/im-' + id), nota: document.querySelector('#aba-plano') && true }), ID);
confere(r.doc && r.doc.etapa === 'olho' && r.doc.snap && r.doc.snap.cid === 'Niterói', 'acompanhar grava o imóvel na área particular da pessoa, com um retrato dele', r.doc);
// fotos
await clicar(pg, '#aba-fotos'); await espera(200);
await (await pg.$('#foto-arquivo')).uploadFile(path.join(tmp, 'foto.png')); await espera(1500);
r = await pg.evaluate(id => ({ subidas: window.__dubles.subidas, doc: window.__dubles.banco.get('fotos/im-' + id), galeria: document.querySelectorAll('.galeria img').length, midia: document.querySelector('#ficha-palco').dataset.midia, topo: !!document.querySelector('#fp-foto img'), carregou: document.querySelector('#fp-foto img') && document.querySelector('#fp-foto img').naturalWidth > 0, aba: document.querySelector('#aba-fotos small').textContent, capa: !!Nuvem.capa(id) }), ID);
confere(r.subidas.length === 1 && r.doc && r.doc.itens.length === 1 && r.galeria === 1 && r.midia === 'foto' && r.topo && r.carregou && r.aba === '1' && r.capa, 'enviar uma foto guarda o arquivo, lista no imóvel e põe a foto no topo do lote', r);
await pg.evaluate(() => { document.querySelector('#ficha .ficha-corpo').scrollTop = 0; }); await espera(200);
await foto(pg, 'f5-foto-no-topo');
await clicar(pg, '#ficha [data-midia="3d"]'); await espera(300);
r = await pg.evaluate(() => ({ midia: document.querySelector('#ficha-palco').dataset.midia, abas3d: getComputedStyle(document.querySelector('.fp-abas')).display !== 'none' }));
confere(r.midia === '3d' && r.abas3d, 'o botão Maquete volta para a maquete 3D', r);
await clicar(pg, '#aba-fotos'); await espera(200);
await clicar(pg, '.tirar-foto'); await clicar(pg, '.tirar-foto'); await espera(500);
r = await pg.evaluate(id => ({ doc: window.__dubles.banco.get('fotos/im-' + id) || null, apagadas: window.__dubles.apagadas, galeria: document.querySelectorAll('.galeria img').length, midia: document.querySelector('#ficha-palco').dataset.midia }), ID);
confere(r.doc === null && r.apagadas.length === 1 && r.galeria === 0 && r.midia === '3d', 'apagar a foto pede confirmação, tira da lista e do armazenamento', r);
// matrícula em PDF com texto
await clicar(pg, '#aba-dividas'); await espera(200);
await (await pg.$('#ia-arquivo')).uploadFile(path.join(tmp, 'matricula.pdf'));
await pg.waitForFunction(() => document.querySelector('.ia-estado'), { timeout: 8000 }).catch(() => {});
await pg.waitForFunction(() => document.querySelectorAll('.onus li').length > 0, { timeout: 30000 }).catch(() => {});
r = await pg.evaluate(id => { const it = Nuvem.item(id), p = window.__dubles.pedidos;
  return { pedido: p[p.length - 1], onus: document.querySelectorAll('.onus li').length, ativos: document.querySelectorAll('.onus li.ativo').length, titulo: (document.querySelector('.ia-titulo b') || {}).textContent, insc: it.mat && it.mat.inscricao, pags: it.mat && it.mat.paginas,
    injetado: document.querySelectorAll('#ficha img[src="x"]').length, comoTexto: /<img src=x/.test(document.querySelector('.ia-alertas').textContent), erro: (document.querySelector('.ia-alerta') || {}).textContent || '' }; }, ID);
confere(r.pedido && r.pedido.temTexto && r.pedido.imagens === null && r.onus === 3 && r.ativos === 2 && /2 pontos pesam/.test(r.titulo) && r.insc === '123.456-7' && r.pags === '2 páginas', 'matrícula em PDF com texto: o Claude recebe o texto, e a ficha mostra os ônus e a inscrição do IPTU', r);
confere(r.injetado === 0 && r.comoTexto, 'o que vem da leitura entra como texto, nunca como marcação', r);
await foto(pg, 'f6-matricula');
// matrícula como foto da página
await (await pg.$('#ia-arquivo')).uploadFile(path.join(tmp, 'pagina.jpg'));
await pg.waitForFunction(() => window.__dubles.pedidos.length >= 2 && !document.querySelector('.ia-estado'), { timeout: 30000 }).catch(() => {});
r = await pg.evaluate(() => window.__dubles.pedidos[window.__dubles.pedidos.length - 1]);
confere(r && !r.temTexto && r.imagens && r.imagens.length === 1, 'matrícula em foto: a imagem vai para o Claude', r);
// limite de uso: avisa e não trava
await pg.evaluate(() => { window.__dubles.falhas.ia = 'rate_limited'; });
await (await pg.$('#ia-arquivo')).uploadFile(path.join(tmp, 'pagina.jpg'));
await pg.waitForFunction(() => document.querySelector('.ia-alerta'), { timeout: 20000 }).catch(() => {});
r = await pg.evaluate(() => ({ erro: (document.querySelector('.ia-alerta') || {}).textContent || '', botao: !!document.querySelector('#ia-arquivo'), antiga: document.querySelectorAll('.onus li').length }));
confere(/limite de uso/.test(r.erro) && r.botao && r.antiga === 3, 'no limite de uso a ficha avisa, mantém a leitura anterior e deixa tentar de novo', r);
// permissão negada: a leitura por IA some nesta visita, sem pedir de novo
await pg.evaluate(() => { window.__dubles.falhas.ia = 'not_granted'; });
await (await pg.$('#ia-arquivo')).uploadFile(path.join(tmp, 'pagina.jpg'));
await pg.waitForFunction(() => !document.querySelector('.ia-estado') && !document.querySelector('#ia-arquivo'), { timeout: 20000 }).catch(() => {});
r = await pg.evaluate(() => ({ erro: (document.querySelector('.ia-alerta') || {}).textContent || '', botao: !!document.querySelector('#ia-arquivo'), ia: Nuvem.estado().ia, antiga: document.querySelectorAll('.onus li').length }));
confere(/permissão/.test(r.erro) && !r.botao && r.ia === false && r.antiga === 3, 'sem permissão para usar o Claude, o botão de leitura some e a leitura anterior fica', r);
// gravação recusada (visitante sem permissão): os dados seguem neste navegador
await pg.evaluate(() => { window.__dubles.falhas.gravar = 1; });
await clicar(pg, '#aba-plano'); await espera(200);
await pg.evaluate(() => { const s = document.querySelector('#etapa'); s.value = 'analise'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await espera(1500);
r = await pg.evaluate(id => ({ onde: Nuvem.estado().onde, local: JSON.parse(localStorage.getItem('radar-carteira-v1'))[id].etapa, aviso: document.querySelector('#painel > .nota-pe:last-child').textContent }), ID);
confere(r.onde === 'navegador' && r.local === 'analise' && /neste navegador/.test(r.aviso), 'se a conta recusa a gravação, o plano continua guardado neste navegador e a ficha diz isso', r);
await pg.browserContext().close();

// ---------- 6b. foto que não carrega: o arquivo pode ser negado a quem vê a página de fora, ou já ter sido apagado
pg = await abrir({ duble: true, semente: `window.__dubles.banco.set('fotos/im-${ID}', { itens: [{ id: 'ruimfoto00000001', em: 1 }, { id: 'boafoto000000002', em: 2 }], em: 2 });` });
await pg.waitForFunction(() => Nuvem.estado().pronto, { timeout: 15000 });
await pg.waitForFunction(() => { const i = document.querySelector('#fp-foto img'); return i && i.getAttribute('data-fid') === 'boafoto000000002' && i.naturalWidth > 0; }, { timeout: 15000 }).catch(() => {});
r = await pg.evaluate(() => { const i = document.querySelector('#fp-foto img'); return { midia: document.querySelector('#ficha-palco').dataset.midia, topo: i && i.getAttribute('data-fid'), carregou: !!i && i.naturalWidth > 0, setas: document.querySelectorAll('.fp-seta').length, aba: (document.querySelector('#aba-fotos small') || {}).textContent }; });
confere(r.midia === 'foto' && r.topo === 'boafoto000000002' && r.carregou && r.setas === 0 && r.aba === '1', 'a foto que não carrega sai do topo do lote: fica a que carrega, sem setas, e a aba conta só as boas', r);
await clicar(pg, '#aba-fotos'); await espera(500);
r = await pg.evaluate(() => ({ figuras: document.querySelectorAll('.galeria figure').length, falhou: document.querySelectorAll('.galeria figure.falhou').length, imgs: document.querySelectorAll('.galeria img').length, apagar: document.querySelectorAll('.galeria .tirar-foto').length }));
confere(r.figuras === 2 && r.falhou === 1 && r.imgs === 1 && r.apagar === 2, 'na galeria, a que não carregou vira um aviso e continua podendo ser apagada por quem cuida da página', r);
await clicar(pg, '#pe-seguir'); await espera(300);
await pg.evaluate(() => { location.hash = 'meus-imoveis'; });
await pg.waitForFunction(() => document.querySelector('.q-capa svg'), { timeout: 10000 }).catch(() => {});
r = await pg.evaluate(() => ({ desenho: !!document.querySelector('.q-capa svg'), img: !!document.querySelector('.q-capa img') }));
confere(r.desenho && !r.img, 'no quadro, a capa que não carrega dá lugar ao desenho do tipo do imóvel', r);
await pg.browserContext().close();
pg = await abrir({ duble: true, semente: `window.__dubles.banco.set('fotos/im-${ID}', { itens: [{ id: 'ruimfoto00000001', em: 1 }], em: 1 });` });
await pg.waitForFunction(() => Nuvem.estado().pronto, { timeout: 15000 });
await pg.waitForFunction(() => !document.querySelector('#fp-foto') && document.querySelector('#ficha-palco').getAttribute('data-estado') === 'pronto', { timeout: 30000 }).catch(() => {});
r = await pg.evaluate(() => ({ midia: document.querySelector('#ficha-palco').dataset.midia, foto: !!document.querySelector('#fp-foto'), troca: !!document.querySelector('.fp-troca'), aba: !!document.querySelector('#aba-fotos small'), estado: document.querySelector('#ficha-palco').getAttribute('data-estado'), abas3d: getComputedStyle(document.querySelector('.fp-abas')).display !== 'none' }));
confere(r.midia === '3d' && !r.foto && !r.troca && !r.aba && r.estado === 'pronto' && r.abas3d, 'se nenhuma foto carrega, o lote volta para a maquete 3D, sem botão de fotos', r);
await pg.browserContext().close();

// ---------- 7. celular
pg = await abrir({ w: 390, h: 844, toque: true });
await espera(800);
r = await pg.evaluate(() => { const f = document.querySelector('#ficha'), c = f.querySelector('.ficha-corpo'), bs = [...f.querySelectorAll('.ficha-pe .botao')].map(b => b.getBoundingClientRect());
  return { largura: f.getBoundingClientRect().width, sobra: c.scrollWidth - c.clientWidth, doc: document.documentElement.scrollWidth, botoes: bs.map(b => Math.round(b.height)), lado: bs.length === 2 && Math.abs(bs[0].top - bs[1].top) < 2, abas: document.querySelector('#abas').getBoundingClientRect().bottom <= c.getBoundingClientRect().bottom + 1 }; });
confere(r.largura === 390 && r.sobra <= 0 && r.doc <= 390 && r.lado && r.botoes.every(h => h <= 48) && r.abas, 'no celular a ficha ocupa a tela, os dois botões ficam lado a lado numa linha e as abas ficam à vista', r);
await foto(pg, 'f7-celular-lote');
await clicar(pg, '#aba-plano'); await espera(900);
r = await pg.evaluate(() => { const rol = document.querySelector('#abas .abas-rol'), sel = rol.querySelector('[aria-selected="true"]').getBoundingClientRect(), cx = rol.getBoundingClientRect(); return { dentro: sel.left >= cx.left - 1 && sel.right <= cx.right + 1, topo: Math.round(document.querySelector('#abas').getBoundingClientRect().top) }; });
confere(r.dentro && r.topo <= 2, 'no celular a aba escolhida rola para dentro da barra e o conteúdo sobe para o topo', r);
await clicar(pg, '#seguir'); await espera(200);
await pg.evaluate(() => { location.hash = 'meus-imoveis'; }); await espera(600);
r = await pg.evaluate(() => ({ cartoes: document.querySelectorAll('.q-cartao').length, doc: document.documentElement.scrollWidth, mover: getComputedStyle(document.querySelector('.q-mover')).display }));
confere(r.cartoes === 1 && r.doc <= 390 && r.mover !== 'none', 'no celular o quadro cabe na tela e cada cartão tem o seletor "Mover para"', r);
await foto(pg, 'f8-celular-quadro');
await pg.browserContext().close();

await nav.close(); servidor.close();
fs.rmSync(tmp, { recursive: true, force: true });
const unicos = [...new Set(problemas)];
console.log('\nfalhas:', falhas, ' problemas no console ou na rede:', unicos.length); unicos.slice(0, 30).forEach(p => console.log(' -', p));
process.exit(falhas || unicos.length ? 1 : 0);
