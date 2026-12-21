/* Confere o motor de contas com a base inteira.
   Uso: node app/testes/motor.test.js PASTA_DATA */
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const Motor = require('../src/motor.js');

const pasta = process.argv[2];
const ler = n => JSON.parse(fs.readFileSync(path.join(pasta, n), 'utf8'));
const meta = ler('meta.json'), ref = ler('referencias.json');
const imoveis = ler('imoveis.json').map(Motor.completar);
const ctx = Motor.contexto(meta, ref);
const prem = Object.assign({}, Motor.PADRAO);
const perto = (a, b, tol) => Math.abs(a - b) <= (tol || 0.01);

// 1. Conta refeita à mão, por outro caminho, para três imóveis.
function aMao(im) {
  const cidade = meta.cidades[im.c];
  const itbi = cidade === 'Rio de Janeiro' ? 0.03 : 0.02;
  const leilao = /^(Leilão|Licitação)/.test(meta.modalidades[im.m]) ? 0.05 : 0;
  const terreno = meta.grupos[im.g] === 'terreno';
  const reforma = terreno ? 0 : 400 * im.ar;
  const desocupacao = terreno ? 0 : 6000;
  return im.p + im.p * itbi + im.p * 0.02 + im.p * leilao + reforma + desocupacao;
}
for (const im of [imoveis[0], imoveis[1], imoveis[2], imoveis[4000], imoveis[8000]]) {
  const r = Motor.resumir(im, prem, ctx);
  assert(perto(r.total, aMao(im), 0.5), `total diferente no imóvel ${im.i}: ${r.total} x ${aMao(im)}`);
}

// 2. Propriedades que têm de valer para todos.
let semTetoInv = 0;
for (const im of imoveis) {
  const d = Motor.detalhar(im, prem, ctx);
  const s = d.noMinimo;
  assert(perto(s.total, s.lance + s.itbi + s.cartorio + s.leiloeiro + s.reforma + s.desocupacao + s.dividas, 0.01), 'soma do total ' + im.i);
  assert(d.resumo.nota >= 0 && d.resumo.nota <= 100, 'nota fora de 0 a 100 ' + im.i);
  if (d.tetoMorar > 0) assert(perto(Motor.simular(im, prem, ctx, d.tetoMorar).eco, 0, 0.5), 'teto para morar não zera a economia ' + im.i);
  if (d.tetoInvestir > 0) {
    const x = Motor.simular(im, prem, ctx, d.tetoInvestir);
    assert(perto(x.retorno, prem.margem / 100, 1e-6), `teto para investir não dá a margem ${im.i}: ${x.retorno}`);
  } else semTetoInv++;
  assert(d.tetoInvestir <= d.tetoMorar + 0.01, 'teto de investir acima do de morar ' + im.i);
  if (d.resumo.ecoPct <= 0) assert(d.resumo.nota <= 30, 'nota alta com preço acima da referência ' + im.i);
  if (d.aluguel) assert(d.aluguel.valor > 0, 'aluguel não positivo ' + im.i);
}

// 3. Mudar premissa muda o resultado no sentido certo.
const caro = Object.assign({}, prem, { reforma: 3 });
const im0 = imoveis.find(i => i.g === 0 && i.ar > 30);
assert(Motor.resumir(im0, caro, ctx).total > Motor.resumir(im0, prem, ctx).total, 'reforma pesada deveria encarecer');
assert(Motor.detalhar(im0, caro, ctx).tetoMorar < Motor.detalhar(im0, prem, ctx).tetoMorar, 'reforma pesada deveria baixar o teto');

