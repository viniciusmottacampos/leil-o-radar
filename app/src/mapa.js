/* Mapa do Radar: pacotes do mapa-base, estilo em preto e cinza do design system e camadas dos imóveis.
   O verde marca oportunidade e busca; o branco marca o que está escolhido. */
var Mapa = (function () {
  'use strict';

  var COR = {
    mar: '#000000', terra: '#1d1d1f', mata: '#202022', parque: '#232325', urbano: '#262628',
    industria: '#242426', areia: '#2c2c2e', rocha: '#202022', lago: '#0a0a0b', rio: '#0a0a0b',
    rua: '#3a3a3c', avenida: '#515154', expressa: '#6e6e73', trilho: '#3a3a3c', predio: '#2c2c2e',
    divisa: '#6e6e73', divisaMun: '#48484a', grade: '#151516',
    rotCidade: '#f5f5f7', rotVila: '#c7c7cc', rotBairro: '#a1a1a6', rotRua: '#86868b', rotAgua: '#636366',
    claro: '#d2d2d7', farol: '#b3f302', escolhido: '#ffffff', apagado: '#636366', painel: '#1d1d1f', tinta: '#f5f5f7'
  };

  /* ---------- pacotes do mapa-base
     Cada pacote é um JSON com os quadrados vetoriais de uma área ("z/x/y" -> gzip em base64),
     baixado inteiro quando a área aparece. As letras do mapa vêm do mesmo jeito, um JSON por fonte. */
  var temGzip = typeof DecompressionStream === 'function';

  function bytesDe(b64) {
    var bin = atob(b64), n = bin.length, u = new Uint8Array(n);
    for (var i = 0; i < n; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function abrirGzip(bytes) {
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  function baixarJson(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + ': ' + r.status);
      return r.json();
    });
  }

  var Pacotes = {
    indice: null, abertos: new Map(), baixando: 0, aoMudar: null,

    nivel: function (z) {
      var ns = this.indice.niveis;
      for (var i = 0; i < ns.length; i++) if (z >= ns[i].zmin && z <= ns[i].zmax) return ns[i];
      return null;
    },
    abrir: function (nome) {
      var self = this, p = this.abertos.get(nome);
      if (p) return p;
      self.baixando++; self.avisar();
      p = baixarJson('mapa/' + nome).then(function (doc) { return doc.quadrados || {}; });
      p.then(function () { self.baixando--; self.avisar(); },
             function () { self.baixando--; self.abertos.delete(nome); self.avisar(); });
      this.abertos.set(nome, p);
      return p;
    },
    avisar: function () { if (this.aoMudar) this.aoMudar(this.baixando); },
    pegar: function (z, x, y) {
      var n = temGzip ? this.nivel(z) : null;
      if (!n) return Promise.resolve(null);
      var d = z - n.zchave;
      var chave = n.zchave ? n.zchave + '/' + (x >> d) + '/' + (y >> d) : '0/0/0';
      var pacote = n.pacotes[chave];
      if (!pacote) return Promise.resolve(null);
      return this.abrir(pacote[0]).then(function (quadrados) {
        var b64 = quadrados[z + '/' + x + '/' + y];
        return b64 ? abrirGzip(bytesDe(b64)) : null;
      });
    }
  };

  var Letras = {
    abertas: new Map(),
    pegar: function (fonte, faixa) {
      var p = this.abertas.get(fonte);
      if (!p) {
        p = baixarJson('fonts/' + encodeURIComponent(fonte) + '.json')
          .then(function (doc) { return doc.faixas || {}; }, function () { return {}; });
        this.abertas.set(fonte, p);
      }
      // faixa que não acompanha a página: devolve vazio, e o mapa segue sem aquelas letras
      return p.then(function (faixas) { return faixas[faixa] ? bytesDe(faixas[faixa]).buffer : new ArrayBuffer(0); });
    }
  };

  function faltou(url) {
    // Com cara de "404", o mapa usa o quadrado de cima sem acusar erro.
    if (maplibregl.AJAXError) return new maplibregl.AJAXError(404, 'Not Found', url, new Blob());
    var e = new Error('sem quadrado'); e.status = 404; return e;
  }

  function registrarProtocolo(indice, aoMudar) {
    Pacotes.indice = indice;
    Pacotes.aoMudar = aoMudar;
    maplibregl.addProtocol('radar', function (params) {
      var m = /^radar:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
      if (!m) return Promise.reject(faltou(params.url));
      return Pacotes.pegar(+m[1], +m[2], +m[3]).then(function (dados) {
        if (!dados) throw faltou(params.url);
        return { data: dados };
      });
    });
    maplibregl.addProtocol('radarletras', function (params) {
      var m = /^radarletras:\/\/([^\/]+)\/([\d-]+)/.exec(params.url);
      if (!m) return Promise.resolve({ data: new ArrayBuffer(0) });
      return Letras.pegar(decodeURIComponent(m[1]), m[2]).then(function (dados) { return { data: dados }; });
    });
    return temGzip;
  }

  /* ---------- estilo */
  function porZoom() {
    var a = ['interpolate', ['linear'], ['zoom']];
    for (var i = 0; i < arguments.length; i++) a.push(arguments[i]);
    return a;
  }
  var NOTA_COR = ['interpolate', ['linear'], ['get', 'nota'], 30, COR.apagado, 70, COR.claro, 85, COR.farol];
  // Quando o nome de uma cidade cai em cima de um grupo de imóveis, ele tenta ficar abaixo, acima ou ao lado.
  var DESVIOS = ['center', [0, 0], 'top', [0, 2.1], 'bottom', [0, -2.1], 'left', [2.3, 0], 'right', [-2.3, 0]];

  function estilo(dentroDe) {
    var noEstado = dentroDe ? ['within', dentroDe] : true;
    var poligono = ['==', ['geometry-type'], 'Polygon'];
    var linha = ['==', ['geometry-type'], 'LineString'];
    var ponto = ['==', ['geometry-type'], 'Point'];
    var base = function (id, tipo, camada, extra) {
      var o = { id: id, type: tipo, source: 'base', 'source-layer': camada };
      for (var k in extra) o[k] = extra[k];
      return o;
    };
    var rotulo = function (fonte, tamanho, cor) {
      return {
        layout: { 'text-field': ['get', 'name'], 'text-font': [fonte], 'text-size': tamanho, 'text-max-width': 7, 'text-padding': 6 },
        paint: { 'text-color': cor, 'text-halo-color': COR.mar, 'text-halo-width': 1.4 }
      };
    };
    var camadas = [
      { id: 'fundo', type: 'background', paint: { 'background-color': COR.mar } },
      base('terra', 'fill', 'earth', { filter: poligono, paint: { 'fill-color': COR.terra } }),
      base('cobertura', 'fill', 'landcover', { maxzoom: 8, paint: {
        'fill-color': ['match', ['get', 'kind'], 'forest', COR.mata, 'urban_area', COR.urbano, COR.terra], 'fill-opacity': 0.8 } }),
      base('uso', 'fill', 'landuse', { paint: { 'fill-color': ['match', ['get', 'kind'],
        ['wood', 'forest', 'national_park', 'nature_reserve', 'protected_area', 'scrub', 'wetland'], COR.mata,
        ['park', 'grass', 'garden', 'golf_course', 'recreation_ground', 'pitch', 'playground', 'meadow', 'cemetery', 'grassland'], COR.parque,
        ['residential', 'commercial', 'pedestrian', 'hospital', 'school', 'university', 'college'], COR.urbano,
        ['industrial', 'railway', 'military', 'aerodrome', 'airfield', 'naval_base'], COR.industria,
        'beach', COR.areia,
        'bare_rock', COR.rocha,
        'rgba(0,0,0,0)'] } }),
      { id: 'cidade-cor', type: 'fill', source: 'malha', filter: ['==', ['get', 't'], 'm'], maxzoom: 10.5,
        paint: { 'fill-color': COR.tinta,
          'fill-opacity': porZoom(6, ['*', 0.14, ['coalesce', ['feature-state', 'peso'], 0]], 9, ['*', 0.09, ['coalesce', ['feature-state', 'peso'], 0]], 10.5, 0) } },
      { id: 'fora', type: 'fill', source: 'malha', filter: ['==', ['get', 't'], 'x'], maxzoom: 9.6,
        paint: { 'fill-color': COR.mar, 'fill-opacity': porZoom(6, 0.6, 8.2, 0.6, 9.6, 0) } },
      base('agua', 'fill', 'water', { filter: ['all', poligono, ['!=', ['get', 'kind'], 'swimming_pool']],
        paint: { 'fill-color': ['match', ['get', 'kind'], 'ocean', COR.mar, COR.lago] } }),
      base('rios', 'line', 'water', { filter: linha, minzoom: 9,
        paint: { 'line-color': COR.rio, 'line-width': porZoom(9, 0.5, 14, 1.6) } }),
      { id: 'grade', type: 'line', source: 'grade', maxzoom: 11,
        paint: { 'line-color': COR.grade, 'line-width': 0.7, 'line-opacity': porZoom(6, 0.9, 10, 0.5, 11, 0) } },
      base('predios', 'fill', 'buildings', { minzoom: 13,
        paint: { 'fill-color': COR.predio, 'fill-opacity': porZoom(13, 0, 14, 0.75) } }),
      base('pistas', 'line', 'roads', { filter: ['==', ['get', 'kind'], 'aeroway'], minzoom: 10,
        paint: { 'line-color': COR.rua, 'line-width': porZoom(10, 1, 14, 8) } }),
      base('via-caminho', 'line', 'roads', { filter: ['==', ['get', 'kind'], 'path'], minzoom: 14,
        paint: { 'line-color': COR.rua, 'line-width': 0.8, 'line-dasharray': [2, 2] } }),
      base('via-menor', 'line', 'roads', { filter: ['in', ['get', 'kind'], ['literal', ['minor_road', 'other']]], minzoom: 12,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COR.rua, 'line-width': porZoom(12, 0.4, 14, 1.3, 17, 7) } }),
      base('via-maior', 'line', 'roads', { filter: ['==', ['get', 'kind'], 'major_road'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COR.avenida, 'line-opacity': ['case', ['has', 'is_tunnel'], 0.45, 1],
                 'line-width': porZoom(7, 0.3, 10, 0.8, 14, 2.6, 17, 11) } }),
      base('via-expressa', 'line', 'roads', { filter: ['==', ['get', 'kind'], 'highway'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': COR.expressa, 'line-opacity': ['case', ['has', 'is_tunnel'], 0.45, 1],
                 'line-width': porZoom(5, 0.5, 10, 1.4, 14, 3.4, 17, 13) } }),
      base('trilhos', 'line', 'roads', { filter: ['==', ['get', 'kind'], 'rail'], minzoom: 10,
        paint: { 'line-color': COR.trilho, 'line-width': porZoom(10, 0.5, 14, 1.2), 'line-dasharray': [3, 2] } }),
      base('balsas', 'line', 'roads', { filter: ['==', ['get', 'kind'], 'ferry'], minzoom: 9,
        paint: { 'line-color': COR.rotAgua, 'line-width': 0.8, 'line-dasharray': [1, 3] } }),
      base('divisa-mun', 'line', 'boundaries', { filter: ['==', ['get', 'kind_detail'], 8], minzoom: 9.5,
        paint: { 'line-color': COR.divisaMun, 'line-width': 1, 'line-dasharray': [2, 2], 'line-opacity': porZoom(9.5, 0, 10.5, 1) } }),
      { id: 'cidade-linha', type: 'line', source: 'malha', filter: ['==', ['get', 't'], 'm'], maxzoom: 10.5,
        paint: { 'line-color': COR.divisaMun, 'line-width': 0.8, 'line-opacity': porZoom(9.5, 0.9, 10.5, 0) } },
      { id: 'cidade-realce', type: 'line', source: 'malha', filter: ['==', ['get', 't'], 'm'], maxzoom: 10.5,
        paint: { 'line-color': COR.tinta, 'line-width': 1.6,
                 'line-opacity': ['case', ['boolean', ['feature-state', 'realce'], false], 0.9, 0] } },
      base('divisa-uf', 'line', 'boundaries', { filter: ['==', ['get', 'kind_detail'], 4],
        paint: { 'line-color': COR.divisa, 'line-width': porZoom(6, 0.8, 12, 1.6), 'line-dasharray': [4, 2] } }),
      { id: 'estado-brilho', type: 'line', source: 'malha', filter: ['==', ['get', 't'], 'e'], maxzoom: 9.6,
        paint: { 'line-color': COR.farol, 'line-width': 7, 'line-blur': 7, 'line-opacity': porZoom(6, 0.26, 8.2, 0.2, 9.6, 0) } },

      base('rot-agua', 'symbol', 'water', (function () {
        var r = rotulo('noto-regular', porZoom(7, 10.5, 13, 13), COR.rotAgua);
        r.filter = ['all', ponto, ['has', 'name']];
        r.layout['text-letter-spacing'] = 0.12;
        return r;
      })()),
      base('rot-rua', 'symbol', 'roads', (function () {
        var r = rotulo('noto-regular', porZoom(13.5, 10, 17, 13), COR.rotRua);
        r.minzoom = 13.5;
        r.filter = ['all', ['has', 'name'], ['in', ['get', 'kind'], ['literal', ['highway', 'major_road', 'minor_road']]]];
        r.layout['symbol-placement'] = 'line';
        r.layout['text-max-width'] = 30;
        r.layout['symbol-spacing'] = 380;
        r.paint['text-halo-color'] = COR.terra;
        return r;
      })()),
      base('rot-bairro', 'symbol', 'places', (function () {
        var r = rotulo('noto-regular', porZoom(11, 10.5, 15, 13.5), COR.rotBairro);
        r.minzoom = 11;
        r.filter = ['all', ['in', ['get', 'kind'], ['literal', ['neighbourhood', 'macrohood']]], ['<=', ['get', 'min_zoom'], ['+', ['zoom'], 0.5]], noEstado];
        r.layout['symbol-sort-key'] = ['get', 'sort_key'];
        return r;
      })()),
      base('rot-vila', 'symbol', 'places', (function () {
        var r = rotulo('noto-regular', porZoom(8, 10.5, 13, 14), COR.rotVila);
        r.filter = ['all', ['==', ['get', 'kind'], 'locality'], ['!=', ['get', 'kind_detail'], 'city'],
                    ['!=', ['get', 'kind_detail'], 'isolated_dwelling'], ['<=', ['get', 'min_zoom'], ['+', ['zoom'], 0.5]], noEstado];
        r.layout['symbol-sort-key'] = ['get', 'sort_key'];
        r.layout['text-variable-anchor-offset'] = DESVIOS;
        return r;
      })()),
      base('rot-cidade-fora', 'symbol', 'places', (function () {
        // cidades dos estados vizinhos: ficam, mas apagadas
        var r = rotulo('noto-regular', porZoom(6, 10, 12, 13), '#515154');
        r.filter = ['all', ['==', ['get', 'kind'], 'locality'], ['==', ['get', 'kind_detail'], 'city'], ['<=', ['get', 'min_zoom'], ['+', ['zoom'], 0.5]],
                    dentroDe ? ['!', ['within', dentroDe]] : false];
        r.layout['symbol-sort-key'] = ['get', 'sort_key'];
        return r;
      })()),
      base('rot-cidade', 'symbol', 'places', (function () {
        var r = rotulo('noto-medium', porZoom(6, ['case', ['>=', ['get', 'population_rank'], 12], 14, 11], 12, ['case', ['>=', ['get', 'population_rank'], 12], 20, 15]), COR.rotCidade);
        r.filter = ['all', ['==', ['get', 'kind'], 'locality'], ['==', ['get', 'kind_detail'], 'city'], ['<=', ['get', 'min_zoom'], ['+', ['zoom'], 0.5]], noEstado];
        r.layout['symbol-sort-key'] = ['get', 'sort_key'];
        r.layout['text-variable-anchor-offset'] = DESVIOS;
        return r;
      })())
    ];

    return {
      version: 8,
      glyphs: 'radarletras://{fontstack}/{range}',
      sources: {
        base: { type: 'vector', tiles: ['radar://{z}/{x}/{y}'], minzoom: 0, maxzoom: 14 },
        malha: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'cod' },
        grade: { type: 'geojson', data: grade() }
      },
      layers: camadas
    };
  }

  /* Linhas de meio em meio grau, como numa carta. */
  function grade() {
    var linhas = [], v;
    for (v = -46; v <= -40; v += 0.5) linhas.push([[v, -24.5], [v, -20]]);
    for (v = -24.5; v <= -20; v += 0.5) linhas.push([[-46, v], [-40, v]]);
    return { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: linhas } };
  }

  /* ---------- camadas dos imóveis, do raio e da seleção */
  function camadasDosImoveis(mapa, forte) {
    var vazio = { type: 'FeatureCollection', features: [] };
    var raioGrupo = ['interpolate', ['linear'], ['ln', ['get', 'n']], 0, 10, 3, 15, 6, 23, 9, 33];
    var ehGrupo = ['has', 'point_count'], ehPonto = ['!', ['has', 'point_count']];
    var varios = ['>', ['get', 'n'], 1], aprox = ['==', ['get', 'aprox'], 1];
    // Aro do grupo: sem nenhuma oportunidade forte, vai do cinza escuro ao claro pela melhor nota;
    // com fortes, puxa para o verde conforme a parte que elas ocupam do grupo.
    var corGrupo = ['case', ['==', ['get', 'fortes'], 0],
      ['interpolate', ['linear'], ['get', 'nota'], 30, COR.apagado, 70, COR.claro],
      ['interpolate', ['linear'], ['/', ['get', 'fortes'], ['get', 'n']], 0, COR.claro, 0.2, COR.farol]];

    mapa.addSource('raio', { type: 'geojson', data: vazio });
    mapa.addLayer({ id: 'raio-fundo', type: 'fill', source: 'raio', paint: { 'fill-color': COR.farol, 'fill-opacity': 0.07 } });
    mapa.addLayer({ id: 'raio-linha', type: 'line', source: 'raio', paint: { 'line-color': COR.farol, 'line-width': 1.6, 'line-dasharray': [3, 2] } });

    mapa.addSource('imoveis', {
      type: 'geojson', data: vazio, cluster: true, clusterMaxZoom: 12, clusterRadius: 46,
      clusterProperties: { n: ['+', ['get', 'n']], fortes: ['+', ['get', 'fortes']], nota: ['max', ['get', 'nota']] }
    });
    mapa.addLayer({ id: 'grupo-brilho', type: 'circle', source: 'imoveis', filter: ['all', ehGrupo, ['>', ['get', 'fortes'], 0]],
      paint: { 'circle-color': COR.farol, 'circle-blur': 1, 'circle-opacity': 0.4,
        'circle-radius': ['+', raioGrupo, ['interpolate', ['linear'], ['ln', ['+', 1, ['get', 'fortes']]], 0, 7, 7, 24]] } });
    mapa.addLayer({ id: 'grupo', type: 'circle', source: 'imoveis', filter: ehGrupo,
      paint: { 'circle-color': COR.painel, 'circle-opacity': 0.94, 'circle-radius': raioGrupo,
        'circle-stroke-width': 2, 'circle-stroke-color': corGrupo } });
    mapa.addLayer({ id: 'grupo-n', type: 'symbol', source: 'imoveis', filter: ehGrupo,
      layout: { 'text-field': ['number-format', ['get', 'n'], { locale: 'pt-BR', 'max-fraction-digits': 0 }],
        'text-font': ['noto-medium'], 'text-size': ['interpolate', ['linear'], ['ln', ['get', 'n']], 0, 10.5, 9, 13.5],
        'text-allow-overlap': true, 'text-padding': 12 },   // a folga tira os nomes do mapa de baixo do grupo
      paint: { 'text-color': COR.tinta } });

    mapa.addLayer({ id: 'ponto-brilho', type: 'circle', source: 'imoveis', filter: ['all', ehPonto, ['>=', ['get', 'nota'], forte]],
      paint: { 'circle-color': COR.farol, 'circle-blur': 1, 'circle-opacity': 0.5, 'circle-radius': porZoom(8, 10, 14, 18) } });
    mapa.addLayer({ id: 'ponto', type: 'circle', source: 'imoveis', filter: ehPonto,
      paint: {
        'circle-color': NOTA_COR,
        'circle-opacity': ['case', aprox, 0.16, 1],
        'circle-radius': porZoom(7, ['case', varios, 5, 3.6], 13, ['case', varios, 10, 6], 16, ['case', varios, 13, 8.5]),
        'circle-stroke-width': ['case', aprox, 1.8, 1.4],
        'circle-stroke-color': ['case', aprox, NOTA_COR, COR.mar]
      } });
    mapa.addLayer({ id: 'ponto-n', type: 'symbol', source: 'imoveis', minzoom: 12.5, filter: ['all', ehPonto, varios],
      layout: { 'text-field': ['to-string', ['get', 'n']], 'text-font': ['noto-medium'], 'text-size': 10.5,
        'text-allow-overlap': true, 'text-ignore-placement': true },
      paint: { 'text-color': ['case', aprox, COR.tinta, COR.mar] } });

    mapa.addSource('realce', { type: 'geojson', data: vazio });
    mapa.addLayer({ id: 'realce', type: 'circle', source: 'realce',
      paint: { 'circle-radius': 13, 'circle-opacity': 0, 'circle-stroke-width': 1.5, 'circle-stroke-color': COR.tinta } });
    mapa.addSource('escolhido', { type: 'geojson', data: vazio });
    mapa.addLayer({ id: 'escolhido', type: 'circle', source: 'escolhido',
      paint: { 'circle-radius': porZoom(8, 12, 15, 18), 'circle-opacity': 0, 'circle-stroke-width': 2.6, 'circle-stroke-color': COR.escolhido } });
  }

  function pontoGeo(lo, la) {
    return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lo, la] } }] };
  }

  function circuloGeo(lo, la, km) {
    var anel = [], n = 96, dLat = km / 110.574, dLon = km / (111.320 * Math.cos(la * Math.PI / 180));
    for (var i = 0; i <= n; i++) {
      var a = i / n * 2 * Math.PI;
      anel.push([lo + dLon * Math.cos(a), la + dLat * Math.sin(a)]);
    }
    return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [anel] } }] };
  }

  function distKm(la1, lo1, la2, lo2) {
    var r = Math.PI / 180, dLa = (la2 - la1) * r, dLo = (lo2 - lo1) * r;
    var a = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  /* ---------- varredura do radar (um giro, só quando algo novo aparece) */
  function varrer(tela, cx, cy, raio, cor) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var ctx = tela.getContext('2d');
    if (!ctx || !ctx.createConicGradient) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = tela.clientWidth, h = tela.clientHeight;
    tela.width = Math.round(w * dpr); tela.height = Math.round(h * dpr);
    var inicio = performance.now(), duracao = 1500;
    if (tela._quadro) cancelAnimationFrame(tela._quadro);
    function quadro(agora) {
      var t = Math.min(1, (agora - inicio) / duracao);
      var ang = -Math.PI / 2 + t * 2 * Math.PI;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (t < 1) {
        var some = t > 0.8 ? (1 - t) / 0.2 : 1;
        ctx.save();
        ctx.beginPath(); ctx.arc(cx, cy, raio, 0, 2 * Math.PI); ctx.clip();
        var g = ctx.createConicGradient(ang, cx, cy);
        g.addColorStop(0, 'rgba(' + cor + ',0)');
        g.addColorStop(0.82, 'rgba(' + cor + ',0)');
        g.addColorStop(1, 'rgba(' + cor + ',' + (0.34 * some) + ')');
        ctx.fillStyle = g;
        ctx.fillRect(cx - raio, cy - raio, raio * 2, raio * 2);
        ctx.restore();
        ctx.strokeStyle = 'rgba(' + cor + ',' + (0.75 * some) + ')';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + raio * Math.cos(ang), cy + raio * Math.sin(ang)); ctx.stroke();
        tela._quadro = requestAnimationFrame(quadro);
      } else {
        tela._quadro = null;
      }
    }
    tela._quadro = requestAnimationFrame(quadro);
  }

  return {
    COR: COR, Pacotes: Pacotes, registrarProtocolo: registrarProtocolo, estilo: estilo,
    camadasDosImoveis: camadasDosImoveis, pontoGeo: pontoGeo, circuloGeo: circuloGeo, distKm: distKm, varrer: varrer
  };
})();
