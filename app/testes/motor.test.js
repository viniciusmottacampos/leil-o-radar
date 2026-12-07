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
console.log('ok');
