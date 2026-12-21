// A ficha como lote, as seis abas, as dívidas, o quadro Meus imóveis e, com dublês dos recursos da página
// publicada (conta, banco, arquivos e Claude), as fotos e a análise da matrícula.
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
const MARCAS = { resumo: '.regua', viabilidade: '#lance', matricula: '#mat-baixar', dividas: '#m-iptu', fotos: '.saidas a', plano: '#seguir' };
for (const [aba, marca] of Object.entries(MARCAS)) {
  await clicar(pg, '#aba-' + aba); await espera(aba === 'resumo' ? 900 : 250);
  r = await pg.evaluate((aba, marca) => { const c = document.querySelector('#ficha .ficha-corpo'), p = document.querySelector('#painel');
    return { sel: document.querySelector('#abas [aria-selected="true"]').dataset.aba, marca: !!document.querySelector('#painel ' + marca), rotulo: p.getAttribute('aria-labelledby'), visivel: p.getBoundingClientRect().top < c.getBoundingClientRect().bottom - 60, largura: c.scrollWidth - c.clientWidth }; }, aba, marca);
  confere(r.sel === aba && r.marca && r.rotulo === 'aba-' + aba && r.visivel && r.largura <= 0, 'aba ' + aba + ': abre, mostra o conteúdo e não vaza para o lado', r);
}
r = await pg.evaluate(() => { const rol = document.querySelector('#abas .abas-rol'); return { abas: [...rol.querySelectorAll('[role="tab"]')].map(b => b.textContent.trim()).join(' | '), cabe: rol.scrollWidth <= rol.clientWidth, mais: rol.getAttribute('data-mais') }; });
confere(r.abas === 'Resumo | Viabilidade | Matrícula | Dívidas | Fotos | Plano' && r.cabe && r.mais === null, 'as seis abas cabem na barra da ficha, sem rolar de lado', r);
// quem abre a página fora do Claude vê o botão da Caixa e os pontos para ler por conta própria, sem a análise automática
await clicar(pg, '#aba-matricula'); await espera(250);
r = await pg.evaluate(() => ({ baixar: (document.querySelector('#mat-baixar') || {}).href, entrada: !!document.querySelector('#ia-arquivo'), texto: document.querySelector('#painel').innerText }));
confere(/\/editais\/matricula\/RJ\/\d{13}\.pdf$/.test(r.baixar) && !r.entrada && /dentro do Claude/.test(r.texto) && /penhora, arresto, indisponibilidade/.test(r.texto), 'fora do Claude, a aba Matrícula dá o PDF da Caixa e os pontos para ler, sem a análise automática', { baixar: r.baixar, entrada: r.entrada });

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
  return { teto: it.teto, conta: Math.floor(teto / 100) * 100, lista: Object.keys(it.lista).sort(), notas: it.notas.length, diario: document.querySelector('.diario p').textContent, semMarcacao: !document.querySelector('.diario b'), aba: document.querySelector('#painel .progresso').getAttribute('aria-label'), lance: __E.lance }; });
confere(r.teto === r.conta && r.lance === r.teto && r.lista.join() === 'matricula,teto' && r.notas === 1 && /<b>negrito<\/b>/.test(r.diario) && r.semMarcacao && /^2 de 8 /.test(r.aba), 'o plano guarda o teto da conta, a lista de conferência e a nota (como texto, sem virar marcação)', r);
await foto(pg, 'f3-plano');

// ---------- 5. o quadro
await pg.evaluate(() => { location.hash = 'meus-imoveis'; }); await espera(600);
r = await pg.evaluate(() => ({ tela: document.querySelector('#app').classList.contains('no-quadro'), colunas: [...document.querySelectorAll('.q-coluna')].map(c => c.dataset.etapa + ':' + c.querySelectorAll('.q-cartao').length).join(' '), resumo: document.querySelector('#q-resumo').innerText, ficha: document.querySelector('#ficha').hidden, menu: document.querySelector('.nav-sis [aria-current="page"]').textContent }));
confere(r.tela && /^olho:1 analise:0 mcf:0 lance:0 arrematei:0 posse:0 reforma:0 fim:0$/.test(r.colunas) && /^1 imóvel/.test(r.resumo) && r.ficha && /Meus imóveis/.test(r.menu), 'o endereço #meus-imoveis abre o quadro com o cartão em "De olho"', r);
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
  const pag = fs.readFileSync(path.join(tmp, 'pagina.jpg')).toString('base64');
  const folhas = (n, extra = '') => `<meta charset="utf-8"><style>@page{size:A4;margin:0}html,body{margin:0}.f{position:relative;width:210mm;height:296mm;page-break-after:always;overflow:hidden;background:url(data:image/jpeg;base64,${pag}) center/100% 100% no-repeat}
    .f p{position:absolute;left:10mm;right:10mm;bottom:6mm;margin:0;font:7px/1.3 sans-serif;color:#555}</style>` + `<div class="f">${extra}</div>`.repeat(n);
  const carimbo = '<p>Certidão emitida pelo SREI. Documento assinado digitalmente por OFICIAL DE REGISTRO em 10/03/2026 às 10:22. Para validar acesse https://assinador.exemplo.org/validar e informe o código AAAAA-BBBBB-CCCCC-DDDDD.</p>';
  const lixo = '<p style="opacity:.01">' + Array.from({ length: 260 }, (_, k) => '¤' + (k * 7919 % 9973) + '§%#@' + (k * 31 % 97) + '{}[]|~^').join(' ') + '</p>';
  const lido = '<p style="opacity:.01">' + 'MATRfCULA 45.678 do 2o Oficio de Niter6i. IM6VEL: apartamento 301 do bloco 03, com 94,00 m2 de area privativa e uma vaga de garagem. AV-3 PENHORA em favor do CONDOMINIO DO EDIFICIO CAMBOINHAS, no valor de R$ 38.450,22, para garantia da divida que consta do processo. '.repeat(4) + '</p>';
  for (const [nome, n, extra] of [['escaneada', 2], ['longa', 14], ['enorme', 40], ['carimbo', 3, carimbo], ['lixo', 2, lixo], ['lida', 2, lido], ['lida-longa', 14, lido]]) {
    await aux.setContent(folhas(n, extra)); fs.writeFileSync(path.join(tmp, nome + '.pdf'), await aux.pdf({ format: 'A4', printBackground: true }));
  }
  fs.writeFileSync(path.join(tmp, 'falso.pdf'), 'isto não é um PDF, é só um texto com o nome errado');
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
r = await pg.evaluate(id => ({ subidas: window.__dubles.subidas, doc: window.__dubles.banco.get('fotos/im-' + id), galeria: document.querySelectorAll('.galeria img').length, midia: document.querySelector('#ficha-palco').dataset.midia, topo: !!document.querySelector('#fp-foto img'), carregou: document.querySelector('#fp-foto img') && document.querySelector('#fp-foto img').naturalWidth > 0, aba: Ficha.estado().fotos.length, capa: !!Nuvem.capa(id) }), ID);
confere(r.subidas.length === 1 && r.doc && r.doc.itens.length === 1 && r.galeria === 1 && r.midia === 'foto' && r.topo && r.carregou && r.aba === 1 && r.capa, 'enviar uma foto guarda o arquivo, lista no imóvel e põe a foto no topo do lote', r);
await pg.evaluate(() => { document.querySelector('#ficha .ficha-corpo').scrollTop = 0; }); await espera(200);
await foto(pg, 'f5-foto-no-topo');
await clicar(pg, '#ficha [data-midia="3d"]'); await espera(300);
r = await pg.evaluate(() => ({ midia: document.querySelector('#ficha-palco').dataset.midia, abas3d: getComputedStyle(document.querySelector('.fp-abas')).display !== 'none' }));
confere(r.midia === '3d' && r.abas3d, 'o botão Maquete volta para a maquete 3D', r);
await clicar(pg, '#aba-fotos'); await espera(200);
await clicar(pg, '.tirar-foto'); await clicar(pg, '.tirar-foto'); await espera(500);
r = await pg.evaluate(id => ({ doc: window.__dubles.banco.get('fotos/im-' + id) || null, apagadas: window.__dubles.apagadas, galeria: document.querySelectorAll('.galeria img').length, midia: document.querySelector('#ficha-palco').dataset.midia }), ID);
confere(r.doc === null && r.apagadas.length === 1 && r.galeria === 0 && r.midia === '3d', 'apagar a foto pede confirmação, tira da lista e do armazenamento', r);