// 5. Dívidas: a regra do anúncio (teto de 10% da avaliação), a do leilão e a de campanha.
{
  const venda = imoveis.find(i => !ctx.modLeiloeiro[i.m] && i.a > 100000), leilao = imoveis.find(i => ctx.modLeiloeiro[i.m] && i.a > 100000);
  const teto = venda.a * 0.10;
  let d = Motor.dividas(venda, ctx, { iptu: teto * 0.75, cond: teto * 1.5 });
  assert(d.regra === 'anuncio' && perto(d.teto, teto), 'regra e teto do anúncio');
  assert(perto(d.cond.comprador, teto) && perto(d.cond.caixa, teto * 0.5), 'condomínio: comprador até o teto, Caixa o resto');
  assert(perto(d.iptu.comprador, teto * 0.75) && d.iptu.caixa === 0, 'tributo menor que o teto fica com o comprador');
  assert(perto(d.comprador, teto * 1.75) && perto(d.piorCaso, 2 * teto), 'soma do comprador e pior caso');
  d = Motor.dividas(venda, ctx, { iptu: teto * 1.2, cond: 0 });
  assert(d.iptu.comprador === 0 && perto(d.iptu.caixa, teto * 1.2), 'tributo acima do teto: a Caixa paga tudo');
  d = Motor.dividas(leilao, ctx, { iptu: 50000, cond: 90000 });
  assert(d.regra === 'comprador' && d.comprador === 140000 && d.piorCaso === null, 'em leilão tudo fica com o comprador, sem teto');
  d = Motor.dividas(venda, ctx, { iptu: 50000, cond: 90000, regra: 'caixa' });
  assert(d.comprador === 0 && d.caixa === 140000 && d.piorCaso === 0, 'campanha: a Caixa paga tudo');
  assert(Motor.dividas(venda, ctx, {}).informado === false && Motor.dividas(venda, ctx, { iptu: 0 }).informado === true, 'sabe se a pessoa informou');
}

// 6. Financiamento refeito mês a mês, por outro caminho.
{
  for (const sistema of ['price', 'sac']) {
    const P = 240000, n = 360, f = Motor.financiar(P, 11, n, sistema), i = Math.pow(1.11, 1 / 12) - 1;
    let saldo = P, juros = 0;
    for (let k = 1; k <= n; k++) {
      const j = saldo * i, parcela = f.parcela(k);
      assert(parcela > j - 1e-6, sistema + ': parcela menor que os juros no mês ' + k);
      saldo -= parcela - j; juros += j;
      if (k === 1 || k === 37 || k === 200 || k === n) assert(perto(saldo, f.saldoApos(k), 0.01), `${sistema}: saldo depois de ${k} parcelas (${saldo} x ${f.saldoApos(k)})`);
    }
    assert(Math.abs(saldo) < 0.01, sistema + ': a dívida não zera no fim');
    if (sistema === 'price') assert(perto(f.primeira, f.ultima, 1e-6), 'price tem parcela fixa'); else assert(f.primeira > f.ultima, 'no sac a parcela cai');
  }
  assert(perto(Motor.tir([-100, 0, 0, 133.1]), 0.10, 1e-9), 'tir de um caso de livro');
  assert(Motor.tir([-100, -5]) === null && Motor.tir([10, 20]) === null, 'sem troca de sinal não há tir');
}

