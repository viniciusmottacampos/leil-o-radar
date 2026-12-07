/* Palco 3D da ficha: no lugar da foto que a lista da Caixa não traz, a ficha abre com três vistas do imóvel.
   Região: as ruas e o mar de verdade vistos de cima, com os outros imóveis da lista em volta.
   Imóvel: a maquete do tipo certo (prédio com o andar aceso, casa ou terreno).
   Conta: a maquete em peças, cada peça com o seu custo.
   Usa a mesma tela 3D da home. Sem aceleração gráfica, mostra a região num desenho plano. */
(function () {
  'use strict';
  var d = document;
  if (!window.Radar || !window.Cena) return;
  function $(s, el) { return (el || d).querySelector(s); }
  function $$(s, el) { return [].slice.call((el || d).querySelectorAll(s)); }
  var mq = window.matchMedia ? function (q) { return matchMedia(q).matches; } : function () { return false; };
  var calmo = mq('(prefers-reduced-motion: reduce)');
  var PAPEL = { lance: 'Lance', itbi: 'ITBI', custas: 'Custas', reforma: 'Reforma', desocupacao: 'Desocupação', dividas: 'Dívidas', teto: 'Teto para morar' };
  var NA_FRASE = { lance: 'o lance', itbi: 'o ITBI', custas: 'as custas de cartório', reforma: 'a reforma', desocupacao: 'a provisão para desocupar', dividas: 'as dívidas', teto: 'o teto para morar' };
  var ORDEM = ['lance', 'itbi', 'custas', 'reforma', 'desocupacao', 'dividas', 'teto'];
  var api = null, eng = null, F = null, raf = 0, ultimo = 0, t0 = performance.now(), semGl = false;

  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function anotar(t) { try { Radar.anotar('ficha 3D: ' + t); } catch (e) { /* sem diário */ } }
  Radar.quando(function (a) { api = a; });

  function valoresDe(D) {
    var s = D.noMinimo;
    return { lance: s.lance, itbi: s.itbi, custas: s.cartorio + s.leiloeiro, reforma: s.reforma, desocupacao: s.desocupacao, dividas: s.dividas, teto: D.tetoMorar };
  }
  function metros(v) { var f = api.fmt; return v >= 1000 ? f.num(v / 1000, 1) + ' km' : f.num(Math.round(v / 10) * 10) + ' m'; }

  /* ---------- abrir, redesenhar e fechar acompanham a ficha */
  d.addEventListener('radar-ficha', function (e) {
    var q = e.detail || {};
    if (!api) Radar.quando(function (a) { api = a; });      // ficha aberta direto pelo link: os dados já estão prontos, é só pegar
    if (!q.im || !api) fechar(); else abrir(q.im, q.D);
  });

  function abrir(im, D) {
    var caixa = d.getElementById('ficha-palco');
    if (!caixa) return fechar();
    var mesmo = F && F.im === im;
    if (!mesmo) {
      fechar();
      F = { im: im, vista: calmo ? 'imovel' : 'regiao', reg: calmo ? 0 : 1, regAlvo: calmo ? 0 : 1, e: 0, eAlvo: 0, az: -0.58, el: 17, sel: null, fixo: false, tocou: false, passo: -1, tc: 0,
        pronto: false, plano: false, ent: null, viz: [], maq: null, med: null, arrasto: null, largura: 0, altura: 0 };
    }
    F.caixa = caixa; F.D = D; F.valores = valoresDe(D);
    F.telaEl = $('#fp-tela', caixa); F.rot = $('#fp-rot', caixa); F.pino = $('#fp-pino', caixa); F.leg = $('#fp-legenda', caixa); F.pecasEl = $('#fp-pecas', caixa);
    ligar(caixa);
    if (mesmo) {
      // a ficha foi redesenhada (mudou uma premissa): a tela volta para o lugar e os valores se atualizam
      if (F.pronto) { caixa.setAttribute('data-estado', 'pronto'); hospedar(); pecas(); }
      else if (F.plano) desenharPlano();
      abas(); legenda(); pedir();
      return;
    }
    abas(); legenda();
    preparar(im);
  }

  function fechar() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (F && F.obs) { try { F.obs.disconnect(); } catch (e) { /* sem observador */ } }
    if (F && F.pronto) {       // a tela 3D volta para a home, que é onde ela mora
      var tela = Cena.tela(), casa = d.getElementById('h-pin');
      if (tela && casa && tela.parentNode !== casa) { casa.insertBefore(tela, casa.firstChild); tela.style.left = tela.style.top = tela.style.width = tela.style.height = ''; }
    }
    F = null;
  }

  function preparar(im) {
    var meu = F;
    Cena.entornoDe(im, 1400).then(function (ent) {
      if (F !== meu) return;
      F.ent = ent;
      F.viz = Cena.vizinhosDe(im, api.E.imoveis, 1500, Motor.FORTE);
      F.praia = ent ? Cena.maisPerto(ent.areas.filter(function (a) { return a.tipo === 'praia'; })) : null;
      legenda();
      if (semGl || !Radar.temWebGL() || Cena.perdido()) return plano('sem aceleração gráfica');
      return Cena.motor().then(function (m) {
        if (F !== meu) return;
        eng = m;
        F.maq = Cena.maqueteDe(im);
        F.med = eng.definirMaquete(F.maq);
        eng.definirImovel(im, ent, { rua: Cena.ruaDe(im.e), vizinhos: F.viz, frente: F.med.frente, perto: Math.max(260, F.med.alt * 5.2), alcance: 1800 });
        Cena.situacao.quem = 'ficha'; Cena.situacao.id = im.i;
        F.pronto = true;
        hospedar(); pecas(); legenda();
        F.caixa.setAttribute('data-estado', 'pronto');
        anotar('pronto: ' + im.i + ', ' + F.maq.tipo);
        pedir();
        if (!calmo) setTimeout(function () { if (F === meu && F.vista === 'regiao' && !F.tocou) irPara('imovel', true); }, 1100);
      });
    }).catch(function (e) { if (F === meu) plano(e && e.message); });
  }
  Cena.aoPerder(function () { semGl = true; if (F) { F.pronto = false; plano('o navegador tirou a aceleração gráfica'); } });

  /* A tela 3D entra no palco da ficha e fica do tamanho dele. */
  function hospedar() {
    var tela = Cena.tela();
    if (!tela || !F || !F.telaEl) return;
    if (tela.parentNode !== F.telaEl) { F.telaEl.textContent = ''; F.telaEl.appendChild(tela); }
    tela.style.left = tela.style.top = tela.style.width = tela.style.height = '';
    medir(true);
    if (F.obs) { try { F.obs.disconnect(); } catch (e) { /* idem */ } }
    if (window.ResizeObserver) { F.obs = new ResizeObserver(function () { medir(false); pedir(); }); F.obs.observe(F.caixa); }
  }
  function medir(forca) {
    if (!F || !F.pronto || !eng) return;
    var w = Math.max(2, F.caixa.clientWidth), h = Math.max(2, F.caixa.clientHeight);
    if (!forca && w === F.largura && h === F.altura) return;
    F.largura = w; F.altura = h;
    eng.tamanho(w, h, Math.min(window.devicePixelRatio || 1, 2));
  }

  /* ---------- as três vistas */
  function irPara(vista, sozinho) {
    if (!F) return;
    if (!sozinho) F.tocou = true;
    F.vista = vista;
    F.regAlvo = vista === 'regiao' ? 1 : 0;
    F.eAlvo = vista === 'conta' ? 1 : 0;
    if (vista === 'conta') { F.tc = performance.now(); F.passo = -1; F.fixo = false; } else F.sel = null;
    abas(); legenda(); pedir();
  }
  function abas() {
    if (!F) return;
    $$('.fp-abas button', F.caixa).forEach(function (b) {
      var v = b.getAttribute('data-v');
      b.setAttribute('aria-selected', v === F.vista ? 'true' : 'false');
      b.hidden = F.plano && v !== 'regiao';
    });
    if (F.pecasEl) F.pecasEl.hidden = F.vista !== 'conta' || !F.pronto;
  }
  function listaDePecas() {
    if (!eng || !F || !F.pronto) return [];
    var ps = eng.pecas().filter(function (p) { return p.papel && (F.valores[p.papel] > 0 || p.papel === 'dividas'); });
    ps.sort(function (a, b) { return ORDEM.indexOf(a.papel) - ORDEM.indexOf(b.papel); });
    return ps;
  }
  function pecas() {
    if (!F || !F.pecasEl) return;
    var f = api.fmt;
    F.lista = listaDePecas();
    F.pecasEl.innerHTML = F.lista.map(function (p) {
      var v = F.valores[p.papel];
      return '<button type="button" data-p="' + p.id + '" aria-pressed="' + (F.sel === p.id ? 'true' : 'false') + '">' + PAPEL[p.papel] + '<b>' + (v > 0 ? f.curto(v) : 'a conferir') + '</b></button>';
    }).join('');
    F.pecasEl.hidden = F.vista !== 'conta';
  }
  function escolher(id, fixo) {
    if (!F) return;
    F.sel = id; if (fixo) F.fixo = true;
    var faixa = F.pecasEl;
    $$('button', faixa).forEach(function (b) {
      var on = b.getAttribute('data-p') === id;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (!on) return;          // a peça escolhida fica à vista na faixa, sem cortar as vizinhas à toa
      if (b.offsetLeft - 14 < faixa.scrollLeft) faixa.scrollLeft = Math.max(0, b.offsetLeft - 14);
      else if (b.offsetLeft + b.offsetWidth + 14 > faixa.scrollLeft + faixa.clientWidth) faixa.scrollLeft = b.offsetLeft + b.offsetWidth + 14 - faixa.clientWidth;
    });
    var p = (F.lista || []).filter(function (x) { return x.id === id; })[0], sp = $('span', F.rot);
    sp.textContent = '';
    if (p) { sp.textContent = p.nome; var sm2 = d.createElement('small'); sm2.textContent = PAPEL[p.papel] + (F.valores[p.papel] > 0 ? ': ' + api.fmt.reais(F.valores[p.papel]) : ': confira no anúncio'); sp.appendChild(sm2); }
    legenda();
  }
  function legenda() {
    if (!F || !F.leg) return;
    var f = api.fmt, im = F.im, t = '';
    if (F.vista === 'regiao' || F.plano) {
      var a1 = F.viz.filter(function (v) { return v.d <= 1000; }), fortes = a1.filter(function (v) { return v.forte; }).length;
      t = (im.pz >= 2 ? 'Posição aproximada. ' : '') + (F.ent ? (a1.length ? f.plural(a1.length, 'outro imóvel', 'outros imóveis') + ' da lista a 1 km' + (fortes ? ', ' + f.num(fortes) + ' com nota forte' : '') + '.' : 'Nenhum outro imóvel da lista a 1 km.') : 'Carregando as ruas em volta…');
      if (F.praia && F.praia.d <= 2500) t += ' Praia a ' + metros(F.praia.d) + '.';
      if (F.plano) t += ' Ruas do mapa de verdade, vistas de cima.';
    } else if (!F.pronto) t = 'Carregando o 3D…';
    else if (F.vista === 'imovel') {
      var m = F.maq;
      t = m.tipo === 'apto' ? (m.andarSabido ? m.andar + 'º andar aceso, pelo número ' + m.numero + '. ' : '') + 'Maquete ilustrativa' + (m.comercial ? '.' : im.q > 0 ? ', com ' + f.plural(im.q, 'quarto', 'quartos') + '.' : '.')
        : m.tipo === 'casa' ? 'Maquete ilustrativa de uma casa térrea.' : 'Maquete ilustrativa do lote' + (im.ar > 0 ? ', com ' + f.num(im.ar) + ' m².' : '.');
      t += ' Arraste para girar.';
    } else {
      var p = (F.lista || []).filter(function (x) { return x.id === F.sel; })[0];
      t = p ? p.nome + ': ' + NA_FRASE[p.papel] + (F.valores[p.papel] > 0 ? ', ' + f.reais(F.valores[p.papel]) + '.' : p.papel === 'dividas' ? '. IPTU e condomínio atrasados: o anúncio diz quem paga.' : '.')
        : 'Cada peça é um custo da conta. Toque numa para ver.';
    }
    if (F.leg.textContent !== t) F.leg.textContent = t;
  }

  /* ---------- quadro a quadro */
  function pedir() { if (!raf && F && F.pronto) raf = requestAnimationFrame(quadro); }
  function quadro(agora) {
    raf = 0;
    if (!F || !F.pronto || !eng || Cena.situacao.quem !== 'ficha' || !F.caixa.isConnected) return;
    var dt = (agora - ultimo) / 1000;
    if (!(dt > 0) || dt > 0.1) dt = 0.016;
    ultimo = agora;
    var k = calmo ? 1 : 1 - Math.exp(-dt / 0.32), parado = true;
    F.reg += (F.regAlvo - F.reg) * k; if (Math.abs(F.regAlvo - F.reg) < 0.002) F.reg = F.regAlvo; else parado = false;
    F.e += (F.eAlvo - F.e) * k; if (Math.abs(F.eAlvo - F.e) < 0.002) F.e = F.eAlvo; else parado = false;
    var visivel = naTela(), girando = !calmo && !F.arrasto && F.vista !== 'regiao' && visivel;
    if (girando) F.az += dt * 0.085;
    if (F.vista === 'conta' && !F.fixo && F.lista && F.lista.length && F.e > 0.6) {
      var passo = calmo ? 0 : Math.floor((agora - F.tc) / 2500) % F.lista.length;
      if (passo !== F.passo) { F.passo = passo; escolher(F.lista[passo].id, false); }
    }
    eng.quadro({ modo: 'ficha', reg: F.reg, e: F.e, az: F.az, el: F.el, sel: F.vista === 'conta' ? F.sel : null, acende: F.maq.tipo === 'apto' && !F.maq.andarSabido ? 0 : 1, t: (agora - t0) / 1000, calmo: calmo, dy: (0.03 + 0.02 * F.e) * (1 - F.reg) });
    var a = F.vista === 'conta' && F.sel && F.e > 0.5 ? eng.ancora(F.sel) : null;
    if (a && a[2] && a[1] > 44 && a[1] < F.altura - 60) {
      F.rot.style.transform = 'translate3d(' + a[0].toFixed(1) + 'px,' + a[1].toFixed(1) + 'px,0)'; F.rot.style.opacity = 1;
      F.rot.classList.toggle('flip', a[0] > F.largura - 170);
    } else F.rot.style.opacity = 0;
    var o = F.reg > 0.5 ? eng.origem() : null;
    if (o && o[2]) { F.pino.style.transform = 'translate3d(' + o[0].toFixed(1) + 'px,' + o[1].toFixed(1) + 'px,0)'; F.pino.style.opacity = c01((F.reg - 0.5) * 2); } else F.pino.style.opacity = 0;
    if (visivel && (!parado || girando || F.arrasto || (F.vista === 'regiao' && !calmo) || (F.vista === 'conta' && !F.fixo && !calmo))) pedir();
  }
  function comFoto() { return !!(F && F.caixa && F.caixa.getAttribute('data-midia') === 'foto'); }   // as fotos cobrem a maquete
  function naTela() {
    if (d.hidden || !F || !F.caixa.isConnected || comFoto()) return false;
    var r = F.caixa.getBoundingClientRect();
    return r.bottom > 40 && r.top < (window.innerHeight || 800) && r.width > 0;
  }

  /* ---------- gestos: arrastar gira, as abas trocam de vista, as peças escolhem o custo */
  function ligar(caixa) {
    if (caixa._ligado) return;
    caixa._ligado = true;
    caixa.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button');
      if (!b || !F) return;
      if (b.hasAttribute('data-v')) irPara(b.getAttribute('data-v'));
      else if (b.hasAttribute('data-p')) { escolher(b.getAttribute('data-p'), true); pedir(); }
      else if (b.hasAttribute('data-midia')) setTimeout(pedir, 0);      // voltou das fotos para a maquete: a cena retoma
    });
    caixa.addEventListener('pointerdown', function (e) {
      if (!F || !F.pronto || e.button || (e.target.closest && e.target.closest('button')) || comFoto()) return;
      F.arrasto = { x: e.clientX, y: e.clientY, andou: 0 }; F.tocou = true;
      caixa.classList.add('grab');
      pedir();
    });
    caixa.addEventListener('pointermove', function (e) {
      if (!F || !F.pronto) return;
      if (F.arrasto) {
        var dx = e.clientX - F.arrasto.x, dy = e.clientY - F.arrasto.y;
        F.arrasto.x = e.clientX; F.arrasto.y = e.clientY; F.arrasto.andou += Math.abs(dx) + Math.abs(dy);
        F.az -= dx * 0.008; F.el = Math.max(4, Math.min(70, F.el + dy * 0.25));
        pedir();
      } else if (e.pointerType === 'mouse' && F.vista === 'conta' && F.e > 0.8) {
        var r = caixa.getBoundingClientRect(), id = eng.apontar(e.clientX - r.left, e.clientY - r.top);
        if (id && id !== F.sel) { escolher(id, true); pedir(); }
      }
    });
    var soltar = function (e) {
      if (!F || !F.arrasto) return;
      var andou = F.arrasto.andou;
      F.arrasto = null; caixa.classList.remove('grab');
      if (e && e.type === 'pointerup' && andou < 8 && F.vista === 'conta' && eng) {
        var r = caixa.getBoundingClientRect(), id = eng.apontar(e.clientX - r.left, e.clientY - r.top);
        if (id) escolher(id, true);
      }
      pedir();
    };
    caixa.addEventListener('pointerup', soltar); caixa.addEventListener('pointercancel', soltar); caixa.addEventListener('pointerleave', soltar);
    var corpo = (caixa.closest && caixa.closest('.ficha-corpo')) || caixa.parentNode;
    if (corpo && corpo.addEventListener) corpo.addEventListener('scroll', pedir, { passive: true });
  }
  d.addEventListener('visibilitychange', function () { if (!d.hidden) pedir(); });

  /* ---------- sem aceleração gráfica: a região de cima, num desenho plano com as ruas de verdade */
  function plano(motivo) {
    if (!F) return;
    anotar('desenho plano: ' + (motivo || 'sem 3D'));
    F.plano = true; F.pronto = false; F.vista = 'regiao';
    desenharPlano(); abas(); legenda();
  }
  function desenharPlano() {
    if (!F || !F.telaEl) return;
    var R = 760, ent = F.ent, h = '<rect x="-800" y="-800" width="1600" height="1600" fill="#19191b"/>';
    var poli = function (lista, cor) {
      var s = '';
      lista.forEach(function (a) {
        var perto = false, k, dd = '';
        for (k = 0; k < a.fora.length; k += 2) if (Math.abs(a.fora[k]) < R * 1.4 && Math.abs(a.fora[k + 1]) < R * 1.4) { perto = true; break; }
        if (!perto) return;
        [a.fora].concat(a.furos).forEach(function (pts) { for (k = 0; k < pts.length; k += 2) dd += (k ? 'L' : 'M') + pts[k].toFixed(0) + ' ' + pts[k + 1].toFixed(0); dd += 'Z'; });
        s += '<path d="' + dd + '" fill="' + cor + '" fill-rule="evenodd"/>';
      });
      return s;
    };
    if (ent) {
      h += poli(ent.aguas, '#060608') + poli(ent.areas.filter(function (a) { return a.tipo === 'verde'; }), '#1c2219') + poli(ent.areas.filter(function (a) { return a.tipo === 'praia'; }), '#6a6964');
      var ruas = ['', ''];
      ent.vias.forEach(function (v) {
        if (v.classe === 2) return;
        var dd = '', dentro = false, k;
        for (k = 0; k < v.pts.length; k += 2) { if (Math.abs(v.pts[k]) < R * 1.2 && Math.abs(v.pts[k + 1]) < R * 1.2) dentro = true; dd += (k ? 'L' : 'M') + v.pts[k].toFixed(0) + ' ' + v.pts[k + 1].toFixed(0); }
        if (dentro) ruas[v.classe] += dd;
      });
      h += '<path d="' + ruas[0] + '" fill="none" stroke="#3a3a3d" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="' + ruas[1] + '" fill="none" stroke="#5a5a5f" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    h += '<circle r="500" fill="rgba(179,243,2,.05)" stroke="#b3f302" stroke-opacity=".7" stroke-width="2.5"/>';
    F.viz.forEach(function (v) { if (Math.abs(v.x) < R && Math.abs(v.z) < R) h += '<circle cx="' + v.x.toFixed(0) + '" cy="' + v.z.toFixed(0) + '" r="' + (v.forte ? 13 : 9) + '" fill="' + (v.forte ? '#b3f302' : '#9a9aa0') + '"/>'; });
    h += '<circle r="20" fill="#b3f302" stroke="#000" stroke-width="5"/>';
    F.telaEl.innerHTML = '<svg viewBox="-760 -470 1520 940" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Região do imóvel vista de cima, com as ruas e os outros imóveis da lista num raio de 500 m">' + h + '</svg>';
    F.caixa.setAttribute('data-estado', 'plano');
  }

  window.__palco = { estado: function () { return F; } };
})();