// ---------- 6a. a aba Matrícula: o PDF vem da Caixa, a pessoa solta na ficha e o Claude devolve a análise
const analisar = async (pg, arqs) => {
  const ja = await pg.evaluate(() => window.__dubles.pedidos.length);
  await (await pg.$('#ia-arquivo')).uploadFile(...[].concat(arqs).map(a => path.join(tmp, a)));
  await espera(120);
  await pg.waitForFunction(() => !Ficha.lendo(), { timeout: 90000 }).catch(() => {});
  await espera(150);
  return pg.evaluate(ja => window.__dubles.pedidos.slice(ja), ja);
};
await pg.evaluate(() => new Promise(ok => Radar.quando(api => { window.__I = api.i; ok(); })));
await pg.evaluate(() => { window.__dubles.demora = 250; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => { window.__copiado = t; return Promise.resolve(); } } }); });
await clicar(pg, '#aba-matricula'); await espera(300);
r = await pg.evaluate(id => { const a = document.querySelector('#mat-baixar'), curto = __E.imoveis.find(i => String(i.i).length === 8);
  return { href: a.href, fora: a.target === '_blank' && /noopener/.test(a.rel), forte: a.classList.contains('forte'), curto: __I.linkMatricula(curto), esperado: 'https://venda-imoveis.caixa.gov.br/editais/matricula/' + curto.uf + '/00000' + curto.i + '.pdf',
    semUf: __I.linkMatricula({ i: '123', uf: '' }), minuscula: __I.linkMatricula({ i: '10206716', uf: 'sp' }), entrada: !!document.querySelector('#soltar-mat #ia-arquivo'), anuncio: !!document.querySelector('.passos a[href*="detalhe-imovel.asp?hdnimovel=' + id + '"]') }; }, ID);
confere(r.href === `https://venda-imoveis.caixa.gov.br/editais/matricula/RJ/${ID}.pdf` && r.fora && r.forte && r.curto === r.esperado && r.semUf === '' && r.minuscula.endsWith('/SP/0000010206716.pdf') && r.entrada && r.anuncio,
  'aba Matrícula: o botão abre o PDF da certidão direto na Caixa (estado e número com 13 dígitos), em outra janela, com o anúncio como reserva', r);

// PDF nascido digital (texto de verdade, sem folha escaneada): vai só o texto
let ps = await analisar(pg, 'matricula.pdf');
await pg.waitForFunction(id => ((window.__dubles.banco.get('data/users/pessoa-1/im-' + id) || {}).mat || {}).veredito, { timeout: 5000 }, ID).catch(() => {});      // a gravação na conta espera a pessoa parar de mexer
r = await pg.evaluate(id => { const it = Nuvem.item(id), m = it.mat || {}, painel = document.querySelector('#painel');
  return { parecer: (document.querySelector('.parecer') || {}).className, titulo: (document.querySelector('.parecer-t b') || {}).textContent, resumo: (document.querySelector('.parecer-x') || {}).textContent,
    onus: painel.querySelectorAll('.onus li').length, ativos: painel.querySelectorAll('.onus li.ativo').length, baixados: painel.querySelectorAll('.dobra .onus li.ok').length,
    fatos: [...painel.querySelectorAll('.tabela.fatos tr')].map(l => l.cells[0].textContent), insc: m.inscricao, pags: m.paginas, v: m.v, veredito: m.veredito, cpf: /123\.456\.789-09/.test(JSON.stringify(m) + painel.innerText), omitido: /\[CPF omitido\]/.test(m.resumo),
    certidao: (document.querySelector('#mat-certidao') || {}).textContent || '', perguntas: painel.querySelectorAll('.pergs li').length, tempo: painel.querySelectorAll('.tempo li').length,
    injetado: document.querySelectorAll('#ficha img[src="x"]').length, comoTexto: /<img src=x/.test((document.querySelector('.difs') || {}).textContent || ''), pingo: (document.querySelector('#aba-matricula .pingo') || {}).className,
    banco: ((window.__dubles.banco.get('data/users/pessoa-1/im-' + id) || {}).mat || {}).veredito, fraco: !document.querySelector('#mat-baixar').classList.contains('forte'), outro: [...painel.querySelectorAll('.bloco h3')].map(h => h.textContent) }; }, ID);
confere(ps.length === 1 && ps[0].tipo === 'parecer' && ps[0].temTexto && !ps[0].duasFormas && ps[0].imagens === null && ps[0].tier === 'complex' && ps[0].anuncio && ps[0].privacidade,
  'PDF nascido digital: uma pergunta só, no modelo mais capaz, com o texto da matrícula e os dados do anúncio', ps);
confere(/v-atencao/.test(r.parecer) && r.titulo === 'Pede atenção antes do lance' && r.onus === 3 && r.ativos === 2 && r.baixados === 1 && r.veredito === 'atencao' && r.v === 2 && r.pags === '2 páginas' && /v-atencao/.test(r.pingo) && r.banco === 'atencao',
  'a análise abre pelo veredito, separa o que pesa do que já foi baixado, marca a aba e fica guardada na conta', r);
confere(r.insc === '123.456-7' && r.fatos.includes('Inscrição na prefeitura (IPTU)') && r.fatos.includes('Fração ideal') && r.fatos.includes('Dono no registro') && r.perguntas === 2 && r.tempo === 3 && /certidão do anúncio tem \d+ mes/.test(r.certidao) && r.fraco && r.outro.includes('Analisar outro arquivo'),
  'a análise traz o que a matrícula diz e o anúncio não (inscrição do IPTU, fração ideal, dono), as perguntas, a linha do tempo e o aviso da idade da certidão', r);
confere(r.injetado === 0 && r.comoTexto && !r.cpf && r.omitido, 'o que vem do Claude entra como texto, nunca como marcação, e um CPF que escape da regra é apagado antes de guardar', { injetado: r.injetado, comoTexto: r.comoTexto, cpf: r.cpf, omitido: r.omitido });
await pg.evaluate(() => { document.querySelector('#ficha .ficha-corpo').scrollTop = document.querySelector('#abas').offsetTop; }); await espera(200);
await foto(pg, 'f6-matricula');
r = await pg.evaluate(id => { const h = [...document.querySelectorAll('#painel h4')].find(x => x.textContent === 'Com quem você vai lidar'), m = Nuvem.item(id).mat; return { nomes: h ? h.nextElementSibling.textContent : '', guia: h ? h.nextElementSibling.nextElementSibling.textContent : '', guardado: m.devedores, pediu: window.__dubles.pedidos[window.__dubles.pedidos.length - 1].nomeDoDevedor }; }, ID);
await clicar(pg, '#copiar-dev'); await espera(150);
const nomeCopiado = await pg.evaluate(() => window.__copiado || '');
confere(/Fulano de Tal e Beltrana de Tal/.test(r.nomes) && r.guardado.length === 2 && !/\d{3}\.\d{3}/.test(JSON.stringify(r.guardado)) && /TRF2/.test(r.guia) && /TJRJ/.test(r.guia) && /não pesquisa a vida da pessoa/.test(r.guia) && r.pediu && nomeCopiado === 'Fulano de Tal, Beltrana de Tal, CPF [CPF omitido]',
  'a análise traz o nome de quem perdeu o imóvel (sem CPF), para o pedido de posse e a busca de processo nos tribunais certos', { ...r, nomeCopiado });