// 7. Viabilidade: à vista bate com a conta antiga; financiada fecha centavo por centavo; os tetos batem com a fórmula.
{
  const semMargem = [];
  for (const im of imoveis) {
    const antiga = Motor.simular(im, prem, ctx, im.p), v = Motor.viabilidade(im, prem, ctx, { cenario: 'revender' });
    assert(perto(v.lucro, antiga.lucro, 0.01) && perto(v.capital, antiga.investido, 0.01) && perto(v.roi, antiga.retorno, 1e-9), 'revenda à vista diferente da conta antiga ' + im.i);
    assert(perto(v.fluxo.reduce((a, b) => a + b, 0), v.lucro, 0.01), 'a soma do fluxo não dá o lucro ' + im.i);
    assert(perto(v.aquisicao, antiga.total, 0.01), 'gasto de compra diferente ' + im.i);
  }
  const amostra = imoveis.filter((_, k) => k % 37 === 0);
  for (const im of amostra) {
    const d = Motor.detalhar(im, prem, ctx);
    const tInv = Motor.tetoParaMeta(im, prem, ctx, { cenario: 'revender' }), tMor = Motor.tetoParaMeta(im, prem, ctx, { cenario: 'morar' });
    assert(perto(tInv, d.tetoInvestir, 1) && perto(tMor, d.tetoMorar, 1), `tetos pela bisseção diferentes da fórmula ${im.i}: ${tInv} x ${d.tetoInvestir}; ${tMor} x ${d.tetoMorar}`);
    // financiada
    const op = { cenario: 'revender', financiado: true, entradaPct: 20, jurosAA: 11, anosFin: 30, sistema: 'sac', meses: 10, dividas: 3000 };
    const v = Motor.viabilidade(im, prem, ctx, op);
    assert(perto(v.entrada, im.p * 0.2, 0.01) && perto(v.fin.valor, im.p * 0.8, 0.01), 'entrada e valor financiado ' + im.i);
    const gasto = im.p + v.itbi + v.cartorio + v.leiloeiro + 3000 + v.desocupacao + v.reforma + 10 * prem.custoMensal + v.juros;
    const antes = v.venda - v.corretagem - gasto;
    assert(perto(v.lucro + v.imposto, antes, 0.02), `lucro financiado não fecha ${im.i}: ${v.lucro + v.imposto} x ${antes}`);
    assert(perto(v.fluxo.reduce((a, b) => a + b, 0), v.lucro, 0.02) && v.fluxo.length === 11, 'fluxo financiado ' + im.i);
    assert(perto(v.capital, v.hoje + 10 * prem.custoMensal + v.parcelas, 0.01) && v.capital < Motor.viabilidade(im, prem, ctx, Object.assign({}, op, { financiado: false })).capital, 'financiar tem de pedir menos dinheiro próprio ' + im.i);
    if (v.tirMes != null && v.lucro > 0) assert(v.tirMes > 0, 'tir positiva quando há lucro ' + im.i);
    // aluguel
    const a = Motor.viabilidade(im, prem, ctx, { cenario: 'alugar' });
    if (a.aluguel > 0) {
      assert(perto(a.yieldOnCost, a.aluguel * 12 / (a.aquisicao + prem.mesesObra * prem.custoMensal), 1e-9), 'yield on cost ' + im.i);
      assert(perto(a.aluguelLiq, a.aluguel * (1 - (prem.vacancia + prem.admin) / 100), 0.01) && perto(a.capRate, a.aluguelLiq * 12 / im.vr, 1e-9), 'aluguel líquido e cap rate ' + im.i);
      if (a.paybackMeses) {
        const ac = k => a.fluxo.slice(0, k + 1).reduce((x, y) => x + y, 0);
        assert(ac(a.paybackMeses) >= -0.01 && ac(a.paybackMeses - 1) < 0, 'payback no mês errado ' + im.i);
      }
      const tAl = Motor.tetoParaMeta(im, prem, ctx, { cenario: 'alugar' });
      if (tAl > 1) assert(perto(Motor.viabilidade(im, prem, ctx, { cenario: 'alugar', lance: tAl }).yieldOnCost, prem.metaAluguel / 100, 1e-5), 'teto do aluguel não dá a meta ' + im.i);
    }
    // tabela de lances e sensibilidade
    const m = Motor.mapaDeLances(im, prem, ctx, { cenario: 'revender' });
    assert(m.linhas.length >= 2 && m.linhas.length <= 11 && m.linhas[0].lance === im.p, 'tabela de lances começa no mínimo ' + im.i);
    assert(m.linhas.every((l, k) => k === 0 || l.lance > m.linhas[k - 1].lance) && m.linhas.every(l => l.passa === (l.lance > m.teto + 0.5)), 'tabela de lances em ordem e com o teto marcado ' + im.i);
    if (m.teto > im.p) assert(m.linhas.some(l => l.noTeto), 'o teto aparece na tabela ' + im.i); else semMargem.push(im.i);
    const s = Motor.sensibilidade(im, prem, ctx, { cenario: 'revender' });
    assert(s.linhas.length === 3 && s.linhas.every(l => l.length === 3) && s.linhas[2][0].lucro > s.linhas[0][0].lucro && s.linhas[1][0].lucro >= s.linhas[1][2].lucro, 'sensibilidade no sentido certo ' + im.i);
    // morar
    const mo = Motor.viabilidade(im, prem, ctx, { cenario: 'morar', financiado: true });
    assert(perto(mo.capital, mo.hoje, 0.01) && mo.parcela1 > 0 && perto(mo.eco, im.vr - mo.aquisicao, 0.01), 'morar financiado ' + im.i);
  }
  console.log('viabilidade conferida em', amostra.length, 'imóveis; sem margem no mínimo:', semMargem.length);
}

