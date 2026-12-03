/* Home do Radar: liga a rolagem à cena 3D e preenche a página com os números de verdade, feitos pelo mesmo motor do sistema.
   São três palcos: a história (do estado até o apartamento em peças), a sanfona "por dentro" e o peça por peça. */
(function () {
  'use strict';
  var d = document, raiz = d.documentElement;
  function $(s, el) { return (el || d).querySelector(s); }
  function $$(s, el) { return [].slice.call((el || d).querySelectorAll(s)); }
  var rolo = $('#inicio'), tela = $('#gl');
  if (!rolo || !tela || !window.Radar || !window.Cena) return;

  var nav = $('#h-nav'), palco = $('#historia'), pin = $('#h-pin'), ds = $('#dentro'), dPin = $('#d-pin'), acc = $('#d-acc'), xs = $('#explorar'), xPin = $('#x-pin');
  var dica = $('.hint', pin), miudo = $('#h-fine'), pino = $('#h-pino'), ruaEl = $('#h-rua'), pecaEl = $('#h-peca'), andarEl = $('#h-andar'), praiaEl = $('#h-praia'), trilha = $('#h-trilha');
  var aneisEl = [$('#h-anel1'), $('#h-anel2')], xRot = $('#x-label'), xFaixa = $('#x-range');
  var cartoes = $$('.card', acc), dNav = $('#d-nav'), dNiveis = $$('#d-marcas .nivel'), dRot = $('#d-marcas .x-label');
  var mq = window.matchMedia ? function (q) { return matchMedia(q).matches; } : function () { return false; };
  var calmo = mq('(prefers-reduced-motion: reduce)'), toque = mq('(pointer: coarse)');

  var ROT = Cena.ROTEIRO, CENAS = Cena.ORDEM, PECA_DA_CENA = Cena.PECA_DA_CENA, P = Cena.P;
  var ID_DA_HISTORIA = '1444405687454';       // o apartamento de Niterói que abre a história; se sair da lista, entra o melhor candidato
  var PAPEL = { lance: 'Lance', itbi: 'ITBI', custas: 'Custas', reforma: 'Reforma', desocupacao: 'Desocupação', dividas: 'IPTU e condomínio', teto: 'Teto para morar' };
  var RECURSOS = cartoes.map(function (c) { return c.getAttribute('data-r'); });
  var FORCA = ['fraca', 'possível', 'boa', 'forte'];
  var ORDINAL = ['', 'Primeiro', 'Segundo', 'Terceiro', 'Quarto', 'Quinto', 'Sexto', 'Sétimo', 'Oitavo', 'Nono', 'Décimo'];

  var eng = null, vw = 2, vh = 2, escalaDpr = 1, ativa = !raiz.classList.contains('v-radar');
  var M = { heroH: 1, dTop: 0, dH: 1, xTop: 0, xH: 1 };
  var S = { y: 0, p: 0, ps: 0, mx: 0, my: 0, mxs: 0, mys: 0, ultimo: 0, raf: 0, forca: false, lento: 0, t0: performance.now(), cena: -1 };
  var X = { e: 1, alvo: 1, az: -0.5, el: 24, sel: null, visto: false, noAr: false, px: -1, py: -1 };
  var D = { i: -1, k: 1, t0: 0, sel: null, passo: -1 };
  var arrasto = { on: false, x: 0, y: 0, andou: 0 };
  var api = null, im = null, det = null, maq = null, ent = null, viz = [], candidatos = [], qual = 0, cidades = [], estadosRot = [], bairros = [], rua = null, praia = null, pecaAtual = '', valores = {}, niveis = null, situado = '';
  var UF_HISTORIA = 'RJ';      // o estado em que a história se passa (o destacado no mapa 3D)

  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function sm(t) { t = c01(t); return t * t * (3 - 2 * t); }
  function anotar(t) { try { Radar.anotar('home: ' + t); } catch (e) { /* sem diário */ } }

  /* ---------- textos do palco: cada bloco aparece no trecho da rolagem da sua cena */
  var blocos = $$('.copy', palco).map(function (el) {
    var r = ROT[el.getAttribute('data-cena')] || [0, 0];
    var c = { el: el, o: -1, r: [r[0] - 0.006, r[0] + 0.005, r[1] - 0.005, r[1] + 0.006] };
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
    b.type = 'button'; b.title = c.nome; b.setAttribute('aria-label', 'Ir para: ' + c.nome);
    b.addEventListener('click', function () {
      var r = ROT[c.id], meio = k === 0 ? 0 : Math.min(0.994, (r[0] + Math.min(1, r[1])) / 2);
      irPara(palco.offsetTop + meio * (M.heroH - vh));
    });
    trilha.appendChild(b);
  });
  var pontosDaTrilha = $$('button', trilha);
  function cenaDe(p) {
    var k = 0;
    for (var i = 0; i < CENAS.length; i++) if (p >= ROT[CENAS[i].id][0] - 0.006) k = i;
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
    M.heroH = palco.offsetHeight; M.dTop = ds.offsetTop; M.dH = ds.offsetHeight; M.xTop = xs.offsetTop; M.xH = xs.offsetHeight;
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
    var escuro = y < M.heroH - 30 || (y > M.dTop - 30 && y < M.dTop + M.dH - 30) || (!semCena && y > M.xTop - 30 && y < M.xTop + M.xH - 30);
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
  /* A tela 3D mora dentro do palco em cena. No cartão da sanfona ela mantém o tamanho do palco e fica alinhada a ele. */
  function morar(dono, ret) {
    if (tela.parentNode !== dono) dono.insertBefore(tela, dono.firstChild);
    var e = tela.style;
    if (ret) { e.left = -ret.x + 'px'; e.top = -ret.y + 'px'; e.width = vw + 'px'; e.height = vh + 'px'; }
    else if (e.width) { e.left = ''; e.top = ''; e.width = ''; e.height = ''; }
  }

  function quadro(agora) {
    S.raf = 0;
    if (!ativa) return;
    var folga = agora - S.ultimo, dt = folga / 1000;
    if (!(dt > 0)) dt = 0.016;
    if (dt > 0.1) dt = 0.1;
    S.ultimo = agora;
    var k = calmo ? 1 : 1 - Math.exp(-dt / 0.1), km = 1 - Math.exp(-dt / 0.3), y = S.y;
    S.ps += (S.p - S.ps) * k; if (Math.abs(S.p - S.ps) < 0.0002) S.ps = S.p;
    S.mxs += (S.mx - S.mxs) * km; S.mys += (S.my - S.mys) * km;
    var p = S.ps;
    mostrarBlocos(p);
    var cena = cenaDe(p);
    if (cena !== S.cena) { S.cena = cena; pontosDaTrilha.forEach(function (b, i) { if (i === cena) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); }); }
    dica.style.opacity = p < 0.008 && eng ? 1 : 0;
    miudo.style.opacity = p > ROT.predio[0] && p < ROT.nota[1] ? 1 : 0;

    var heroOn = y < M.heroH, dOn = !heroOn && y + vh > M.dTop && y < M.dTop + M.dH, xOn = !heroOn && !dOn && y + vh > M.xTop && y < M.xTop + M.xH, ocupado = false;
    var t = calmo ? 2 : (agora - S.t0) / 1000;
    if (dOn || S.forca) ocupado = sanfona(y, dt, t, dOn) || ocupado;
    if (eng && (heroOn || xOn)) {
      if (situado !== (im && im.i)) { /* a cena ainda está sendo situada: desenha o que já tem */ }
      if (xOn) {
        morar(xPin, null);
        if (!X.visto) { X.visto = true; if (!calmo) X.e = 0; }
        X.e += (X.alvo - X.e) * (calmo ? 1 : 1 - Math.exp(-dt / 0.28));
        if (Math.abs(X.alvo - X.e) < 0.002) X.e = X.alvo; else ocupado = true;
        eng.quadro({ modo: 'explorar', e: X.e, az: X.az, el: X.el, sel: X.sel });
        if (X.noAr && !arrasto.on) { var achou = eng.apontar(X.px, X.py); if (achou !== X.sel) { X.sel = achou; rotuloDaPeca(xRot, achou); ocupado = true; } }
        var a = X.sel ? eng.ancora(X.sel) : null;
        if (por(xRot, a, !!X.sel)) xRot.classList.toggle('flip', a[0] > vw - 250);
      } else {
        morar(pin, null);
        eng.quadro({ modo: 'historia', p: p, t: t, mx: S.mxs, my: S.mys, calmo: calmo });
        etiquetas(p);
      }
      // se o aparelho não acompanha, reduz a resolução aos poucos
      if (folga > 42 && folga < 400) { if (++S.lento > 22 && escalaDpr > 0.5) { escalaDpr *= 0.82; S.lento = 0; ajustarTela(); } }
      else if (S.lento > 0) S.lento--;
    }
    S.forca = false;
    var vivo = (heroOn || dOn) && !calmo && !d.hidden && eng;
    if (!d.hidden && (S.ps !== S.p || vivo || ocupado || arrasto.on || Math.abs(S.mx - S.mxs) > 0.002 || Math.abs(S.my - S.mys) > 0.002)) pedir();
  }

  /* ---------- etiquetas presas à cena da história */
  function etiquetas(p) {
    var dist = eng.distancia(), med = eng.medidas(), i, q0;
    var kPino = im ? sm((p - P('mapa', 0.55)) / 0.012) * (1 - sm((p - P('predio', -0.4)) / 0.012)) : 0;
    por(pino, kPino > 0.01 ? eng.origem() : null, kPino);
    // em volta: bairros, anéis de distância e a praia
    var kM = sm((p - P('arredores', -0.12)) / 0.012) * (1 - sm((p - P('aluguel', 1.08)) / 0.012)), larga = vw >= 700, postas = [];
    var emPe = vw / vh < 0.9, embaixo = emPe ? vh * 0.5 : vh - 24;      // em pé, o texto ocupa a metade de baixo
    var livre = function (q, lx, ly) {
      if (!q || !q[2] || q[1] < 70 || q[1] > embaixo || q[0] > vw - 40 || q[0] < (larga && !emPe ? vw * 0.41 : 30)) return false;
      for (var j = 0; j < postas.length; j++) if (Math.abs(postas[j][0] - q[0]) < lx && Math.abs(postas[j][1] - q[1]) < ly) return false;
      return true;
    };
    if (kPino > 0.01) postas.push(eng.origem());
    for (i = 0; i < 2; i++) {
      var melhor = null, raio = (i + 1) * 500;
      if (kM > 0.01) for (var a = 0; a < 16; a++) {
        q0 = eng.local(Math.cos(a / 16 * 6.2832) * raio, Math.sin(a / 16 * 6.2832) * raio, 0);
        if (livre(q0, 70, 18) && (!melhor || q0[0] - q0[1] * 0.4 > melhor[0] - melhor[1] * 0.4)) melhor = q0;
      }
      if (por(aneisEl[i], melhor, kM)) postas.push(melhor);
    }
    q0 = praia && kM > 0.01 ? eng.local(praia.x, praia.z, 0) : null;
    if (por(praiaEl, livre(q0, 90, 20) ? q0 : null, kM)) postas.push(q0);
    for (i = 0; i < bairros.length; i++) {
      q0 = kM > 0.01 ? eng.local(bairros[i].x, bairros[i].z, 0) : null;
      var ok = livre(q0, 120, 22);
      if (por(bairros[i].el, ok ? q0 : null, kM)) postas.push(q0);
    }
    var kRua = rua && rua.nome ? sm((p - P('predio', -0.36)) / 0.008) * (1 - sm((p - P('predio', 0.5)) / 0.01)) : 0, pr = kRua > 0.01 ? eng.pontoDaRua() : null;
    por(ruaEl, livre(pr, 130, 16) ? pr : null, kRua);
    // nomes dos estados, com o país inteiro na tela
    var kUF = sm((dist - 2.6e6) / 1.6e6) * (p < 0.5 ? 1 : sm((p - P('todos', 0.3)) / 0.01)), postasUF = [];
    var DESVIOS_UF = [[0, 0], [0, 27], [0, -27], [-70, 0], [70, 0]];
    for (i = 0; i < estadosRot.length; i++) {
      q0 = kUF > 0.01 && (vw >= 700 || i < 4) ? eng.geo(estadosRot[i].lo, estadosRot[i].la) : null;
      var achou = null;
      for (var dv = 0; q0 && q0[2] && !achou && dv < DESVIOS_UF.length; dv++) {
        var q1 = [q0[0] + DESVIOS_UF[dv][0], q0[1] + DESVIOS_UF[dv][1], true];
        var cabeUF = q1[0] > (vw >= 700 && vw / vh >= 0.9 ? vw * 0.36 : 20) && q1[0] < vw - 60 && q1[1] > 60 && q1[1] < vh - 20 && (vw / vh >= 0.9 || q1[1] < vh * 0.5);
        for (var j3 = 0; cabeUF && j3 < postasUF.length; j3++) if (Math.abs(postasUF[j3][0] - q1[0]) < 165 && Math.abs(postasUF[j3][1] - q1[1]) < 25) cabeUF = false;
        if (cabeUF) achou = q1;
      }
      if (por(estadosRot[i].el, achou, kUF)) postasUF.push(achou);
    }
    // nomes das cidades, com o estado inteiro na tela
    var kCid = vw < 700 ? 0 : sm((dist - 2.2e5) / 2.5e5) * (1 - sm((dist - 1.3e6) / 1.3e6)) * (p < 0.5 ? 1 : sm((p - P('todos', 0.4)) / 0.01));
    var jaPostas = [];
    for (i = 0; i < cidades.length; i++) {
      q0 = kCid > 0.01 ? eng.geo(cidades[i].lo, cidades[i].la) : null;
      var cabe = !!q0;
      for (var j2 = 0; cabe && j2 < jaPostas.length; j2++) if (Math.abs(jaPostas[j2][0] - q0[0]) < 150 && Math.abs(jaPostas[j2][1] - q0[1]) < 22) cabe = false;
      if (por(cidades[i].el, cabe ? q0 : null, kCid)) jaPostas.push(q0);
    }
    // o andar e a peça em destaque
    var kAndar = med && med.tipo === 'apto' ? sm((p - P('predio', 0.9)) / 0.008) * (1 - sm((p - P('andar', 0.95)) / 0.008)) : 0;
    var qa = kAndar > 0.01 ? eng.mundo(med.ladoX, med.andarY, med.DT / 2) : null;
    if (por(andarEl, qa, kAndar)) andarEl.classList.toggle('flip', qa[0] > vw - 200);
    var id = '';
    for (var cn in PECA_DA_CENA) { var r = ROT[cn]; if (p > r[0] && p < r[1]) id = PECA_DA_CENA[cn]; }
    if (id !== pecaAtual) { pecaAtual = id; rotuloDaPeca(pecaEl, id); }
    var an = id ? eng.ancora(id) : null;
    if (por(pecaEl, an, !!id)) pecaEl.classList.toggle('flip', an[0] > vw - 250);
  }
  function rotuloDaPeca(el, id) {
    var sp = $('span', el), pc = id && eng ? eng.pecas().filter(function (x) { return x.id === id; })[0] : null;
    sp.textContent = '';
    if (!pc) return;
    sp.textContent = pc.nome;
    var s2 = d.createElement('small'), v = valores[id], f = api && api.fmt;
    s2.textContent = !pc.papel ? '' : PAPEL[pc.papel] + (f && v > 0 ? ': ' + f.reais(v) : pc.papel === 'dividas' ? ': você informa' : '');
    if (s2.textContent) sp.appendChild(s2);
  }

  /* ---------- a sanfona "por dentro": a rolagem abre um cartão por vez; o aberto é a janela da cena */
  cartoes.forEach(function (c, i) {
    var b = d.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'tab'); b.textContent = $('.lab', c).textContent;
    b.addEventListener('click', function () { irAoCartao(i); });
    dNav.appendChild(b);
    $('.aba', c).addEventListener('click', function () { irAoCartao(i); });
    $('.aba', c).setAttribute('aria-label', 'Abrir: ' + $('h3', c).textContent);
  });
  var abasDeCima = $$('button', dNav);
  function irAoCartao(i) { irPara(M.dTop + (i + 0.5) / cartoes.length * (M.dH - vh)); }
  function abrirCartao(i, agora) {
    D.i = i; D.k = calmo ? 1 : 0; D.t0 = agora; D.passo = -1; D.sel = null;
    cartoes.forEach(function (c, j) { c.classList.toggle('on', j === i); $('.aba', c).setAttribute('aria-expanded', j === i ? 'true' : 'false'); });
    abasDeCima.forEach(function (b, j) { b.setAttribute('aria-selected', j === i ? 'true' : 'false'); });
    if (abasDeCima[i] && abasDeCima[i].scrollIntoView && dNav.offsetWidth) { try { dNav.scrollLeft = abasDeCima[i].offsetLeft - 20; } catch (e) { /* sem rolagem lateral */ } }
    dNiveis.forEach(function (el) { el.style.opacity = 0; });
    dRot.style.opacity = 0;
  }
  function sanfona(y, dt, t, emCena) {
    var pd = c01((y - M.dTop) / Math.max(1, M.dH - vh)), i = Math.min(cartoes.length - 1, Math.floor(pd * cartoes.length));
    if (i !== D.i) abrirCartao(i, t);
    if (!emCena || !eng || raiz.classList.contains('sem-cena')) return false;
    var cartao = cartoes[i], rp = dPin.getBoundingClientRect(), rc = cartao.getBoundingClientRect();
    var ret = { x: rc.left - rp.left, y: rc.top - rp.top, w: rc.width, h: rc.height };
    if (ret.w < 8 || ret.h < 8) return true;
    morar(cartao, ret);
    D.k += (1 - D.k) * (calmo ? 1 : 1 - Math.exp(-dt / 0.45));
    if (D.k > 0.998) D.k = 1;
    var qualR = RECURSOS[i], estreito = ret.w < 620, sel = null;
    if (qualR === 'custo') {
      var ordem = ['piso', 'porta', 'placa', 'paredes', 'moveis'].filter(function (id) { return valores[id] > 0; });
      var passo = calmo ? 3 : Math.floor((t - D.t0 + 0.6) / 2.3);
      sel = ordem.length ? ordem[passo % ordem.length] : null;
      if (passo !== D.passo) { D.passo = passo; $$('.linhas li', cartao).forEach(function (li) { li.classList.toggle('agora', li.getAttribute('data-p') === sel); }); rotuloDaPeca(dRot, sel); }
    } else if (qualR === 'vocacao') sel = 'moveis';
    eng.quadro({ modo: 'recurso', qual: qualR, k: D.k, t: t - D.t0 + 1, sel: sel, nota: im ? im.nota : 0, niveis: niveis, ret: ret, dx: estreito ? 0 : Math.min(0.24, 190 / ret.w), dy: estreito ? 0.2 : 0.05 });
    // etiquetas do recurso em cena
    var med = eng.medidas(), dentro = function (q) { return q && q[2] && q[0] > ret.x + 12 && q[0] < ret.x + ret.w - 12 && q[1] > ret.y + 16 && q[1] < ret.y + ret.h - 16; };
    if (qualR === 'teto' && niveis && med && med.tipo === 'apto') {
      var ultimoY = -1e9;
      [1, niveis.mor, niveis.inv, niveis.min].forEach(function (f, j) {
        var q = eng.mundo(med.WT / 2 + 2.6, med.alt * (j === 1 ? niveis.min + (niveis.mor - niveis.min) * sm(D.k) : f), med.DT / 2);
        if (q && q[1] < ultimoY + 24) q[1] = ultimoY + 24;       // um nível colado no outro: a etiqueta de baixo desce um pouco
        if (q) ultimoY = q[1];
        if (por(dNiveis[j], dentro(q) ? q : null, D.k)) dNiveis[j].classList.toggle('flip', q[0] > ret.x + ret.w - 210);
      });
    } else dNiveis.forEach(function (el) { el.style.opacity = 0; });
    var qr = null;
    if (qualR === 'custo' && sel) qr = eng.ancora(sel);
    else if (qualR === 'referencia' && med && med.tipo === 'apto') qr = eng.mundo(med.ladoX, med.andarY, med.DT / 2);
    if (por(dRot, dentro(qr) ? qr : null, qr ? D.k : 0)) dRot.classList.toggle('flip', qr[0] > ret.x + ret.w - 230);
    return !calmo;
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
    Cena.aoPerder(function () { semCena('o navegador tirou a aceleração gráfica'); });
    Cena.motor().then(function (motor) {
      eng = motor;
      telaAnterior = ''; ajustarTela();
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

  /* Põe a cena no imóvel da história: a maquete, as ruas em volta e os faróis dos vizinhos. */
  function situar() {
    if (!eng || !im) return;
    var alvo = im;
    if (Cena.situacao.quem === 'home' && Cena.situacao.id === alvo.i) return;      // já está situada (ou a caminho) neste imóvel
    maq = Cena.maqueteDe(alvo);
    var med = eng.definirMaquete(maq);
    Cena.situacao.quem = 'home'; Cena.situacao.id = alvo.i;
    situado = '';
    Cena.entornoDe(alvo, 2700).then(function (e) {
      if (!eng || im !== alvo || Cena.situacao.quem !== 'home') return;
      rua = eng.definirImovel(alvo, e, { rua: Cena.ruaDe(alvo.e), vizinhos: viz, frente: med.frente, perto: Math.max(260, med.alt * 5.2) });
      $('span', ruaEl).textContent = rua && rua.nome ? rua.nome : '';
      situado = alvo.i;
      anotar('imóvel da história: ' + alvo.i + (e ? ', ' + e.vias.length + ' trechos de rua' : ', sem ruas'));
      pedir(true);
    });
  }

  /* ---------- os números de verdade */
  function texto(chave, html) { $$('[data-n="' + chave + '"]').forEach(function (el) { el.innerHTML = html; }); }
  function metros(v, f) { return v >= 1000 ? f.num(v / 1000, 1) + ' km' : f.num(Math.round(v / 10) * 10) + ' m'; }

  function candidatosDaHistoria(E) {
    var comIndice = E.ref.venda_m2.cidades, primeiro = E.porId.get(ID_DA_HISTORIA);
    var lista = E.imoveis.filter(function (o) {
      return o.uf === UF_HISTORIA && o.g === 0 && o.pz === 0 && o.nota >= Motor.FORTE && o.q >= 1 && o.ar >= 38 && o.ar <= 170 && o.vr > 0 && o.p >= 80e3 && comIndice[api.chaveCidade(o)] && Cena.andarDe(o.e).andar > 0;
    });
    lista.sort(function (a, b) { return b.nota - a.nota || b.f - a.f || b.ecoPct - a.ecoPct; });
    var visto = {}, r = [];
    if (primeiro && primeiro.g === 0) { r.push(primeiro); visto[primeiro.loc] = 1; }
    lista.forEach(function (o) { if (!visto[o.loc] && r.length < 6) { visto[o.loc] = 1; r.push(o); } });
    if (!r.length) {
      lista = E.imoveis.filter(function (o) { return o.uf === UF_HISTORIA && o.g === 0 && o.pz <= 1 && o.vr > 0 && o.ar > 0; });
      lista.sort(function (a, b) { return b.nota - a.nota; });
      if (lista.length) r.push(lista[0]);
    }
    return r;
  }

  function preencherGeral() {
    var E = api.E, m = E.meta, f = api.fmt, n = f.num, total = m.imoveis || E.imoveis.length;
    var data = m.data_geracao ? m.data_geracao.split('-').reverse().join('/') : '';
    var quando = data ? ', gerada em ' + data : '';
    var nEst = Object.keys(m.estados || {}).length;
    texto('imoveis', n(total));
    texto('lista', quando + ': ' + n(m.cidades.length) + ' cidades ' + (nEst === 27 ? 'nos 27 estados' : 'em ' + n(nEst) + ' estados'));
    var doEstado = E.cidades.filter(function (c) { return c.uf === UF_HISTORIA; }), nNoEstado = doEstado.reduce(function (s0, c) { return s0 + c.n; }, 0);
    var maior = E.estados && E.estados[0] && E.estados[0].uf === UF_HISTORIA;
    texto('estado', (maior ? 'O estado com mais imóveis na lista: ' : 'São ') + '<b>' + n(nNoEstado) + '</b>, em ' + n(doEstado.length) + ' cidades. A história segue um deles.');
    texto('rodape-lista', quando);

    // contagens por veredito e por cidade
    var cont = { farol: 0, agua: 0, neutro: 0, apagado: 0, risco: 0 };
    E.imoveis.forEach(function (o) { cont[Motor.veredito(o.nota, o.ecoPct).tom]++; });
    var tres = (E.estados || []).slice(0, 3);
    texto('t-imoveis', n(total));
    texto('t-imoveis-texto', 'A lista pública de imóveis à venda da Caixa, no Brasil inteiro' + quando + '. Os estados com mais imóveis: ' +
      tres.map(function (c) { return f.esc(c.nome) + ' (' + n(c.n) + ')'; }).join(', ').replace(/, ([^,]*)$/, ' e $1') + '.');
    texto('t-fortes', n(cont.farol));
    texto('todos', 'O Radar fez essa conta ' + n(total) + ' vezes.');
    texto('todos-texto', '<b>' + n(cont.farol) + '</b> passam de ' + Motor.FORTE + ' e aparecem em verde. A lista abre em ordem de oportunidade.');
    var pz = m.precisao || {}, exato = (pz[0] || 0) / total, vizinho = (pz[1] || 0) / total;
    texto('t-precisao', f.pct(exato + vizinho));
    texto('t-precisao-texto', f.pct(exato) + ' no número ou no lote exato e ' + f.pct(vizinho) + ' no número mais próximo da mesma rua ou na quadra, pelo cadastro de endereços do Censo 2022. O resto aparece como posição aproximada.');
    var partes = [['farol', 'Forte', '#b3f302'], ['agua', 'Boa', '#7ab800'], ['neutro', 'Razoável', '#86868b'], ['apagado', 'Fraca', '#c7c7cc'], ['risco', 'Acima da referência', '#d70015']];
    $('#h-faixa').innerHTML = partes.map(function (q) { return '<i style="width:' + (cont[q[0]] / total * 100).toFixed(2) + '%;background:' + q[2] + '"></i>'; }).join('');
    $('#h-faixa').setAttribute('aria-label', 'Divisão das notas: ' + partes.map(function (q) { return n(cont[q[0]]) + ' ' + q[1].toLowerCase(); }).join(', '));
    $('#h-legenda').innerHTML = partes.map(function (q) { return '<li><b>' + n(cont[q[0]]) + '</b><i style="background:' + q[2] + '"></i>' + q[1] + '</li>'; }).join('');

    // atalhos de cidade, as três melhores notas e as premissas
    $('#h-cidades-atalho').innerHTML = E.cidades.slice(0, 5).map(function (c) {
      return '<li><button type="button" data-cidade-c="' + c.c + '" data-cidade="' + f.esc(c.nome + ', ' + c.uf) + '">' + f.esc(c.nome) + '<small>' + n(c.n) + '</small></button></li>';
    }).join('');
    var visto = {}, tops = [];
    E.imoveis.slice().sort(function (a, b) { return b.nota - a.nota || b.ecoPct - a.ecoPct; })
      .forEach(function (o) { if (!visto[o.loc] && tops.length < 3) { visto[o.loc] = 1; tops.push(o); } });
    $('#h-lista').innerHTML = tops.map(api.cartao).join('');
    var Pm = E.prem;
    $('#h-prem').innerHTML = [
      ['ITBI', 'a alíquota da cidade; ' + n(Pm.itbiOutras, 1) + '% onde ela não está na tabela'], ['Cartório', n(Pm.cartorio, 1) + '%'],
      ['Leiloeiro, quando há', n(Pm.leiloeiro, 1) + '%'], [Motor.REFORMA_NOME[Pm.reforma], f.reais(Motor.REFORMA_M2[Pm.reforma]) + ' por m²'],
      ['Desocupação', f.reais(Pm.desocupacao)], ['Lucro de quem investe', n(Pm.margem) + '%']
    ].map(function (l) { return '<dt>' + l[0] + '</dt><dd>' + l[1] + '</dd>'; }).join('');

    // nomes das cidades com mais imóveis no estado da história, presos ao mapa do palco
    var porCidade = {}, porUf = {};
    E.imoveis.forEach(function (o) {
      var c = porCidade[o.c] || (porCidade[o.c] = { la: 0, lo: 0, n: 0 }); c.la += o.la; c.lo += o.lo; c.n++;
      var u = porUf[o.uf] || (porUf[o.uf] = { la: 0, lo: 0, n: 0 }); u.la += o.la; u.lo += o.lo; u.n++;
    });
    var caixaUF = $('#h-estados');
    if (caixaUF) {
      caixaUF.innerHTML = '';
      estadosRot = (E.estados || []).slice(0, 7).map(function (e) {
        var q = porUf[e.uf], el = d.createElement('div');
        el.className = 'marca-3d cid uf';
        el.innerHTML = '<span>' + f.esc(e.nome) + '<small>' + n(e.n) + '</small></span>';
        caixaUF.appendChild(el);
        return { el: el, la: q.la / q.n, lo: q.lo / q.n };
      });
    }
    var caixa = $('#h-cidades');
    caixa.innerHTML = '';
    cidades = E.cidades.filter(function (c) { return c.uf === UF_HISTORIA; }).slice(0, 6).map(function (c) {
      var q = porCidade[c.c], el = d.createElement('div');
      el.className = 'marca-3d cid';
      el.innerHTML = '<span>' + f.esc(c.nome) + '<small>' + n(c.n) + '</small></span>';
      caixa.appendChild(el);
      return { el: el, la: q.la / q.n, lo: q.lo / q.n };
    });
  }

  /* A barra da soma: o que já entrou na conta até a peça da vez, sobre o valor de referência. */
  function htmlSoma(partes, ate, vr, f) {
    var soma = 0, h = '', base = Math.max(vr, partes.reduce(function (s, q) { return s + q[1]; }, 0));
    partes.slice(0, ate + 1).forEach(function (q, k) {
      if (!(q[1] > 0)) return;
      soma += q[1];
      h += '<i' + (k === ate ? ' class="agora"' : '') + ' style="width:' + (q[1] / base * 100).toFixed(2) + '%" title="' + q[0] + '"></i>';
    });
    return '<div class="soma"><div class="soma-barra" role="img" aria-label="Soma até aqui: ' + f.reais(soma) + ' de ' + f.reais(vr) + ' do valor de referência">' + h + '</div>' +
      '<div class="soma-leg"><span>Soma até aqui<b>' + f.reais(soma) + '</b></span><span>Valor de referência<b>' + f.reais(vr) + '</b></span></div></div>';
  }

  function preencherImovel() {
    var E = api.E, f = api.fmt, R = f.reais, n = f.num, Dt = det = api.detalhar(im), s = Dt.noMinimo, Pm = E.prem, ref = E.ref;
    var cidN = api.chaveCidade(im), chave = cidN + '|' + Motor.norm(im.b), mqt = Cena.maqueteDe(im), modo = api.modo(im);
    var partesE = im.e.split(', '), numero = (partesE[1] || '').replace(/^n\.\s*/i, '');
    var curto = f.esc(partesE[0] + (numero && numero !== '0' ? ', ' + numero : '') + (mqt.numero && mqt.tipo === 'apto' ? ', apto ' + mqt.numero : ''));
    valores = { piso: s.lance, porta: s.itbi, placa: s.cartorio + s.leiloeiro, paredes: s.reforma, moveis: s.desocupacao, predio: s.dividas, lote: s.dividas, teto: Dt.tetoMorar };
    niveis = im.vr > 0 ? { min: Math.min(1, im.p / im.vr), inv: Math.min(1, Dt.tetoInvestir / im.vr), mor: Math.min(1, Dt.tetoMorar / im.vr) } : null;

    texto('endereco', 'Este aqui: <b>' + curto + '</b>, em ' + f.esc(im.cid) + '. ' +
      (im.pz === 0 ? 'O Radar achou o número exato no cadastro de endereços do Censo.' : 'A posição no mapa é aproximada, e a ficha avisa.'));
    texto('titulo', f.esc(api.titulo(im)) + '.');
    texto('pedido', im.a > im.p
      ? 'A Caixa pede <b>' + R(im.p) + '</b> e avaliou em <b>' + R(im.a) + '</b>. Parece ótimo. Falta fazer a conta.'
      : 'A Caixa pede <b>' + R(im.p) + '</b>. Falta fazer a conta.');

    // o metro quadrado e o aluguel, com os índices públicos da cidade ou do bairro
    var vm = ref.venda_m2.bairros[chave] || ref.venda_m2.cidades[cidN], val = ref.valorizacao_12m && ref.valorizacao_12m.cidades[cidN];
    var onde = ref.venda_m2.bairros[chave] ? f.esc(im.b) : f.esc(im.cid), m2a = im.ar > 0 ? im.a / im.ar : 0, m2p = im.ar > 0 ? im.p / im.ar : 0;
    if (vm && im.ar > 0) {
      var mesmaFonte = val && val.fonte === vm.fonte && val.mes === vm.mes;
      texto('metro', 'Em ' + onde + ', o metro quadrado anunciado para venda está em <b>' + R(vm.v) + '</b>, na média' +
        (val ? ', e subiu <b>' + n(val.v, 2) + '%</b> em 12 meses' + (mesmaFonte ? '' : ' (' + f.esc(val.fonte) + ', ' + f.esc(val.mes) + ')') : '') +
        ' (' + f.esc(vm.fonte) + ', ' + f.esc(vm.mes) + '). A Caixa pede <b>' + R(m2p) + '</b> por metro neste.');
    } else if (im.ar > 0) texto('metro', 'A Caixa avaliou este em <b>' + R(m2a) + '</b> por metro quadrado e pede <b>' + R(m2p) + '</b>.');
    var trio = [];
    if (vm) trio.push(['Anúncios de venda em ' + onde, vm.v, '']);
    if (m2a > 0) trio.push(['Avaliação da Caixa', m2a, '']);
    if (m2p > 0) trio.push(['Preço mínimo', m2p, 'var(--verde)']);
    var teto3 = Math.max.apply(null, trio.map(function (q) { return q[1]; }).concat([1]));
    texto('metro-trio', trio.map(function (q) { return '<div><dt>' + q[0] + '</dt><dd>' + R(q[1]) + ' por m²</dd><i style="--v:' + (q[1] / teto3).toFixed(3) + (q[2] ? ';--c:' + q[2] : '') + '"></i></div>'; }).join(''));
    var am = ref.aluguel_m2.bairros[chave] || ref.aluguel_m2.cidades[cidN], al = Dt.aluguel;
    if (al) {
      texto('aluguel', (am ? 'O aluguel anunciado em ' + (ref.aluguel_m2.bairros[chave] ? f.esc(im.b) : f.esc(im.cid)) + ' está em <b>' + n(am.v, 2).replace(/,(\d)$/, ',$10') + ' reais por m²</b> ao mês, na média (' + f.esc(am.fonte) + ', ' + f.esc(am.mes) + '). ' : '') +
        'Para este apartamento, o Radar estima perto de <b>' + R(al.valor) + ' por mês</b>: ' + f.pct(al.retorno, 1) + ' ao ano sobre tudo o que você gasta.');
      texto('aluguel-fonte', al.metodo === 'bairro'
        ? 'Estimativa: o aluguel por m² do bairro vezes a área do apartamento.'
        : 'Estimativa: rendimento médio de aluguel, ' + n(al.base.v, 2) + '% ao ano (' + f.esc(al.base.fonte) + ', ' + f.esc(al.base.mes) + '), aplicado ao valor de referência.');
    }

    // o andar e o apartamento
    var sabido = mqt.tipo === 'apto' && mqt.andarSabido;
    texto('andar-t', sabido ? (ORDINAL[mqt.andar] || mqt.andar + 'º') + ' andar.' : 'O prédio, por dentro.');
    texto('andar', sabido ? 'O número ' + f.esc(mqt.numero) + ' vem do anúncio. O Radar acende o andar e abre o prédio ali.' : 'O Radar abre o prédio para mostrar a unidade por dentro.');
    $('span', andarEl).textContent = sabido ? mqt.andar + 'º andar' : 'A unidade';
    var extras = [];
    if (im.v > 0) extras.push(f.plural(im.v, 'vaga', 'vagas'));
    (im.x || []).forEach(function (x) { extras.push(f.esc(x)); });
    texto('apto-t', 'Por dentro: ' + (im.q > 0 ? f.plural(im.q, 'quarto', 'quartos') : 'planta livre') + (im.ar > 0 ? ', ' + n(im.ar) + ' m².' : '.'));
    texto('apto', (extras.length ? 'Com ' + extras.join(', ').replace(/, ([^,]*)$/, ' e $1') + '. ' : '') + (im.f ? 'Aceita financiamento. ' : 'Só à vista. ') + f.esc(Motor.comoComprar(im.modo)));

    // a conta, peça por peça
    var custas = s.cartorio + s.leiloeiro, extra = s.desocupacao + s.dividas;
    var partes = [['Lance', s.lance], ['ITBI', s.itbi], ['Custas', custas], ['Reforma', s.reforma], ['Desocupação e dívidas', extra]];
    texto('lance', 'É a base de tudo: <b>' + R(s.lance) + '</b>, o preço mínimo que a Caixa aceita' + (im.a > im.p ? ', ' + f.pct(1 - im.p / im.a) + ' abaixo da avaliação dela' : '') + '.');
    texto('itbi', 'O imposto da prefeitura para o imóvel passar para o seu nome. Em ' + f.esc(im.cid) + ', a conta usa ' + n(Dt.taxas.itbi * 100, 1) + '%: <b>' + R(s.itbi) + '</b>. É uma premissa, e você muda na ficha.');
    texto('custas-t', mqt.numero ? 'A placa do ' + f.esc(mqt.numero) + ' são as custas.' : 'A placa são as custas.');
    texto('custas', 'Escritura e registro em cartório, ' + n(Dt.taxas.cartorio * 100, 1) + '%: <b>' + R(s.cartorio) + '</b>. ' + (Dt.temLeiloeiro
      ? 'Nesta forma de venda entra a comissão do leiloeiro, ' + n(Dt.taxas.leiloeiro * 100, 1) + '%: <b>' + R(s.leiloeiro) + '</b>.'
      : 'Nesta forma de venda não há leiloeiro. Em leilão e licitação, o Radar soma mais ' + n(Pm.leiloeiro, 1) + '% de comissão.'));
    texto('reforma', s.reforma > 0
      ? Motor.REFORMA_NOME[Pm.reforma] + ', ' + R(Motor.REFORMA_M2[Pm.reforma]) + ' por m²: <b>' + R(s.reforma) + '</b> para ' + n(im.ar) + ' m². Na ficha você troca o padrão ou tira a reforma da conta.'
      : 'Hoje a conta está sem reforma. Na ficha você escolhe leve, média ou pesada, por metro quadrado.');
    texto('iptu', 'Em leilão, o que estiver atrasado fica com quem compra. Nas outras formas de venda, o anúncio diz quem paga. ' +
      (Dt.temLeiloeiro ? 'Este vai a leilão: confira o valor no edital. ' : 'Este é ' + f.esc(modo.toLowerCase()) + ': confira no anúncio. ') +
      'A ficha tem um campo para somar esse valor' + (s.dividas > 0 ? ', hoje com ' + R(s.dividas) : '') + '.' +
      (s.desocupacao > 0 ? ' E a conta já separa <b>' + R(s.desocupacao) + '</b> para o caso de alguém ainda morar lá: são os móveis.' : ''));
    ['lance', 'itbi', 'custas', 'reforma', 'iptu'].forEach(function (c, k) { texto('soma-' + c, im.vr > 0 ? htmlSoma(partes, k, im.vr, f) : ''); });
    var linha = function (rot, v, classe) { return '<div' + (classe ? ' class="' + classe + '"' : '') + '><dt>' + rot + '</dt><dd>' + R(v) + '</dd></div>'; };
    var conta = linha('Lance pelo preço mínimo', s.lance) + linha('ITBI, ' + n(Dt.taxas.itbi * 100, 1) + '%', s.itbi) + linha('Cartório, ' + n(Dt.taxas.cartorio * 100, 1) + '%', s.cartorio);
    if (Dt.temLeiloeiro) conta += linha('Leiloeiro, ' + n(Dt.taxas.leiloeiro * 100, 1) + '%', s.leiloeiro);
    if (s.reforma > 0) conta += linha(Motor.REFORMA_NOME[Pm.reforma], s.reforma);
    if (s.desocupacao > 0) conta += linha('Provisão para desocupar', s.desocupacao);
    if (s.dividas > 0) conta += linha('Dívidas que ficam com você', s.dividas);
    texto('conta', conta + linha('Você precisa ter', s.total, 'total'));
    texto('tetos', 'Com tudo somado, você precisa ter <b>' + R(s.total) + '</b>. Para morar, vale dar lance até <b>' + R(Dt.tetoMorar) + '</b>. Para investir e ainda sobrar ' + n(Pm.margem) +
      '% de lucro na revenda, até <b>' + R(Dt.tetoInvestir) + '</b>.');
    texto('nota', 'Nota ' + im.nota + '. ' + f.esc(Dt.veredito.texto) + '.');
    texto('nota-texto', (s.ecoPct > 0 ? 'Com todos os custos, sai <b>' + f.pct(s.ecoPct) + ' abaixo</b> do valor de referência.' : 'Com todos os custos, sai ' + f.pct(-s.ecoPct) + ' acima do valor de referência.') +
      ' A nota junta preço, confiança na referência, facilidade de compra e de revenda.');
    texto('nota-partes', api.notaPartes(im, Dt));
    $('span', pino).innerHTML = curto + '<small>' + f.esc(im.cid) + '</small>';

    var caixa = $('#h-caixa'), sv = api.linkStreetView(im), elSv = $('#h-sv');
    caixa.href = api.linkCaixa(im); caixa.target = '_blank'; caixa.rel = 'noopener noreferrer';
    $('#h-ficha').href = $('#h-ficha-2').href = '#imovel-' + im.i;
    if (sv) { elSv.href = sv; elSv.target = '_blank'; elSv.rel = 'noopener noreferrer'; elSv.hidden = false; } else elSv.hidden = true;

    // os vizinhos da lista: para os faróis da cena, o cartão do raio e os textos
    viz = Cena.vizinhosDe(im, E.imoveis, 2700, Motor.FORTE);
    var a1 = viz.filter(function (v) { return v.d <= 1000; }), a2 = viz.filter(function (v) { return v.d <= 2000; });
    var pts = '', fortes2 = 0;
    Cena.vizinhosDe(im, E.imoveis, 3300, Motor.FORTE).forEach(function (v) {
      if (v.d <= 2000 && v.forte) fortes2++;
      pts += '<circle cx="' + (150 + v.x / 1000 * 34).toFixed(1) + '" cy="' + (75 + v.z / 1000 * 34).toFixed(1) + '" r="' + (v.forte ? 3 : 2) + '" fill="' + (v.forte ? '#7ab800' : '#86868b') + '" opacity="' + (v.d <= 2000 ? 1 : 0.35) + '"/>';
    });
    $('#h-raio').innerHTML = '<circle cx="150" cy="75" r="68" fill="rgba(179,243,2,.16)" stroke="#7ab800" stroke-width="1.5" stroke-dasharray="4 3"/>' + pts +
      '<circle cx="150" cy="75" r="5" fill="#1d1d1f" stroke="#fff" stroke-width="2"/>';
    texto('raio', 'A 2 km do apartamento da história: ' + f.plural(a2.length, 'imóvel', 'imóveis') + ', ' + n(fortes2) + ' com nota forte.');
    $('span', aneisEl[0]).textContent = '500 m'; $('span', aneisEl[1]).textContent = '1 km';
    im._perto = { n1: a1.length, f1: a1.filter(function (v) { return v.forte; }).length };
    preencherArredores();

    // a sanfona
    var pzm = E.meta.precisao || {}, tot = E.meta.imoveis || E.imoveis.length;
    texto('d-de', 'Aqui, no apartamento da história: ' + curto + '.');
    texto('d-endereco', 'Cada imóvel é localizado pelo cadastro de endereços do Censo 2022. ' + (im.pz === 0 ? 'Este caiu no número exato.' : 'Este ficou com posição aproximada.') + ' Quando só dá para chegar na rua ou no bairro, a ficha avisa.');
    texto('d-referencia', 'O Radar compara a avaliação da Caixa com imóveis parecidos da própria lista, no mesmo prédio ou na mesma rua, e fica com o menor valor. ' +
      (im.rl <= 1 ? 'Aqui achou ' + f.plural(im.rn, 'parecido', 'parecidos') + (im.rl === 0 ? ' no mesmo endereço.' : ' na mesma rua.') : 'Aqui não há parecidos por perto: vale a avaliação da Caixa, e a ficha avisa.'));
    texto('d-referencia-f', '<li><b>' + R(im.vr) + '</b>valor de referência deste apartamento</li>' +
      (s.ecoPct > 0 ? '<li><b>' + f.pct(s.ecoPct) + '</b>abaixo dele, já com todos os custos</li>' : ''));
    var li = function (id, rot, v) { return v > 0 ? '<li data-p="' + id + '"><span>' + rot + '</span><b>' + R(v) + '</b></li>' : ''; };
    texto('d-custo', li('piso', 'Lance pelo preço mínimo', s.lance) + li('porta', 'ITBI', s.itbi) + li('placa', Dt.temLeiloeiro ? 'Cartório e leiloeiro' : 'Cartório', custas) +
      li('paredes', Motor.REFORMA_NOME[Pm.reforma], s.reforma) + li('moveis', 'Provisão para desocupar', s.desocupacao) + li('predio', 'Dívidas que ficam com você', s.dividas) +
      '<li class="total"><span>Você precisa ter</span><b>' + R(s.total) + '</b></li>');
    texto('d-teto', 'A altura do prédio é o valor de referência. O verde é a sua folga: do preço mínimo até o teto para morar. A faixa branca é o teto de quem investe.');
    var nv = [['Valor de referência', im.vr, ''], ['Teto para morar', Dt.tetoMorar, 'forte'], ['Teto para investir', Dt.tetoInvestir, ''], ['Preço mínimo', im.p, '']];
    dNiveis.forEach(function (el, j) { el.className = 'marca-3d etiq nivel' + (nv[j][2] ? ' ' + nv[j][2] : ''); $('span', el).innerHTML = nv[j][0] + '<b>' + f.curto(nv[j][1]) + '</b>'; });
    texto('d-vocacao', al ? 'Morar, alugar por mês, temporada ou revender: o Radar estima cada caminho. Aqui o aluguel sairia perto de <b>' + R(al.valor) + ' por mês</b>, ' + f.pct(al.retorno, 1) + ' ao ano sobre tudo o que você gasta.'
      : 'Morar, alugar por mês, temporada ou revender: o Radar estima cada caminho e diz de onde tirou o número.');
    texto('d-vocacao-f', Dt.vocacao.slice(0, 4).map(function (v) { return '<li class="f' + v.forca + '">' + f.esc(v.titulo) + ': ' + FORCA[v.forca] + '</li>'; }).join(''));
    texto('d-nota-t', 'Nota ' + im.nota + '.');
    texto('d-nota', f.esc(Dt.veredito.texto) + '. De 0 a 100, ela junta as quatro partes abaixo. De ' + Motor.FORTE + ' para cima, o imóvel aparece em verde no mapa.');
    texto('d-nota-f', api.notaPartes(im, Dt));
    texto('d-endereco-f', '<li><b>' + f.pct(((pzm[0] || 0) + (pzm[1] || 0)) / tot) + '</b>dos imóveis no número exato ou no vizinho da mesma rua</li>' +
      '<li><b>' + n(a1.length) + '</b>' + (a1.length === 1 ? 'outro imóvel da lista' : 'outros imóveis da lista') + ' a 1 km deste</li>');

    // régua e simulador com o mesmo componente da ficha
    $('#h-regua').innerHTML = api.regua(im, Dt);
    var teto = Math.max(im.vr, Dt.tetoMorar, im.p) * 1.08, faixa = $('#h-lance');
    faixa.min = Math.floor(im.p); faixa.max = Math.ceil(teto); faixa.step = teto > 2e6 ? 5000 : teto > 4e5 ? 1000 : 500; faixa.value = Math.floor(im.p);
    simular();
    texto('regua-de', f.esc(api.titulo(im)) + ', em ' + f.esc(im.cid) + '. É o apartamento da história.');
    $('#h-resumo').textContent = api.resumo(im);
    D.passo = -1;
  }

  /* O que depende do mapa em volta (a praia e os nomes dos bairros) chega depois, junto com os quadrados. */
  function preencherArredores() {
    if (!api || !im) return;
    var f = api.fmt, pr = im._perto || { n1: 0, f1: 0 }, frase = 'As ruas, o mar e os prédios são os do mapa de verdade. ';
    if (praia && praia.d <= 2500) frase += 'A praia mais próxima fica a uns <b>' + metros(praia.d, f) + '</b>. ';
    frase += pr.n1 ? 'Num raio de 1 km há <b>' + f.plural(pr.n1, 'outro imóvel', 'outros imóveis') + '</b> da lista' + (pr.f1 ? ', ' + f.num(pr.f1) + ' com nota forte.' : '.') : 'Os pinos são os outros imóveis da lista por perto.';
    texto('arredores', frase);
    $('span', praiaEl).textContent = praia && praia.d <= 2500 ? 'Praia a ' + metros(praia.d, f) : '';
    var caixa = $('#h-bairros');
    caixa.innerHTML = '';
    bairros = ent ? ent.lugares.filter(function (l) { var d2 = l.x * l.x + l.z * l.z; return (l.tipo === 'neighbourhood' || l.tipo === 'macrohood') && d2 < 2300 * 2300 && d2 > 450 * 450; })   // perto do alfinete o nome não cabe
      .sort(function (a, b) { return (a.x * a.x + a.z * a.z) - (b.x * b.x + b.z * b.z); }).slice(0, 9).map(function (l) {
        var el = d.createElement('div');
        el.className = 'marca-3d bairro';
        el.innerHTML = '<span>' + f.esc(l.nome) + '</span>';
        caixa.appendChild(el);
        return { el: el, x: l.x, z: l.z };
      }) : [];
    if (praia && praia.d <= 2500) {
      var lista = $('[data-n="d-endereco-f"]');
      if (lista && !$('.da-praia', lista)) lista.insertAdjacentHTML('beforeend', '<li class="da-praia"><b>' + metros(praia.d, f) + '</b>até a praia mais próxima, em linha reta</li>');
    }
  }

  function simular() {
    if (!api || !im || !det) return;
    var f = api.fmt, lance = Math.max(im.p, +$('#h-lance').value || 0), s = api.simular(im, lance), e = api.escala(im, det);
    $('#h-lance-v').textContent = f.reais(lance);
    $('#h-lance-frase').innerHTML = 'Com esse lance você precisa ter <b>' + f.reais(s.total) + '</b> e ' +
      (s.ecoPct > 0 ? 'fica <b>' + f.pct(s.ecoPct) + ' abaixo</b> do valor de referência.' : 'passa <b>' + f.pct(-s.ecoPct) + '</b> do valor de referência.');
    var marca = $('#h-regua .seu-lance');
    if (marca) marca.style.left = Math.max(0, Math.min(100, (lance - e.a) / (e.b - e.a) * 100)).toFixed(2) + '%';
  }
  function escolher(k) {
    qual = k; im = candidatos[k]; rua = null; praia = null; ent = null; bairros = [];
    $('span', ruaEl).textContent = '';
    preencherImovel();
    situar();
    var alvo = im;
    Cena.entornoDe(alvo, 2700).then(function (e) {
      if (im !== alvo || !e) return;
      ent = e;
      praia = Cena.maisPerto(e.areas.filter(function (a) { return a.tipo === 'praia'; }));
      preencherArredores();
      pedir(true);
    });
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
      rotuloDaPeca(xRot, X.sel);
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
    if ((el = e.target.closest('[data-cidade-c]'))) api.regiao({ tipo: 'cidade', c: +el.getAttribute('data-cidade-c'), nome: el.getAttribute('data-cidade') });
    else if ((el = e.target.closest('[data-cidade]'))) api.buscar(el.getAttribute('data-cidade'));
    else if ((el = e.target.closest('[data-f]'))) { try { api.filtrar(JSON.parse(el.getAttribute('data-f'))); } catch (x) { location.hash = 'radar'; } }
    else if ((el = e.target.closest('#h-lista .cartao'))) { var o = api.E.imoveis[+el.getAttribute('data-k')]; if (o) api.abrir(o.i); }
    else if (e.target.closest('#h-sobre')) api.sobre();
    else if (e.target.closest('#h-outro') && candidatos.length > 1) {
      escolher((qual + 1) % candidatos.length);
      irPara(palco.offsetTop + P('mapa', 0.95) * (M.heroH - vh));
    }
  });

  d.addEventListener('radar-vista', function (e) {
    ativa = e.detail !== 'radar';
    if (!ativa) return;
    medir(); focar(); iniciarCena();
    if (eng && im && Cena.situacao.quem !== 'home') { telaAnterior = ''; ajustarTela(); situar(); }     // a ficha usou a cena: ela volta para a história
    pedir(true);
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
  abrirCartao(0, 0);
  // A cena só começa quando a home está na tela: quem abre direto no sistema não paga por ela.
  if (ativa) setTimeout(iniciarCena, 60);
  window.__home = { S: S, X: X, D: D, cena: function () { return eng; }, imovel: function () { return im; }, casa: function () { return im; } };
})();