await clicar(pg, '#copiar-perg'); await espera(200);
r = await pg.evaluate(() => ({ copiado: window.__copiado || '', aviso: document.querySelector('#toast').textContent }));
confere(r.copiado.includes('Imóvel da Caixa nº ' + ID) && /1\. Quanto a unidade deve hoje/.test(r.copiado) && /2\. A penhora da prefeitura/.test(r.copiado) && r.aviso === 'Perguntas copiadas', 'as perguntas saem prontas para mandar ao corretor', r);
// a análise aparece no Resumo e na aba Dívidas
await clicar(pg, '#aba-resumo'); await espera(900);
r = await pg.evaluate(() => { const li = [...document.querySelectorAll('#painel li')].find(l => /Matrícula/.test(l.textContent) && l.querySelector('[data-aba="matricula"]')); return { texto: li ? li.innerText : '', botao: li ? li.querySelector('[data-aba="matricula"]').textContent : '' }; });
confere(/Analisada: pede atenção\. 2 pontos pesam sobre o imóvel/.test(r.texto) && r.botao === 'Ver a análise', 'o Resumo passa a mostrar o resultado da matrícula, com atalho para a análise', r);
await clicar(pg, '#aba-dividas'); await espera(300);
r = await pg.evaluate(() => { const li = document.querySelector('#painel .passos > li'); return { texto: li.innerText, sinais: li.querySelectorAll('.onus li').length, botao: (li.querySelector('[data-aba="matricula"]') || {}).textContent }; });
confere(/achou 2 sinais de dívida do imóvel/.test(r.texto) && r.sinais === 2 && r.botao === 'Ver a análise da matrícula', 'a aba Dívidas mostra as penhoras do condomínio e da prefeitura que a análise achou', r);
await clicar(pg, '#aba-matricula'); await espera(300);

// PDF escaneado curto, com carimbo em texto e com texto ilegível: todos vão por imagem, numa pergunta só
for (const [arq, n, nome] of [['escaneada.pdf', 2, 'escaneado'], ['carimbo.pdf', 3, 'escaneado com o carimbo da assinatura em texto'], ['lixo.pdf', 2, 'com texto ilegível por baixo']]) {
  ps = await analisar(pg, arq);
  r = await pg.evaluate(id => Nuvem.item(id).mat.paginas, ID);
  confere(ps.length === 1 && ps[0].tipo === 'parecer' && !ps[0].temTexto && !ps[0].duasFormas && ps[0].imagens && ps[0].imagens.length === n * 2 && ps[0].tier === 'complex' && r === n + ' páginas', 'PDF ' + nome + ': as páginas vão como imagem, numa pergunta só', { ps, paginas: r });
}
// escaneado que traz texto de reconhecimento por baixo: a imagem manda e o texto vai como apoio; se for longo, vai em partes, por imagem
ps = await analisar(pg, 'lida.pdf');
confere(ps.length === 1 && ps[0].tipo === 'parecer' && ps[0].temTexto && ps[0].duasFormas && ps[0].imagens && ps[0].imagens.length === 4 && ps[0].tier === 'complex', 'PDF escaneado com texto de reconhecimento: vão as imagens das páginas e o texto como apoio, com o aviso de que vale a imagem', ps);
ps = await analisar(pg, 'lida-longa.pdf');
confere(ps.length === 4 && ps.filter(x => x.tipo === 'parte' && x.imagens && x.imagens.length > 0).length === 3 && ps[3].tipo === 'parecer' && ps[3].temAtos && !ps[3].temTexto, 'PDF escaneado longo com texto de reconhecimento: é lido em partes pelas imagens, não pelo texto', ps.map(x => [x.tipo, x.paginas, x.imagens && x.imagens.length, x.temTexto]));
// fotos das páginas
ps = await analisar(pg, ['pagina.jpg', 'pagina.jpg']);
r = await pg.evaluate(id => Nuvem.item(id).mat.paginas, ID);
confere(ps.length === 1 && !ps[0].temTexto && ps[0].imagens && ps[0].imagens.length === 2 && r === '2 fotos', 'matrícula em fotos: as imagens vão para o Claude como foram enviadas', { ps, paginas: r });

// matrícula escaneada longa: lida em partes, duas por vez, e montada numa pergunta final
await pg.evaluate(() => { window.__dubles.demora = 700; window.__dubles.picoJuntas = 0; });
{ const ja = await pg.evaluate(() => window.__dubles.pedidos.length);
  await (await pg.$('#ia-arquivo')).uploadFile(path.join(tmp, 'longa.pdf'));
  await pg.waitForFunction(() => window.__dubles.juntas === 2, { timeout: 30000 }).catch(() => {});
  r = await pg.evaluate(() => ({ estado: (document.querySelector('#painel .ia-estado b') || {}).textContent, detalhe: (document.querySelector('#painel .ia-estado span') || {}).textContent, pingo: (document.querySelector('#aba-matricula .pingo') || {}).className, entrada: !!document.querySelector('#ia-arquivo'), parar: !!document.querySelector('#ia-parar') }));
  confere(r.estado === 'O Claude está lendo a matrícula em partes' && /de 3 partes lidas \(14 páginas\)/.test(r.detalhe) && /girando/.test(r.pingo) && !r.entrada && r.parar, 'durante a análise a ficha diz em que ponto está, a aba gira e dá para parar', r);
  await pg.waitForFunction(() => !Ficha.lendo(), { timeout: 90000 }).catch(() => {}); await espera(150);
  ps = await pg.evaluate(ja => window.__dubles.pedidos.slice(ja), ja); }
r = await pg.evaluate(id => ({ m: Nuvem.item(id).mat, pico: window.__dubles.picoJuntas, nota: document.querySelector('.parecer-m').textContent }), ID);
confere(ps.length === 4 && ps.filter(x => x.tipo === 'parte').map(x => x.paginas).sort().join(';') === '1 a 6;13 a 14;7 a 12' && ps.filter(x => x.tipo === 'parte').every(x => x.tier === 'default' && x.imagens.length === (x.paginas === '13 a 14' ? 4 : 12)) && r.pico === 2,
  'matrícula escaneada de 14 páginas: três partes de até 6 páginas, lidas duas por vez', { ps: ps.map(x => [x.tipo, x.paginas, x.tier, x.imagens && x.imagens.length]), pico: r.pico });
confere(ps[3] && ps[3].tipo === 'parecer' && ps[3].temAtos && ps[3].imagens && ps[3].imagens.length === 14 && ps[3].conferencia && ps[3].tier === 'complex' && !ps[3].cpfNosAtos && r.m.paginas === '14 páginas' && r.m.legivel === 'parcial' && /legível só em parte/.test(r.nota),
  'no fim, uma pergunta junta os atos transcritos (sem CPF), leva as 14 páginas inteiras para conferência, e a análise herda a pior legibilidade das partes', { ultimo: ps[3], paginas: r.m.paginas, legivel: r.m.legivel });
// mais longa do que o limite: ficam as duas primeiras páginas e as últimas, e a análise diz isso
await pg.evaluate(() => { window.__dubles.demora = 120; });
ps = await analisar(pg, 'enorme.pdf');
r = await pg.evaluate(id => Nuvem.item(id).mat.paginas, ID);
confere(ps.filter(x => x.tipo === 'parte').map(x => x.paginas).sort((a, b) => parseInt(a) - parseInt(b)).join(';') === '1 a 2;11 a 16;17 a 22;23 a 28;29 a 34;35 a 40' && ps[ps.length - 1].tipo === 'parecer' && r === '32 das 40 páginas (as 2 primeiras e as 30 últimas)',
  'matrícula de 40 páginas: lê as 2 primeiras e as 30 últimas, e a análise diz quantas leu', { ps: ps.map(x => [x.tipo, x.paginas]), paginas: r });

// a transcrição pulou atos (a numeração tem buraco): a pergunta final leva as páginas das partes vizinhas e diz quais faltaram
await pg.evaluate(() => { window.__dubles.buraco = true; });
ps = await analisar(pg, 'enorme.pdf');
await pg.evaluate(() => { window.__dubles.buraco = false; });
confere(ps[ps.length - 1].tipo === 'parecer' && ps[ps.length - 1].pulou === 'os atos de número 3, 4, 5' && ps[ps.length - 1].imagens && ps[ps.length - 1].imagens.length === 8,
  'quando a transcrição pula atos, a pergunta final diz quais e leva as páginas das duas partes vizinhas para o Claude ler o que faltou', { pulou: ps[ps.length - 1].pulou, imagens: ps[ps.length - 1].imagens && ps[ps.length - 1].imagens.length });
