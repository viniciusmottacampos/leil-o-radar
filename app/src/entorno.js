/* O entorno do imóvel estudado, desenhado no mapa.
   Com a ficha de um imóvel estudado aberta, o mapa ganha os anúncios de venda e de aluguel que o estudo achou, um
   círculo com a leitura de segurança do lugar e um quadro que conta o que está à vista.
   O anúncio informa a rua, quase nunca o número. Por isso o desenho é por rua: os anúncios de uma mesma rua formam
   uma pilha de etiquetas num ponto dela. Os da rua do próprio imóvel ficam em cima do imóvel, com a legenda "Nesta
   rua"; os de outra rua, no ponto dessa rua mais perto do imóvel. A rua é achada nos dados do próprio mapa (nomes de
   rua do OpenStreetMap): nada é buscado fora da página. Anúncio sem rua, ou de rua que não está no pedaço do mapa já
   carregado, fica fora do desenho e entra na conta do quadro. */
(function () {
  'use strict';
  var d = document;
  if (!window.Radar || !window.Motor) return;
  var I = null, E = null, f = null, Nuvem = window.Nuvem, N = window.Motor.norm;
  var aberto = null, marcas = [], quadro = null, relogio = 0, vista = { venda: true, aluguel: true }, ultimo = '';
  var achados = { de: '', pos: {} }, escolhido = '';      // onde cada anúncio já foi posto (vale enquanto o imóvel e o estudo forem os mesmos); o anúncio tocado
  var TIPO = { r: 'RUA', rua: 'RUA', av: 'AVENIDA', avenida: 'AVENIDA', estr: 'ESTRADA', estrada: 'ESTRADA', tv: 'TRAVESSA', travessa: 'TRAVESSA', al: 'ALAMEDA', alameda: 'ALAMEDA',
    rod: 'RODOVIA', rodovia: 'RODOVIA', praca: 'PRACA', 'praça': 'PRACA', largo: 'LARGO', ladeira: 'LADEIRA', beco: 'BECO', via: 'VIA', viela: 'VIELA', caminho: 'CAMINHO' };
  /* Títulos que o anúncio abrevia e o mapa escreve por extenso (ou o contrário): os dois lados viram a mesma forma. */
  var EXTENSO = { DR: 'DOUTOR', DRA: 'DOUTORA', PROF: 'PROFESSOR', PROFA: 'PROFESSORA', CEL: 'CORONEL', GEN: 'GENERAL', PRES: 'PRESIDENTE', GOV: 'GOVERNADOR', ENG: 'ENGENHEIRO', STA: 'SANTA', STO: 'SANTO',
    ALM: 'ALMIRANTE', MAL: 'MARECHAL', VISC: 'VISCONDE', CAP: 'CAPITAO', TEN: 'TENENTE', SEN: 'SENADOR', DEP: 'DEPUTADO', VER: 'VEREADOR', PE: 'PADRE', BRIG: 'BRIGADEIRO', COM: 'COMENDADOR', DES: 'DESEMBARGADOR', JORN: 'JORNALISTA' };
  function porExtenso(nomeN) { return nomeN.split(' ').map(function (p) { return EXTENSO[p] || p; }).join(' '); }
  var NIVEL_SEG = { bom: ['tranquila', '#7ab800'], atencao: ['pede atenção', '#ff9f0a'], risco: ['preocupa', '#ff453a'] };

  /* "Rua Guatemala, 291 (Jardim Alcântara)" -> { inteiro: 'RUA GUATEMALA', nome: 'GUATEMALA' }; sem rua no texto, null. */
  function ruaDe(texto) {
    var m = /(?:^|[\s,;(])(rua|r\.|avenida|av\.|estrada|estr\.|travessa|tv\.|alameda|al\.|rodovia|rod\.|praça|praca|largo|ladeira|beco|via|viela|caminho)\s+([^,;()\n]+)/i.exec(String(texto || ''));
    if (!m) return null;
    var tipo = TIPO[m[1].toLowerCase().replace('.', '')], nome = porExtenso(N(m[2].replace(/\s+n[ºo°.]?\s*\d.*$/i, '').replace(/\s+(?:km\s*)?\d+.*$/i, '').replace(/\s[-–].*$/, '')));
    return tipo && nome.length >= 3 ? { inteiro: tipo + ' ' + nome, nome: nome } : null;
  }
  function semTipo(nomeN) { var p = nomeN.split(' '); return p.length > 1 && /^(RUA|AVENIDA|ESTRADA|TRAVESSA|ALAMEDA|RODOVIA|PRACA|LARGO|LADEIRA|BECO|VIA|VIELA|CAMINHO)$/.test(p[0]) ? p.slice(1).join(' ') : nomeN; }
  function metros(a, b) {                          // distância curta, em metros, entre dois pontos [lon, lat]
    var k = Math.PI / 180, x = (b[0] - a[0]) * k * Math.cos((a[1] + b[1]) / 2 * k), y = (b[1] - a[1]) * k;
    return Math.sqrt(x * x + y * y) * 6371000;
  }
  /* As ruas com nome que o mapa já carregou: nome sem acento -> pontos ao longo dela, um a cada 35 m. */
  function ruasDoMapa() {
    var ruas = new Map(), feicoes = [];
    try { feicoes = E.mapa.querySourceFeatures('base', { sourceLayer: 'roads', filter: ['has', 'name'] }) || []; } catch (e) { return ruas; }
    feicoes.forEach(function (ft) {
      var nome = porExtenso(N(ft.properties && ft.properties.name)), g = ft.geometry, linhas = !g ? [] : g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      if (!nome || !linhas.length) return;
      var pontos = ruas.get(nome);
      if (!pontos) ruas.set(nome, pontos = []);
      linhas.forEach(function (linha) {
        for (var k = 0; k < linha.length; k++) {
          var a = linha[k], b = linha[k + 1];
          pontos.push([a[0], a[1]]);
          if (!b) continue;
          var passos = Math.min(40, Math.floor(metros(a, b) / 35));
          for (var j = 1; j <= passos; j++) pontos.push([a[0] + (b[0] - a[0]) * j / (passos + 1), a[1] + (b[1] - a[1]) * j / (passos + 1)]);
        }
      });
    });
    return ruas;
  }
  function acharRua(ruas, rua) {
    if (ruas.has(rua.inteiro)) return ruas.get(rua.inteiro);
    var achadas = [];                               // mesmo nome com outro tipo ("Avenida" no anúncio, "Rua" no mapa): só vale se for uma rua só
    ruas.forEach(function (pontos, nome) { if (semTipo(nome) === rua.nome) achadas.push(pontos); });
    return achadas.length === 1 ? achadas[0] : null;
  }
  function tx(v) { return typeof v === 'string' ? v : ''; }
  function anunciosDe(e, parte, tipo) {
    var p = e && e[parte];
    if (!p || p.st !== 'ok' || !p.dados || !Array.isArray(p.dados.comparaveis)) return [];
    return p.dados.comparaveis.filter(function (x) { return x && typeof x.p === 'number' && x.p > 0; }).map(function (x) {
      return { tipo: tipo, p: x.p, a: typeof x.a === 'number' && x.a > 0 ? x.a : 0, q: typeof x.q === 'number' && x.q > 0 ? x.q : 0, onde: tx(x.onde).slice(0, 120), fonte: tx(x.fonte).slice(0, 40),
        url: /^https:\/\/[^\s"'<>]+$/.test(tx(x.url)) ? x.url : '', rua: ruaDe(x.onde) };
    });
  }
  var ALTURA = 27, NA_PILHA = 6, DO_IMOVEL = '#imovel';     // altura de uma etiqueta na pilha (px); quantas a pilha mostra; a pilha da rua do próprio imóvel
  function alturaDaPilha(n) { return ALTURA * Math.min(NA_PILHA, n) + (n > NA_PILHA ? 20 : 0); }
  /* Dá um ponto a cada rua que tem anúncio. Os da rua do imóvel ficam no próprio imóvel (a pilha sobe acima dele).
     Os de outra rua, no ponto dessa rua mais perto do imóvel: de 45 m a 2,5 km, a 70 m ou mais de outra pilha e, quando
     dá para medir na tela (naTela), sem tapar o imóvel nem outra pilha e dentro do pedaço do mapa que está à vista (area).
     Quem já tinha lugar na memória fica onde estava. */
  function posicionar(im, anuncios, ruas, memoria, naTela, area) {
    var centro = [im.lo, im.la], ruaDoImovel = ruaDe(im.e), grupos = {}, usados = [], nDoImovel = 0;
    memoria = memoria || {};
    var telaDe = function (p) { try { return naTela ? naTela(p) : null; } catch (e) { return null; } }, centroTela = telaDe(centro);
    anuncios.forEach(function (a, k) {
      a.k = a.tipo + k; a.pos = null; a.dist = 0; a.grupo = '';
      a.mesma = !!(ruaDoImovel && a.rua && a.rua.nome === ruaDoImovel.nome);
      if (a.mesma) { a.pos = centro; a.grupo = DO_IMOVEL; nDoImovel++; }
      else if (a.rua) (grupos[a.rua.nome] = grupos[a.rua.nome] || []).push(a);
    });
    var nomes = Object.keys(grupos);
    nomes.forEach(function (nome) { if (memoria[nome]) usados.push({ p: memoria[nome], h: alturaDaPilha(grupos[nome].length) }); });
    // na tela: a etiqueta tem perto de 92 px de largura e sobe a partir do ponto; o imóvel ocupa um círculo de uns 22 px de raio
    var cabe = function (p, h) {
      var t = telaDe(p);
      if (!t || !centroTela) return true;
      var dx = Math.abs(t[0] - centroTela[0]), dy = t[1] - centroTela[1], hDoImovel = nDoImovel ? alturaDaPilha(nDoImovel) + 46 : 0;
      if (dx < 70 && dy > -(26 + hDoImovel) && dy < 30 + h) return false;                 // taparia o imóvel ou a pilha dele
      if (area && (t[0] - 46 < area.x0 || t[0] + 46 > area.x1 || t[1] - h - 8 < area.y0 || t[1] > area.y1)) return false;      // fora do que está à vista
      if (area && (area.fora || []).some(function (r) { return t[0] + 46 > r.x0 && t[0] - 46 < r.x1 && t[1] > r.y0 && t[1] - h - 8 < r.y1; })) return false;      // debaixo do quadro ou dos botões
      return usados.every(function (u) { var tu = telaDe(u.p); return !tu || Math.abs(t[0] - tu[0]) >= 92 || t[1] - tu[1] >= h + 4 || tu[1] - t[1] >= u.h + 4; });
    };
    nomes.forEach(function (nome) {
      var grupo = grupos[nome], ponto = memoria[nome], h = alturaDaPilha(grupo.length);
      if (!ponto) {
        var pontos = acharRua(ruas, grupo[0].rua);
        if (!pontos) return;
        var livres = pontos.map(function (p) { return { p: p, dist: metros(centro, p) }; }).filter(function (x) { return x.dist >= 45 && x.dist <= 2500; }).sort(function (x, y) { return x.dist - y.dist; })
          .filter(function (x) { return usados.every(function (u) { return metros(u.p, x.p) >= 70; }); });
        if (!livres.length) return;
        // se nenhum ponto cabe sem tapar nada, fica o mais perto que esteja à vista; sem isso, o mais perto
        var aVista = function (x) { var t = telaDe(x.p); return !!t && !!area && t[0] - 46 >= area.x0 && t[0] + 46 <= area.x1 && t[1] - h - 8 >= area.y0 && t[1] <= area.y1; };
        ponto = (livres.filter(function (x) { return cabe(x.p, h); })[0] || livres.filter(aVista)[0] || livres[0]).p;
        memoria[nome] = ponto; usados.push({ p: ponto, h: h });
      }
      grupo.forEach(function (a) { a.pos = ponto; a.dist = metros(centro, ponto); a.grupo = nome; });
    });
    return anuncios;
  }
  function circulo(lon, lat, raioM) {
    var pts = [], k = Math.PI / 180;
    for (var i = 0; i <= 72; i++) {
      var ang = i / 72 * 2 * Math.PI;
      pts.push([lon + raioM * Math.cos(ang) / (111320 * Math.cos(lat * k)), lat + raioM * Math.sin(ang) / 110540]);
    }
    return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [pts] } };
  }
  function segurancaDe(e) {
    var p = e && e.bairro, d0 = p && p.st === 'ok' && p.dados;
    if (!d0) return null;
    var n = d0.notas && typeof d0.notas.seguranca === 'number' ? Math.max(0, Math.min(20, d0.notas.seguranca)) : null, leitura = tx((d0.seguranca || {}).leitura);
    if (n === null && !leitura) return null;
    return { n: n, nivel: n === null ? '' : n >= 14 ? 'bom' : n >= 9 ? 'atencao' : 'risco', leitura: leitura };
  }

  function limpar() {
    tirarMarcas();
    if (quadro) quadro.hidden = true;
    ultimo = ''; escolhido = '';
    var mapa = E && E.mapa;
    try { if (mapa && mapa.getSource('entorno-seg')) mapa.getSource('entorno-seg').setData({ type: 'FeatureCollection', features: [] }); } catch (e) { /* o mapa ainda não montou */ }
  }
  function camadaDaSeguranca(mapa) {
    if (mapa.getSource('entorno-seg')) return;
    mapa.addSource('entorno-seg', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    var antes = mapa.getLayer('escolhido') ? 'escolhido' : undefined;
    mapa.addLayer({ id: 'entorno-seg-area', type: 'fill', source: 'entorno-seg', paint: { 'fill-color': ['get', 'cor'], 'fill-opacity': 0.09 } }, antes);
    mapa.addLayer({ id: 'entorno-seg-borda', type: 'line', source: 'entorno-seg', paint: { 'line-color': ['get', 'cor'], 'line-width': 1.6, 'line-opacity': 0.85, 'line-dasharray': [2, 2] } }, antes);
  }
  function htmlDoAnuncio(a) {
    var partes = [a.a ? f.num(Math.round(a.a)) + ' m²' : '', a.q ? f.plural(a.q, 'quarto', 'quartos') : ''].filter(Boolean).join(', ');
    // a etiqueta fica na rua do anúncio, não no número: o que se pode dizer é a rua, não a distância até o anunciado
    var ondeFica = a.mesma ? 'na mesma rua do imóvel' : 'numa rua a ' + f.num(Math.max(10, Math.round(a.dist / 10) * 10)) + ' m do imóvel';
    return '<div class="ent-det"><small>' + (a.tipo === 'venda' ? 'Anúncio de venda' : 'Anúncio de aluguel') + ', ' + ondeFica + '</small><b>' + f.reais(a.p) + (a.tipo === 'aluguel' ? ' por mês' : '') + '</b>' +
      (partes ? '<span>' + partes + (a.a ? ' · ' + f.reais(a.p / a.a) + ' por m²' : '') + '</span>' : '') + '<span>' + f.esc(a.onde) + '</span>' +
      (a.fonte ? (a.url ? '<a href="' + f.esc(a.url) + '" target="_blank" rel="noopener noreferrer">Ver em ' + f.esc(a.fonte) + '</a>' : '<span>' + f.esc(a.fonte) + '</span>') : '') + '</div>';
  }
  function rotulo(a) { return a.tipo === 'aluguel' ? f.reais(a.p).replace(/,00$/, '') + '/mês' : f.curto(a.p); }
  function tirarMarcas() {
    marcas.forEach(function (m) { try { m.remove(); } catch (e) { /* já saiu */ } });
    marcas = [];
  }
  /* Uma pilha por rua: venda em cima (do mais caro ao mais barato), aluguel embaixo. A pilha mostra até seis etiquetas. */
  function desenharMarcas(mapa, anuncios) {
    tirarMarcas();
    var pilhas = {}, ordem = [];
    anuncios.forEach(function (a) {
      if (!a.pos || !vista[a.tipo]) return;
      if (!pilhas[a.grupo]) { pilhas[a.grupo] = []; ordem.push(a.grupo); }
      pilhas[a.grupo].push(a);
    });
    ordem.forEach(function (grupo) {
      var lista = pilhas[grupo].slice().sort(function (x, y) { return x.tipo !== y.tipo ? (x.tipo === 'venda' ? -1 : 1) : y.p - x.p; });
      var cx = d.createElement('div'), doImovel = grupo === DO_IMOVEL, sobra = Math.max(0, lista.length - NA_PILHA);
      cx.className = 'ent-pilha' + (doImovel ? ' propria' : '');
      if (doImovel) { var leg = d.createElement('span'); leg.className = 'ent-leg'; leg.textContent = 'Nesta rua'; cx.appendChild(leg); }
      if (sobra) {                                   // rua com mais de seis: ficam seis em passos iguais, do mais caro ao mais barato; o que foi tocado nunca sai
        var idx = [], sel = -1, k;
        for (k = 0; k < NA_PILHA; k++) idx.push(Math.round(k * (lista.length - 1) / (NA_PILHA - 1)));
        for (k = 0; k < lista.length; k++) if (lista[k].k === escolhido) sel = k;
        if (sel >= 0 && idx.indexOf(sel) < 0) {
          var perto = 0;
          idx.forEach(function (v, j) { if (Math.abs(v - sel) < Math.abs(idx[perto] - sel)) perto = j; });
          idx[perto] = sel; idx.sort(function (x, y) { return x - y; });
        }
        lista = idx.map(function (i) { return lista[i]; });
        var mais = d.createElement('span'); mais.className = 'ent-leg mais'; mais.textContent = 'e mais ' + sobra; mais.title = 'Todos os anúncios estão na aba Mercado'; cx.appendChild(mais);
      }
      lista.forEach(function (a) {
        var el = d.createElement('button');
        el.type = 'button'; el.className = 'ent-tag ' + a.tipo; el.textContent = rotulo(a);
        el.setAttribute('aria-label', (a.tipo === 'venda' ? 'Anúncio de venda, ' : 'Anúncio de aluguel, ') + f.reais(a.p) + ', ' + a.onde);
        el.setAttribute('aria-pressed', escolhido === a.k ? 'true' : 'false');
        el.addEventListener('click', function (ev) { ev.stopPropagation(); escolhido = escolhido === a.k ? '' : a.k; ultimo = ''; desenhar(); });
        cx.appendChild(el);
      });
      marcas.push(new maplibregl.Marker({ element: cx, anchor: 'bottom', offset: [0, doImovel ? -26 : -7] }).setLngLat(lista[0].pos).addTo(mapa));
    });
  }
  function htmlDoQuadro(anuncios, seg, e) {
    var conta = function (tipo, noMapa) { return anuncios.filter(function (a) { return a.tipo === tipo && (!noMapa || a.pos); }).length; };
    var linha = function (tipo, nome) {
      var total = conta(tipo), no = conta(tipo, true);
      if (!total) return '';
      return '<button type="button" class="ent-cam ' + tipo + '" data-cam="' + tipo + '" aria-pressed="' + (vista[tipo] && no > 0) + '"' + (no ? '' : ' disabled') + '><i></i><span>' + nome + '</span><b>' + (no === total ? total : no + ' de ' + total) + '</b></button>';
    };
    var fora = anuncios.filter(function (a) { return !a.pos; }).length, total = anuncios.length;
    var h = '<p class="ent-t">O que o estudo achou em volta</p>' + linha('venda', 'Anúncios de venda') + linha('aluguel', 'Anúncios de aluguel');
    if (seg) h += '<div class="ent-seg"' + (seg.nivel ? ' style="--cor:' + NIVEL_SEG[seg.nivel][1] + '"' : '') + '><i></i><span>Segurança</span><b>' + (seg.nivel ? NIVEL_SEG[seg.nivel][0] : 'sem nota') + '</b></div>';
    var notas = [];
    if (total) notas.push(fora === total ? 'Os anúncios achados não trazem rua que esteja neste pedaço do mapa.' : 'Cada etiqueta é um anúncio, na rua que ele informa. O ponto na rua é aproximado.' + (fora ? ' ' + f.plural(fora, 'anúncio ficou', 'anúncios ficaram') + ' fora: sem rua, ou de rua longe daqui.' : ''));
    if (seg && seg.nivel) notas.push((aberto && aberto.pz <= 2 ? 'Círculo: 500 m em volta, na cor da segurança' : 'Segurança do entorno, pelo estudo') + ' (nota ' + f.num(seg.n) + ' de 20).');
    var sel = anuncios.filter(function (a) { return a.k === escolhido && a.pos && vista[a.tipo]; })[0];
    if (sel) return h + htmlDoAnuncio(sel);                     // com um anúncio tocado, ele toma o lugar das notas: o quadro não cresce por cima do mapa
    return h + (notas.length ? '<small>' + notas.join(' ') + '</small>' : '');
  }
  /* Desenha (ou tira) o entorno do imóvel aberto. Espera o mapa parar: é aí que as ruas em volta já estão carregadas. */
  function desenhar() {
    var im = aberto, mapa = E && E.mapa;
    if (!im || !mapa || E.aberto !== im || !window.maplibregl) return limpar();
    if (window.innerWidth <= 900) return limpar();                                 // em tela estreita a ficha cobre o mapa: nada a desenhar
    var e = Nuvem && Nuvem.estudoPronto ? Nuvem.estudoPronto(im.i) : null;
    if (!e || !e.venda || typeof e.venda !== 'object') return limpar();          // sem a linha inteira do estudo, nada a desenhar
    if (!mapa.isStyleLoaded() || mapa.isMoving()) { clearTimeout(relogio); relogio = setTimeout(desenhar, 500); return; }
    var dono = im.i + '|' + (e.id || '') + '|' + im.lo + ',' + im.la;
    if (achados.de !== dono) { achados = { de: dono, pos: {} }; escolhido = ''; }
    var lista = anunciosDe(e, 'venda', 'venda').concat(anunciosDe(e, 'aluguel', 'aluguel')), ruaDoImovel = ruaDe(im.e);
    var falta = lista.some(function (a) { return a.rua && !(ruaDoImovel && a.rua.nome === ruaDoImovel.nome) && !achados.pos[a.rua.nome]; });     // só lê as ruas do mapa enquanto houver rua sem lugar
    var naTela = function (p) { var t = mapa.project(p); return [t.x, t.y]; };
    var palco = d.getElementById('palco'), ficha = d.getElementById('ficha'), livre = palco ? palco.clientWidth - (ficha ? ficha.offsetWidth : 0) : 0;
    // o pedaço do mapa à vista: sem a faixa dos botões de cima e sem a parte debaixo da ficha; de fora ficam o canto do quadro e o dos botões de zoom
    var alt = palco ? palco.clientHeight : 0;
    var janela = palco ? { x0: 6, x1: livre - 6, y0: 56, y1: alt - 30, fora: [{ x0: 0, x1: 248, y0: alt - 290, y1: alt }, { x0: livre - 66, x1: livre, y0: alt - 132, y1: alt }] } : null;
    var anuncios = posicionar(im, lista, falta ? ruasDoMapa() : new Map(), achados.pos, naTela, janela), seg = segurancaDe(e);
    if (!anuncios.length && !seg) return limpar();
    var chave = dono + '|' + anuncios.map(function (a) { return a.pos ? a.pos.join(',') : '-'; }).join(';') + '|' + vista.venda + vista.aluguel + '|' + escolhido;
    if (chave === ultimo) return;
    ultimo = chave;
    desenharMarcas(mapa, anuncios);
    try {
      camadaDaSeguranca(mapa);
      var roda = circulo(im.lo, im.la, 500);                 // só com o imóvel achado na rua: com o ponto no meio do bairro, o círculo enganaria
      roda.properties.cor = seg && seg.nivel ? NIVEL_SEG[seg.nivel][1] : '#86868b';
      mapa.getSource('entorno-seg').setData(seg && seg.nivel && im.pz <= 2 ? roda : { type: 'FeatureCollection', features: [] });
    } catch (x) { /* sem a camada, ficam as etiquetas e o quadro */ }
    if (!quadro) {
      quadro = d.createElement('div');
      quadro.className = 'entorno'; quadro.id = 'entorno';
      (d.getElementById('palco') || d.body).appendChild(quadro);
      quadro.addEventListener('click', function (ev) {
        var b = ev.target.closest && ev.target.closest('[data-cam]');
        if (!b || b.disabled) return;
        vista[b.getAttribute('data-cam')] = !vista[b.getAttribute('data-cam')];
        desenhar();
      });
    }
    quadro.innerHTML = htmlDoQuadro(anuncios, seg, e);
    quadro.hidden = !!(palco && livre < 300);                                         // o quadro só aparece se sobra mapa ao lado da ficha
    if (window.Radar.anotar) Radar.anotar('entorno: ' + anuncios.filter(function (a) { return a.pos; }).length + ' de ' + anuncios.length + ' anúncios no mapa');
  }
  function agendar(im) {
    aberto = im || null;
    clearTimeout(relogio);
    if (!aberto) return limpar();
    relogio = setTimeout(desenhar, 1200);          // o mapa leva perto de um segundo para chegar ao imóvel
  }

  Radar.quando(function (api) {
    I = api.i; E = I.E; f = I.fmt;
    d.addEventListener('radar-ficha', function (ev) {
      var im = (ev.detail || {}).im || null;
      if (im !== aberto) { limpar(); agendar(im); } else if (im) { clearTimeout(relogio); relogio = setTimeout(desenhar, 600); }
    });
    if (Nuvem && Nuvem.aoMudarEstudo) Nuvem.aoMudarEstudo(function (id) { if (aberto && id !== null && (id === '*' || String(id) === String(aberto.i))) { clearTimeout(relogio); relogio = setTimeout(desenhar, 600); } });
    // as ruas chegam aos poucos: quando o mapa para de se mexer, confere de novo (só refaz se algo mudou)
    var ligou = false, ligar = function () {
      if (ligou || !E.mapa) return;
      ligou = true;
      E.mapa.on('idle', function () { if (aberto) { clearTimeout(relogio); relogio = setTimeout(desenhar, 250); } });
    };
    ligar();
    if (!ligou) { var espera = setInterval(function () { ligar(); if (ligou) clearInterval(espera); }, 1500); }
    if (E.aberto) agendar(E.aberto);
  });
  window.Entorno = { ruaDe: ruaDe, posicionar: posicionar, estado: function () { return { pilhas: marcas.length, aberto: aberto ? aberto.i : null }; } };
})();
