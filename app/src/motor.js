/* Motor de contas do Radar.
   Não usa a página: roda no navegador e nos testes (node).
   Tudo aqui é estimativa com premissas à vista. Quem usa pode mudar cada uma. */
(function (raiz) {
  'use strict';

  var PADRAO = Object.freeze({
    itbiOutras: 2,         // % nas cidades fora da tabela das referências (o mais comum; confirmar na prefeitura)
    cartorio: 2,           // % escritura e registro (estimativa)
    leiloeiro: 5,          // % só em leilão e licitação aberta
    reforma: 1,            // nível: 0 nenhuma, 1 leve, 2 média, 3 pesada
    desocupacao: 6000,     // R$ de provisão (0 = não considerar)
    dividas: 0,            // R$ de IPTU e condomínio que ficarem com o comprador
    meses: 8,              // meses até revender
    custoMensal: 450,      // R$ por mês parado (condomínio, IPTU, contas)
    corretagem: 5,         // % na revenda
    ir: 15,                // % de imposto sobre o ganho
    margem: 20,            // % de lucro líquido que o investidor quer
    cambio: 5.4,           // R$ por US$, para os números de temporada
    custoTemporada: 35     // % da receita de temporada que vai em custos
  });
  var REFORMA_M2 = [0, 400, 900, 1600];
  var REFORMA_NOME = ['Sem reforma', 'Reforma leve', 'Reforma média', 'Reforma pesada'];
  var FORTE = 85, BOA = 70, RAZOAVEL = 50;
  var PESOS = { preco: 50, confianca: 20, facilidade: 15, liquidez: 15 };
  var DESCONTO_CHEIO = 0.40; // desconto real (já com custos) que leva a nota de preço ao máximo

  function norm(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function limitar(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* O arquivo da lista deixa de fora os valores de sempre (zeros, a área repetida, a referência igual
     à avaliação). Aqui eles voltam, antes de qualquer conta. */
  var COMPLETAR = { ate: 0, rm: 0, rn: 0, mb: 0, nbb: 0, pg: 0, un: 0, v: 0, q: 0, cep: '', nb: 1, f: 0, d: 0, rl: 2 };
  function completar(im) {
    for (var k in COMPLETAR) if (im[k] === undefined) im[k] = COMPLETAR[k];
    if (!im.x) im.x = [];
    if (im.ap === undefined) im.ap = im.ar || 0;
    if (im.at === undefined) im.at = im.ar || 0;
    if (im.vr === undefined) im.vr = im.a;
    return im;
  }

  /* Junta os dados fixos (cidades, modalidades, referências) num só lugar.
     Cada cidade vira a chave "UF|CIDADE" (sem acento), a mesma das referências. */
  function contexto(meta, ref) {
    var ufs = meta.cidades_uf || [], ufPadrao = meta.uf && meta.uf.length === 2 && meta.uf !== 'BR' ? meta.uf : 'RJ';
    var cidadesN = meta.cidades.map(function (c, i) { return (ufs[i] || ufPadrao) + '|' + norm(c); });
    var comLeiloeiro = (ref.regras_caixa && ref.regras_caixa.modalidades_com_leiloeiro) || [];
    var tabItbi = (ref.itbi && ref.itbi.cidades) || {};
    return {
      meta: meta, ref: ref, cidadesN: cidadesN,
      itbiCid: cidadesN.map(function (k) { return tabItbi[k] ? tabItbi[k] : null; }),
      modLeiloeiro: meta.modalidades.map(function (m) { return comLeiloeiro.indexOf(m) >= 0; }),
      modFacil: meta.modalidades.map(function (m) {
        var n = norm(m);
        if (n.indexOf('VENDA DIRETA') === 0) return 1;
        if (n.indexOf('VENDA ONLINE') === 0) return 0.8;
        if (n.indexOf('LICITACAO') === 0) return 0.55;
        return 0.5;
      }),
      turCidades: new Set((ref.temporada.cidades_turisticas || []).map(norm)),
      turBairros: new Set((ref.temporada.bairros_turisticos_rio || []).map(norm))
    };
  }

  /* A alíquota de ITBI da cidade, quando ela está na tabela; senão, a premissa. */
  function itbiDe(im, prem, ctx) {
    var t = ctx.itbiCid[im.c];
    return t ? { v: t.v, fonte: t.fonte, tabela: true } : { v: prem.itbiOutras, fonte: '', tabela: false };
  }

  function taxasDe(im, prem, ctx) {
    var itbi = itbiDe(im, prem, ctx).v / 100;
    var cartorio = prem.cartorio / 100;
    var leiloeiro = ctx.modLeiloeiro[im.m] ? prem.leiloeiro / 100 : 0;
    return { itbi: itbi, cartorio: cartorio, leiloeiro: leiloeiro, soma: itbi + cartorio + leiloeiro };
  }

  function fixosDe(im, prem) {
    var terreno = im.g === 2;
    var reforma = terreno ? 0 : (REFORMA_M2[prem.reforma] || 0) * (im.ar || 0);
    var desocupacao = terreno ? 0 : prem.desocupacao;
    return { reforma: reforma, desocupacao: desocupacao, dividas: prem.dividas,
             soma: reforma + desocupacao + prem.dividas };
  }

  /* As quatro partes da nota, cada uma de 0 a 1. */
  function partesDaNota(im, ecoPct, ctx) {
    var preco = limitar(ecoPct / DESCONTO_CHEIO, 0, 1);

    // 0: parecidos no mesmo endereço; 1: na mesma rua; 2: só a avaliação da Caixa
    var conf = im.rl === 0 ? (im.rn >= 5 ? 1 : 0.9) : im.rl === 1 ? 0.8 : 0.45;
    conf *= im.pz <= 1 ? 1 : im.pz === 2 ? 0.9 : im.pz === 3 ? 0.75 : 0.6;
    if (im.a > 0 && im.rm > 0 && im.ar > 0 && Math.abs(im.a - im.rm * im.ar) / im.a > 0.35) conf *= 0.8;
    if (!(im.ar > 0)) conf *= 0.6;

    var facil = (ctx.modFacil[im.m] || 0.5) * (im.f ? 1 : 0.75);

    var liq = [1, 0.9, 0.5, 0.55][im.g] || 0.5;
    if (im.g <= 1) liq *= (im.q === 2 || im.q === 3) ? 1 : im.q === 1 ? 0.9 : im.q >= 4 ? 0.85 : 0.8;
    liq *= im.nb >= 20 ? 0.8 : im.nb >= 8 ? 0.9 : 1;

    return { preco: preco, confianca: conf, facilidade: facil, liquidez: liq };
  }

  function notaDe(partes, ecoPct) {
    var n = Math.round(PESOS.preco * partes.preco + PESOS.confianca * partes.confianca +
                       PESOS.facilidade * partes.facilidade + PESOS.liquidez * partes.liquidez);
    if (ecoPct <= 0) n = Math.min(n, 30);          // paga mais do que vale: nunca passa de fraca
    else if (ecoPct < 0.05) n = Math.min(n, 49);   // no limite
    return n;
  }

  /* Resumo rápido, usado na lista e no mapa (roda para todos os imóveis). */
  function resumir(im, prem, ctx) {
    var t = taxasDe(im, prem, ctx), f = fixosDe(im, prem);
    var total = im.p * (1 + t.soma) + f.soma;
    var eco = im.vr - total;
    var ecoPct = im.vr > 0 ? eco / im.vr : -1;
    var partes = partesDaNota(im, ecoPct, ctx);
    return { total: total, eco: eco, ecoPct: ecoPct, nota: notaDe(partes, ecoPct), partes: partes };
  }

  function veredito(nota, ecoPct) {
    if (ecoPct <= 0) return { texto: 'Acima do valor de referência', tom: 'risco' };
    if (nota >= FORTE) return { texto: 'Oportunidade forte', tom: 'farol' };
    if (nota >= BOA) return { texto: 'Boa oportunidade', tom: 'agua' };
    if (nota >= RAZOAVEL) return { texto: 'Razoável', tom: 'neutro' };
    return { texto: 'Fraca', tom: 'apagado' };
  }

  function aluguelDe(im, ctx) {
    if (im.g === 2 || !(im.vr > 0)) return null;
    var cid = ctx.cidadesN[im.c];
    var rent = ctx.ref.rentabilidade_aluguel_aa;
    var rendimento = rent.cidades[cid] || rent.padrao;
    var chave = cid + '|' + norm(im.b);
    var porBairro = ctx.ref.aluguel_m2.bairros[chave];
    var ticket = ctx.ref.ticket_aluguel[chave] || null;
    if (porBairro && im.g === 0 && im.ar > 0) {
      return { valor: im.ar * porBairro.v, metodo: 'bairro', base: porBairro, rendimento: rendimento, ticket: ticket };
    }
    return { valor: im.vr * rendimento.v / 100 / 12, metodo: 'rendimento', base: rendimento, rendimento: rendimento, ticket: ticket };
  }

  function temporadaDe(im, prem, ctx) {
    if (im.g > 1) return null;
    var cid = ctx.cidadesN[im.c];
    var dados = ctx.ref.temporada.cidades[cid];
    if (dados && cid === 'RJ|RIO DE JANEIRO' && ctx.turBairros.has(norm(im.b))) {
      var bruto = dados.receita_anual_usd * prem.cambio / 12;
      return { nivel: 2, diaria: dados.diaria_usd * prem.cambio, ocupacao: dados.ocupacao,
               brutoMes: bruto, liqMes: bruto * (1 - prem.custoTemporada / 100), base: dados };
    }
    if (ctx.turCidades.has(cid)) return { nivel: 1 };
    return { nivel: 0 };
  }

  /* Conta completa para um lance L. */
  function simular(im, prem, ctx, lance) {
    var t = taxasDe(im, prem, ctx), f = fixosDe(im, prem);
    var total = lance * (1 + t.soma) + f.soma;
    var carrego = prem.meses * prem.custoMensal;
    var investido = total + carrego;
    var vendaLiquida = im.vr * (1 - prem.corretagem / 100);
    var lucroBruto = vendaLiquida - investido;
    var imposto = lucroBruto > 0 ? lucroBruto * prem.ir / 100 : 0;
    var lucro = lucroBruto - imposto;
    return {
      lance: lance,
      itbi: lance * t.itbi, cartorio: lance * t.cartorio, leiloeiro: lance * t.leiloeiro,
      reforma: f.reforma, desocupacao: f.desocupacao, dividas: f.dividas,
      total: total, eco: im.vr - total, ecoPct: im.vr > 0 ? (im.vr - total) / im.vr : -1,
      carrego: carrego, investido: investido, vendaLiquida: vendaLiquida,
      imposto: imposto, lucro: lucro, retorno: investido > 0 ? lucro / investido : 0
    };
  }

  /* Tudo o que a ficha mostra. */
  function detalhar(im, prem, ctx) {
    var t = taxasDe(im, prem, ctx), f = fixosDe(im, prem);
    var r = resumir(im, prem, ctx);
    var noMinimo = simular(im, prem, ctx, im.p);
    var ir = prem.ir / 100, margem = prem.margem / 100;
    var carrego = prem.meses * prem.custoMensal;
    var vendaLiquida = im.vr * (1 - prem.corretagem / 100);

    // Até onde ir sem pagar mais do que vale (morar) e mantendo a margem (investir).
    var tetoMorar = Math.max(0, (im.vr - f.soma) / (1 + t.soma));
    var tetoInvestir = Math.max(0, (vendaLiquida * (1 - ir) / (1 - ir + margem) - f.soma - carrego) / (1 + t.soma));

    var aluguel = aluguelDe(im, ctx);
    if (aluguel) {
      aluguel.retorno = noMinimo.total > 0 ? aluguel.valor * 12 / noMinimo.total : 0;
      aluguel.anosParaPagar = aluguel.valor > 0 ? noMinimo.total / (aluguel.valor * 12) : 0;
    }
    var temporada = temporadaDe(im, prem, ctx);

    var cid = ctx.cidadesN[im.c];
    var mercado = ctx.ref.venda_m2.bairros[cid + '|' + norm(im.b)] || null;
    var mercadoCidade = ctx.ref.venda_m2.cidades[cid] || null;
    var valorizacao = (ctx.ref.valorizacao_12m && ctx.ref.valorizacao_12m.cidades[cid]) || null;

    return {
      resumo: r, veredito: veredito(r.nota, r.ecoPct), taxas: t, fixos: f, noMinimo: noMinimo,
      tetoMorar: tetoMorar, tetoInvestir: tetoInvestir,
      folgaMorar: tetoMorar - im.p, folgaInvestir: tetoInvestir - im.p,
      aluguel: aluguel, temporada: temporada, mercado: mercado, mercadoCidade: mercadoCidade, valorizacao: valorizacao,
      itbi: itbiDe(im, prem, ctx),
      temLeiloeiro: !!ctx.modLeiloeiro[im.m],
      vocacao: vocacaoDe(im, prem, noMinimo, aluguel, temporada),
      atencoes: atencoesDe(im, ctx)
    };
  }

  /* Para que o imóvel serve melhor. Devolve da mais forte para a mais fraca. */
  function vocacaoDe(im, prem, noMinimo, aluguel, temporada) {
    var lista = [];
    if (im.g === 2) {
      lista.push({ chave: 'construir', titulo: 'Construir', forca: noMinimo.ecoPct > 0.15 ? 2 : 1 });
      if (noMinimo.retorno >= prem.margem / 100) lista.push({ chave: 'revender', titulo: 'Revender', forca: 2 });
      return lista;
    }
    if (im.g === 3) {
      lista.push({ chave: 'renda', titulo: 'Renda comercial', forca: aluguel && aluguel.retorno >= 0.08 ? 2 : 1 });
      if (noMinimo.retorno >= prem.margem / 100) lista.push({ chave: 'revender', titulo: 'Revender', forca: 2 });
      return lista;
    }
    var media = aluguel ? aluguel.rendimento.v / 100 : 0.06;
    if (temporada && temporada.nivel === 2) lista.push({ chave: 'temporada', titulo: 'Temporada', forca: 3 });
    if (noMinimo.retorno >= prem.margem / 100) lista.push({ chave: 'revender', titulo: 'Revender', forca: noMinimo.retorno >= 2 * prem.margem / 100 ? 3 : 2 });
    if (aluguel) lista.push({ chave: 'alugar', titulo: 'Alugar por mês', forca: aluguel.retorno >= media * 1.5 ? 3 : aluguel.retorno >= media * 1.15 ? 2 : 1 });
    if (temporada && temporada.nivel === 1) lista.push({ chave: 'temporada', titulo: 'Temporada', forca: 1 });
    lista.push({ chave: 'morar', titulo: 'Morar', forca: noMinimo.ecoPct >= 0.2 ? 3 : noMinimo.ecoPct >= 0.08 ? 2 : noMinimo.ecoPct > 0 ? 1 : 0 });
    lista.sort(function (a, b) { return b.forca - a.forca; });
    return lista;
  }

  function atencoesDe(im, ctx) {
    var itens = [];
    var modalidade = ctx.meta.modalidades[im.m] || '';
    if (im.p > im.a && im.a > 0) itens.push({ tom: 'risco', titulo: 'Preço mínimo acima da avaliação',
      texto: 'Em leilão com duas datas, o valor da segunda costuma ser outro. Veja o edital.' });
    if (im.g !== 2) itens.push({ tom: 'atencao', titulo: 'Pode estar ocupado',
      texto: 'A lista da Caixa não informa. Se estiver, tirar o morador fica por sua conta. O anúncio diz.' });
    itens.push({ tom: 'atencao', titulo: 'IPTU e condomínio atrasados',
      texto: 'Quem paga depende do anúncio e do edital. Some o que ficar com você em “Dívidas”, nas premissas.' });
    if (im.pz >= 2) itens.push({ tom: 'atencao', titulo: 'Posição aproximada no mapa',
      texto: im.pz === 2 ? 'Achamos a rua, mas não o número.' : im.pz === 3 ? 'Só achamos o bairro. O ponto está no meio dele.' : 'Só achamos a cidade. O ponto está no centro dela.' });
    if (im.rl >= 2) itens.push({ tom: 'atencao', titulo: 'Sem imóveis parecidos por perto na lista',
      texto: 'O valor de referência é só a avaliação da Caixa. Compare com anúncios da região.' });
    if (im.mb > 0 && im.ar > 0 && im.vr / im.ar > 1.5 * im.mb) itens.push({ tom: 'atencao', titulo: 'Metro quadrado bem acima do bairro',
      texto: 'Está avaliado bem acima dos outros imóveis do bairro nesta lista. Pode ser padrão melhor ou avaliação alta.' });
    if (im.nb >= 8) itens.push({ tom: 'atencao', titulo: 'Há ' + im.nb + ' imóveis da Caixa neste endereço',
      texto: 'Muita oferta no mesmo lugar pesa na revenda e no aluguel.' });
    if (!(im.ar > 0)) itens.push({ tom: 'atencao', titulo: 'Área não informada',
      texto: 'Sem a área, a reforma e a comparação por metro quadrado ficam de fora.' });
    itens.push(im.f ? { tom: 'bom', titulo: 'Aceita financiamento', texto: 'Entrada e regras estão no anúncio.' }
                    : { tom: 'neutro', titulo: 'Só à vista', texto: 'A Caixa não financia este imóvel.' });
    itens.push({ tom: 'neutro', titulo: modalidade, texto: comoComprar(modalidade) });
    return itens;
  }

  function comoComprar(modalidade) {
    var n = norm(modalidade);
    if (n.indexOf('VENDA DIRETA') === 0) return 'Compra direta no site da Caixa: a primeira proposta leva. Sem comissão de leiloeiro.';
    if (n.indexOf('VENDA ONLINE') === 0) return 'Proposta no site da Caixa. Leva a maior quando o cronômetro zera. Sem comissão de leiloeiro.';
    if (n.indexOf('LICITACAO') === 0) return 'Disputa no site do leiloeiro indicado no edital. Paga 5% de comissão ao leiloeiro.';
    return 'Leilão no site do leiloeiro indicado no edital. Paga 5% de comissão ao leiloeiro.';
  }

  var Motor = {
    PADRAO: PADRAO, REFORMA_M2: REFORMA_M2, REFORMA_NOME: REFORMA_NOME, PESOS: PESOS,
    FORTE: FORTE, BOA: BOA, RAZOAVEL: RAZOAVEL, DESCONTO_CHEIO: DESCONTO_CHEIO,
    norm: norm, completar: completar, contexto: contexto, resumir: resumir, detalhar: detalhar, simular: simular, itbiDe: itbiDe,
    veredito: veredito, comoComprar: comoComprar
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Motor;
  else raiz.Motor = Motor;
})(typeof self !== 'undefined' ? self : this);