// arquivo errado, ilegível ou que não é PDF: a análise anterior fica e a ficha diz o que fazer
const antiga = await pg.evaluate(id => Nuvem.item(id).mat.em, ID);
await pg.evaluate(() => { window.__dubles.naoEh = true; });
ps = await analisar(pg, 'matricula.pdf');
r = await pg.evaluate(id => ({ erro: (document.querySelector('#mat-erro') || {}).textContent || '', mesma: Nuvem.item(id).mat.em, parecer: !!document.querySelector('.parecer'), entrada: !!document.querySelector('#ia-arquivo'), primeiro: document.querySelector('#painel .bloco').children[1].id }), ID);
confere(/não parece ser uma matrícula/.test(r.erro) && /edital/.test(r.erro) && r.mesma === antiga && r.parecer && r.entrada && r.primeiro === 'mat-erro', 'arquivo que não é matrícula (o edital, por exemplo): a ficha avisa no topo e mantém a análise anterior', r);
await pg.evaluate(() => { window.__dubles.naoEh = false; window.__dubles.parteVazia = 'boa'; window.__dubles.demora = 400; });
ps = await analisar(pg, 'longa.pdf');
r = await pg.evaluate(() => (document.querySelector('#mat-erro') || {}).textContent || '');
confere(/não parece ser uma matrícula/.test(r) && ps.filter(x => x.tipo === 'parecer').length === 0 && ps.filter(x => x.tipo === 'parte').length <= 3 && ps.some(x => x.parou), 'numa leitura em partes, se a primeira parte não tem cara de matrícula a análise para ali, sem gastar as outras', { erro: r, ps: ps.map(x => [x.tipo, x.paginas, !!x.parou]) });
await pg.evaluate(() => { window.__dubles.parteVazia = 'ruim'; });
ps = await analisar(pg, 'longa.pdf');
r = await pg.evaluate(() => (document.querySelector('#mat-erro') || {}).textContent || '');
confere(/Não deu para ler as páginas/.test(r), 'páginas ilegíveis: a ficha pede um arquivo mais nítido', r);
await pg.evaluate(() => { window.__dubles.parteVazia = ''; window.__dubles.demora = 250; });
ps = await analisar(pg, 'falso.pdf');
r = await pg.evaluate(() => (document.querySelector('#mat-erro') || {}).textContent || '');
confere(/não abriu como PDF/.test(r) && ps.length === 0, 'arquivo que não é PDF de verdade: nada vai para o Claude e a ficha manda baixar de novo', { erro: r, pedidos: ps.length });

// parar no meio
await pg.evaluate(() => { window.__dubles.demora = 3000; });
{ const ja = await pg.evaluate(() => window.__dubles.pedidos.length);
  await (await pg.$('#ia-arquivo')).uploadFile(path.join(tmp, 'escaneada.pdf'));
  await pg.waitForFunction(ja => window.__dubles.pedidos.length > ja, { timeout: 20000 }, ja).catch(() => {});
  await clicar(pg, '#ia-parar'); await espera(300);
  r = await pg.evaluate(ja => ({ lendo: !!Ficha.lendo(), estado: !!document.querySelector('.ia-estado'), erro: !!document.querySelector('#mat-erro'), parou: window.__dubles.pedidos.slice(ja).every(x => x.parou), entrada: !!document.querySelector('#ia-arquivo') }), ja); }
confere(!r.lendo && !r.estado && !r.erro && r.parou && r.entrada, 'Parar cancela o pedido ao Claude e volta a ficha ao normal, sem mensagem de erro', r);

// soltar o PDF em qualquer ponto da página, com a ficha aberta em outra aba
await clicar(pg, '#aba-viabilidade'); await espera(250);
await pg.evaluate(() => { window.__dubles.demora = 2200; });
const pdf64 = fs.readFileSync(path.join(tmp, 'matricula.pdf')).toString('base64');
r = await pg.evaluate(b64 => { const arq = new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'matricula.pdf', { type: 'application/pdf' }), dt = new DataTransfer(); dt.items.add(arq);
  const alvo = document.querySelector('#mapa'), ficha = document.querySelector('#ficha'), sobre = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }); alvo.dispatchEvent(sobre);
  const convite = ficha.classList.contains('arrastando') && ficha.getAttribute('data-solte'), solta = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }); alvo.dispatchEvent(solta);
  return { evitou: sobre.defaultPrevented && solta.defaultPrevented, convite, aba: Ficha.estado().aba, lendo: !!Ficha.lendo(), limpou: !ficha.classList.contains('arrastando') }; }, pdf64);
confere(r.evitou && r.convite === 'Solte o PDF da matrícula para analisar' && r.aba === 'matricula' && r.lendo && r.limpou, 'soltar o PDF em qualquer ponto da página abre a aba Matrícula e começa a análise, sem o navegador trocar a página pelo arquivo', r);
// a análise continua com a ficha fechada, e outro imóvel espera a vez
await pg.keyboard.press('Escape'); await espera(300);
const outroId = await pg.evaluate(id => { const c = __E.imoveis.find(i => i.i === id).c; return __E.imoveis.find(i => i.i !== id && i.c === c).i; }, ID);
await pg.evaluate(o => { location.hash = 'imovel-' + o; }, outroId);
await pg.waitForFunction(o => window.__E.aberto && window.__E.aberto.i === o && document.querySelector('#aba-matricula'), { timeout: 15000 }, outroId); await espera(500);
await clicar(pg, '#aba-matricula'); await espera(250);
r = await pg.evaluate(() => ({ lendo: !!Ficha.lendo(), texto: document.querySelector('#painel').innerText, entrada: !!document.querySelector('#ia-arquivo'), parar: !!document.querySelector('#painel #ia-parar') }));
confere(r.lendo && /Espere a outra análise terminar/.test(r.texto) && !r.entrada && r.parar, 'com uma análise em andamento, a ficha de outro imóvel avisa que é uma de cada vez', { lendo: r.lendo, entrada: r.entrada, parar: r.parar });
await pg.waitForFunction(() => !Ficha.lendo(), { timeout: 30000 }).catch(() => {}); await espera(200);
r = await pg.evaluate((id, antiga) => ({ aviso: document.querySelector('#toast').textContent, visivel: !document.querySelector('#toast').hidden, nova: Nuvem.item(id).mat.em > antiga, pags: Nuvem.item(id).mat.paginas, entrada: !!document.querySelector('#ia-arquivo'), semAnalise: !Nuvem.item(window.__E.aberto.i) || !Nuvem.item(window.__E.aberto.i).mat }), ID, antiga);
confere(/^Análise da matrícula pronta: /.test(r.aviso) && r.visivel && r.nova && r.pags === '2 páginas' && r.entrada && r.semAnalise, 'a análise termina em segundo plano, fica guardada no imóvel certo e avisa; a outra ficha libera o envio', r);
// soltar com a ficha fechada não faz nada, e mesmo assim o navegador não troca a página pelo arquivo
await pg.keyboard.press('Escape'); await espera(300);
r = await pg.evaluate(b64 => { const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'matricula.pdf', { type: 'application/pdf' }));
  const sobre = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }), solta = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }); document.querySelector('#mapa').dispatchEvent(sobre); document.querySelector('#mapa').dispatchEvent(solta);
  return { evitou: sobre.defaultPrevented && solta.defaultPrevented, lendo: !!Ficha.lendo(), convite: document.querySelector('#ficha').classList.contains('arrastando') }; }, pdf64);
