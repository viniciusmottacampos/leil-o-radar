/* Home do Radar: liga a rolagem à cena 3D e preenche a página com os números de verdade, feitos pelo mesmo motor do sistema. */
(function () {
  'use strict';
  var d = document, raiz = d.documentElement;
  function $(s, el) { return (el || d).querySelector(s); }
  function $$(s, el) { return [].slice.call((el || d).querySelectorAll(s)); }
  var rolo = $('#inicio'), tela = $('#gl');
  if (!rolo || !tela || !window.Radar || !window.Cena) return;

  var nav = $('#h-nav'), palco = $('#historia'), pin = $('#h-pin'), xs = $('#explorar'), xPin = $('#x-pin');
  var dica = $('.hint', pin), miudo = $('#h-fine'), pino = $('#h-pino'), ruaEl = $('#h-rua'), pecaEl = $('#h-peca'), trilha = $('#h-trilha');
  var xRot = $('#x-label'), xFaixa = $('#x-range');
  var mq = window.matchMedia ? function (q) { return matchMedia(q).matches; } : function () { return false; };
  var calmo = mq('(prefers-reduced-motion: reduce)'), toque = mq('(pointer: coarse)');

  /* A biblioteca 3D é a mesma dos outros sites: three.js r128, com a soma do arquivo testado. */
  var TRES = [
    ['cdnjs', 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'],
    ['jsdelivr', 'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js'],
    ['unpkg', 'https://unpkg.com/three@0.128.0/build/three.min.js']
  ];
  var SOMA_TRES = 'sha384-CI3ELBVUz9XQO+97x6nwMDPosPR5XvsxW2ua7N1Xeygeh1IxtgqtCkGfQY9WWdHu';

  var ROT = Cena.ROTEIRO;
  var CENAS = [
    ['abertura', 'Início'], ['mapa', 'O mapa'], ['endereco', 'O endereço'], ['casa', 'A casa'], ['conta', 'A conta'],
    ['terreno', 'Localização'], ['fundacao', 'Valor de referência'], ['paredes', 'Custo de verdade'], ['interior', 'Vocação'],
    ['telhado', 'Teto do lance'], ['porta', 'Anúncio da Caixa'], ['nota', 'A nota'], ['todos', 'Todos os imóveis']
  ];
  var PECA = {
    terreno: ['Terreno', 'Localização'], fundacao: ['Fundação', 'Valor de referência'], paredes: ['Paredes', 'Custo de verdade'],
    interior: ['Cômodos', 'Vocação'], telhado: ['Telhado', 'Teto do lance'], porta: ['Porta', 'Anúncio da Caixa']
  };
  var FORCA = ['fraca', 'possível', 'boa', 'forte'];

  var eng = null, vw = 2, vh = 2, escalaDpr = 1, ativa = !raiz.classList.contains('v-radar');
  var M = { heroH: 1, xTop: 0, xH: 1 };
  var S = { y: 0, p: 0, ps: 0, mx: 0, my: 0, mxs: 0, mys: 0, ultimo: 0, raf: 0, forca: false, lento: 0, t0: performance.now(), cena: -1 };
  var X = { e: 1, alvo: 1, az: 0.62, el: 22, sel: null, visto: false, noAr: false, px: -1, py: -1 };
  var arrasto = { on: false, x: 0, y: 0, andou: 0 };
  var api = null, casa = null, det = null, candidatos = [], qual = 0, cidades = [], rua = null, pecaAtual = '';

  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function sm(t) { t = c01(t); return t * t * (3 - 2 * t); }
  function anotar(t) { try { Radar.anotar('home: ' + t); } catch (e) { /* sem diário */ } }

  /* ---------- textos do palco: cada bloco aparece no trecho da rolagem da sua cena */
  var blocos = $$('.copy', palco).map(function (el) {
    var r = ROT[el.getAttribute('data-cena')] || [0, 0];
    var c = { el: el, o: -1, r: [r[0] - 0.012, r[0] + 0.008, r[1] - 0.008, r[1] + 0.012] };
    if (r[0] <= 0) { c.r[0] = -2; c.r[1] = -1; }
    if (r[1] > 1) { c.r[2] = 2; c.r[3] = 3; }
    el.addEventListener('focusin', function () {       // foco pelo teclado num bloco invisível: leva a rolagem até ele
      if (c.o > 0.6 || raiz.classList.contains('sem-cena')) return;
      var meio = Math.min(1, (Math.max(0, c.r[1]) + Math.min(1, c.r[2])) / 2);
      rolo.scrollTop = palco.offsetTop + meio * (M.heroH - vh);
    });
    return c;
  });
  function mostrarBlocos(p) {
    for (var k = 0; k < blocos.length; k++) {
      var c = blocos[k], i = sm((p - c.r[0]) / (c.r[1] - c.r[0])), o = sm((p - c.r[2]) / (c.r[3] - c.r[2]));
      var op = Math.round(Math.min(i, 1 - o) * 500) / 500;
      if (op === c.o) continue;
      c.o = op; c.el.style.opacity = op;
      c.el.style.setProperty('--y', ((1 - i) * 30 - o * 30).toFixed(1) + 'px');
      c.el.classList.toggle('on', op > 0.6);
    }
  }
  CENAS.forEach(function (c, k) {
    var b = d.createElement('button');
    b.type = 'button'; b.title = c[1]; b.setAttribute('aria-label', 'Ir para: ' + c[1]);
    b.addEventListener('click', function () {
      var r = ROT[c[0]], meio = k === 0 ? 0 : Math.min(0.992, (r[0] + Math.min(1, r[1])) / 2);
      irPara(palco.offsetTop + meio * (M.heroH - vh));
    });
    trilha.appendChild(b);
  });
  var pontosDaTrilha = $$('button', trilha);
  function cenaDe(p) {
    var k = 0;
    for (var i = 0; i < CENAS.length; i++) if (p >= ROT[CENAS[i][0]][0] - 0.012) k = i;
    return k;
  }

  /* ---------- medidas, rolagem e quadro a quadro */
  function dpr() {
    var v = Math.min(window.devicePixelRatio || 1, 2), teto = toque ? 2.2e6 : 4.6e6;
    return Math.max(0.7, Math.min(v, Math.sqrt(teto / (vw * vh))) * escalaDpr);
  }
  function medir() {
    if (!ativa) return;
    vw = Math.max(2, rolo.clientWidth); vh = Math.max(2, rolo.clientHeight);
    raiz.style.setProperty('--vh', vh + 'px');
    M.heroH = palco.offsetHeight; M.xTop = xs.offsetTop; M.xH = xs.offsetHeight;
    ajustarTela();
    aoRolar();
  }
  var telaAnterior = '';
  function ajustarTela() {           // só mexe na tela 3D quando o tamanho muda de fato
    if (!eng) return;
    var r = dpr(), chave = vw + 'x' + vh + '@' + r.toFixed(3);
    if (chave === telaAnterior) return;
    telaAnterior = chave;
    eng.tamanho(vw, vh, r);
  }
  function aoRolar() {
    var y = S.y = rolo.scrollTop;
    S.p = c01(y / Math.max(1, M.heroH - vh));
    var semCena = raiz.classList.contains('sem-cena');
    var escuro = !semCena && (y < M.heroH - 30 || (y > M.xTop - 30 && y < M.xTop + M.xH - 30));
    if (semCena) escuro = y < palco.offsetHeight - 30;
    nav.classList.toggle('dark', escuro); rolo.classList.toggle('dk', escuro);
    pedir();
  }
  function pedir(forca) {
    if (forca) S.forca = true;
    if (!S.raf && ativa) S.raf = requestAnimationFrame(quadro);
  }
  function irPara(topo) {
    if (rolo.scrollTo && !calmo) rolo.scrollTo({ top: topo, behavior: 'smooth' }); else rolo.scrollTop = topo;
  }
  function por(el, ponto, visivel) {
    if (!ponto || !ponto[2] || !visivel) { el.style.opacity = 0; return false; }
    el.style.transform = 'translate3d(' + ponto[0].toFixed(1) + 'px,' + ponto[1].toFixed(1) + 'px,0)';
    el.style.opacity = visivel === true ? 1 : visivel;
    return true;
  }

  function quadro(agora) {
    S.raf = 0;
    if (!ativa) return;
    var folga = agora - S.ultimo, dt = folga / 1000;
    if (!(dt > 0)) dt = 0.016;
    if (dt > 0.1) dt = 0.1;
    S.ultimo = agora;
    var k = calmo ? 1 : 1 - Math.exp(-dt / 0.1), km = 1 - Math.exp(-dt / 0.3), y = S.y;
    S.ps += (S.p - S.ps) * k; if (Math.abs(S.p - S.ps) < 0.0003) S.ps = S.p;
    S.mxs += (S.mx - S.mxs) * km; S.mys += (S.my - S.mys) * km;
    var p = S.ps;
    mostrarBlocos(p);
    var cena = cenaDe(p);
    if (cena !== S.cena) { S.cena = cena; pontosDaTrilha.forEach(function (b, i) { if (i === cena) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }); }
    dica.style.opacity = p < 0.012 && eng ? 1 : 0;
    miudo.style.opacity = p > ROT.casa[0] && p < ROT.nota[1] ? 1 : 0;

    var heroOn = y < M.heroH, xOn = y + vh > M.xTop && y < M.xTop + M.xH, ocupado = false;
    if (eng && (heroOn || xOn || S.forca)) {
      var t = (agora - S.t0) / 1000;
      // a tela 3D é uma só: muda para dentro do palco que está em cena
      var dono = xOn && !heroOn ? xPin : pin;
      if (tela.parentNode !== dono) dono.insertBefore(tela, dono.firstChild);
      if (xOn && !heroOn) {
        if (!X.visto) { X.visto = true; if (!calmo) X.e = 0; }
        X.e += (X.alvo - X.e) * (calmo ? 1 : 1 - Math.exp(-dt / 0.28));
        if (Math.abs(X.alvo - X.e) < 0.002) X.e = X.alvo; else ocupado = true;
        eng.quadro({ modo: 'explorar', e: X.e, az: X.az, el: X.el, sel: X.sel });
        if (X.noAr && !arrasto.on) { var achou = eng.apontar(X.px, X.py); if (achou !== X.sel) { X.sel = achou; rotuloDaPeca(xRot, achou, true); ocupado = true; } }
        var a = X.sel ? eng.ancora(X.sel) : null;
        if (por(xRot, a, !!X.sel)) xRot.classList.toggle('flip', a[0] > vw - 240);
      } else {
        eng.quadro({ modo: 'historia', p: p, t: t, mx: S.mxs, my: S.mys, calmo: calmo });
        etiquetas(p);
      }
      S.forca = false;
      // se o aparelho não acompanha, reduz a resolução aos poucos
      if (folga > 42 && folga < 400) { if (++S.lento > 22 && escalaDpr > 0.5) { escalaDpr *= 0.82; S.lento = 0; ajustarTela(); } }
      else if (S.lento > 0) S.lento--;
    }
    var vivo = heroOn && !calmo && !d.hidden && eng;
    if (!d.hidden && (S.ps !== S.p || vivo || ocupado || arrasto.on || Math.abs(S.mx - S.mxs) > 0.002 || Math.abs(S.my - S.mys) > 0.002)) pedir();
  }

  /* Etiquetas presas à cena: o alfinete do endereço, o nome da rua, as cidades e o nome da peça em destaque. */
  function etiquetas(p) {
    var dist = eng.distancia();
    var kPino = casa ? sm((p - 0.056) / 0.02) * (1 - sm((p - 0.252) / 0.016)) : 0;
    por(pino, kPino > 0.01 ? eng.origem() : null, kPino);
    var kRua = rua && rua.nome ? sm((p - 0.236) / 0.02) * (1 - sm((p - 0.33) / 0.03)) : 0, pr = kRua > 0.01 ? eng.pontoDaRua() : null;
    if (pr && vw >= 700 && pr[0] < vw * 0.44) pr = null;          // não passa por baixo do texto
    por(ruaEl, pr, kRua);
    var kCid = vw < 700 ? 0 : sm((dist - 2.2e5) / 2.5e5) * (p < 0.5 ? 1 : sm((p - 0.985) / 0.01));   // em tela estreita os nomes não cabem
    var postas = [];
    for (var i = 0; i < cidades.length; i++) {
      var q0 = kCid > 0.01 ? eng.geo(cidades[i].lo, cidades[i].la) : null, livre = !!q0;
      for (var j = 0; livre && j < postas.length; j++) if (Math.abs(postas[j][0] - q0[0]) < 150 && Math.abs(postas[j][1] - q0[1]) < 22) livre = false;   // nome que cairia em cima de outro fica de fora
      if (por(cidades[i].el, livre ? q0 : null, kCid)) postas.push(q0);
    }
    var id = '';
    for (var q in PECA) { var r = ROT[q]; if (p > r[0] && p < r[1]) id = q; }
    if (id !== pecaAtual) { pecaAtual = id; rotuloDaPeca(pecaEl, id, false); }
    var a = id ? eng.ancora(id) : null;
    if (por(pecaEl, a, !!id)) pecaEl.classList.toggle('flip', a[0] > vw - 200);
  }
  function rotuloDaPeca(el, id, comFuncao) {
    var sp = $('span', el);
    sp.textContent = '';
    if (!id || !PECA[id]) return;
    sp.textContent = PECA[id][0];
    if (comFuncao) { var s2 = d.createElement('small'); s2.textContent = PECA[id][1]; sp.appendChild(s2); }
  }

  /* ---------- sem a cena: a história vira texto corrido e o resto da página segue igual */
  function semCena(motivo) {
    anotar('sem a cena 3D: ' + (motivo || 'motivo desconhecido'));
    eng = null;
    raiz.classList.remove('cena-espera', 'cena-pronta');
    raiz.classList.add('sem-cena');
    medir();
  }

  var cenaPedida = false;
  function iniciarCena() {
    if (cenaPedida) return;
    cenaPedida = true;
    if (!Radar.temWebGL()) return semCena('WebGL desligado');
    raiz.classList.add('cena-espera');
    Radar.deFora('a biblioteca 3D', TRES, SOMA_TRES, function () { return !!window.THREE; }).then(function (de) {
      anotar('biblioteca 3D pronta (' + de + ')');
      eng = Cena.criar(window.THREE, tela, { leve: toque });
      telaAnterior = ''; ajustarTela();
      tela.addEventListener('webglcontextlost', function (e) { e.preventDefault(); semCena('o navegador tirou a aceleração gráfica'); }, false);
      return Radar.arquivo('data/malha.json');
    }).then(function (malha) {
      if (!eng) return;
      eng.definirEstado(malha);
      raiz.classList.remove('cena-espera');
      raiz.classList.add('cena-pronta');
      anotar('cena pronta');
      if (api) { eng.definirPontos(api.E.imoveis, Motor.FORTE); situar(); }
      pedir(true);
    }).catch(function (e) { semCena(e && e.message); });
  }

  /* As ruas em volta do imóvel vêm dos mesmos pacotes do mapa do sistema. Sem elas, a cena segue só com o lote. */
  function entornoDe(im) {
    var prazo = new Promise(function (ok) { setTimeout(function () { ok(null); }, 6000); });
    var busca = Radar.arquivo('mapa/indice.json').then(function (indice) {
      if (!Mapa.Pacotes.indice) Mapa.Pacotes.indice = indice;
      var qs = Cena.quadradosEmVolta(im.lo, im.la, 700);
      return Promise.all(qs.map(function (q) {
        return Mapa.Pacotes.pegar(q.z, q.x, q.y).then(function (b) { q.dados = b ? Cena.lerQuadrado(new Uint8Array(b), { roads: 1, water: 1 }) : null; }, function () { q.dados = null; });
      })).then(function () { return Cena.entorno(im, qs); });
    }).catch(function () { return null; });
    return Promise.race([busca, prazo]);
  }
  function situar() {
    if (!eng || !casa) return;
    var im = casa;
    entornoDe(im).then(function (ent) {
      if (!eng || casa !== im) return;
      rua = eng.definirImovel(im, ent);
      $('span', ruaEl).textContent = rua && rua.nome ? rua.nome : '';
      anotar('imóvel da história: ' + im.i + (ent ? ', ' + ent.vias.length + ' trechos de rua' : ', sem ruas'));
      pedir(true);
    });
  }

  /* ---------- os números de verdade */
  function texto(chave, html) { $$('[data-n="' + chave + '"]').forEach(function (el) { el.innerHTML = html; }); }

  function candidatosDaHistoria(E) {
    var lista = E.imoveis.filter(function (im) {
      return im.g === 1 && im.pz === 0 && im.rl <= 1 && im.nota >= Motor.FORTE && im.q >= 1 && im.ar >= 40 && im.ar <= 200 && im.vr > 0 && im.p >= 50e3;
    });
    if (!lista.length) lista = E.imoveis.filter(function (im) { return im.g === 1 && im.pz <= 1 && im.vr > 0 && im.ar > 0; });
    if (!lista.length) lista = E.imoveis.slice();
    lista.sort(function (a, b) { return b.nota - a.nota || b.f - a.f || b.ecoPct - a.ecoPct; });
    var visto = {}, r = [];
    lista.forEach(function (im) { if (!visto[im.loc] && r.length < 8) { visto[im.loc] = 1; r.push(im); } });
    return r;
  }

  function preencherGeral() {
    var E = api.E, m = E.meta, f = api.fmt, n = f.num, total = m.imoveis || E.imoveis.length;
    var data = m.data_geracao ? m.data_geracao.split('-').reverse().join('/') : '';
    var quando = data ? ', gerada em ' + data : '';
    texto('imoveis', n(total));
    texto('lista', quando + ', em ' + n(m.cidades.length) + ' cidades');
    texto('rodape-lista', quando);
    texto('lim-lista', 'A lista aqui é a de ' + (data || 'uma data fixa') + ' e só muda quando alguém publica uma nova.');

    // contagens por veredito e por cidade
    var cont = { farol: 0, agua: 0, neutro: 0, apagado: 0, risco: 0 };
    E.imoveis.forEach(function (im) { cont[Motor.veredito(im.nota, im.ecoPct).tom]++; });
    var tres = E.cidades.slice(0, 3), soma3 = tres.reduce(function (s, c) { return s + c.n; }, 0);
    texto('t-imoveis', n(total));
    texto('t-imoveis-texto', 'A lista pública de imóveis à venda da Caixa para o Rio de Janeiro' + quando + '. ' +
      tres.map(function (c) { return f.esc(c.nome); }).join(', ').replace(/, ([^,]*)$/, ' e $1') + ' somam ' + n(soma3) + '.');
    texto('t-fortes', n(cont.farol));
    texto('todos', 'O Radar fez essa conta ' + n(total) + ' vezes.');
    texto('todos-texto', '<b>' + n(cont.farol) + '</b> passam de ' + Motor.FORTE + ' e aparecem em verde. A lista abre em ordem de oportunidade.');
    var pz = m.precisao || {}, exato = (pz[0] || 0) / total, vizinho = (pz[1] || 0) / total;
    texto('t-precisao', f.pct(exato + vizinho));
    texto('t-precisao-texto', f.pct(exato) + ' no número exato e ' + f.pct(vizinho) + ' no número mais próximo da mesma rua, pelo cadastro de endereços do Censo 2022. O resto aparece como posição aproximada.');
    var partes = [['farol', 'Forte', '#b3f302'], ['agua', 'Boa', '#7ab800'], ['neutro', 'Razoável', '#86868b'], ['apagado', 'Fraca', '#c7c7cc'], ['risco', 'Acima da referência', '#d70015']];
    $('#h-faixa').innerHTML = partes.map(function (q) { return '<i style="width:' + (cont[q[0]] / total * 100).toFixed(2) + '%;background:' + q[2] + '"></i>'; }).join('');
    $('#h-faixa').setAttribute('aria-label', 'Divisão das notas: ' + partes.map(function (q) { return n(cont[q[0]]) + ' ' + q[1].toLowerCase(); }).join(', '));
    $('#h-legenda').innerHTML = partes.map(function (q) { return '<li><b>' + n(cont[q[0]]) + '</b><i style="background:' + q[2] + '"></i>' + q[1] + '</li>'; }).join('');

    // atalhos de cidade, as três melhores notas e as premissas
    $('#h-cidades-atalho').innerHTML = E.cidades.slice(0, 5).map(function (c) {
      return '<li><button type="button" data-cidade="' + f.esc(c.nome) + '">' + f.esc(c.nome) + '<small>' + n(c.n) + '</small></button></li>';
    }).join('');
    var visto = {}, tops = [];
    E.imoveis.slice().sort(function (a, b) { return b.nota - a.nota || b.ecoPct - a.ecoPct; })
      .forEach(function (im) { if (!visto[im.loc] && tops.length < 3) { visto[im.loc] = 1; tops.push(im); } });
    $('#h-lista').innerHTML = tops.map(api.cartao).join('');
    var P = E.prem;
    $('#h-prem').innerHTML = [
      ['ITBI no Rio', n(P.itbiCapital, 1) + '%'], ['ITBI nas outras cidades', n(P.itbiOutras, 1) + '%'], ['Cartório', n(P.cartorio, 1) + '%'],
      ['Leiloeiro, quando há', n(P.leiloeiro, 1) + '%'], [Motor.REFORMA_NOME[P.reforma], f.reais(Motor.REFORMA_M2[P.reforma]) + ' por m²'],
      ['Desocupação', f.reais(P.desocupacao)], ['Lucro de quem investe', n(P.margem) + '%']
    ].map(function (l) { return '<dt>' + l[0] + '</dt><dd>' + l[1] + '</dd>'; }).join('');

    // nomes das cidades com mais imóveis, presos ao mapa do palco
    var porCidade = {};
    E.imoveis.forEach(function (im) { var c = porCidade[im.c] || (porCidade[im.c] = { la: 0, lo: 0, n: 0 }); c.la += im.la; c.lo += im.lo; c.n++; });
    var caixa = $('#h-cidades');
    caixa.innerHTML = '';
    cidades = E.cidades.slice(0, 6).map(function (c) {
      var q = porCidade[c.c], el = d.createElement('div');
      el.className = 'marca-3d cid';
      el.innerHTML = '<span>' + f.esc(c.nome) + '<small>' + n(c.n) + '</small></span>';
      caixa.appendChild(el);
      return { el: el, la: q.la / q.n, lo: q.lo / q.n };
    });
  }

  function preencherCasa() {
    var im = casa, E = api.E, f = api.fmt, R = f.reais, n = f.num, D = det = api.detalhar(im), s = D.noMinimo, P = E.prem;
    var endereco = f.esc(im.e.replace(/, n\. /, ', '));
    texto('endereco', 'Este aqui: <b>' + endereco + '</b>, em ' + f.esc(im.b) + ', ' + f.esc(im.cid) + '. ' +
      (im.pz === 0 ? 'O Radar achou o número exato no cadastro de endereços do Censo.' : 'A posição no mapa é aproximada, e a ficha avisa.'));
    texto('titulo', f.esc(api.titulo(im)) + '.');
    texto('pedido', im.a > im.p
      ? 'A Caixa pede <b>' + R(im.p) + '</b> e avaliou em <b>' + R(im.a) + '</b>. Parece ótimo. Falta fazer a conta.'
      : 'A Caixa pede <b>' + R(im.p) + '</b>. Falta fazer a conta.');
    var perto = 0;
    E.imoveis.forEach(function (o) { if (o !== im && Mapa.distKm(im.la, im.lo, o.la, o.lo) <= 2) perto++; });
    texto('vizinhanca', 'A 2 km deste ponto há mais ' + f.plural(perto, 'imóvel', 'imóveis') + ' da lista.');
    var pelos = im.rl <= 1 && im.rm > 0 && im.ar > 0 ? im.rm * im.ar : 0;
    texto('referencia', pelos
      ? 'A Caixa avaliou em <b>' + R(im.a) + '</b>. Pelas ' + n(im.rn) + ' casas parecidas ' + (im.rl === 0 ? 'neste mesmo endereço' : 'na mesma rua') + ', a ' + R(im.rm) +
        ' por m², daria <b>' + R(pelos) + '</b>. O Radar fica com o menor: <b>' + R(im.vr) + '</b>.'
      : 'A Caixa avaliou em <b>' + R(im.a) + '</b>. Não há parecidos por perto na lista, então esse é o valor de referência.');
    var linha = function (rot, v, classe) { return '<div' + (classe ? ' class="' + classe + '"' : '') + '><dt>' + rot + '</dt><dd>' + R(v) + '</dd></div>'; };
    var conta = linha('Lance pelo preço mínimo', s.lance) + linha('ITBI, ' + n(D.taxas.itbi * 100, 1) + '%', s.itbi) + linha('Cartório, ' + n(D.taxas.cartorio * 100, 1) + '%', s.cartorio);
    if (D.temLeiloeiro) conta += linha('Leiloeiro, ' + n(D.taxas.leiloeiro * 100, 1) + '%', s.leiloeiro);
    if (s.reforma > 0) conta += linha(Motor.REFORMA_NOME[P.reforma], s.reforma);
    if (s.desocupacao > 0) conta += linha('Provisão para desocupar', s.desocupacao);
    if (s.dividas > 0) conta += linha('Dívidas que ficam com você', s.dividas);
    texto('conta', conta + linha('Você precisa ter', s.total, 'total'));
    texto('vocacao', D.aluguel
      ? 'Morar, alugar por mês, temporada ou revender. Aqui o aluguel sairia perto de <b>' + R(D.aluguel.valor) + ' por mês</b>: ' + f.pct(D.aluguel.retorno, 1) + ' ao ano sobre tudo o que você gasta.'
      : 'Morar, alugar por mês, temporada ou revender: o Radar estima cada caminho e diz de onde tirou o número.');
    texto('selos', D.vocacao.slice(0, 4).map(function (v) { return '<li class="f' + v.forca + '">' + f.esc(v.titulo) + ': ' + FORCA[v.forca] + '</li>'; }).join(''));
    texto('tetos', 'Para morar, vá até <b>' + R(D.tetoMorar) + '</b>. Acima disso você gasta mais do que a casa vale. Para investir e ainda sobrar ' + n(P.margem) +
      '% de lucro na revenda, até <b>' + R(D.tetoInvestir) + '</b>.');
    texto('nota', 'Nota ' + im.nota + '. ' + f.esc(D.veredito.texto) + '.');
    texto('nota-texto', (s.ecoPct > 0 ? 'Com todos os custos, sai <b>' + f.pct(s.ecoPct) + ' abaixo</b> do valor de referência.' : 'Com todos os custos, sai ' + f.pct(-s.ecoPct) + ' acima do valor de referência.') +
      ' A nota junta preço, confiança na referência, facilidade de compra e de revenda.');
    texto('nota-partes', api.notaPartes(im, D));
    $('span', pino).innerHTML = endereco.split(', ').slice(0, 2).join(', ') + '<small>' + f.esc(im.b) + ', ' + f.esc(im.cid) + '</small>';

    var caixa = $('#h-caixa'), sv = api.linkStreetView(im), elSv = $('#h-sv');
    caixa.href = api.linkCaixa(im); caixa.target = '_blank'; caixa.rel = 'noopener noreferrer';
    $('#h-ficha').href = '#imovel-' + im.i;
    if (sv) { elSv.href = sv; elSv.target = '_blank'; elSv.rel = 'noopener noreferrer'; elSv.hidden = false; } else elSv.hidden = true;

    // raio de 2 km em volta da casa, com os imóveis de verdade
    var k = Math.cos(im.la * Math.PI / 180) * 111.32, fortes = 0, pts = '';
    E.imoveis.forEach(function (o) {
      var x = (o.lo - im.lo) * k, y = -(o.la - im.la) * 110.574, dist = Math.sqrt(x * x + y * y);
      if (o === im || dist > 3.3) return;
      var forte = o.nota >= Motor.FORTE;
      if (dist <= 2 && forte) fortes++;
      pts += '<circle cx="' + (150 + x * 34).toFixed(1) + '" cy="' + (75 + y * 34).toFixed(1) + '" r="' + (forte ? 3 : 2) + '" fill="' + (forte ? '#7ab800' : '#86868b') + '" opacity="' + (dist <= 2 ? 1 : 0.35) + '"/>';
    });
    $('#h-raio').innerHTML = '<circle cx="150" cy="75" r="68" fill="rgba(179,243,2,.16)" stroke="#7ab800" stroke-width="1.5" stroke-dasharray="4 3"/>' + pts +
      '<circle cx="150" cy="75" r="5" fill="#1d1d1f" stroke="#fff" stroke-width="2"/>';
    texto('raio', 'A 2 km da casa da história: ' + f.plural(perto, 'imóvel', 'imóveis') + ', ' + n(fortes) + ' com nota forte.');

    // régua e simulador com o mesmo componente da ficha
    $('#h-regua').innerHTML = api.regua(im, D);
    var teto = Math.max(im.vr, D.tetoMorar, im.p) * 1.08, faixa = $('#h-lance');
    faixa.min = Math.floor(im.p); faixa.max = Math.ceil(teto); faixa.step = teto > 2e6 ? 5000 : teto > 4e5 ? 1000 : 500; faixa.value = Math.floor(im.p);
    simular();
    texto('regua-de', f.esc(api.titulo(im)) + ', ' + f.esc(im.b) + ', ' + f.esc(im.cid) + '. É a casa da história.');
    $('#h-resumo').textContent = api.resumo(im);
  }
  function simular() {
    if (!api || !casa || !det) return;
    var f = api.fmt, lance = Math.max(casa.p, +$('#h-lance').value || 0), s = api.simular(casa, lance), e = api.escala(casa, det);
    $('#h-lance-v').textContent = f.reais(lance);
    $('#h-lance-frase').innerHTML = 'Com esse lance você precisa ter <b>' + f.reais(s.total) + '</b> e ' +
      (s.ecoPct > 0 ? 'fica <b>' + f.pct(s.ecoPct) + ' abaixo</b> do valor de referência.' : 'passa <b>' + f.pct(-s.ecoPct) + '</b> do valor de referência.');
    var marca = $('#h-regua .seu-lance');
    if (marca) marca.style.left = Math.max(0, Math.min(100, (lance - e.a) / (e.b - e.a) * 100)).toFixed(2) + '%';
  }
  function escolher(k) {
    qual = k; casa = candidatos[k]; rua = null;
    $('span', ruaEl).textContent = '';
    preencherCasa();
    situar();
    pedir(true);
  }

  Radar.quando(function (a) {
    api = a;
    try {
      candidatos = candidatosDaHistoria(api.E);
      preencherGeral();
      if (eng) eng.definirPontos(api.E.imoveis, Motor.FORTE);
      if (candidatos.length) escolher(0);
      $('#h-outro').hidden = candidatos.length < 2;
    } catch (e) { anotar('falha ao preencher: ' + (e && e.message)); }
    medir();
  }, function () {
    texto('t-imoveis', ''); texto('t-fortes', ''); texto('t-precisao', '');
  });

  /* ---------- eventos */
  rolo.addEventListener('scroll', aoRolar, { passive: true });
  rolo.addEventListener('pointermove', function (e) {
    if (e.pointerType !== 'mouse') return;
    S.mx = e.clientX / vw * 2 - 1; S.my = e.clientY / vh * 2 - 1;
    var r = xPin.getBoundingClientRect();
    X.noAr = e.clientY >= r.top && e.clientY <= r.bottom && !(e.target.closest && e.target.closest('.x-ui'));
    X.px = e.clientX - r.left; X.py = e.clientY - r.top;
    pedir();
  }, { passive: true });
  rolo.addEventListener('pointerleave', function () { S.mx = 0; S.my = 0; X.noAr = false; pedir(); });

  // peça por peça: arrastar gira, tocar escolhe; a rolagem continua na vertical
  xPin.addEventListener('pointerdown', function (e) {
    if (e.button || (e.target.closest && e.target.closest('a,button,input,label'))) return;
    arrasto.on = true; arrasto.x = e.clientX; arrasto.y = e.clientY; arrasto.andou = 0; xPin.classList.add('grab');
  });
  window.addEventListener('pointermove', function (e) {
    if (!arrasto.on) return;
    var dx = e.clientX - arrasto.x, dy = e.clientY - arrasto.y;
    arrasto.x = e.clientX; arrasto.y = e.clientY; arrasto.andou += Math.abs(dx) + Math.abs(dy);
    X.az -= dx * 0.0055; X.el = Math.max(3, Math.min(72, X.el + dy * 0.22));
    pedir();
  }, { passive: true });
  function soltar(e) {
    if (!arrasto.on) return;
    arrasto.on = false; xPin.classList.remove('grab');
    if (eng && e && e.type === 'pointerup' && arrasto.andou < (e.pointerType === 'mouse' ? 6 : 14)) {
      var r = xPin.getBoundingClientRect();
      X.sel = eng.apontar(e.clientX - r.left, e.clientY - r.top);
      rotuloDaPeca(xRot, X.sel, true);
    }
    pedir(true);
  }
  window.addEventListener('pointerup', soltar); window.addEventListener('pointercancel', soltar); window.addEventListener('blur', soltar);
  function encher() { xFaixa.style.setProperty('--fill', xFaixa.value + '%'); }
  xFaixa.addEventListener('input', function () { X.alvo = xFaixa.value / 100; encher(); pedir(); });
  encher();

  $('#h-lance').addEventListener('input', simular);
  $$('[data-busca]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (api) api.buscar($('input', form).value); else location.hash = 'radar';
    });
  });
  d.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    var el;
    if ((el = e.target.closest('[data-go]'))) {
      var alvo = d.getElementById(el.getAttribute('data-go'));
      if (alvo) { e.preventDefault(); irPara(alvo.offsetTop); }
      return;
    }
    if (!api || !e.target.closest('#inicio')) return;
    if ((el = e.target.closest('[data-cidade]'))) api.buscar(el.getAttribute('data-cidade'));
    else if ((el = e.target.closest('[data-f]'))) { try { api.filtrar(JSON.parse(el.getAttribute('data-f'))); } catch (x) { location.hash = 'radar'; } }
    else if ((el = e.target.closest('#h-lista .cartao'))) { var im = api.E.imoveis[+el.getAttribute('data-k')]; if (im) api.abrir(im.i); }
    else if (e.target.closest('#h-sobre')) api.sobre();
    else if (e.target.closest('#h-outro') && candidatos.length > 1) {
      escolher((qual + 1) % candidatos.length);
      irPara(palco.offsetTop + (ROT.mapa[1] + 0.004) * (M.heroH - vh));
    }
  });

  d.addEventListener('radar-vista', function (e) {
    ativa = e.detail !== 'radar';
    if (ativa) { medir(); focar(); iniciarCena(); pedir(true); }
  });
  /* Teclado: o foco vai para a área que rola só depois de um gesto de quem usa (dentro de moldura, o navegador
     barra foco sem gesto). Enquanto isso, as teclas de rolagem são atendidas aqui. */
  function focar() {
    var ua = navigator.userActivation;
    if (ua && !ua.isActive) return;
    if (d.activeElement && d.activeElement !== d.body && d.activeElement !== raiz) return;
    try { rolo.focus({ preventScroll: true }); } catch (x) { /* sem foco programado */ }
  }
  rolo.addEventListener('pointerdown', function (e) { if (!(e.target.closest && e.target.closest('a,button,input,label,select,textarea'))) focar(); });
  d.addEventListener('keydown', function (e) {
    if (!ativa || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    var foco = d.activeElement;
    if (foco && foco !== d.body && foco !== raiz) return;        // com o foco dentro da página, o navegador rola sozinho
    var passo = { ArrowDown: 90, ArrowUp: -90, PageDown: vh * 0.88, PageUp: -vh * 0.88, ' ': (e.shiftKey ? -1 : 1) * vh * 0.88 }[e.key];
    if (e.key === 'Home') passo = -rolo.scrollTop; else if (e.key === 'End') passo = rolo.scrollHeight;
    if (!passo) return;
    e.preventDefault();
    rolo.scrollTop += passo;
  });
  d.addEventListener('visibilitychange', function () { if (!d.hidden) pedir(); });
  window.addEventListener('resize', medir);
  if (window.ResizeObserver) {
    new ResizeObserver(function () { if (ativa && (rolo.clientWidth !== vw || rolo.clientHeight !== vh)) medir(); }).observe(rolo);
    // os cartões mudam de altura quando os números chegam: as posições dos palcos precisam ser medidas de novo
    new ResizeObserver(function () { if (ativa) medir(); }).observe($('main', rolo));
  }

  medir();
  mostrarBlocos(0);
  // A cena só começa quando a home está na tela: quem abre direto no sistema não paga por ela.
  if (ativa) setTimeout(iniciarCena, 60);
  window.__home = { S: S, X: X, cena: function () { return eng; }, casa: function () { return casa; } };
})();
