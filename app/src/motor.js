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
    custoTemporada: 35,    // % da receita de temporada que vai em custos
    entrada: 20,           // % do lance pago na largada quando financia
    juros: 11,             // % ao ano do financiamento (sem TR, seguros e tarifas)
    anosFin: 30,           // prazo do financiamento, em anos
    price: 0,              // 0 = SAC (parcela cai), 1 = PRICE (parcela fixa)
    mesesObra: 3,          // meses até entrar o primeiro aluguel (desocupar e reformar)
    vacancia: 8,           // % do ano sem inquilino
    admin: 10,             // % do aluguel para a administradora
    horizonte: 10,         // anos da conta de aluguel
    valorizacao: 0,        // % ao ano de valorização do imóvel na conta de aluguel (0 = não conta)
    metaAluguel: 9,        // % ao ano que o investidor quer de aluguel sobre tudo o que gastou
    valorizaReforma: 1     // 1 = com estudo de mercado, a reforma posta na conta sobe o valor de venda e o aluguel; 0 = não
  });
  var REFORMA_M2 = [0, 400, 900, 1600];
  var REFORMA_NOME = ['Sem reforma', 'Reforma leve', 'Reforma média', 'Reforma pesada'];
  var FORTE = 85, BOA = 70, RAZOAVEL = 50;
  var PESOS = { preco: 50, confianca: 20, facilidade: 15, liquidez: 15 };
  var DESCONTO_CHEIO = 0.40; // desconto real (já com custos) que leva a nota de preço ao máximo
  /* A nota final, quando o imóvel tem estudo de mercado (im.es): preço frente ao valor de mercado, renda de aluguel,
     o lugar, a força da venda, o momento do mercado, a matrícula e a facilidade de comprar. */
  var PESOS_FINAL = { preco: 35, renda: 15, lugar: 15, venda: 10, mercado: 5, juridico: 15, facilidade: 5 };
  var TRAVA_ACIMA = 30, TRAVA_JUSTO = 49, TRAVA_GRAVE = 39;
  /* O imóvel depois da reforma. Os anúncios que o estudo achou misturam imóveis reformados e por reformar, e o valor
     provável é o do meio. Quem compra da Caixa e reforma vende (e aluga) mais perto do topo da faixa. O ganho é o maior
     de dois jeitos de medir, e nunca passa de um teto sobre o valor como está:
     - pela faixa do estudo: uma parte da distância entre o valor provável e o topo da faixa (PESO_FAIXA);
     - pelo custo: uma parte do que se gasta na reforma volta no preço (RECUPERA). */
  var PESO_FAIXA = [0, 0.5, 0.8, 1];
  var RECUPERA = [0, 0.6, 0.7, 0.8];
  var TETO_GANHO = [0, 0.15, 0.25, 0.35];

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

  /* Valor de venda e aluguel com a reforma pronta. Só com estudo de mercado (é ele que mostra a faixa de preço da
     região) e só para quem tem reforma na conta. Sem isso, devolve o valor como está. */
  function reformadoDe(im, prem) {
    var vr = im.vr > 0 ? im.vr : 0, es = im.es;
    var nivel = !prem || prem.valorizaReforma === 0 || im.g === 2 || !(im.ar > 0) ? 0 : limitar(Math.round(prem.reforma || 0), 0, 3);
    var r = { nivel: nivel, venda: vr, ganho: 0, ganhoPct: 0, aluguel: 0, ganhoAluguel: 0, comoEsta: vr, aluguelComoEsta: 0, custo: (REFORMA_M2[nivel] || 0) * (im.ar || 0) };
    var al = es && es.aluguel && es.aluguel.provavel > 0 ? es.aluguel : null;
    r.aluguel = r.aluguelComoEsta = al ? al.provavel : 0;
    if (!nivel || !vr || !es || !es.venda || !(es.venda.provavel > 0)) return r;
    var fx = es.venda, escala = vr / fx.provavel;                 // a pessoa pode ter mudado o valor: a faixa acompanha
    var pelaFaixa = Math.max(0, (fx.max - fx.provavel) * escala) * PESO_FAIXA[nivel];
    var peloCusto = r.custo * RECUPERA[nivel];
    r.ganho = Math.min(Math.max(pelaFaixa, peloCusto), vr * TETO_GANHO[nivel]);
    r.venda = vr + r.ganho; r.ganhoPct = r.ganho / vr;
    if (al) {
      var aFaixa = Math.max(0, al.max - al.provavel) * PESO_FAIXA[nivel];
      r.ganhoAluguel = Math.min(Math.max(aFaixa, al.provavel * r.ganhoPct), al.provavel * TETO_GANHO[nivel]);
      r.aluguel = al.provavel + r.ganhoAluguel;
    }
    return r;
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

  /* O que a matrícula analisada diz, numa palavra: 'limpa', 'atencao' ou 'grave'. Vazio se não há análise ou se o
     arquivo analisado era de outro imóvel. Não pode sair "limpa" com ônus ativo ou incerto, nem com leitura ruim. */
  function vereditoMatricula(m) {
    if (!m || m.confere === false) return '';
    var pesa = (m.onus || []).filter(function (o) { return o && o.situacao !== 'cancelado'; }).length;
    var v = m.veredito === 'limpa' || m.veredito === 'atencao' || m.veredito === 'grave' ? m.veredito : (pesa ? 'atencao' : 'limpa');
    if (v === 'limpa' && (pesa || m.legivel === 'ruim')) v = 'atencao';
    return v;
  }

  /* A nota final de um imóvel com estudo. Cada parte vai de 0 a 1; a que não existe (terreno não tem aluguel, parte do
     estudo que não saiu) fica de fora e o peso dela é repartido entre as outras. Matrícula ainda não analisada conta
     como meio caminho, e a nota fica provisória. */
  function notaFinal(im, prem, total, ecoPct, partes, mat) {
    var es = im.es || {}, P = es.partes || {};
    var de100 = function (v) { return typeof v === 'number' && isFinite(v) ? limitar(v / 100, 0, 1) : null; };
    var al = es.aluguel && es.aluguel.provavel > 0 && im.g !== 2 ? reformadoDe(im, prem).aluguel : 0;
    var itens = [
      { k: 'preco', v: limitar(ecoPct / DESCONTO_CHEIO, 0, 1) },
      { k: 'renda', v: al > 0 && total > 0 && prem.metaAluguel > 0 ? limitar(al * 12 / total / (prem.metaAluguel / 100), 0, 1) : null },
      { k: 'lugar', v: de100(P.bairro) },
      { k: 'venda', v: de100(P.venda) },
      { k: 'mercado', v: de100(P.mercado) },
      { k: 'juridico', v: mat === 'limpa' ? 1 : mat === 'grave' ? 0 : 0.5 },
      { k: 'facilidade', v: partes.facilidade }
    ];
    var soma = 0, pesos = 0;
    itens.forEach(function (x) { x.peso = PESOS_FINAL[x.k]; if (x.v === null) return; soma += x.v * x.peso; pesos += x.peso; });
    var n = pesos > 0 ? Math.round(soma / pesos * 100) : 0, travas = [];
    if (ecoPct <= 0) { n = Math.min(n, TRAVA_ACIMA); travas.push('acima'); }
    else if (ecoPct < 0.05) { n = Math.min(n, TRAVA_JUSTO); travas.push('justo'); }
    if (mat === 'grave') { n = Math.min(n, TRAVA_GRAVE); travas.push('matricula'); }
    return { nota: n, itens: itens, pesos: pesos, travas: travas, provisoria: !mat, mat: mat || '' };
  }

  /* Resumo rápido, usado na lista e no mapa (roda para todos os imóveis).
     extra.mat: o veredito da matrícula que a pessoa analisou ('limpa', 'atencao', 'grave' ou vazio). */
  function resumir(im, prem, ctx, extra) {
    var t = taxasDe(im, prem, ctx), f = fixosDe(im, prem);
    var total = im.p * (1 + t.soma) + f.soma, vp = reformadoDe(im, prem).venda;
    var eco = vp - total;
    var ecoPct = vp > 0 ? eco / vp : -1;
    var partes = partesDaNota(im, ecoPct, ctx), mat = (extra && extra.mat) || '';
    if (im.es && im.es.venda) {
      var nf = notaFinal(im, prem, total, ecoPct, partes, mat);
      // depois do estudo, a nota do imóvel é a que os agentes deram; a conta da ficha fica guardada em daConta.
      // A única coisa que mexe nela é pendência grave na matrícula, que trava a nota como sempre.
      var ag = typeof im.es.nota === 'number' && isFinite(im.es.nota) ? Math.round(limitar(im.es.nota, 0, 100)) : null;
      if (ag !== null) nf = { nota: mat === 'grave' ? Math.min(ag, TRAVA_GRAVE) : ag, agentes: ag, daConta: nf.nota, itens: nf.itens, pesos: nf.pesos,
        travas: mat === 'grave' ? ['matricula'] : [], provisoria: false, mat: mat };
      return { total: total, eco: eco, ecoPct: ecoPct, nota: nf.nota, partes: partes, final: nf, mat: mat };
    }
    var n = notaDe(partes, ecoPct);
    if (mat === 'grave') n = Math.min(n, TRAVA_GRAVE);   // pendência que pode travar a compra pesa mesmo sem estudo
    return { total: total, eco: eco, ecoPct: ecoPct, nota: n, partes: partes, final: null, mat: mat };
  }

  /* real: o valor de comparação veio do estudo de mercado, e não da lista da Caixa. */
  function veredito(nota, ecoPct, real) {
    if (ecoPct <= 0) return { texto: real ? 'Acima do valor de mercado' : 'Acima do valor de referência', tom: 'risco' };
    if (nota >= FORTE) return { texto: 'Oportunidade forte', tom: 'farol' };
    if (nota >= BOA) return { texto: 'Boa oportunidade', tom: 'agua' };
    if (nota >= RAZOAVEL) return { texto: 'Razoável', tom: 'neutro' };
    return { texto: 'Fraca', tom: 'apagado' };
  }

  function mesDoEstudo(es) {
    var d = es && es.em ? new Date(es.em) : null;
    return d && isFinite(d.getTime()) ? ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][d.getMonth()] + '/' + d.getFullYear() : '';
  }
  function aluguelDe(im, ctx, prem) {
    if (im.g === 2 || !(im.vr > 0)) return null;
    var cid = ctx.cidadesN[im.c];
    var rent = ctx.ref.rentabilidade_aluguel_aa;
    var rendimento = rent.cidades[cid] || rent.padrao;
    var chave = cid + '|' + norm(im.b);
    var porBairro = ctx.ref.aluguel_m2.bairros[chave];
    var ticket = ctx.ref.ticket_aluguel[chave] || null;
    // com estudo de mercado, vale o aluguel que os agentes acharam para um imóvel assim
    var doEstudo = im.es && im.es.aluguel;
    if (doEstudo && doEstudo.provavel > 0) {
      var rf = reformadoDe(im, prem);
      return { valor: rf.aluguel || doEstudo.provavel, comoEsta: doEstudo.provavel, reforma: rf.ganhoAluguel > 0 ? rf : null, metodo: 'estudo', faixa: doEstudo, base: { v: im.ar > 0 ? doEstudo.provavel / im.ar : 0, fonte: 'estudo de mercado', mes: mesDoEstudo(im.es) }, rendimento: rendimento, ticket: ticket };
    }
    if (porBairro && im.g === 0 && im.ar > 0) {
      return { valor: im.ar * porBairro.v, metodo: 'bairro', base: porBairro, rendimento: rendimento, ticket: ticket };
    }
    return { valor: im.vr * rendimento.v / 100 / 12, metodo: 'rendimento', base: rendimento, rendimento: rendimento, ticket: ticket };
  }

  function temporadaDe(im, prem, ctx) {
    if (im.g > 1) return null;
    // com estudo de mercado, vale o que os agentes levantaram: se cabe temporada ali e quanto rende
    var t = im.es && im.es.temporada;
    if (t) {
      var receita = t.receita > 0 ? t.receita : t.diaria > 0 && t.ocupacao > 0 ? t.diaria * 30 * t.ocupacao / 100 : 0;
      if (t.cabe && receita > 0) return { nivel: 2, diaria: t.diaria || 0, ocupacao: t.ocupacao || 0, brutoMes: receita, liqMes: receita * (1 - prem.custoTemporada / 100),
                                           base: { fonte: 'estudo de mercado', mes: mesDoEstudo(im.es) }, doEstudo: true };
      return { nivel: t.cabe ? 1 : 0, doEstudo: true };
    }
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
    var vp = reformadoDe(im, prem).venda, vendaLiquida = vp * (1 - prem.corretagem / 100);
    var lucroBruto = vendaLiquida - investido;
    var imposto = lucroBruto > 0 ? lucroBruto * prem.ir / 100 : 0;
    var lucro = lucroBruto - imposto;
    return {
      lance: lance,
      itbi: lance * t.itbi, cartorio: lance * t.cartorio, leiloeiro: lance * t.leiloeiro,
      reforma: f.reforma, desocupacao: f.desocupacao, dividas: f.dividas,
      total: total, eco: vp - total, ecoPct: vp > 0 ? (vp - total) / vp : -1,
      carrego: carrego, investido: investido, vendaLiquida: vendaLiquida,
      imposto: imposto, lucro: lucro, retorno: investido > 0 ? lucro / investido : 0
    };
  }

  /* Para cada uso que cabe no imóvel, a conta pelo preço mínimo (à vista) e até onde o lance pode ir batendo a meta
     daquele uso. base: o que a pessoa informou e vale para todos os usos (dívidas, venda esperada, aluguel esperado). */
  function usosDe(im, prem, ctx, base) {
    base = base || {};
    var lista = im.g === 2 ? ['revender'] : im.g === 3 ? ['revender', 'alugar'] : ['revender', 'alugar', 'temporada', 'morar'];
    var usos = [];
    lista.forEach(function (c) {
      if (c === 'temporada') { var tp = temporadaDe(im, prem, ctx); if (!(tp && tp.nivel === 2)) return; }
      var op = { cenario: c, lance: im.p, financiado: false, dividas: base.dividas, venda: base.venda, aluguel: c === 'alugar' ? base.aluguel : undefined };
      var v = viabilidade(im, prem, ctx, op), teto = tetoParaMeta(im, prem, ctx, op);
      if (c !== 'revender' && c !== 'morar' && !(v.aluguel > 0)) return;       // sem aluguel estimado não há conta de renda
      usos.push({ chave: c, teto: teto, bate: teto >= im.p, folga: im.p > 0 ? teto / im.p - 1 : 0, v: v });
    });
    return usos;
  }

  /* Tudo o que a ficha mostra. extra: o mesmo de resumir. */
  function detalhar(im, prem, ctx, extra) {
    var t = taxasDe(im, prem, ctx), f = fixosDe(im, prem);
    var r = resumir(im, prem, ctx, extra);
    var noMinimo = simular(im, prem, ctx, im.p);
    var ir = prem.ir / 100, margem = prem.margem / 100;
    var carrego = prem.meses * prem.custoMensal, reformado = reformadoDe(im, prem), vp = reformado.venda;
    var vendaLiquida = vp * (1 - prem.corretagem / 100);

    // Até onde ir sem pagar mais do que vale (morar) e mantendo a margem (investir).
    var tetoMorar = Math.max(0, (vp - f.soma) / (1 + t.soma));
    var tetoInvestir = Math.max(0, (vendaLiquida * (1 - ir) / (1 - ir + margem) - f.soma - carrego) / (1 + t.soma));

    var aluguel = aluguelDe(im, ctx, prem);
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
      resumo: r, veredito: veredito(r.nota, r.ecoPct, !!(im.es && im.es.venda)), final: r.final, taxas: t, fixos: f, noMinimo: noMinimo, reformado: reformado,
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
    var tudoComVoce = regraDeDividas(im, ctx) === 'comprador', pctTeto = ((ctx.ref.regras_caixa || {}).despesas || {}).teto_pct || 10;
    itens.push({ tom: 'atencao', aba: 'dividas', titulo: im.g === 2 ? 'IPTU atrasado' : 'IPTU e condomínio atrasados',
      texto: tudoComVoce ? 'Neste tipo de venda, o que estiver atrasado fica com você, sem teto. Levante os valores antes do lance.'
        : im.g === 2 ? 'Nesta modalidade, costuma ficar com você se for menor que ' + pctTeto + '% da avaliação. Acima disso, a Caixa paga. O anúncio confirma.'
        : 'Nesta modalidade, o condomínio costuma ficar com você até ' + pctTeto + '% da avaliação, e a Caixa paga o resto. O anúncio confirma.' });
    if (im.pz >= 2) itens.push({ tom: 'atencao', titulo: 'Posição aproximada no mapa', aba: 'fotos', rotulo: 'Marcar a posição certa',
      texto: im.pz === 2 ? 'Achamos a rua, mas não o número: o ponto pode estar longe do imóvel.' : im.pz === 3 ? 'Só achamos o bairro. O ponto está no meio dele.' : 'Só achamos a cidade. O ponto está no centro dela.' });
    /* Com estudo, o valor de referência é o do mercado: os dois avisos sobre a referência da lista dão lugar à distância entre a avaliação da Caixa e o estudo. */
    var doEstudo = im.es && im.es.venda && im.es.venda.provavel > 0 ? im.es.venda.provavel : 0;
    if (doEstudo && im.a > 0) {
      var dist = im.a / doEstudo - 1, distTxt = Math.round(Math.abs(dist) * 100) + '%';
      if (dist >= 0.15) itens.push({ tom: 'atencao', aba: 'mercado', rotulo: 'Ver o estudo', titulo: 'Avaliação da Caixa ' + distTxt + ' acima do mercado',
        texto: 'O desconto do anúncio é calculado sobre a avaliação. A conta aqui usa o valor do estudo.' });
      else if (dist <= -0.15) itens.push({ tom: 'bom', aba: 'mercado', rotulo: 'Ver o estudo', titulo: 'Avaliação da Caixa ' + distTxt + ' abaixo do mercado',
        texto: 'Os anúncios parecidos pedem mais do que a Caixa avaliou. A conta aqui usa o valor do estudo.' });
    }
    if (!doEstudo && im.rl >= 2) itens.push({ tom: 'atencao', titulo: 'Sem imóveis parecidos por perto na lista',
      texto: 'O valor de referência é só a avaliação da Caixa. Compare com anúncios da região.' });
    if (!doEstudo && im.mb > 0 && im.ar > 0 && im.vr / im.ar > 1.5 * im.mb) itens.push({ tom: 'atencao', titulo: 'Metro quadrado bem acima do bairro',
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


  /* ---------- dívidas: quem paga o quê
     'comprador': tudo fica com quem compra (leilão).
     'anuncio': o texto que a Caixa põe nos anúncios de venda online e compra direta: condomínio até o teto fica
                com o comprador e a Caixa paga o resto; tributos ficam com o comprador se forem menores que o teto,
                e a Caixa paga tudo se passarem dele.
     'caixa': campanha em que a Caixa paga tudo. */
  var REGRAS_DIVIDA = ['anuncio', 'comprador', 'caixa'];
  function regraDeDividas(im, ctx) { return ctx.modLeiloeiro[im.m] ? 'comprador' : 'anuncio'; }
  function dividasDe(im, ctx, d) {
    d = d || {};
    var padrao = regraDeDividas(im, ctx);
    var regra = REGRAS_DIVIDA.indexOf(d.regra) >= 0 ? d.regra : padrao;
    var desp = (ctx.ref.regras_caixa && ctx.ref.regras_caixa.despesas) || {};
    var tetoPct = d.pct > 0 ? +d.pct : desp.teto_pct > 0 ? desp.teto_pct : 10;
    var teto = im.a > 0 ? im.a * tetoPct / 100 : 0;
    var iptu = Math.max(0, +d.iptu || 0), cond = Math.max(0, +d.cond || 0);
    // O anúncio de cada imóvel diz quem paga cada despesa (ri: IPTU e taxas; rc: condomínio). Quando a pessoa trouxe
    // o anúncio, vale o que está escrito nele; sem isso, vale a regra escolhida (ou a que é costume na modalidade).
    var MODO = { anuncio: 'limite', comprador: 'comprador', caixa: 'caixa' }, VALE = { limite: 1, comprador: 1, caixa: 1 };
    var doAnuncio = !!(VALE[d.ri] || VALE[d.rc]), rI = VALE[d.ri] ? d.ri : MODO[regra], rC = VALE[d.rc] ? d.rc : MODO[regra];
    if (doAnuncio) regra = rI !== rC ? 'misto' : rI === 'limite' ? 'anuncio' : rI;
    var cI = rI === 'caixa' ? 0 : rI === 'limite' && teto > 0 ? (iptu < teto ? iptu : 0) : iptu;
    var cC = rC === 'caixa' ? 0 : rC === 'limite' && teto > 0 ? Math.min(cond, teto) : cond;
    var pior = function (r) { return r === 'caixa' ? 0 : r === 'limite' && teto > 0 ? teto : null; }, pI = pior(rI), pC = pior(rC);
    return {
      regra: regra, padrao: padrao, doAnuncio: doAnuncio, teto: teto, tetoPct: tetoPct,
      informado: d.iptu != null || d.cond != null,
      iptu: { total: iptu, comprador: cI, caixa: iptu - cI, regra: rI },
      cond: { total: cond, comprador: cC, caixa: cond - cC, regra: rC },
      comprador: cI + cC, caixa: iptu + cond - cI - cC,
      piorCaso: pI === null || pC === null ? null : pI + pC
    };
  }

  /* ---------- financiamento: SAC (parcela cai) ou PRICE (parcela fixa). Sem TR, seguros e tarifas. */
  function financiar(valor, jurosAA, meses, sistema) {
    var P = Math.max(0, valor || 0), n = Math.max(1, Math.round(meses || 1)), i = Math.pow(1 + (jurosAA || 0) / 100, 1 / 12) - 1;
    var price = sistema === 'price';
    var pmt = i > 0 ? P * i / (1 - Math.pow(1 + i, -n)) : P / n, am = P / n;
    function saldoApos(k) {                       // quanto ainda se deve depois de k parcelas pagas
      k = limitar(Math.round(k), 0, n);
      if (!price) return P - am * k;
      if (!(i > 0)) return P - pmt * k;
      var f = Math.pow(1 + i, k);
      return Math.max(0, P * f - pmt * (f - 1) / i);
    }
    function parcela(k) {                         // a parcela de número k (1 é a primeira)
      if (k < 1 || k > n || !(P > 0)) return 0;
      return price ? pmt : am + saldoApos(k - 1) * i;
    }
    return { valor: P, meses: n, taxaMes: i, jurosAA: jurosAA || 0, sistema: price ? 'price' : 'sac',
             parcela: parcela, saldoApos: saldoApos, primeira: parcela(1), ultima: parcela(n) };
  }

  /* Taxa interna de retorno por período (aqui, por mês). null quando o dinheiro só sai ou só entra. */
  function tir(fluxos) {
    var pos = false, neg = false, k;
    for (k = 0; k < fluxos.length; k++) { if (fluxos[k] > 0) pos = true; else if (fluxos[k] < 0) neg = true; }
    if (!pos || !neg) return null;
    function vpl(r) { var s = 0, f = 1; for (var j = 0; j < fluxos.length; j++) { s += fluxos[j] / f; f *= 1 + r; } return s; }
    var a = -0.9, b = 0.5, fa = vpl(a), fb = vpl(b), n = 0;
    while (fa * fb > 0 && n++ < 24) { b *= 2; fb = vpl(b); }
    if (!(fa * fb <= 0)) return null;
    for (n = 0; n < 90; n++) { var m = (a + b) / 2, fm = vpl(m); if (fa * fm <= 0) { b = m; fb = fm; } else { a = m; fa = fm; } }
    return (a + b) / 2;
  }
  function aoAno(taxaMes) { return taxaMes == null || !(taxaMes > -1) ? null : Math.pow(1 + taxaMes, 12) - 1; }

  /* ---------- viabilidade, mês a mês
     op: { lance, cenario, financiado, dividas, venda, meses, aluguel, entradaPct, jurosAA, anosFin, sistema }.
     O que faltar em op vem das premissas. Cenários: revender, alugar, temporada e morar. */
  var CENARIOS = ['revender', 'alugar', 'temporada', 'morar'];
  function viabilidade(im, prem, ctx, op) {
    op = op || {};
    var t = taxasDe(im, prem, ctx), f = fixosDe(im, prem), k, rf = reformadoDe(im, prem), vp = rf.venda;
    var cen = CENARIOS.indexOf(op.cenario) >= 0 ? op.cenario : 'revender';
    var lance = op.lance > 0 ? op.lance : im.p;
    var dividas = op.dividas != null ? Math.max(0, +op.dividas || 0) : f.dividas;
    var itbi = lance * t.itbi, cartorio = lance * t.cartorio, leiloeiro = lance * t.leiloeiro;
    var aquisicao = lance + itbi + cartorio + leiloeiro + dividas + f.desocupacao + f.reforma;
    var fin = null, entrada = lance;
    if (op.financiado) {
      var ePct = limitar(op.entradaPct != null ? +op.entradaPct : prem.entrada, 0, 100);
      entrada = lance * ePct / 100;
      fin = financiar(lance - entrada, op.jurosAA != null ? +op.jurosAA : prem.juros,
                      (op.anosFin != null ? +op.anosFin : prem.anosFin) * 12, op.sistema || (prem.price ? 'price' : 'sac'));
      fin.entrada = entrada; fin.entradaPct = ePct;
    }
    var hoje = entrada + itbi + cartorio + leiloeiro + dividas + f.desocupacao + f.reforma;   // o que sai do bolso na largada
    var parc = function (j) { return fin ? fin.parcela(j) : 0; };
    var r = { cenario: cen, lance: lance, itbi: itbi, cartorio: cartorio, leiloeiro: leiloeiro, dividas: dividas,
              desocupacao: f.desocupacao, reforma: f.reforma, aquisicao: aquisicao, entrada: entrada, hoje: hoje, fin: fin,
              eco: vp - aquisicao, ecoPct: vp > 0 ? (vp - aquisicao) / vp : -1, valor: vp, reformado: rf };
    var fluxo = [-hoje], carrego = 0, parcelas = 0, custoBase = lance + itbi + cartorio + leiloeiro + dividas + f.desocupacao + f.reforma;

    if (cen === 'morar') {
      var al0 = aluguelDe(im, ctx, prem);
      r.capital = hoje; r.fluxo = fluxo; r.parcela1 = parc(1); r.aluguelParecido = al0 ? al0.valor : 0;
      return r;
    }

    if (cen === 'revender') {
      var N = Math.max(1, Math.round(op.meses != null ? +op.meses : prem.meses));
      var venda = op.venda > 0 ? +op.venda : vp;
      for (k = 1; k <= N; k++) { carrego += prem.custoMensal; parcelas += parc(k); fluxo.push(-(prem.custoMensal + parc(k))); }
      var corretagem = venda * prem.corretagem / 100, saldo = fin ? fin.saldoApos(N) : 0;
      var capital = hoje + carrego + parcelas;
      var antes = venda - corretagem - saldo - capital;
      var imposto = antes > 0 ? antes * prem.ir / 100 : 0;
      fluxo[N] += venda - corretagem - saldo - imposto;
      r.meses = N; r.venda = venda; r.corretagem = corretagem; r.saldo = saldo; r.carrego = carrego; r.parcelas = parcelas;
      r.juros = fin ? parcelas - (fin.valor - saldo) : 0;
      r.capital = capital; r.imposto = imposto; r.lucro = antes - imposto;
      r.roi = capital > 0 ? r.lucro / capital : 0;
      r.roiAA = r.roi > -1 ? Math.pow(1 + r.roi, 12 / N) - 1 : -1;
      r.tirMes = tir(fluxo); r.tirAA = aoAno(r.tirMes);
      r.fluxo = fluxo;
      return r;
    }

    // alugar por mês ou por temporada
    var obra = Math.max(0, Math.round(op.mesesObra != null ? +op.mesesObra : prem.mesesObra));
    var anos = Math.max(1, Math.round(op.anos != null ? +op.anos : prem.horizonte)), H = anos * 12;
    var bruto, liq;
    if (cen === 'temporada') {
      var tp = temporadaDe(im, prem, ctx);
      bruto = op.aluguel > 0 ? +op.aluguel : (tp && tp.nivel === 2 ? tp.brutoMes : 0);
      liq = bruto * (1 - prem.custoTemporada / 100);
    } else {
      var al = aluguelDe(im, ctx, prem);
      bruto = op.aluguel > 0 ? +op.aluguel : (al ? al.valor : 0);
      liq = bruto * (1 - (prem.vacancia + prem.admin) / 100);
    }
    var acumulado = -hoje, payback = null;
    for (k = 1; k <= H; k++) {
      var v = (k <= obra ? -prem.custoMensal : liq) - parc(k);
      if (k <= obra) { carrego += prem.custoMensal; parcelas += parc(k); }
      fluxo.push(v);
      acumulado += v;
      if (payback === null && acumulado >= 0) payback = k;
    }
    var valorFinal = vp * Math.pow(1 + prem.valorizacao / 100, anos);
    var corretF = valorFinal * prem.corretagem / 100, saldoF = fin ? fin.saldoApos(H) : 0;
    var ganho = valorFinal - corretF - custoBase;
    var irF = ganho > 0 ? ganho * prem.ir / 100 : 0;
    var comVenda = fluxo.slice();
    comVenda[H] += valorFinal - corretF - saldoF - irF;
    r.mesesObra = obra; r.anos = anos; r.aluguel = bruto; r.aluguelLiq = liq;
    r.investimento = aquisicao + obra * prem.custoMensal;          // o imóvel pronto para alugar, pagando à vista ou não
    r.capital = hoje + carrego + parcelas;                          // o seu dinheiro até o primeiro aluguel
    r.carrego = carrego;
    r.parcelaInicial = parc(obra + 1);
    r.sobraMes = liq - r.parcelaInicial;
    r.yieldOnCost = r.investimento > 0 ? bruto * 12 / r.investimento : 0;
    r.capRate = vp > 0 ? liq * 12 / vp : 0;
    r.paybackMeses = payback;
    r.valorFinal = valorFinal;
    r.tirMes = tir(comVenda); r.tirAA = aoAno(r.tirMes);
    r.lucro = comVenda.reduce(function (a, b) { return a + b; }, 0);
    r.fluxo = fluxo;
    return r;
  }

  /* O maior lance em que o cenário ainda bate a meta: gastar até o valor de referência (morar),
     sobrar a margem na revenda, ou render o aluguel desejado sobre tudo o que foi gasto. */
  function tetoParaMeta(im, prem, ctx, op) {
    op = op || {};
    var cen = CENARIOS.indexOf(op.cenario) >= 0 ? op.cenario : 'revender';
    function serve(L) {
      var o = {}; for (var k in op) o[k] = op[k]; o.lance = L;
      var v = viabilidade(im, prem, ctx, o);
      if (cen === 'morar') return v.aquisicao <= v.valor;
      if (cen === 'revender') return v.roi >= prem.margem / 100;
      return v.aluguel > 0 && v.yieldOnCost >= prem.metaAluguel / 100;
    }
    var a = 1, b = Math.max(reformadoDe(im, prem).venda, im.vr, im.a, im.p, 1) * 2;
    if (!serve(a)) return 0;
    if (serve(b)) return b;
    for (var n = 0; n < 60; n++) { var m = (a + b) / 2; if (serve(m)) a = m; else b = m; }
    return a;
  }

  /* Revenda vista de nove jeitos: vendendo 10% abaixo, no valor ou 10% acima, em três prazos. */
  function sensibilidade(im, prem, ctx, op) {
    op = op || {};
    var N = Math.max(1, Math.round(op.meses != null ? +op.meses : prem.meses)), base = op.venda > 0 ? +op.venda : reformadoDe(im, prem).venda;
    var prazos = [Math.max(1, Math.round(N / 2)), N, Math.max(N + 1, Math.round(N * 1.5))];
    var vendas = [-0.1, 0, 0.1];
    return {
      prazos: prazos, vendas: vendas,
      linhas: vendas.map(function (dv) {
        return prazos.map(function (m) {
          var o = {}; for (var k in op) o[k] = op[k];
          o.cenario = 'revender'; o.meses = m; o.venda = base * (1 + dv);
          var v = viabilidade(im, prem, ctx, o);
          return { lucro: v.lucro, roi: v.roi, venda: v.venda, meses: m };
        });
      })
    };
  }

  /* Tabela para a hora da disputa: do preço mínimo até um pouco além do teto, quanto sobra em cada lance. */
  function mapaDeLances(im, prem, ctx, op) {
    op = op || {};
    var teto = tetoParaMeta(im, prem, ctx, op), topo = Math.max(im.p * 1.02, teto * 1.12, im.p + 1000);
    var bruto = (topo - im.p) / 7, casas = Math.pow(10, Math.max(2, Math.floor(Math.log(bruto) / Math.LN10)));
    var passo = Math.max(500, Math.ceil(bruto / casas) * casas);
    var lances = [im.p], L = Math.ceil((im.p + 1) / passo) * passo;
    while (lances.length < 9 && L <= topo + passo) { lances.push(L); L += passo; }
    if (teto > im.p) lances.push(teto);
    lances.sort(function (a, b) { return a - b; });
    lances = lances.filter(function (v, i) { return i === 0 || v - lances[i - 1] > passo * 0.2 || v === teto; });
    return {
      teto: teto, passo: passo,
      linhas: lances.map(function (v) {
        var o = {}; for (var k in op) o[k] = op[k]; o.lance = v;
        var x = viabilidade(im, prem, ctx, o);
        return { lance: v, total: x.aquisicao, lucro: x.lucro, roi: x.roi, yieldOnCost: x.yieldOnCost, eco: x.eco,
                 noTeto: v === teto, passa: v > teto + 0.5 };
      })
    };
  }

  var Motor = {
    PADRAO: PADRAO, REFORMA_M2: REFORMA_M2, REFORMA_NOME: REFORMA_NOME, PESOS: PESOS,
    FORTE: FORTE, BOA: BOA, RAZOAVEL: RAZOAVEL, DESCONTO_CHEIO: DESCONTO_CHEIO,
    PESOS_FINAL: PESOS_FINAL, TRAVA_ACIMA: TRAVA_ACIMA, TRAVA_JUSTO: TRAVA_JUSTO, TRAVA_GRAVE: TRAVA_GRAVE,
    vereditoMatricula: vereditoMatricula, notaFinal: notaFinal, usos: usosDe,
    norm: norm, completar: completar, contexto: contexto, resumir: resumir, detalhar: detalhar, simular: simular, itbiDe: itbiDe,
    veredito: veredito, comoComprar: comoComprar,
    REGRAS_DIVIDA: REGRAS_DIVIDA, CENARIOS: CENARIOS, regraDeDividas: regraDeDividas, dividas: dividasDe, financiar: financiar, tir: tir, aoAno: aoAno,
    viabilidade: viabilidade, tetoParaMeta: tetoParaMeta, sensibilidade: sensibilidade, mapaDeLances: mapaDeLances,
    aluguel: aluguelDe, temporada: temporadaDe, reformado: reformadoDe, PESO_FAIXA: PESO_FAIXA, RECUPERA: RECUPERA, TETO_GANHO: TETO_GANHO
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Motor;
  else raiz.Motor = Motor;
})(typeof self !== 'undefined' ? self : this);