confere(r.evitou && !r.lendo && !r.convite, 'sem ficha aberta, um arquivo solto na página não é lido nem abre no lugar dela', r);
// colar o arquivo (Ctrl+V) vale o mesmo que soltar
await pg.evaluate(id => { location.hash = 'imovel-' + id; }, ID);
await pg.waitForFunction(id => window.__E.aberto && window.__E.aberto.i === id && document.querySelector('#aba-resumo'), { timeout: 15000 }, ID); await espera(500);
await pg.evaluate(() => { window.__dubles.demora = 200; });
r = await pg.evaluate(b64 => { const dt = new DataTransfer(); dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'matricula.pdf', { type: 'application/pdf' }));
  const cola = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }); document.body.dispatchEvent(cola);
  return { ficou: cola.defaultPrevented, aba: Ficha.estado().aba, lendo: !!Ficha.lendo() }; }, pdf64);
await pg.waitForFunction(() => !Ficha.lendo(), { timeout: 30000 }).catch(() => {}); await espera(200);
confere(r.ficou && r.aba === 'matricula' && r.lendo, 'colar o PDF com a ficha aberta também começa a análise', r);
await pg.keyboard.press('Escape'); await espera(300);
// o selo no quadro
await pg.evaluate(() => { location.hash = 'meus-imoveis'; }); await espera(700);
r = await pg.evaluate(() => { const s = document.querySelector('.q-cartao .q-mat'); return { texto: s && s.textContent, classe: s && s.className }; });
confere(r.texto === 'Matrícula: pede atenção' && /v-atencao/.test(r.classe), 'no quadro, o cartão mostra o resultado da matrícula', r);
await pg.evaluate(id => { location.hash = 'imovel-' + id; }, ID);
await pg.waitForFunction(id => window.__E.aberto && window.__E.aberto.i === id && document.querySelector('#aba-matricula'), { timeout: 15000 }, ID); await espera(500);
await clicar(pg, '#aba-matricula'); await espera(300);
// limite de uso: avisa e não trava
await pg.evaluate(() => { window.__dubles.falhas.ia = 'rate_limited'; window.__dubles.demora = 250; });
await analisar(pg, 'pagina.jpg');
r = await pg.evaluate(() => ({ erro: (document.querySelector('#mat-erro') || {}).textContent || '', botao: !!document.querySelector('#ia-arquivo'), antiga: document.querySelectorAll('#painel .onus li').length }));
confere(/limite de uso/.test(r.erro) && r.botao && r.antiga === 3, 'no limite de uso a ficha avisa, mantém a análise anterior e deixa tentar de novo', r);
// apagar a análise pede confirmação
await pg.evaluate(() => { window.__dubles.falhas.ia = ''; });
await clicar(pg, '#mat-apagar'); await espera(100);
r = await pg.evaluate(id => ({ pergunta: document.querySelector('#mat-apagar').textContent, ainda: !!Nuvem.item(id).mat }), ID);
await clicar(pg, '#mat-apagar'); await espera(300);
await pg.waitForFunction(id => !('mat' in (window.__dubles.banco.get('data/users/pessoa-1/im-' + id) || {})), { timeout: 5000 }, ID).catch(() => {});
const semMat = await pg.evaluate(id => ({ mat: Nuvem.item(id).mat === undefined, parecer: !!document.querySelector('.parecer'), pingo: !!document.querySelector('#aba-matricula .pingo'), banco: 'mat' in (window.__dubles.banco.get('data/users/pessoa-1/im-' + id) || {}), etapa: Nuvem.item(id).etapa, passos: [...document.querySelectorAll('#painel .bloco h3')].map(h => h.textContent) }), ID);
confere(r.pergunta === 'Apagar mesmo?' && r.ainda && semMat.mat && !semMat.parecer && !semMat.pingo && !semMat.banco && semMat.etapa === 'olho' && semMat.passos.includes('Em dois passos'), 'apagar a análise pede confirmação e tira só a análise: o resto do plano fica', { ...r, ...semMat });
ps = await analisar(pg, 'matricula.pdf');
// permissão negada: a análise por IA some nesta visita, sem pedir de novo
await pg.evaluate(() => { window.__dubles.falhas.ia = 'not_granted'; });
await analisar(pg, 'pagina.jpg');
r = await pg.evaluate(() => ({ erro: (document.querySelector('#mat-erro') || {}).textContent || '', botao: !!document.querySelector('#ia-arquivo'), ia: Nuvem.estado().ia, antiga: document.querySelectorAll('#painel .onus li').length, baixar: !!document.querySelector('#mat-baixar'), texto: document.querySelector('#painel').innerText }));
confere(/permissão/.test(r.erro) && !r.botao && r.ia === false && r.antiga === 3 && r.baixar && /penhora, arresto, indisponibilidade/.test(r.texto), 'sem permissão para usar o Claude, o envio some, a análise anterior fica e a aba passa a dar os pontos para ler por conta própria', { erro: r.erro, botao: r.botao, ia: r.ia, antiga: r.antiga });
// gravação recusada (visitante sem permissão): os dados seguem neste navegador
await pg.evaluate(() => { window.__dubles.falhas.gravar = 1; });
await clicar(pg, '#aba-plano'); await espera(200);
await pg.evaluate(() => { const s = document.querySelector('#etapa'); s.value = 'analise'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await espera(1500);
r = await pg.evaluate(id => ({ onde: Nuvem.estado().onde, local: JSON.parse(localStorage.getItem('radar-carteira-v1'))[id].etapa, aviso: document.querySelector('#painel > .nota-pe:last-child').textContent }), ID);
confere(r.onde === 'navegador' && r.local === 'analise' && /neste navegador/.test(r.aviso), 'se a conta recusa a gravação, o plano continua guardado neste navegador e a ficha diz isso', r);
await pg.browserContext().close();

// ---------- 6d. onde fica: o aviso de posição aproximada e a correção feita por gente
const CASA = '1444414872480';                    // casa em Itaipuaçu que o cadastro punha a 630 m do lugar: posição conferida na rua
const irPara = async (pg, id) => { await pg.evaluate(i => { location.hash = 'imovel-' + i; }, id); await pg.waitForFunction(i => window.__E.aberto && window.__E.aberto.i === i && document.querySelector('#aba-fotos'), { timeout: 15000 }, id); await espera(500); await clicar(pg, '#aba-fotos'); await espera(400); };
pg = await abrir({ hash: '#imovel-' + CASA });
r = await pg.evaluate(() => { const im = __E.aberto; return { la: im.la, lo: im.lo, pz: im.pz, etq: [...document.querySelectorAll('.lote .etq')].map(e => e.textContent), longe: __E.imoveis.filter(i => i.pz === 2).length, perto: __E.imoveis.filter(i => i.pz === 1).length }; });
const rua = await pg.evaluate(() => { const a = document.querySelector('#ficha-palco .fp-abas .fp-rua'); return { href: a ? a.href : '', fora: !!a && a.target === '_blank', vistas: document.querySelectorAll('#ficha-palco .fp-abas [role="tab"]').length }; });
confere(rua.vistas === 3 && rua.fora && rua.href.includes('map_action=pano') && rua.href.includes(encodeURIComponent('-22.96685,-42.98783')), 'o palco tem o atalho "Rua", que abre o Street View no ponto do imóvel, em outra janela', rua);
confere(r.la === -22.96685 && r.lo === -42.98783 && r.pz === 0 && r.etq.includes('posição conferida') && r.longe > 5000 && r.perto < 3500, 'a casa conferida na rua abre no ponto certo, e "número vizinho" distante passou a contar como posição aproximada', r);
const aprox = await pg.evaluate(() => { const im = __E.imoveis.find(i => i.pz === 2 && i.g === 1); return { id: im.i, la: im.la, lo: im.lo }; });
await irPara(pg, aprox.id);
r = await pg.evaluate(() => ({ primeiro: document.querySelector('#painel .bloco').id, texto: document.querySelector('#onde-fica .frase-m').textContent, etq: [...document.querySelectorAll('.lote .etq')].map(e => e.textContent), todos: !!document.querySelector('#pos-todos'), rua: !!document.querySelector('#painel .saidas a[href*="map_action=pano"]'),
  ler: ['-22.966855, -42.987830', '-22,966855, -42,987830', 'https://www.google.com/maps/place/x/@-22.9612,-42.9878,17z/data=!3d-22.966855!4d-42.98783', "22°58'00.7\"S 42°59'16.2\"W", 'lt11 cs1 qd9', '48.8584, 2.2945'].map(t => { const p = Ficha.lerCoordenadas(t); return p ? p.la.toFixed(4) + ',' + p.lo.toFixed(4) : 'nada'; }).join(' | ') }));
confere(r.primeiro === 'onde-fica' && /achou a rua, mas não o número/.test(r.texto) && r.etq.includes('posição aproximada') && !r.todos && r.rua, 'com posição aproximada, a aba Fotos abre por "Onde fica", com o aviso e o atalho do Street View', r);
confere(r.ler === '-22.9669,-42.9878 | -22.9669,-42.9878 | -22.9669,-42.9878 | -22.9669,-42.9878 | nada | nada', 'as coordenadas podem vir com ponto, com vírgula, em graus ou dentro de um link de mapa; texto solto e ponto fora do Brasil são recusados', r.ler);
await escrever(pg, '#pos-txt', 'quadra 9 lote 11'); await clicar(pg, '#pos-marcar'); await espera(200);
const e1 = await pg.evaluate(() => (document.querySelector('#pos-erro') || {}).textContent || '');
await escrever(pg, '#pos-txt', (aprox.la + 3).toFixed(5) + ', ' + aprox.lo.toFixed(5)); await clicar(pg, '#pos-marcar'); await espera(200);
const e2 = await pg.evaluate(() => (document.querySelector('#pos-erro') || {}).textContent || '');
confere(/Não entendi/.test(e1) && /km do endereço do anúncio/.test(e2), 'coordenada que não dá para ler ou muito longe do endereço é recusada com explicação', { e1, e2 });
const novo = { la: +(aprox.la + 0.004).toFixed(5), lo: +(aprox.lo - 0.003).toFixed(5) };
await escrever(pg, '#pos-txt', novo.la + ', ' + novo.lo); await clicar(pg, '#pos-marcar'); await espera(1500);
r = await pg.evaluate(id => { const im = __E.aberto, it = Nuvem.item(id) || {}; return { la: im.la, lo: im.lo, pz: im.pz, pos: im.pos, loc: im.loc, guardado: it.pos, local: (JSON.parse(localStorage.getItem('radar-carteira-v1') || '{}')[id] || {}).pos, etq: [...document.querySelectorAll('.lote .etq')].map(e => e.textContent),
  rua: (document.querySelector('#painel .saidas a[href*="map_action=pano"]') || {}).href || '', texto: (document.querySelector('#onde-fica .frase-m') || {}).textContent, desfazer: !!document.querySelector('#pos-desfazer'), ultimo: [...document.querySelectorAll('#painel .bloco')].pop().id, erro: !!document.querySelector('#pos-erro') }; }, aprox.id);
confere(r.la === novo.la && r.lo === novo.lo && r.pz === 0 && r.pos === 'minha' && r.loc === novo.la + ',' + novo.lo && r.guardado && r.local && r.local.la === novo.la && r.etq.includes('posição conferida') && !r.etq.includes('posição aproximada') && r.rua.includes(encodeURIComponent(novo.la + ',' + novo.lo)) && /Você marcou/.test(r.texto) && r.desfazer && !r.erro,
  'colar a posição certa move o imóvel no mapa, troca o aviso, aponta o Street View para lá e guarda para a pessoa', r);
await clicar(pg, '#pos-desfazer'); await espera(1200);
r = await pg.evaluate(id => { const im = __E.aberto; return { la: im.la, lo: im.lo, pz: im.pz, pos: im.pos || '', guardado: (Nuvem.item(id) || {}).pos }; }, aprox.id);
confere(r.la === aprox.la && r.lo === aprox.lo && r.pz === 2 && r.pos === '' && r.guardado === undefined, 'voltar para a posição do cadastro desfaz a correção', r);
await pg.browserContext().close();
// quem edita a página grava para todos; quem abre depois já encontra o imóvel no lugar certo
pg = await abrir({ duble: true });
await pg.waitForFunction(() => Nuvem.estado().pronto, { timeout: 15000 });
await irPara(pg, aprox.id);
await escrever(pg, '#pos-txt', novo.la + ', ' + novo.lo);
r = await pg.evaluate(() => ({ caixa: !!document.querySelector('#pos-todos'), marcada: (document.querySelector('#pos-todos') || {}).checked }));
await clicar(pg, '#pos-marcar'); await espera(1500);
const paraTodos = await pg.evaluate(id => ({ doc: window.__dubles.banco.get('locais/im-' + id), pos: __E.aberto.pos, la: __E.aberto.la, meu: (Nuvem.item(id) || {}).pos, texto: (document.querySelector('#onde-fica .frase-m') || {}).textContent }), aprox.id);
confere(r.caixa && r.marcada && paraTodos.doc && paraTodos.doc.la === novo.la && paraTodos.doc.lo === novo.lo && paraTodos.pos === 'todos' && paraTodos.la === novo.la && paraTodos.meu === undefined && /quem cuida desta página/.test(paraTodos.texto), 'quem edita a página marca a posição para todos: ela vai para o dado compartilhado, não para o plano particular', { ...r, ...paraTodos });
await clicar(pg, '#pos-desfazer'); await espera(1200);
r = await pg.evaluate(id => ({ doc: window.__dubles.banco.get('locais/im-' + id) || null, la: __E.aberto.la, pz: __E.aberto.pz }), aprox.id);
confere(r.doc === null && r.la === aprox.la && r.pz === 2, 'e pode desfazer, apagando o dado compartilhado', r);
await pg.browserContext().close();
pg = await abrir({ duble: true, hash: '#imovel-' + aprox.id, semente: `window.__dubles.banco.set('locais/im-${aprox.id}', { la: ${novo.la}, lo: ${novo.lo}, em: 1 }); window.__dubles.banco.set('locais/im-${ID}', { la: 'x', lo: 99 });` });
await pg.waitForFunction(() => Nuvem.estado().pronto && window.__E.aberto && window.__E.aberto.pos === 'todos', { timeout: 20000 }).catch(() => {});
r = await pg.evaluate(id => { const im = __E.aberto, outro = __E.imoveis.find(i => i.i === id); return { la: im.la, lo: im.lo, pz: im.pz, pos: im.pos, etq: [...document.querySelectorAll('.lote .etq')].map(e => e.textContent), outro: outro.pos || '', outroPz: outro.pz }; }, ID);
confere(r.la === novo.la && r.lo === novo.lo && r.pz === 0 && r.pos === 'todos' && r.etq.includes('posição conferida') && r.outro === '', 'a posição marcada para todos já vale quando outra pessoa abre a página, e um dado compartilhado inválido é ignorado', r);
await pg.browserContext().close();

// ---------- 6e. o que o anúncio diz: a pessoa cola a página do anúncio e o Radar usa o que está escrito
const ANUNCIO = `LOT PRAIA DE ITAIPUACU
Valor de avaliação: R$ 774.000,00
Valor mínimo de venda: R$ 480.949,23 ( desconto de 37,86%)
Tipo de imóvel: Casa
Número do imóvel: 144441487248-0
Matrícula(s): 98296
Comarca: MARICA-RJ
Ofício: 02
Inscrição imobiliária: 140501
Averbação dos leilões negativos: Averbado
Compra Direta
Endereço:
AVENIDA DOM PEDRITO,N. 219 CASA 01, BARROCO (ITAIPUACU) - CEP: 24936-640, MARICA - RIO DE JANEIRO
FORMAS DE PAGAMENTO ACEITAS:
 Recursos próprios.
 Permite utilização de FGTS. Consulte condições e enquadramento.
 Permite financiamento - SBPE. Consulte condições antes de efetuar a proposta.

Esse imóvel aceita financiamento!

REGRAS PARA PAGAMENTO DAS DESPESAS (caso existam):
 Condomínio: Sob responsabilidade do comprador.
 Tributos: Sob responsabilidade do comprador.
`;
pg = await abrir({ hash: '#imovel-' + CASA });
r = await pg.evaluate(() => ({ bloco: !!document.querySelector('#painel #do-anuncio #an-txt'), padrao: Motor.dividas(__E.aberto, __E.ctx, {}).regra }));
await clicar(pg, '#aba-viabilidade'); await espera(300);
const origem0 = await pg.evaluate(() => document.querySelector('#pag-origem').textContent);
await clicar(pg, '#aba-resumo'); await espera(900);
await pg.evaluate(t => { document.querySelector('#an-txt').value = t.replace('144441487248-0', '99999-9'); }, ANUNCIO); await clicar(pg, '#an-ler'); await espera(300);
const erroAn = await pg.evaluate(id => ({ erro: (document.querySelector('#an-erro') || {}).textContent || '', guardou: !!(Nuvem.item(id) || {}).an }), CASA);
await pg.evaluate(t => { document.querySelector('#an-txt').value = t; }, ANUNCIO); await clicar(pg, '#an-ler'); await espera(600);
const lido = await pg.evaluate(id => { const it = Nuvem.item(id), dv = Motor.dividas(__E.aberto, __E.ctx, Object.assign({}, it.div, { cond: 100000, iptu: 5000 })); return { an: it.an, div: it.div, regra: dv.regra, doAnuncio: dv.doAnuncio, comprador: dv.comprador,
  fatos: [...document.querySelectorAll('#do-anuncio .tabela.fatos tr')].map(l => l.cells[0].textContent + ': ' + l.cells[1].textContent).join(' | '), etq: [...document.querySelectorAll('.lote .etq')].map(e => e.textContent), aviso: document.querySelector('#toast').textContent }; }, CASA);
confere(r.bloco && r.padrao === 'anuncio' && /Pela lista da Caixa, este imóvel aceita financiamento/.test(origem0) && /outro imóvel/.test(erroAn.erro) && !erroAn.guardou, 'sem o anúncio, a ficha diz de onde vem cada informação e recusa o texto de outro imóvel', { ...r, origem0, erroAn });
confere(lido.an && lido.an.fgts === true && lido.an.fin === true && lido.an.finTipo === 'SBPE' && lido.an.insc === '140501' && lido.an.mat === '98296' && lido.an.neg === 'Averbado' && lido.div.rc === 'comprador' && lido.div.ri === 'comprador' && lido.regra === 'comprador' && lido.doAnuncio && lido.comprador === 105000
  && /FGTS: aceita/.test(lido.fatos) && /Financiamento: aceita \(SBPE\)/.test(lido.fatos) && /Condomínio atrasado: Sob responsabilidade do comprador\./.test(lido.fatos) && /Inscrição na prefeitura \(IPTU\): 140501/.test(lido.fatos) && lido.etq.includes('Aceita FGTS') && lido.aviso === 'Dados do anúncio lidos',
  'colar o anúncio traz, como está escrito, pagamento, FGTS, inscrição, matrícula e quem paga as despesas, e a conta das dívidas passa a seguir o anúncio (aqui, tudo com o comprador)', lido);
await clicar(pg, '#aba-viabilidade'); await espera(300);
const origem1 = await pg.evaluate(() => document.querySelector('#pag-origem').textContent);
await clicar(pg, '#aba-dividas'); await espera(300);
r = await pg.evaluate(() => ({ caixa: (document.querySelector('.do-an') || {}).innerText || '', apertado: (document.querySelector('[data-regra][aria-pressed="true"]') || { dataset: {} }).dataset.regra, texto: document.querySelector('.regra-txt').textContent, insc: (document.querySelector('#painel .achado') || {}).textContent || '' }));
confere(/Pelo anúncio, lido em .*financiamento aceito \(SBPE\); FGTS aceito/.test(origem1) && /Condomínio: Sob responsabilidade do comprador/.test(r.caixa) && r.apertado === 'comprador' && /regra do anúncio deste imóvel/.test(r.texto) && /Inscrição que está no anúncio: 140501/.test(r.insc),
  'a Viabilidade e as Dívidas passam a mostrar o que o anúncio diz, e o passo do IPTU ganha a inscrição', { origem1, ...r });
await clicar(pg, '#ficha [data-regra="anuncio"]'); await espera(300);
const naMao = await pg.evaluate(id => { const dv = Motor.dividas(__E.aberto, __E.ctx, Nuvem.item(id).div); return { regra: dv.regra, doAnuncio: dv.doAnuncio }; }, CASA);
// colar em qualquer ponto da ficha, com o condomínio limitado a 10%: cada despesa fica com a sua regra
r = await pg.evaluate((t, id) => { const dt = new DataTransfer(); dt.setData('text/plain', t.replace('Condomínio: Sob responsabilidade do comprador.', 'Condomínio: Sob responsabilidade do comprador, até o limite de 10% em relação ao valor de avaliação do imóvel. A CAIXA realizará o pagamento apenas do valor que exceder o limite de 10% do valor de avaliação.'));
  const cola = new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: dt }); document.querySelector('#ficha').dispatchEvent(cola);
  const it = Nuvem.item(id), dv = Motor.dividas(__E.aberto, __E.ctx, Object.assign({}, it.div, { cond: 100000, iptu: 5000 })); return { ficou: cola.defaultPrevented, regra: dv.regra, cond: dv.cond.regra, iptu: dv.iptu.regra, comprador: dv.comprador, teto: dv.teto, apertado: !!document.querySelector('[data-regra][aria-pressed="true"]') }; }, ANUNCIO, CASA);