// 4. Retrato da base.
const notas = imoveis.map(im => Motor.resumir(im, prem, ctx));
const faixa = n => n >= Motor.FORTE ? 'forte' : n >= Motor.BOA ? 'boa' : n >= Motor.RAZOAVEL ? 'razoável' : 'fraca';
const cont = {};
notas.forEach(r => { const f = r.ecoPct <= 0 ? 'acima da referência' : faixa(r.nota); cont[f] = (cont[f] || 0) + 1; });
const ord = notas.map(r => r.nota).sort((a, b) => a - b);
const q = p => ord[Math.floor(p * (ord.length - 1))];
const eco = notas.map(r => r.ecoPct).sort((a, b) => a - b);
const qe = p => (100 * eco[Math.floor(p * (eco.length - 1))]).toFixed(1) + '%';
console.log('imóveis', imoveis.length, cont);
console.log('nota  p10', q(.1), 'p25', q(.25), 'mediana', q(.5), 'p75', q(.75), 'p90', q(.9), 'p95', q(.95), 'máx', q(1));
console.log('desconto real  p10', qe(.1), 'p25', qe(.25), 'mediana', qe(.5), 'p75', qe(.75), 'p90', qe(.9));
console.log('sem teto para investir:', semTetoInv);
const voc = {};
imoveis.forEach(im => { const v = Motor.detalhar(im, prem, ctx).vocacao[0]; voc[v.titulo] = (voc[v.titulo] || 0) + 1; });
console.log('vocação principal', voc);
const ex = imoveis.map(im => ({ im, d: Motor.detalhar(im, prem, ctx) })).sort((a, b) => b.d.resumo.nota - a.d.resumo.nota).slice(0, 3);
for (const { im, d } of ex) console.log(im.i, meta.cidades[im.c], im.b, 'p', im.p, 'vr', im.vr, 'total', Math.round(d.noMinimo.total), 'nota', d.resumo.nota, 'eco', (100 * d.resumo.ecoPct).toFixed(1) + '%', 'tetoM', Math.round(d.tetoMorar), 'tetoI', Math.round(d.tetoInvestir), 'aluguel', Math.round(d.aluguel ? d.aluguel.valor : 0), d.aluguel && d.aluguel.metodo);
// 9. Com estudo de mercado: o valor de comparação, o aluguel e a temporada passam a ser os do estudo, a nota vira
//    a nota final (com a matrícula) e cada uso tem o seu teto de lance.
{
  const apto = imoveis.find(im => im.g === 0 && im.ar > 40 && im.ar < 90 && im.p > 60000 && im.p < 200000 && im.vr > im.p * 1.6 && !ctx.modLeiloeiro[im.m]);
  assert(apto, 'não achei apartamento para o ensaio do estudo');
  const antes = Motor.resumir(apto, prem, ctx), vr0 = apto.vr;
  assert(antes.final === null, 'sem estudo não há nota final');
  const valor = Math.round(apto.p * 1.8), mensal = Math.round(valor * 0.0065);
  const es = { em: Date.UTC(2026, 11, 20), nota: 51, grau: 'C', leitura: 'cautela', venda: { min: valor * 0.85, provavel: valor, max: valor * 1.15 }, aluguel: { min: mensal * 0.85, provavel: mensal, max: mensal * 1.15 },
    partes: { venda: 63, aluguel: 53, bairro: 42, mercado: 42, investimento: 49 }, temporada: { cabe: false, receita: 0, diaria: 0, ocupacao: 0 }, cond: 500, iptu: 600 };
  // com a nota dos agentes, ela é a nota do imóvel; a conta da ficha (as sete partes) fica em final.daConta
  const comAgentes = Object.assign(Object.create(apto), { es, vr: valor }), ra = Motor.resumir(comAgentes, prem, ctx);
  assert(ra.nota === 51 && ra.final.agentes === 51 && typeof ra.final.daConta === 'number' && !ra.final.provisoria, 'depois do estudo, a nota é a dos agentes');
  assert(Motor.resumir(comAgentes, prem, ctx, { mat: 'limpa' }).nota === 51 && Motor.resumir(comAgentes, prem, ctx, { mat: 'atencao' }).nota === 51 && Motor.resumir(comAgentes, prem, ctx, { mat: 'grave' }).nota === Motor.TRAVA_GRAVE,
    'com a nota dos agentes, só a pendência grave na matrícula mexe nela');
  // a conta da ficha, parte por parte (é a nota quando o estudo não traz a dos agentes)
  const im = Object.assign(Object.create(apto), { es: Object.assign({}, es, { nota: null }), vr: valor });
  const r = Motor.resumir(im, prem, ctx), d = Motor.detalhar(im, prem, ctx);
  assert(r.final && r.final.provisoria && r.final.itens.length === 7 && perto(r.final.pesos, 100), 'nota final com as sete partes e provisória sem a matrícula');
  assert(r.nota >= 0 && r.nota <= 100 && d.final.nota === r.nota && d.veredito.texto, 'nota final de 0 a 100, igual na ficha e na lista');
  // a mão: as sete partes pelos pesos
  const preco = Math.max(0, Math.min(1, r.ecoPct / 0.4)), renda = Math.max(0, Math.min(1, Motor.reformado(im, prem).aluguel * 12 / r.total / 0.09));
  const facil = antes.partes.facilidade, aMaoFinal = Math.round(35 * preco + 15 * renda + 15 * 0.42 + 10 * 0.63 + 5 * 0.42 + 15 * 0.5 + 5 * facil);
  assert(r.final.travas.length ? r.nota <= aMaoFinal : r.nota === aMaoFinal, `nota final refeita à mão: ${r.nota} x ${aMaoFinal}`);
  const limpa = Motor.resumir(im, prem, ctx, { mat: 'limpa' }), atencao = Motor.resumir(im, prem, ctx, { mat: 'atencao' }), grave = Motor.resumir(im, prem, ctx, { mat: 'grave' });
  assert(limpa.nota >= r.nota && !limpa.final.provisoria && atencao.nota === r.nota && !atencao.final.provisoria, 'matrícula limpa sobe a nota; "atenção" pesa o mesmo que não analisada');
  assert(grave.nota <= Motor.TRAVA_GRAVE && grave.final.travas.includes('matricula'), 'matrícula grave trava a nota final');
  assert(Motor.resumir(apto, prem, ctx, { mat: 'grave' }).nota <= Motor.TRAVA_GRAVE && Motor.resumir(apto, prem, ctx, { mat: 'limpa' }).nota === antes.nota, 'sem estudo, só a pendência grave mexe na nota');
  // valor de mercado acima do gasto total por pouco, ou abaixo: as travas de sempre
  const caro = Object.assign(Object.create(apto), { es: Object.assign({}, es, { nota: null, venda: { min: apto.p * 0.9, provavel: apto.p, max: apto.p * 1.1 } }), vr: apto.p });
  assert(Motor.resumir(caro, prem, ctx).nota <= Motor.TRAVA_ACIMA && Motor.detalhar(caro, prem, ctx).veredito.texto === 'Acima do valor de mercado', 'gasto acima do valor de mercado trava a nota');
  // aluguel e temporada do estudo
  const al = Motor.aluguel(im, ctx);
  assert(al.metodo === 'estudo' && al.valor === mensal && al.base.mes === 'dez/2026', 'o aluguel vem do estudo');
  assert(Motor.temporada(im, prem, ctx).nivel === 0, 'o estudo diz que temporada não cabe');
  const usos = Motor.usos(im, prem, ctx, {});
  assert(usos.map(u => u.chave).join() === 'revender,alugar,morar', 'usos de um apartamento sem temporada: ' + usos.map(u => u.chave));
  for (const u of usos) {
    assert(u.teto >= 0 && u.bate === (u.teto >= im.p), 'teto e "fecha pelo mínimo" coerentes em ' + u.chave);
    if (u.teto > 1) {
      const noTeto = Motor.viabilidade(im, prem, ctx, { cenario: u.chave, lance: u.teto }), acima = Motor.viabilidade(im, prem, ctx, { cenario: u.chave, lance: u.teto * 1.02 });
      if (u.chave === 'revender') assert(noTeto.roi >= prem.margem / 100 - 1e-4 && acima.roi < prem.margem / 100, 'teto de revender é o último lance que bate a margem');
      if (u.chave === 'alugar') assert(noTeto.yieldOnCost >= prem.metaAluguel / 100 - 1e-4 && acima.yieldOnCost < prem.metaAluguel / 100, 'teto de alugar é o último lance que bate a meta');
      if (u.chave === 'morar') assert(noTeto.aquisicao <= noTeto.valor + 1 && acima.aquisicao > noTeto.valor && noTeto.valor > valor, 'teto de morar é o último lance sem pagar mais do que vale (reformado)');
    }
  }
  const comTemporada = Object.assign(Object.create(apto), { es: Object.assign({}, es, { temporada: { cabe: true, receita: 0, diaria: 200, ocupacao: 50 } }), vr: valor });
  const tp = Motor.temporada(comTemporada, prem, ctx);
  assert(tp.nivel === 2 && tp.doEstudo && perto(tp.brutoMes, 3000) && Motor.usos(comTemporada, prem, ctx, {}).some(u => u.chave === 'temporada'), 'temporada do estudo: diária vezes ocupação');
  assert(apto.vr === vr0 && !apto.es, 'o ensaio não mexeu no imóvel da lista');
  // o veredito da matrícula
  assert(Motor.vereditoMatricula(null) === '' && Motor.vereditoMatricula({ confere: false, veredito: 'limpa' }) === '', 'sem análise, ou arquivo de outro imóvel: sem veredito');
  assert(Motor.vereditoMatricula({ veredito: 'limpa', onus: [{ situacao: 'ativo' }] }) === 'atencao' && Motor.vereditoMatricula({ veredito: 'limpa', onus: [{ situacao: 'cancelado' }], legivel: 'boa' }) === 'limpa' &&
    Motor.vereditoMatricula({ veredito: 'grave' }) === 'grave' && Motor.vereditoMatricula({ onus: [] }) === 'limpa', 'veredito da matrícula corrigido pelo que a leitura mostra');
  // o caso real de 20/12: apartamento de 56,75 m² em São Gonçalo, lance de R$ 80.223, estudo em R$ 145 mil e R$ 950 de aluguel
  const sg = imoveis.find(x => meta.cidades[x.c] === 'São Gonçalo' && x.g === 0 && !ctx.modLeiloeiro[x.m] && x.f);
  if (sg) {
    const real = Object.assign(Object.create(sg), { p: 80223.19, a: 208000, ar: 56.75, ap: 56.75, at: 0, vr: 145000,
      es: { em: Date.UTC(2026, 11, 21), nota: 51, venda: { min: 120000, provavel: 145000, max: 170000 }, aluguel: { min: 800, provavel: 950, max: 1100 }, partes: { venda: 63, aluguel: 53, bairro: 42, mercado: 42, investimento: 49 } } });
    const rr = Motor.resumir(real, prem, ctx), uu = Motor.usos(real, prem, ctx, {}), rf = Motor.reformado(real, prem);
    console.log('caso real reformado: venda', Math.round(rf.venda), 'ganho', Math.round(rf.ganho), 'aluguel', Math.round(rf.aluguel), 'custo da reforma', Math.round(rf.custo));
    // reforma leve de 56,75 m² custa R$ 22.700; 60% disso volta no preço (R$ 13.620), mais que metade da faixa (R$ 12.500); o aluguel sobe na mesma proporção
    assert(perto(rf.custo, 22700, 1) && perto(rf.ganho, 13620, 1) && perto(rf.venda, 158620, 1) && perto(rf.aluguel, 950 * 158620 / 145000, 1), 'reformado do caso real');
    const semReforma = Object.assign({}, prem, { reforma: 0 }), semValorizar = Object.assign({}, prem, { valorizaReforma: 0 }), pesada = Object.assign({}, prem, { reforma: 3 });
    assert(Motor.reformado(real, semReforma).ganho === 0 && Motor.reformado(real, semValorizar).ganho === 0 && Motor.reformado(sg, prem).ganho === 0, 'sem reforma, sem a premissa ou sem estudo: nada sobe');
    const rp = Motor.reformado(real, pesada);
    assert(rp.ganho <= 145000 * 0.35 + 1 && rp.ganho >= 25000 && rp.aluguel <= 950 * 1.35 + 1, 'reforma pesada sobe mais, até o teto de 35%');
    const rr0 = Motor.resumir(real, semValorizar, ctx);
    assert(rr.ecoPct > rr0.ecoPct && rr.final.daConta >= rr0.final.daConta, 'com a reforma valorizando, o desconto e a conta da ficha sobem');
    console.log('caso real: gasto', Math.round(rr.total), 'desconto real', (100 * rr.ecoPct).toFixed(1) + '%', 'nota', rr.nota, '(conta da ficha', rr.final.daConta + ')', '| tetos', uu.map(u => u.chave + ' ' + Math.round(u.teto) + (u.bate ? '' : ' (não fecha)')).join(', '));
    assert(perto(rr.total, 80223.19 * 1.04 + 400 * 56.75 + 6000, 1) && rr.nota === 51 && rr.final.daConta >= 55 && rr.final.daConta <= 80, 'caso real fora do esperado: ' + rr.nota + ' / ' + rr.final.daConta);
    // o que conferir: com estudo, a distância entre a avaliação da Caixa e o mercado entra no lugar dos avisos sobre a referência da lista
    const titulos = x => Motor.detalhar(x, prem, ctx).atencoes.map(t => t.titulo);
    assert(titulos(real).includes('Avaliação da Caixa 43% acima do mercado') && !titulos(real).some(t => /Sem imóveis parecidos|Metro quadrado bem acima/.test(t)), 'avisos do caso real: ' + titulos(real).join(' | '));
    const barato = Object.assign(Object.create(real), { a: 100000 }), justo = Object.assign(Object.create(real), { a: 150000 });
    assert(titulos(barato).includes('Avaliação da Caixa 31% abaixo do mercado') && !titulos(justo).some(t => /Avaliação da Caixa/.test(t)), 'avaliação abaixo do mercado avisa; perto do mercado, não');
    const semEstudo = Object.assign(Object.create(sg), { rl: 2 });
    assert(titulos(semEstudo).includes('Sem imóveis parecidos por perto na lista') && !titulos(semEstudo).some(t => /Avaliação da Caixa \d/.test(t)), 'sem estudo, os avisos são os de antes');
  }
}
console.log('ok');
