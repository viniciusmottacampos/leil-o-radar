/* Radar de Leilões: estado da página, busca, filtros, lista e ficha. */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var N = Motor.norm;
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }

  var fmtReais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  function reais(v) { return fmtReais.format(Math.round(v)); }
  function num(v, d) { return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: d || 0, minimumFractionDigits: 0 }); }
  function pct(v, d) { return num(v * 100, d || 0) + '%'; }
  function reaisCurto(v) {
    if (v >= 1e6) return 'R$ ' + num(v / 1e6, v >= 1e7 ? 0 : 1) + ' mi';
    if (v >= 1e4) return 'R$ ' + num(v / 1e3) + ' mil';
    return reais(v);
  }
  function plural(n, um, varios) { return num(n) + ' ' + (n === 1 ? um : varios); }

  var PRECOS = [50e3, 75e3, 100e3, 125e3, 150e3, 200e3, 250e3, 300e3, 400e3, 500e3, 750e3, 1e6, 1.5e6, 2e6, Infinity];
  var RAIOS = [0.5, 1, 1.5, 2, 3, 5, 7.5, 10, 15, 20, 30, 40, 60];
  var MODO_CURTO = { 'VENDA DIRETA ONLINE': 'Compra direta', 'VENDA ONLINE': 'Venda online', 'LEILAO SFI EDITAL UNICO': 'Leilão', 'LICITACAO ABERTA': 'Licitação' };
  var GRUPO_NOME = ['Apartamento', 'Casa', 'Terreno', 'Comercial'];
  var GRUPO_PLURAL = ['apartamentos', 'casas', 'terrenos', 'imóveis comerciais'];
  var GRUPO_SINGULAR = ['apartamento', 'casa', 'terreno', 'imóvel comercial'];
  var TOM_COR = { farol: 'var(--verde)', agua: '#7ab800', neutro: '#86868b', apagado: '#c7c7cc', risco: 'var(--risco)', atencao: 'var(--atencao)', bom: '#7ab800' };
  var BRASIL_LIMITES = [[-73.99, -33.75], [-34.79, 5.27]];
  var CHAVE_PREMISSAS = 'radar-premissas-v1';
  var movimentoCurto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Em aparelhos da Apple vale a fonte do sistema. Nos outros entra a Inter, sem segurar o resto:
     se o Google Fonts demorar, a página segue com a fonte que houver. */
  try {
    var folhaDaFonte = document.createElement('link');
    folhaDaFonte.rel = 'stylesheet';
    folhaDaFonte.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap';
    document.head.appendChild(folhaDaFonte);
  } catch (e) { /* sem a fonte, vale a do sistema */ }

  /* O mapa é opcional: a lista, a busca e a ficha funcionam sem ele. E.mapa só existe quando o mapa está pronto. */
  var BIBLIOTECA_DO_MAPA = [
    ['jsdelivr', 'https://cdn.jsdelivr.net/npm/maplibre-gl@4.7.1/dist/maplibre-gl.js'],
    ['unpkg', 'https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js'],
    ['cdnjs', 'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.js']
  ];
  var SOMA_DA_BIBLIOTECA = 'sha384-SYKAG6cglRMN0RVvhNeBY0r3FYKNOJtznwA0v7B5Vp9tr31xAHsZC0DqkQ/pZDmj';   // só roda o arquivo exato que foi testado

  var E = {
    imoveis: [], meta: null, ref: null, ctx: null, prem: null, mapa: null, mapaNovo: null, enquadrado: false,
    diario: [], inicio: Date.now(), vigia: null,
    filtro: novoFiltro(), ordem: 'nota', seguir: true,
    filtrados: [], lista: [], limite: 60, porLocal: new Map(), porId: new Map(),
    cidades: [], bairros: [], estados: [], cidadesDoCod: new Map(), malhaMun: [], contCod: new Map(),
    vista: '', pronto: false, falhou: '', mapaPedido: false,
    aberto: null, lance: 0, fichaD: null, salvar: null, semMapaBase: false, raioArmado: false, raioPendente: false, congelaAte: 0, semLimites: false, realceCidade: null
  };

  function novoFiltro() {
    return { texto: '', tokens: [], regiao: null, tipos: new Set(), modos: new Set(), financia: false, fortes: false,
             precoMax: Infinity, quartos: 0, raio: null, ponto: null };
  }

  /* ---------- premissas (ficam só neste navegador) */
  function lerPremissas() {
    var salvas = {};
    try { salvas = JSON.parse(localStorage.getItem(CHAVE_PREMISSAS) || '{}') || {}; } catch (e) { salvas = {}; }
    var p = {};
    Object.keys(Motor.PADRAO).forEach(function (k) {
      p[k] = (typeof salvas[k] === 'number' && isFinite(salvas[k]) && salvas[k] >= 0) ? salvas[k] : Motor.PADRAO[k];
    });
    p.reforma = Math.min(3, Math.max(0, Math.round(p.reforma)));
    return p;
  }
  function gravarPremissas() {
    try { localStorage.setItem(CHAVE_PREMISSAS, JSON.stringify(E.prem)); } catch (e) { /* sem armazenamento: vale só nesta visita */ }
  }

  /* ---------- diário técnico: o que aconteceu ao abrir, para achar defeito sem adivinhar */
  function anotar(texto) {
    if (E.diario.length < 80) E.diario.push(((Date.now() - E.inicio) / 1000).toFixed(1) + ' s  ' + texto);
  }
  window.addEventListener('error', function (e) {
    anotar('erro: ' + (e && e.message ? e.message : 'sem detalhe') + (e && e.lineno ? ' (linha ' + e.lineno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    anotar('falha: ' + (r && r.message ? r.message : String(r)));
  });

  /* ---------- carga */
  function json(url) {
    // Com prazo: sem resposta em 45 s conta como falha, e a mensagem diz qual arquivo foi.
    var controle = typeof AbortController === 'function' ? new AbortController() : null;
    var prazo = controle ? setTimeout(function () { controle.abort(); }, 45000) : null;
    return fetch(url, controle ? { signal: controle.signal } : undefined).then(function (r) {
      if (!r.ok) throw new Error('resposta ' + r.status);
      return r.json();
    }).then(function (dados) { clearTimeout(prazo); return dados; }, function (e) {
      clearTimeout(prazo);
      throw new Error(url + ' (' + (e && e.name === 'AbortError' ? 'demorou demais' : (e && e.message) || 'falha de rede') + ')');
    });
  }

  /* Arquivos da própria página que a home e o sistema usam: baixados uma vez só. */
  var arquivos = {};
  function arquivo(url) {
    if (!arquivos[url]) { arquivos[url] = json(url); arquivos[url].catch(function () { delete arquivos[url]; }); }
    return arquivos[url];
  }

  /* Bibliotecas de fora (o mapa e o 3D). Entram sem travar a página, com três endereços, prazo em cada um
     e soma de conferência: só roda o arquivo exato que foi testado. */
  function carregarDeFora(nome, fontes, soma, chegou) {
    if (chegou()) return Promise.resolve('já estava na página');
    var k = 0;
    function tentar() {
      var fonte = fontes[k];
      return new Promise(function (ok, falha) {
        var s = document.createElement('script'), acabou = false;
        var prazo = setTimeout(function () { fim(new Error('demorou demais')); }, 15000);
        function fim(erro) {
          if (acabou) return;
          acabou = true;
          clearTimeout(prazo);
          if (erro) { anotar(nome + ' por ' + fonte[0] + ': ' + erro.message); falha(erro); } else ok(fonte[0]);
        }
        s.src = fonte[1]; s.integrity = soma; s.crossOrigin = 'anonymous'; s.async = true;
        s.onload = function () { fim(chegou() ? null : new Error('veio sem o conteúdo')); };
        s.onerror = function () { fim(new Error('não chegou')); };
        document.head.appendChild(s);
      }).catch(function (e) {
        if (chegou()) return fonte[0];
        k++;
        if (k < fontes.length) return tentar();
        throw new Error(nome + ' não chegou por nenhum dos três endereços');
      });
    }
    return tentar();
  }
  var bibliotecaP = null;
  function carregarBiblioteca() {
    if (!bibliotecaP) {
      bibliotecaP = carregarDeFora('a biblioteca do mapa', BIBLIOTECA_DO_MAPA, SOMA_DA_BIBLIOTECA, function () { return typeof maplibregl !== 'undefined'; });
      bibliotecaP.catch(function () { bibliotecaP = null; });
    }
    return bibliotecaP;
  }
  var webgl = null;
  function temWebGL() {
    if (webgl === null) {
      try { var c = document.createElement('canvas'); webgl = !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { webgl = false; }
    }
    return webgl;
  }

  /* ---------- as duas vistas da página: a home e o sistema */
  function vistaDoEndereco() { return /^#(radar|imovel-\d+)$/.test(location.hash || '') ? 'radar' : 'inicio'; }
  function mostrarVista(v) {
    if (E.vista === v) return;
    E.vista = v;
    document.documentElement.classList.toggle('v-radar', v === 'radar');
    if (v === 'radar') {
      if (E.pronto && !E.mapaPedido) { E.mapaPedido = true; try { iniciarMapa(); } catch (e) { mapaFalhou(e); } }
      else if (E.mapa) { try { E.mapa.resize(); } catch (e) { /* o mapa se ajusta sozinho depois */ } }
    }
    try { document.dispatchEvent(new CustomEvent('radar-vista', { detail: v })); } catch (e) { /* navegador sem eventos próprios */ }
  }

  /* O que aparece por cima da área do mapa enquanto ele não está pronto. */
  function telaDoMapa(estado, titulo, texto) {
    var c = $('#carregando');
    if (estado === 'pronto') { c.classList.add('some'); setTimeout(function () { c.hidden = true; }, 600); return; }
    c.hidden = false;
    c.classList.remove('some');
    $('.anel', c).hidden = estado === 'falhou';
    $('b', c).textContent = titulo;
    $('#carregando-txt').textContent = texto || '';
    $('#mapa-de-novo').hidden = estado !== 'falhou';
  }

  function iniciar() {
    anotar('página aberta, ' + window.innerWidth + ' x ' + window.innerHeight + ', ' + (document.visibilityState || ''));
    mostrarVista(vistaDoEndereco());
    anotar('vista: ' + E.vista + ', WebGL: ' + (temWebGL() ? 'sim' : 'não'));
    window.addEventListener('hashchange', function () { if (!E.pronto) mostrarVista(vistaDoEndereco()); });
    if (E.vista === 'radar') carregarBiblioteca().catch(function () { /* tratado em iniciarMapa */ });
    Promise.all(['data/imoveis.json', 'data/meta.json', 'data/referencias.json'].map(json))
      .then(function (r) {
        E.meta = r[1]; E.ref = r[2];
        E.ctx = Motor.contexto(E.meta, E.ref);
        E.prem = lerPremissas();
        preparar(r[0]);
        recalcular();
        montarControles();
        aplicarFiltros();
        ligarEventos();
        anotar('lista pronta: ' + E.imoveis.length + ' imóveis');
        E.pronto = true;
        // Daqui para baixo nada pode derrubar a lista, que já está funcionando.
        try { ligarExtras(); abrirPeloEndereco(); } catch (e) { anotar('extras: ' + (e && e.message)); }
        if (E.vista === 'radar') {
          if (!E.mapaPedido) { E.mapaPedido = true; try { iniciarMapa(); } catch (e) { mapaFalhou(e); } }
        } else {
          // na home, a biblioteca do mapa vem depois, sem pressa, para o sistema abrir rápido
          setTimeout(function () { carregarBiblioteca().catch(function () { /* tenta de novo ao abrir o sistema */ }); }, 7000);
        }
        esperando.splice(0).forEach(function (par) { try { par[0](API); } catch (e) { anotar('home: ' + (e && e.message)); } });
      })
      .catch(function (e) {
        var motivo = e && e.message ? e.message : 'desconhecido';
        anotar('os dados falharam: ' + motivo);
        E.falhou = motivo;
        esperando.splice(0).forEach(function (par) { try { if (par[1]) par[1](motivo); } catch (x) { /* a home segue com o texto fixo */ } });
        telaDoMapa('falhou', 'Os dados não carregaram', 'Recarregue a página. O que falhou: ' + motivo);
        $('#mapa-de-novo').hidden = true;
        $('#lista').innerHTML = '<p class="vazio">Os imóveis não carregaram. Recarregue a página.</p>';
      });
  }

  function iniciarMapa() {
    telaDoMapa('espera', 'Carregando o mapa', 'A lista já funciona. O mapa chega em seguida.');
    if (!temWebGL()) { mapaFalhou(new Error('WebGL desligado')); return; }
    Promise.all([carregarBiblioteca(), arquivo('data/malha.json'), arquivo('mapa/indice.json')])
      .then(function (r) {
        anotar('biblioteca do mapa pronta (' + r[0] + ')');
        montarMapa(r[1], r[2]);
      })
      .catch(mapaFalhou);
    clearTimeout(E.vigia);
    E.vigia = setTimeout(function () {
      var c = $('#carregando');
      if (E.mapa || c.hidden || $('.anel', c).hidden) return;      // ficou pronto, ou já falhou e avisou
      anotar('o mapa ainda não ficou pronto');
      $('#carregando-txt').textContent = 'Está demorando mais que o normal. A lista já funciona. Se o mapa não vier, tente de novo.';
      $('#mapa-de-novo').hidden = false;
    }, 40000);
  }

  function mapaFalhou(e) {
    var motivo = e && e.message ? e.message : String(e);
    anotar('o mapa falhou: ' + motivo);
    if (E.mapaNovo) { try { E.mapaNovo.remove(); } catch (x) { /* já não existia */ } E.mapaNovo = null; }
    telaDoMapa('falhou', 'O mapa não carregou',
      (/webgl/i.test(motivo) ? 'O mapa precisa da aceleração gráfica do navegador, que está desligada aqui. No Chrome: Configurações, Sistema, “Usar aceleração gráfica quando disponível”.' : 'Motivo: ' + motivo + '.') +
      ' A lista, a busca e as contas funcionam normalmente.');
  }

  function refazerMapa() {
    anotar('nova tentativa de abrir o mapa');
    if (E.mapaNovo) { try { E.mapaNovo.remove(); } catch (x) { /* já não existia */ } E.mapaNovo = null; }
    iniciarMapa();
  }

  function preparar(imoveis) {
    var cid = new Map(), bai = new Map(), est = new Map(), m = E.meta, ufs = m.cidades_uf || [], cods = m.cidades_cod || [];
    imoveis.forEach(function (im, k) {
      Motor.completar(im);
      im.k = k;
      im.cid = m.cidades[im.c];
      im.uf = ufs[im.c] || m.uf;
      im.cod = cods[im.c] || '';
      im.tipo = m.tipos[im.t];
      im.modo = m.modalidades[im.m];
      im.bn = N(im.b);
      im.busca = N(im.i + ' ' + im.cep + ' ' + im.e + ' ' + im.b + ' ' + im.cid + ' ' + im.uf);
      im.loc = im.la + ',' + im.lo;
      E.porId.set(im.i, im);
      var c = cid.get(im.c);
      if (!c) cid.set(im.c, c = { tipo: 'cidade', c: im.c, nome: im.cid, uf: im.uf, cod: im.cod, chave: N(im.cid), n: 0 });
      c.n++;
      var kb = im.c + '|' + im.bn, b = bai.get(kb);
      if (!b) bai.set(kb, b = { tipo: 'bairro', c: im.c, b: im.bn, nome: im.b, cidade: im.cid, uf: im.uf, chave: im.bn, n: 0 });
      b.n++;
      var e = est.get(im.uf);
      if (!e) est.set(im.uf, e = { tipo: 'estado', uf: im.uf, nome: (m.estados && m.estados[im.uf] && m.estados[im.uf].nome) || im.uf, n: 0 });
      e.n++;
    });
    E.imoveis = imoveis;
    E.cidades = Array.from(cid.values()).sort(function (a, b) { return b.n - a.n; });
    E.bairros = Array.from(bai.values()).sort(function (a, b) { return b.n - a.n; });
    E.estados = Array.from(est.values()).sort(function (a, b) { return b.n - a.n; });
    E.estados.forEach(function (e) { e.chave = N(e.nome); });
    E.cidades.forEach(function (c) {
      if (!c.cod) return;
      if (!E.cidadesDoCod.has(c.cod)) E.cidadesDoCod.set(c.cod, []);
      E.cidadesDoCod.get(c.cod).push(c.c);
    });
  }
  /* "Niterói, RJ": a cidade com o estado, porque há cidades de mesmo nome em estados diferentes. */
  function ondeCurto(im) { return im.cid + ', ' + im.uf; }

  function recalcular() {
    var prem = E.prem, ctx = E.ctx;
    E.imoveis.forEach(function (im) {
      var r = Motor.resumir(im, prem, ctx);
      im.nota = r.nota; im.ecoPct = r.ecoPct; im.total = r.total;
    });
  }

  /* ---------- mapa */
  function montarMapa(malha, indice) {
    E.semMapaBase = !Mapa.registrarProtocolo(indice, avisoDeRede);
    var folga = malha.filter(function (f) { return f.properties.t === 'f'; })[0];
    malha = malha.filter(function (f) { return f.properties.t !== 'f'; });
    E.malhaMun = malha.filter(function (f) { return f.properties.t === 'm'; }).map(function (f) { return f.properties; });
    var mapa = E.mapaNovo = new maplibregl.Map({
      container: 'mapa', style: Mapa.estilo(folga && folga.geometry), center: [-52, -14.5], zoom: 3.6,
      minZoom: 1.8, maxZoom: 17.5, maxBounds: [[-100, -48], [-12, 18]],
      attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: 120
    });
    anotar('mapa criado, à espera do primeiro quadro na tela');
    mapa.touchZoomRotate.disableRotation();
    mapa.keyboard.disableRotation();
    var avisos = 0;
    mapa.on('error', function (ev) {
      if (avisos++ < 6) anotar('aviso do mapa: ' + (ev && ev.error && ev.error.message ? ev.error.message : 'sem detalhe'));
    });
    // O estilo só carrega quando a página está sendo desenhada. Se ela abrir escondida (aba em segundo
    // plano, painel ainda fechado), isto espera o tempo que for: a lista não depende do mapa.
    mapa.once('style.load', function () {
      if (E.mapaNovo !== mapa) return;                 // foi trocado por uma nova tentativa
      try {
        mapa.getSource('malha').setData({ type: 'FeatureCollection', features: malha });
        Mapa.camadasDosImoveis(mapa, Motor.FORTE);
        mapa.on('click', aoClicarMapa);
        mapa.on('mousemove', aoPassarNoMapa);
        mapa.on('mouseout', function () { esconderDica(); realcarCidade(null); });
        mapa.on('moveend', aoPararMapa);
        mapa.on('resize', enquadrarInicio);
        E.mapa = mapa; E.mapaNovo = null; E.enquadrado = false; E.realceCidade = null;
        atualizarFonte();
        atualizarCidades();
        desenharRaio();
        if (E.aberto) mapa.getSource('escolhido').setData(Mapa.pontoGeo(E.aberto.lo, E.aberto.la));
        enquadrarInicio();
        telaDoMapa('pronto');
        anotar('mapa pronto');
        if (E.semMapaBase) avisar('Este navegador é antigo para o mapa de ruas. Os imóveis e as contas funcionam.');
        if (!E.aberto && !temFiltro()) {
          var t = $('#varredura');
          Mapa.varrer(t, t.clientWidth / 2, t.clientHeight / 2, Math.hypot(t.clientWidth, t.clientHeight) / 2, '179,243,2');
        }
      } catch (e) {
        E.mapa = null;
        try { mapa.remove(); } catch (x) { /* já não existia */ }
        mapaFalhou(e);
      }
    });
  }

  /* Primeira vista do mapa. Se ele nasceu sem tamanho (página escondida), espera o primeiro redimensionamento. */
  function enquadrarInicio() {
    if (E.enquadrado || !E.mapa) return;
    var c = E.mapa.getContainer();
    if (!(c.clientWidth > 0 && c.clientHeight > 0)) return;
    E.enquadrado = true;
    var F = E.filtro;
    if (F.raio) enquadrarRaio(false);
    else if (E.aberto) E.mapa.easeTo({ center: [E.aberto.lo, E.aberto.la], zoom: E.aberto.pz >= 3 ? 12.5 : 14.6, offset: desvio(), duration: 0 });
    else if (F.regiao || F.tokens.length || F.ponto) enquadrar(E.filtrados);
    else E.mapa.fitBounds(BRASIL_LIMITES, { padding: 36, duration: 0 });
  }

  var redeTimer = null;
  function avisoDeRede(n) {
    var el = $('#rede');
    clearTimeout(redeTimer);
    if (n > 0) redeTimer = setTimeout(function () { el.textContent = 'Baixando o mapa desta região'; el.hidden = false; }, 350);
    else el.hidden = true;
  }

  function atualizarFonte() {
    var grupos = new Map();
    E.filtrados.forEach(function (im) {
      var g = grupos.get(im.loc);
      if (!g) grupos.set(im.loc, g = { itens: [], fortes: 0, nota: -1, id: -1, pmin: Infinity });
      g.itens.push(im);
      if (im.nota >= Motor.FORTE) g.fortes++;
      if (im.nota > g.nota) { g.nota = im.nota; g.id = im.k; }
      if (im.p < g.pmin) g.pmin = im.p;
    });
    E.porLocal = grupos;
    var feicoes = [];
    grupos.forEach(function (g) {
      var a = g.itens[0];
      feicoes.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [a.lo, a.la] },
        properties: { n: g.itens.length, fortes: g.fortes, nota: g.nota, id: g.id, pmin: g.pmin, aprox: a.pz >= 3 ? 1 : 0 } });
    });
    var fonte = E.mapa && E.mapa.getSource('imoveis');
    if (fonte) fonte.setData({ type: 'FeatureCollection', features: feicoes });
  }

  function atualizarCidades() {
    var cont = new Map(), max = 1;
    E.filtrados.forEach(function (im) {
      if (!im.cod) return;
      var c = cont.get(im.cod);
      if (!c) cont.set(im.cod, c = { n: 0, fortes: 0 });
      c.n++; if (im.nota >= Motor.FORTE) c.fortes++;
      if (c.n > max) max = c.n;
    });
    // por estado também, para o mapa do país
    var porUf = new Map(), maxUf = 1;
    E.filtrados.forEach(function (im) {
      var u = porUf.get(im.uf);
      if (!u) porUf.set(im.uf, u = { n: 0, fortes: 0 });
      u.n++; if (im.nota >= Motor.FORTE) u.fortes++;
      if (u.n > maxUf) maxUf = u.n;
    });
    E.contCod = cont;
    E.contUf = porUf;
    if (!E.mapa) return;
    E.malhaMun.forEach(function (m) {
      var x = cont.get(m.cod);
      E.mapa.setFeatureState({ source: 'malha', id: m.cod }, { peso: x ? Math.log(1 + x.n) / Math.log(1 + max) : 0 });
    });
    (E.meta.estados ? Object.keys(E.meta.estados) : []).forEach(function (uf) {
      var x = porUf.get(uf);
      E.mapa.setFeatureState({ source: 'malha', id: 'uf-' + uf }, { peso: x ? Math.log(1 + x.n) / Math.log(1 + maxUf) : 0 });
    });
  }

  function realcarCidade(cod) {
    if (!E.mapa || E.realceCidade === cod) return;
    if (E.realceCidade) E.mapa.setFeatureState({ source: 'malha', id: E.realceCidade }, { realce: false });
    if (cod) E.mapa.setFeatureState({ source: 'malha', id: cod }, { realce: true });
    E.realceCidade = cod;
  }

  function caixaDoPonto(p, folga) { return [[p.x - folga, p.y - folga], [p.x + folga, p.y + folga]]; }

  /* O município (ou, de longe, o estado) debaixo do ponteiro. */
  function cidadeNoPonto(ponto) {
    var z = E.mapa.getZoom(), f;
    if (z >= 10) return null;
    if (z < 5) {
      f = E.mapa.queryRenderedFeatures(ponto, { layers: ['uf-cor'] })[0];
      if (!f || !(E.contUf && E.contUf.has(f.properties.uf))) return null;
      return { estado: true, cod: f.properties.cod, uf: f.properties.uf, nome: f.properties.nome };
    }
    f = E.mapa.queryRenderedFeatures(ponto, { layers: ['cidade-cor'] })[0];
    if (!f || !E.cidadesDoCod.has(f.properties.cod)) return null;
    return { cod: f.properties.cod, nome: f.properties.nome + ', ' + f.properties.uf };
  }

  function aoClicarMapa(e) {
    if (E.raioArmado) { definirRaio(e.lngLat.lat, e.lngLat.lng); return; }
    var fs = E.mapa.queryRenderedFeatures(caixaDoPonto(e.point, 5), { layers: ['ponto', 'grupo'] });
    if (fs.length) {
      var f = fs[0];
      if (f.properties.point_count) {
        E.mapa.getSource('imoveis').getClusterExpansionZoom(f.properties.cluster_id).then(function (z) {
          E.mapa.easeTo({ center: f.geometry.coordinates, zoom: Math.min(z + 0.4, 17), duration: movimentoCurto ? 0 : 600 });
        });
      } else {
        abrirFicha(E.imoveis[f.properties.id]);
      }
      return;
    }
    var cid = cidadeNoPonto(e.point);
    if (cid) escolherRegiao(cid.estado ? { tipo: 'estado', uf: cid.uf, nome: cid.nome } : { tipo: 'municipio', cod: cid.cod, nome: cid.nome });
  }

  function aoPassarNoMapa(e) {
    var tela = E.mapa.getCanvas();
    if (E.raioArmado) { tela.style.cursor = 'crosshair'; return; }
    var fs = E.mapa.queryRenderedFeatures(caixaDoPonto(e.point, 3), { layers: ['ponto', 'grupo'] });
    if (fs.length) {
      var p = fs[0].properties, html;
      if (p.point_count) {
        html = '<b>' + plural(p.n, 'imóvel', 'imóveis') + '</b><small>' + (p.fortes ? plural(p.fortes, 'oportunidade forte', 'oportunidades fortes') + '. ' : '') + 'Clique para aproximar</small>';
      } else if (p.n > 1) {
        html = '<b>' + num(p.n) + ' imóveis ' + (p.aprox ? 'com posição aproximada' : 'neste endereço') + '</b><small>a partir de ' + reaisCurto(p.pmin) + ', melhor nota ' + p.nota + '</small>';
      } else {
        var im = E.imoveis[p.id];
        html = '<b>' + esc(tituloCurto(im)) + '</b><small>' + esc(im.b) + ', ' + reaisCurto(im.p) + ', nota ' + im.nota + '</small>';
      }
      tela.style.cursor = 'pointer';
      realcarCidade(null);
      mostrarDica(e.point, html);
      return;
    }
    var cid = cidadeNoPonto(e.point);
    if (cid) {
      var x = cid.estado ? E.contUf.get(cid.uf) : E.contCod.get(cid.cod);
      if (x) {
        tela.style.cursor = 'pointer';
        realcarCidade(cid.cod);
        mostrarDica(e.point, '<b>' + esc(cid.nome) + '</b><small>' + plural(x.n, 'imóvel', 'imóveis') + (x.fortes ? ', ' + plural(x.fortes, 'forte', 'fortes') : '') + '</small>');
        return;
      }
    }
    tela.style.cursor = '';
    realcarCidade(null);
    esconderDica();
  }

  function mostrarDica(ponto, html) {
    var d = $('#dica');
    d.innerHTML = html;
    d.style.left = ponto.x + 'px';
    d.style.top = ponto.y + 'px';
    d.hidden = false;
  }
  function esconderDica() { $('#dica').hidden = true; }

  function aoPararMapa() {
    if (performance.now() < E.congelaAte) return;
    E.semLimites = false;
    if (E.seguir) atualizarLista(false);
    if (E.raioPendente) { E.raioPendente = false; varrerRaio(); }
  }

  function fichaAoLado() { return window.innerWidth > 900 && !!E.aberto; }
  function margens() { return { top: 70, bottom: 40, left: 40, right: 40 + (fichaAoLado() ? 452 : 0) }; }
  /* Com a ficha aberta, o centro útil do mapa fica 226 px à esquerda do centro real. */
  function desvio() { return fichaAoLado() ? [-226, 0] : [0, 0]; }

  function enquadrar(itens) {
    if (!itens.length || !E.mapa) return;
    var w = Infinity, s = Infinity, l = -Infinity, n = -Infinity;
    itens.forEach(function (im) { if (im.lo < w) w = im.lo; if (im.lo > l) l = im.lo; if (im.la < s) s = im.la; if (im.la > n) n = im.la; });
    E.semLimites = true;
    if (l - w < 0.0008 && n - s < 0.0008) E.mapa.easeTo({ center: [w, s], zoom: 15, offset: desvio(), duration: movimentoCurto ? 0 : 800 });
    else E.mapa.fitBounds([[w, s], [l, n]], { padding: margens(), maxZoom: 15.5, duration: movimentoCurto ? 0 : 900 });
  }

  /* ---------- filtros */
  function passa(im, F) {
    if (F.tipos.size && !F.tipos.has(im.g)) return false;
    if (F.modos.size && !F.modos.has(im.m)) return false;
    if (F.financia && !im.f) return false;
    if (F.fortes && im.nota < Motor.FORTE) return false;
    if (im.p > F.precoMax) return false;
    if (F.quartos && im.q < F.quartos) return false;
    if (F.regiao) {
      if (F.regiao.uf && F.regiao.uf !== im.uf) return false;
      if (F.regiao.cod && F.regiao.cod !== im.cod) return false;
      if (F.regiao.c != null && F.regiao.c !== im.c) return false;
      if (F.regiao.b && F.regiao.b !== im.bn) return false;
    }
    if (F.ponto && F.ponto !== im.loc) return false;
    for (var i = 0; i < F.tokens.length; i++) if (im.busca.indexOf(F.tokens[i]) < 0) return false;
    if (F.raio) {
      im.dist = Mapa.distKm(F.raio.la, F.raio.lo, im.la, im.lo);
      if (im.dist > F.raio.km) return false;
    }
    return true;
  }

  function aplicarFiltros(op) {
    op = op || {};
    var F = E.filtro;
    E.filtrados = E.imoveis.filter(function (im) { return passa(im, F); });
    atualizarFonte();
    atualizarCidades();
    if (op.enquadrar) enquadrar(E.filtrados);
    atualizarLista(true);
    atualizarAvisos();
  }

  function temFiltro() {
    var F = E.filtro;
    return !!(F.tokens.length || F.regiao || F.tipos.size || F.modos.size || F.financia || F.fortes || F.precoMax < Infinity || F.quartos || F.raio || F.ponto);
  }

  function limparTudo() {
    E.filtro = novoFiltro();
    $('#busca').value = '';
    $('#f-preco').value = PRECOS.length - 1; $('#f-quartos').value = 0;
    rotulosDasFaixas();
    document.querySelectorAll('.chip[aria-pressed="true"]').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
    desenharRaio();
    $('#painel-raio').hidden = true;
    $('#ferr-raio').setAttribute('aria-pressed', 'false');
    E.raioArmado = false;
    opcaoPerto(false);
    aplicarFiltros();
  }

  /* ---------- lista */
  function ordenar(a) {
    var o = E.ordem;
    if (o === 'preco') a.sort(function (x, y) { return x.p - y.p; });
    else if (o === 'desconto') a.sort(function (x, y) { return y.ecoPct - x.ecoPct; });
    else if (o === 'perto' && E.filtro.raio) a.sort(function (x, y) { return x.dist - y.dist || y.nota - x.nota; });
    else a.sort(function (x, y) { return y.nota - x.nota || y.ecoPct - x.ecoPct; });
    return a;
  }

  function atualizarLista(reiniciar) {
    var base = E.filtrados, naArea = false;
    if (E.seguir && !E.semLimites && E.mapa) {
      var b = E.mapa.getBounds(), w = b.getWest(), l = b.getEast(), s = b.getSouth(), n = b.getNorth();
      base = base.filter(function (im) { return im.lo >= w && im.lo <= l && im.la >= s && im.la <= n; });
      naArea = base.length !== E.filtrados.length;
    }
    E.lista = ordenar(base.slice());
    if (reiniciar) { E.limite = 60; $('#lista').scrollTop = 0; }
    var fortes = 0;
    E.lista.forEach(function (im) { if (im.nota >= Motor.FORTE) fortes++; });
    $('#contagem').innerHTML = '<b class="num">' + num(E.lista.length) + '</b> ' + (E.lista.length === 1 ? 'imóvel' : 'imóveis') + (naArea ? ' nesta área' : '') +
      (fortes || E.filtro.fortes ? '<button class="so-fortes" id="so-fortes" aria-pressed="' + (E.filtro.fortes ? 'true' : 'false') + '" title="Mostrar só as oportunidades fortes"><i></i>' +
      (E.filtro.fortes ? 'só fortes' : plural(fortes, 'forte', 'fortes')) + '</button>' : '');
    $('#limpar-tudo').hidden = !temFiltro();
    desenharLista();
  }

  function tituloCurto(im) {
    var a = im.ar > 0 ? ', ' + num(im.ar) + ' m²' : '';
    if (im.g <= 1 && im.q > 0) return im.tipo + ' de ' + im.q + (im.q === 1 ? ' quarto' : ' quartos') + a;
    if (im.g === 2) return im.ar > 0 ? 'Terreno de ' + num(im.ar) + ' m²' : 'Terreno';
    return im.tipo + a;
  }

  function distancia(km) {
    if (km < 0.03) return 'no centro do raio';
    if (km < 0.95) return 'a ' + num(Math.round(km * 100) * 10) + ' m';
    return 'a ' + num(km, 1) + ' km';
  }

  function htmlNota(im) {
    var tom = Motor.veredito(im.nota, im.ecoPct).tom;
    return '<span class="nota t-' + tom + '" style="--n:' + im.nota + ';--cor:' + TOM_COR[tom] + '"><span>' + im.nota + '</span></span>';
  }

  function htmlCartao(im) {
    var desc = im.ecoPct > 0
      ? '<small title="Com todos os custos, sai ' + pct(im.ecoPct) + ' abaixo do valor de referência">' + pct(im.ecoPct) + ' abaixo</small>'
      : '<small class="ruim" title="Com todos os custos, sai ' + pct(-im.ecoPct) + ' acima do valor de referência">' + pct(-im.ecoPct) + ' acima</small>';
    var det = '<span>' + esc(MODO_CURTO[N(im.modo)] || im.modo) + '</span>';
    if (im.f) det += '<span>Financia</span>';
    if (im.nb > 1) det += '<span>' + num(im.nb) + ' neste endereço</span>';
    if (E.filtro.raio && im.dist != null) det += '<span>' + distancia(im.dist) + '</span>';
    return '<button class="cartao' + (E.aberto === im ? ' ativo' : '') + '" role="listitem" data-k="' + im.k + '">' + htmlNota(im) +
      '<span class="onde">' + esc(im.b) + ', ' + esc(ondeCurto(im)) + '<small>' + esc(tituloCurto(im)) + '</small></span>' +
      '<span class="valor num">' + reaisCurto(im.p) + desc + '</span>' +
      '<span class="detalhe">' + det + '</span></button>';
  }

  function desenharLista() {
    var el = $('#lista');
    if (!E.lista.length) {
      var total = E.filtrados.length;
      el.innerHTML = total
        ? '<p class="vazio">Nenhum imóvel nesta parte do mapa. <button id="ver-todos">Mostrar ' + (total === 1 ? 'o único que passa nos filtros' : 'os ' + num(total) + ' que passam nos filtros') + '</button></p>'
        : '<p class="vazio">Nenhum imóvel com esses filtros. <button id="vazio-limpar">Limpar filtros</button></p>';
      return;
    }
    var html = E.lista.slice(0, E.limite).map(htmlCartao).join('');
    if (E.lista.length > E.limite) html += '<button class="mais" id="mais">Mostrar mais ' + num(Math.min(60, E.lista.length - E.limite)) + '</button>';
    el.innerHTML = html;
  }

  function atualizarAvisos() {
    var F = E.filtro, h = '';
    if (F.regiao) h += '<div class="aviso"><span>Só em <b>' + esc(F.regiao.nome) + '</b></span><button data-tirar="regiao">Tirar</button></div>';
    if (F.ponto) {
      var g = E.porLocal.get(F.ponto), a = g && g.itens[0];
      h += '<div class="aviso"><span>Só ' + (a && a.pz >= 3 ? 'os imóveis com posição aproximada neste ponto' : 'este endereço') + '</span><button data-tirar="ponto">Tirar</button></div>';
    }
    if (F.raio) h += '<div class="aviso magenta"><span>Num raio de <b>' + num(F.raio.km, 1) + ' km</b> do ponto marcado</span><button data-tirar="raio">Tirar</button></div>';
    $('#avisos').innerHTML = h;
  }

  /* ---------- busca */
  var sugestoes = [], sugAtiva = 0;

  function montarSugestoes(texto) {
    var t = N(texto), caixa = $('#sugestoes');
    if (t.length < 2) { caixa.hidden = true; $('#busca').setAttribute('aria-expanded', 'false'); sugestoes = []; return; }
    var tokens = t.split(' ');
    var achados = 0;
    for (var i = 0; i < E.imoveis.length; i++) {
      var ok = true, b = E.imoveis[i].busca;
      for (var j = 0; j < tokens.length; j++) if (b.indexOf(tokens[j]) < 0) { ok = false; break; }
      if (ok) achados++;
    }
    var peso = function (x) { return x.chave === t || x.tipo === 'estado' && x.uf === t ? 0 : x.chave.indexOf(t) === 0 ? 1 : 2; };
    var siglas = t.length === 2 ? E.estados.filter(function (x) { return x.uf === t; }) : [];
    var lug = siglas.concat(E.estados.filter(function (x) { return siglas.indexOf(x) < 0 && x.chave.indexOf(t) >= 0; }),
      E.cidades.concat(E.bairros).filter(function (x) { return x.chave.indexOf(t) >= 0; }))
      .sort(function (a, b) { return peso(a) - peso(b) || b.n - a.n; }).slice(0, 7);
    var lugares = lug.map(function (x) {
      var nome = x.tipo === 'estado' ? x.nome : x.tipo === 'cidade' ? x.nome + ', ' + x.uf : x.nome + ', ' + x.cidade + ', ' + x.uf;
      return { tipo: x.tipo, c: x.c, b: x.b, uf: x.uf, nome: nome, n: x.n, rotulo: x.tipo, exato: x.chave === t || x.uf === t && x.tipo === 'estado' };
    });
    var livre = { tipo: 'texto', texto: texto.trim(), n: achados, nome: 'Buscar “' + texto.trim() + '” em rua, CEP e número', rotulo: '' };
    sugestoes = lugares.filter(function (x) { return x.exato; }).concat([livre], lugares.filter(function (x) { return !x.exato; }));
    sugAtiva = 0;
    caixa.innerHTML = sugestoes.map(function (s, k) {
      return '<button role="option" data-s="' + k + '" class="' + (k === 0 ? 'ativo' : '') + '"><span>' + esc(s.nome) + '</span><small>' +
        (s.rotulo ? s.rotulo + ', ' : '') + plural(s.n, 'imóvel', 'imóveis') + '</small></button>';
    }).join('');
    caixa.hidden = false;
    $('#busca').setAttribute('aria-expanded', 'true');
  }

  function fecharSugestoes() { $('#sugestoes').hidden = true; $('#busca').setAttribute('aria-expanded', 'false'); }

  function usarSugestao(s) {
    fecharSugestoes();
    if (!s) return;
    if (s.tipo === 'texto') {
      E.filtro.regiao = null; E.filtro.ponto = null;
      E.filtro.texto = s.texto; E.filtro.tokens = N(s.texto).split(' ').filter(Boolean);
      $('#busca').value = s.texto;
      aplicarFiltros({ enquadrar: true });
    } else {
      escolherRegiao(s);
    }
  }

  function escolherRegiao(s) {
    E.filtro.texto = ''; E.filtro.tokens = []; E.filtro.ponto = null;
    E.filtro.regiao = s.tipo === 'estado' ? { uf: s.uf, nome: s.nome } : s.tipo === 'municipio' ? { cod: s.cod, nome: s.nome }
      : { c: s.c, b: s.tipo === 'bairro' ? s.b : null, nome: s.nome };
    $('#busca').value = s.nome;
    aplicarFiltros({ enquadrar: true });
  }

  /* ---------- controles do trilho */
  function chip(rotulo, dados) {
    return '<button class="chip" aria-pressed="false" ' + dados + '>' + esc(rotulo) + '</button>';
  }

  function montarControles() {
    var d = E.meta.data_geracao ? E.meta.data_geracao.split('-').reverse().join('/') : '';
    $('#selo-data').textContent = d ? 'lista de ' + d : '';
    $('#chips-tipo').innerHTML = GRUPO_NOME.map(function (n, g) { return chip(n, 'data-g="' + g + '"'); }).join('');
    var ordemModos = ['VENDA DIRETA ONLINE', 'VENDA ONLINE', 'LEILAO SFI EDITAL UNICO', 'LICITACAO ABERTA'];
    var modos = E.meta.modalidades.map(function (m, k) { return { k: k, n: N(m), nome: m }; })
      .sort(function (a, b) { return (ordemModos.indexOf(a.n) + 99) % 99 - (ordemModos.indexOf(b.n) + 99) % 99; });
    $('#chips-modo').innerHTML = modos.map(function (m) { return chip(MODO_CURTO[m.n] || m.nome, 'data-m="' + m.k + '" title="' + esc(Motor.comoComprar(m.nome)) + '"'); }).join('') +
      chip('Aceita financiamento', 'data-fin="1"');
    $('#f-preco').max = PRECOS.length - 1; $('#f-preco').value = PRECOS.length - 1;
    $('#raio-km').max = RAIOS.length - 1; $('#raio-km').value = 4;
    rotulosDasFaixas();
  }

  function rotulosDasFaixas() {
    var p = PRECOS[+$('#f-preco').value], q = +$('#f-quartos').value;
    $('#f-preco-v').textContent = p === Infinity ? 'qualquer valor' : reaisCurto(p);
    $('#f-quartos-v').textContent = q === 0 ? 'tanto faz' : q + ' ou mais';
    $('#raio-km-v').textContent = num(RAIOS[+$('#raio-km').value], 1) + ' km';
  }

  function opcaoPerto(liga) {
    var o = $('#ordem option[value="perto"]');
    o.hidden = !liga;
    if (liga) { E.ordem = 'perto'; $('#ordem').value = 'perto'; }
    else if (E.ordem === 'perto') { E.ordem = 'nota'; $('#ordem').value = 'nota'; }
  }

  /* ---------- raio */
  function desenharRaio() {
    var f = E.filtro.raio, fonte = E.mapa && E.mapa.getSource('raio');
    if (fonte) fonte.setData(f ? Mapa.circuloGeo(f.lo, f.la, f.km) : { type: 'FeatureCollection', features: [] });
  }

  function armarRaio() {
    E.raioArmado = true;
    $('#ferr-raio').setAttribute('aria-pressed', 'true');
    $('#painel-raio').hidden = false;
    $('#raio-instrucao').hidden = false;
    $('#raio-instrucao').textContent = 'Clique no mapa para marcar o centro.';
    $('#raio-controles').hidden = !E.filtro.raio;
  }

  function definirRaio(la, lo) {
    E.raioArmado = false;
    if (E.mapa) E.mapa.getCanvas().style.cursor = '';
    E.filtro.raio = { la: la, lo: lo, km: RAIOS[+$('#raio-km').value] };
    E.filtro.ponto = null;
    $('#ferr-raio').setAttribute('aria-pressed', 'true');
    $('#painel-raio').hidden = false;
    $('#raio-instrucao').hidden = true;
    $('#raio-controles').hidden = false;
    opcaoPerto(true);
    desenharRaio();
    enquadrarRaio(true);
    aplicarFiltros();
  }

  function enquadrarRaio(comVarredura) {
    var f = E.filtro.raio;
    if (!f || !E.mapa) return;
    var dLa = f.km / 110.574, dLo = f.km / (111.320 * Math.cos(f.la * Math.PI / 180));
    E.semLimites = true;
    E.raioPendente = !!comVarredura;
    E.mapa.fitBounds([[f.lo - dLo, f.la - dLa], [f.lo + dLo, f.la + dLa]], { padding: margens(), maxZoom: 16, duration: movimentoCurto ? 0 : 800 });
  }

  function varrerRaio() {
    var f = E.filtro.raio;
    if (!f || !E.mapa) return;
    var c = E.mapa.project([f.lo, f.la]);
    var borda = E.mapa.project([f.lo + f.km / (111.320 * Math.cos(f.la * Math.PI / 180)), f.la]);
    Mapa.varrer($('#varredura'), c.x, c.y, Math.abs(borda.x - c.x), '179,243,2');
  }

  function tirarRaio() {
    E.filtro.raio = null; E.raioArmado = false;
    if (E.mapa) E.mapa.getCanvas().style.cursor = '';
    $('#ferr-raio').setAttribute('aria-pressed', 'false');
    $('#painel-raio').hidden = true;
    opcaoPerto(false);
    desenharRaio();
    aplicarFiltros();
  }

  /* ---------- ficha */
  function abrirFicha(im, op) {
    if (!im) return;
    op = op || {};
    E.aberto = im;
    E.lance = im.p;
    $('#app').classList.add('com-ficha');
    var f = $('#ficha');
    f.hidden = false;
    desenharFicha();
    f.scrollTop = 0;
    var corpo = $('.ficha-corpo', f);
    if (corpo) corpo.scrollTop = 0;
    f.focus({ preventScroll: true });
    if (E.mapa) E.mapa.getSource('escolhido').setData(Mapa.pontoGeo(im.lo, im.la));
    marcarCartao();
    if (E.mapa && !op.semMover) {
      E.congelaAte = performance.now() + 1600;   // a lista não muda só porque o mapa foi até o imóvel
      var z = Math.max(E.mapa.getZoom(), im.pz >= 3 ? 12.5 : 14.6);
      E.mapa.easeTo({ center: [im.lo, im.la], zoom: z, offset: desvio(), duration: movimentoCurto ? 0 : 900 });
    }
    try { if (location.hash !== '#imovel-' + im.i) location.hash = 'imovel-' + im.i; } catch (e) { /* sem endereço próprio */ }
  }

  function fecharFicha(semEndereco) {
    if (!E.aberto) return;
    E.aberto = null;
    $('#ficha').hidden = true;
    avisarPalco(null, null);
    $('#app').classList.remove('com-ficha');
    if (E.mapa) E.mapa.getSource('escolhido').setData({ type: 'FeatureCollection', features: [] });
    marcarCartao();
    if (semEndereco === true) return;
    try { if (/^#imovel-/.test(location.hash || '')) location.hash = 'radar'; } catch (e) { /* idem */ }
  }

  function marcarCartao() {
    document.querySelectorAll('#lista .cartao.ativo').forEach(function (c) { c.classList.remove('ativo'); });
    if (E.aberto) { var c = $('#lista .cartao[data-k="' + E.aberto.k + '"]'); if (c) c.classList.add('ativo'); }
  }

  function abrirPeloEndereco() {
    mostrarVista(vistaDoEndereco());
    var m = /^#imovel-(\d+)$/.exec(location.hash || '');
    if (!m) { if (E.aberto) fecharFicha(true); return false; }
    var im = E.porId.get(m[1]);
    if (!im) return false;
    if (E.aberto !== im) abrirFicha(im);
    return true;
  }

  function linkCaixa(im) { return 'https://venda-imoveis.caixa.gov.br/sistema/detalhe-imovel.asp?hdnimovel=' + encodeURIComponent(im.i); }

  /* Ver a rua: links oficiais do Google Maps, que não pedem chave nem cadastro.
     O Street View abre na imagem mais próxima do ponto, já virado para ele. Só vale quando achamos pelo menos a rua. */
  function linkStreetView(im) {
    if (im.pz > 2) return '';
    return 'https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=' + encodeURIComponent(im.la + ',' + im.lo);
  }
  function linkGoogleMaps(im) {
    var partes = im.e.split(', '), numero = /^n\.\s*(\d+)/i.exec(partes[1] || '');
    var rua = partes[0] + (numero && +numero[1] > 0 ? ', ' + numero[1] : '');
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(rua + ', ' + im.b.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim() + ', ' + im.cid + ' - ' + im.uf);
  }
  function htmlVerRua(im) {
    var sv = linkStreetView(im);
    var nota = im.pz === 0 ? 'O Street View abre no ponto do número, virado para ele. A imagem é do Google e pode ser antiga.'
      : im.pz === 1 ? 'O número exato não está no cadastro: o Street View abre no vizinho mais próximo da mesma rua. Confira a numeração na imagem.'
      : im.pz === 2 ? 'Só a rua foi localizada: o Street View abre num ponto dela. A busca pelo endereço pode chegar mais perto do número.'
      : 'A posição no mapa é aproximada. Procure pelo endereço e abra o Street View por lá.';
    return '<div class="ver-rua">' +
      (sv ? '<a class="botao sec" href="' + sv + '" target="_blank" rel="noopener noreferrer">Ver a rua no Street View</a>' : '') +
      '<a class="botao sec' + (sv ? '' : ' inteiro') + '" href="' + linkGoogleMaps(im) + '" target="_blank" rel="noopener noreferrer">' + (sv ? 'Endereço no Google Maps' : 'Abrir o endereço no Google Maps') + '</a>' +
      '<small>' + nota + '</small></div>';
  }

  function fraseResumo(im, D) {
    var s = D.noMinimo;
    if (!(im.vr > 0)) return 'Sem valor de referência para comparar.';
    if (s.ecoPct > 0) {
      return 'Pelo preço mínimo você gasta <b>' + reais(s.total) + '</b>, com tudo, num imóvel que vale perto de <b>' + reais(im.vr) + '</b>. Sai <b>' + pct(s.ecoPct) + ' abaixo</b> do valor de referência.';
    }
    return 'Pelo preço mínimo você gasta <b>' + reais(s.total) + '</b>, com tudo, num imóvel que vale perto de <b>' + reais(im.vr) + '</b>. Sai <b class="ruim">' + pct(-s.ecoPct) + ' acima</b> do valor de referência.';
  }

  function escalaDaRegua(im, D) {
    var vs = [im.p, im.vr, D.tetoMorar, D.tetoInvestir].filter(function (v) { return v > 0; });
    var lo = Math.min.apply(null, vs), hi = Math.max.apply(null, vs);
    var folga = (hi - lo) * 0.07 || hi * 0.05;
    return { a: lo - folga, b: hi + folga };
  }

  function htmlRegua(im, D) {
    var e = escalaDaRegua(im, D), a = e.a, b = e.b;
    var x = function (v) { return Math.max(0, Math.min(100, (v - a) / (b - a) * 100)); };
    var LARGURA = 48;   // largura de um rótulo, em % da régua (folgada, para valer também no celular)
    var marca = function (classe, v, texto) {
      if (!(v > 0)) return null;
      var px = x(v), al = px < 24 ? 'esq' : px > 76 ? 'dir' : 'meio';
      var de = al === 'esq' ? px : al === 'dir' ? px - LARGURA : px - LARGURA / 2;
      return { classe: classe, v: v, texto: texto, px: px, al: al, de: de, ate: de + LARGURA };
    };
    // Cada lado da régua tem duas raias. Quem fica na raia de perto não pode tapar o pino do outro.
    var raias = function (p, q, perto, longe) {
      var itens = [p, q].filter(Boolean);
      if (itens.length === 2) {
        var tapa = function (r, o) { return o.px > r.de && o.px < r.ate; };
        if (tapa(p, q) && !tapa(q, p)) itens = [q, p];
      }
      return itens.map(function (m, k) {
        var raia = k === 0 ? perto : longe;
        return '<span class="rot ' + m.classe + ' ' + raia + ' ' + m.al + '" style="left:' + m.px.toFixed(2) + '%">' + m.texto + ' <b class="num">' + reais(m.v) + '</b></span>' +
               '<i class="pino ' + m.classe + ' ' + raia + '" style="left:' + m.px.toFixed(2) + '%"></i>';
      }).join('');
    };
    var de = Math.min(im.p, D.tetoMorar), ate = Math.max(im.p, D.tetoMorar);
    var faixa = D.tetoMorar > 0 ? '<i class="folga' + (D.tetoMorar < im.p ? ' ruim' : '') + '" style="left:' + x(de).toFixed(2) + '%;width:' + (x(ate) - x(de)).toFixed(2) + '%"></i>' : '';
    return '<div class="regua" role="img" aria-label="Régua do lance: preço mínimo ' + reais(im.p) + ', teto para investir ' + reais(D.tetoInvestir) + ', teto para morar ' + reais(D.tetoMorar) + ', valor de referência ' + reais(im.vr) + '">' +
      '<div class="trilho-r"></div>' + faixa +
      raias(marca('mor', D.tetoMorar, 'Teto para morar'), marca('ref', im.vr, 'Valor de referência'), 'cima1', 'cima2') +
      raias(marca('min', im.p, 'Preço mínimo'), marca('inv', D.tetoInvestir, 'Teto para investir'), 'baixo1', 'baixo2') +
      '<i class="seu-lance" id="regua-lance" style="left:' + x(E.lance).toFixed(2) + '%"></i></div>';
  }

  function linhasDaConta(im, D, s) {
    var t = D.taxas, linha = function (nome, obs, v, classe) {
      return '<tr' + (classe ? ' class="' + classe + '"' : '') + '><td>' + nome + (obs ? '<small>' + obs + '</small>' : '') + '</td><td>' + reais(v) + '</td></tr>';
    };
    var h = linha(s.lance === im.p ? 'Lance pelo preço mínimo' : 'Seu lance', '', s.lance);
    h += linha('ITBI', num(t.itbi * 100, 1) + '% para a prefeitura' + (D.itbi && D.itbi.tabela ? ', alíquota de ' + esc(im.cid) : ', premissa'), s.itbi);
    h += linha('Cartório', num(t.cartorio * 100, 1) + '% de escritura e registro, estimativa', s.cartorio);
    if (D.temLeiloeiro) h += linha('Comissão do leiloeiro', num(t.leiloeiro * 100, 1) + '% nesta modalidade', s.leiloeiro);
    if (s.reforma > 0) h += linha(Motor.REFORMA_NOME[E.prem.reforma], num(im.ar) + ' m² a ' + reais(Motor.REFORMA_M2[E.prem.reforma]) + ' por m²', s.reforma);
    if (s.desocupacao > 0) h += linha('Desocupação', 'provisão, se estiver ocupado', s.desocupacao);
    if (s.dividas > 0) h += linha('Dívidas que ficam com você', 'IPTU e condomínio', s.dividas);
    h += linha('Você precisa ter', '', s.total, 'total');
    return h;
  }

  function fraseDoLance(im, s) {
    var a = s.ecoPct > 0 ? 'fica <b>' + pct(s.ecoPct) + ' abaixo</b> do valor de referência' : 'fica <b class="ruim">' + pct(-s.ecoPct) + ' acima</b> do valor de referência';
    var b = s.lucro > 0
      ? 'Revendendo pelo valor de referência em ' + plural(E.prem.meses, 'mês', 'meses') + ', sobram <b>' + reais(s.lucro) + '</b> limpos: ' + pct(s.retorno) + ' sobre o que você pôs.'
      : 'Revendendo pelo valor de referência, você perde <b class="ruim">' + reais(-s.lucro) + '</b>.';
    return 'Com esse lance você ' + a + '. ' + b;
  }

  function textoDaVocacao(v, im, D) {
    var s = D.noMinimo, al = D.aluguel, tp = D.temporada, fonte = '';
    var txt = '';
    if (v.chave === 'renda' && !al) {
      txt = 'Imóvel comercial. Sem valor de referência, não dá para estimar o aluguel.';
    } else if (v.chave === 'alugar' || v.chave === 'renda') {
      txt = (v.chave === 'renda' ? 'Imóvel comercial. Pela conta de aluguel residencial, daria perto de ' : 'Perto de ') + '<b>' + reais(al.valor) + ' por mês</b>. Rende ' + pct(al.retorno, 1) +
        ' ao ano sobre tudo o que você gasta. A média de aluguel ' + (al.rendimento === E.ref.rentabilidade_aluguel_aa.padrao ? 'no país' : 'na cidade') + ' é ' + num(al.rendimento.v, 2) + '%.';
      fonte = al.metodo === 'bairro'
        ? 'Aluguel de ' + reais(al.base.v) + ' por m² no bairro (' + esc(al.base.fonte) + ', ' + esc(al.base.mes) + ').'
        : 'Estimativa: rendimento médio de aluguel aplicado ao valor de referência (' + esc(al.base.fonte) + ', ' + esc(al.base.mes) + ').';
      if (al.ticket) fonte += ' Aluguel médio anunciado no bairro: ' + reais(al.ticket.v) + ' (' + esc(al.ticket.fonte) + ', ' + esc(al.ticket.mes) + ').';
    } else if (v.chave === 'temporada') {
      if (tp.nivel === 2) {
        txt = 'Bairro turístico. Na média da cidade, um anúncio de temporada cobra ' + reais(tp.diaria) + ' por noite, fica ' + num(tp.ocupacao) + '% ocupado e fatura <b>' + reais(tp.brutoMes) +
          ' por mês</b>. Tirando ' + num(E.prem.custoTemporada) + '% de custos, sobram ' + reais(tp.liqMes) + '.';
        fonte = 'Média da cidade inteira (' + esc(tp.base.fonte) + ', ' + esc(tp.base.mes) + ', dólar a ' + num(E.prem.cambio, 2) + '), não deste endereço. Veja se o condomínio aceita temporada.';
      } else {
        txt = 'Cidade turística: existe procura por temporada.';
        fonte = 'Não há base pública de diárias para esta cidade.';
      }
    } else if (v.chave === 'revender') {
      txt = 'Comprando pelo mínimo e vendendo pelo valor de referência em ' + plural(E.prem.meses, 'mês', 'meses') + ', sobram <b>' + reais(s.lucro) + '</b> limpos: ' + pct(s.retorno) + ' sobre o que você pôs.';
      fonte = 'Já descontados ' + num(E.prem.corretagem) + '% de corretagem, os meses parado e ' + num(E.prem.ir) + '% de imposto sobre o ganho.';
    } else if (v.chave === 'morar') {
      txt = s.ecoPct > 0 ? 'Você gasta ' + reais(s.total) + ' num imóvel de ' + reais(im.vr) + ': <b>economia de ' + reais(s.eco) + '</b>.'
                         : 'Pelo preço mínimo, sai mais caro que o valor de referência.';
    } else if (v.chave === 'construir') {
      txt = 'Terreno' + (im.ar > 0 ? ' de ' + num(im.ar) + ' m²' : '') + '. O valor depende do que a prefeitura deixa construir ali.';
      fonte = 'Consulte o zoneamento antes do lance.';
    }
    var forca = ['fraca', 'possível', 'boa', 'forte'][v.forca];
    return '<div class="voc f' + v.forca + '"><div class="voc-topo"><b>' + esc(v.titulo) + '</b><span>' + forca + '</span></div><p>' + txt + '</p>' + (fonte ? '<small>' + fonte + '</small>' : '') + '</div>';
  }

  function htmlReferencia(im, D) {
    var pelosParecidos = im.rl <= 1 && im.rm > 0 && im.ar > 0 ? im.rm * im.ar : 0;
    var onde = im.rl === 0 ? 'neste mesmo endereço' : 'na mesma rua, com os mesmos quartos e tamanho parecido';
    var h = '<table class="tabela">';
    h += '<tr><td>Avaliação da Caixa' + (im.ar > 0 ? '<small>' + reais(im.a / im.ar) + ' por m²</small>' : '') + '</td><td>' + reais(im.a) + '</td></tr>';
    if (pelosParecidos) h += '<tr><td>Pelos parecidos da lista<small>mediana de ' + reais(im.rm) + ' por m² em ' + plural(im.rn, GRUPO_SINGULAR[im.g], GRUPO_PLURAL[im.g]) + ' ' + onde + '</small></td><td>' + reais(pelosParecidos) + '</td></tr>';
    h += '<tr class="total"><td>Valor de referência<small>' + (pelosParecidos ? 'o menor dos dois' : 'a avaliação da Caixa: não há parecidos por perto na lista') + '</small></td><td>' + reais(im.vr) + '</td></tr></table>';
    if (im.mb > 0 && im.ar > 0) {
      h += '<p class="nota-pe">No bairro, os ' + num(im.nbb) + ' ' + GRUPO_PLURAL[im.g] + ' da lista estão avaliados em ' + reais(im.mb) + ' por m², na mediana. Este dá ' + reais(im.vr / im.ar) + ' por m².</p>';
    }
    if (D.mercado && im.ar > 0) {
      h += '<p class="nota-pe">Anúncios de venda em ' + esc(im.b) + ' pedem em média ' + reais(D.mercado.v) + ' por m² (' + esc(D.mercado.fonte) + ', ' + esc(D.mercado.mes) + ').</p>';
    }
    if (D.valorizacao) {
      h += '<p class="nota-pe">Em ' + esc(im.cid) + ', os preços de venda anunciados subiram ' + num(D.valorizacao.v, 2) + '% em 12 meses (' + esc(D.valorizacao.fonte) + ', ' + esc(D.valorizacao.mes) + ').</p>';
    }
    h += '<p class="nota-pe">A comparação usa só imóveis da própria lista da Caixa. Anúncios de mercado ainda não entram na conta.</p>';
    return h;
  }

  function htmlNotaPartes(im, D) {
    var p = D.resumo.partes, W = Motor.PESOS;
    var linha = function (nome, v, peso) {
      return '<div class="barra-n"><span>' + nome + '</span><i style="--v:' + v.toFixed(3) + '"></i><b class="num">' + Math.round(v * peso) + ' de ' + peso + '</b></div>';
    };
    var teto = D.resumo.ecoPct <= 0 ? '<p class="nota-pe">Como o gasto total passa do valor de referência, a nota fica travada em 30.</p>'
      : D.resumo.ecoPct < 0.05 ? '<p class="nota-pe">Com menos de 5% de folga, a nota fica travada em 49.</p>' : '';
    return '<div class="barras">' + linha('Preço frente ao valor de referência', p.preco, W.preco) + linha('Confiança na referência', p.confianca, W.confianca) +
      linha('Facilidade de compra', p.facilidade, W.facilidade) + linha('Facilidade de revenda', p.liquidez, W.liquidez) + '</div>' + teto;
  }

  function htmlVizinhos(im) {
    var g = E.porLocal.get(im.loc);
    var outros = g ? g.itens.filter(function (x) { return x !== im; }) : [];
    if (!outros.length) return '';
    outros.sort(function (a, b) { return b.nota - a.nota; });
    var titulo = im.pz >= 3 ? 'Outros com posição aproximada neste ponto' : 'Outros neste endereço';
    var h = '<div class="bloco"><h3>' + titulo + ' (' + num(outros.length) + ')</h3><div class="vizinhos">';
    outros.slice(0, 6).forEach(function (x) {
      var comp = x.e.split(', ').slice(2).join(', ') || x.e;
      h += '<button data-k="' + x.k + '"><span>' + esc(im.pz >= 3 ? x.e : comp) + '</span><span>' + reaisCurto(x.p) + ', nota ' + x.nota + '</span></button>';
    });
    h += '</div>';
    if (outros.length > 6) h += '<button class="link" id="ver-ponto">Ver os ' + num(outros.length + 1) + ' na lista</button>';
    return h + '</div>';
  }

  function campo(rotulo, chave, passo, sufixo) {
    return '<div class="campo"><label for="p-' + chave + '">' + rotulo + (sufixo ? ' (' + sufixo + ')' : '') + '</label><input id="p-' + chave + '" data-p="' + chave + '" type="number" inputmode="decimal" min="0" step="' + passo + '" value="' + E.prem[chave] + '"></div>';
  }

  /* "São Paulo, Rio de Janeiro, ... 3%; Curitiba 2,7%": as cidades com alíquota de ITBI conhecida. */
  function textoTabelaItbi() {
    var tab = (E.ref.itbi && E.ref.itbi.cidades) || {}, por = {};
    Object.keys(tab).forEach(function (k) {
      var v = num(tab[k].v, 1);
      (por[v] = por[v] || []).push(tab[k].nome || k.split('|')[1]);
    });
    var partes = Object.keys(por).sort(function (a, b) { return por[b].length - por[a].length; }).map(function (v) {
      return por[v].join(', ').replace(/, ([^,]*)$/, ' e $1') + ': ' + v + '%';
    });
    return partes.length ? 'Com alíquota da lei municipal: ' + partes.join('; ') + '.' : '';
  }

  function htmlPremissas(aberto) {
    var h = '<details class="premissas" id="premissas"' + (aberto ? ' open' : '') + '><summary>Mudar as premissas da conta</summary><div class="campos">';
    h += '<div class="campo inteiro"><label for="p-reforma">Reforma</label><select id="p-reforma" data-p="reforma">' +
      Motor.REFORMA_NOME.map(function (n, k) { return '<option value="' + k + '"' + (E.prem.reforma === k ? ' selected' : '') + '>' + n + (k ? ', ' + reais(Motor.REFORMA_M2[k]) + ' por m²' : '') + '</option>'; }).join('') + '</select></div>';
    h += campo('Desocupação', 'desocupacao', 500, 'R$') + campo('Dívidas que ficam com você', 'dividas', 500, 'R$');
    h += campo('ITBI nas cidades fora da tabela', 'itbiOutras', 0.1, '%') + '<p class="nota-pe">' + esc(textoTabelaItbi()) + '</p>';
    h += campo('Cartório', 'cartorio', 0.1, '%') + campo('Leiloeiro', 'leiloeiro', 0.5, '%');
    h += campo('Meses até revender', 'meses', 1, '') + campo('Custo por mês parado', 'custoMensal', 50, 'R$');
    h += campo('Corretagem na revenda', 'corretagem', 0.5, '%') + campo('Imposto sobre o ganho', 'ir', 0.5, '%');
    h += campo('Lucro que o investidor quer', 'margem', 1, '%') + campo('Dólar', 'cambio', 0.05, 'R$');
    h += '<button class="restaurar" id="restaurar">Voltar às premissas de fábrica</button>';
    h += '<p class="nota-pe inteiro">Mudou aqui, muda a nota e os tetos de todos os imóveis. Fica guardado só neste navegador.</p>';
    return h + '</div></details>';
  }

  function desenharFicha() {
    var im = E.aberto;
    if (!im) return;
    var premAberto = !!($('#premissas') && $('#premissas').open);
    var corpoAntigo = $('.ficha-corpo'), rolagem = corpoAntigo ? corpoAntigo.scrollTop : 0;
    var D = Motor.detalhar(im, E.prem, E.ctx), v = D.veredito;
    var lanceMax = Math.max(im.vr, D.tetoMorar, im.p) * 1.08;
    var passo = lanceMax > 2e6 ? 5000 : lanceMax > 4e5 ? 1000 : 500;
    if (!(E.lance >= im.p)) E.lance = im.p;
    var s = Motor.simular(im, E.prem, E.ctx, E.lance);

    var etqs = '<span class="etq">' + esc(MODO_CURTO[N(im.modo)] || im.modo) + '</span>';
    etqs += im.f ? '<span class="etq bom">Aceita financiamento</span>' : '<span class="etq">Só à vista</span>';
    if (im.v > 0) etqs += '<span class="etq">' + plural(im.v, 'vaga', 'vagas') + '</span>';
    (im.x || []).forEach(function (x) { etqs += '<span class="etq">' + esc(x) + '</span>'; });
    if (im.pz >= 2) etqs += '<span class="etq atencao">posição aproximada</span>';

    var h = '<button class="fechar" id="fechar-ficha" aria-label="Fechar a ficha">×</button>';

    // o palco: a região vista de cima, o imóvel em maquete e a conta em peças (quem desenha é o palco.js)
    h += '<div class="ficha-corpo"><div class="ficha-palco" id="ficha-palco" data-estado="espera">' +
      '<div class="fp-tela" id="fp-tela"></div>' +
      '<div class="marca-3d alfinete" id="fp-pino" aria-hidden="true"><i></i></div>' +
      '<div class="marca-3d x-label" id="fp-rot" aria-hidden="true"><i></i><span></span></div>' +
      '<div class="fp-abas" role="tablist" aria-label="Vistas do imóvel"><button type="button" role="tab" data-v="regiao" aria-selected="false">Região</button>' +
      '<button type="button" role="tab" data-v="imovel" aria-selected="true">Imóvel</button><button type="button" role="tab" data-v="conta" aria-selected="false">Conta</button></div>' +
      '<div class="fp-pe"><p class="fp-legenda" id="fp-legenda">Carregando as ruas em volta…</p><div class="fp-pecas" id="fp-pecas" hidden></div></div></div>';

    h += '<div class="ficha-topo">' + htmlNota(im) +
      '<div><h2>' + esc(tituloCurto(im)) + '</h2><p>' + esc(im.e) + '</p><p>' + esc(im.b) + ', ' + esc(ondeCurto(im)) + '</p>' +
      '<p class="veredito" style="--cor:' + TOM_COR[v.tom] + '">' + v.texto + '</p></div></div>';

    h += '<div class="etiquetas">' + etqs + '</div>' + htmlVerRua(im);

    h += '<div class="bloco"><h3>Vale a pena?</h3><p class="frase">' + fraseResumo(im, D) + '</p>' + htmlRegua(im, D) +
      '<div class="dupla"><div class="caixa destaque"><small>Para morar, vá até</small><b>' + reais(D.tetoMorar) + '</b><em>Acima disso você gasta mais do que o imóvel vale.</em></div>' +
      '<div class="caixa"><small>Para investir, vá até</small><b>' + reais(D.tetoInvestir) + '</b><em>Ainda sobra ' + num(E.prem.margem) + '% de lucro limpo na revenda.</em></div></div></div>';

    h += '<div class="bloco"><h3>Quanto você precisa ter</h3>' +
      '<div class="simula"><label for="lance">Simule um lance</label><b class="num" id="lance-v">' + reais(E.lance) + '</b>' +
      '<input id="lance" type="range" min="' + Math.floor(im.p) + '" max="' + Math.ceil(lanceMax) + '" step="' + passo + '" value="' + Math.round(E.lance) + '"></div>' +
      '<table class="tabela" id="conta">' + linhasDaConta(im, D, s) + '</table>' +
      '<p class="frase-lance" id="lance-frase">' + fraseDoLance(im, s) + '</p>' +
      (im.f ? '<p class="nota-pe">Se financiar, a entrada e as regras estão no anúncio da Caixa.</p>' : '') + '</div>';

    h += '<div class="bloco"><h3>Para que este imóvel serve melhor</h3>' + D.vocacao.slice(0, 4).map(function (x) { return textoDaVocacao(x, im, D); }).join('') + '</div>';

    h += '<div class="bloco"><h3>De onde vem o valor de referência</h3>' + htmlReferencia(im, D) + '</div>';

    h += '<div class="bloco"><h3>Por que a nota é ' + im.nota + '</h3>' + htmlNotaPartes(im, D) + '</div>';

    h += '<div class="bloco"><h3>Confira antes de dar o lance</h3><ul class="atencao-lista">' +
      D.atencoes.map(function (a) { return '<li><i style="--cor:' + (TOM_COR[a.tom] || TOM_COR.neutro) + '"></i><div><b>' + esc(a.titulo) + '</b> <span>' + esc(a.texto) + '</span></div></li>'; }).join('') +
      '<li><i style="--cor:' + TOM_COR.neutro + '"></i><div><b>Visite a rua</b> <span>A conta não enxerga o estado do imóvel nem a vizinhança.</span></div></li></ul></div>';

    h += htmlVizinhos(im);
    h += htmlPremissas(premAberto);
    h += '<p class="nota-pe">Imóvel ' + esc(im.i) + (im.cep ? ', CEP ' + esc(im.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')) : '') + '. Tudo aqui é estimativa: a decisão e a conferência dos documentos são suas.</p>';
    h += '</div>';

    h += '<div class="ficha-pe"><a class="botao" href="' + linkCaixa(im) + '" target="_blank" rel="noopener noreferrer">Ver anúncio e dar lance na Caixa</a>' +
      '<div class="dupla-b"><button class="botao sec" id="em-volta">Buscar em volta, 2 km</button><button class="botao sec" id="copiar">Copiar resumo</button></div>' +
      '<small>Fotos, edital e matrícula estão no anúncio da Caixa.</small></div>';

    var f = $('#ficha');
    f.innerHTML = h;
    var corpo = $('.ficha-corpo', f);
    if (corpo) corpo.scrollTop = rolagem;
    E.fichaD = D;
    avisarPalco(im, D);
  }
  /* O palco 3D da ficha mora em outro arquivo: ele fica sabendo por aqui quando a ficha é desenhada ou fechada. */
  function avisarPalco(im, D) {
    try { document.dispatchEvent(new CustomEvent('radar-ficha', { detail: { im: im, D: D } })); } catch (e) { /* sem palco, a ficha segue */ }
  }

  function atualizarLance() {
    var im = E.aberto, D = E.fichaD;
    if (!im || !D) return;
    var s = Motor.simular(im, E.prem, E.ctx, E.lance);
    $('#lance-v').textContent = reais(E.lance);
    $('#conta').innerHTML = linhasDaConta(im, D, s);
    $('#lance-frase').innerHTML = fraseDoLance(im, s);
    var e = escalaDaRegua(im, D);
    $('#regua-lance').style.left = Math.max(0, Math.min(100, (E.lance - e.a) / (e.b - e.a) * 100)).toFixed(2) + '%';
  }

  function resumoEmTexto(im) {
    var D = Motor.detalhar(im, E.prem, E.ctx), s = D.noMinimo;
    var l = [];
    l.push(tituloCurto(im) + ', ' + im.b + ', ' + ondeCurto(im));
    l.push(im.e);
    l.push('Preço mínimo: ' + reais(im.p) + ' (' + (MODO_CURTO[N(im.modo)] || im.modo) + (im.f ? ', aceita financiamento' : ', só à vista') + ')');
    l.push('Valor de referência: ' + reais(im.vr));
    l.push('Gasto total pelo mínimo: ' + reais(s.total) + (s.ecoPct > 0 ? ', ' + pct(s.ecoPct) + ' abaixo da referência' : ', ' + pct(-s.ecoPct) + ' acima da referência'));
    l.push('Teto para morar: ' + reais(D.tetoMorar) + '. Teto para investir: ' + reais(D.tetoInvestir));
    if (D.aluguel) l.push('Aluguel estimado: ' + reais(D.aluguel.valor) + ' por mês');
    l.push('Nota do Radar: ' + im.nota + ' de 100 (' + D.veredito.texto.toLowerCase() + ')');
    l.push('Anúncio: ' + linkCaixa(im));
    if (linkStreetView(im)) l.push('Rua no Street View: ' + linkStreetView(im));
    l.push('Estimativas com premissas. Confira edital, matrícula e ocupação.');
    return l.join('\n');
  }

  function copiar(texto) {
    var avisa = function (ok) { avisar(ok ? 'Resumo copiado' : 'Não deu para copiar neste navegador'); };
    var reserva = function () {
      var t = document.createElement('textarea');
      t.value = texto; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
      document.body.appendChild(t); t.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(t);
      avisa(ok);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(function () { avisa(true); }, reserva);
    else reserva();
  }

  function celula(v) {
    if (v && typeof v === 'object') return isFinite(v.num) ? String(Math.round(v.num * 1e5) / 1e5).replace('.', ',') : '';   // coordenadas
    if (typeof v === 'number') return isFinite(v) ? String(Math.round(v * 100) / 100).replace('.', ',') : '';
    var t = String(v == null ? '' : v);
    if (/^[=+\-@]/.test(t)) t = "'" + t;                 // texto nunca vira fórmula na planilha
    return /[";\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  }

  function listaEmCsv() {
    var cab = ['numero_imovel', 'uf', 'cidade', 'bairro', 'endereco', 'tipo', 'area_m2', 'quartos', 'vagas', 'modalidade', 'aceita_financiamento',
               'preco_minimo', 'avaliacao_caixa', 'valor_referencia', 'gasto_total_no_minimo', 'desconto_real_pct', 'teto_para_morar', 'teto_para_investir',
               'aluguel_estimado', 'nota', 'veredito', 'posicao_no_mapa', 'latitude', 'longitude', 'anuncio', 'street_view'];
    var precisao = ['número ou lote exato', 'número próximo ou quadra', 'rua', 'bairro', 'cidade'];
    var linhas = [cab.join(';')];
    E.lista.forEach(function (im) {
      var D = Motor.detalhar(im, E.prem, E.ctx);
      linhas.push([im.i, im.uf, im.cid, im.b, im.e, im.tipo, im.ar, im.q, im.v, im.modo, im.f ? 'sim' : 'não',
        im.p, im.a, im.vr, D.noMinimo.total, D.resumo.ecoPct * 100, D.tetoMorar, D.tetoInvestir,
        D.aluguel ? D.aluguel.valor : '', im.nota, D.veredito.texto, precisao[im.pz], { num: im.la }, { num: im.lo }, linkCaixa(im), linkStreetView(im)].map(celula).join(';'));
    });
    return '\uFEFF' + linhas.join('\r\n') + '\r\n';
  }

  function baixarLista() {
    if (!E.salvar || !E.lista.length) return;
    var nome = 'radar-leiloes-' + (E.meta.uf || 'br').toLowerCase() + '-' + (E.meta.data_geracao || 'lista') + '.csv';
    E.salvar.save({ filename: nome, data: listaEmCsv() }).then(function () {
      avisar(plural(E.lista.length, 'imóvel salvo', 'imóveis salvos') + ' na planilha');
    }, function (erro) {
      if (erro && erro.code === 'declined') return;
      avisar('Não deu para salvar o arquivo por aqui');
    });
  }

  /* Recursos que só existem quando a página está publicada: aparecem se e quando responderem. */
  function ligarExtras() {
    try {
      if (!window.claude || typeof window.claude.use !== 'function') return;
      window.claude.use('downloads').then(function (ns) {
        if (!ns) return;
        E.salvar = ns;
        $('#baixar-lista').hidden = false;
      }, function () { /* sem o recurso, o botão continua escondido */ });
    } catch (e) { /* idem */ }
  }

  var toastTimer = null;
  function avisar(texto) {
    var t = $('#toast');
    t.textContent = texto; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ---------- como a conta é feita */
  function abrirSobre() {
    var m = E.meta, r = E.ref, pz = m.precisao || {}, tot = m.imoveis || 1;
    var p = function (k) { return pct((pz[k] || 0) / tot); };
    var d = m.data_geracao ? m.data_geracao.split('-').reverse().join('/') : '';
    var rent = r.rentabilidade_aluguel_aa, pad = rent.padrao, tp = r.temporada.cidades['RJ|RIO DE JANEIRO'], nEst = Object.keys(m.estados || {}).length;
    var h = '<h2 id="sobre-titulo">Como a conta é feita</h2>' +
      '<p>O Radar pega a lista pública de imóveis da Caixa, põe cada um no mapa e faz a conta que o anúncio não faz: quanto você gasta de verdade, até onde vale dar lance e para que o imóvel serve.</p>' +
      '<h3>Os imóveis</h3><p>' + num(tot) + ' imóveis em ' + num(m.cidades.length) + ' cidades de ' + (nEst === 27 ? 'todos os 27 estados' : num(nEst) + ' estados') + ', da lista nacional gerada pela Caixa em ' + esc(d) + '. Fotos, edital e matrícula ficam no anúncio da Caixa, a um clique da ficha. Para ver a fachada, a ficha abre o Street View do Google no ponto do imóvel.</p>' +
      '<h3>Onde cada um fica</h3><p>Os endereços foram localizados com o cadastro de endereços do Censo 2022, do IBGE: ' + p(0) + ' no número ou no lote exato, ' + p(1) + ' no número mais próximo da mesma rua ou na quadra, ' + p(2) + ' na rua, ' + p(3) + ' no bairro e ' + p(4) + ' só na cidade. Posição aproximada aparece com contorno vazado.</p>' +
      '<h3>Valor de referência</h3><p>É o menor entre a avaliação da Caixa e o valor pelos parecidos da própria lista: imóveis do mesmo tipo no mesmo endereço ou, na mesma rua e bem perto, com os mesmos quartos e tamanho parecido. Sem parecidos, vale a avaliação da Caixa. Ainda não entram anúncios de mercado.</p>' +
      '<h3>Quanto você gasta</h3><p>Lance, ITBI (' + esc(textoTabelaItbi().replace(/\.$/, '')) + '; ' + num(E.prem.itbiOutras, 1) + '% nas outras cidades), cartório (' + num(E.prem.cartorio, 1) + '%), comissão do leiloeiro (' + num(E.prem.leiloeiro, 1) + '%, só em leilão e licitação aberta), reforma por metro quadrado, provisão para desocupação e dívidas. Você muda cada número na ficha.</p>' +
      '<h3>Até onde dar lance</h3><p>Para morar: o lance em que o gasto total empata com o valor de referência. Para investir: o lance em que ainda sobra o lucro que você escolheu depois de corretagem, meses parado e imposto sobre o ganho.</p>' +
      '<h3>Aluguel e temporada</h3><p>Onde existe preço público de aluguel por metro quadrado no bairro, ele é usado. No resto, o Radar aplica o rendimento médio de aluguel da cidade, nas ' + num(Object.keys(rent.cidades).length) + ' cidades que o ' + esc(pad.fonte.split(',')[0]) + ' acompanha (' + esc(pad.mes) + '), ou a média delas, ' + num(pad.v, 2) + '% ao ano, nas outras, sempre sobre o valor de referência. Temporada usa a média da cidade do Rio (' + esc(tp.fonte) + ', ' + esc(tp.mes) + ': ' + num(tp.anuncios) + ' anúncios, ' + num(tp.ocupacao) + '% de ocupação) e só aparece em bairros turísticos.</p>' +
      '<h3>A nota</h3><p>De 0 a 100: ' + Motor.PESOS.preco + ' pontos para o preço frente ao valor de referência, ' + Motor.PESOS.confianca + ' para a confiança nessa referência, ' + Motor.PESOS.facilidade + ' para a facilidade de compra e ' + Motor.PESOS.liquidez + ' para a facilidade de revenda. De ' + Motor.FORTE + ' para cima é oportunidade forte.</p>' +
      '<h3>O que a conta não vê</h3><ul><li>Se o imóvel está ocupado e quanto custa desocupar.</li><li>Dívidas de IPTU e condomínio e quem paga cada uma.</li><li>O estado de conservação e a vizinhança.</li><li>O que está na matrícula: penhoras, ações, restrições.</li></ul>' +
      '<p>Use o Radar para achar e comparar. Antes do lance, leia o edital e a matrícula e, se puder, visite.</p>' +
      '<button class="botao" id="fechar-sobre">Entendi</button>' +
      '<details class="tecnico"><summary>Detalhes técnicos</summary><p>Se algo não abrir, copie o texto abaixo e mande para quem cuida do Radar.</p><pre id="diario"></pre></details>';
    $('#sobre-corpo').innerHTML = h;
    $('#diario').textContent = E.diario.concat(['mapa: ' + (E.mapa ? 'pronto' : 'não está pronto'), String(navigator.userAgent).slice(0, 140)]).join('\n');
    $('#sobre').hidden = false;
    $('#sobre-corpo').focus({ preventScroll: true });
  }
  function fecharSobre() { $('#sobre').hidden = true; }

  /* ---------- eventos */
  function ligarEventos() {
    var busca = $('#busca');
    busca.addEventListener('input', function () {
      if (!busca.value.trim()) {
        fecharSugestoes();
        if (E.filtro.tokens.length || E.filtro.regiao) { E.filtro.texto = ''; E.filtro.tokens = []; E.filtro.regiao = null; aplicarFiltros(); }
        return;
      }
      montarSugestoes(busca.value);
    });
    busca.addEventListener('keydown', function (e) {
      var caixa = $('#sugestoes');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (caixa.hidden || !sugestoes.length) return;
        e.preventDefault();
        sugAtiva = (sugAtiva + (e.key === 'ArrowDown' ? 1 : sugestoes.length - 1)) % sugestoes.length;
        caixa.querySelectorAll('button').forEach(function (b, k) { b.classList.toggle('ativo', k === sugAtiva); });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (!busca.value.trim()) return;
        if (caixa.hidden) montarSugestoes(busca.value);
        usarSugestao(sugestoes[sugAtiva]);
      } else if (e.key === 'Escape') {
        fecharSugestoes();
      }
    });
    busca.addEventListener('focus', function () { if (busca.value.trim() && !E.filtro.regiao) montarSugestoes(busca.value); });
    $('#sugestoes').addEventListener('mousedown', function (e) { e.preventDefault(); });
    $('#sugestoes').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-s]');
      if (b) usarSugestao(sugestoes[+b.dataset.s]);
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.busca')) fecharSugestoes(); });

    $('#filtros').addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      var liga = b.getAttribute('aria-pressed') !== 'true';
      b.setAttribute('aria-pressed', liga ? 'true' : 'false');
      var F = E.filtro;
      if (b.dataset.g != null) { if (liga) F.tipos.add(+b.dataset.g); else F.tipos.delete(+b.dataset.g); }
      else if (b.dataset.m != null) { if (liga) F.modos.add(+b.dataset.m); else F.modos.delete(+b.dataset.m); }
      else if (b.dataset.fin) F.financia = liga;
      aplicarFiltros();
    });
    $('#f-preco').addEventListener('input', function () { E.filtro.precoMax = PRECOS[+this.value]; rotulosDasFaixas(); aplicarFiltros(); });
    $('#f-quartos').addEventListener('input', function () { E.filtro.quartos = +this.value; rotulosDasFaixas(); aplicarFiltros(); });
    $('#ordem').addEventListener('change', function () { E.ordem = this.value; atualizarLista(true); });
    $('#abre-filtros').addEventListener('click', function () {
      var aberto = $('#filtros').classList.toggle('aberto');
      this.setAttribute('aria-expanded', aberto ? 'true' : 'false');
    });

    $('#contagem').addEventListener('click', function (e) {
      if (!e.target.closest('#so-fortes')) return;
      E.filtro.fortes = !E.filtro.fortes;
      aplicarFiltros();
    });
    $('#avisos').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-tirar]');
      if (!b) return;
      if (b.dataset.tirar === 'raio') { tirarRaio(); return; }
      if (b.dataset.tirar === 'regiao') { E.filtro.regiao = null; $('#busca').value = ''; }
      if (b.dataset.tirar === 'ponto') E.filtro.ponto = null;
      aplicarFiltros();
    });

    var lista = $('#lista');
    lista.addEventListener('click', function (e) {
      var c = e.target.closest('.cartao');
      if (c) { abrirFicha(E.imoveis[+c.dataset.k]); return; }
      if (e.target.closest('#mais')) { E.limite += 60; desenharLista(); return; }
      if (e.target.closest('#ver-todos')) { enquadrar(E.filtrados); atualizarLista(true); return; }
      if (e.target.closest('#vazio-limpar')) limparTudo();
    });
    lista.addEventListener('mouseover', function (e) {
      var c = e.target.closest('.cartao');
      var fonte = E.mapa && E.mapa.getSource('realce');
      if (!fonte) return;
      if (c) { var im = E.imoveis[+c.dataset.k]; fonte.setData(Mapa.pontoGeo(im.lo, im.la)); }
    });
    lista.addEventListener('mouseleave', function () {
      var fonte = E.mapa && E.mapa.getSource('realce');
      if (fonte) fonte.setData({ type: 'FeatureCollection', features: [] });
    });

    $('#limpar-tudo').addEventListener('click', limparTudo);
    $('#baixar-lista').addEventListener('click', baixarLista);
    $('#abrir-sobre').addEventListener('click', abrirSobre);
    $('#sobre').addEventListener('click', function (e) { if (e.target === this || e.target.closest('#fechar-sobre')) fecharSobre(); });

    $('#mapa-de-novo').addEventListener('click', refazerMapa);
    $('#ferr-raio').addEventListener('click', function () {
      if (!E.mapa) { avisar('O mapa ainda está carregando'); return; }
      if (E.raioArmado) { E.raioArmado = false; this.setAttribute('aria-pressed', E.filtro.raio ? 'true' : 'false'); $('#painel-raio').hidden = !E.filtro.raio; $('#raio-instrucao').hidden = true; E.mapa.getCanvas().style.cursor = ''; }
      else if (E.filtro.raio) { $('#painel-raio').hidden = !$('#painel-raio').hidden; }
      else armarRaio();
    });
    $('#raio-km').addEventListener('input', function () {
      rotulosDasFaixas();
      if (!E.filtro.raio) return;
      E.filtro.raio.km = RAIOS[+this.value];
      desenharRaio();
      aplicarFiltros();
    });
    $('#raio-km').addEventListener('change', function () { enquadrarRaio(false); });
    $('#raio-mudar').addEventListener('click', armarRaio);
    $('#raio-tirar').addEventListener('click', tirarRaio);
    $('#ferr-seguir').addEventListener('click', function () {
      E.seguir = !E.seguir;
      this.setAttribute('aria-pressed', E.seguir ? 'true' : 'false');
      atualizarLista(true);
    });
    $('#zoom-mais').addEventListener('click', function () { if (E.mapa) E.mapa.zoomIn({ duration: movimentoCurto ? 0 : 250 }); });
    $('#zoom-menos').addEventListener('click', function () { if (E.mapa) E.mapa.zoomOut({ duration: movimentoCurto ? 0 : 250 }); });
    $('#ferr-estado').addEventListener('click', function () {
      if (E.mapa) E.mapa.fitBounds(BRASIL_LIMITES, { padding: margens(), duration: movimentoCurto ? 0 : 900 });
    });

    var ficha = $('#ficha');
    ficha.addEventListener('click', function (e) {
      if (e.target.closest('#fechar-ficha')) { fecharFicha(); return; }
      var viz = e.target.closest('.vizinhos button');
      if (viz) { abrirFicha(E.imoveis[+viz.dataset.k], { semMover: true }); return; }
      if (e.target.closest('#ver-ponto')) { E.filtro.ponto = E.aberto.loc; aplicarFiltros(); E.semLimites = true; atualizarLista(true); return; }
      if (e.target.closest('#copiar')) { copiar(resumoEmTexto(E.aberto)); return; }
      if (e.target.closest('#em-volta')) {
        var im = E.aberto;
        $('#raio-km').value = 3; rotulosDasFaixas();
        definirRaio(im.la, im.lo);
        return;
      }
      if (e.target.closest('#restaurar')) { E.prem = Object.assign({}, Motor.PADRAO); premissasMudaram(); }
    });
    ficha.addEventListener('input', function (e) {
      if (e.target.id === 'lance') { E.lance = +e.target.value; atualizarLance(); }
    });
    ficha.addEventListener('change', function (e) {
      var k = e.target.dataset && e.target.dataset.p;
      if (!k) return;
      var v = parseFloat(String(e.target.value).replace(',', '.'));
      if (!isFinite(v) || v < 0) { e.target.value = E.prem[k]; return; }
      if (k === 'reforma') v = Math.min(3, Math.max(0, Math.round(v)));
      if (k === 'cambio' && v <= 0) { e.target.value = E.prem[k]; return; }
      E.prem[k] = v;
      premissasMudaram();
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (!$('#sobre').hidden) fecharSobre();
      else if (!$('#sugestoes').hidden) fecharSugestoes();
      else if (E.raioArmado) $('#ferr-raio').click();
      else if (E.aberto) fecharFicha();
    });
    window.addEventListener('hashchange', abrirPeloEndereco);
  }

  function premissasMudaram() {
    var foco = document.activeElement && document.activeElement.id;
    gravarPremissas();
    recalcular();
    aplicarFiltros();
    if (E.aberto) {
      desenharFicha();
      marcarCartao();
      var el = foco && document.getElementById(foco);
      if (el) el.focus({ preventScroll: true });
    }
  }

  /* ---------- o que a home usa do sistema: os mesmos dados, as mesmas contas e os mesmos componentes */
  function buscarDaHome(texto) {
    texto = String(texto || '').trim();
    limparTudo();
    if (texto) { $('#busca').value = texto; montarSugestoes(texto); usarSugestao(sugestoes[0]); }
    location.hash = 'radar';
  }
  function filtrarDaHome(op) {
    limparTudo();
    var b;
    if (op.g != null && (b = $('#chips-tipo .chip[data-g="' + op.g + '"]'))) b.click();
    if (op.financia && (b = $('#chips-modo .chip[data-fin]'))) b.click();
    if (op.preco != null) { $('#f-preco').value = op.preco; E.filtro.precoMax = PRECOS[op.preco]; }
    if (op.quartos != null) { $('#f-quartos').value = op.quartos; E.filtro.quartos = op.quartos; }
    if (op.fortes) E.filtro.fortes = true;
    rotulosDasFaixas();
    aplicarFiltros();
    location.hash = 'radar';
  }
  var esperando = [];
  var API = {
    E: E, PRECOS: PRECOS, fmt: { reais: reais, num: num, pct: pct, curto: reaisCurto, plural: plural, esc: esc },
    titulo: tituloCurto, modo: function (im) { return MODO_CURTO[N(im.modo)] || im.modo; }, onde: ondeCurto,
    chaveCidade: function (im) { return E.ctx.cidadesN[im.c]; },
    detalhar: function (im) { return Motor.detalhar(im, E.prem, E.ctx); },
    simular: function (im, lance) { return Motor.simular(im, E.prem, E.ctx, lance); },
    cartao: htmlCartao, notaPartes: htmlNotaPartes, resumo: resumoEmTexto, linkCaixa: linkCaixa, linkStreetView: linkStreetView, escala: escalaDaRegua,
    regua: function (im, D) {
      var antes = E.lance;
      E.lance = im.p;
      var h = htmlRegua(im, D).replace(' id="regua-lance"', '');
      E.lance = antes;
      return h;
    },
    abrir: function (id) { location.hash = 'imovel-' + id; },
    buscar: buscarDaHome, filtrar: filtrarDaHome,
    regiao: function (s) { limparTudo(); escolherRegiao(s); location.hash = 'radar'; },
    sobre: function () { location.hash = 'radar'; abrirSobre(); }
  };
  window.Radar = {
    quando: function (f, seFalhar) { if (E.pronto) f(API); else if (E.falhou) { if (seFalhar) seFalhar(E.falhou); } else esperando.push([f, seFalhar]); },
    deFora: carregarDeFora, arquivo: arquivo, anotar: anotar, temWebGL: temWebGL
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