confere(naMao.regra === 'anuncio' && !naMao.doAnuncio && r.ficou && r.regra === 'misto' && r.cond === 'limite' && r.iptu === 'comprador' && Math.abs(r.comprador - (r.teto + 5000)) < 1 && Math.abs(r.teto - 77400) < 1,
  'a pessoa pode trocar a regra à mão; colando o anúncio de novo, cada despesa volta a seguir o que está escrito (condomínio até 10% da avaliação, tributos inteiros)', { naMao, ...r });
await pg.browserContext().close();

// ---------- 6f. preço de mercado: a página mostra a pesquisa que um agente gravou e faz a conta pelas duas áreas do anúncio
pg = await abrir({ hash: '#imovel-' + CASA });                       // visitante sem conta: vale a pesquisa publicada com a página
await pg.waitForFunction(id => window.__E.mercado && window.__E.mercado[id], { timeout: 15000 }, CASA);
await clicar(pg, '#aba-viabilidade'); await espera(400);
r = await pg.evaluate(() => { const b = document.querySelector('#mercado'); return b ? { frase: b.querySelector('.frase-m').textContent, conta: [...b.querySelectorAll('.mer-conta tr')].map(l => l.cells[1].textContent), itens: b.querySelectorAll('.comps li').length, links: b.querySelectorAll('.comps a[href^="https://"]').length, pedir: !!b.querySelector('#mer-pedir') } : null; });
confere(r && /12 anúncios parecidos \(casas de 3 quartos à venda no Barroco, em Itaipuaçu\), de 90 a 160 m²\. Pedem perto de R\$\s5\.100 por m²/.test(r.frase) && /^R\$\s482\.\d{3}o lance mínimo está no mesmo nível/.test(r.conta[0]) && /^R\$\s709\.\d{3}o lance mínimo fica 32% abaixo/.test(r.conta[1]) && r.itens === 12 && r.links === 12 && !r.pedir,
  'a pesquisa de mercado publicada com a página aparece para qualquer visitante: casa de Itaipuaçu, 12 anúncios, conta pelas duas áreas', r);
