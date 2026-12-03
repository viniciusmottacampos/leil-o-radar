/* Cena 3D do Radar: o país e o estado com os imóveis, os arredores de verdade de um endereço e a maquete do imóvel
   (prédio com o apartamento, casa ou terreno), que se monta, abre no andar e explode peça por peça.
   O estado, os pontos, as ruas, o mar, a praia e os prédios vizinhos vêm dos dados. As maquetes são modelos ilustrativos. */
var Cena = (function () {
  'use strict';

  var RAD = Math.PI / 180, DOIS_PI = Math.PI * 2;
  var LON_C = -42.925, LAT_C = -22.075, KX_C = Math.cos(LAT_C * RAD) * 111320, KZ = 110574;
  var LARGURA_ESTADO = 440e3, ESPESSURA = 9e3;
  // o Brasil inteiro, para a abertura: centro e tamanho na mesma medida (metros a partir do centro do RJ)
  var LON_BR = -54.4, LAT_BR = -14.25, LARGURA_BR = 4.05e6, ALTURA_BR = 4.32e6, RAIO_VARRE = 2.7e6;
  var VERDE = 0xb3f302;

  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function sm(t) { t = c01(t); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sai(t) { t = 1 - c01(t); return 1 - t * t * t; }
  function janela(p, a, b, m) { return sm((p - a + m) / (2 * m)) * (1 - sm((p - b + m) / (2 * m))); }
  function angulo(a, b, t) { var d = ((b - a + Math.PI) % DOIS_PI + DOIS_PI) % DOIS_PI - Math.PI; return a + d * t; }
  function norm(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /* ---------- roteiro da história: a ordem das cenas e o trecho da rolagem (0 a 1) de cada uma.
     A página usa os mesmos trechos para os textos. O terceiro número é o peso (a duração) da cena. */
  var CENAS = [
    ['abertura', 'Início', 1], ['brasil', 'O Brasil', 1], ['mapa', 'O estado', 1], ['endereco', 'O endereço', 1.25],
    ['arredores', 'Os arredores', 1], ['metro', 'O metro quadrado', 1], ['aluguel', 'O aluguel', 1],
    ['predio', 'O prédio', 1.25], ['andar', 'O andar', 1], ['apartamento', 'O apartamento', 1], ['conta', 'A conta', 0.8],
    ['lance', 'Lance', 1], ['itbi', 'ITBI', 1], ['custas', 'Custas', 1], ['reforma', 'Reforma', 1], ['iptu', 'IPTU e condomínio', 1], ['teto', 'Teto do lance', 1],
    ['nota', 'A nota', 1], ['todos', 'Todos os imóveis', 1]
  ];
  var ROTEIRO = {}, ORDEM = [];
  (function () {
    var folga = 0.36, total = -folga, x = 0;
    CENAS.forEach(function (c) { total += c[2] + folga; });
    CENAS.forEach(function (c, i) {
      ROTEIRO[c[0]] = [i === 0 ? 0 : x / total, i === CENAS.length - 1 ? 1.5 : (x + c[2]) / total];
      ORDEM.push({ id: c[0], nome: c[1] });
      x += c[2] + folga;
    });
  })();
  /* Um ponto da rolagem dentro de uma cena: f = 0 no começo, 1 no fim (pode passar um pouco para os dois lados). */
  function P(id, f) { var r = ROTEIRO[id], b = Math.min(1, r[1]); return r[0] + (b - r[0]) * f; }
  var PECA_DA_CENA = { lance: 'piso', itbi: 'porta', custas: 'placa', reforma: 'paredes', iptu: 'predio', teto: 'teto' };
  var MONTA = [P('predio', -0.42), P('predio', 0.62)], ABRE = [P('andar', -0.06), P('andar', 0.46)], SOME = [P('apartamento', -0.34), P('apartamento', 0.1)];
  var EXPLODE = [P('conta', -0.12), P('conta', 0.86)], JUNTA = [P('nota', -0.36), P('nota', 0.22)];

  /* ---------- leitor de quadrados vetoriais (MVT): nome, tipo, altura e geometria das camadas pedidas */
  function Leitor(b) { this.b = b; this.p = 0; }
  Leitor.prototype.varint = function () {
    var r = 0, m = 1, b;
    do { b = this.b[this.p++]; r += (b & 127) * m; m *= 128; } while (b & 128);
    return r;
  };
  Leitor.prototype.pular = function (tipo) {
    if (tipo === 0) this.varint();
    else if (tipo === 1) this.p += 8;
    else if (tipo === 2) this.p += this.varint();
    else if (tipo === 5) this.p += 4;
    else throw new Error('quadrado do mapa em formato desconhecido');
  };
  var UTF8 = typeof TextDecoder === 'function' ? new TextDecoder('utf-8') : null;
  function texto(b, i, f) { return UTF8 ? UTF8.decode(b.subarray(i, f)) : ''; }

  function lerValor(b, i, fim) {
    var L = new Leitor(b), v = null, n;
    L.p = i;
    while (L.p < fim) {
      var t = L.varint(), campo = Math.floor(t / 8), tipo = t & 7;
      if (campo === 1 && tipo === 2) { n = L.varint(); v = texto(b, L.p, L.p + n); L.p += n; }
      else if (campo === 2 && tipo === 5) { v = new DataView(b.buffer, b.byteOffset + L.p, 4).getFloat32(0, true); L.p += 4; }
      else if (campo === 3 && tipo === 1) { v = new DataView(b.buffer, b.byteOffset + L.p, 8).getFloat64(0, true); L.p += 8; }
      else if ((campo === 4 || campo === 5) && tipo === 0) v = L.varint();
      else if (campo === 6 && tipo === 0) { n = L.varint(); v = n % 2 ? -(n + 1) / 2 : n / 2; }
      else L.pular(tipo);        // booleanos não interessam aqui
    }
    return v;
  }

  function lerCamada(b, i, fim, quero) {
    var L = new Leitor(b), nome = '', chaves = [], valores = [], feicoes = [], extensao = 4096, t, campo, tipo, n;
    L.p = i;
    while (L.p < fim) {
      t = L.varint(); campo = Math.floor(t / 8); tipo = t & 7;
      if (campo === 1 && tipo === 2) { n = L.varint(); nome = texto(b, L.p, L.p + n); L.p += n; if (!quero[nome]) return null; }
      else if (campo === 2 && tipo === 2) { n = L.varint(); feicoes.push(L.p, L.p + n); L.p += n; }
      else if (campo === 3 && tipo === 2) { n = L.varint(); chaves.push(texto(b, L.p, L.p + n)); L.p += n; }
      else if (campo === 4 && tipo === 2) { n = L.varint(); valores.push(lerValor(b, L.p, L.p + n)); L.p += n; }
      else if (campo === 5 && tipo === 0) extensao = L.varint();
      else L.pular(tipo);
    }
    if (!quero[nome]) return null;
    var lista = [];
    for (var k = 0; k < feicoes.length; k += 2) {
      var ff = feicoes[k + 1], tags = null, geoI = 0, geoF = 0, gtipo = 0;
      L.p = feicoes[k];
      while (L.p < ff) {
        t = L.varint(); campo = Math.floor(t / 8); tipo = t & 7;
        if (campo === 2 && tipo === 2) { n = L.varint(); tags = [L.p, L.p + n]; L.p += n; }
        else if (campo === 3 && tipo === 0) gtipo = L.varint();
        else if (campo === 4 && tipo === 2) { n = L.varint(); geoI = L.p; geoF = L.p + n; L.p += n; }
        else L.pular(tipo);
      }
      var kind = '', nomeF = '', altura = 0;
      if (tags) {
        L.p = tags[0];
        while (L.p < tags[1]) {
          var ch = chaves[L.varint()], vl = valores[L.varint()];
          if (ch === 'kind') kind = vl; else if (ch === 'name') nomeF = vl; else if (ch === 'height') altura = +vl || 0;
        }
      }
      var partes = [], atual = null, x = 0, y = 0;
      L.p = geoI;
      while (L.p < geoF) {
        var cmd = L.varint(), id = cmd & 7, cont = cmd >> 3;
        if (id === 7) { if (atual) atual.push(atual[0], atual[1]); continue; }
        for (var c = 0; c < cont; c++) {
          var dx = L.varint(), dy = L.varint();
          x += (dx >>> 1) ^ -(dx & 1); y += (dy >>> 1) ^ -(dy & 1);
          if (id === 1) { atual = [x, y]; partes.push(atual); } else if (atual) atual.push(x, y);
        }
      }
      lista.push({ tipo: gtipo, kind: String(kind || ''), nome: String(nomeF || ''), altura: altura, partes: partes });
    }
    return { nome: nome, extensao: extensao, feicoes: lista };
  }

  function lerQuadrado(bytes, quero) {
    var L = new Leitor(bytes), saida = {};
    while (L.p < bytes.length) {
      var t = L.varint(), campo = Math.floor(t / 8), tipo = t & 7;
      if (campo === 3 && tipo === 2) {
        var n = L.varint(), fim = L.p + n, c = lerCamada(bytes, L.p, fim, quero);
        if (c) saida[c.nome] = c;
        L.p = fim;
      } else L.pular(tipo);
    }
    return saida;
  }
  var CAMADAS = { roads: 1, water: 1, landuse: 1, buildings: 1, places: 1 };

  /* Quais quadrados do nível 14 cobrem o entorno de um ponto. */
  function quadradosEmVolta(lo, la, metros) {
    var n = 16384, r = la * RAD;
    var fx = (lo + 180) / 360 * n, fy = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
    var m = metros / (40075016 * Math.cos(r) / n), lista = [], x, y;
    for (x = Math.floor(fx - m); x <= Math.floor(fx + m); x++) for (y = Math.floor(fy - m); y <= Math.floor(fy + m); y++) lista.push({ z: 14, x: x, y: y });
    return lista;
  }

  /* O que os quadrados trazem, em metros a partir do imóvel (x para leste, z para sul):
     ruas, águas, áreas (praia, verde, píer), prédios mapeados e nomes de lugares. */
  var VERDES = { park: 1, garden: 1, forest: 1, wood: 1, scrub: 1, grass: 1, grassland: 1, recreation_ground: 1, cemetery: 1, pitch: 1, playground: 1, nature_reserve: 1, national_park: 1, protected_area: 1, golf_course: 1, meadow: 1 };
  function entorno(im, quadrados) {
    var n = 16384, k0 = Math.cos(im.la * RAD) * 111320, vias = [], aguas = [], areas = [], predios = [], lugares = [], visto = {};
    quadrados.forEach(function (q) {
      if (!q || !q.dados) return;
      var local = function (ext) {
        return function (px, py) {
          var lon = (q.x + px / ext) / n * 360 - 180, yy = (q.y + py / ext) / n;
          var e = Math.exp(Math.PI * (1 - 2 * yy)), lat = Math.atan((e - 1 / e) / 2) / RAD;
          return [(lon - im.lo) * k0, -(lat - im.la) * KZ];
        };
      };
      var poligonos = function (camada, classe, destino) {
        if (!camada) return;
        var m = local(camada.extensao), i, j, p;
        for (i = 0; i < camada.feicoes.length; i++) {
          var f = camada.feicoes[i], tipo = f.tipo === 3 ? classe(f) : '';
          if (!tipo) continue;
          var poli = null;
          for (j = 0; j < f.partes.length; j++) {
            var bruto = f.partes[j], area = 0, pts = [];
            for (p = 0; p < bruto.length - 2; p += 2) {
              area += bruto[p] * bruto[p + 3] - bruto[p + 2] * bruto[p + 1];
              var w = m(bruto[p], bruto[p + 1]); pts.push(w[0], w[1]);
            }
            if (pts.length < 6) continue;
            if (area > 0 || !poli) { poli = { tipo: tipo, fora: pts, furos: [], altura: f.altura, nome: f.nome }; destino.push(poli); } else poli.furos.push(pts);
          }
        }
      };
      var ruas = q.dados.roads, f, i, j, m, p, pts;
      if (ruas) {
        m = local(ruas.extensao);
        for (i = 0; i < ruas.feicoes.length; i++) {
          f = ruas.feicoes[i];
          var classe = f.kind === 'highway' || f.kind === 'major_road' ? 1 : f.kind === 'minor_road' || f.kind === 'other' ? 0 : f.kind === 'path' ? 2 : -1;
          if (classe < 0 || f.tipo !== 2) continue;
          for (j = 0; j < f.partes.length; j++) {
            pts = [];
            for (p = 0; p < f.partes[j].length; p += 2) { var v = m(f.partes[j][p], f.partes[j][p + 1]); pts.push(v[0], v[1]); }
            vias.push({ classe: classe, expressa: f.kind === 'highway', nome: f.nome, pts: pts });
          }
        }
      }
      poligonos(q.dados.water, function () { return 'agua'; }, aguas);
      poligonos(q.dados.landuse, function (g) { return g.kind === 'beach' ? 'praia' : g.kind === 'pier' ? 'pier' : VERDES[g.kind] ? 'verde' : ''; }, areas);
      poligonos(q.dados.buildings, function () { return 'predio'; }, predios);
      var lg = q.dados.places;
      if (lg) {
        m = local(lg.extensao);
        lg.feicoes.forEach(function (g) {
          if (g.tipo !== 1 || !g.nome || !g.partes.length || visto[g.nome]) return;
          var w = m(g.partes[0][0], g.partes[0][1]);
          visto[g.nome] = 1;
          lugares.push({ nome: g.nome, tipo: g.kind, x: w[0], z: w[1] });
        });
      }
    });
    return { vias: vias, aguas: aguas, areas: areas, predios: predios, lugares: lugares };
  }

  /* A menor distância do imóvel (a origem) até um conjunto de polígonos, e o ponto mais próximo. */
  function maisPerto(polis) {
    var melhor = null;
    polis.forEach(function (a) {
      [a.fora].concat(a.furos).forEach(function (pts) {
        for (var k = 0; k < pts.length; k += 2) {
          var ax = pts[k], az = pts[k + 1], bx = pts[(k + 2) % pts.length], bz = pts[(k + 3) % pts.length];
          var dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9, u = c01(-(ax * dx + az * dz) / L2);
          var qx = ax + u * dx, qz = az + u * dz, dist = Math.sqrt(qx * qx + qz * qz);
          if (!melhor || dist < melhor.d) melhor = { d: dist, x: qx, z: qz };
        }
      });
    });
    return melhor;
  }

  /* De qual andar é a unidade, pelo número (301 é o terceiro, 1101 o décimo primeiro). Zero quando não dá para saber. */
  function andarDe(endereco) {
    var m = /\b(?:apto|ap|apt|apartamento|sl|sala)\.?\s*(\d{1,4})\b/i.exec(String(endereco || ''));
    if (!m) return { andar: 0, numero: '' };
    var n = +m[1], andar = n >= 100 ? Math.floor(n / 100) : n >= 10 ? Math.floor(n / 10) : 0;
    return { andar: Math.min(andar, 40), numero: m[1] };
  }

  /* A maquete que representa um imóvel da lista. Tudo o que vem daqui é dado do anúncio; a forma é ilustrativa. */
  function maqueteDe(im) {
    var numeroDaRua = (/, n\.\s*(\d+)/i.exec(im.e || '') || [])[1] || '';
    if (im.g === 1) return { tipo: 'casa', numero: numeroDaRua === '0' ? '' : numeroDaRua };
    if (im.g === 2) return { tipo: 'terreno', area: im.ar || 0 };
    var a = andarDe(im.e), comercial = im.g === 3;
    var andar = a.andar || 1;
    return {
      tipo: 'apto', comercial: comercial, andar: andar, andarSabido: a.andar > 0, andares: Math.min(24, Math.max(andar + 4, comercial ? 6 : 8)),
      quartos: comercial ? 0 : im.q || 0, area: im.ar || 0, numero: a.numero || (comercial ? numeroDaRua : '')
    };
  }

  /* ---------- a cena */
  function criar(THREE, tela, op) {
    op = op || {};
    var renderer = new THREE.WebGLRenderer({ canvas: tela, antialias: true, alpha: false, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 1);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    var cena = new THREE.Scene();
    cena.fog = new THREE.Fog(0x000000, 1e9, 2e9);
    var camera = new THREE.PerspectiveCamera(30, 1, 1, 1e7);
    var mapa = new THREE.Group(), estado = new THREE.Group(), bairro = new THREE.Group(), marcas = new THREE.Group(), obra = new THREE.Group(), efeitos = new THREE.Group();
    mapa.add(estado); mapa.add(bairro); mapa.add(marcas); cena.add(mapa); cena.add(obra); cena.add(efeitos);
    mapa.position.y = -0.3;
    obra.visible = false;

    function cor(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
    var verdeLin = cor(VERDE), brancoLin = cor(0xf5f5f7), pretoLin = new THREE.Color(0, 0, 0), ZERO = new THREE.Vector3();

    cena.add(new THREE.HemisphereLight(0xffffff, 0x60606a, 0.54));
    var sol = new THREE.DirectionalLight(0xffffff, 0.72);
    sol.position.set(31, 47, 27); sol.target.position.set(0, 8, 0);
    sol.castShadow = true;
    sol.shadow.mapSize.set(op.leve ? 1024 : 2048, op.leve ? 1024 : 2048);
    sol.shadow.camera.left = -46; sol.shadow.camera.right = 46; sol.shadow.camera.top = 52; sol.shadow.camera.bottom = -40;
    sol.shadow.camera.near = 1; sol.shadow.camera.far = 200;
    sol.shadow.bias = -0.0006; sol.shadow.normalBias = 0.05; sol.shadow.radius = 3;
    cena.add(sol); cena.add(sol.target);
    var contra = new THREE.DirectionalLight(0xffffff, 0.18);
    contra.position.set(-22, 12, -17);
    cena.add(contra);

    /* ----- estado: placa, contornos, pontos e varredura */
    var matTopo = new THREE.MeshBasicMaterial({ color: cor(0x19191b), toneMapped: false, side: THREE.DoubleSide });
    var matLado = new THREE.MeshBasicMaterial({ color: cor(0x2e2e31), toneMapped: false, side: THREE.DoubleSide });
    var matContorno = new THREE.LineBasicMaterial({ color: cor(0x6e6e73), toneMapped: false, depthTest: false });
    var matMuni = new THREE.LineBasicMaterial({ color: cor(0xffffff), toneMapped: false, depthTest: false, transparent: true, opacity: 0.1 });
    var uPontos = {
      uTam: { value: 3 }, uVarre: { value: 0 }, uVarreK: { value: 0 }, uAlfa: { value: 1 }, uSo: { value: 0 }, uHalo: { value: 0 },
      uOutros: { value: 1 }, uCV: { value: new THREE.Vector2(0, 0) }
    };
    var uBrilho = { uTam: uPontos.uTam, uVarre: uPontos.uVarre, uVarreK: uPontos.uVarreK, uAlfa: uPontos.uAlfa, uSo: uPontos.uSo, uHalo: { value: 1 },
      uOutros: uPontos.uOutros, uCV: uPontos.uCV };
    var VS_PONTO = [
      'attribute float aK; attribute float aVis; attribute float aFora;',
      'uniform float uTam; uniform float uVarre; uniform float uVarreK; uniform float uHalo; uniform vec2 uCV;',
      'varying float vK; varying float vL; varying float vF;',
      'void main() {',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '  float dif = mod(uVarre - atan(position.z - uCV.y, position.x - uCV.x), 6.2831853);',
      '  vL = exp(-dif * 2.4) * uVarreK;',
      '  vK = aK; vF = aFora;',
      '  float t = uTam * mix(1.0, 1.5, aK) * (1.0 + vL * 0.7);',
      '  gl_PointSize = aVis * mix(t, t * 3.4, uHalo);',
      '}'].join('\n');
    var FS_PONTO = [
      'uniform float uAlfa; uniform float uSo; uniform float uHalo; uniform float uOutros;',
      'varying float vK; varying float vL; varying float vF;',
      'void main() {',
      '  float d = length(gl_PointCoord - 0.5);',
      '  float disco = smoothstep(0.5, 0.34, d);',
      '  float halo = smoothstep(0.5, 0.0, d); halo *= halo;',
      '  float forca = max(vK, vL * 0.9);',
      '  vec3 c = mix(vec3(0.56, 0.56, 0.60), vec3(0.702, 0.953, 0.008), forca);',
      '  float a = mix(disco * mix(0.6, 1.0, forca), halo * 0.2 * forca, uHalo);',
      '  a *= uAlfa * mix(1.0, mix(0.2, 1.0, vK), uSo) * mix(1.0, uOutros, vF);',
      '  if (a < 0.004) discard;',
      '  gl_FragColor = vec4(c, a);',
      '}'].join('\n');
    var matPontos = new THREE.ShaderMaterial({ uniforms: uPontos, vertexShader: VS_PONTO, fragmentShader: FS_PONTO, transparent: true, depthTest: false, depthWrite: false });
    var matBrilho = new THREE.ShaderMaterial({ uniforms: uBrilho, vertexShader: VS_PONTO, fragmentShader: FS_PONTO, transparent: true, depthTest: false, depthWrite: false });
    var uVarre = { uK: { value: 0 } };
    var matVarre = new THREE.ShaderMaterial({
      uniforms: uVarre, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: 'attribute float aA; varying float vA; void main() { vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uK; varying float vA; void main() { gl_FragColor = vec4(0.702, 0.953, 0.008, vA * uK); }'
    });
    var placa = null, linhasMuni = null, pontos = null, brilho = null, varre = null, geoPontos = null, locais = [], temEstado = false;
    // o país: uma placa escura por baixo do estado e as divisas dos estados
    var matPais = new THREE.MeshBasicMaterial({ color: cor(0x101012), toneMapped: false, side: THREE.DoubleSide, transparent: true, opacity: 1, depthWrite: false });
    var matUF = new THREE.LineBasicMaterial({ color: cor(0x48484c), toneMapped: false, depthTest: false, transparent: true, opacity: 1 });
    var pais = new THREE.Group(), ufDaHistoria = 'RJ', centroBR = new THREE.Vector3();
    estado.add(pais);

    function xz(lon, lat) { return [(lon - LON_C) * KX_C, -(lat - LAT_C) * KZ]; }

    function definirEstado(malha) {
      if (temEstado) return;
      temEstado = true;
      var formas = [], contorno = [], muni = [], formasBR = [], linhasUF = [];
      malha.forEach(function (f) { if (f.properties.t === 'e' && f.properties.uf) ufDaHistoria = f.properties.uf; });
      malha.forEach(function (f) {
        var t = f.properties.t;
        if (t === 'p' || t === 'u') {
          (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]).forEach(function (poli) {
            var forma = null;
            poli.forEach(function (anel, k) {
              var pts = [], i;
              for (i = 0; i < anel.length - 1; i++) {
                var a = xz(anel[i][0], anel[i][1]), b = xz(anel[i + 1][0], anel[i + 1][1]);
                if (t === 'u') linhasUF.push(a[0], 0, a[1], b[0], 0, b[1]);
                else pts.push(new THREE.Vector2(a[0], -a[1]));
              }
              if (t !== 'p' || pts.length < 3) return;
              if (k === 0) forma = new THREE.Shape(pts); else if (forma) forma.holes.push(new THREE.Path(pts));
            });
            if (forma) formasBR.push(forma);
          });
          return;
        }
        if (t !== 'e' && t !== 'm') return;
        if (t === 'm' && f.properties.uf && f.properties.uf !== ufDaHistoria) return;     // só os municípios do estado da história
        var polis = f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates];
        polis.forEach(function (poli) {
          var forma = null;
          poli.forEach(function (anel, k) {
            var destino = t === 'e' ? contorno : muni, pts = [], i;
            for (i = 0; i < anel.length - 1; i++) {
              var a = xz(anel[i][0], anel[i][1]), b = xz(anel[i + 1][0], anel[i + 1][1]);
              destino.push(a[0], 0, a[1], b[0], 0, b[1]);
              if (t === 'e') pts.push(new THREE.Vector2(a[0], -a[1]));
            }
            if (t !== 'e' || pts.length < 3) return;
            if (k === 0) forma = new THREE.Shape(pts); else if (forma) forma.holes.push(new THREE.Path(pts));
          });
          if (forma) formas.push(forma);
        });
      });
      if (formasBR.length) {
        var gp0 = new THREE.ShapeGeometry(formasBR, 1); gp0.rotateX(-Math.PI / 2);
        var placaBR = new THREE.Mesh(gp0, matPais); placaBR.position.y = -ESPESSURA - 60; placaBR.renderOrder = 0; placaBR.frustumCulled = false; pais.add(placaBR);
      }
      if (linhasUF.length) {
        var gu = new THREE.BufferGeometry(); gu.setAttribute('position', new THREE.Float32BufferAttribute(linhasUF, 3));
        var lu = new THREE.LineSegments(gu, matUF); lu.position.y = -ESPESSURA + 40; lu.renderOrder = 1; lu.frustumCulled = false; pais.add(lu);
      }
      var g = new THREE.ShapeGeometry(formas, 1);
      g.rotateX(-Math.PI / 2);
      placa = new THREE.Mesh(g, matTopo);
      placa.frustumCulled = false;
      estado.add(placa);
      var lados = [], q;
      for (q = 0; q < contorno.length; q += 6) {
        var ax = contorno[q], az = contorno[q + 2], bx = contorno[q + 3], bz = contorno[q + 5];
        lados.push(ax, 0, az, bx, 0, bz, bx, -ESPESSURA, bz, ax, 0, az, bx, -ESPESSURA, bz, ax, -ESPESSURA, az);
      }
      var gl = new THREE.BufferGeometry(); gl.setAttribute('position', new THREE.Float32BufferAttribute(lados, 3));
      var ml = new THREE.Mesh(gl, matLado); ml.frustumCulled = false; estado.add(ml);
      var gc = new THREE.BufferGeometry(); gc.setAttribute('position', new THREE.Float32BufferAttribute(contorno, 3));
      var lc = new THREE.LineSegments(gc, matContorno); lc.renderOrder = 2; lc.frustumCulled = false; estado.add(lc);
      var gm = new THREE.BufferGeometry(); gm.setAttribute('position', new THREE.Float32BufferAttribute(muni, 3));
      linhasMuni = new THREE.LineSegments(gm, matMuni); linhasMuni.renderOrder = 3; linhasMuni.frustumCulled = false; estado.add(linhasMuni);
      // varredura do radar: um setor que gira em volta do centro do país
      var pos = [], alfa = [], fatias = 26, abertura = 0.8, raio = RAIO_VARRE, i;
      for (i = 0; i < fatias; i++) {
        var a0 = -abertura * (i + 1) / fatias, a1 = -abertura * i / fatias;
        pos.push(0, 0, 0, raio * Math.cos(a0), 0, raio * Math.sin(a0), raio * Math.cos(a1), 0, raio * Math.sin(a1));
        var k0 = Math.pow(1 - (i + 1) / fatias, 2) * 0.09, k1 = Math.pow(1 - i / fatias, 2) * 0.09;
        alfa.push((k0 + k1) / 2, k0, k1);
      }
      var gv = new THREE.BufferGeometry();
      gv.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      gv.setAttribute('aA', new THREE.Float32BufferAttribute(alfa, 1));
      varre = new THREE.Mesh(gv, matVarre); varre.renderOrder = 4; varre.frustumCulled = false; estado.add(varre);
      var cbr = xz(LON_BR, LAT_BR);
      varre.position.set(cbr[0], 0, cbr[1]);
      uPontos.uCV.value.set(cbr[0], cbr[1]);
    }

    function definirPontos(imoveis, forte) {
      var n = imoveis.length, pos = new Float32Array(n * 3), k = new Float32Array(n), vis = new Float32Array(n), fora = new Float32Array(n);
      locais = [];
      for (var i = 0; i < n; i++) {
        var im = imoveis[i], p = xz(im.lo, im.la);
        pos[i * 3] = p[0]; pos[i * 3 + 2] = p[1];
        k[i] = im.nota >= forte ? 1 : 0; vis[i] = 1; fora[i] = im.uf && im.uf !== ufDaHistoria ? 1 : 0;
        locais.push(im.loc);
      }
      if (pontos) { estado.remove(pontos); estado.remove(brilho); geoPontos.dispose(); }
      geoPontos = new THREE.BufferGeometry();
      geoPontos.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geoPontos.setAttribute('aK', new THREE.BufferAttribute(k, 1));
      geoPontos.setAttribute('aVis', new THREE.BufferAttribute(vis, 1));
      geoPontos.setAttribute('aFora', new THREE.BufferAttribute(fora, 1));
      brilho = new THREE.Points(geoPontos, matBrilho); brilho.renderOrder = 5; brilho.frustumCulled = false; estado.add(brilho);
      pontos = new THREE.Points(geoPontos, matPontos); pontos.renderOrder = 6; pontos.frustumCulled = false; estado.add(pontos);
      if (alvoLoc) esconderPontosDoAlvo();
    }

    /* ----- os arredores do imóvel: ruas, mar, praia, áreas verdes e prédios mapeados, tudo do mapa de verdade */
    function plano(hex, fator, unidades) {
      return new THREE.MeshBasicMaterial({ color: cor(hex), toneMapped: false, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: fator, polygonOffsetUnits: unidades, side: THREE.DoubleSide });
    }
    var matAgua = plano(0x070709, -1, -150), matVerde = plano(0x1c2219, -1.4, -200), matPraia = plano(0x6a6964, -1.8, -260), matPier = plano(0x48484d, -2, -300);
    var matRua = plano(0x3a3a3d, -2.4, -360), matAvenida = plano(0x5a5a5f, -3, -500);
    var matPredio = new THREE.MeshStandardMaterial({ color: cor(0x4a4a50), roughness: 0.95, metalness: 0, transparent: true, opacity: 0.9 });
    var matPredioPerto = matPredio.clone();
    var matPredioLinha = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16 });
    var matAnel = new THREE.LineBasicMaterial({ color: cor(VERDE), toneMapped: false, transparent: true, opacity: 0, depthTest: false });
    var matFarol = new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0 });
    var matFarolTopo = new THREE.PointsMaterial({ vertexColors: true, size: 5, sizeAttenuation: false, toneMapped: false, transparent: true, opacity: 0, depthTest: false });
    var matPulso = new THREE.MeshBasicMaterial({ color: cor(VERDE), toneMapped: false, transparent: true, opacity: 0, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    var matDisco = new THREE.MeshBasicMaterial({ color: cor(VERDE), toneMapped: false, transparent: true, opacity: 0, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    var matEste = new THREE.LineBasicMaterial({ color: cor(VERDE), toneMapped: false, transparent: true, opacity: 0 });
    var matEsteTopo = new THREE.PointsMaterial({ color: cor(VERDE), size: 9, sizeAttenuation: false, toneMapped: false, transparent: true, opacity: 0, depthTest: false });
    var PLANOS = [matAgua, matVerde, matPraia, matPier, matRua, matAvenida];
    var norte = 0, centro = new THREE.Vector3(), alvoLoc = null, rua = null, pulso = null, anelDeFora = 1000;

    function fita(pos, ax, az, bx, bz, meia) {
      var dx = bx - ax, dz = bz - az, L = Math.sqrt(dx * dx + dz * dz);
      if (L < 0.05) return;
      dx /= L; dz /= L;
      var nx = -dz * meia, nz = dx * meia, ex = dx * meia * 0.6, ez = dz * meia * 0.6;
      ax -= ex; az -= ez; bx += ex; bz += ez;
      pos.push(ax + nx, 0, az + nz, bx + nx, 0, bz + nz, bx - nx, 0, bz - nz, ax + nx, 0, az + nz, bx - nx, 0, bz - nz, ax - nx, 0, az - nz);
    }
    function malhaPlana(pos, material, ordem, grupo) {
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      var m = new THREE.Mesh(g, material);
      m.renderOrder = ordem; m.frustumCulled = false;
      (grupo || bairro).add(m);
      return m;
    }
    function esconderPontosDoAlvo() {
      if (!geoPontos) return;
      var vis = geoPontos.attributes.aVis;
      for (var i = 0; i < locais.length; i++) vis.array[i] = locais[i] === alvoLoc ? 0 : 1;
      vis.needsUpdate = true;
    }
    function esvaziar(grupo) {
      while (grupo.children.length) { var c = grupo.children[0]; grupo.remove(c); if (c.geometry) c.geometry.dispose(); }
    }
    function triangular(lista, perto, destino) {
      lista.forEach(function (a) {
        var dentro = false, k;
        for (k = 0; k < a.fora.length; k += 2) if (a.fora[k] * a.fora[k] + a.fora[k + 1] * a.fora[k + 1] < perto) { dentro = true; break; }
        if (!dentro) return;
        var paraV2 = function (pts) { var r = []; for (var q = 0; q < pts.length; q += 2) r.push(new THREE.Vector2(pts[q], pts[q + 1])); return r; };
        var fora = paraV2(a.fora), furos = a.furos.map(paraV2), todos = fora.concat.apply(fora, furos);
        THREE.ShapeUtils.triangulateShape(fora, furos).forEach(function (t) {
          for (var q = 0; q < 3; q++) destino.push(todos[t[q]].x, 0, todos[t[q]].y);
        });
      });
    }
    function circulo(raio, n) {
      var pos = [];
      for (var i = 0; i < n; i++) { var a = i / n * DOIS_PI; pos.push(Math.cos(a) * raio, 0.6, Math.sin(a) * raio); }
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      var l = new THREE.LineLoop(g, matAnel); l.renderOrder = 7; l.frustumCulled = false;
      return l;
    }

    /* Situa a cena num imóvel. dados: o que veio de entorno(); o: { rua: nome da rua do endereço, vizinhos: [{x, z, forte}], alcance, aneis: [raios] }. */
    function definirImovel(im, dados, o) {
      o = o || {};
      esvaziar(bairro); esvaziar(marcas);
      alvoLoc = im.loc || (im.la + ',' + im.lo);
      esconderPontosDoAlvo();
      var P0 = xz(im.lo, im.la), teta = 0, tx = 0, tz = 0, alcance = o.alcance || 3300, lim2 = alcance * alcance;
      estado.position.set(-P0[0], 0, -P0[1]);
      rua = null;
      if (dados && dados.vias.length) {
        var menor = [], maior = [], melhor = null, daRua = null, querida = norm(o.rua || ''), j;
        dados.vias.forEach(function (v) {
          var meia = v.classe === 1 ? (v.expressa ? 7 : 5.2) : v.classe === 0 ? 3.4 : 1.1, destino = v.classe === 1 ? maior : menor;
          var nome = v.nome ? norm(v.nome) : '', eDaRua = querida.length > 5 && nome.length > 5 && (nome === querida || nome.indexOf(querida) >= 0 || querida.indexOf(nome) >= 0);
          for (j = 0; j < v.pts.length - 2; j += 2) {
            var ax = v.pts[j], az = v.pts[j + 1], bx = v.pts[j + 2], bz = v.pts[j + 3];
            if (Math.min(ax * ax + az * az, bx * bx + bz * bz) > lim2) continue;
            fita(destino, ax, az, bx, bz, meia);
            if (v.classe === 2) continue;
            var dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9, u = c01(-(ax * dx + az * dz) / L2);
            var qx = ax + u * dx, qz = az + u * dz, d = Math.sqrt(qx * qx + qz * qz), cand = { d: d, qx: qx, qz: qz, dx: dx, dz: dz, meia: meia, nome: v.nome };
            if (!melhor || d < melhor.d) melhor = cand;
            if (eDaRua && (!daRua || d < daRua.d)) daRua = cand;
          }
        });
        if (menor.length) malhaPlana(menor, matRua, 3);
        if (maior.length) malhaPlana(maior, matAvenida, 4);
        var pa = [], pv = [], pp = [], pi = [];
        triangular(dados.aguas, lim2 * 1.6, pa);
        triangular(dados.areas.filter(function (a) { return a.tipo === 'verde'; }), lim2, pv);
        triangular(dados.areas.filter(function (a) { return a.tipo === 'praia'; }), lim2 * 1.6, pp);
        triangular(dados.areas.filter(function (a) { return a.tipo === 'pier'; }), lim2 * 1.6, pi);
        if (pa.length) malhaPlana(pa, matAgua, 2);
        if (pv.length) malhaPlana(pv, matVerde, 2);
        if (pp.length) malhaPlana(pp, matPraia, 2);
        if (pi.length) malhaPlana(pi, matPier, 2);
        // prédios que estão no mapa, com a altura que o mapa informa (os que ficariam em cima da maquete saem)
        var blocos = [], blocosPerto = [], perto2 = Math.pow(o.perto || 260, 2);
        (dados.predios || []).forEach(function (b) {
          var cxm = 0, czm = 0, nn = b.fora.length / 2, k;
          for (k = 0; k < b.fora.length; k += 2) { cxm += b.fora[k]; czm += b.fora[k + 1]; }
          cxm /= nn; czm /= nn;
          var dist2 = cxm * cxm + czm * czm, colado = false, livre = o.livre || 36;
          for (k = 0; k < b.fora.length && !colado; k += 2) colado = b.fora[k] * b.fora[k] + b.fora[k + 1] * b.fora[k + 1] < livre * livre;
          if (dist2 > 2100 * 2100 || dist2 < 64 * 64 || colado || nn < 3) return;
          var pts = [];
          for (k = 0; k < b.fora.length; k += 2) pts.push(new THREE.Vector2(b.fora[k], -b.fora[k + 1]));
          var gb = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: Math.max(4, Math.min(140, b.altura || 9)), bevelEnabled: false });
          gb.rotateX(-Math.PI / 2);
          (dist2 < perto2 ? blocosPerto : blocos).push(gb);
        });
        // os de perto viram fantasmas quando a câmera chega: assim nenhum prédio do mapa tapa a maquete
        [[blocos, matPredio], [blocosPerto, matPredioPerto]].forEach(function (par) {
          if (!par[0].length) return;
          var gj = juntar(par[0]), mb = new THREE.Mesh(gj, par[1]);
          par[0].forEach(function (g0) { g0.dispose(); });
          mb.renderOrder = 8; mb.castShadow = false; mb.receiveShadow = false; mb.frustumCulled = false; bairro.add(mb);
          var lb = new THREE.LineSegments(new THREE.EdgesGeometry(gj, 30), matPredioLinha); lb.renderOrder = 8; lb.frustumCulled = false; bairro.add(lb);
        });
        // a frente da maquete fica virada para a rua do endereço; se ela não estiver no mapa, para a rua mais próxima
        var guia = daRua && daRua.d < 260 ? daRua : melhor && melhor.d < 90 ? melhor : null;
        if (guia) {
          var L = Math.sqrt(guia.dx * guia.dx + guia.dz * guia.dz) || 1, ux = guia.dx / L, uz = guia.dz / L;
          teta = Math.atan2(uz, ux);
          var co = Math.cos(teta), se = Math.sin(teta);
          var rz = -guia.qx * se + guia.qz * co;
          if (rz < 0) { teta += Math.PI; co = -co; se = -se; rz = -rz; }
          var rx = guia.qx * co + guia.qz * se;
          var frente = (o.frente || 13.5) + 2.6 + guia.meia;
          if (rz < frente + 24) { tx = -rx; tz = frente - rz; }       // rua encostada: a maquete vai para a beira dela
          rua = { nome: guia.nome || '', x: guia.qx, z: guia.qz, daRua: guia === daRua };
        }
      }
      // faróis dos outros imóveis da lista, anéis de distância e o pulso do radar
      var viz = o.vizinhos || [];
      if (viz.length) {
        var lp = [], lc = [], tp = [], tc = [];
        viz.forEach(function (v) {
          var h = v.forte ? 150 : 84, c = v.forte ? verdeLin : cor(0x9a9aa0);
          lp.push(v.x, 0, v.z, v.x, h, v.z); lc.push(c.r, c.g, c.b, c.r, c.g, c.b);
          tp.push(v.x, h, v.z); tc.push(c.r, c.g, c.b);
        });
        var gl2 = new THREE.BufferGeometry();
        gl2.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); gl2.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
        var linhas = new THREE.LineSegments(gl2, matFarol); linhas.renderOrder = 9; linhas.frustumCulled = false; marcas.add(linhas);
        var gt = new THREE.BufferGeometry();
        gt.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3)); gt.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3));
        var topos = new THREE.Points(gt, matFarolTopo); topos.renderOrder = 9; topos.frustumCulled = false; marcas.add(topos);
      }
      var aneis = o.aneis || [500, 1000];
      anelDeFora = aneis[aneis.length - 1] || 1000;
      aneis.forEach(function (r) { marcas.add(circulo(r, 160)); });
      var gd = new THREE.CircleGeometry(anelDeFora, 120); gd.rotateX(-Math.PI / 2);
      var disco = new THREE.Mesh(gd, matDisco); disco.renderOrder = 5; disco.frustumCulled = false; disco.position.y = 0.4; marcas.add(disco);
      var ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 250, 0], 3));
      var este = new THREE.LineSegments(ge, matEste); este.renderOrder = 9; este.frustumCulled = false; marcas.add(este);
      var gq = new THREE.BufferGeometry(); gq.setAttribute('position', new THREE.Float32BufferAttribute([0, 250, 0], 3));
      var esteTopo = new THREE.Points(gq, matEsteTopo); esteTopo.renderOrder = 9; esteTopo.frustumCulled = false; marcas.add(esteTopo);
      var gp = new THREE.RingGeometry(0.965, 1, 120); gp.rotateX(-Math.PI / 2);
      pulso = new THREE.Mesh(gp, matPulso); pulso.renderOrder = 7; pulso.frustumCulled = false; pulso.position.y = 0.8; marcas.add(pulso);

      mapa.rotation.y = teta;
      mapa.position.set(tx, -0.3, tz);
      mapa.updateMatrixWorld(true);
      norte = teta;
      centro.set(0, 0, 0); estado.localToWorld(centro); centro.y = 0;
      var cbr2 = xz(LON_BR, LAT_BR);
      centroBR.set(cbr2[0], 0, cbr2[1]); estado.localToWorld(centroBR); centroBR.y = 0;
      poses = null;
      return rua;
    }

    /* ----- maquetes: modelos de maquete feitos de blocos, que chegam, se encaixam e se separam */
    var HF = 3.0, TS = 0.24, HC = HF - TS, TE = 0.2, TI = 0.11, CW = 3.4, YT = 3.4, SUBIDA = 13;
    var matLinha = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.26 });
    var matFaixa = new THREE.MeshBasicMaterial({ color: cor(VERDE), toneMapped: false, transparent: true, opacity: 0 });
    var matDigito = new THREE.MeshBasicMaterial({ color: cor(VERDE), toneMapped: false });
    matDigito.userData.fixo = true; matDigito.userData.semLinhas = true;
    var luzJanela = cor(0xeaffb0);
    var maq = null, poses = null;

    function novoMat(hex) {
      var m = new THREE.MeshStandardMaterial({ color: cor(hex), roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      m.userData.base = m.color.clone();
      return m;
    }
    function novoVidro() {
      var m = new THREE.MeshStandardMaterial({ color: cor(0x1d1d1f), roughness: 0.25, metalness: 0.3, transparent: true, opacity: 0.72, emissive: new THREE.Color(0, 0, 0) });
      m.userData.vidro = true;
      return m;
    }
    function caixa(w, h, d, x, y, z) { var g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }
    function juntar(geos) {
      var total = 0, partes = geos.map(function (g) { var n = g.index ? g.toNonIndexed() : g; total += n.attributes.position.count; return n; });
      var pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), o = 0;
      partes.forEach(function (g) { pos.set(g.attributes.position.array, o); nor.set(g.attributes.normal.array, o); o += g.attributes.position.array.length; });
      var r = new THREE.BufferGeometry();
      r.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      r.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      return r;
    }
    /* Parede reta com vãos [início, largura, peitoril, altura]: os que saem do chão (portas) viram recortes, os outros (janelas) viram furos.
       eixo 'x': corre em x de a até b, no plano z = c. eixo 'z': corre em z, no plano x = c. */
    function parede(eixo, a, b, c, y0, h, esp, vaos) {
      var s = new THREE.Shape(), i, v;
      vaos = (vaos || []).slice().sort(function (p, q) { return p[0] - q[0]; });
      s.moveTo(a, 0);
      for (i = 0; i < vaos.length; i++) {
        v = vaos[i];
        if (v[2] > 0.001) continue;
        var topo = Math.min(h - 0.08, v[3]);
        s.lineTo(v[0], 0); s.lineTo(v[0], topo); s.lineTo(v[0] + v[1], topo); s.lineTo(v[0] + v[1], 0);
      }
      s.lineTo(b, 0); s.lineTo(b, h); s.lineTo(a, h); s.lineTo(a, 0);
      for (i = 0; i < vaos.length; i++) {
        v = vaos[i];
        if (v[2] <= 0.001) continue;
        var f = new THREE.Path();
        f.moveTo(v[0], v[2]); f.lineTo(v[0], v[2] + v[3]); f.lineTo(v[0] + v[1], v[2] + v[3]); f.lineTo(v[0] + v[1], v[2]); f.lineTo(v[0], v[2]);
        s.holes.push(f);
      }
      var g = new THREE.ExtrudeGeometry(s, { depth: esp, bevelEnabled: false });
      g.translate(0, y0, -esp / 2);
      if (eixo === 'z') { g.rotateY(-Math.PI / 2); g.translate(c, 0, 0); } else g.translate(0, 0, c);
      return g;
    }
    function esquadria(eixo, c, v, y0, esp, molduras, vidros) {
      var x = v[0], w = v[1], y = y0 + v[2], h = v[3], e = 0.06, prof = Math.min(0.13, esp * 0.7);
      [[w, e, x + w / 2, y + e / 2], [w, e, x + w / 2, y + h - e / 2], [e, h, x + e / 2, y + h / 2], [e, h, x + w - e / 2, y + h / 2], [e * 0.8, h, x + w / 2, y + h / 2]].forEach(function (q) {
        molduras.push(eixo === 'x' ? caixa(q[0], q[1], prof, q[2], q[3], c) : caixa(prof, q[1], q[0], c, q[3], q[2]));
      });
      vidros.push(eixo === 'x' ? caixa(w - 2 * e, h - 2 * e, 0.03, x + w / 2, y + h / 2, c) : caixa(0.03, h - 2 * e, w - 2 * e, c, y + h / 2, x + w / 2));
    }
    /* Números da placa, em sete segmentos. Devolve as caixas, centradas em x = 0. */
    var SEG = { '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg' };
    function digitos(txt, alt, z) {
      var cs = String(txt || '').replace(/\D/g, '').slice(0, 4).split(''), L = alt * 0.52, e = alt * 0.12, vao = alt * 0.22, geos = [];
      var larg = cs.length ? cs.length * L + (cs.length - 1) * vao : 0, x = -larg / 2, H2 = alt / 2;
      cs.forEach(function (ch) {
        var seg = {
          a: [L - e, e, x + L / 2, alt - e / 2], d: [L - e, e, x + L / 2, e / 2], g: [L - e, e, x + L / 2, H2],
          f: [e, H2 - e, x + e / 2, H2 + H2 / 2], b: [e, H2 - e, x + L - e / 2, H2 + H2 / 2], e: [e, H2 - e, x + e / 2, H2 / 2], c: [e, H2 - e, x + L - e / 2, H2 / 2]
        };
        SEG[ch].split('').forEach(function (k) { var q = seg[k]; geos.push(caixa(q[0], q[1], 0.03, q[2], q[3] - alt / 2, z)); });
        x += L + vao;
      });
      return { geos: geos, largura: larg };
    }

    function moldura(w, h) {
      var e = 0.06, z = 0.02;
      return [caixa(w + 2 * e, e, 0.11, 0, h / 2 + e / 2, z), caixa(w + 2 * e, e, 0.11, 0, -h / 2 - e / 2, z), caixa(e, h, 0.11, -w / 2 - e / 2, 0, z), caixa(e, h, 0.11, w / 2 + e / 2, 0, z)];
    }

    function novaMaquete(tipo) {
      return { tipo: tipo, grupo: new THREE.Group(), PECAS: {}, MOVEIS: [], blocos: {}, geos: [], mats: [], M: {}, giro: -1 };
    }
    function peca(Q, id, nome, papel) { return (Q.PECAS[id] = { id: id, nome: nome, papel: papel || '', mats: [], moveis: [], ancora: null, k: 0 }); }
    function bloco(Q, id) {
      var B = { id: id, mat: novoMat(0xececf0), vid: novoVidro(), linhas: new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.26 }), malhas: [], alfa: 1 };
      Q.mats.push(B.mat, B.vid, B.linhas);
      return (Q.blocos[id] = B);
    }
    /* Um "móvel" é um bloco que se desloca inteiro: tem para onde vai na explosão (ex) e de onde chega na montagem (cheg).
       partes: [[geometria ou lista de geometrias, material, arestas já prontas (opcional)], ...] */
    function movel(Q, p, partes, o) {
      o = o || {};
      var grupo = new THREE.Group(), malhas = [], B = o.bloco || null, i;
      for (i = 0; i < partes.length; i++) {
        var g = partes[i][0], mat = partes[i][1];
        if (Array.isArray(g)) { if (!g.length) continue; g = juntar(g); Q.geos.push(g); }
        var vidro = !!mat.userData.vidro, m = new THREE.Mesh(g, mat);
        m.castShadow = !o.semSombra && !vidro; m.receiveShadow = !vidro;
        m.renderOrder = vidro ? 12 : 10;
        m.userData.sombra = m.castShadow;
        grupo.add(m); malhas.push(m);
        if (!vidro && !mat.userData.semLinhas && !o.semLinhas) {
          var ed = partes[i][2];
          if (!ed) { ed = new THREE.EdgesGeometry(g, 28); Q.geos.push(ed); }
          var ls = new THREE.LineSegments(ed, B ? B.linhas : matLinha);
          ls.renderOrder = 11; grupo.add(ls);
        }
        if (p && !vidro && !mat.userData.fixo && p.mats.indexOf(mat) < 0) p.mats.push(mat);
        if (B) B.malhas.push(m);
      }
      Q.grupo.add(grupo);
      var M = {
        p: p, obj: grupo, malhas: malhas, ex: o.ex || ZERO, cheg: o.cheg || ZERO, ini: o.ini || 0, fim: o.fim == null ? 1 : o.fim, atraso: o.atraso || 0,
        base: o.base || [0, 0, 0], cresce: !!o.cresce, bloco: B, tampa: !!o.tampa, escala: o.escala || 0, lado: o.lado || null
      };
      if (p) p.moveis.push(M);
      Q.MOVEIS.push(M);
      return M;
    }

    /* A planta de uma unidade: fundo com os quartos, um corredor, e a frente com sala, banho e cozinha. É ilustrativa:
       do anúncio vêm a área e o número de quartos. */
    function planta(area, q, comercial) {
      var a = Math.max(26, Math.min(230, +area || 62));
      var w = Math.max(5.2, Math.min(13.5, Math.sqrt(a * 0.79))), d = Math.max(6.4, Math.min(17, a / w));
      q = comercial ? 0 : Math.max(0, Math.min(4, q | 0));
      var db = q ? Math.max(3.0, d * 0.37) : 0, corr = q ? 1.15 : 0, df = d - db - corr;
      var uk = Math.max(w - 3.6, w * 0.58), vb = db + corr, vk = vb + Math.min(2.2, Math.max(1.7, df * 0.36));
      return { w: w, d: d, q: q, db: db, corr: corr, df: df, uk: uk, vb: vb, vk: vk, comercial: !!comercial };
    }

    /* ----- o prédio com o apartamento: térreo, andares iguais, o nosso andar em peças e a cobertura */
    function construirApto(o) {
      var Q = novaMaquete('apto'), pl = planta(o.area, o.quartos, o.comercial), w = pl.w, d = pl.d;
      var WT = 2 * w + CW, DT = d, N = Math.max(2, Math.min(26, o.andares | 0)), k = Math.max(1, Math.min(N, o.andar | 0));
      var yk = YT + (k - 1) * HF, alt = YT + N * HF, ux = -WT / 2 + w / 2;
      var V = function (x, y, z) { return new THREE.Vector3(x, y, z); };
      var mat = function (hex) { var m = novoMat(hex); Q.mats.push(m); return m; };

      function unidade(esp, y0, cheia) {
        var x0 = -WT / 2, z0 = -DT / 2, q = pl.q, uk = pl.uk, vb = pl.vb, vk = pl.vk, db = pl.db, bw = q ? w / q : w, up = w - 0.12, i;
        var X = function (u) { return esp ? -x0 - u : x0 + u; }, Z = function (v) { return z0 + v; };
        var R = { externas: [], internas: [], molduras: [], vidros: [], laje: [], sacada: [], guarda: [], tons: [[], [], []], moveis: [], portaV: 0 };
        function pU(ua, ub, v, e, vaos, destino, comEsquadria) {
          var a = Math.min(X(ua), X(ub)), b = Math.max(X(ua), X(ub));
          var vs = (vaos || []).map(function (c) { return [esp ? X(c[0] + c[1]) : X(c[0]), c[1], c[2], c[3]]; });
          destino.push(parede('x', a, b, Z(v), y0, HC, e, vs));
          if (comEsquadria) vs.forEach(function (c) { esquadria('x', Z(v), c, y0, e, R.molduras, R.vidros); });
        }
        function pV(va, vz, u, e, vaos, destino, comEsquadria) {
          var vs = (vaos || []).map(function (c) { return [Z(c[0]), c[1], c[2], c[3]]; });
          destino.push(parede('z', Z(va), Z(vz), X(u), y0, HC, e, vs));
          if (comEsquadria) vs.forEach(function (c) { esquadria('z', X(u), c, y0, e, R.molduras, R.vidros); });
        }
        function cx(u, v, lu, lv, h, y) { return caixa(lu, h, lv, X(u + lu / 2), y0 + (y || 0) + h / 2, Z(v + lv / 2)); }

        // fachadas: fundo (uma janela por quarto), frente (porta da sacada e janela da cozinha) e lateral
        var jF = [], jT = [], jL = [], bd = Math.min(2.6, uk - 1.4);
        if (q) for (i = 0; i < q; i++) { var ww = Math.min(1.5, bw - 1.3); jF.push([i * bw + (bw - ww) / 2, ww, 1.0, 1.25]); }
        else { jF.push([uk / 2 - 0.9, 1.8, 1.0, 1.25]); jF.push([(uk + up) / 2 - 0.3, 0.6, 1.55, 0.6]); }
        jT.push([uk / 2 - bd / 2, bd, 0, 2.2]); jT.push([(uk + up) / 2 - 0.6, 1.2, 1.1, 1.1]);
        jL.push([vb + (d - vb) / 2 - 0.75, 1.5, 1.0, 1.25]);
        if (q) jL.push([db / 2 - 0.6, 1.2, 1.0, 1.25]);
        pU(0, w, TE / 2, TE, jF, R.externas, true);
        pU(0, w, d - TE / 2, TE, jT, R.externas, true);
        pV(TE, d - TE, TE / 2, TE, jL, R.externas, true);
        R.laje.push(cx(0, 0, w, d, TS, -TS));
        var sl = bd + 0.9, su = uk / 2 - sl / 2;
        R.sacada.push(cx(su, d, sl, 1.25, 0.16, -0.2));
        R.guarda.push(cx(su, d + 1.18, sl, 0.07, 1.0, -0.04), cx(su, d, 0.07, 1.18, 1.0, -0.04), cx(su + sl - 0.07, d, 0.07, 1.18, 1.0, -0.04));
        if (!cheia) return R;

        // por dentro: a parede do hall com a porta de entrada, as divisórias, os pisos e os móveis
        var pv = q ? db + 0.12 : vk + 0.3;
        R.portaV = pv;
        pV(TE, d - TE, w - 0.06, 0.12, [[pv, 0.9, 0, 2.1]], R.internas);
        if (q) {
          var vaosA = [];
          for (i = 0; i < q; i++) vaosA.push([(i + 0.5) * bw - 0.42, 0.84, 0, 2.1]);
          pU(TE, up, db, TI, vaosA, R.internas);
          for (i = 1; i < q; i++) pV(TE, db, i * bw, TI, null, R.internas);
          pU(uk, up, vb, TI, [[uk + 0.45, 0.76, 0, 2.1]], R.internas);
          pV(vb, d - TE, uk, TI, [[vk + 0.45, 1.0, 0, 2.1]], R.internas);
        } else pV(TE, d - TE, uk, TI, [[TE + 0.4, 0.76, 0, 2.1], [vk + 0.45, 1.0, 0, 2.1]], R.internas);
        pU(uk, up, vk, TI, null, R.internas);
        var vF = q ? db : TE, vM = vb || TE;
        if (q) R.tons[0].push(cx(TE, TE, up - TE, db - TE, 0.02));
        R.tons[1].push(cx(TE, vF, uk - TE, d - TE - vF, 0.02));
        if (q) R.tons[1].push(cx(uk, db, up - uk, vb - db, 0.02));
        R.tons[2].push(cx(uk, vM, up - uk, d - TE - vM, 0.02));

        var mv = R.moveis, ym = 0.02;
        for (i = 0; i < q; i++) {                      // quartos: cama, cabeceira, travesseiros e armário
          var cl = i === 0 ? 1.45 : 0.95, cu = i * bw + (bw - cl) / 2;
          mv.push(cx(cu, TE + 0.14, cl, 1.95, 0.42, ym), cx(cu - 0.05, TE + 0.04, cl + 0.1, 0.09, 0.95, ym), cx(cu + 0.08, TE + 0.2, cl - 0.16, 0.42, 0.1, ym + 0.42));
          if (bw > 2.7) mv.push(cx(i * bw + (i === 0 ? TE + 0.04 : 0.1), db - 1.85, 0.56, 1.5, 1.95, ym));
        }
        if (pl.comercial) {                              // sala comercial: mesas de trabalho
          var nm = Math.max(1, Math.min(3, Math.floor((d - 2.4) / 2.3)));
          for (i = 0; i < nm; i++) {
            var vm = 1.3 + i * 2.3;
            mv.push(cx(TE + 0.5, vm, 1.5, 0.7, 0.05, ym + 0.7), cx(TE + 0.56, vm + 0.05, 0.06, 0.6, 0.7, ym), cx(TE + 1.88, vm + 0.05, 0.06, 0.6, 0.7, ym), cx(TE + 0.95, vm + 0.85, 0.5, 0.5, 0.46, ym));
            if (uk > 4.6) mv.push(cx(uk - 2.1, vm, 1.5, 0.7, 0.05, ym + 0.7), cx(uk - 2.04, vm + 0.05, 0.06, 0.6, 0.7, ym), cx(uk - 0.72, vm + 0.05, 0.06, 0.6, 0.7, ym), cx(uk - 1.65, vm + 0.85, 0.5, 0.5, 0.46, ym));
          }
        } else {                                         // sala: sofá, tapete, rack e mesa de jantar
          var vs0 = vb + (q ? 0.5 : 2.6);
          mv.push(cx(TE + 0.08, vs0 + 0.5, 0.92, 2.1, 0.42, ym), cx(TE + 0.08, vs0 + 0.5, 0.22, 2.1, 0.8, ym), cx(TE + 1.25, vs0 + 0.35, 1.9, 2.4, 0.025, ym));
          var lr = Math.min(1.6, vk + 0.3 - vs0 - 0.2);
          if (lr > 0.7) mv.push(cx(uk - 0.5, vs0 + 0.2, 0.42, lr, 0.5, ym));
          var mu = Math.max(TE + 1.4, uk - 2.0), mvz = d - TE - 1.75;
          mv.push(cx(mu, mvz, 1.25, 0.8, 0.05, ym + 0.71), cx(mu + 0.56, mvz + 0.34, 0.12, 0.12, 0.71, ym),
            cx(mu + 0.14, mvz - 0.42, 0.36, 0.36, 0.45, ym), cx(mu + 0.75, mvz - 0.42, 0.36, 0.36, 0.45, ym), cx(mu + 0.14, mvz + 0.86, 0.36, 0.36, 0.45, ym), cx(mu + 0.75, mvz + 0.86, 0.36, 0.36, 0.45, ym));
        }
        // cozinha e área de serviço: bancada, geladeira e tanque; banho: vaso, pia e box
        var lb = Math.max(0.8, d - TE - vk - 1.15);
        mv.push(cx(up - 0.62, vk + 0.12, 0.6, lb, 0.9, ym), cx(up - 0.7, d - TE - 0.82, 0.68, 0.68, 1.75, ym), cx(uk + 0.16, d - TE - 0.66, 0.62, 0.56, 0.86, ym));
        mv.push(cx(up - 0.5, vM + 0.25, 0.42, 0.62, 0.42, ym), cx(uk + 1.32, vk - 0.54, 0.56, 0.42, 0.85, ym), cx(up - 0.98, vk - 1.02, 0.9, 0.9, 0.07, ym), cx(up - 1.02, vk - 1.02, 0.03, 0.9, 1.9, ym));
        return R;
      }

      var bBaixo = bloco(Q, 'baixo'), bCima = bloco(Q, 'cima'), bResto = bloco(Q, 'resto');
      var tE = unidade(false, 0, false), tD = unidade(true, 0, false), nucleo = [], nucleoV = [];
      [[DT / 2 - TE / 2, [-0.5, 1.0, 0.9, 1.5]], [-DT / 2 + TE / 2, [-0.4, 0.8, 1.3, 0.8]]].forEach(function (f) {
        nucleo.push(parede('x', -CW / 2, CW / 2, f[0], 0, HC, TE, [f[1]]));
        esquadria('x', f[0], f[1], 0, TE, nucleo, nucleoV);
      });
      var fach = function (R) { return R.externas.concat(R.molduras, R.sacada, R.guarda); };
      var descartaveis = tE.externas.concat(tE.molduras, tE.sacada, tE.guarda, tE.vidros, tE.laje, tD.externas, tD.molduras, tD.sacada, tD.guarda, tD.vidros, tD.laje, nucleo, nucleoV);
      var gTipo = juntar([caixa(WT, TS, DT, 0, -TS / 2, 0)].concat(fach(tE), fach(tD), nucleo)), eTipo = new THREE.EdgesGeometry(gTipo, 28);
      var gTipoV = juntar(tE.vidros.concat(tD.vidros, nucleoV));
      // o andar logo acima do nosso não tem a laje sobre a unidade: essa laje é a peça "teto"
      var gSobre = juntar([caixa(WT - w, TS, DT, w / 2, -TS / 2, 0)].concat(fach(tE), fach(tD), nucleo)), eSobre = new THREE.EdgesGeometry(gSobre, 28);
      // o resto do nosso andar: o núcleo e a unidade vizinha, fechados
      var gResto = juntar([caixa(WT - w, TS, DT, w / 2, -TS / 2, 0), caixa(WT - w, 0.06, DT, w / 2, HC - 0.03, 0), parede('z', -DT / 2 + TE, DT / 2 - TE, -CW / 2 + 0.05, 0, HC, 0.1)].concat(fach(tD), nucleo));
      var gRestoV = juntar(tD.vidros.concat(nucleoV));
      Q.geos.push(gTipo, eTipo, gTipoV, gSobre, eSobre, gResto, gRestoV);
      descartaveis.forEach(function (g0) { g0.dispose(); });

      var chega = V(0, 8, 0), tempo = function (j) { var a = 0.2 + 0.56 * (j - 1) / N; return [a, a + 0.22]; }, j, tm;
      // terreno do condomínio: laje, muro baixo com a entrada, caminho, vagas e árvores
      var pLote = peca(Q, 'lote', 'Terreno', ''), mLote = mat(0xc9c9ce), mMuro = mat(0xdcdce1);
      var LL = WT + 13, LP = DT + 17, zc = 2.5, mL = LL / 2, zf = zc + LP / 2, zt = zc - LP / 2, em = 0.16, hm = 1.15;
      movel(Q, pLote, [[[caixa(LL, 0.25, LP, 0, -0.125, zc)], mLote]], { ini: 0, fim: 0.14, cresce: true });
      var jardim = [caixa(em, hm, LP, -mL + em / 2, hm / 2, zc), caixa(em, hm, LP, mL - em / 2, hm / 2, zc), caixa(LL, hm, em, 0, hm / 2, zt + em / 2),
        caixa(mL - 2.1, hm, em, -(mL + 2.1) / 2, hm / 2, zf - em / 2), caixa(mL - 2.1, hm, em, (mL + 2.1) / 2, hm / 2, zf - em / 2),
        caixa(3.2, 0.03, zf - DT / 2, 0, 0.015, (zf + DT / 2) / 2)];
      for (j = 0; j < 4; j++) jardim.push(caixa(0.1, 0.02, 4.6, mL - 3 - j * 2.6, 0.01, zf - 3.6));
      [[-mL + 3.2, zf - 3.4, 2.3, 4.3], [mL - 3.4, zt + 3.6, 2.0, 4.0], [-mL + 3.0, zt + 3.4, 1.8, 3.6]].forEach(function (a) {
        var copa = new THREE.IcosahedronGeometry(a[2], 1); copa.translate(a[0], a[3], a[1]);
        var tronco = new THREE.CylinderGeometry(0.14, 0.2, a[3] - a[2] * 0.6, 8); tronco.translate(a[0], (a[3] - a[2] * 0.6) / 2, a[1]);
        jardim.push(copa, tronco);
      });
      movel(Q, pLote, [[jardim, mMuro]], { cheg: V(0, -1.6, 0), ini: 0.05, fim: 0.2, cresce: true });

      var pPredio = peca(Q, 'predio', 'Prédio', 'dividas');
      // térreo em pilotis, com a portaria no meio
      var terreo = [], hp = YT - TS;
      for (j = 0; j < 5; j++) {
        var xc = -WT / 2 + 0.7 + j * (WT - 1.4) / 4;
        terreo.push(caixa(0.44, hp, 0.44, xc, hp / 2, DT / 2 - 0.6), caixa(0.44, hp, 0.44, xc, hp / 2, -DT / 2 + 0.6));
      }
      terreo.push(caixa(CW + 2.8, hp, DT - 3.4, 0, hp / 2, -0.2));
      var Mterreo = movel(Q, pPredio, [[terreo, bBaixo.mat], [[caixa(CW + 1.4, hp - 0.5, 0.05, 0, hp / 2, DT / 2 - 1.86)], bBaixo.vid]], { cheg: V(0, 6, 0), ini: 0.1, fim: 0.3, bloco: bBaixo });
      pPredio.ancora = [Mterreo, V(WT / 2, YT + 0.4, DT / 2)];

      for (j = 1; j <= N; j++) {
        tm = tempo(j);
        if (j === k) continue;
        var B = j < k ? bBaixo : bCima, sobre = j === k + 1;
        movel(Q, pPredio, [[sobre ? gSobre : gTipo, B.mat, sobre ? eSobre : eTipo], [gTipoV, B.vid]], { base: [0, YT + (j - 1) * HF, 0], cheg: chega, ini: tm[0], fim: tm[1], bloco: B, tampa: j > k });
      }
      // cobertura: laje, platibanda, caixa d'água e casa de máquinas
      var topo = [caixa(WT, TS, DT, 0, -TS / 2, 0), caixa(WT, 0.95, 0.14, 0, 0.475, DT / 2 - 0.07), caixa(WT, 0.95, 0.14, 0, 0.475, -DT / 2 + 0.07),
        caixa(0.14, 0.95, DT - 0.28, -WT / 2 + 0.07, 0.475, 0), caixa(0.14, 0.95, DT - 0.28, WT / 2 - 0.07, 0.475, 0),
        caixa(4.4, 2.5, 3.0, 0, 1.25, -DT / 2 + 2.6), caixa(CW + 0.8, 2.1, 3.4, 0, 1.05, DT / 2 - 3.1)];
      movel(Q, pPredio, [[topo, bCima.mat]], { base: [0, alt, 0], cheg: chega, ini: 0.8, fim: 1, bloco: bCima, tampa: true });

      // o nosso andar: o resto fechado e a unidade em peças
      tm = tempo(k);
      var tu = { cheg: chega, ini: tm[0], fim: tm[1] };
      movel(Q, pPredio, [[gResto, bResto.mat], [gRestoV, bResto.vid]], { base: [0, yk, 0], cheg: chega, ini: tm[0], fim: tm[1], bloco: bResto });
      var U = unidade(false, yk, true);
      var pPiso = peca(Q, 'piso', 'Piso', 'lance'), mPiso = mat(0xdcdce1), mT0 = mat(0xe7e7ec), mT1 = mat(0xf3f3f6), mT2 = mat(0xd8d9e0);
      var Mpiso = movel(Q, pPiso, [[U.laje.concat(U.sacada), mPiso], [U.tons[0], mT0], [U.tons[1], mT1], [U.tons[2], mT2]], tu);
      pPiso.ancora = [Mpiso, V(-WT / 2 + 0.1, yk - TS / 2, DT / 2 - 0.1)];
      var pMob = peca(Q, 'moveis', 'Móveis', 'desocupacao'), mMob = mat(0xe2e2e7);
      var Mmob = movel(Q, pMob, [[U.moveis, mMob]], { ex: V(0, 2.1, 0), cheg: chega, ini: tm[0] + 0.02, fim: tm[1] + 0.02, atraso: 0.1 });
      pMob.ancora = [Mmob, V(-WT / 2 + 0.5, yk + 0.85, -DT / 2 + pl.vb + 2.2)];
      var pPar = peca(Q, 'paredes', 'Paredes', 'reforma'), mPar = mat(0xececf0), mInt = mat(0xf4f4f7), vU = novoVidro();
      Q.mats.push(vU); Q.vidroDaUnidade = vU;
      var Mpar = movel(Q, pPar, [[U.externas.concat(U.molduras, U.guarda), mPar], [U.internas, mInt], [U.vidros, vU]], { ex: V(0, 4.9, 0), cheg: chega, ini: tm[0] + 0.03, fim: tm[1] + 0.03, atraso: 0.18 });
      pPar.ancora = [Mpar, V(-WT / 2, yk + HC, DT / 2)];
      // a porta de entrada fica na parede do hall; na explosão ela sai para a frente do prédio, com a placa do número por cima
      var pPorta = peca(Q, 'porta', 'Porta', 'itbi'), mPorta = mat(0xdadadf);
      var xp = -CW / 2 - 0.06, zp = -DT / 2 + U.portaV, exP = V(1.0, 1.2, DT / 2 + 2.0 - (zp + 0.45));
      var Mbat = movel(Q, pPorta, [[[caixa(0.16, 2.1, 0.06, xp, yk + 1.05, zp + 0.03), caixa(0.16, 2.1, 0.06, xp, yk + 1.05, zp + 0.87), caixa(0.16, 0.06, 0.9, xp, yk + 2.07, zp + 0.45)], mPorta]],
        { ex: exP, cheg: chega, ini: tm[0] + 0.04, fim: tm[1] + 0.04, atraso: 0.26, semLinhas: true });
      Q.folha = movel(Q, pPorta, [[[caixa(0.045, 2.02, 0.78, 0, 1.01, 0.39), caixa(0.11, 0.05, 0.05, -0.06, 1.0, 0.66)], mPorta]],
        { ex: exP, cheg: chega, ini: tm[0] + 0.04, fim: tm[1] + 0.04, atraso: 0.26, base: [xp, yk + 0.01, zp + 0.06] });
      pPorta.ancora = [Mbat, V(xp, yk + 2.1, zp + 0.45)];
      var dg = digitos(o.numero, 0.5, 0.05), larguraPlaca = Math.max(1.0, dg.largura + 0.5);
      var pPlaca = peca(Q, 'placa', dg.geos.length ? 'Placa do ' + String(o.numero).replace(/\D/g, '').slice(0, 4) : 'Placa', 'custas'), mPlaca = mat(0x2a2a2d), mBorda = mat(0xdadadf);
      mPlaca.userData.fixo = true;
      var partesPlaca = [[[caixa(larguraPlaca, 0.82, 0.07, 0, 0, 0)], mPlaca], [moldura(larguraPlaca, 0.82), mBorda]];
      if (dg.geos.length) partesPlaca.push([dg.geos, matDigito]);
      var Mplaca = movel(Q, pPlaca, partesPlaca, { ex: V(exP.x - 0.3, exP.y + 2.2, exP.z - 1.25), cheg: chega, ini: tm[0] + 0.05, fim: tm[1] + 0.05, atraso: 0.3, base: [xp + 0.2, yk + 1.7, zp + 1.3], escala: 0.28, semSombra: true });
      pPlaca.ancora = [Mplaca, V(larguraPlaca / 2, 0.41, 0)];
      var pTeto = peca(Q, 'teto', 'Teto', 'teto'), mTeto = mat(0xe4e4e9);
      Q.teto = movel(Q, pTeto, [[[caixa(w, TS, d, ux, yk + HC + TS / 2, 0)], mTeto]], { ex: V(0, 9.2, 0), cheg: chega, ini: tm[0] + 0.06, fim: tm[1] + 0.06, atraso: 0 });
      pTeto.ancora = [Q.teto, V(-WT / 2, yk + HF, DT / 2)];
      Q.matTeto = mTeto;
      // faixas que acendem o andar da unidade pelo lado de fora
      var fx = [];
      [yk - TS / 2, yk + HC + TS / 2].forEach(function (y) {
        fx.push(caixa(w + 0.06, TS, 0.06, ux - 0.03, y, DT / 2 + 0.035), caixa(w + 0.06, TS, 0.06, ux - 0.03, y, -DT / 2 - 0.035), caixa(0.06, TS, DT + 0.12, -WT / 2 - 0.035, y, 0));
      });
      var gf = juntar(fx); Q.geos.push(gf);
      Q.faixa = new THREE.Mesh(gf, matFaixa); Q.faixa.renderOrder = 13; Q.grupo.add(Q.faixa);

      Q.M = {
        tipo: 'apto', WT: WT, DT: DT, w: w, d: d, N: N, k: k, yk: yk, alt: alt, ux: ux, frente: zf, quartos: pl.q,
        andarY: yk + HC / 2, ladoX: -WT / 2,
        portaEm: [xp + exP.x, yk + 1.1 + exP.y, zp + 0.45 + exP.z], placaEm: [xp + 0.2 + exP.x - 0.3, yk + 1.7 + exP.y + 2.2, zp + 1.3 + exP.z - 1.25],
        vistas: { imovel: { a: [0, alt * 0.47, 0], d: Math.max(alt * 3.75, WT * 3.5) }, conta: { a: [ux + 1.4, yk + 6.0, 1.5], d: 52 }, peca: { a: [ux, yk + 1.2, 0], d: 34 } }
      };
      return Q;
    }

    /* ----- a casa térrea: lote, fundação, paredes, cômodos, porta com o número e telhado de duas águas */
    function construirCasa(o) {
      var Q = novaMaquete('casa'), W = 8.4, PR = 7.0, H = 2.8, T = 0.18, Y0 = 0.3, INCL = 27 * RAD, CUME = (PR / 2) * Math.tan(INCL), TOPO = Y0 + H + CUME;
      var LOTE_L = 12, LOTE_P = 22;
      var V = function (x, y, z) { return new THREE.Vector3(x, y, z); };
      var mat = function (hex) { var m = novoMat(hex); Q.mats.push(m); return m; };
      var pt = peca(Q, 'lote', 'Terreno', 'dividas'), mLote = mat(0xc9c9ce), mMuro = mat(0xdcdce1);
      var meiaL = LOTE_L / 2, meiaP = LOTE_P / 2, em = 0.14, hm = 0.95;
      var Mlote = movel(Q, pt, [[[caixa(LOTE_L, 0.25, LOTE_P, 0, -0.125, 0)], mLote]], { ini: 0, fim: 0.2, cresce: true });
      var copa = new THREE.IcosahedronGeometry(1.55, 1); copa.translate(3.7, 3.0, -8.0);
      var tronco = new THREE.CylinderGeometry(0.11, 0.15, 1.8, 8); tronco.translate(3.7, 0.9, -8.0);
      movel(Q, pt, [[[
        caixa(em, hm, LOTE_P, -meiaL + em / 2, hm / 2, 0), caixa(em, hm, LOTE_P, meiaL - em / 2, hm / 2, 0), caixa(LOTE_L, hm, em, 0, hm / 2, -meiaP + em / 2),
        caixa(meiaL - 1.9, hm, em, -(meiaL + 1.9) / 2 - 0.3, hm / 2, meiaP - em / 2), caixa(meiaL - 1.3, hm, em, (meiaL + 1.3) / 2 - 0.3, hm / 2, meiaP - em / 2),
        caixa(1.3, 0.03, meiaP - PR / 2, -0.3, 0.015, (meiaP + PR / 2) / 2), copa, tronco
      ], mMuro]], { cheg: V(0, -1.4, 0), ini: 0.06, fim: 0.26, cresce: true });
      pt.ancora = [Mlote, V(-meiaL + 0.6, 0.05, meiaP - 1.2)];

      var xi = W / 2 - T, zi = PR / 2 - T, hd = 2.3, ed = 0.1, yd = Y0 + hd / 2 + 0.04, zd = -0.2, ym = Y0 + 0.04;
      var pf = peca(Q, 'piso', 'Fundação', 'lance'), mFund = mat(0xd8d8dd), mPiso = mat(0xf2f2f5);
      var Mfund = movel(Q, pf, [[[caixa(W + 0.5, Y0, PR + 0.5, 0, Y0 / 2, 0), caixa(1.7, 0.16, 0.9, -0.3, 0.08, PR / 2 + 0.7)], mFund], [[caixa(2 * xi, 0.04, 2 * zi, 0, Y0 + 0.02, 0)], mPiso]],
        { ex: V(0, 1.5, 0), cheg: V(0, 7, 0), ini: 0.14, fim: 0.36, atraso: 0.3 });
      pf.ancora = [Mfund, V(-W / 2 - 0.25, Y0, PR / 2 + 0.25)];
      var pm = peca(Q, 'moveis', 'Móveis', 'desocupacao'), mMob = mat(0xe2e2e7);
      var Mmob = movel(Q, pm, [[[
        caixa(1.4, 0.42, 1.9, -2.7, ym + 0.21, -2.25), caixa(1.4, 0.14, 0.45, -2.7, ym + 0.49, -2.95),
        caixa(1.4, 0.42, 1.9, 0.5, ym + 0.21, -2.25), caixa(1.4, 0.14, 0.45, 0.5, ym + 0.49, -2.95),
        caixa(0.85, 0.42, 2.1, -3.5, ym + 0.21, 1.6), caixa(0.22, 0.78, 2.1, -3.82, ym + 0.39, 1.6),
        caixa(1.25, 0.06, 0.8, -0.9, ym + 0.74, 1.9), caixa(0.12, 0.72, 0.12, -0.9, ym + 0.36, 1.9),
        caixa(0.6, 0.9, 2.3, 3.68, ym + 0.45, 2.05), caixa(0.6, 0.45, 0.45, 3.5, ym + 0.22, -2.9), caixa(0.5, 0.85, 0.4, 2.45, ym + 0.42, -3.0)
      ], mMob]], { ex: V(0, 3.3, 0), cheg: V(0, 9, 0), ini: 0.5, fim: 0.74, atraso: 0.12 });
      pm.ancora = [Mmob, V(-3.82, ym + 0.8, 1.6)];

      var pp = peca(Q, 'paredes', 'Paredes', 'reforma'), mPar = mat(0xececf0), mEsq = mat(0xd4d4d9), mDiv = mat(0xf2f2f5), vC = novoVidro();
      Q.mats.push(vC); Q.vidroDaUnidade = vC;
      var div = function (x0, x1, z) { return caixa(x1 - x0, hd, ed, (x0 + x1) / 2, yd, z); };
      var divZ = function (z0, z1, x) { return caixa(ed, hd, z1 - z0, x, yd, (z0 + z1) / 2); };
      movel(Q, pp, [[[div(-xi, -2.9, zd), div(-2.1, 0.3, zd), div(1.1, 2.5, zd), div(3.2, xi, zd), divZ(-zi, zd, -1.0), divZ(-zi, zd, 2.0), divZ(0.9, zi, 1.3)], mDiv]],
        { ex: V(0, 5.2, 0), cheg: V(0, 9, 0), ini: 0.44, fim: 0.68, atraso: 0.12 });
      var SOBE = 3.2, FORA = 3.4, MAIS = 1.5;
      function empena(larg, furos, cume) {
        var s = new THREE.Shape(), m = larg / 2;
        s.moveTo(-m, 0); s.lineTo(m, 0); s.lineTo(m, H);
        if (cume) s.lineTo(0, H + cume);
        s.lineTo(-m, H); s.lineTo(-m, 0);
        furos.forEach(function (f) {
          var h = new THREE.Path();
          h.moveTo(f[0], f[1]); h.lineTo(f[0], f[1] + f[3]); h.lineTo(f[0] + f[2], f[1] + f[3]); h.lineTo(f[0] + f[2], f[1]); h.lineTo(f[0], f[1]);
          s.holes.push(h);
        });
        return new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: false });
      }
      function quadro(f) {
        var x = f[0], y = f[1], w = f[2], h = f[3], e = 0.07, prof = 0.13, zc = T / 2;
        return {
          moldura: [caixa(w, e, prof, x + w / 2, y + e / 2, zc), caixa(w, e, prof, x + w / 2, y + h - e / 2, zc), caixa(e, h, prof, x + e / 2, y + h / 2, zc),
            caixa(e, h, prof, x + w - e / 2, y + h / 2, zc), caixa(e * 0.8, h, prof * 0.8, x + w / 2, y + h / 2, zc)],
          vidro: caixa(w - 2 * e, h - 2 * e, 0.03, x + w / 2, y + h / 2, zc)
        };
      }
      var LADO = {
        frente: function (g) { g.translate(0, Y0, PR / 2 - T); return g; },
        fundo: function (g) { g.rotateY(Math.PI); g.translate(0, Y0, -PR / 2 + T); return g; },
        direita: function (g) { g.rotateY(Math.PI / 2); g.translate(W / 2 - T, Y0, 0); return g; },
        esquerda: function (g) { g.rotateY(-Math.PI / 2); g.translate(-W / 2 + T, Y0, 0); return g; }
      };
      [
        { n: 'frente', larg: W - 2 * T, cume: 0, dir: [0, 1], furos: [[-0.75, 0, 0.9, 2.1], [-3.5, 0.95, 1.8, 1.15], [2.0, 1.1, 1.3, 1.0]], janelas: [1, 2] },
        { n: 'fundo', larg: W - 2 * T, cume: 0, dir: [0, -1], furos: [[1.9, 0.95, 1.4, 1.15], [-1.2, 0.95, 1.4, 1.15], [-3.4, 1.5, 0.6, 0.6]], janelas: [0, 1, 2] },
        { n: 'esquerda', larg: PR, cume: CUME, dir: [-1, 0], furos: [[0.9, 0.95, 1.6, 1.15]], janelas: [0] },
        { n: 'direita', larg: PR, cume: CUME, dir: [1, 0], furos: [[-2.2, 1.1, 1.0, 1.0]], janelas: [0] }
      ].forEach(function (l, k) {
        var ex = V(l.dir[0] * FORA, SOBE, l.dir[1] * FORA), cheg = V(l.dir[0] * 7, 5, l.dir[1] * 7);
        var Mp = movel(Q, pp, [[[LADO[l.n](empena(l.larg, l.furos, l.cume))], mPar]], { ex: ex, cheg: cheg, ini: 0.26 + k * 0.03, fim: 0.52 + k * 0.03, atraso: 0.1 });
        if (l.n === 'esquerda') pp.ancora = [Mp, V(-W / 2, Y0 + H, PR / 2)];
        var mold = [], vid = [];
        l.janelas.forEach(function (j) { var e = quadro(l.furos[j]); e.moldura.forEach(function (g) { mold.push(LADO[l.n](g)); }); vid.push(LADO[l.n](e.vidro)); });
        movel(Q, pp, [[mold, mEsq], [vid, vC]], { ex: V(l.dir[0] * (FORA + MAIS), SOBE, l.dir[1] * (FORA + MAIS)), cheg: V(l.dir[0] * 5, 0, l.dir[1] * 5), ini: 0.6 + k * 0.02, fim: 0.8 + k * 0.02, atraso: 0.2, semLinhas: true });
      });

      var pd = peca(Q, 'porta', 'Porta', 'itbi'), mPorta = mat(0xdadadf);
      var exP = V(0, SOBE, FORA + 2.0), chegP = V(0, 0, 6), zp = PR / 2 - T / 2, eb = 0.06;
      var Mbat = movel(Q, pd, [[[caixa(eb, 2.1, 0.2, -0.75 + eb / 2, Y0 + 1.05, zp), caixa(eb, 2.1, 0.2, 0.15 - eb / 2, Y0 + 1.05, zp), caixa(0.9, eb, 0.2, -0.3, Y0 + 2.1 - eb / 2, zp)], mPorta]],
        { ex: exP, cheg: chegP, ini: 0.62, fim: 0.84, atraso: 0.22, semLinhas: true });
      Q.folha = movel(Q, pd, [[[caixa(0.78, 2.02, 0.05, 0.39, 1.01, 0), caixa(0.05, 0.05, 0.12, 0.68, 1.0, 0.05)], mPorta]], { ex: exP, cheg: chegP, ini: 0.62, fim: 0.84, atraso: 0.22, base: [-0.69, Y0, zp] });
      pd.ancora = [Mbat, V(0.15, Y0 + 2.1, zp)];
      var dg = digitos(o.numero, 0.5, 0.05), larguraPlaca = Math.max(1.0, dg.largura + 0.5);
      var pn = peca(Q, 'placa', dg.geos.length ? 'Número ' + String(o.numero).replace(/\D/g, '').slice(0, 4) : 'Placa', 'custas'), mPlaca = mat(0x2a2a2d), mBorda = mat(0xdadadf);
      mPlaca.userData.fixo = true;
      var partesPlaca = [[[caixa(larguraPlaca, 0.82, 0.07, 0, 0, 0)], mPlaca], [moldura(larguraPlaca, 0.82), mBorda]];
      if (dg.geos.length) partesPlaca.push([dg.geos, matDigito]);
      var Mplaca = movel(Q, pn, partesPlaca, { ex: V(1.6, SOBE + 2.1, FORA + 2.2), cheg: chegP, ini: 0.64, fim: 0.86, atraso: 0.28, base: [1.05, Y0 + 1.75, PR / 2 + 0.06], escala: 0.3, semSombra: true });
      pn.ancora = [Mplaca, V(larguraPlaca / 2, 0.41, 0)];

      var ptl = peca(Q, 'teto', 'Telhado', 'teto'), mTel = mat(0xe4e4e9);
      var comp = W + 0.9, corrida = (PR / 2 + 0.55) / Math.cos(INCL), esp = 0.14;
      var agua = function (frente) {
        var geos = [caixa(comp, esp, corrida, 0, esp / 2, corrida / 2)];
        for (var i = 0; i < 13; i++) geos.push(caixa(0.07, 0.045, corrida - 0.1, -comp / 2 + 0.35 + i * (comp - 0.7) / 12, esp + 0.022, corrida / 2));
        geos.forEach(function (g) { g.rotateX(INCL); if (!frente) g.rotateY(Math.PI); g.translate(0, TOPO, 0); });
        return geos;
      };
      var Mt = movel(Q, ptl, [[agua(true), mTel]], { ex: V(0, 8.2, 0.5), cheg: V(0, 11, 2), ini: 0.74, fim: 0.97 });
      movel(Q, ptl, [[agua(false), mTel]], { ex: V(0, 8.2, -0.5), cheg: V(0, 11, -2), ini: 0.78, fim: 1.0 });
      movel(Q, ptl, [[[caixa(comp, 0.1, 0.34, 0, TOPO + esp + 0.02, 0)], mTel]], { ex: V(0, 8.7, 0), cheg: V(0, 12, 0), ini: 0.82, fim: 1.0 });
      ptl.ancora = [Mt, V(-comp / 2 + 0.3, TOPO + esp - (corrida * 0.5) * Math.sin(INCL), corrida * 0.5 * Math.cos(INCL))];
      Q.giro = -1; Q.portaDeFrente = true;
      Q.M = { tipo: 'casa', alt: TOPO, frente: meiaP, vistas: { imovel: { a: [0, 2.0, 0], d: 47 }, conta: { a: [0, 6.3, 0], d: 68 }, peca: { a: [0, 2.2, 0], d: 46 } } };
      return Q;
    }

    /* ----- o terreno: a laje do lote, a cerca, o portão e a placa */
    function construirTerreno(o) {
      var Q = novaMaquete('terreno'), a = Math.max(120, Math.min(2400, +o.area || 360));
      var L = Math.sqrt(a / 1.7), PR = a / L, mL = L / 2, mP = PR / 2;
      var V = function (x, y, z) { return new THREE.Vector3(x, y, z); };
      var mat = function (hex) { var m = novoMat(hex); Q.mats.push(m); return m; };
      var pp = peca(Q, 'piso', 'Terreno', 'lance'), mLote = mat(0xc9c9ce);
      var Mp = movel(Q, pp, [[[caixa(L, 0.3, PR, 0, -0.15, 0)], mLote]], { ini: 0, fim: 0.3, cresce: true });
      pp.ancora = [Mp, V(-mL + 0.4, 0, mP - 0.4)];
      var pc = peca(Q, 'lote', 'Cerca', 'dividas'), mCerca = mat(0xdcdce1), cerca = [], i, n;
      var mourao = function (x, z) { cerca.push(caixa(0.14, 1.3, 0.14, x, 0.65, z)); };
      n = Math.max(2, Math.round(L / 3));
      for (i = 0; i <= n; i++) { mourao(-mL + i * L / n, -mP); if (Math.abs(-mL + i * L / n) > 1.9) mourao(-mL + i * L / n, mP); }
      n = Math.max(2, Math.round(PR / 3));
      for (i = 1; i < n; i++) { mourao(-mL, -mP + i * PR / n); mourao(mL, -mP + i * PR / n); }
      [0.45, 0.95].forEach(function (y) {
        cerca.push(caixa(L, 0.05, 0.05, 0, y, -mP), caixa(0.05, 0.05, PR, -mL, y, 0), caixa(0.05, 0.05, PR, mL, y, 0), caixa(mL - 1.9, 0.05, 0.05, -(mL + 1.9) / 2, y, mP), caixa(mL - 1.9, 0.05, 0.05, (mL + 1.9) / 2, y, mP));
      });
      var copa = new THREE.IcosahedronGeometry(1.7, 1); copa.translate(mL * 0.5, 3.2, -mP * 0.55);
      var tronco = new THREE.CylinderGeometry(0.12, 0.17, 2.0, 8); tronco.translate(mL * 0.5, 1.0, -mP * 0.55);
      cerca.push(copa, tronco);
      var Mc = movel(Q, pc, [[cerca, mCerca]], { ex: V(0, 2.6, 0), cheg: V(0, 5, 0), ini: 0.2, fim: 0.6, atraso: 0.1 });
      pc.ancora = [Mc, V(-mL, 1.3, mP)];
      var pg = peca(Q, 'porta', 'Portão', 'itbi'), mPorta = mat(0xdadadf);
      var Mg = movel(Q, pg, [[[caixa(0.16, 2.0, 0.16, -1.8, 1.0, mP), caixa(0.16, 2.0, 0.16, 1.8, 1.0, mP), caixa(3.76, 0.14, 0.16, 0, 2.0, mP)], mPorta]], { ex: V(0, 1.6, 3.4), cheg: V(0, 0, 6), ini: 0.4, fim: 0.8, atraso: 0.2 });
      Q.folha = movel(Q, pg, [[[caixa(3.3, 1.5, 0.06, 1.65, 0.85, 0)], mPorta]], { ex: V(0, 1.6, 3.4), cheg: V(0, 0, 6), ini: 0.4, fim: 0.8, atraso: 0.2, base: [-1.68, 0, mP] });
      pg.ancora = [Mg, V(1.8, 2.0, mP)];
      var pn = peca(Q, 'placa', 'Placa', 'custas'), mPlaca = mat(0x2a2a2d), mBorda = mat(0xdadadf);
      mPlaca.userData.fixo = true;
      var Mn = movel(Q, pn, [[[caixa(1.5, 0.9, 0.07, 0, 0, 0)], mPlaca], [moldura(1.5, 0.9), mBorda], [[caixa(0.9, 0.07, 0.03, -0.1, 0.16, 0.05), caixa(0.6, 0.07, 0.03, -0.25, -0.04, 0.05), caixa(0.75, 0.07, 0.03, -0.18, -0.24, 0.05)], matDigito]],
        { ex: V(1.4, 3.0, 3.6), cheg: V(0, 0, 6), ini: 0.5, fim: 0.9, atraso: 0.28, base: [3.4, 1.6, mP + 0.1], escala: 0.5, semSombra: true });
      pn.ancora = [Mn, V(0.75, 0.45, 0)];
      Q.giro = 1; Q.portaDeFrente = true;
      var raio = Math.max(L, PR);
      Q.M = { tipo: 'terreno', alt: 3, frente: mP, vistas: { imovel: { a: [0, 0.8, 0], d: raio * 2.5 + 16 }, conta: { a: [0, 2.6, 0], d: raio * 2.9 + 20 }, peca: { a: [0, 1, 0], d: raio * 2.4 + 14 } } };
      return Q;
    }

    function descartar(Q) {
      obra.remove(Q.grupo);
      Q.geos.forEach(function (g) { g.dispose(); });
      Q.mats.forEach(function (m) { m.dispose(); });
    }
    /* Troca a maquete. o: o que maqueteDe() devolve. */
    function definirMaquete(o) {
      o = o || { tipo: 'apto', andar: 3, andares: 8, quartos: 2, area: 70 };
      var chave = JSON.stringify(o);
      if (maq && maq.chave === chave) return maq.M;
      if (maq) descartar(maq);
      maq = o.tipo === 'casa' ? construirCasa(o) : o.tipo === 'terreno' ? construirTerreno(o) : construirApto(o);
      maq.chave = chave;
      obra.add(maq.grupo);
      poses = null;
      encher.pronto = false;
      return maq.M;
    }

    /* ----- efeitos dos recursos: o anel da nota, o nível do teto do lance e a faixa que varre o prédio */
    var matAnelNota = new THREE.ShaderMaterial({
      uniforms: { uK: { value: 0 }, uA: { value: 0 }, uCor: { value: new THREE.Vector3(0.702, 0.953, 0.008) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uK; uniform float uA; uniform vec3 uCor; varying vec2 vP; void main() { float a = atan(vP.x, vP.y); if (a < 0.0) a += 6.2831853; if (a > uK * 6.2831853) discard; gl_FragColor = vec4(uCor, uA); }'
    });
    var matAnelFundo = new THREE.MeshBasicMaterial({ color: cor(0xf5f5f7), toneMapped: false, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    var anelNota = null, anelFundo = null, anelRaio = 0;
    function prepararAnel(raio) {
      if (anelNota && Math.abs(anelRaio - raio) < 0.01) return;
      if (anelNota) { efeitos.remove(anelNota); efeitos.remove(anelFundo); anelNota.geometry.dispose(); anelFundo.geometry.dispose(); }
      var g1 = new THREE.RingGeometry(raio, raio + 2.4, 160); g1.rotateX(-Math.PI / 2);
      var g2 = new THREE.RingGeometry(raio + 0.9, raio + 1.5, 160); g2.rotateX(-Math.PI / 2);
      anelNota = new THREE.Mesh(g1, matAnelNota); anelNota.position.y = 0.5; anelNota.renderOrder = 14;
      anelFundo = new THREE.Mesh(g2, matAnelFundo); anelFundo.position.y = 0.45; anelFundo.renderOrder = 13;
      efeitos.add(anelFundo); efeitos.add(anelNota);
      anelRaio = raio;
    }
    var planoDeBaixo = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), planoDeCima = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    var matEnche = new THREE.MeshBasicMaterial({ color: cor(VERDE), toneMapped: false, transparent: true, opacity: 0, depthWrite: false, clippingPlanes: [planoDeBaixo, planoDeCima] });
    var matNivel = new THREE.MeshBasicMaterial({ color: cor(VERDE), toneMapped: false, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    var matNivel2 = new THREE.MeshBasicMaterial({ color: cor(0xf5f5f7), toneMapped: false, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    var encher = { pronto: false, malhas: [] }, niveis = [];
    (function () {
      for (var i = 0; i < 3; i++) {
        var g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
        var m = new THREE.Mesh(g, i === 2 ? matNivel : matNivel2); m.renderOrder = 15; m.visible = false; efeitos.add(m); niveis.push(m);
      }
    })();
    function prepararEnchimento() {
      if (encher.pronto || !maq) return;
      encher.pronto = true;
      encher.malhas = [];
      maq.MOVEIS.forEach(function (M) {
        if (!M.bloco && M.p && M.p.id !== 'piso' && M.p.id !== 'paredes' && M.p.id !== 'teto') return;
        if (M.p && M.p.id === 'lote') return;
        M.malhas.forEach(function (m) {
          if (m.material.userData.vidro) return;
          var c = new THREE.Mesh(m.geometry, matEnche);
          c.renderOrder = 16; c.visible = false; M.obj.add(c); encher.malhas.push(c);
        });
      });
    }

    /* ----- quadro a quadro */
    var AZ = -0.58, largura = 2, altura = 2, tmpV = new THREE.Vector3(), tmpC = new THREE.Color();
    var ultimo = { d: 1e6, p: 0 }, vista = { x: 0, y: 0, w: 2, h: 2 }, cheio = true;

    /* Os quadros-chave da câmera na história. Cada um mira num ponto (a), a uma distância (d), com azimute e elevação. */
    function quadros(D0, DB) {
      var c = centro, b = centroBR, n = norte, M = maq ? maq.M : null, sul = n + Math.PI;
      var alt = M ? M.alt : 12, apto = M && M.tipo === 'apto', ux = apto ? M.ux : 0, yk = apto ? M.yk : 0.3;
      var K = [
        { p: 0, a: [b.x, 0, b.z], d: DB * 1.06, az: n, el: 64 },
        { p: P('brasil', 0.72), a: [b.x, 0, b.z], d: DB, az: n, el: 61 },
        { p: P('mapa', 0.8), a: [c.x, 0, c.z], d: D0, az: n, el: 54 },
        { p: P('endereco', 0.3), a: [0, 0, 0], d: 42e3, az: n, el: 60 },
        { p: P('arredores', 0.05), a: [0, 0, 0], d: 2700, az: sul + 0.4, el: 51 },
        { p: P('arredores', 1), a: [0, 0, 0], d: 2500, az: sul + 0.5, el: 50 },
        { p: P('metro', 0.6), a: [0, 0, 0], d: 2150, az: sul + 0.66, el: 48 },
        { p: P('aluguel', 0.9), a: [0, 0, 0], d: 1750, az: sul + 0.84, el: 46 },
        { p: P('predio', 0.1), a: [0, alt * 0.44, 0], d: alt * 4.5, az: AZ + 0.3, el: 17 },
        { p: P('predio', 1), a: [0, alt * 0.46, 0], d: alt * 3.6, az: AZ, el: 13 }
      ];
      if (apto) K.push(
        { p: P('andar', 0.62), a: [ux * 0.7, yk + 1.5, 0], d: 80, az: AZ - 0.06, el: 33 },
        { p: P('apartamento', 0.5), a: [ux, yk + 0.9, 0], d: 54, az: AZ + 0.1, el: 52 },
        { p: P('conta', 0.95), a: [ux, yk + 4.8, 0], d: 60, az: AZ + 0.2, el: 20 },
        { p: P('lance', 0.5), a: [ux, yk + 2.4, 0], d: 52, az: AZ - 0.12, el: 31 },
        { p: P('itbi', 0.5), a: [M.portaEm[0], M.portaEm[1] + 0.9, M.portaEm[2]], d: 21, az: -1.02, el: 8 },
        { p: P('custas', 0.5), a: [M.placaEm[0], M.placaEm[1] - 1.1, M.placaEm[2]], d: 19, az: -0.42, el: 5 },
        { p: P('reforma', 0.5), a: [ux, yk + 5.6, 0], d: 52, az: AZ + 0.06, el: 23 },
        { p: P('iptu', 0.5), a: [ux * 0.4, yk * 0.62 + 3, 0], d: 96, az: AZ + 0.26, el: 16 },
        { p: P('teto', 0.5), a: [ux, yk + 8.8, 0], d: 54, az: AZ - 0.1, el: 8 }
      );
      K.push(
        { p: P('nota', 0.3), a: [0, alt * 0.47, 0], d: alt * 3.7, az: AZ + 0.04, el: 13 },
        { p: P('nota', 1), a: [0, alt * 0.47, 0], d: alt * 3.9, az: AZ + 0.12, el: 13 },
        { p: P('todos', 0.36), a: [b.x, 0, b.z], d: DB * 1.03, az: n, el: 61 },
        { p: 1.5, a: [b.x, 0, b.z], d: DB * 1.03, az: n, el: 61 }
      );
      return K;
    }
    function pose(p, D0, folga, DB) {
      if (!poses || poses.D0 !== D0 || poses.DB !== DB) { poses = quadros(D0, DB); poses.D0 = D0; poses.DB = DB; }
      var K = poses, i = 0;
      while (i < K.length - 2 && p > K[i + 1].p) i++;
      var a = K[i], b = K[i + 1], t = sm((p - a.p) / (b.p - a.p));
      var da = a.d < 1000 ? a.d * folga : a.d, db = b.d < 1000 ? b.d * folga : b.d;
      var dd = Math.exp(lerp(Math.log(da), Math.log(db), t)), tm = t;
      // num mergulho grande (do país ao estado), o alvo anda junto com a distância: o destino chega cedo ao meio da tela
      if (Math.max(da, db) > 4 * Math.min(da, db)) tm = (da - dd) / (da - db);
      return {
        x: lerp(a.a[0], b.a[0], tm), y: lerp(a.a[1], b.a[1], tm), z: lerp(a.a[2], b.a[2], tm),
        d: dd, az: angulo(a.az, b.az, t), el: lerp(a.el, b.el, t)
      };
    }

    function tamanho(w, h, dpr) {
      largura = Math.max(2, w); altura = Math.max(2, h);
      renderer.setPixelRatio(dpr);
      renderer.setSize(largura, altura, false);
    }

    function aplicarCamera(ps, dx, dy) {
      var ce = Math.cos(ps.el * RAD), W = vista.w, H = vista.h;
      camera.aspect = W / H;
      camera.near = Math.max(0.5, ps.d * 0.02);
      camera.far = ps.d * 60 + 500;
      camera.position.set(ps.x + Math.sin(ps.az) * ce * ps.d, ps.y + Math.sin(ps.el * RAD) * ps.d, ps.z + Math.cos(ps.az) * ce * ps.d);
      camera.lookAt(ps.x, ps.y, ps.z);
      if (dx || dy) camera.setViewOffset(W, H, -dx * W, dy * H, W, H); else camera.clearViewOffset();
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      cena.fog.near = ps.d * 1.5 + 40;
      cena.fog.far = ps.d * 6.5 + 300;
    }

    /* Deixa um bloco do prédio mais ou menos sólido: com alfa baixo ele vira um fantasma de linhas claras. */
    function fantasmar(B, alfa) {
      B.alfa = alfa;
      var solido = alfa > 0.985, g = 1 - alfa, i;
      B.mat.transparent = !solido; B.mat.opacity = solido ? 1 : alfa; B.mat.depthWrite = solido;
      B.vid.opacity = 0.72 * (solido ? 1 : Math.min(1, alfa * 1.6));
      tmpC.copy(pretoLin).lerp(brancoLin, sm(g * 1.5));
      B.linhas.color.copy(tmpC);
      B.linhas.opacity = lerp(0.26, 0.15, g) * Math.min(1, alfa / 0.05);
      for (i = 0; i < B.malhas.length; i++) B.malhas[i].castShadow = B.malhas[i].userData.sombra && alfa > 0.6;
    }

    function pintar(foco, destaque, holofote) {
      // foco: quanto alguma peça está em evidência (0 a 1); destaque: mapa id -> peso; holofote: quanto as outras peças somem
      for (var id in maq.PECAS) {
        var p = maq.PECAS[id], k = destaque[id] || 0, apaga = Math.max(0, foco - k) * 0.36, noBloco = id === 'predio' || id === 'lote';
        var alfa = noBloco || id === 'teto' ? 1 : lerp(1, 0.1, holofote * (1 - c01(k * 2)));
        p.k = k;
        for (var i = 0; i < p.mats.length; i++) {
          var m = p.mats[i];
          tmpC.copy(m.userData.base).multiplyScalar(1 - apaga);
          m.color.copy(tmpC).lerp(verdeLin, k);
          m.emissive.copy(verdeLin).multiplyScalar(k * 0.28);
          if (!noBloco && id !== 'teto') { m.transparent = alfa < 0.985; m.opacity = alfa; m.depthWrite = alfa >= 0.985; }
        }
        if (!noBloco) for (var q = 0; q < p.moveis.length; q++) for (var w = 0; w < p.moveis[q].malhas.length; w++) { var mm = p.moveis[q].malhas[w]; if (mm.userData.sombra) mm.castShadow = alfa > 0.6; }
        if (id === 'predio' && k > 0.01) for (var b in maq.blocos) maq.blocos[b].linhas.color.lerp(verdeLin, k);
      }
    }

    /* Põe cada bloco no lugar. S.u: montagem (0 a 1); S.E: explosão (0 a 1); S.tampa: quanto o prédio está aberto acima do andar. */
    function posicionar(S) {
      var Q = maq, casa = Q.tipo === 'casa';
      for (var i = 0; i < Q.MOVEIS.length; i++) {
        var M = Q.MOVEIS[i], a = S.u >= 1 ? 1 : sai((S.u - M.ini) / (M.fim - M.ini)), e = sm((S.E - M.atraso * 0.6) / (1 - M.atraso * 0.6)), o = M.obj;
        o.visible = a > 0.001 && (!M.bloco || M.bloco.alfa > 0.012) && !(S.soUnidade && M.p && M.p.id === 'lote');
        if (!o.visible) continue;
        var falta = 1 - a;
        o.position.set(M.base[0] + M.ex.x * e + M.cheg.x * falta, M.base[1] + M.ex.y * e + M.cheg.y * falta, M.base[2] + M.ex.z * e + M.cheg.z * falta);
        if (M.cresce) o.scale.setScalar(Math.max(0.001, a));
        else if (M.escala) o.scale.setScalar(lerp(M.escala, 1, e));
        if (M.tampa) o.position.y += S.tampa * SUBIDA;
        if (M === Q.teto) o.position.y += S.tampa * SUBIDA * (1 - e);
        if (M === Q.folha) o.rotation.y = Q.giro * S.porta * 0.8;
        if (casa) {
          var id = M.p.id;
          if (id !== 'lote' && id !== 'piso') o.position.y += S.sobe * e;
          if (id === 'teto') { o.position.x += S.telhadoX * e; o.position.z += S.telhadoZ * e; }
        }
      }
    }

    function quadro(v) {
      var ret = v.ret || null;
      cheio = !ret;
      vista.x = ret ? ret.x : 0; vista.y = ret ? ret.y : 0; vista.w = ret ? Math.max(2, ret.w) : largura; vista.h = ret ? Math.max(2, ret.h) : altura;
      var aspecto = vista.w / vista.h, emPe = aspecto < 0.9;
      var D0 = LARGURA_ESTADO / ((emPe ? 0.94 : 0.68) * 2 * Math.tan(15 * RAD) * aspecto);
      // o país inteiro cabe na tela: pela largura (tela em pé) ou pela altura, já inclinada
      var DB = Math.max(LARGURA_BR / ((emPe ? 0.94 : 0.6) * 2 * Math.tan(15 * RAD) * aspecto), ALTURA_BR * 0.88 / ((emPe ? 0.62 : 0.84) * 2 * Math.tan(15 * RAD)));
      var folga = Math.max(1, 1.12 / aspecto), M = maq ? maq.M : null, apto = !!M && M.tipo === 'apto', t = v.t || 0;
      var S = {
        u: 1, E: 0, tampa: 0, baixo: 1, cima: 1, resto: 1, teto: 1, porta: 0, sobe: 0, telhadoX: 0, telhadoZ: 0, destaque: {}, foco: 0, luz: 0, acende: 0,
        marcas: 0, pulso: -1, soFortes: 0, varreK: 0, soUnidade: false, semMapa: false, anel: 0, anelK: 0, nivel: null, faixa: null, holofote: 0
      };
      var ps, dx = emPe ? 0 : 0.16, dy = emPe ? 0.15 : 0, sel = v.sel || null;

      if (v.modo === 'explorar') {
        // a unidade solta, para girar e separar com a mão
        var Ex = sm(v.e);
        S.E = v.e; S.soUnidade = true; S.semMapa = true;
        if (apto) { S.tampa = 1; S.baixo = 0; S.cima = 0; S.resto = 0.1; ps = { x: M.ux, y: M.yk + 1.0 + 3.6 * Ex, z: 0, d: (33 + 25 * Ex) * folga, az: v.az, el: v.el }; }
        else { var vi = M.vistas, a0 = vi.imovel, a1 = vi.conta; ps = { x: 0, y: lerp(a0.a[1], a1.a[1], Ex), z: 0, d: lerp(a0.d, a1.d, Ex) * folga, az: v.az, el: v.el }; }
        if (sel) { S.destaque[sel] = 1; S.foco = 0.7; if (sel === 'porta') S.porta = 1; }
        dx = 0; dy = emPe ? 0.04 : -0.03;
      } else if (v.modo === 'recurso') {
        // os seis recursos da página: a mesma maquete, cada um com a sua câmera e o seu efeito
        var k = v.k == null ? 1 : sm(v.k), q = v.qual, alt = M ? M.alt : 12, ux = apto ? M.ux : 0, yk = apto ? M.yk : 0.3;
        dx = v.dx || 0; dy = v.dy == null ? 0.07 : v.dy;
        if (q === 'endereco') {
          ps = { x: 0, y: 0, z: 0, d: 1500, az: norte + Math.PI - 0.5 + t * 0.03, el: 50 };
          S.marcas = k; S.pulso = (t / 3.2) % 1;
        } else if (q === 'referencia') {
          ps = { x: 0, y: alt * 0.5, z: 0, d: alt * 3.7 * folga, az: AZ + 0.2 + Math.sin(t * 0.21) * 0.22, el: 11 };
          S.baixo = S.cima = S.resto = lerp(1, 0.2, k); S.acende = k;
          var vai = (t / 5.2) % 1, tri = vai < 0.5 ? vai * 2 : 2 - vai * 2;
          S.faixa = { y: lerp(YT, alt, sm(tri)), meia: 1.5, a: 0.55 * k };
        } else if (q === 'custo') {
          ps = { x: ux, y: yk + 4.7, z: 0, d: 62 * folga, az: AZ + 0.16 + Math.sin(t * 0.23) * 0.2, el: 19 };
          S.E = k; S.tampa = 1; S.cima = 0; S.baixo = 0.1; S.resto = 0.07; S.semMapa = true; S.soUnidade = true;
          if (sel) { S.destaque[sel] = 1; S.foco = 0.75; if (sel === 'porta') S.porta = 1; }
        } else if (q === 'teto') {
          ps = { x: 0, y: alt * 0.5, z: 0, d: alt * 3.4 * folga, az: AZ + 0.42 + Math.sin(t * 0.19) * 0.14, el: 10 };
          S.baixo = S.cima = S.resto = lerp(1, 0.16, k);
          S.nivel = v.niveis ? { min: v.niveis.min, inv: v.niveis.inv, mor: lerp(v.niveis.min, v.niveis.mor, k), a: k } : null;
        } else if (q === 'vocacao') {
          ps = { x: ux, y: yk + 0.7, z: 0, d: 40 * folga, az: AZ + 0.12 + Math.sin(t * 0.2) * 0.2, el: 58 };
          S.tampa = 1; S.cima = 0; S.baixo = 0.12; S.resto = 0.1; S.semMapa = true; S.soUnidade = true;
          if (sel) { S.destaque[sel] = 0.5 + 0.5 * k; S.foco = 0.5; }
        } else {
          ps = { x: 0, y: alt * 0.42, z: 0, d: alt * 4.3 * folga, az: AZ + 0.1 + t * 0.07, el: 17 };
          S.luz = k; S.anel = k; S.anelK = (v.nota || 0) / 100 * k;
        }
      } else if (v.modo === 'ficha') {
        // a ficha de um imóvel: de cima (a região), o imóvel inteiro e a conta em peças
        var reg = sm(v.reg || 0), e = c01(v.e || 0), vs = M.vistas, de = sm(e), exp = c01((e - 0.25) / 0.75);
        var alvo = [lerp(vs.imovel.a[0], vs.conta.a[0], de), lerp(vs.imovel.a[1], vs.conta.a[1], de), 0], dist = lerp(vs.imovel.d, vs.conta.d, de) * folga;
        ps = { x: alvo[0] * (1 - reg), y: alvo[1] * (1 - reg), z: 0, d: Math.exp(lerp(Math.log(dist), Math.log(v.dReg || 1500), reg)), az: angulo(v.az, norte + Math.PI * 0 + (v.azReg || 0), reg), el: lerp(v.el, 55, reg) };
        S.E = exp; S.marcas = reg; S.pulso = reg > 0.5 && !v.calmo ? (t / 3.2) % 1 : -1;
        if (apto) { S.tampa = sm(e * 2.2); S.cima = lerp(1, 0.08, S.tampa) * (1 - sm((e - 0.3) / 0.25)); S.baixo = S.resto = lerp(1, 0.12, sm(e * 2)); S.acende = (1 - sm(e * 3)) * (v.acende == null ? 1 : v.acende); }
        else if (maq.tipo === 'casa') S.sobe = 0;
        if (sel) { S.destaque[sel] = 1; S.foco = 0.7; if (sel === 'porta') S.porta = 1; }
        dx = 0; dy = v.dy || 0;
      } else {
        var p = v.p, calmo = v.calmo ? 0 : 1;
        ps = pose(p, D0, folga, DB);
        ps.az += (Math.sin(t * 0.23) * 0.03 + (v.mx || 0) * 0.07) * calmo;
        ps.el = Math.max(4, Math.min(80, ps.el - (v.my || 0) * 3.2 * calmo + Math.sin(t * 0.17) * 0.5 * calmo));
        S.u = (p - MONTA[0]) / (MONTA[1] - MONTA[0]);
        var junta = sm((p - JUNTA[0]) / (JUNTA[1] - JUNTA[0]));
        S.E = c01((p - EXPLODE[0]) / (EXPLODE[1] - EXPLODE[0])) * (1 - junta);
        S.tampa = sm((p - ABRE[0]) / (ABRE[1] - ABRE[0])) * (1 - junta);
        var some = sm((p - SOME[0]) / (SOME[1] - SOME[0])) * (1 - junta), kIptu = janela(p, ROTEIRO.iptu[0], ROTEIRO.iptu[1], 0.008);
        S.cima = lerp(1, 0.12, S.tampa) * (1 - some);
        var dePerto = Math.max(janela(p, ROTEIRO.itbi[0], ROTEIRO.itbi[1], 0.008), janela(p, ROTEIRO.custas[0], ROTEIRO.custas[1], 0.008));
        S.baixo = S.resto = lerp(1, lerp(lerp(0.13, 0.04, dePerto), 0.36, kIptu), some);
        S.holofote = dePerto;
        for (var cn in PECA_DA_CENA) {
          var r = ROTEIRO[cn], kk = janela(p, r[0], r[1], 0.008);
          if (kk > 0.001) { S.destaque[PECA_DA_CENA[cn]] = kk; if (kk > S.foco) S.foco = kk; }
        }
        if (kIptu > 0.001) S.destaque.moveis = kIptu * 0.45;
        S.porta = janela(p, ROTEIRO.itbi[0] + 0.004, ROTEIRO.itbi[1], 0.008);
        S.acende = janela(p, P('predio', 0.86), P('andar', 0.5), 0.007);
        S.luz = janela(p, P('nota', 0.02), ROTEIRO.nota[1] + 0.008, 0.008);
        S.marcas = janela(p, P('arredores', -0.3), P('aluguel', 1.12), 0.01);
        S.pulso = S.marcas > 0.02 && calmo ? (t / 3.2) % 1 : -1;
        S.soFortes = sm((p - P('todos', 0.12)) / 0.02);
        S.varreK = v.calmo ? 0 : (1 - sm((p - 0.012) / 0.02)) + sm((p - P('todos', 0.32)) / 0.014);
      }
      if (!ps) ps = { x: 0, y: 0, z: 0, d: 100, az: 0, el: 30 };
      aplicarCamera(ps, dx, dy);
      var d = ps.d;

      // a maquete
      obra.visible = !!maq && d < 9000 && S.u > 0;
      if (obra.visible) {
        if (maq.tipo === 'apto') {
          fantasmar(maq.blocos.baixo, S.baixo); fantasmar(maq.blocos.cima, S.cima); fantasmar(maq.blocos.resto, S.resto);
          var kt = lerp(S.cima, 1, sm(S.E * 1.6)), mt = maq.matTeto;
          mt.transparent = kt < 0.985; mt.opacity = kt; mt.depthWrite = kt >= 0.985;
          maq.teto.malhas[0].castShadow = kt > 0.6;
          matFaixa.opacity = S.acende * 0.92;
          maq.faixa.visible = S.acende > 0.01 && S.u >= 1;
        }
        posicionar(S);
        if (maq.tipo === 'apto' && maq.teto.obj.visible && lerp(S.cima, 1, sm(S.E * 1.6)) < 0.012) maq.teto.obj.visible = false;
        pintar(S.foco, S.destaque, S.holofote);
        if (maq.vidroDaUnidade) maq.vidroDaUnidade.opacity = 0.72 * lerp(1, 0.15, S.holofote);
        var brilho2 = Math.max(S.luz, S.acende * 0.8);
        if (maq.vidroDaUnidade) maq.vidroDaUnidade.emissive.copy(S.acende > S.luz ? verdeLin : luzJanela).multiplyScalar(brilho2 * 0.95);
        for (var bl in maq.blocos) maq.blocos[bl].vid.emissive.copy(luzJanela).multiplyScalar(S.luz * 0.95);
      }

      // o mapa: o que aparece em cada altura
      mapa.visible = !S.semMapa;
      var kPais = sm((d - D0 * 1.15) / (D0 * 1.6));
      pais.visible = kPais > 0.004;
      matPais.opacity = kPais; matUF.opacity = 0.9 * kPais;
      uPontos.uOutros.value = v.modo === 'ficha' || v.modo === 'explorar' || v.modo === 'recurso' ? 1 : kPais;
      uPontos.uAlfa.value = sm((d - 230) / 520);
      uPontos.uTam.value = lerp(d > D0 ? lerp(1.7, 2.2, c01((d - D0) / (D0 * 6))) : 1.7, 8, Math.pow(c01(Math.log(D0 / d) / Math.log(D0 / 2500)), 1.5)) * renderer.getPixelRatio();
      uPontos.uSo.value = S.soFortes;
      uPontos.uVarreK.value = S.varreK;
      uPontos.uVarre.value = t * (DOIS_PI / 6.5);
      uVarre.uK.value = S.varreK;
      if (varre) { varre.visible = S.varreK > 0.01; varre.rotation.y = -uPontos.uVarre.value; }
      if (pontos) pontos.visible = brilho.visible = uPontos.uAlfa.value > 0.004;
      var kb = 1 - sm((d - 11e3) / 40e3);
      for (var pl2 = 0; pl2 < PLANOS.length; pl2++) PLANOS[pl2].opacity = kb;
      matPredio.opacity = 0.9 * kb; matPredioPerto.opacity = lerp(0.26, 0.9, sm((d - 260) / 700)) * kb; matPredioLinha.opacity = 0.16 * kb;
      bairro.visible = kb > 0.004;
      matMuni.opacity = 0.1 * sm((d - 15e3) / 60e3);
      if (linhasMuni) linhasMuni.visible = matMuni.opacity > 0.004;
      marcas.visible = S.marcas > 0.004 && kb > 0.004;
      if (marcas.visible) {
        var longe = sm((d - 380) / 500);        // de perto, o farol do próprio imóvel some: a maquete já está lá
        matAnel.opacity = 0.75 * S.marcas; matFarol.opacity = 0.9 * S.marcas; matFarolTopo.opacity = S.marcas; matDisco.opacity = 0.045 * S.marcas;
        matEste.opacity = S.marcas * longe; matEsteTopo.opacity = S.marcas * longe;
        matFarolTopo.size = 6 * renderer.getPixelRatio(); matEsteTopo.size = 10 * renderer.getPixelRatio();
        if (pulso) {
          pulso.visible = S.pulso >= 0;
          if (pulso.visible) { pulso.scale.setScalar(Math.max(1, S.pulso * anelDeFora)); matPulso.opacity = 0.6 * S.marcas * (1 - S.pulso) * (1 - S.pulso); }
        }
      }

      // efeitos dos recursos
      var temAnel = S.anel > 0.004 && apto;
      if (temAnel) { prepararAnel(Math.sqrt((M.WT + 13) * (M.WT + 13) + (M.DT + 17) * (M.DT + 17)) / 2 + 3); matAnelNota.uniforms.uK.value = S.anelK; matAnelNota.uniforms.uA.value = 0.95 * S.anel; matAnelFundo.opacity = 0.2 * S.anel; }
      if (anelNota) anelNota.visible = anelFundo.visible = temAnel;
      var enchendo = apto && (S.nivel || S.faixa), y0e = 0, y1e = 0, ae = 0, i2;
      if (enchendo) {
        prepararEnchimento();
        if (S.nivel) { y0e = M.alt * S.nivel.min; y1e = M.alt * S.nivel.mor; ae = 0.5 * S.nivel.a; } else { y0e = S.faixa.y - S.faixa.meia; y1e = S.faixa.y + S.faixa.meia; ae = S.faixa.a; }
        planoDeBaixo.constant = -y0e; planoDeCima.constant = y1e; matEnche.opacity = ae;
      }
      for (i2 = 0; i2 < encher.malhas.length; i2++) encher.malhas[i2].visible = !!enchendo;
      for (i2 = 0; i2 < 3; i2++) {
        var nv = niveis[i2], on = apto && S.nivel && S.nivel.a > 0.01;
        nv.visible = !!on;
        if (!on) continue;
        var yy = M.alt * [S.nivel.min, S.nivel.inv, S.nivel.mor][i2];
        nv.position.set(0, yy, 0); nv.scale.set(M.WT + 5, 1, M.DT + 5);
      }
      matNivel.opacity = S.nivel ? 0.42 * S.nivel.a : 0; matNivel2.opacity = S.nivel ? 0.2 * S.nivel.a : 0;

      ultimo.d = d; ultimo.p = v.p || 0;
      if (cheio) {
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, largura, altura);
        renderer.render(cena, camera);
      } else {
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, largura, altura);
        renderer.clear();
        var yb = altura - vista.y - vista.h;
        renderer.setViewport(vista.x, yb, vista.w, vista.h);
        renderer.setScissor(vista.x, yb, vista.w, vista.h);
        renderer.setScissorTest(true);
        renderer.render(cena, camera);
        renderer.setScissorTest(false);
      }
    }

    /* ----- pontos da cena na tela, para as etiquetas da página */
    function naTela(vec) {
      vec.project(camera);
      return [vista.x + (vec.x * 0.5 + 0.5) * vista.w, vista.y + (0.5 - vec.y * 0.5) * vista.h, vec.z < 1 && vec.z > -1];
    }
    function ancora(id) {
      var p = maq && maq.PECAS[id];
      if (!p || !p.ancora || !p.ancora[0].obj.visible || !obra.visible) return null;
      tmpV.copy(p.ancora[1]);
      p.ancora[0].obj.localToWorld(tmpV);
      return naTela(tmpV);
    }
    function origem() { return naTela(tmpV.set(0, 0.2, 0)); }
    function geo(lon, lat) {
      var q = xz(lon, lat);
      tmpV.set(q[0], 0, q[1]); estado.localToWorld(tmpV);
      return naTela(tmpV);
    }
    /* Um ponto dos arredores (metros a leste e ao sul do imóvel, e a altura) na tela. */
    function local(x, z, y) { tmpV.set(x, y || 0, z); bairro.localToWorld(tmpV); return naTela(tmpV); }
    /* Um ponto da maquete (metros à direita, altura, à frente) na tela. */
    function mundo(x, y, z) { return naTela(tmpV.set(x, y, z)); }
    function pontoDaRua() { return rua ? local(rua.x, rua.z, 0) : null; }
    var raio = new THREE.Raycaster();
    function apontar(x, y) {
      if (!obra.visible || !maq) return null;
      obra.updateMatrixWorld(true);
      raio.setFromCamera({ x: (x - vista.x) / vista.w * 2 - 1, y: 1 - (y - vista.y) / vista.h * 2 }, camera);
      var melhor = null, dist = 1e9;
      for (var i = 0; i < maq.MOVEIS.length; i++) {
        var M = maq.MOVEIS[i];
        if (!M.obj.visible || !M.p || !M.p.papel || (M.bloco && M.bloco.alfa < 0.5)) continue;
        for (var j = 0; j < M.malhas.length; j++) {
          var h = raio.intersectObject(M.malhas[j], false);
          if (h.length && h[0].distance < dist) { dist = h[0].distance; melhor = M.p; }
        }
      }
      return melhor ? melhor.id : null;
    }

    definirMaquete(null);
    try { renderer.compile(cena, camera); } catch (e) { /* compila no primeiro quadro */ }

    return {
      definirEstado: definirEstado, definirPontos: definirPontos, definirImovel: definirImovel, definirMaquete: definirMaquete,
      quadro: quadro, tamanho: tamanho, ancora: ancora, origem: origem, geo: geo, local: local, mundo: mundo, pontoDaRua: pontoDaRua, apontar: apontar,
      distancia: function () { return ultimo.d; },
      norte: function () { return norte; },
      medidas: function () { return maq ? maq.M : null; },
      pecas: function () { return maq ? Object.keys(maq.PECAS).map(function (id) { var p = maq.PECAS[id]; return { id: id, nome: p.nome, papel: p.papel }; }) : []; },
      temEstado: function () { return temEstado; },
      renderer: renderer
    };
  }

  /* ---------- um motor só para a página inteira: a home e a ficha usam a mesma tela 3D, uma de cada vez.
     A biblioteca é a mesma dos outros sites (three.js r128), com a soma do arquivo testado. */
  var TRES = [
    ['cdnjs', 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'],
    ['jsdelivr', 'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js'],
    ['unpkg', 'https://unpkg.com/three@0.128.0/build/three.min.js']
  ];
  var SOMA_TRES = 'sha384-CI3ELBVUz9XQO+97x6nwMDPosPR5XvsxW2ua7N1Xeygeh1IxtgqtCkGfQY9WWdHu';
  var motorP = null, perdas = [], perdido = false, telaDoMotor = null;
  function motor() {
    if (motorP) return motorP;
    var R = window.Radar, tela = document.getElementById('gl');
    if (!R || !tela) return Promise.reject(new Error('sem a tela 3D'));
    if (!R.temWebGL()) return Promise.reject(new Error('WebGL desligado'));
    motorP = R.deFora('a biblioteca 3D', TRES, SOMA_TRES, function () { return !!window.THREE; }).then(function (de) {
      R.anotar('biblioteca 3D pronta (' + de + ')');
      var toque = window.matchMedia && matchMedia('(pointer: coarse)').matches;
      var eng = criar(window.THREE, tela, { leve: toque });
      telaDoMotor = tela;
      tela.addEventListener('webglcontextlost', function (e) {
        e.preventDefault(); perdido = true;
        perdas.forEach(function (f) { try { f(); } catch (x) { /* cada parte se vira */ } });
      }, false);
      return eng;
    });
    motorP.catch(function () { motorP = null; });
    return motorP;
  }

  /* O entorno de um imóvel, lido dos mesmos pacotes do mapa do sistema. Guarda os três últimos, porque a home e a ficha se revezam. */
  var entornos = [];
  function entornoDe(im, metros) {
    var chave = im.i + '|' + metros, k;
    for (k = 0; k < entornos.length; k++) if (entornos[k][0] === chave) return entornos[k][1];
    var R = window.Radar, Mp = window.Mapa;
    var prazo = new Promise(function (ok) { setTimeout(function () { ok(null); }, 12000); });
    var busca = R.arquivo('mapa/indice.json').then(function (indice) {
      if (!Mp.Pacotes.indice) Mp.Pacotes.indice = indice;
      var qs = quadradosEmVolta(im.lo, im.la, metros);
      return Promise.all(qs.map(function (q) {
        return Mp.Pacotes.pegar(q.z, q.x, q.y).then(function (b) { q.dados = b ? lerQuadrado(new Uint8Array(b), CAMADAS) : null; }, function () { q.dados = null; });
      })).then(function () { return entorno(im, qs); });
    }).catch(function () { return null; });
    var pr = Promise.race([busca, prazo]);
    pr.then(function (e) { if (!e) entornos = entornos.filter(function (x) { return x[0] !== chave; }); });   // se falhou, tenta de novo na próxima
    entornos.push([chave, pr]);
    if (entornos.length > 3) entornos.shift();
    return pr;
  }
  /* Os outros imóveis da lista em volta de um, em metros a leste e ao sul dele. */
  function vizinhosDe(im, imoveis, metros, forte) {
    var k = Math.cos(im.la * RAD) * 111320, lim = metros * metros, r = [];
    for (var i = 0; i < imoveis.length; i++) {
      var o = imoveis[i];
      if (o === im || (o.la === im.la && o.lo === im.lo)) continue;
      var x = (o.lo - im.lo) * k, z = -(o.la - im.la) * KZ, d2 = x * x + z * z;
      if (d2 < lim) r.push({ x: x, z: z, d: Math.sqrt(d2), forte: o.nota >= forte, im: o });
    }
    return r;
  }
  /* O nome da rua de um endereço da lista ("Rua Tal, n. 70, Apto 301" dá "Rua Tal"). */
  function ruaDe(endereco) { return String(endereco || '').split(/,\s*n\.\s*/i)[0].split(',')[0].trim(); }

  return {
    entornoDe: entornoDe, vizinhosDe: vizinhosDe, ruaDe: ruaDe, situacao: { quem: '', id: '' },
    criar: criar, motor: motor, aoPerder: function (f) { perdas.push(f); }, perdido: function () { return perdido; }, tela: function () { return telaDoMotor || document.getElementById('gl'); },
    lerQuadrado: lerQuadrado, quadradosEmVolta: quadradosEmVolta, entorno: entorno, maisPerto: maisPerto, maqueteDe: maqueteDe, andarDe: andarDe, norm: norm,
    CAMADAS: CAMADAS, ROTEIRO: ROTEIRO, ORDEM: ORDEM, PECA_DA_CENA: PECA_DA_CENA, P: P
  };
})();
