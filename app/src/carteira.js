/* Meus imóveis: o quadro de quem está comprando.
   Cada imóvel que a pessoa acompanha é um cartão. As colunas são as etapas, do primeiro olhar até vender ou alugar.
   Arrastar o cartão muda a etapa. O que aparece aqui é o que a pessoa guardou na ficha (aba Meu plano). */
(function () {
  'use strict';
  var d = document;
  if (!window.Radar || !window.Ficha || !window.Nuvem) return;
  var I = null, E = null, f = null, modo = 'quadro', verArquivo = false, pedido = 0, chegou = null, semCapa = new Set();
  function $(s, el) { return (el || d).querySelector(s); }
  var ETAPAS = Ficha.ETAPAS;
  var DESENHO = [
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V4h9v17M15 9h3v12M9 8h3M9 12h3M9 16h3"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17l4-9h8l4 9zM4 17h16M10 8l-1 9M14 8l1 9"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10l1-5h14l1 5M5 10v10h14V10M4 10h16M9 20v-5h6v5"/></svg>'
  ];

  /* Um cartão por imóvel acompanhado. Se o imóvel saiu da lista da Caixa, vale o retrato guardado na hora de acompanhar. */
  function cartoes() {
    return Nuvem.todos().filter(function (x) { return x.v.etapa; }).map(function (x) {
      var im = E.porId.get(x.id), s = x.v.snap || {};
      return {
        id: x.id, it: x.v, im: im || null,
        titulo: im ? I.tituloCurto(im) : (s.t || 'Imóvel ' + x.id),
        onde: im ? im.b + ', ' + I.ondeCurto(im) : [s.b, s.cid && s.uf ? s.cid + ', ' + s.uf : s.cid].filter(Boolean).join(', '),
        p: im ? im.p : (+s.p || 0), a: im ? im.a : (+s.a || 0), g: im ? im.g : (+s.g || 0),
        modo: im ? (I.MODO_CURTO[I.N(im.modo)] || im.modo) : (s.modo || ''),
        nota: im ? im.nota : null
      };
    }).sort(function (x, y) { return (y.it.em || 0) - (x.it.em || 0); });
  }
  function divida(c) {
    if (!c.im || !c.it.div) return null;
    var dv = Motor.dividas(c.im, E.ctx, c.it.div);
    return dv.informado ? dv : null;
  }

  function realizado(it) {                           // soma do que a pessoa disse que já pagou; vazio se nada foi preenchido
    var r = it.real || {}, ks = Object.keys(r);
    return ks.length ? ks.reduce(function (a, k) { return a + (+r[k] || 0); }, 0) : '';
  }
  function htmlCartao(c) {
    var pr = Ficha.progresso(c.it, c.g), capa = semCapa.has(c.id) ? null : Nuvem.capa(c.id), dv = divida(c);
    var notas = (c.it.notas || []).length;
    var pago = realizado(c.it), dono = ['arrematei', 'posse', 'reforma', 'fim'].indexOf(c.it.etapa) >= 0;   // depois de arrematar, o cartão mostra o que já saiu do bolso
    var h = '<article class="q-cartao' + (c.im ? '' : ' fora') + '" draggable="true" data-id="' + f.esc(c.id) + '" data-g="' + (+c.g || 0) + '" tabindex="0" aria-label="' + f.esc(c.titulo + ', ' + c.onde) + '">';
    h += '<div class="q-capa">' + (capa ? '<img src="' + f.esc(capa.url) + '" alt="" loading="lazy">' : DESENHO[c.g] || DESENHO[0]) + '</div>';
    if (c.it.etapa === 'mcf' && c.it.mcf && c.it.mcf.pedido_em) h += '<p class="q-mcf-status">Pedido enviado em ' + new Date(c.it.mcf.pedido_em).toLocaleDateString('pt-BR') + '. O time da MCF entra em contato.</p>';
    var vm = Ficha.vereditoDaMatricula(c.it.mat);
    h += '<div class="q-txt"><b>' + f.esc(c.titulo) + '</b><span>' + f.esc(c.onde) + '</span>' +
      (vm ? '<span class="q-mat v-' + vm + '">Matrícula: ' + Ficha.VEREDITO[vm].curto + '</span>' : '') + '</div>';
    h += '<dl class="q-num"><div><dt>Mínimo</dt><dd class="num">' + (c.p ? f.curto(c.p) : 'sem valor') + '</dd></div>' +
      (dono ? '<div><dt>Já saiu</dt><dd class="num' + (pago !== '' ? '' : ' falta') + '">' + (pago !== '' ? f.curto(pago) : 'anotar') + '</dd></div>'
            : '<div><dt>Meu teto</dt><dd class="num' + (c.it.teto ? '' : ' falta') + '">' + (c.it.teto ? f.curto(c.it.teto) : 'definir') + '</dd></div>') +
      '<div><dt>Dívidas</dt><dd class="num' + (dv ? '' : ' falta') + '">' + (dv ? f.curto(dv.comprador) : 'conferir') + '</dd></div></dl>';
    h += '<div class="q-barra" title="' + pr.feito + ' de ' + pr.total + ' itens conferidos"><i style="width:' + (pr.total ? pr.feito / pr.total * 100 : 0).toFixed(0) + '%"></i></div>';
    h += '<div class="q-pe"><span>' + pr.feito + ' de ' + pr.total + ' conferidos' + (notas ? ', ' + f.plural(notas, 'nota', 'notas') : '') + '</span>' +
      (c.nota != null ? '<em class="num" title="Nota do Radar">' + c.nota + '</em>' : '<em class="fora">saiu da lista</em>') + '</div>';
    h += '<label class="q-mover"><span>Mover para</span><select data-mover="' + f.esc(c.id) + '" aria-label="Mover ' + f.esc(c.titulo) + ' para outra etapa">' +
      ETAPAS.map(function (e) { return '<option value="' + e.k + '"' + (c.it.etapa === e.k ? ' selected' : '') + '>' + e.nome + '</option>'; }).join('') + '</select></label>';
    return h + '</article>';
  }

  /* "Quero que a MCF resolva pra mim": serviço pago. As regras completas estão em docs/ecossistema-radar-mcf.md. */
  var TABELA_MCF = [
    ['Parecer do imóvel', 'R$ 990', 'Matrícula, edital, ocupação, dívidas e lance máximo validado, em 3 dias úteis. Abatido se contratar a assessoria.'],
    ['Arremate assistido', '4% do arremate, mínimo R$ 5.500', 'Cadastro, proposta ou lance, boletos, ITBI, contrato e registro. Só paga se arrematar.'],
    ['Retomada amigável', 'R$ 2.900', 'Notificação e acordo de saída com o ocupante, em 30 dias.'],
    ['Retomada judicial', 'R$ 5.900, custas à parte', 'Ação de imissão na posse até a troca da fechadura. Os R$ 2.900 da amigável são abatidos.'],
    ['Chave na mão', '6% do arremate, mínimo R$ 9.500', 'Parecer, arremate e retomada com um só responsável. Nunca passa do arremate assistido mais R$ 4.900.'],
    ['Reforma', '15% sobre a obra', 'Orçamento, compra, equipe e medições com fotos.'],
    ['Venda ou locação', 'Corretagem da praça', 'Só no fechamento.']
  ];
  var REGRAS_MCF = [
    'Você nunca paga duas vezes pela mesma etapa e só paga percentual se arrematar.',
    'O lance nunca passa do teto do parecer sem a sua autorização por escrito.',
    'A base do percentual é o valor do arremate, nunca o da avaliação.',
    'A retomada começa sempre pela via amigável.',
    'Fora dos preços: comissão do leiloeiro, ITBI, cartório, custas, o que for pago ao ocupante e as dívidas do imóvel.',
    'A parte jurídica é feita por escritório de advocacia parceiro, contratado direto por você.',
    'A assessoria é de meio: não há garantia de arremate, de prazo judicial nem de valor de venda.'
  ];
  function htmlServicoMcf() {
    return '<div class="q-mcf-box"><p class="q-mcf-pago">Serviço pago</p><p>Solte aqui o imóvel e o time da MCF assume: parecer, lance, papelada, desocupação, reforma e venda ou aluguel. Você contrata só as etapas que quiser.</p>' +
      '<details class="q-mcf-regras"><summary>Preços e regras</summary><dl>' + TABELA_MCF.map(function (t) { return '<div><dt>' + t[0] + '</dt><dd class="q-mcf-preco">' + t[1] + '</dd><dd>' + t[2] + '</dd></div>'; }).join('') + '</dl>' +
      '<ul>' + REGRAS_MCF.map(function (r) { return '<li>' + r + '</li>'; }).join('') + '</ul><p class="q-mcf-pe">Tabela para parceiro MCF com assinatura ativa do Radar. Cada imóvel tem contrato próprio.</p></details></div>';
  }

  function htmlQuadro(todos) {
    var cols = ETAPAS.filter(function (e) { return !e.arquivo || verArquivo; });
    return '<div class="q-colunas" id="q-colunas">' + cols.map(function (e) {
      var meus = todos.filter(function (c) { return c.it.etapa === e.k; });
      var soma = meus.reduce(function (a, c) { return a + (c.it.teto || c.p || 0); }, 0);
      // coluna sem imóvel fica estreita, para o quadro inteiro caber na tela; continua aceitando um cartão solto nela
      if (e.mcf) return '<section class="q-coluna q-mcf" data-etapa="' + e.k + '" aria-label="' + e.nome + '">' +
        '<header><h3><span>' + e.nome + '</span><small class="num">' + meus.length + '</small></h3></header>' + htmlServicoMcf() +
        '<div class="q-pilha">' + (meus.map(htmlCartao).join('') || '<p class="q-vaga">Solte o imóvel aqui</p>') + '</div></section>';
      return '<section class="q-coluna' + (e.k === 'arrematei' ? ' virada' : '') + (meus.length ? '' : ' vazia') + '" data-etapa="' + e.k + '" aria-label="' + e.nome + '" title="' + f.esc(e.frase) + '">' +
        '<header><h3><span>' + e.nome + '</span><small class="num">' + meus.length + '</small></h3>' + (meus.length ? '<p>' + f.curto(soma) + ' em jogo</p>' : '') + '</header>' +
        '<div class="q-pilha">' + (meus.map(htmlCartao).join('') || '<p class="q-vaga">Solte aqui</p>') + '</div></section>';
    }).join('') + '</div>';
  }
  function htmlLista(todos) {
    var visiveis = todos.filter(function (c) { return verArquivo || c.it.etapa !== 'desisti'; });
    return '<div class="q-tabela-caixa"><table class="q-tabela"><thead><tr><th>Imóvel</th><th>Etapa</th><th>Mínimo</th><th>Meu teto</th><th>Dívidas com você</th><th>Conferido</th><th>Nota</th></tr></thead><tbody>' +
      visiveis.map(function (c) {
        var pr = Ficha.progresso(c.it, c.g), dv = divida(c);
        return '<tr data-id="' + f.esc(c.id) + '"><td><button type="button" class="link abrir">' + f.esc(c.titulo) + '</button><small>' + f.esc(c.onde) + '</small></td>' +
          '<td><select data-mover="' + f.esc(c.id) + '" aria-label="Etapa">' + ETAPAS.map(function (e) { return '<option value="' + e.k + '"' + (c.it.etapa === e.k ? ' selected' : '') + '>' + e.nome + '</option>'; }).join('') + '</select></td>' +
          '<td class="num">' + (c.p ? f.reais(c.p) : '') + '</td><td class="num">' + (c.it.teto ? f.reais(c.it.teto) : 'definir') + '</td><td class="num">' + (dv ? f.reais(dv.comprador) : 'conferir') + '</td>' +
          '<td class="num">' + pr.feito + ' de ' + pr.total + '</td><td class="num">' + (c.nota != null ? c.nota : 'saiu da lista') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function desenhar() {
    var caixa = $('#quadro');
    if (!caixa || !I) return;
    var todos = cartoes(), ativos = todos.filter(function (c) { return c.it.etapa !== 'desisti'; }), arquivados = todos.length - ativos.length;
    var soma = ativos.reduce(function (a, c) { return a + (c.it.teto || c.p || 0); }, 0);
    var ganhos = ativos.filter(function (c) { return ['arrematei', 'posse', 'reforma', 'fim'].indexOf(c.it.etapa) >= 0; }).length;
    var S = Nuvem.estado();
    $('#q-resumo').innerHTML = ativos.length
      ? '<b class="num">' + f.plural(ativos.length, 'imóvel', 'imóveis') + '</b><span>' + f.curto(soma) + ' em jogo, pelo seu teto ou pelo preço mínimo' + (ganhos ? '; ' + f.plural(ganhos, 'arrematado', 'arrematados') : '') + '</span>'
      : '<b>Nenhum imóvel por aqui ainda</b><span>O que você acompanhar aparece neste quadro</span>';
    $('#q-modo-quadro').setAttribute('aria-pressed', modo === 'quadro');
    $('#q-modo-lista').setAttribute('aria-pressed', modo === 'lista');
    $('#q-arquivo').hidden = !arquivados;
    $('#q-arquivo').setAttribute('aria-pressed', verArquivo);
    $('#q-arquivo').textContent = verArquivo ? 'Esconder os desistidos' : 'Ver os ' + arquivados + ' desistidos';
    $('#q-baixar').hidden = !(I.baixar() && todos.length);
    $('#q-onde').textContent = S.onde === 'conta' ? 'Guardado na sua conta.' : 'Guardado neste navegador.';
    var corpo = $('#q-corpo');
    if (!todos.length) {
      corpo.innerHTML = '<div class="q-vazio"><h3>Seu quadro começa no radar</h3><p>Abra um imóvel e toque em Acompanhar. Ele entra aqui em “De olho” e anda de coluna conforme você avança: análise, lance, arrematação, papelada, reforma e venda ou aluguel.</p>' +
        '<ul><li>Em cada cartão ficam o seu teto de lance, as dívidas que sobram para você e a lista de conferência.</li><li>Arraste o cartão para mudar de etapa.</li><li>As notas e as fotos ficam na ficha do imóvel.</li></ul>' +
        '<button type="button" class="botao" data-tela="radar">Procurar imóveis no radar</button></div>';
      return;
    }
    var rolagem = $('#q-colunas') ? $('#q-colunas').scrollLeft : 0;
    corpo.innerHTML = modo === 'lista' ? htmlLista(todos) : htmlQuadro(todos);
    if ($('#q-colunas')) $('#q-colunas').scrollLeft = rolagem;
    if (chegou) {                                     // o cartão que acabou de mudar de etapa aparece na tela e pisca uma vez
      var cartao = corpo.querySelector('.q-cartao[data-id="' + chegou + '"]');
      chegou = null;
      if (cartao) { cartao.classList.add('chegou'); if (cartao.scrollIntoView) cartao.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
    }
  }
  function mostrar() { cancelAnimationFrame(pedido); pedido = requestAnimationFrame(desenhar); }

  /* Pedir para a MCF resolver: confirma que é serviço pago, grava o pedido no imóvel (é o que o CRM lê) e avisa o aplicativo. */
  function pedirMcf(id, depois) {
    var it = Nuvem.item(id) || {}, c = cartoes().filter(function (x) { return x.id === id; })[0];
    var fundo = document.createElement('div');
    fundo.className = 'q-modal';
    fundo.innerHTML = '<div class="q-modal-caixa" role="dialog" aria-modal="true" aria-labelledby="q-modal-t"><h3 id="q-modal-t">Quero que a MCF resolva pra mim</h3>' +
      '<p>' + (c ? '<b>' + f.esc(c.titulo) + '</b>, ' + f.esc(c.onde) + '. ' : '') + 'Este é um serviço pago. O time da MCF recebe o pedido, entra em contato e monta com você o que entra: parecer, arremate, retomada, reforma e venda ou aluguel, cada um com o preço da tabela.</p>' +
      '<p class="q-modal-pe">Nada é cobrado agora. O valor só é combinado no contrato do imóvel.</p>' +
      '<div class="q-modal-botoes"><button type="button" class="botao" data-q="sim">Pedir para a MCF</button><button type="button" class="botao sec" data-q="nao">Agora não</button></div></div>';
    document.body.appendChild(fundo);
    var fechar = function () { fundo.remove(); document.removeEventListener('keydown', tecla); };
    var tecla = function (e) { if (e.key === 'Escape') fechar(); };
    document.addEventListener('keydown', tecla);
    fundo.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-q]');
      if (e.target === fundo || (b && b.getAttribute('data-q') === 'nao')) { fechar(); mostrar(); return; }
      if (!b) return;
      var pedido = { pedido_em: new Date().toISOString(), etapa_antes: it.etapa || 'olho', status: 'pedido' };
      chegou = id;
      Nuvem.gravar(id, { etapa: 'mcf', mcf: pedido });
      if (window.RADAR_CFG && RADAR_CFG.avisarMcf) RADAR_CFG.avisarMcf({ imovel: id, titulo: c ? c.titulo : '', onde: c ? c.onde : '', preco_minimo: c ? c.p : null, teto: it.teto || null, pedido_em: pedido.pedido_em });
      fechar();
      I.avisar('Pedido enviado. O time da MCF entra em contato.');
      I.marcarSeguidos();
      if (depois) depois();
    });
    setTimeout(function () { var b = fundo.querySelector('[data-q="sim"]'); if (b) b.focus(); }, 0);
  }

  function mover(id, etapa) {
    var it = Nuvem.item(id);
    if (!it || it.etapa === etapa) return;
    if (etapa === 'mcf') { pedirMcf(id); return; }
    chegou = id;
    // saindo do pedido à MCF: fica registrado, para o time ver no CRM que a pessoa retirou
    Nuvem.gravar(id, it.etapa === 'mcf' && it.mcf ? { etapa: etapa, mcf: Object.assign({}, it.mcf, { status: 'retirado', retirado_em: new Date().toISOString() }) } : { etapa: etapa });
    var e = ETAPAS.filter(function (x) { return x.k === etapa; })[0];
    I.avisar('Foi para ' + (e ? e.nome : etapa));
    I.marcarSeguidos();
  }
  function abrir(id) {
    if (!E.porId.get(id)) { I.avisar('Este imóvel saiu da lista da Caixa. O que você anotou continua no cartão.'); return; }
    location.hash = 'imovel-' + id;
    setTimeout(function () { if (E.aberto && E.aberto.i === id) Ficha.aba('plano', false); }, 60);
  }

  function celula(v) {
    if (typeof v === 'number') return isFinite(v) ? String(Math.round(v * 100) / 100).replace('.', ',') : '';
    var t = String(v == null ? '' : v);
    if (/^[=+\-@]/.test(t)) t = "'" + t;
    return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }
  function baixar() {
    var salvar = I.baixar(), todos = cartoes();
    if (!salvar || !todos.length) return;
    var linhas = [['numero_imovel', 'etapa', 'imovel', 'onde', 'modalidade', 'preco_minimo', 'avaliacao_caixa', 'meu_teto', 'iptu_atrasado', 'condominio_atrasado', 'dividas_com_voce', 'gasto_realizado', 'matricula', 'itens_conferidos', 'notas', 'anuncio'].join(';')];
    todos.forEach(function (c) {
      var pr = Ficha.progresso(c.it, c.g), dv = divida(c), e = ETAPAS.filter(function (x) { return x.k === c.it.etapa; })[0], vm = Ficha.vereditoDaMatricula(c.it.mat);
      linhas.push([c.id, e ? e.nome : c.it.etapa, c.titulo, c.onde, c.modo, c.p, c.a, c.it.teto || '', dv ? dv.iptu.total : '', dv ? dv.cond.total : '', dv ? dv.comprador : '', realizado(c.it), vm ? Ficha.VEREDITO[vm].curto : 'não analisada',
        pr.feito + ' de ' + pr.total, (c.it.notas || []).map(function (n) { return n.txt; }).join(' | '), c.im ? I.linkCaixa(c.im) : ''].map(celula).join(';'));
    });
    salvar.save({ filename: 'meus-imoveis-radar.csv', data: '﻿' + linhas.join('\r\n') + '\r\n' }).then(function () { I.avisar('Planilha salva'); }, function (erro) {
      if (!(erro && erro.code === 'declined')) I.avisar('Não deu para salvar o arquivo por aqui');
    });
  }

  function ligar() {
    var caixa = $('#quadro'), arrastando = null;
    if (!caixa) return;
    caixa.addEventListener('click', function (e) {
      var b;
      if (e.target.closest('#q-modo-quadro')) { modo = 'quadro'; desenhar(); return; }
      if (e.target.closest('#q-modo-lista')) { modo = 'lista'; desenhar(); return; }
      if (e.target.closest('#q-arquivo')) { verArquivo = !verArquivo; desenhar(); return; }
      if (e.target.closest('#q-baixar')) { baixar(); return; }
      if ((b = e.target.closest('.q-vazio [data-tela]'))) { location.hash = 'radar'; return; }
      if (e.target.closest('.q-mover') || e.target.closest('select')) return;
      if ((b = e.target.closest('.q-cartao'))) { abrir(b.getAttribute('data-id')); return; }
      if ((b = e.target.closest('.q-tabela .abrir'))) abrir(b.closest('tr').getAttribute('data-id'));
    });
    // capa que não carrega dá lugar ao desenho do tipo do imóvel
    caixa.addEventListener('error', function (e) {
      var img = e.target, capa = img && img.tagName === 'IMG' && img.closest ? img.closest('.q-capa') : null, cartao = capa && capa.closest('.q-cartao');
      if (!cartao) return;
      semCapa.add(cartao.getAttribute('data-id'));
      capa.innerHTML = DESENHO[+cartao.getAttribute('data-g')] || DESENHO[0];
    }, true);
    caixa.addEventListener('keydown', function (e) {
      var c = e.target.closest && e.target.closest('.q-cartao');
      if (c && e.target === c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); abrir(c.getAttribute('data-id')); }
    });
    caixa.addEventListener('change', function (e) {
      var id = e.target.getAttribute && e.target.getAttribute('data-mover');
      if (id) mover(id, e.target.value);
    });
    caixa.addEventListener('dragstart', function (e) {
      var c = e.target.closest && e.target.closest('.q-cartao');
      if (!c) return;
      arrastando = c.getAttribute('data-id');
      c.classList.add('indo');
      try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', arrastando); } catch (x) { /* navegador antigo */ }
    });
    caixa.addEventListener('dragend', function () {
      arrastando = null;
      [].forEach.call(caixa.querySelectorAll('.indo, .alvo'), function (el) { el.classList.remove('indo'); el.classList.remove('alvo'); });
    });
    caixa.addEventListener('dragover', function (e) {
      var col = e.target.closest && e.target.closest('.q-coluna');
      if (!col || !arrastando) return;
      e.preventDefault();
      [].forEach.call(caixa.querySelectorAll('.q-coluna.alvo'), function (el) { if (el !== col) el.classList.remove('alvo'); });
      col.classList.add('alvo');
    });
    caixa.addEventListener('drop', function (e) {
      var col = e.target.closest && e.target.closest('.q-coluna');
      if (!col || !arrastando) return;
      e.preventDefault();
      mover(arrastando, col.getAttribute('data-etapa'));
    });
    Nuvem.aoMudar(function () { if (E.tela === 'quadro') mostrar(); });
  }

  window.Carteira = { mostrar: mostrar, cartoes: function () { return cartoes(); }, pedirMcf: function (id, depois) { pedirMcf(id, depois); } };
  Radar.quando(function (api) { I = api.i; E = I.E; f = I.fmt; ligar(); if (E.tela === 'quadro') mostrar(); });
})();