await pg.browserContext().close();
const MERCADO = { em: 1999999999999, busca: 'casas de 3 quartos no Barroco', obs: '', itens: [
  { p: 599000, a: 90, q: 3, onde: 'Barroco', fonte: 'Imobiliária A', url: 'https://exemplo.org/a' }, { p: 496600, a: 94, q: 3, onde: 'Rua Sete', fonte: 'Imobiliária B', url: 'javascript:alert(1)' },
  { p: 520000, a: 100, q: 3, onde: '<img src=x onerror=alert(2)>', fonte: 'Portal', url: 'https://exemplo.org/c' }, { p: 520000, a: 110, q: 3 }, { p: 650000, a: 130, q: 3 }, { p: 760000, a: 140, q: 3 }, { p: 700000, a: 150, q: 3 },
  { p: 5, a: 100 }, { p: 500000, a: 0 }, 'lixo' ] };
pg = await abrir({ duble: true, hash: '#imovel-' + CASA, semente: `window.__dubles.banco.set('mercado/im-${CASA}', ${JSON.stringify(MERCADO)});` });
await pg.waitForFunction(id => Nuvem.estado().pronto && Nuvem.mercado(id), { timeout: 20000 }, CASA);
await clicar(pg, '#aba-viabilidade'); await espera(400);
r = await pg.evaluate(() => { const b = document.querySelector('#mercado'); return { frase: b.querySelector('.frase-m').textContent, conta: [...b.querySelectorAll('.mer-conta tr')].map(l => l.cells[0].textContent + ' => ' + l.cells[1].textContent), itens: b.querySelectorAll('.comps li').length,
  links: [...b.querySelectorAll('.comps a')].map(a => a.getAttribute('href')), injetado: document.querySelectorAll('#ficha img[src="x"]').length, primeiro: b.querySelector('.comps li span').textContent, pedir: !!b.querySelector('#mer-pedir') }; });
