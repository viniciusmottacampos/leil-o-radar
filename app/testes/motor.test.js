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
