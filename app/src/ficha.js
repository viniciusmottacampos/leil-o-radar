/* A ficha do imóvel, tratada como um lote de leilão.
   Em cima, o lote em preto: a imagem (fotos ou a maquete 3D), o lance mínimo, o desconto, a conta em três números,
   a etapa da venda na Caixa e a regra de quem leva. Embaixo, cinco abas: Resumo, Viabilidade, Dívidas, Fotos e Meu plano.
   O app.js abre e fecha a ficha; aqui ela é desenhada e responde aos toques. */
(function () {
  'use strict';
  var d = document;
  if (!window.Radar || !window.Motor) return;
  var I = null, E = null, f = null, Nuvem = window.Nuvem;
  function $(s, el) { return (el || d).querySelector(s); }
  function $$(s, el) { return [].slice.call((el || d).querySelectorAll(s)); }

  var ABAS = [['resumo', 'Resumo'], ['viabilidade', 'Viabilidade'], ['dividas', 'Dívidas'], ['fotos', 'Fotos'], ['plano', 'Meu plano']];
  var TRILHA = [['LEILAO', 'Leilão'], ['LICITACAO', 'Licitação'], ['VENDA ONLINE', 'Venda online'], ['VENDA DIRETA', 'Compra direta']];
  var REGRA_MODO = [
    'Disputa no site do leiloeiro, na data do edital. Leva o maior lance. Você paga 5% de comissão ao leiloeiro, e o IPTU e o condomínio atrasados ficam com você.',
    'Disputa no site do leiloeiro indicado no edital. Leva a maior proposta. Você paga 5% de comissão ao leiloeiro.',
    'Proposta no site da Caixa até o cronômetro do anúncio zerar. Leva a maior. Proposta nos últimos 5 minutos soma mais 5. Sem comissão de leiloeiro.',
    'A primeira proposta igual ou acima do mínimo leva. Sem disputa e sem comissão de leiloeiro. A entrada é de pelo menos 5%, em 2 dias úteis.'
  ];
  var CHAMADA = ['Ver o edital na Caixa', 'Ver o edital na Caixa', 'Fazer proposta na Caixa', 'Fazer proposta na Caixa'];
  var NOME_CEN = { revender: 'Revender', alugar: 'Alugar', temporada: 'Temporada', morar: 'Morar' };
  var NOME_REGRA = { anuncio: 'Regra do anúncio', comprador: 'Tudo com você', caixa: 'A Caixa paga' };

  var ETAPAS = [
    { k: 'olho', nome: 'De olho', frase: 'Chamou a atenção. Falta olhar a fundo.' },
    { k: 'analise', nome: 'Analisando', frase: 'Lendo matrícula e regras, levantando dívidas.' },
    { k: 'lance', nome: 'Lance dado', frase: 'Proposta feita ou lance registrado.' },
    { k: 'arrematei', nome: 'Arrematei', frase: 'Venci. Falta pagar e assinar.' },
    { k: 'posse', nome: 'Papelada e posse', frase: 'ITBI, registro e desocupação.' },
    { k: 'reforma', nome: 'Reforma', frase: 'Obra em andamento.' },
    { k: 'fim', nome: 'Vendido ou alugado', frase: 'Operação fechada.' },
    { k: 'desisti', nome: 'Desisti', frase: 'Fica guardado, fora do quadro.', arquivo: true }
  ];
  var CONFERIR = [
    ['regras', 'Li as regras da venda e o edital'], ['matricula', 'Li a matrícula inteira'], ['iptu', 'Sei quanto deve de IPTU'],
    ['cond', 'Sei quanto deve de condomínio'], ['ocupacao', 'Sei se está ocupado'], ['rua', 'Vi a rua e o imóvel por fora'],
    ['credito', 'Tenho o dinheiro ou o crédito aprovado'], ['teto', 'Defini até onde vou no lance']
  ];
  var DEPOIS = [
    ['pago', 'Paguei a entrada ou o boleto'], ['contrato', 'Assinei o contrato ou a escritura'], ['itbi', 'Paguei o ITBI'],
    ['registro', 'Registrei no cartório'], ['chaves', 'Estou com as chaves'], ['obra', 'Terminei a reforma']
  ];
  function conferirDe(g) { return CONFERIR.filter(function (c) { return !(g === 2 && c[0] === 'cond'); }); }
  function progresso(item, g) {
    var lista = conferirDe(g), feito = lista.filter(function (c) { return item && item.lista && item.lista[c[0]]; }).length;
    return { feito: feito, total: lista.length };
  }

  var F = { im: null, aba: 'resumo', cen: 'revender', fin: false, fotos: [], todas: [], fotoK: 0, midia: '3d', leitura: null, erroFoto: '' };
  /* Uma foto pode não carregar para quem vê a página de fora (o arquivo é negado) ou depois de apagada.
     Ela sai do topo do lote, e a maquete assume se não sobrar nenhuma. Vale só para esta visita. */
  var ruins = new Set();
  function porFotos(lista) {
    F.todas = lista || [];
    F.fotos = F.todas.filter(function (x) { return !ruins.has(x.id); });
    if (F.fotoK >= F.fotos.length) F.fotoK = 0;
  }

  function dados() { return (F.im && Nuvem && Nuvem.item(F.im.i)) || {}; }
  function guardar(parcial) {
    if (!F.im || !Nuvem) return {};
    var antes = Nuvem.item(F.im.i);
    if (!antes || !antes.snap) parcial = Object.assign({ snap: retrato(F.im) }, parcial);
    return Nuvem.gravar(F.im.i, parcial);
  }
  /* O que o quadro precisa para mostrar o imóvel mesmo se ele sair da lista da Caixa. */
  function retrato(im) {
    return { t: I.tituloCurto(im), b: im.b, cid: im.cid, uf: im.uf, e: im.e, p: im.p, a: im.a, g: im.g, modo: im.modo };
  }
  function moeda(texto) {                           // "12.345,67" ou "12345.67" vira número; vazio vira null
    var t = String(texto == null ? '' : texto).replace(/[^\d.,]/g, '');
    if (!t) return null;
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    else if (/\.\d{3}(\.|$)/.test(t)) t = t.replace(/\./g, '');
    var v = parseFloat(t);
    return isFinite(v) && v >= 0 ? v : null;
  }
  function milhar(v) { return v == null ? '' : f.num(Math.round(v)); }
  function indiceDoModo(im) {
    var n = I.N(im.modo);
    for (var k = 0; k < TRILHA.length; k++) if (n.indexOf(TRILHA[k][0]) === 0) return k;
    return 0;
  }
  function divDe(im) { return Motor.dividas(im, E.ctx, dados().div || {}); }
  function cenariosDe(im, D) {
    if (im.g === 2) return ['revender'];
    if (im.g === 3) return ['revender', 'alugar'];
    var c = ['revender', 'alugar'];
    if (D.temporada && D.temporada.nivel === 2) c.push('temporada');
    c.push('morar');
    return c;
  }
  function opcoes(im) {
    var it = dados(), dv = divDe(im);
    return { cenario: F.cen, financiado: !!(F.fin && im.f), lance: E.lance,
             dividas: dv.informado ? dv.comprador : undefined,
             venda: it.venda > 0 ? it.venda : undefined, aluguel: F.cen === 'alugar' && it.aluguel > 0 ? it.aluguel : undefined };
  }

  /* ---------- o lote: imagem, preço e etapa */
  function htmlMidia() {
    var temFoto = F.fotos.length > 0, foto = temFoto ? F.fotos[Math.min(F.fotoK, F.fotos.length - 1)] : null;
    var h = '<div class="ficha-palco" id="ficha-palco" data-estado="espera" data-midia="' + (temFoto && F.midia === 'foto' ? 'foto' : '3d') + '">' +
      '<div class="fp-tela" id="fp-tela"></div>' +
      '<div class="marca-3d alfinete" id="fp-pino" aria-hidden="true"><i></i></div>' +
      '<div class="marca-3d x-label" id="fp-rot" aria-hidden="true"><i></i><span></span></div>' +
      '<div class="fp-abas" role="tablist" aria-label="Vistas do imóvel"><button type="button" role="tab" data-v="regiao" aria-selected="false">Região</button>' +
      '<button type="button" role="tab" data-v="imovel" aria-selected="true">Imóvel</button><button type="button" role="tab" data-v="conta" aria-selected="false">Conta</button></div>' +
      '<div class="fp-pe"><p class="fp-legenda" id="fp-legenda">Carregando as ruas em volta…</p><div class="fp-pecas" id="fp-pecas" hidden></div></div>';
    if (temFoto) {
      h += '<div class="fp-foto" id="fp-foto"><img src="' + f.esc(foto.url) + '" data-fid="' + f.esc(foto.id) + '" alt="Foto ' + (F.fotoK + 1) + ' de ' + F.fotos.length + ' do imóvel">' +
        (F.fotos.length > 1 ? '<button type="button" class="fp-seta ant" data-foto="-1" aria-label="Foto anterior">‹</button><button type="button" class="fp-seta prox" data-foto="1" aria-label="Próxima foto">›</button>' +
          '<span class="fp-conta num">' + (F.fotoK + 1) + ' de ' + F.fotos.length + '</span>' : '') + '</div>' +
        '<div class="fp-troca" role="group" aria-label="O que mostrar"><button type="button" data-midia="foto" aria-pressed="' + (F.midia === 'foto') + '">Fotos</button>' +
        '<button type="button" data-midia="3d" aria-pressed="' + (F.midia !== 'foto') + '">Maquete</button></div>';
    }
    return h + '</div>';
  }

  /* Onde a nota deste imóvel fica entre os da mesma cidade (ou do estado, quando a cidade tem poucos na lista). */
  function posicaoNaLista(im) {
    var grupo = E.imoveis.filter(function (o) { return o.c === im.c; }), onde = 'em ' + im.cid;
    if (grupo.length < 12) { grupo = E.imoveis.filter(function (o) { return o.uf === im.uf; }); onde = 'no estado (' + im.uf + ')'; }
    if (grupo.length < 12) return '';
    var abaixo = grupo.filter(function (o) { return o.nota < im.nota; }).length, acima = grupo.filter(function (o) { return o.nota > im.nota; }).length;
    var pc = Math.floor(abaixo / (grupo.length - 1) * 100), quantos = f.num(grupo.length) + ' imóveis da lista ' + onde;
    return acima === 0 ? 'A melhor nota entre os ' + quantos : pc >= 50 ? 'Nota acima de ' + pc + '% dos ' + quantos : 'Nota abaixo da maioria dos ' + quantos;
  }
  function htmlLote(im, D) {
    var s = D.noMinimo, k = indiceDoModo(im);
    var pos = posicaoNaLista(im);
    var desc = im.a > 0 ? 1 - im.p / im.a : 0;
    var selo = desc >= 0.005 ? '<div class="selo-desc"><b class="num">' + f.pct(desc) + '</b><small>abaixo da avaliação</small></div>'
      : desc <= -0.005 ? '<div class="selo-desc sem"><b class="num">' + f.pct(-desc) + '</b><small>acima da avaliação</small></div>'
      : '<div class="selo-desc sem"><small>no valor da avaliação</small></div>';
    var sobra = s.eco, sobraHtml = !(im.vr > 0) ? '<div><small>Diferença</small><b>sem base</b><em>falta o valor de referência</em></div>'
      : sobra >= 0 ? '<div class="sobra"><small>Fica abaixo</small><b class="num">' + f.reais(sobra) + '</b><em>' + f.pct(s.ecoPct) + ' de folga</em></div>'
      : '<div class="falta"><small>Passa do valor</small><b class="num">' + f.reais(-sobra) + '</b><em>' + f.pct(-s.ecoPct) + ' acima</em></div>';
    var etqs = im.f ? '<span class="etq bom">Aceita financiamento</span>' : '<span class="etq">Só à vista</span>';
    if (im.v > 0) etqs += '<span class="etq">' + f.plural(im.v, 'vaga', 'vagas') + '</span>';
    (im.x || []).forEach(function (x) { etqs += '<span class="etq">' + f.esc(x) + '</span>'; });
    if (im.pz >= 2) etqs += '<span class="etq atencao">posição aproximada</span>';
    var dv = divDe(im);
    var trilha = TRILHA.map(function (t, j) {
      return '<li class="' + (j < k ? 'foi' : j === k ? 'agora' : '') + '"' + (j === k ? ' aria-current="step"' : '') + '>' + t[1] + '</li>';
    }).join('');
    return '<div class="lote"><button class="fechar" id="fechar-ficha" aria-label="Fechar a ficha">×</button>' + htmlMidia() +
      '<div class="lote-info">' +
      '<p class="lote-n">Imóvel da Caixa ' + f.esc(im.i) + '</p>' +
      '<div class="lote-titulo"><h2>' + f.esc(I.tituloCurto(im)) + '</h2>' + I.htmlNota(im) + '</div>' +
      '<p class="lote-end">' + f.esc(im.e) + '<br>' + f.esc(im.b) + ', ' + f.esc(I.ondeCurto(im)) + '</p>' +
      '<p class="veredito" style="--cor:' + I.TOM_COR[D.veredito.tom] + '">' + D.veredito.texto + '</p>' +
      (pos ? '<p class="lote-pos">' + f.esc(pos) + '</p>' : '') +
      '<div class="lote-preco"><div><small>Lance mínimo</small><b class="num">' + f.reais(im.p) + '</b></div>' + selo + '</div>' +
      (im.a > 0 ? '<p class="lote-aval">Avaliação da Caixa: <s class="num">' + f.reais(im.a) + '</s></p>' : '') +
      '<div class="lote-conta" id="lote-conta">' +
      '<div><small>Gasto com tudo</small><b class="num">' + f.reais(s.total) + '</b><em>' + (dv.informado ? 'com as dívidas' : 'impostos e obra') + '</em></div>' +
      '<div><small>Vale perto de</small><b class="num">' + (im.vr > 0 ? f.reais(im.vr) : 'sem base') + '</b><em>valor de referência</em></div>' +
      sobraHtml + '</div>' +
      '<ol class="caminho" aria-label="Etapa da venda na Caixa">' + trilha + '</ol>' +
      '<p class="lote-regra">' + REGRA_MODO[k] + '</p>' +
      '<div class="etiquetas">' + etqs + '</div>' +
      '</div></div>';
  }

  function htmlAbas(im) {
    var it = dados(), dv = divDe(im), pr = progresso(it, im.g);
    return '<nav class="abas" id="abas" aria-label="Partes da ficha"><div class="abas-rol" role="tablist">' + ABAS.map(function (a) {
      var extra = a[0] === 'dividas' && !dv.informado && dv.regra !== 'caixa' ? '<i class="pingo" title="Dívidas ainda não informadas"></i>'
        : a[0] === 'fotos' && F.fotos.length ? '<small class="num">' + F.fotos.length + '</small>'
        : a[0] === 'plano' && it.etapa ? '<small class="num">' + pr.feito + '/' + pr.total + '</small>' : '';
      return '<button type="button" role="tab" id="aba-' + a[0] + '" data-aba="' + a[0] + '" aria-selected="' + (F.aba === a[0]) + '" aria-controls="painel">' + a[1] + extra + '</button>';
    }).join('') + '</div><button type="button" class="fechar-aba" data-fechar aria-label="Fechar a ficha">×</button></nav>';
  }

  /* ---------- aba Resumo */
  function painelResumo(im, D) {
    var h = '<div class="bloco"><h3>Vale a pena?</h3><p class="frase">' + I.fraseResumo(im, D) + '</p>' + I.htmlRegua(im, D) +
      '<div class="dupla"><div class="caixa destaque"><small>Para morar, vá até</small><b>' + f.reais(D.tetoMorar) + '</b><em>Acima disso você gasta mais do que o imóvel vale.</em></div>' +
      '<div class="caixa"><small>Para investir, vá até</small><b>' + f.reais(D.tetoInvestir) + '</b><em>Ainda sobra ' + f.num(E.prem.margem) + '% de lucro limpo na revenda.</em></div></div>' +
      '<button type="button" class="link ir" data-aba="viabilidade">Fazer a conta completa na aba Viabilidade</button></div>';
    h += '<div class="bloco"><h3>Para que este imóvel serve melhor</h3>' + D.vocacao.slice(0, 4).map(function (x) { return I.textoDaVocacao(x, im, D); }).join('') + '</div>';
    h += '<div class="bloco"><h3>Confira antes de dar o lance</h3><ul class="atencao-lista">' +
      D.atencoes.map(function (a) { return '<li><i style="--cor:' + (I.TOM_COR[a.tom] || I.TOM_COR.neutro) + '"></i><div><b>' + f.esc(a.titulo) + '</b> <span>' + f.esc(a.texto) + '</span>' +
        (a.aba === 'dividas' ? ' <button type="button" class="link" data-aba="dividas">Informar na aba Dívidas</button>' : '') + '</div></li>'; }).join('') +
      '</ul></div>';
    h += '<details class="dobra"><summary>De onde vem o valor de referência</summary>' + I.htmlReferencia(im, D) + '</details>';
    h += '<details class="dobra"><summary>Por que a nota é ' + im.nota + '</summary>' + I.htmlNotaPartes(im, D) + '</details>';
    h += I.htmlVizinhos(im);
    h += '<div class="dupla-b pe-aba"><button class="botao sec" id="em-volta">Buscar em volta, 2 km</button><button class="botao sec" id="copiar">Copiar resumo</button></div>';
    h += '<p class="nota-pe">Tudo aqui é estimativa: a decisão e a conferência dos documentos são suas.</p>';
    return h;
  }

  /* ---------- aba Viabilidade */
  function linha(nome, obs, v, classe) {
    return '<tr' + (classe ? ' class="' + classe + '"' : '') + '><td>' + nome + (obs ? '<small>' + obs + '</small>' : '') + '</td><td>' + (typeof v === 'string' ? v : f.reais(v)) + '</td></tr>';
  }
  function linhasDaCompra(im, D, v) {
    var t = D.taxas, h = '';
    if (v.fin) {
      h += linha('Entrada', f.num(v.fin.entradaPct, 1) + '% do lance de ' + f.reais(v.lance), v.entrada);
    } else h += linha(v.lance === im.p ? 'Lance pelo preço mínimo' : 'Seu lance', '', v.lance);
    h += linha('ITBI', f.num(t.itbi * 100, 1) + '% para a prefeitura' + (D.itbi && D.itbi.tabela ? ', alíquota de ' + f.esc(im.cid) : ', premissa'), v.itbi);
    h += linha('Cartório', f.num(t.cartorio * 100, 1) + '% de escritura e registro, estimativa', v.cartorio);
    if (D.temLeiloeiro) h += linha('Comissão do leiloeiro', f.num(t.leiloeiro * 100, 1) + '% nesta modalidade', v.leiloeiro);
    if (v.reforma > 0) h += linha(Motor.REFORMA_NOME[E.prem.reforma], f.num(im.ar) + ' m² a ' + f.reais(Motor.REFORMA_M2[E.prem.reforma]) + ' por m²', v.reforma);
    if (v.desocupacao > 0) h += linha('Desocupação', 'provisão, se estiver ocupado', v.desocupacao);
    if (v.dividas > 0) h += linha('Dívidas que ficam com você', 'IPTU e condomínio, pela aba Dívidas', v.dividas);
    h += linha(v.fin ? 'Você precisa ter na largada' : 'Você precisa ter', v.fin ? 'e financia ' + f.reais(v.fin.valor) : '', v.hoje, 'total');
    return h;
  }
  function prazoTexto(meses) {
    if (meses == null) return '';
    if (meses < 24) return f.plural(meses, 'mês', 'meses');
    var a = Math.floor(meses / 12), m = meses % 12;
    return f.plural(a, 'ano', 'anos') + (m ? ' e ' + f.plural(m, 'mês', 'meses') : '');
  }
  function kpi(nome, valor, obs) { return '<div><small>' + nome + '</small><b class="num">' + valor + '</b>' + (obs ? '<em>' + obs + '</em>' : '') + '</div>'; }
  function pctOuTraco(v, casas) { return v == null || !isFinite(v) ? 'sem conta' : f.pct(v, casas == null ? 1 : casas); }

  /* A venda repartida: cada fatia é um custo, a última é o que sobra. */
  function htmlFatias(v) {
    var partes = [['Lance', v.lance, 'lance'], ['Impostos e taxas', v.itbi + v.cartorio + v.leiloeiro, 'taxa'],
      ['Obra, desocupação e dívidas', v.reforma + v.desocupacao + v.dividas, 'obra'], ['Meses parado' + (v.juros > 0 ? ' e juros' : ''), v.carrego + (v.juros || 0), 'tempo'],
      ['Corretagem e imposto', v.corretagem + v.imposto, 'saida']];
    if (v.lucro > 0) partes.push(['Sobra para você', v.lucro, 'lucro']);
    var soma = partes.reduce(function (a, p) { return a + Math.max(0, p[1]); }, 0) || 1;
    var barra = partes.map(function (p) { return p[1] > 0 ? '<i class="' + p[2] + '" style="width:' + (p[1] / soma * 100).toFixed(2) + '%"></i>' : ''; }).join('');
    var leg = partes.map(function (p) { return p[1] > 0 ? '<li><i class="' + p[2] + '"></i><span>' + p[0] + '</span><b class="num">' + f.reais(p[1]) + '</b></li>' : ''; }).join('');
    return '<div class="fatias-caixa"><p class="rotulo">' + (v.lucro > 0 ? 'Para onde vai o dinheiro da venda de ' + f.reais(v.venda) : 'Os custos passam do valor da venda (' + f.reais(v.venda) + ')') +
      '</p><div class="fatias" role="img" aria-label="Divisão do valor da venda">' + barra + '</div><ul class="fatias-leg">' + leg + '</ul></div>';
  }
  /* O dinheiro acumulado ano a ano, no aluguel: abaixo da linha ainda falta voltar; acima, já voltou tudo e sobra. */
  function htmlAnos(v) {
    var ac = 0, anos = [], k;
    for (k = 0; k < v.fluxo.length; k++) { ac += v.fluxo[k]; if (k > 0 && k % 12 === 0) anos.push(ac); }
    if (!anos.length) return '';
    var mx = Math.max.apply(null, anos.concat([0])), mn = Math.min.apply(null, anos.concat([0])), faixa = (mx - mn) || 1, zero = mx / faixa * 100;
    var barras = anos.map(function (a, j) {
      var alt = Math.max(1.5, Math.abs(a) / faixa * 100), topo = a >= 0 ? zero - alt : zero;
      return '<span class="' + (a >= 0 ? 'pos' : 'neg') + '" title="Ano ' + (j + 1) + ': ' + (a < 0 ? 'faltam ' : 'sobram ') + f.reais(Math.abs(a)) + '"><i style="top:' + topo.toFixed(1) + '%;height:' + alt.toFixed(1) + '%"></i></span>';
    }).join('');
    var fim = anos[anos.length - 1], n = anos.length;
    var frase = fim >= 0 ? 'No ano ' + n + ', o aluguel já devolveu tudo o que você pôs e ainda sobram ' + f.reais(fim) + '.'
      : 'No ano ' + n + ', ainda faltam ' + f.reais(-fim) + ' para o aluguel devolver o que você pôs.';
    return '<div class="anos-caixa"><p class="rotulo">Aluguel recebido menos o dinheiro que você pôs, somado ano a ano</p>' +
      '<div class="anos" role="img" aria-label="' + frase + '"><u style="top:' + zero.toFixed(1) + '%"></u>' + barras + '</div>' +
      '<div class="anos-eixo" aria-hidden="true">' + anos.map(function (_, j) { return '<small>' + (n > 15 && (j + 1) % 5 && j ? '' : j + 1) + '</small>'; }).join('') + '</div>' +
      '<p class="div-pe">' + frase + '</p></div>';
  }

  function htmlLances(im, op, cen) {
    var m = Motor.mapaDeLances(im, I.premDe(im), E.ctx, op);
    var col = cen === 'revender' ? ['Sobra limpa', 'Retorno'] : cen === 'morar' ? ['Gasto total', 'Abaixo do valor'] : ['Gasto total', (cen === 'temporada' ? 'Receita' : 'Aluguel') + ' cheio ao ano'];
    var h = '<table class="lances"><thead><tr><th>Se o lance for</th><th>' + col[0] + '</th><th>' + col[1] + '</th></tr></thead><tbody>';
    m.linhas.forEach(function (l) {
      var a = cen === 'revender' ? f.reais(l.lucro) : f.reais(l.total);
      var b = cen === 'revender' ? f.pct(l.roi) : cen === 'morar' ? (im.vr > 0 ? f.pct(l.eco / im.vr) : '') : f.pct(l.yieldOnCost, 1);
      h += '<tr class="' + (l.noTeto ? 'teto' : l.passa ? 'passa' : '') + '"><td>' + f.reais(l.lance) + (l.noTeto ? '<small>seu teto</small>' : '') + '</td><td>' + a + '</td><td>' + b + '</td></tr>';
    });
    return { html: h + '</tbody></table>', teto: m.teto };
  }

  function htmlResultado(im, D) {
    var prem = I.premDe(im), op = opcoes(im), v = Motor.viabilidade(im, prem, E.ctx, op), cen = v.cenario, h = '', k;
    var metaTxt = cen === 'revender' ? 'sobrar ' + f.num(prem.margem) + '% limpos' : cen === 'morar' ? 'não gastar mais do que o imóvel vale' : (cen === 'temporada' ? 'a receita cheia' : 'o aluguel cheio') + ' de um ano dar ' + f.num(prem.metaAluguel) + '% do gasto';
    var lances = htmlLances(im, op, cen), teto = lances.teto;

    if (cen === 'revender') {
      h += '<div class="resultado"><div class="topo"><small>Sobra limpa na revenda</small><b class="num' + (v.lucro < 0 ? ' ruim' : '') + '">' + f.reais(v.lucro) + '</b>' +
        '<p>' + (v.lucro >= 0 ? f.pct(v.roi) + ' sobre o seu dinheiro em ' + prazoTexto(v.meses) + '.' : 'Com esse lance e essas premissas, a conta não fecha.') + '</p></div><div class="kpis">' +
        kpi('Seu dinheiro na operação', f.reais(v.capital), v.fin ? 'entrada, custos e ' + f.plural(v.meses, 'parcela', 'parcelas') : 'compra, custos e meses parado') +
        kpi('Retorno ao ano', pctOuTraco(v.tirAA), 'taxa interna de retorno') +
        kpi('Venda considerada', f.reais(v.venda), v.venda === im.vr ? 'o valor de referência' : 'valor que você informou') +
        (v.fin ? kpi('Primeira parcela', f.reais(v.fin.primeira), (v.fin.sistema === 'sac' ? 'SAC' : 'Price') + ', ' + f.num(v.fin.jurosAA, 2) + '% ao ano') : kpi('Prazo até vender', prazoTexto(v.meses), 'muda nas premissas')) +
        '</div></div>';
      h += htmlFatias(v);
    } else if (cen === 'morar') {
      h += '<div class="resultado"><div class="topo"><small>' + (v.eco >= 0 ? 'Você economiza' : 'Você paga a mais') + '</small><b class="num' + (v.eco < 0 ? ' ruim' : '') + '">' + f.reais(Math.abs(v.eco)) + '</b>' +
        '<p>Gasta ' + f.reais(v.aquisicao) + ' num imóvel que vale perto de ' + f.reais(im.vr) + '.</p></div><div class="kpis">' +
        kpi('Para entrar', f.reais(v.hoje), v.fin ? 'entrada, impostos e obra' : 'tudo à vista') +
        (v.fin ? kpi('Primeira parcela', f.reais(v.parcela1), (v.fin.sistema === 'sac' ? 'SAC, vai caindo' : 'Price, fixa') + '; sem seguros e TR') : kpi('Financiamento', im.f ? 'aceita' : 'não aceita', im.f ? 'troque para Financiado, acima' : 'só à vista')) +
        (v.aluguelParecido > 0 ? kpi('Aluguel de um parecido', f.reais(v.aluguelParecido), 'estimativa por mês') : '') +
        kpi('Não passe de', f.reais(teto), 'acima disso sai mais caro que o valor') + '</div></div>';
    } else {
      var semDado = !(v.aluguel > 0);
      var volta = v.paybackMeses ? prazoTexto(v.paybackMeses) : v.sobraMes > 0 ? 'mais de ' + f.plural(v.anos, 'ano', 'anos') : 'não se paga';
      h += '<div class="resultado"><div class="topo"><small>' + (cen === 'temporada' ? 'Receita de temporada, por mês' : 'Aluguel estimado, por mês') + '</small><b class="num">' + (semDado ? 'sem base' : f.reais(v.aluguel)) + '</b>' +
        '<p>' + (semDado ? 'Informe o aluguel que você espera, nas premissas.'
          : (cen === 'temporada' ? 'A receita cheia' : 'O aluguel cheio') + ' de um ano dá ' + f.pct(v.yieldOnCost, 1) + ' de tudo o que você gasta. ' + (cen === 'temporada' ? 'Limpa' : 'Limpo') + ', ' + f.pct(v.investimento > 0 ? v.aluguelLiq * 12 / v.investimento : 0, 1) + '.') + '</p></div><div class="kpis">' +
        kpi('Fica limpo por mês', f.reais(v.aluguelLiq), cen === 'temporada' ? 'tirando ' + f.num(prem.custoTemporada) + '% de custos' : 'tirando ' + f.num(prem.vacancia) + '% vazio e ' + f.num(prem.admin) + '% de administração') +
        (v.fin ? kpi(v.sobraMes >= 0 ? 'Sobra depois da parcela' : 'Falta para a parcela', f.reais(Math.abs(v.sobraMes)), 'parcela inicial de ' + f.reais(v.parcelaInicial)) : kpi('Sobre o valor do imóvel', f.pct(v.capRate, 1), 'aluguel limpo do ano')) +
        kpi('Seu dinheiro na operação', f.reais(v.capital), 'até entrar o primeiro aluguel') +
        kpi('O dinheiro volta em', volta, 'só com o aluguel') +
        kpi('Retorno ao ano', pctOuTraco(v.tirAA), 'em ' + f.plural(v.anos, 'ano', 'anos') + ', vendendo no fim por ' + f.reais(v.valorFinal)) + '</div></div>';
      if (!semDado) h += htmlAnos(v);
    }

    h += '<h4>A compra, linha por linha</h4><table class="tabela" id="conta">' + linhasDaCompra(im, D, v) + '</table>';
    h += '<h4>Até onde ir no lance</h4><p class="nota-pe topo">Para ' + metaTxt + ', seu teto é <b class="num">' + f.reais(teto) + '</b>.' +
      (teto < im.p ? ' Fica abaixo do preço mínimo: neste cenário o imóvel não bate a meta.' : '') + '</p>' + lances.html;

    if (cen === 'revender') {
      var s = Motor.sensibilidade(im, prem, E.ctx, op);
      h += '<h4>E se a venda sair diferente?</h4><table class="grade"><thead><tr><th>Vendendo por</th>' + s.prazos.map(function (m) { return '<th>em ' + prazoTexto(m) + '</th>'; }).join('') + '</tr></thead><tbody>';
      for (k = 0; k < 3; k++) {
        h += '<tr><td>' + f.curto(s.linhas[k][0].venda) + '<small>' + (s.vendas[k] === 0 ? 'como na conta' : (s.vendas[k] > 0 ? '10% acima' : '10% abaixo')) + '</small></td>' +
          s.linhas[k].map(function (c) { return '<td class="' + (c.lucro < 0 ? 'neg' : c.roi >= prem.margem / 100 ? 'bom' : '') + '"><b class="num">' + f.curto(Math.abs(c.lucro)).replace('R$ ', c.lucro < 0 ? '−R$ ' : 'R$ ') + '</b><small>' + f.pct(c.roi) + '</small></td>'; }).join('') + '</tr>';
      }
      h += '</tbody></table>';
    }
    return h;
  }

  function campoP(rotulo, chave, passo, sufixo) {
    return '<div class="campo"><label for="p-' + chave + '">' + rotulo + (sufixo ? ' (' + sufixo + ')' : '') + '</label><input id="p-' + chave + '" data-p="' + chave + '" type="number" inputmode="decimal" min="0" step="' + passo + '" value="' + E.prem[chave] + '"></div>';
  }
  function campoMeu(rotulo, chave, valor, dica) {
    return '<div class="campo"><label for="m-' + chave + '">' + rotulo + '</label><input id="m-' + chave + '" data-meu="' + chave + '" type="text" inputmode="decimal" autocomplete="off" placeholder="' + f.esc(dica || '') + '" value="' + milhar(valor) + '"></div>';
  }
  function htmlPremissas(im, D, aberto) {
    var it = dados(), al = D.aluguel;
    var h = '<details class="premissas" id="premissas"' + (aberto ? ' open' : '') + '><summary>Mudar as premissas da conta</summary><div class="campos">';
    h += '<p class="grupo inteiro">Só deste imóvel</p>';
    h += campoMeu('Venda esperada (R$)', 'venda', it.venda, milhar(im.vr)) + (im.g !== 2 ? campoMeu('Aluguel esperado (R$)', 'aluguel', it.aluguel, al ? milhar(al.valor) : '') : '');
    h += '<p class="grupo inteiro">Compra</p>';
    h += '<div class="campo inteiro"><label for="p-reforma">Reforma</label><select id="p-reforma" data-p="reforma">' +
      Motor.REFORMA_NOME.map(function (n, k) { return '<option value="' + k + '"' + (E.prem.reforma === k ? ' selected' : '') + '>' + n + (k ? ', ' + f.reais(Motor.REFORMA_M2[k]) + ' por m²' : '') + '</option>'; }).join('') + '</select></div>';
    h += campoP('Desocupação', 'desocupacao', 500, 'R$') + campoP('Dívidas, se não informar na aba', 'dividas', 500, 'R$');
    h += campoP('ITBI fora da tabela', 'itbiOutras', 0.1, '%') + campoP('Cartório', 'cartorio', 0.1, '%');
    h += campoP('Leiloeiro', 'leiloeiro', 0.5, '%') + '<p class="nota-pe inteiro">' + f.esc(I.textoTabelaItbi()) + '</p>';
    h += '<p class="grupo inteiro">Financiamento</p>';
    h += campoP('Entrada', 'entrada', 1, '%') + campoP('Juros ao ano', 'juros', 0.1, '%') + campoP('Prazo', 'anosFin', 1, 'anos');
    h += '<div class="campo"><label for="p-price">Sistema</label><select id="p-price" data-p="price"><option value="0"' + (E.prem.price ? '' : ' selected') + '>SAC, parcela cai</option><option value="1"' + (E.prem.price ? ' selected' : '') + '>Price, parcela fixa</option></select></div>';
    h += '<p class="nota-pe inteiro">Sem TR, seguros e tarifas. Na Caixa, o crédito com recursos da poupança parte de 10,99% ao ano (dez/2025).</p>';
    h += '<p class="grupo inteiro">Revenda</p>';
    h += campoP('Meses até revender', 'meses', 1, '') + campoP('Custo por mês parado', 'custoMensal', 50, 'R$');
    h += campoP('Corretagem', 'corretagem', 0.5, '%') + campoP('Imposto sobre o ganho', 'ir', 0.5, '%') + campoP('Lucro que você quer', 'margem', 1, '%');
    h += '<p class="grupo inteiro">Aluguel</p>';
    h += campoP('Meses até alugar', 'mesesObra', 1, '') + campoP('Tempo vazio', 'vacancia', 1, '%') + campoP('Administração', 'admin', 1, '%');
    h += campoP('Aluguel cheio do ano sobre o gasto, meta', 'metaAluguel', 0.5, '%') + campoP('Anos da conta', 'horizonte', 1, '') + campoP('Valorização', 'valorizacao', 0.5, '% ao ano');
    h += campoP('Custos na temporada', 'custoTemporada', 1, '%') + campoP('Dólar', 'cambio', 0.05, 'R$');
    h += '<button class="restaurar" id="restaurar">Voltar às premissas de fábrica</button>';
    h += '<p class="nota-pe inteiro">As premissas valem para todos os imóveis e mudam a nota e os tetos. Ficam guardadas neste navegador.</p>';
    return h + '</div></details>';
  }

  function painelViab(im, D) {
    var cens = cenariosDe(im, D);
    if (cens.indexOf(F.cen) < 0) F.cen = cens[0];
    var lanceMax = Math.max(im.vr, D.tetoMorar, im.p) * 1.08;
    var passo = lanceMax > 2e6 ? 5000 : lanceMax > 4e5 ? 1000 : 500;
    var h = '<div class="bloco"><h3>O que você quer fazer com ele?</h3>';
    h += '<div class="seg" role="group" aria-label="Cenário">' + cens.map(function (c) { return '<button type="button" data-cen="' + c + '" aria-pressed="' + (F.cen === c) + '">' + NOME_CEN[c] + '</button>'; }).join('') + '</div>';
    if (im.f) h += '<div class="seg" role="group" aria-label="Forma de pagamento"><button type="button" data-fin="0" aria-pressed="' + !F.fin + '">À vista</button><button type="button" data-fin="1" aria-pressed="' + !!F.fin + '">Financiado</button></div>';
    else h += '<p class="nota-pe">A Caixa só vende este imóvel à vista.</p>';
    h += '<div class="simula"><label for="lance">Seu lance</label><b class="num" id="lance-v">' + f.reais(E.lance) + '</b>' +
      '<input id="lance" type="range" min="' + Math.floor(im.p) + '" max="' + Math.ceil(lanceMax) + '" step="' + passo + '" value="' + Math.round(E.lance) + '"></div>';
    h += '<div id="viab-res">' + htmlResultado(im, D) + '</div></div>';
    if (F.cen === 'alugar' && D.aluguel) {
      var al = D.aluguel;
      h += '<p class="nota-pe">' + (al.metodo === 'bairro' ? 'Aluguel de ' + f.reais(al.base.v) + ' por m² no bairro (' + f.esc(al.base.fonte) + ', ' + f.esc(al.base.mes) + ').'
        : 'Aluguel estimado pelo rendimento médio de aluguel aplicado ao valor de referência (' + f.esc(al.base.fonte) + ', ' + f.esc(al.base.mes) + ').') + ' Se você souber o aluguel de verdade, ponha nas premissas.</p>';
    }
    if (F.cen === 'temporada' && D.temporada && D.temporada.base) {
      h += '<p class="nota-pe">Média da cidade inteira (' + f.esc(D.temporada.base.fonte) + ', ' + f.esc(D.temporada.base.mes) + '), não deste endereço. Veja se o condomínio aceita temporada.</p>';
    }
    return h + htmlPremissas(im, D, F.premAberto);
  }

  /* ---------- aba Dívidas */
  function barraDivida(nome, parte, teto, regra) {
    var total = parte.total, base = Math.max(total, teto, 1), h = '<div class="div-linha"><div class="div-topo"><span>' + nome + '</span><b class="num">' + (total > 0 ? f.reais(total) : 'nada informado') + '</b></div>';
    h += '<div class="div-barra"><i class="dv-voce" style="width:' + (parte.comprador / base * 100).toFixed(2) + '%"></i><i class="dv-caixa" style="width:' + (parte.caixa / base * 100).toFixed(2) + '%"></i>' +
      (regra === 'anuncio' && teto > 0 ? '<u style="left:' + (teto / base * 100).toFixed(2) + '%"></u>' : '') + '</div>';
    if (total > 0) h += '<p class="div-pe">Com você: <b class="num">' + f.reais(parte.comprador) + '</b>' + (parte.caixa > 0 ? '. A Caixa paga: <b class="num">' + f.reais(parte.caixa) + '</b>' : '') + '.</p>';
    return h + '</div>';
  }
  function mensagemAoCorretor(im) {
    return ['Olá! Tenho interesse no imóvel da Caixa nº ' + im.i + ':', im.e + ', ' + im.b + ', ' + im.cid + '/' + im.uf + '.', '',
      'Antes de fazer a proposta, preciso saber:',
      (im.g === 2 ? '' : '1. Quanto a unidade deve de condomínio hoje, com multa e juros, e qual é a cota mensal.\n2. Se existe ação de cobrança do condomínio contra a unidade.\n') +
      (im.g === 2 ? '1' : '3') + '. Se o imóvel está ocupado e por quem.',
      (im.g === 2 ? '2' : '4') + '. O número da inscrição do imóvel na prefeitura, para eu consultar o IPTU.', '', 'Pode me ajudar?'].join('\n');
  }
  function linkPrefeitura(im) {
    var tab = (E.ref.iptu_consulta && E.ref.iptu_consulta.cidades) || {}, t = tab[E.ctx.cidadesN[im.c]];
    if (t && /^https:\/\//.test(t.url)) return { url: t.url, nome: t.nome, oficial: true, chave: t.chave };
    return { url: 'https://www.google.com/search?q=' + encodeURIComponent('consultar débitos de IPTU pela inscrição do imóvel prefeitura de ' + im.cid + ' ' + im.uf), nome: 'Procurar a consulta da prefeitura de ' + im.cid, oficial: false };
  }
  function htmlMatricula(im) {
    var it = dados(), m = it.mat, S = Nuvem ? Nuvem.estado() : {}, h = '';
    if (F.leitura) {
      h += '<div class="ia-estado"><div class="anel-p"></div><div><b>' + f.esc(F.leitura.passo) + '</b><span>' + f.esc(F.leitura.detalhe || 'Pode levar um ou dois minutos.') + '</span></div><button type="button" class="link" id="ia-parar">Parar</button></div>';
    } else if (m) {
      var ativos = (m.onus || []).filter(function (o) { return o.situacao !== 'cancelado'; });
      h += '<div class="ia-res"><p class="ia-titulo"><b>' + (ativos.length ? f.plural(ativos.length, 'ponto pesa', 'pontos pesam') + ' sobre o imóvel' : 'Nenhum ônus ativo encontrado') + '</b><span>leitura de ' + new Date(m.em || Date.now()).toLocaleDateString('pt-BR') + (m.legivel && m.legivel !== 'boa' ? ', documento ' + (m.legivel === 'ruim' ? 'difícil de ler' : 'legível em parte') : '') + '</span></p>';
      if (m.confere === false) h += '<p class="ia-alerta">O endereço da matrícula não bate com o do anúncio. Confira se é o documento certo.</p>';
      if ((m.onus || []).length) {
        h += '<ul class="onus">' + m.onus.map(function (o) {
          return '<li class="' + (o.situacao === 'cancelado' ? 'ok' : o.situacao === 'ativo' ? 'ativo' : 'duvida') + '"><div><b>' + f.esc(o.tipo || 'ônus') + (o.ato ? ' <small>' + f.esc(o.ato) + '</small>' : '') + '</b><span>' + f.esc(o.situacao || 'incerto') + '</span></div>' +
            '<p>' + f.esc([o.quem, o.valor, o.data].filter(Boolean).join(', ')) + (o.obs ? (o.quem || o.valor || o.data ? '. ' : '') + f.esc(o.obs) : '') + '</p></li>';
        }).join('') + '</ul>';
      }
      var fatos = [['Inscrição na prefeitura (IPTU)', m.inscricao], ['Matrícula', m.matricula], ['Cartório', m.cartorio], ['Dono no registro', m.dono], ['Consolidação em nome da Caixa', m.consolidacao], ['Área no registro', m.area]]
        .filter(function (x) { return x[1]; });
      if (fatos.length) h += '<table class="tabela fatos">' + fatos.map(function (x) { return '<tr><td>' + x[0] + '</td><td>' + f.esc(x[1]) + '</td></tr>'; }).join('') + '</table>';
      if ((m.alertas || []).length) h += '<ul class="ia-alertas">' + m.alertas.map(function (a) { return '<li>' + f.esc(a) + '</li>'; }).join('') + '</ul>';
      h += '<p class="nota-pe">Leitura automática feita pelo Claude' + (m.paginas ? ' em ' + f.esc(m.paginas) : '') + '. Pode errar: confira no documento antes de decidir.</p>';
    }
    if (F.erroLeitura) h += '<p class="ia-alerta">' + f.esc(F.erroLeitura) + '</p>';
    if (!F.leitura) {
      if (S.ia) h += '<label class="botao sec arquivo">' + (m ? 'Ler outra matrícula' : 'Ler a matrícula com IA') + '<input type="file" id="ia-arquivo" accept="application/pdf,image/jpeg,image/png,image/webp" multiple hidden></label>' +
        '<p class="nota-pe">Baixe a matrícula no anúncio da Caixa e escolha o arquivo aqui (PDF ou fotos das páginas). O Claude lê e aponta penhoras, ações e a inscrição do IPTU. Usa a sua conta do Claude.</p>';
      else h += '<p class="nota-pe">Na matrícula, procure por: penhora, indisponibilidade, hipoteca, usufruto, ação e execução fiscal. Penhora de condomínio ou da prefeitura é sinal de dívida.' + (S.pronto ? '' : ' A leitura por IA aparece quando a página termina de carregar.') + '</p>';
    }
    return h;
  }
  function painelDividas(im, D) {
    var it = dados(), dv = divDe(im), desp = (E.ref.regras_caixa && E.ref.regras_caixa.despesas) || {}, h = '';
    h += '<div class="bloco"><h3>Quem paga as dívidas deste imóvel</h3>';
    h += '<div class="seg" role="group" aria-label="Regra das dívidas">' + Motor.REGRAS_DIVIDA.map(function (r) {
      return '<button type="button" data-regra="' + r + '" aria-pressed="' + (dv.regra === r) + '">' + NOME_REGRA[r] + '</button>'; }).join('') + '</div>';
    h += '<p class="regra-txt">' + (dv.regra === 'anuncio'
      ? '<b>Condomínio:</b> fica com você até ' + f.reais(dv.teto) + ' (' + f.num(dv.tetoPct) + '% da avaliação). A Caixa paga o que passar disso. <b>IPTU e taxas:</b> ficam com você se forem menores que ' + f.reais(dv.teto) + '. Se passarem, a Caixa paga tudo.'
      : dv.regra === 'comprador' ? 'Tudo o que estiver atrasado de IPTU e condomínio fica com você, sem teto. É a regra dos leilões da Caixa.'
      : 'A Caixa quita IPTU e condomínio atrasados. Só vale se o anúncio ou a campanha disser isso.') +
      ' <span>' + (dv.regra === dv.padrao ? 'É o que costuma valer nesta modalidade. ' : '') + 'Confirme no bloco “Regras para pagamento das despesas” do anúncio.</span></p>';
    h += '<div class="campos soltos">' + campoMeu('IPTU e taxas atrasados (R$)', 'iptu', (it.div || {}).iptu, 'ainda não sei') +
      (im.g === 2 ? '' : campoMeu('Condomínio atrasado (R$)', 'cond', (it.div || {}).cond, 'ainda não sei')) + '</div>';
    h += '<div class="div-acoes">' + (dv.piorCaso ? '<button type="button" class="chip" id="div-pior">Simular o pior caso</button>' : '') + (dv.informado ? '<button type="button" class="chip" id="div-limpar">Limpar</button>' : '') + '</div>';
    h += '<div class="div-quadro">' + barraDivida('IPTU e taxas', dv.iptu, dv.teto, dv.regra) + (im.g === 2 ? '' : barraDivida('Condomínio', dv.cond, dv.teto, dv.regra)) +
      '<div class="div-soma"><div><small>Fica com você</small><b class="num">' + (dv.informado ? f.reais(dv.comprador) : 'a conferir') + '</b></div><div><small>A Caixa paga</small><b class="num">' + (dv.informado ? f.reais(dv.caixa) : 'a conferir') + '</b></div></div></div>';
    h += '<p class="nota-pe">' + (dv.informado ? 'Esse valor já entrou na conta da ficha e na aba Viabilidade.'
      : dv.piorCaso ? 'Enquanto você não informa, a conta usa a provisão das premissas (' + f.reais(E.prem.dividas) + '). No pior caso desta regra, sobram para você ' + f.reais(im.g === 2 ? dv.teto : dv.piorCaso) + '.'
      : dv.regra === 'comprador' ? 'Enquanto você não informa, a conta usa a provisão das premissas (' + f.reais(E.prem.dividas) + '). Aqui não há teto: levante os valores antes do lance.' : '') + '</p></div>';

    var pref = linkPrefeitura(im);
    h += '<div class="bloco"><h3>Como descobrir os valores</h3><ol class="passos">';
    h += '<li><b>Matrícula</b><p>Vem de graça no anúncio da Caixa. Penhora de condomínio ou da prefeitura aparece ali.</p>' + htmlMatricula(im) + '</li>';
    h += '<li><b>IPTU</b><p>A prefeitura informa pela inscrição do imóvel, que está na matrícula ou no anúncio.' + (pref.oficial && pref.chave ? ' Em ' + f.esc(im.cid) + ', a consulta pede ' + f.esc(pref.chave) + '.' : '') + '</p>' +
      (it.mat && it.mat.inscricao ? '<p class="achado">Inscrição lida na matrícula: <b>' + f.esc(it.mat.inscricao) + '</b> <button type="button" class="link" id="copiar-insc">Copiar</button></p>' : '') +
      '<a class="botao sec" href="' + f.esc(pref.url) + '" target="_blank" rel="noopener noreferrer">' + f.esc(pref.nome) + '</a></li>';
    if (im.g !== 2) h += '<li><b>Condomínio</b><p>Só o síndico ou a administradora informam. A Caixa paga um corretor credenciado, que pode levantar isso para você com o síndico, a administradora, o porteiro e os vizinhos.</p>' +
      '<button type="button" class="botao sec" id="copiar-msg">Copiar mensagem para o corretor ou a administradora</button></li>';
    h += '</ol></div>';
    if (desp.fonte) h += '<p class="nota-pe">' + f.esc(desp.fonte) + '</p>';
    return h;
  }

  /* ---------- aba Fotos */
  function painelFotos(im) {
    var S = Nuvem ? Nuvem.estado() : {}, h = '<div class="bloco"><h3>Fotos do imóvel</h3>';
    if (F.todas.length) {
      h += '<div class="galeria">' + F.todas.map(function (x, k) {
        var ruim = ruins.has(x.id);
        return '<figure' + (ruim ? ' class="falhou"' : '') + '>' + (ruim ? '<span>Não carregou</span>'
          : '<button type="button" class="ver-foto" data-ver="' + f.esc(x.id) + '" aria-label="Ver a foto ' + (k + 1) + ' no topo"><img src="' + f.esc(x.url) + '" data-fid="' + f.esc(x.id) + '" alt="Foto ' + (k + 1) + ' do imóvel" loading="lazy"></button>') +
          (S.fotos ? '<button type="button" class="tirar-foto" data-tirar="' + f.esc(x.id) + '" aria-label="Apagar a foto ' + (k + 1) + '">×</button>' : '') + '</figure>';
      }).join('') + '</div>';
    } else {
      h += '<p class="vazio-fotos">Ainda não há fotos deste imóvel aqui. Enquanto isso, o topo da ficha mostra a maquete e as ruas de verdade em volta.</p>';
    }
    if (F.erroFoto) h += '<p class="ia-alerta">' + f.esc(F.erroFoto) + '</p>';
    if (S.fotos) h += '<label class="soltar" id="soltar"><b>' + (F.subindo ? 'Enviando ' + F.subindo + '…' : 'Adicionar fotos') + '</b><span>Arraste para cá ou toque para escolher. Fotos da visita, da fachada ou do anúncio. Aparecem para quem abrir este imóvel.</span><input type="file" id="foto-arquivo" accept="image/jpeg,image/png,image/webp" multiple hidden></label>';
    else if (S.pronto) h += '<p class="nota-pe">Só quem cuida desta página pode adicionar fotos.</p>';
    h += '</div>';

    var sv = I.linkStreetView(im), sat = im.pz <= 2 ? 'https://www.google.com/maps/@?api=1&map_action=map&center=' + encodeURIComponent(im.la + ',' + im.lo) + '&zoom=19&basemap=satellite' : '';
    h += '<div class="bloco"><h3>Ver o imóvel por fora</h3><div class="saidas">' +
      '<a href="' + I.linkCaixa(im) + '" target="_blank" rel="noopener noreferrer"><b>Fotos do anúncio</b><span>No site da Caixa, quando o anúncio tem foto</span></a>' +
      (sv ? '<a href="' + sv + '" target="_blank" rel="noopener noreferrer"><b>A rua, no Street View</b><span>' + (im.pz === 0 ? 'Abre no ponto do número' : im.pz === 1 ? 'Abre no vizinho mais próximo' : 'Abre num ponto da rua') + '</span></a>' : '') +
      (sat ? '<a href="' + sat + '" target="_blank" rel="noopener noreferrer"><b>De cima, por satélite</b><span>Telhado, lote e vizinhos</span></a>' : '') +
      '<a href="' + I.linkGoogleMaps(im) + '" target="_blank" rel="noopener noreferrer"><b>O endereço no Google Maps</b><span>Busca pelo nome da rua e pelo número</span></a></div>' +
      '<p class="nota-pe">As fotos que a Caixa mostra saem do laudo de avaliação feito quando o financiamento foi concedido. Podem ser antigas. O laudo em si é sigiloso e a Caixa não entrega.</p></div>';
    return h;
  }

  /* ---------- aba Meu plano */
  function painelPlano(im, D) {
    var it = dados(), S = Nuvem ? Nuvem.estado() : { onde: 'navegador' }, pr = progresso(it, im.g), h = '';
    var tetoConta = Motor.tetoParaMeta(im, I.premDe(im), E.ctx, opcoes(im));
    h += '<div class="bloco"><h3>Meu plano para este imóvel</h3>';
    if (!it.etapa) {
      h += '<p class="frase-plano">Acompanhe este imóvel para ele entrar no seu quadro, com a etapa, o seu teto, a lista de conferência e as suas notas.</p><button type="button" class="botao" id="seguir">Acompanhar este imóvel</button>';
    } else {
      h += '<div class="campo"><label for="etapa">Etapa</label><select id="etapa">' + ETAPAS.map(function (e) { return '<option value="' + e.k + '"' + (it.etapa === e.k ? ' selected' : '') + '>' + e.nome + '</option>'; }).join('') + '</select></div>' +
        '<p class="nota-pe">' + f.esc((ETAPAS.filter(function (e) { return e.k === it.etapa; })[0] || {}).frase || '') + ' <button type="button" class="link" data-ir="meus-imoveis">Abrir o meu quadro</button></p>';
    }
    h += '</div>';
    h += '<div class="bloco"><h3>Meu teto de lance</h3><div class="campos soltos">' + campoMeu('Não passo de (R$)', 'teto', it.teto, milhar(tetoConta)) + '</div>' +
      '<p class="nota-pe">Pela conta do cenário ' + NOME_CEN[F.cen].toLowerCase() + ', o teto é ' + f.reais(tetoConta) + '. ' +
      (tetoConta >= im.p ? '<button type="button" class="link" id="usar-teto">Usar esse valor</button>' : 'Fica abaixo do preço mínimo: neste cenário o imóvel não bate a sua meta.') + '</p></div>';
    var lista = function (itens, titulo) {
      return '<h4>' + titulo + '</h4><ul class="conferir">' + itens.map(function (c) {
        return '<li><label><input type="checkbox" data-feito="' + c[0] + '"' + (it.lista && it.lista[c[0]] ? ' checked' : '') + '><span>' + c[1] + '</span></label></li>'; }).join('') + '</ul>';
    };
    h += '<div class="bloco"><h3>Lista de conferência</h3><div class="progresso" role="img" aria-label="' + pr.feito + ' de ' + pr.total + ' itens conferidos"><i style="width:' + (pr.total ? pr.feito / pr.total * 100 : 0).toFixed(1) + '%"></i></div>' +
      lista(conferirDe(im.g), 'Antes do lance, ' + pr.feito + ' de ' + pr.total) + lista(DEPOIS, 'Depois de arrematar') + '</div>';
    if (JA_E_MEU.indexOf(it.etapa) >= 0) h += '<div class="bloco"><h3>Previsto e realizado</h3>' + htmlRealizado(im, D, it) + '</div>';
    h += '<div class="bloco"><h3>Diário</h3><textarea id="nota-txt" rows="3" placeholder="O que o corretor disse, quanto pediram na obra, o que falta resolver"></textarea><button type="button" class="botao sec" id="nota-guardar">Guardar nota</button>';
    if ((it.notas || []).length) {
      h += '<ul class="diario">' + it.notas.slice().reverse().map(function (n) {
        return '<li><small>' + new Date(n.em).toLocaleDateString('pt-BR') + '</small><p>' + f.esc(n.txt) + '</p><button type="button" class="link" data-apagar-nota="' + n.em + '" aria-label="Apagar esta nota">apagar</button></li>'; }).join('') + '</ul>';
    }
    h += '</div>';
    h += '<p class="nota-pe">' + (S.onde === 'conta' ? 'Seu plano fica guardado na sua conta e abre em qualquer aparelho.' : 'Seu plano fica guardado neste navegador.') +
      (it.etapa ? ' <button type="button" class="link" id="parar-de-seguir">Parar de acompanhar</button>' : '') + '</p>';
    return h;
  }

  /* Depois de arrematar: o que estava previsto, linha por linha, ao lado do que saiu de verdade. */
  var JA_E_MEU = ['arrematei', 'posse', 'reforma', 'fim'];
  function htmlRealizado(im, D, it) {
    var base = it.teto >= im.p ? it.teto : im.p;
    var v = Motor.viabilidade(im, I.premDe(im), E.ctx, { cenario: 'revender', lance: base, dividas: opcoes(im).dividas });
    var R = it.real || {}, prev = 0, real = 0, n = 0;
    var linhas = [['lance', 'Lance vencedor', v.lance], ['taxas', D.temLeiloeiro ? 'ITBI, cartório e leiloeiro' : 'ITBI e cartório', v.itbi + v.cartorio + v.leiloeiro],
      ['obra', 'Obra e desocupação', v.reforma + v.desocupacao], ['dividas', 'Dívidas pagas', v.dividas]];
    var h = '<table class="tabela pr"><thead><tr><th scope="col">Gasto</th><th scope="col">Previsto</th><th scope="col">Saiu de verdade (R$)</th></tr></thead><tbody>';
    linhas.forEach(function (l) {
      if (R[l[0]] != null) { prev += l[2]; real += R[l[0]]; n++; }
      h += '<tr><td>' + l[1] + '</td><td class="num">' + f.reais(l[2]) + '</td><td><input type="text" inputmode="decimal" autocomplete="off" data-real="' + l[0] + '" id="r-' + l[0] + '" value="' + milhar(R[l[0]]) + '" placeholder="ainda não" aria-label="' + l[1] + ': quanto saiu de verdade"></td></tr>';
    });
    h += '</tbody></table>';
    if (n) {
      var dif = real - prev;
      h += '<p class="nota-pe topo">Nas linhas preenchidas saíram <b class="num">' + f.reais(real) + '</b>. O previsto para elas era ' + f.reais(prev) + ': ' +
        (Math.abs(dif) < 1 ? 'bateu.' : '<b class="num">' + f.reais(Math.abs(dif)) + '</b> ' + (dif > 0 ? 'a mais.' : 'a menos.')) + '</p>';
    } else h += '<p class="nota-pe">O previsto usa ' + (it.teto >= im.p ? 'o seu teto de lance' : 'o preço mínimo') + ' e as premissas da aba Viabilidade. Preencha conforme for pagando.</p>';
    return h;
  }

  function htmlPainel(im, D) {
    return F.aba === 'viabilidade' ? painelViab(im, D) : F.aba === 'dividas' ? painelDividas(im, D) : F.aba === 'fotos' ? painelFotos(im) : F.aba === 'plano' ? painelPlano(im, D) : painelResumo(im, D);
  }
  function htmlPe(im) {
    var it = dados(), k = indiceDoModo(im), etapa = it.etapa && ETAPAS.filter(function (e) { return e.k === it.etapa; })[0];
    return '<button class="botao sec' + (etapa ? ' ligado' : '') + '" id="pe-seguir" aria-pressed="' + !!etapa + '" title="' + (etapa ? 'No seu quadro, em ' + etapa.nome : 'Guardar no seu quadro') + '">' + (etapa ? etapa.nome : 'Acompanhar') + '</button>' +
      '<a class="botao" href="' + I.linkCaixa(im) + '" target="_blank" rel="noopener noreferrer">' + (etapa && JA_E_MEU.indexOf(etapa.k) >= 0 ? 'Abrir o anúncio na Caixa' : CHAMADA[k]) + '</a>';
  }

  /* ---------- desenhar */
  function detalhe(im) { return Motor.detalhar(im, I.premDe(im), E.ctx); }

  function desenhar() {
    if (!I) return;                                  // os dados ainda não chegaram: a ficha é desenhada assim que chegarem
    var im = E.aberto, ficha = $('#ficha');
    if (!im || !ficha) return;
    var novo = F.im !== im;
    if (novo) {
      F.im = im; F.aba = 'resumo'; F.fotoK = 0; porFotos((Nuvem && Nuvem.fotosJaLidas(im.i)) || []); F.midia = F.fotos.length ? 'foto' : '3d';
      F.leitura = null; F.erroLeitura = ''; F.erroFoto = ''; F.premAberto = false; F.subindo = 0;
      var it = dados();
      F.cen = it.cen && NOME_CEN[it.cen] ? it.cen : 'revender'; F.fin = !!it.fin;
      if (it.teto > im.p) E.lance = it.teto;
      buscarFotos(im);
    }
    var pm = $('#premissas'); if (pm) F.premAberto = pm.open;
    var corpoAntigo = $('.ficha-corpo', ficha), rolagem = !novo && corpoAntigo ? corpoAntigo.scrollTop : 0;
    var D = detalhe(im);
    if (!(E.lance >= im.p)) E.lance = im.p;
    ficha.innerHTML = '<div class="ficha-corpo">' + htmlLote(im, D) + htmlAbas(im) + '<div class="aba-corpo" id="painel" role="tabpanel" aria-labelledby="aba-' + F.aba + '">' + htmlPainel(im, D) + '</div></div>' +
      '<div class="ficha-pe" id="ficha-pe">' + htmlPe(im) + '</div>';
    var corpo = $('.ficha-corpo', ficha);
    if (corpo) corpo.scrollTop = descendo() ? topoDasAbas() : rolagem;
    mostrarAbaEscolhida();
    E.fichaD = D;
    I.avisarPalco(im, D);
  }
  function mostrarAbaEscolhida() {
    var rol = $('#abas .abas-rol'), sel = rol && $('[aria-selected="true"]', rol);
    if (sel) rol.scrollLeft = Math.max(0, sel.offsetLeft - rol.offsetLeft - (rol.clientWidth - sel.offsetWidth) / 2);
  }
  /* Troca só o que mudou quando a pessoa mexe numa aba: o painel, as abas e o rodapé. O topo e o palco 3D ficam onde estão. */
  function pintar(comLote) {
    var im = F.im, ficha = $('#ficha');
    if (!im || E.aberto !== im || !ficha) return;
    if (comLote) return desenhar();
    var D = E.fichaD || detalhe(im), ativo = d.activeElement && d.activeElement.id, corpo = $('.ficha-corpo', ficha), rolagem = corpo ? corpo.scrollTop : 0;
    var pm = $('#premissas'); if (pm) F.premAberto = pm.open;
    var p = $('#painel', ficha), abas = $('#abas', ficha), pe = $('#ficha-pe', ficha);
    if (!p || !abas || !pe) return desenhar();
    abas.outerHTML = htmlAbas(im);
    mostrarAbaEscolhida();
    p.setAttribute('aria-labelledby', 'aba-' + F.aba);
    p.innerHTML = htmlPainel(im, D);
    pe.innerHTML = htmlPe(im);
    if (corpo) corpo.scrollTop = descendo() ? topoDasAbas() : rolagem;
    var el = ativo && d.getElementById(ativo);
    if (el && el.focus) el.focus({ preventScroll: true });
  }
  /* Onde a barra de abas fica quando não está presa em cima nem embaixo. */
  function topoDasAbas() {
    var corpo = $('#ficha .ficha-corpo'), p = $('#painel'), abas = $('#abas');
    if (!corpo || !p || !abas) return 0;
    return Math.max(0, Math.round(corpo.scrollTop + p.getBoundingClientRect().top - corpo.getBoundingClientRect().top - abas.offsetHeight));
  }
  /* A descida suave até o conteúdo da aba dura menos de um segundo. Se a ficha for repintada nesse meio-tempo
     (chegou uma foto, uma imagem falhou), mexer na rolagem cortaria a descida no meio: então ela termina de uma vez. */
  var descidaAte = 0;
  function descendo() { if (Date.now() < descidaAte) { descidaAte = 0; return true; } return false; }
  function irParaAba(aba, rolar) {
    if (!F.im) return;
    F.aba = aba;
    descidaAte = 0;
    pintar(false);
    var corpo = $('#ficha .ficha-corpo'), alvo = topoDasAbas();
    if (!corpo || rolar === false) return;
    if (corpo.scrollTop > alvo) corpo.scrollTop = alvo;                     // estava no meio de outra aba: começa esta do topo
    else if (corpo.scrollTop < alvo) {                                      // estava no lote: desce até o conteúdo da aba
      var calmo = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (corpo.scrollTo && !calmo) { descidaAte = Date.now() + 900; corpo.scrollTo({ top: alvo, behavior: 'smooth' }); } else corpo.scrollTop = alvo;
    }
  }
  function atualizarConta() {
    var im = F.im, alvo = $('#viab-res');
    if (!im || !alvo) return;
    $('#lance-v').textContent = f.reais(E.lance);
    alvo.innerHTML = htmlResultado(im, E.fichaD || detalhe(im));
  }
  function trocarMidia() {
    var caixa = $('#ficha-palco');
    if (!caixa) return;
    var antigo = $('#fp-foto', caixa), troca = $('.fp-troca', caixa);
    if (antigo) antigo.remove();
    if (troca) troca.remove();
    var molde = d.createElement('div');
    molde.innerHTML = htmlMidia();
    var novoFoto = $('#fp-foto', molde), novaTroca = $('.fp-troca', molde);
    if (novoFoto) caixa.appendChild(novoFoto);
    if (novaTroca) caixa.appendChild(novaTroca);
    caixa.setAttribute('data-midia', F.fotos.length && F.midia === 'foto' ? 'foto' : '3d');
  }
  function buscarFotos(im) {
    if (!Nuvem) return;
    Nuvem.fotos(im.i).then(function (lista) {
      if (F.im !== im) return;
      var antes = F.fotos.length, total = F.todas.length;
      porFotos(lista);
      if (!antes && F.fotos.length) F.midia = 'foto';
      trocarMidia();
      if (F.aba === 'fotos' || antes !== F.fotos.length || total !== F.todas.length) pintar(false);
    }, function () { /* sem fotos, a maquete segue no topo */ });
  }

  /* ---------- o que a pessoa guarda */
  function seguir(etapa) {
    var it = guardar({ etapa: etapa || 'olho' });
    I.avisar('Entrou no seu quadro, em ' + ETAPAS.filter(function (e) { return e.k === it.etapa; })[0].nome);
    I.marcarSeguidos();
  }
  function mudouDivida() {
    var im = F.im;
    I.recalcularUm(im);
    desenhar();
  }
  function enviarFotos(arquivos) {
    var im = F.im, lista = [].slice.call(arquivos || []).filter(function (a) { return /^image\/(jpeg|png|webp)$/.test(a.type); }).slice(0, 12);
    if (!im || !lista.length || !Nuvem) return;
    F.erroFoto = ''; F.subindo = lista.length; pintar(false);
    var seq = Promise.resolve();
    lista.forEach(function (a) {
      seq = seq.then(function () { return Nuvem.subirFoto(im.i, a); }).then(function (todas) {
        if (F.im !== im) return;
        porFotos(todas); F.subindo = Math.max(0, F.subindo - 1); F.midia = 'foto'; F.fotoK = Math.max(0, F.fotos.length - 1);
        trocarMidia(); pintar(false);
      });
    });
    seq.catch(function (e) {
      if (F.im !== im) return;
      var c = e && e.code;
      F.subindo = 0;
      F.erroFoto = c === 'too_large' ? 'A foto é grande demais. Mande uma menor.' : c === 'quota_or_state' ? 'O espaço de fotos desta página encheu.' : c === 'unsupported_type' ? 'Esse tipo de arquivo não entra. Use JPG, PNG ou WebP.' : 'Não deu para enviar a foto agora. Tente de novo em instantes.';
      pintar(false);
    });
  }

  /* ---------- a matrícula lida pelo Claude */
  var PDF_FONTES = [['jsdelivr', 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/'], ['unpkg', 'https://unpkg.com/pdfjs-dist@3.11.174/build/'], ['cdnjs', 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/']];
  var PDF_SOMA = 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e';
  var PDF_SOMA_MOTOR = 'sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2';
  var pdfP = null;
  function carregarPdf() {
    if (!pdfP) {
      var com = function (arq) { return PDF_FONTES.map(function (x) { return [x[0], x[1] + arq]; }); };
      // o motor do leitor entra como script comum e roda na própria página, sem abrir processo à parte
      pdfP = Radar.deFora('o leitor de PDF (motor)', com('pdf.worker.min.js'), PDF_SOMA_MOTOR, function () { return !!(window.pdfjsWorker && window.pdfjsWorker.WorkerMessageHandler); })
        .then(function () { return Radar.deFora('o leitor de PDF', com('pdf.min.js'), PDF_SOMA, function () { return !!window.pdfjsLib; }); })
        .then(function () { return window.pdfjsLib; });
      pdfP.catch(function () { pdfP = null; });
    }
    return pdfP;
  }
  function telaParaBlob(tela) { return new Promise(function (ok) { tela.toBlob(function (b) { ok(b); }, 'image/jpeg', 0.86); }); }
  /* Cada página do PDF vira imagem. Se couberem, em duas metades (letra maior para ler); senão, inteira;
     se ainda assim passar do limite, ficam a primeira e as últimas páginas, onde estão os atos mais recentes. */
  function paginasDoPdf(arquivo, maximo, aviso) {
    return carregarPdf().then(function (lib) {
      return arquivo.arrayBuffer().then(function (buf) { return lib.getDocument({ data: buf, isEvalSupported: false, disableFontFace: true }).promise; });
    }).then(function (doc) {
      var n = doc.numPages, metades = n * 2 <= maximo, quais = [], k;
      if (n <= maximo) for (k = 1; k <= n; k++) quais.push(k);
      else { quais.push(1); for (k = n - (maximo - 2); k <= n; k++) quais.push(k); }
      var imagens = [], textos = [], seq = Promise.resolve();
      quais.forEach(function (num, j) {
        seq = seq.then(function () { aviso('Abrindo a página ' + num + ' de ' + n); return doc.getPage(num); }).then(function (pg) {
          return pg.getTextContent().then(function (tc) {
            textos.push((tc.items || []).map(function (x) { return x.str; }).join(' '));
            var base = pg.getViewport({ scale: 1 }), escala = Math.min(2.4, 1500 / base.width), vp = pg.getViewport({ scale: escala });
            var tela = d.createElement('canvas'); tela.width = Math.round(vp.width); tela.height = Math.round(vp.height);
            return pg.render({ canvasContext: tela.getContext('2d'), viewport: vp }).promise.then(function () {
              if (!metades) return telaParaBlob(tela).then(function (b) { if (b) imagens.push(b); });
              var meio = Math.round(tela.height * 0.52), partes = [[0, meio], [tela.height - meio, meio]], s2 = Promise.resolve();
              partes.forEach(function (p) {
                s2 = s2.then(function () {
                  var c = d.createElement('canvas'); c.width = tela.width; c.height = p[1];
                  c.getContext('2d').drawImage(tela, 0, p[0], tela.width, p[1], 0, 0, tela.width, p[1]);
                  return telaParaBlob(c).then(function (b) { if (b) imagens.push(b); });
                });
              });
              return s2;
            });
          });
        });
      });
      return seq.then(function () {
        var texto = textos.join('\n\n').replace(/\s+/g, ' ').trim();
        return { imagens: imagens, texto: texto.length > 250 * quais.length ? texto.slice(0, 120000) : '', paginas: quais.length === n ? f.plural(n, 'página', 'páginas') : quais.length + ' das ' + n + ' páginas (a primeira e as últimas)' };
      });
    });
  }
  function pedidoDaMatricula(im, texto) {
    return 'Você vai ler uma matrícula de imóvel brasileira (certidão do registro de imóveis)' + (texto ? ', cujo texto está no fim desta mensagem' : ', nas imagens em anexo, na ordem das páginas') + '. ' +
      'O imóvel foi retomado e está à venda pela Caixa Econômica Federal.\n' +
      'Endereço do anúncio, para conferir se é o mesmo imóvel: ' + im.e + ', ' + im.b + ', ' + im.cid + '/' + im.uf + '.\n\n' +
      'Leia todos os atos (registros R- e averbações AV-) em ordem e responda SOMENTE com um objeto JSON, sem texto antes ou depois, neste formato:\n' +
      '{\n "confere": true, false ou null (o endereço da matrícula bate com o do anúncio? null se não der para saber),\n "matricula": "número da matrícula",\n "cartorio": "nome do cartório",\n' +
      ' "inscricao_imobiliaria": "número da inscrição do imóvel na prefeitura (IPTU), se aparecer",\n "area": "área privativa ou construída, como está escrita",\n' +
      ' "dono_atual": "quem é o proprietário pelo último ato de transmissão ou de consolidação",\n "consolidacao": "data da consolidação da propriedade em nome da Caixa",\n' +
      ' "onus": [ {"tipo": "penhora, arresto, indisponibilidade, hipoteca, alienação fiduciária, usufruto, ação judicial, caução, servidão ou cláusula", "ato": "AV-7", "quem": "credor ou autor (por exemplo: Condomínio X, Município de Y, Fazenda Nacional)", "valor": "valor escrito", "data": "dd/mm/aaaa", "situacao": "ativo", "cancelado" ou "incerto", "obs": "uma frase curta"} ],\n' +
      ' "alertas": ["até 5 frases curtas, em português simples, com o que um comprador precisa saber ou conferir"],\n "legivel": "boa", "parcial" ou "ruim"\n}\n' +
      'Regras: liste em "onus" TUDO o que pesa ou pesou sobre o imóvel. Um ônus só é "cancelado" se houver ato posterior cancelando ou baixando exatamente aquele ônus. ' +
      'A alienação fiduciária em favor da própria Caixa que terminou em consolidação conta como "cancelado". Na dúvida, "incerto". ' +
      'Penhoras de condomínio e de prefeitura (execução fiscal de IPTU) são as mais importantes: não deixe passar nenhuma. ' +
      'Não invente: o que não aparecer ou não estiver legível fica como "" (texto vazio).' + (texto ? '\n\nTEXTO DA MATRÍCULA:\n' + texto : '');
  }
  function cortar(v, n) { return typeof v === 'string' ? v.trim().slice(0, n) : typeof v === 'number' ? String(v) : ''; }
  function arrumarLeitura(r, paginas) {
    r = r && typeof r === 'object' && !Array.isArray(r) ? r : {};
    return {
      em: Date.now(), paginas: paginas, confere: r.confere === true ? true : r.confere === false ? false : null,
      matricula: cortar(r.matricula, 40), cartorio: cortar(r.cartorio, 120), inscricao: cortar(r.inscricao_imobiliaria, 60), area: cortar(r.area, 60),
      dono: cortar(r.dono_atual, 160), consolidacao: cortar(r.consolidacao, 40),
      onus: (Array.isArray(r.onus) ? r.onus : []).slice(0, 30).map(function (o) {
        o = o && typeof o === 'object' ? o : {};
        var s = cortar(o.situacao, 12).toLowerCase();
        return { tipo: cortar(o.tipo, 60), ato: cortar(o.ato, 20), quem: cortar(o.quem, 140), valor: cortar(o.valor, 60), data: cortar(o.data, 20),
                 situacao: s === 'ativo' || s === 'cancelado' ? s : 'incerto', obs: cortar(o.obs, 220) };
      }),
      alertas: (Array.isArray(r.alertas) ? r.alertas : []).slice(0, 5).map(function (a) { return cortar(a, 260); }).filter(Boolean),
      legivel: /^(boa|parcial|ruim)$/.test(r.legivel) ? r.legivel : 'parcial'
    };
  }
  function lerMatricula(arquivos) {
    var im = F.im, lista = [].slice.call(arquivos || []), S = Nuvem.estado();
    if (!im || !lista.length || F.leitura) return;
    var maximo = S.iaImagens && S.iaImagens.maxCount > 0 ? S.iaImagens.maxCount : 0;
    var controle = new AbortController();
    F.leitura = { passo: 'Abrindo o arquivo', detalhe: '', controle: controle }; F.erroLeitura = '';
    var passo = function (t, det) { if (F.im === im && F.leitura) { F.leitura.passo = t; F.leitura.detalhe = det || ''; var alvo = $('.ia-estado b'); if (alvo) { alvo.textContent = t; alvo.nextSibling.textContent = det || 'Pode levar um ou dois minutos.'; } } };
    pintar(false);
    var pdf = lista.filter(function (a) { return a.type === 'application/pdf' || /\.pdf$/i.test(a.name || ''); })[0];
    var fotos = lista.filter(function (a) { return /^image\/(jpeg|png|webp)$/.test(a.type); });
    var preparo = pdf ? paginasDoPdf(pdf, Math.max(2, maximo || 6), passo) : Promise.resolve({ imagens: fotos.slice(0, maximo || 0), texto: '', paginas: f.plural(Math.min(fotos.length, maximo || fotos.length), 'imagem', 'imagens') });
    preparo.then(function (p) {
      if (controle.signal.aborted) throw { code: 'cancelled' };
      if (!p.texto && !p.imagens.length) throw { code: 'sem_paginas' };
      if (!p.texto && !maximo) throw { code: 'images_unavailable' };
      passo('O Claude está lendo a matrícula', p.texto ? 'Texto de ' + p.paginas + '.' : p.paginas + ', em ' + f.plural(Math.min(p.imagens.length, maximo), 'imagem', 'imagens') + '.');
      var op = { signal: controle.signal, modelTier: 'default' };
      if (!p.texto) op.images = p.imagens.slice(0, maximo);
      return Nuvem.perguntar(pedidoDaMatricula(im, p.texto), op).then(function (r) { return arrumarLeitura(r, p.paginas); });
    }).then(function (mat) {
      if (F.im !== im) return;
      F.leitura = null;
      var parcial = { mat: mat };
      Nuvem.gravar(im.i, Object.assign(Nuvem.item(im.i) && Nuvem.item(im.i).snap ? {} : { snap: retrato(im) }, parcial));
      pintar(false);
    }).catch(function (e) {
      if (F.im !== im) return;
      var c = e && e.code;
      F.leitura = null;
      // sem permissão ou sem o recurso nesta visita: a leitura por IA some até a página ser aberta de novo
      var semIa = ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].indexOf(c) >= 0;
      if (semIa) Nuvem.estado().ia = false;
      F.erroLeitura = c === 'cancelled' ? '' : c === 'not_granted' ? 'Sem a sua permissão para usar o Claude nesta página, a leitura por IA fica desligada nesta visita.'
        : semIa ? 'A leitura por IA não está disponível para esta conta nesta página.'
        : c === 'session_expired' ? 'Sua sessão no Claude expirou. Entre de novo e tente outra vez.'
        : c === 'rate_limited' ? 'Você chegou ao limite de uso do Claude por agora. Tente mais tarde.'
        : c === 'images_unavailable' ? 'Aqui não dá para mandar imagens ao Claude. Abra a página no aplicativo do Claude ou envie um PDF com texto.'
        : c === 'image_rejected' ? 'O Claude não aceitou as imagens. Tente um arquivo menor ou outro formato.'
        : c === 'sem_paginas' ? 'Não achei páginas nesse arquivo. Escolha o PDF da matrícula ou fotos das páginas.'
        : c === 'prompt_too_large' ? 'A matrícula é longa demais para ler de uma vez. Envie só as últimas páginas, onde ficam os atos mais recentes.'
        : c === 'invalid_json' || c === 'refused' || c === 'empty_completion' ? 'O Claude não devolveu uma leitura aproveitável. Tente de novo ou envie fotos mais nítidas.'
        : /pdf/i.test((e && e.message) || '') ? 'O leitor de PDF não carregou. Tente de novo ou envie as páginas como foto.'
        : 'A leitura falhou agora. Tente de novo em instantes.';
      if (window.Radar.anotar) Radar.anotar('matrícula: ' + (c || (e && e.message) || 'falha'));
      pintar(false);
    });
  }

  /* ---------- toques */
  function ligar() {
    var ficha = $('#ficha');
    ficha.addEventListener('click', function (e) {
      var alvo = e.target, im = F.im, b;
      if (alvo.closest('#fechar-ficha') || alvo.closest('[data-fechar]')) { I.fecharFicha(); return; }
      if (!im) return;
      if ((b = alvo.closest('[data-aba]'))) { irParaAba(b.getAttribute('data-aba'), true); return; }
      if ((b = alvo.closest('[data-midia]'))) { F.midia = b.getAttribute('data-midia'); trocarMidia(); return; }
      if ((b = alvo.closest('[data-foto]'))) { if (F.fotos.length) { F.fotoK = (F.fotoK + (+b.getAttribute('data-foto')) + F.fotos.length) % F.fotos.length; trocarMidia(); } return; }
      if ((b = alvo.closest('[data-ver]'))) {
        var qual = b.getAttribute('data-ver'), onde = F.fotos.map(function (x) { return x.id; }).indexOf(qual);
        if (onde >= 0) { F.fotoK = onde; F.midia = 'foto'; trocarMidia(); $('#ficha .ficha-corpo').scrollTop = 0; }
        return;
      }
      if ((b = alvo.closest('[data-tirar]'))) {
        var idFoto = b.getAttribute('data-tirar');
        if (b.getAttribute('data-certeza') !== '1') { b.setAttribute('data-certeza', '1'); b.textContent = 'apagar?'; b.classList.add('certeza'); return; }
        Nuvem.tirarFoto(im.i, idFoto).then(function (lista) { if (F.im !== im) return; F.fotoK = 0; porFotos(lista); if (!F.fotos.length) F.midia = '3d'; trocarMidia(); pintar(false); },
          function () { F.erroFoto = 'Não deu para apagar a foto agora.'; pintar(false); });
        return;
      }
      if ((b = alvo.closest('[data-cen]'))) { F.cen = b.getAttribute('data-cen'); if (Nuvem && Nuvem.item(im.i)) guardar({ cen: F.cen }); pintar(false); return; }
      if ((b = alvo.closest('[data-fin]'))) { F.fin = b.getAttribute('data-fin') === '1'; if (Nuvem && Nuvem.item(im.i)) guardar({ fin: F.fin }); pintar(false); return; }
      if ((b = alvo.closest('[data-regra]'))) { guardar({ div: Object.assign({}, dados().div || {}, { regra: b.getAttribute('data-regra') }) }); mudouDivida(); return; }
      if (alvo.closest('#div-pior')) {
        var dv = divDe(im), teto = Math.floor(dv.teto);
        guardar({ div: Object.assign({}, dados().div || {}, { iptu: Math.max(0, teto - 1), cond: im.g === 2 ? 0 : teto }) }); mudouDivida(); return;
      }
      if (alvo.closest('#div-limpar')) {
        var dd = Object.assign({}, dados().div || {}), ll = Object.assign({}, dados().lista || {});
        delete dd.iptu; delete dd.cond; delete ll.iptu; delete ll.cond;         // sem os valores, os dois itens da lista voltam a ficar por conferir
        guardar({ div: dd, lista: ll }); mudouDivida(); return;
      }
      if (alvo.closest('#copiar-msg')) { I.copiar(mensagemAoCorretor(im), 'Mensagem copiada'); return; }
      if (alvo.closest('#copiar-insc')) { I.copiar((dados().mat || {}).inscricao || '', 'Inscrição copiada'); return; }
      if (alvo.closest('#ia-parar')) { if (F.leitura && F.leitura.controle) F.leitura.controle.abort(); return; }
      if (alvo.closest('#seguir') || alvo.closest('#pe-seguir')) {
        if (dados().etapa) irParaAba('plano', true); else { seguir('olho'); pintar(false); }
        return;
      }
      if (alvo.closest('#parar-de-seguir')) { guardar({ etapa: undefined }); I.marcarSeguidos(); I.avisar('Saiu do seu quadro. O que você anotou continua guardado.'); pintar(false); return; }
      if (alvo.closest('#usar-teto')) {
        var t = Math.floor(Motor.tetoParaMeta(im, I.premDe(im), E.ctx, opcoes(im)) / 100) * 100;
        if (!(t >= im.p)) return;
        E.lance = t;
        guardar({ teto: t, lista: Object.assign({}, dados().lista || {}, { teto: true }) }); pintar(false); return;
      }
      if (alvo.closest('#nota-guardar')) {
        var caixa = $('#nota-txt'), txt = caixa ? caixa.value.trim().slice(0, 2000) : '';
        if (!txt) { if (caixa) caixa.focus(); return; }
        guardar({ notas: (dados().notas || []).concat([{ em: Date.now(), txt: txt }]).slice(-200) }); pintar(false); return;
      }
      if ((b = alvo.closest('[data-apagar-nota]'))) { var em = +b.getAttribute('data-apagar-nota'); guardar({ notas: (dados().notas || []).filter(function (n) { return n.em !== em; }) }); pintar(false); return; }
      if ((b = alvo.closest('[data-ir]'))) { location.hash = b.getAttribute('data-ir'); return; }
      var viz = alvo.closest('.vizinhos button');
      if (viz) { I.abrirFicha(E.imoveis[+viz.dataset.k], { semMover: true }); return; }
      if (alvo.closest('#ver-ponto')) { E.filtro.ponto = im.loc; I.aplicarFiltros(); E.semLimites = true; I.atualizarLista(true); return; }
      if (alvo.closest('#copiar')) { I.copiar(I.resumoEmTexto(im)); return; }
      if (alvo.closest('#em-volta')) { $('#raio-km').value = 3; I.rotulosDasFaixas(); I.definirRaio(im.la, im.lo); return; }
      if (alvo.closest('#restaurar')) { E.prem = Object.assign({}, Motor.PADRAO); I.premissasMudaram(); }
    });
    ficha.addEventListener('input', function (e) {
      if (e.target.id === 'lance') { E.lance = +e.target.value; atualizarConta(); }
    });
    ficha.addEventListener('change', function (e) {
      var alvo = e.target, im = F.im, k;
      if (!im) return;
      if (alvo.id === 'ia-arquivo') { lerMatricula(alvo.files); alvo.value = ''; return; }
      if (alvo.id === 'foto-arquivo') { enviarFotos(alvo.files); alvo.value = ''; return; }
      if (alvo.id === 'etapa') { guardar({ etapa: alvo.value }); I.marcarSeguidos(); pintar(false); return; }
      if ((k = alvo.getAttribute('data-feito'))) {
        var lista = Object.assign({}, dados().lista || {}); if (alvo.checked) lista[k] = true; else delete lista[k];
        guardar({ lista: lista }); pintar(false); return;
      }
      if ((k = alvo.getAttribute('data-real'))) {
        var real = Object.assign({}, dados().real || {}), pago = moeda(alvo.value);
        if (pago == null) delete real[k]; else real[k] = pago;
        guardar({ real: real }); pintar(false); return;
      }
      if ((k = alvo.getAttribute('data-meu'))) {
        var v = moeda(alvo.value);
        if (k === 'iptu' || k === 'cond') {
          var dv = Object.assign({}, dados().div || {}), feito = Object.assign({}, dados().lista || {});
          if (v == null) { delete dv[k]; delete feito[k]; } else { dv[k] = v; feito[k] = true; }
          guardar({ div: dv, lista: feito }); mudouDivida(); return;
        }
        if (k === 'teto') {
          var feito2 = Object.assign({}, dados().lista || {}); if (v > 0) feito2.teto = true;
          guardar({ teto: v > 0 ? v : undefined, lista: feito2 }); if (v >= im.p) E.lance = v; pintar(false); return;
        }
        var parcial = {}; parcial[k] = v > 0 ? v : undefined;
        guardar(parcial); pintar(false); return;
      }
      if ((k = alvo.dataset && alvo.dataset.p)) {
        var n = parseFloat(String(alvo.value).replace(',', '.'));
        if (!isFinite(n) || n < 0) { alvo.value = E.prem[k]; return; }
        if (k === 'reforma') n = Math.min(3, Math.max(0, Math.round(n)));
        if (k === 'price') n = n ? 1 : 0;
        if ((k === 'cambio' || k === 'anosFin' || k === 'horizonte') && n <= 0) { alvo.value = E.prem[k]; return; }
        if (k === 'anosFin') n = Math.min(35, Math.round(n));
        if (k === 'horizonte') n = Math.min(30, Math.round(n));
        if (k === 'entrada' || k === 'vacancia' || k === 'admin') n = Math.min(95, n);
        E.prem[k] = n;
        I.premissasMudaram();
      }
    });
    // foto que não carrega (os eventos de erro não sobem: é preciso ouvir na descida)
    ficha.addEventListener('error', function (e) {
      var img = e.target, id = img && img.getAttribute && img.getAttribute('data-fid');
      if (!id || ruins.has(id) || !F.im) return;
      ruins.add(id);
      porFotos(F.todas);
      if (!F.fotos.length) F.midia = '3d';
      trocarMidia();
      if (F.aba === 'fotos') pintar(false);
      else { var abas = $('#abas'); if (abas) { abas.outerHTML = htmlAbas(F.im); mostrarAbaEscolhida(); } }
    }, true);
    // arrastar fotos para a aba Fotos
    ficha.addEventListener('dragover', function (e) { if (e.target.closest && e.target.closest('#soltar')) { e.preventDefault(); e.target.closest('#soltar').classList.add('em-cima'); } });
    ficha.addEventListener('dragleave', function (e) { var s = e.target.closest && e.target.closest('#soltar'); if (s) s.classList.remove('em-cima'); });
    ficha.addEventListener('drop', function (e) {
      var s = e.target.closest && e.target.closest('#soltar');
      if (!s) return;
      e.preventDefault(); s.classList.remove('em-cima');
      if (e.dataTransfer && e.dataTransfer.files) enviarFotos(e.dataTransfer.files);
    });
    if (Nuvem) Nuvem.aoMudar(function (id) {
      if (id === null && F.im) { if (F.aba === 'dividas' || F.aba === 'fotos' || F.aba === 'plano') pintar(false); buscarFotos(F.im); }
    });
  }

  window.Ficha = {
    desenhar: desenhar, pintar: pintar, aba: irParaAba, fechou: function () { if (F.leitura && F.leitura.controle) F.leitura.controle.abort(); F.im = null; },
    ETAPAS: ETAPAS, progresso: progresso, retrato: retrato, estado: function () { return F; }
  };
  Radar.quando(function (api) { I = api.i; E = I.E; f = I.fmt; ligar(); if (E.aberto) desenhar(); });
})();