confere(/7 anúncios parecidos \(casas de 3 quartos no Barroco\), de 90 a 150 m²/.test(r.frase) && /Pedem perto de R\$\s5\.200 por m²/.test(r.frase) && r.itens === 7 && r.links.join() === 'https://exemplo.org/a,https://exemplo.org/c' && r.injetado === 0 && /^90 m²/.test(r.primeiro) && r.pedir,
  'preço de mercado: a página mostra os anúncios que o agente gravou, descarta item inválido, só liga endereço https e trata tudo como texto', r);
confere(r.conta.length === 3 && /Pelos 92 m² de área privativa4 anúncios desse tamanho.* => R\$\s482\.\d{3}o lance mínimo está no mesmo nível/.test(r.conta[0]) && /Pelos 142 m² de área total4 anúncios desse tamanho.* => R\$\s690\.\d{3}o lance mínimo fica 30% abaixo/.test(r.conta[1]) && /Avaliação da Caixa.*=> R\$\s774\.000/.test(r.conta[2]),
  'a conta de mercado sai pelas duas áreas do anúncio, cada uma com os anúncios do seu tamanho, e compara com o lance mínimo', r.conta);
await clicar(pg, '#mer-pedir'); await espera(200);
await irPara(pg, aprox.id); await clicar(pg, '#aba-viabilidade'); await espera(500);
r = await pg.evaluate(() => ({ vazio: (document.querySelector('#mercado .frase-m') || {}).textContent || '', aviso: document.querySelector('#toast').textContent }));
confere(/Ainda sem pesquisa de mercado/.test(r.vazio) && /Pedido copiado/.test(r.aviso), 'imóvel sem pesquisa diz que ainda não há, e quem cuida da página copia o pedido pronto para o agente', r);
await pg.browserContext().close();

// ---------- 6c. análise guardada no formato antigo, e uma conta que só aceita poucas imagens por pergunta
pg = await abrir({ duble: true, semente: `window.__dubles.maxImagens = 3; window.__dubles.demora = 150; window.__dubles.banco.set('data/users/pessoa-1/im-${ID}', { etapa: 'olho', em: 1, mat: { em: 1764000000000, paginas: '2 páginas', inscricao: '123.456-7', matricula: '45.678',
  onus: [{ tipo: 'penhora', ato: 'AV-3', quem: 'Condomínio', situacao: 'ativo', obs: '' }, { tipo: 'hipoteca', ato: 'R-2', quem: 'Banco', situacao: 'cancelado', obs: '' }], alertas: ['Confirme a penhora do condomínio.'] } });` });
await pg.waitForFunction(id => Nuvem.estado().pronto && Nuvem.item(id) && Nuvem.item(id).mat, { timeout: 15000 }, ID);
await clicar(pg, '#aba-matricula'); await espera(300);
r = await pg.evaluate(() => ({ parecer: (document.querySelector('.parecer') || {}).className, ativos: document.querySelectorAll('#painel .onus li.ativo').length, baixados: document.querySelectorAll('#painel .dobra .onus li.ok').length, alertas: document.querySelectorAll('#painel .ia-alertas li').length,
  certidao: !!document.querySelector('#mat-certidao'), pingo: (document.querySelector('#aba-matricula .pingo') || {}).className, limite: Nuvem.estado().iaImagens.maxCount }));
confere(/v-atencao/.test(r.parecer) && r.ativos === 1 && r.baixados === 1 && r.alertas === 1 && !r.certidao && /v-atencao/.test(r.pingo) && r.limite === 3, 'uma leitura guardada no formato antigo continua abrindo, com veredito deduzido dos ônus', r);
ps = await analisar(pg, 'escaneada.pdf');
confere(ps.length === 1 && ps[0].tipo === 'parecer' && ps[0].imagens.length === 2, 'com limite de 3 imagens por pergunta, as páginas vão inteiras (uma imagem por página)', ps.map(x => [x.tipo, x.imagens && x.imagens.length]));
ps = await analisar(pg, 'longa.pdf');
r = await pg.evaluate(id => Nuvem.item(id).mat.paginas, ID);
confere(ps.filter(x => x.tipo === 'parte').map(x => x.imagens.length).sort().join('') === '23333' && ps[ps.length - 1].tipo === 'parecer' && ps[ps.length - 1].temAtos && r === '14 páginas', 'e a matrícula longa é lida em partes do tamanho que a conta aceita', { ps: ps.map(x => [x.tipo, x.paginas, x.imagens && x.imagens.length]), paginas: r });
await pg.browserContext().close();

// ---------- 6b. foto que não carrega: o arquivo pode ser negado a quem vê a página de fora, ou já ter sido apagado
pg = await abrir({ duble: true, semente: `window.__dubles.banco.set('fotos/im-${ID}', { itens: [{ id: 'ruimfoto00000001', em: 1 }, { id: 'boafoto000000002', em: 2 }], em: 2 });` });
await pg.waitForFunction(() => Nuvem.estado().pronto, { timeout: 15000 });
await pg.waitForFunction(() => { const i = document.querySelector('#fp-foto img'); return i && i.getAttribute('data-fid') === 'boafoto000000002' && i.naturalWidth > 0; }, { timeout: 15000 }).catch(() => {});
r = await pg.evaluate(() => { const i = document.querySelector('#fp-foto img'); return { midia: document.querySelector('#ficha-palco').dataset.midia, topo: i && i.getAttribute('data-fid'), carregou: !!i && i.naturalWidth > 0, setas: document.querySelectorAll('.fp-seta').length, aba: Ficha.estado().fotos.length }; });
confere(r.midia === 'foto' && r.topo === 'boafoto000000002' && r.carregou && r.setas === 0 && r.aba === 1, 'a foto que não carrega sai do topo do lote: fica a que carrega, sem setas, e só as boas contam', r);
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
r = await pg.evaluate(() => ({ midia: document.querySelector('#ficha-palco').dataset.midia, foto: !!document.querySelector('#fp-foto'), troca: !!document.querySelector('.fp-troca'), aba: Ficha.estado().fotos.length > 0, estado: document.querySelector('#ficha-palco').getAttribute('data-estado'), abas3d: getComputedStyle(document.querySelector('.fp-abas')).display !== 'none' }));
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
r = await pg.evaluate(() => { const rol = document.querySelector('#abas .abas-rol'), e = getComputedStyle(rol); return { rola: rol.scrollWidth > rol.clientWidth + 10, mais: rol.getAttribute('data-mais'), mascara: e.maskImage || e.webkitMaskImage || '' }; });
await clicar(pg, '#aba-resumo'); await espera(900);
const comeco = await pg.evaluate(() => document.querySelector('#abas .abas-rol').getAttribute('data-mais'));
confere(r.rola && r.mais === 'antes' && /gradient/.test(r.mascara) && comeco === 'depois', 'no celular as seis abas rolam de lado, e a barra some em degradê do lado em que há mais para ver', { ...r, comeco });
await clicar(pg, '#aba-plano'); await espera(700);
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
