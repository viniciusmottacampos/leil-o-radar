/* Cena 3D da home: o estado com os imóveis, o mergulho até a rua de um deles e a casa que se monta e explode.
   A casa é um modelo ilustrativo. O estado, os pontos e as ruas vêm dos dados do Radar. */
var Cena = (function () {
  'use strict';

  var RAD = Math.PI / 180, DOIS_PI = Math.PI * 2;
  var LON_C = -42.925, LAT_C = -22.075, KX_C = Math.cos(LAT_C * RAD) * 111320, KZ = 110574;
  var LARGURA_ESTADO = 440e3, ESPESSURA = 9e3;
  var VERDE = 0xb3f302;

  function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function sm(t) { t = c01(t); return t * t * (3 - 2 * t); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function sai(t) { t = 1 - c01(t); return 1 - t * t * t; }
  function janela(p, a, b, m) { return sm((p - a + m) / (2 * m)) * (1 - sm((p - b + m) / (2 * m))); }
  function angulo(a, b, t) { var d = ((b - a + Math.PI) % DOIS_PI + DOIS_PI) % DOIS_PI - Math.PI; return a + d * t; }

  /* Trechos da rolagem (0 a 1) em que cada parte da história está na tela. Os textos da página usam os mesmos. */
  var ROTEIRO = {
    abertura: [0, 0.044], mapa: [0.064, 0.128], endereco: [0.160, 0.246], casa: [0.272, 0.366], conta: [0.386, 0.438],
    terreno: [0.458, 0.514], fundacao: [0.534, 0.590], paredes: [0.610, 0.666], interior: [0.686, 0.742],
    telhado: [0.762, 0.818], porta: [0.838, 0.888], nota: [0.906, 0.942], todos: [0.968, 1.5]
  };
  var MONTA = [0.250, 0.366], EXPLODE = [0.386, 0.438], JUNTA = [0.890, 0.918];
  var PECAS_DA_HISTORIA = ['terreno', 'fundacao', 'paredes', 'interior', 'telhado', 'porta'];

  /* ---------- leitor de quadrados vetoriais (MVT): só nome, tipo e geometria das camadas pedidas */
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
      else L.pular(tipo);        // números e booleanos não interessam aqui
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
      var kind = '', nomeF = '';
      if (tags) {
        L.p = tags[0];
        while (L.p < tags[1]) {
          var ch = chaves[L.varint()], vl = valores[L.varint()];
          if (ch === 'kind') kind = vl; else if (ch === 'name') nomeF = vl;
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
      lista.push({ tipo: gtipo, kind: kind, nome: nomeF, partes: partes });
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

  /* Quais quadrados do nível 14 cobrem o entorno de um ponto. */
  function quadradosEmVolta(lo, la, metros) {
    var n = 16384, r = la * RAD;
    var fx = (lo + 180) / 360 * n, fy = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n;
    var m = metros / (40075016 * Math.cos(r) / n), lista = [], visto = {};
    [[-m, -m], [m, -m], [-m, m], [m, m]].forEach(function (d) {
      var x = Math.floor(fx + d[0]), y = Math.floor(fy + d[1]), ch = x + '/' + y;
      if (!visto[ch]) { visto[ch] = 1; lista.push({ z: 14, x: x, y: y }); }
    });
    return lista;
  }

  /* Ruas e águas dos quadrados, em metros a partir do imóvel (x para leste, z para sul). */
  function entorno(im, quadrados) {
    var n = 16384, k0 = Math.cos(im.la * RAD) * 111320, vias = [], aguas = [];
    quadrados.forEach(function (q) {
      if (!q || !q.dados) return;
      var local = function (ext) {
        return function (px, py) {
          var lon = (q.x + px / ext) / n * 360 - 180, yy = (q.y + py / ext) / n;
          var e = Math.exp(Math.PI * (1 - 2 * yy)), lat = Math.atan((e - 1 / e) / 2) / RAD;
          return [(lon - im.lo) * k0, -(lat - im.la) * KZ];
        };
      };
      var ruas = q.dados.roads, agua = q.dados.water, f, i, j, m, p, pts;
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
      if (agua) {
        m = local(agua.extensao);
        for (i = 0; i < agua.feicoes.length; i++) {
          f = agua.feicoes[i];
          if (f.tipo !== 3) continue;
          var poli = null;
          for (j = 0; j < f.partes.length; j++) {
            var bruto = f.partes[j], area = 0;
            pts = [];
            for (p = 0; p < bruto.length - 2; p += 2) {
              area += bruto[p] * bruto[p + 3] - bruto[p + 2] * bruto[p + 1];
              var w = m(bruto[p], bruto[p + 1]); pts.push(w[0], w[1]);
            }
            if (pts.length < 6) continue;
            if (area > 0 || !poli) { poli = { fora: pts, furos: [] }; aguas.push(poli); } else poli.furos.push(pts);
          }
        }
      }
    });
    return { vias: vias, aguas: aguas };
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

    var cena = new THREE.Scene();
    cena.fog = new THREE.Fog(0x000000, 1e9, 2e9);
    var camera = new THREE.PerspectiveCamera(30, 1, 1, 1e7);
    var mapa = new THREE.Group(), estado = new THREE.Group(), bairro = new THREE.Group(), casa = new THREE.Group();
    mapa.add(estado); mapa.add(bairro); cena.add(mapa); cena.add(casa);
    mapa.position.y = -0.3;
    casa.visible = false;

    function cor(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }
    var verdeLin = cor(VERDE);

    cena.add(new THREE.HemisphereLight(0xffffff, 0x60606a, 0.54));
    var sol = new THREE.DirectionalLight(0xffffff, 0.72);
    sol.position.set(-17, 27, 19); sol.target.position.set(0, 4, 0);
    sol.castShadow = true;
    sol.shadow.mapSize.set(op.leve ? 1024 : 2048, op.leve ? 1024 : 2048);
    sol.shadow.camera.left = -20; sol.shadow.camera.right = 20; sol.shadow.camera.top = 22; sol.shadow.camera.bottom = -20;
    sol.shadow.camera.near = 1; sol.shadow.camera.far = 90;
    sol.shadow.bias = -0.0005; sol.shadow.normalBias = 0.04; sol.shadow.radius = 3;
    cena.add(sol); cena.add(sol.target);
    var contra = new THREE.DirectionalLight(0xffffff, 0.16);
    contra.position.set(15, 9, -17);
    cena.add(contra);

    /* ----- estado: placa, contornos, pontos e varredura */
    var matTopo = new THREE.MeshBasicMaterial({ color: cor(0x19191b), toneMapped: false, side: THREE.DoubleSide });
    var matLado = new THREE.MeshBasicMaterial({ color: cor(0x2e2e31), toneMapped: false, side: THREE.DoubleSide });
    var matContorno = new THREE.LineBasicMaterial({ color: cor(0x6e6e73), toneMapped: false, depthTest: false });
    var matMuni = new THREE.LineBasicMaterial({ color: cor(0xffffff), toneMapped: false, depthTest: false, transparent: true, opacity: 0.1 });
    var uPontos = {
      uTam: { value: 3 }, uVarre: { value: 0 }, uVarreK: { value: 0 }, uAlfa: { value: 1 }, uSo: { value: 0 }, uHalo: { value: 0 }
    };
    var uBrilho = { uTam: uPontos.uTam, uVarre: uPontos.uVarre, uVarreK: uPontos.uVarreK, uAlfa: uPontos.uAlfa, uSo: uPontos.uSo, uHalo: { value: 1 } };
    var VS_PONTO = [
      'attribute float aK; attribute float aVis;',
      'uniform float uTam; uniform float uVarre; uniform float uVarreK; uniform float uHalo;',
      'varying float vK; varying float vL;',
      'void main() {',
      '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
      '  float dif = mod(uVarre - atan(position.z, position.x), 6.2831853);',
      '  vL = exp(-dif * 2.4) * uVarreK;',
      '  vK = aK;',
      '  float t = uTam * mix(1.0, 1.5, aK) * (1.0 + vL * 0.7);',
      '  gl_PointSize = aVis * mix(t, t * 3.4, uHalo);',
      '}'].join('\n');
    var FS_PONTO = [
      'uniform float uAlfa; uniform float uSo; uniform float uHalo;',
      'varying float vK; varying float vL;',
      'void main() {',
      '  float d = length(gl_PointCoord - 0.5);',
      '  float disco = smoothstep(0.5, 0.34, d);',
      '  float halo = smoothstep(0.5, 0.0, d); halo *= halo;',
      '  float forca = max(vK, vL * 0.9);',
      '  vec3 c = mix(vec3(0.56, 0.56, 0.60), vec3(0.702, 0.953, 0.008), forca);',
      '  float a = mix(disco * mix(0.6, 1.0, forca), halo * 0.2 * forca, uHalo);',
      '  a *= uAlfa * mix(1.0, mix(0.2, 1.0, vK), uSo);',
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
    var placa = null, linhasMuni = null, pontos = null, brilho = null, varre = null, geoPontos = null, locais = [];

    function xz(lon, lat) { return [(lon - LON_C) * KX_C, -(lat - LAT_C) * KZ]; }

    function definirEstado(malha) {
      var formas = [], contorno = [], muni = [];
      malha.forEach(function (f) {
        var t = f.properties.t;
        if (t !== 'e' && t !== 'm') return;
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
      // varredura do radar: um setor que gira em volta do centro do estado
      var pos = [], alfa = [], fatias = 26, abertura = 0.8, raio = 300e3, i;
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
    }

    function definirPontos(imoveis, forte) {
      var n = imoveis.length, pos = new Float32Array(n * 3), k = new Float32Array(n), vis = new Float32Array(n);
      locais = [];
      for (var i = 0; i < n; i++) {
        var im = imoveis[i], p = xz(im.lo, im.la);
        pos[i * 3] = p[0]; pos[i * 3 + 2] = p[1];
        k[i] = im.nota >= forte ? 1 : 0; vis[i] = 1;
        locais.push(im.loc);
      }
      if (pontos) { estado.remove(pontos); estado.remove(brilho); geoPontos.dispose(); }
      geoPontos = new THREE.BufferGeometry();
      geoPontos.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geoPontos.setAttribute('aK', new THREE.BufferAttribute(k, 1));
      geoPontos.setAttribute('aVis', new THREE.BufferAttribute(vis, 1));
      brilho = new THREE.Points(geoPontos, matBrilho); brilho.renderOrder = 5; brilho.frustumCulled = false; estado.add(brilho);
      pontos = new THREE.Points(geoPontos, matPontos); pontos.renderOrder = 6; pontos.frustumCulled = false; estado.add(pontos);
      if (alvoLoc) esconderPontosDoAlvo();
    }

    /* ----- o entorno do imóvel: ruas de verdade, com a casa encostada na rua mais próxima */
    var matRua = new THREE.MeshBasicMaterial({ color: cor(0x3a3a3d), toneMapped: false, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -300, side: THREE.DoubleSide });
    var matAvenida = new THREE.MeshBasicMaterial({ color: cor(0x58585d), toneMapped: false, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -500, side: THREE.DoubleSide });
    var matAgua = new THREE.MeshBasicMaterial({ color: cor(0x08080a), toneMapped: false, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -150, side: THREE.DoubleSide });
    var norte = 0, centro = new THREE.Vector3(), alvoLoc = null, rua = null;
    var LOTE_L = 12, LOTE_P = 22;

    function fita(pos, ax, az, bx, bz, meia) {
      var dx = bx - ax, dz = bz - az, L = Math.sqrt(dx * dx + dz * dz);
      if (L < 0.05) return;
      dx /= L; dz /= L;
      var nx = -dz * meia, nz = dx * meia, ex = dx * meia * 0.6, ez = dz * meia * 0.6;
      ax -= ex; az -= ez; bx += ex; bz += ez;
      pos.push(ax + nx, 0, az + nz, bx + nx, 0, bz + nz, bx - nx, 0, bz - nz, ax + nx, 0, az + nz, bx - nx, 0, bz - nz, ax - nx, 0, az - nz);
    }
    function malhaPlana(pos, material, ordem) {
      var g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      var m = new THREE.Mesh(g, material);
      m.renderOrder = ordem; m.frustumCulled = false;
      bairro.add(m);
      return m;
    }
    function esconderPontosDoAlvo() {
      if (!geoPontos) return;
      var vis = geoPontos.attributes.aVis;
      for (var i = 0; i < locais.length; i++) vis.array[i] = locais[i] === alvoLoc ? 0 : 1;
      vis.needsUpdate = true;
    }

    function definirImovel(im, dados) {
      while (bairro.children.length) { var c = bairro.children[0]; bairro.remove(c); c.geometry.dispose(); }
      alvoLoc = im.loc || (im.la + ',' + im.lo);
      esconderPontosDoAlvo();
      var P = xz(im.lo, im.la), teta = 0, tx = 0, tz = 0;
      estado.position.set(-P[0], 0, -P[1]);
      rua = null;
      if (dados && dados.vias.length) {
        var menor = [], maior = [], melhor = null, i, j;
        dados.vias.forEach(function (v) {
          var meia = v.classe === 1 ? (v.expressa ? 7 : 5.2) : v.classe === 0 ? 3.4 : 1.1, destino = v.classe === 1 ? maior : menor;
          for (j = 0; j < v.pts.length - 2; j += 2) {
            var ax = v.pts[j], az = v.pts[j + 1], bx = v.pts[j + 2], bz = v.pts[j + 3];
            if (Math.min(ax * ax + az * az, bx * bx + bz * bz) > 2.6e6) continue;       // só até uns 1,6 km
            fita(destino, ax, az, bx, bz, meia);
            if (v.classe === 2) continue;
            var dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9, u = c01(-(ax * dx + az * dz) / L2);
            var qx = ax + u * dx, qz = az + u * dz, d = Math.sqrt(qx * qx + qz * qz);
            if (!melhor || d < melhor.d) melhor = { d: d, qx: qx, qz: qz, dx: dx, dz: dz, meia: meia, nome: v.nome };
          }
        });
        if (menor.length) malhaPlana(menor, matRua, 3);
        if (maior.length) malhaPlana(maior, matAvenida, 4);
        if (dados.aguas.length) {
          var pa = [];
          dados.aguas.forEach(function (a) {
            var perto = false, k;
            for (k = 0; k < a.fora.length; k += 2) if (a.fora[k] * a.fora[k] + a.fora[k + 1] * a.fora[k + 1] < 4e6) { perto = true; break; }
            if (!perto) return;
            var paraV2 = function (pts) { var r = []; for (var q = 0; q < pts.length; q += 2) r.push(new THREE.Vector2(pts[q], pts[q + 1])); return r; };
            var fora = paraV2(a.fora), furos = a.furos.map(paraV2), todos = fora.concat.apply(fora, furos);
            THREE.ShapeUtils.triangulateShape(fora, furos).forEach(function (t) {
              for (var q = 0; q < 3; q++) pa.push(todos[t[q]].x, 0, todos[t[q]].y);
            });
          });
          if (pa.length) malhaPlana(pa, matAgua, 2);
        }
        if (melhor && melhor.d < 90) {
          var L = Math.sqrt(melhor.dx * melhor.dx + melhor.dz * melhor.dz) || 1, ux = melhor.dx / L, uz = melhor.dz / L;
          if (ux < 0) { ux = -ux; uz = -uz; }
          teta = Math.atan2(uz, ux);
          var co = Math.cos(teta), se = Math.sin(teta);
          var rx = melhor.qx * co + melhor.qz * se, rz = -melhor.qx * se + melhor.qz * co;
          var zRua = LOTE_P / 2 + 2.6 + melhor.meia;
          tx = -rx; tz = zRua - rz;
          rua = { nome: melhor.nome || '', z: zRua };
        }
      }
      mapa.rotation.y = teta;
      mapa.position.set(tx, -0.3, tz);
      mapa.updateMatrixWorld(true);
      norte = teta;
      centro.set(0, 0, 0); estado.localToWorld(centro); centro.y = 0;
      return rua;
    }

    /* ----- a casa: um modelo de maquete, peça por peça */
    var W = 8.4, P = 7.0, H = 2.8, T = 0.18, Y0 = 0.3, INCL = 27 * RAD, CUME = (P / 2) * Math.tan(INCL), TOPO = Y0 + H + CUME;
    var PECAS = {}, MOVEIS = [];
    var matLinha = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.26 });
    var matVidro = new THREE.MeshStandardMaterial({ color: cor(0x1d1d1f), roughness: 0.25, metalness: 0.3, transparent: true, opacity: 0.72, emissive: new THREE.Color(0, 0, 0) });
    var luzJanela = cor(0xeaffb0);

    function novoMat(hex) {
      var m = new THREE.MeshStandardMaterial({ color: cor(hex), roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      m.userData.base = m.color.clone();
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
    function peca(id, nome) { return (PECAS[id] = { id: id, nome: nome, mats: [], moveis: [], ancora: null, k: 0 }); }
    /* Um "móvel" é um bloco que se desloca inteiro: tem para onde vai na explosão e de onde chega na montagem. */
    function movel(p, geos, material, ex, cheg, ini, fim, op2) {
      op2 = op2 || {};
      var g = juntar(geos), m = new THREE.Mesh(g, material), grupo = new THREE.Group();
      m.castShadow = !op2.semSombra; m.receiveShadow = true;
      m.renderOrder = material === matVidro ? 11 : 10;       // a casa entra depois de tudo o que é do mapa
      grupo.add(m);
      if (!op2.semLinhas) { var arestas = new THREE.LineSegments(new THREE.EdgesGeometry(g, 28), matLinha); arestas.renderOrder = 10; grupo.add(arestas); }
      casa.add(grupo);
      var M = { p: p, obj: grupo, malha: m, ex: ex, cheg: cheg, ini: ini, fim: fim, atraso: op2.atraso || 0, base: op2.base || [0, 0, 0], cresce: !!op2.cresce, gira: 0 };
      p.moveis.push(M); MOVEIS.push(M);
      if (material !== matVidro && p.mats.indexOf(material) < 0) p.mats.push(material);
      return M;
    }
    function parede(larg, furos, cume) {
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
    function esquadria(f) {
      var x = f[0], y = f[1], w = f[2], h = f[3], e = 0.07, prof = 0.13, zc = T / 2;
      return {
        moldura: [caixa(w, e, prof, x + w / 2, y + e / 2, zc), caixa(w, e, prof, x + w / 2, y + h - e / 2, zc), caixa(e, h, prof, x + e / 2, y + h / 2, zc),
          caixa(e, h, prof, x + w - e / 2, y + h / 2, zc), caixa(e * 0.8, h, prof * 0.8, x + w / 2, y + h / 2, zc)],
        vidro: caixa(w - 2 * e, h - 2 * e, 0.03, x + w / 2, y + h / 2, zc)
      };
    }
    var LADO = {
      frente: function (g) { g.translate(0, Y0, P / 2 - T); return g; },
      fundo: function (g) { g.rotateY(Math.PI); g.translate(0, Y0, -P / 2 + T); return g; },
      direita: function (g) { g.rotateY(Math.PI / 2); g.translate(W / 2 - T, Y0, 0); return g; },
      esquerda: function (g) { g.rotateY(-Math.PI / 2); g.translate(-W / 2 + T, Y0, 0); return g; }
    };

    (function montarCasa() {
      var V = function (x, y, z) { return new THREE.Vector3(x, y, z); };
      // terreno: laje do lote, muro baixo, caminho e uma árvore
      var pt = peca('terreno', 'Terreno'), mLote = novoMat(0xc9c9ce), mMuro = novoMat(0xdcdce1);
      var meiaL = LOTE_L / 2, meiaP = LOTE_P / 2, em = 0.14, hm = 0.95;
      movel(pt, [caixa(LOTE_L, 0.25, LOTE_P, 0, -0.125, 0)], mLote, V(0, 0, 0), V(0, 0, 0), 0, 0.2, { cresce: true });
      var copa = new THREE.IcosahedronGeometry(1.55, 1); copa.translate(3.7, 3.0, -8.0);
      var tronco = new THREE.CylinderGeometry(0.11, 0.15, 1.8, 8); tronco.translate(3.7, 0.9, -8.0);
      movel(pt, [
        caixa(em, hm, LOTE_P, -meiaL + em / 2, hm / 2, 0), caixa(em, hm, LOTE_P, meiaL - em / 2, hm / 2, 0), caixa(LOTE_L, hm, em, 0, hm / 2, -meiaP + em / 2),
        caixa(meiaL - 1.9, hm, em, -(meiaL + 1.9) / 2 - 0.3, hm / 2, meiaP - em / 2), caixa(meiaL - 1.3, hm, em, (meiaL + 1.3) / 2 - 0.3, hm / 2, meiaP - em / 2),
        caixa(1.3, 0.03, meiaP - P / 2, -0.3, 0.015, (meiaP + P / 2) / 2), copa, tronco
      ], mMuro, V(0, 0, 0), V(0, -1.4, 0), 0.06, 0.26, { cresce: true });
      pt.ancora = [pt.moveis[0], V(-meiaL + 0.6, 0.05, meiaP - 1.2)];

      // fundação: radier e degrau da entrada
      var pf = peca('fundacao', 'Fundação'), mFund = novoMat(0xd8d8dd);
      movel(pf, [caixa(W + 0.5, Y0, P + 0.5, 0, Y0 / 2, 0), caixa(1.7, 0.16, 0.9, -0.3, 0.08, P / 2 + 0.7)], mFund, V(0, 1.5, 0), V(0, 7, 0), 0.14, 0.36, { atraso: 0.3 });
      pf.ancora = [pf.moveis[0], V(-W / 2 - 0.25, Y0, P / 2 + 0.25)];

      // cômodos: piso, divisórias e móveis
      var pi = peca('interior', 'Cômodos'), mInt = novoMat(0xf2f2f5), mMob = novoMat(0xe2e2e7);
      var xi = W / 2 - T, zi = P / 2 - T, hd = 2.3, ed = 0.1, yd = Y0 + hd / 2 + 0.04, zd = -0.2;
      var div = function (x0, x1, z) { return caixa(x1 - x0, hd, ed, (x0 + x1) / 2, yd, z); };
      var divZ = function (z0, z1, x) { return caixa(ed, hd, z1 - z0, x, yd, (z0 + z1) / 2); };
      movel(pi, [caixa(2 * xi, 0.04, 2 * zi, 0, Y0 + 0.02, 0), div(-xi, -2.9, zd), div(-2.1, 0.3, zd), div(1.1, 2.5, zd), div(3.2, xi, zd),
        divZ(-zi, zd, -1.0), divZ(-zi, zd, 2.0), divZ(0.9, zi, 1.3)], mInt, V(0, 3.2, 0), V(0, 9, 0), 0.44, 0.68, { atraso: 0.12 });
      var ym = Y0 + 0.04;
      movel(pi, [
        caixa(1.4, 0.42, 1.9, -2.7, ym + 0.21, -2.25), caixa(1.4, 0.14, 0.45, -2.7, ym + 0.49, -2.95),
        caixa(1.4, 0.42, 1.9, 0.5, ym + 0.21, -2.25), caixa(1.4, 0.14, 0.45, 0.5, ym + 0.49, -2.95),
        caixa(0.85, 0.42, 2.1, -3.5, ym + 0.21, 1.6), caixa(0.22, 0.78, 2.1, -3.82, ym + 0.39, 1.6),
        caixa(1.25, 0.06, 0.8, -0.9, ym + 0.74, 1.9), caixa(0.12, 0.72, 0.12, -0.9, ym + 0.36, 1.9),
        caixa(0.6, 0.9, 2.3, 3.68, ym + 0.45, 2.05), caixa(0.6, 0.45, 0.45, 3.5, ym + 0.22, -2.9), caixa(0.5, 0.85, 0.4, 2.45, ym + 0.42, -3.0)
      ], mMob, V(0, 3.2, 0), V(0, 9, 0), 0.5, 0.74, { atraso: 0.12 });
      pi.ancora = [pi.moveis[0], V(-xi, Y0 + hd, zd)];

      // paredes, com as janelas de cada uma
      var pp = peca('paredes', 'Paredes'), mPar = novoMat(0xececf0), mEsq = novoMat(0xd4d4d9);
      var SOBE = 3.2, FORA = 3.4, MAIS = 1.5;
      var lados = [
        { n: 'frente', larg: W - 2 * T, cume: 0, dir: [0, 1], furos: [[-0.75, 0, 0.9, 2.1], [-3.5, 0.95, 1.8, 1.15], [2.0, 1.1, 1.3, 1.0]], janelas: [1, 2] },
        { n: 'fundo', larg: W - 2 * T, cume: 0, dir: [0, -1], furos: [[1.9, 0.95, 1.4, 1.15], [-1.2, 0.95, 1.4, 1.15], [-3.4, 1.5, 0.6, 0.6]], janelas: [0, 1, 2] },
        { n: 'esquerda', larg: P, cume: CUME, dir: [-1, 0], furos: [[0.9, 0.95, 1.6, 1.15]], janelas: [0] },
        { n: 'direita', larg: P, cume: CUME, dir: [1, 0], furos: [[-2.2, 1.1, 1.0, 1.0]], janelas: [0] }
      ];
      lados.forEach(function (l, k) {
        var ex = V(l.dir[0] * FORA, SOBE, l.dir[1] * FORA), cheg = V(l.dir[0] * 7, 5, l.dir[1] * 7);
        var Mp = movel(pp, [LADO[l.n](parede(l.larg, l.furos, l.cume))], mPar, ex, cheg, 0.26 + k * 0.03, 0.52 + k * 0.03, { atraso: 0.1 });
        if (l.n === 'esquerda') pp.ancora = [Mp, V(-W / 2, Y0 + H, P / 2)];
        var mold = [], vid = [];
        l.janelas.forEach(function (j) { var e = esquadria(l.furos[j]); e.moldura.forEach(function (g) { mold.push(LADO[l.n](g)); }); vid.push(LADO[l.n](e.vidro)); });
        var ex2 = V(l.dir[0] * (FORA + MAIS), SOBE, l.dir[1] * (FORA + MAIS)), cheg2 = V(l.dir[0] * 5, 0, l.dir[1] * 5);
        movel(pp, mold, mEsq, ex2, cheg2, 0.6 + k * 0.02, 0.8 + k * 0.02, { atraso: 0.2, semLinhas: true });
        movel(pp, vid, matVidro, ex2, cheg2, 0.6 + k * 0.02, 0.8 + k * 0.02, { atraso: 0.2, semLinhas: true, semSombra: true });
      });

      // porta: batente fixo e folha que abre
      var pd = peca('porta', 'Porta'), mPorta = novoMat(0xdadadf);
      var exP = V(0, SOBE, FORA + 2.0), chegP = V(0, 0, 6), zp = P / 2 - T / 2, eb = 0.06;
      movel(pd, [caixa(eb, 2.1, 0.2, -0.75 + eb / 2, Y0 + 1.05, zp), caixa(eb, 2.1, 0.2, 0.15 - eb / 2, Y0 + 1.05, zp), caixa(0.9, eb, 0.2, -0.3, Y0 + 2.1 - eb / 2, zp)],
        mPorta, exP, chegP, 0.62, 0.84, { atraso: 0.22, semLinhas: true });
      var folha = movel(pd, [caixa(0.78, 2.02, 0.05, 0.39, 1.01, 0), caixa(0.05, 0.05, 0.12, 0.68, 1.0, 0.05)], mPorta, exP, chegP, 0.62, 0.84, { atraso: 0.22, base: [-0.69, Y0, zp] });
      pd.folha = folha;
      pd.ancora = [pd.moveis[0], V(0.15, Y0 + 2.1, zp)];

      // telhado: duas águas com ripas e a cumeeira
      var ptl = peca('telhado', 'Telhado'), mTel = novoMat(0xe4e4e9);
      var comp = W + 0.9, corrida = (P / 2 + 0.55) / Math.cos(INCL), esp = 0.14;
      var agua = function (frente) {
        var geos = [caixa(comp, esp, corrida, 0, esp / 2, corrida / 2)];
        for (var i = 0; i < 13; i++) geos.push(caixa(0.07, 0.045, corrida - 0.1, -comp / 2 + 0.35 + i * (comp - 0.7) / 12, esp + 0.022, corrida / 2));
        geos.forEach(function (g) { g.rotateX(INCL); if (!frente) g.rotateY(Math.PI); g.translate(0, TOPO, 0); });
        return geos;
      };
      var Mt = movel(ptl, agua(true), mTel, V(0, 8.2, 0.5), V(0, 11, 2), 0.74, 0.97, { atraso: 0 });
      movel(ptl, agua(false), mTel, V(0, 8.2, -0.5), V(0, 11, -2), 0.78, 1.0, { atraso: 0 });
      movel(ptl, [caixa(comp, 0.1, 0.34, 0, TOPO + esp + 0.02, 0)], mTel, V(0, 8.7, 0), V(0, 12, 0), 0.82, 1.0, { atraso: 0 });
      ptl.ancora = [Mt, V(-comp / 2 + 0.3, TOPO + esp - (corrida * 0.5) * Math.sin(INCL), corrida * 0.5 * Math.cos(INCL))];
    })();

    /* ----- quadro a quadro */
    var AZ_CASA = 0.62, largura = 2, altura = 2, tmpV = new THREE.Vector3(), tmpC = new THREE.Color();
    var ultimo = { d: 1e6, p: 0 };

    function quadros(D0) {
      var c = centro, n = norte, A = AZ_CASA;
      return [
        { p: 0.000, a: [c.x, 0, c.z], d: D0, az: n, el: 54 },
        { p: 0.050, a: [c.x, 0, c.z], d: D0, az: n, el: 54 },
        { p: 0.118, a: [0, 0, 0], d: 42e3, az: n, el: 60 },
        { p: 0.190, a: [0, 0, 0], d: 2400, az: n + 0.1, el: 58 },
        { p: 0.248, a: [0, 0.5, 0], d: 300, az: angulo(n, A, 0.6), el: 42 },
        { p: 0.300, a: [0, 1.6, 0], d: 58, az: A + 0.1, el: 27 },
        { p: 0.366, a: [0, 2.0, 0], d: 47, az: A - 0.08, el: 22 },
        { p: 0.438, a: [0, 5.8, 0], d: 76, az: A + 0.12, el: 18 },
        { p: 0.486, a: [0, 1.2, 0], d: 64, az: A - 0.15, el: 46 },
        { p: 0.562, a: [0, 2.6, 0], d: 52, az: A + 0.3, el: 21 },
        { p: 0.638, a: [0, 4.8, 0], d: 64, az: A, el: 19 },
        { p: 0.714, a: [0, 3.8, 0], d: 46, az: A - 0.34, el: 57 },
        { p: 0.790, a: [0, 11.6, 0], d: 50, az: A - 0.1, el: 9 },
        { p: 0.863, a: [-0.3, 4.6, 7.4], d: 27, az: -0.36, el: 9 },
        { p: 0.922, a: [0, 2.2, 0], d: 47, az: A, el: 21 },
        { p: 0.946, a: [0, 2.2, 0], d: 49, az: A + 0.05, el: 22 },
        { p: 0.992, a: [c.x, 0, c.z], d: D0, az: n, el: 54 },
        { p: 1.500, a: [c.x, 0, c.z], d: D0, az: n, el: 54 }
      ];
    }
    function pose(p, D0, folga) {
      var K = quadros(D0), i = 0;
      while (i < K.length - 2 && p > K[i + 1].p) i++;
      var a = K[i], b = K[i + 1], t = sm((p - a.p) / (b.p - a.p));
      var da = a.d < 1000 ? a.d * folga : a.d, db = b.d < 1000 ? b.d * folga : b.d;
      return {
        x: lerp(a.a[0], b.a[0], t), y: lerp(a.a[1], b.a[1], t), z: lerp(a.a[2], b.a[2], t),
        d: Math.exp(lerp(Math.log(da), Math.log(db), t)), az: angulo(a.az, b.az, t), el: lerp(a.el, b.el, t)
      };
    }

    function tamanho(w, h, dpr) {
      largura = Math.max(2, w); altura = Math.max(2, h);
      renderer.setPixelRatio(dpr);
      renderer.setSize(largura, altura, false);
    }

    function aplicarCamera(ps, dx, dy) {
      var ce = Math.cos(ps.el * RAD);
      camera.aspect = largura / altura;
      camera.near = Math.max(0.5, ps.d * 0.02);
      camera.far = ps.d * 60 + 500;
      camera.position.set(ps.x + Math.sin(ps.az) * ce * ps.d, ps.y + Math.sin(ps.el * RAD) * ps.d, ps.z + Math.cos(ps.az) * ce * ps.d);
      camera.lookAt(ps.x, ps.y, ps.z);
      if (dx || dy) camera.setViewOffset(largura, altura, -dx * largura, dy * altura, largura, altura); else camera.clearViewOffset();
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      cena.fog.near = ps.d * 1.5 + 40;
      cena.fog.far = ps.d * 6.5 + 300;
    }

    function pintar(foco, destaque) {
      // foco: quanto alguma peça está em evidência (0 a 1); destaque: mapa id -> peso
      for (var id in PECAS) {
        var p = PECAS[id], k = destaque[id] || 0, apaga = Math.max(0, foco - k) * 0.36;
        p.k = k;
        for (var i = 0; i < p.mats.length; i++) {
          var m = p.mats[i];
          tmpC.copy(m.userData.base).multiplyScalar(1 - apaga);
          m.color.copy(tmpC).lerp(verdeLin, k);
          m.emissive.copy(verdeLin).multiplyScalar(k * 0.28);
        }
      }
    }

    function posicionar(u, E, extra) {
      // u: montagem (0 a 1); E: explosão bruta (0 a 1); extra: ajustes da batida em cena
      for (var i = 0; i < MOVEIS.length; i++) {
        var M = MOVEIS[i], a = u >= 1 ? 1 : sai((u - M.ini) / (M.fim - M.ini)), e = sm((E - M.atraso * 0.6) / (1 - M.atraso * 0.6));
        var o = M.obj;
        o.visible = a > 0.001;
        if (!o.visible) continue;
        var falta = 1 - a;
        o.position.set(M.base[0] + M.ex.x * e + M.cheg.x * falta, M.base[1] + M.ex.y * e + M.cheg.y * falta, M.base[2] + M.ex.z * e + M.cheg.z * falta);
        if (M.cresce) o.scale.setScalar(Math.max(0.001, a));
        var id = M.p.id;
        if (id !== 'terreno' && id !== 'fundacao') o.position.y += extra.sobe * e;
        if (id === 'telhado') { o.position.x += extra.telhadoX * e; o.position.z += extra.telhadoZ * e; }
        if (M === PECAS.porta.folha) o.rotation.y = -extra.porta * 0.95;
      }
    }

    function quadro(v) {
      var aspecto = largura / altura, emPe = aspecto < 0.9;
      var D0 = LARGURA_ESTADO / ((emPe ? 0.94 : 0.68) * 2 * Math.tan(15 * RAD) * aspecto);
      var folga = Math.max(1, 1.12 / aspecto);
      var ps, u, E, destaque = {}, foco = 0, extra = { sobe: 0, telhadoX: 0, telhadoZ: 0, porta: 0 }, luz = 0, soFortes = 0, varreK = 0, dx = emPe ? 0 : 0.16, dy = emPe ? 0.15 : 0;
      if (v.modo === 'explorar') {
        E = v.e; u = 1;
        ps = { x: 0, y: 2.0 + 3.4 * sm(E), z: 0, d: (46 + 30 * sm(E)) * folga, az: v.az, el: v.el };
        if (v.sel) { destaque[v.sel] = 1; foco = 0.7; }
        dx = 0; dy = emPe ? 0.04 : -0.03;
      } else {
        var p = v.p, calmo = v.calmo ? 0 : 1;
        ps = pose(p, D0, folga);
        ps.az += (Math.sin(v.t * 0.23) * 0.03 + (v.mx || 0) * 0.07) * calmo;
        ps.el = Math.max(4, Math.min(80, ps.el - (v.my || 0) * 3.2 * calmo + Math.sin(v.t * 0.17) * 0.5 * calmo));
        u = (p - MONTA[0]) / (MONTA[1] - MONTA[0]);
        E = c01((p - EXPLODE[0]) / (EXPLODE[1] - EXPLODE[0])) * (1 - c01((p - JUNTA[0]) / (JUNTA[1] - JUNTA[0])));
        PECAS_DA_HISTORIA.forEach(function (id) {
          var r = ROTEIRO[id], k = janela(p, r[0], r[1], 0.012);
          if (k > 0.001) { destaque[id] = k; if (k > foco) foco = k; }
        });
        var wi = janela(p, ROTEIRO.interior[0], ROTEIRO.interior[1], 0.02);
        extra.telhadoX = -3.4 * wi; extra.telhadoZ = -9.5 * wi;                       // o telhado sai da frente para os cômodos aparecerem
        extra.sobe = 2.4 * janela(p, ROTEIRO.fundacao[0], ROTEIRO.fundacao[1], 0.02);  // e tudo sobe um pouco para a fundação aparecer
        extra.porta = janela(p, ROTEIRO.porta[0] + 0.006, ROTEIRO.porta[1], 0.014);
        luz = janela(p, ROTEIRO.nota[0] - 0.004, ROTEIRO.nota[1] + 0.012, 0.012);
        soFortes = sm((p - 0.956) / 0.03);
        varreK = v.calmo ? 0 : (1 - sm((p - 0.016) / 0.03)) + sm((p - 0.975) / 0.02);
      }
      aplicarCamera(ps, dx, dy);
      var d = ps.d;
      // o que aparece em cada altura
      casa.visible = d < 5200 && u > 0;
      if (casa.visible) { posicionar(u, E, extra); pintar(foco, destaque); matVidro.emissive.copy(luzJanela).multiplyScalar(luz * 0.95); }
      uPontos.uAlfa.value = sm((d - 230) / 520);
      uPontos.uTam.value = lerp(1.7, 8, Math.pow(c01(Math.log(D0 / d) / Math.log(D0 / 2500)), 1.5)) * renderer.getPixelRatio();
      uPontos.uSo.value = soFortes;
      uPontos.uVarreK.value = varreK;
      uPontos.uVarre.value = (v.t || 0) * (DOIS_PI / 6.5);
      uVarre.uK.value = varreK;
      if (varre) { varre.visible = varreK > 0.01; varre.rotation.y = -uPontos.uVarre.value; }
      if (pontos) pontos.visible = brilho.visible = uPontos.uAlfa.value > 0.004;
      var kb = 1 - sm((d - 9e3) / 36e3);
      matRua.opacity = kb; matAvenida.opacity = kb; matAgua.opacity = kb;
      bairro.visible = kb > 0.004;
      matMuni.opacity = 0.1 * sm((d - 15e3) / 60e3);
      if (linhasMuni) linhasMuni.visible = matMuni.opacity > 0.004;
      ultimo.d = d; ultimo.p = v.p || 0;
      renderer.render(cena, camera);
    }

    /* ----- pontos da cena na tela, para as etiquetas da página */
    function naTela(vec) {
      vec.project(camera);
      return [(vec.x * 0.5 + 0.5) * largura, (0.5 - vec.y * 0.5) * altura, vec.z < 1 && vec.z > -1];
    }
    function ancora(id) {
      var p = PECAS[id];
      if (!p || !p.ancora || !p.ancora[0].obj.visible) return null;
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
    function pontoDaRua() {
      if (!rua) return null;
      return naTela(tmpV.set(15, 0, rua.z));
    }
    var raio = new THREE.Raycaster();
    function apontar(x, y) {
      if (!casa.visible) return null;
      casa.updateMatrixWorld(true);
      raio.setFromCamera({ x: x / largura * 2 - 1, y: 1 - y / altura * 2 }, camera);
      var melhor = null, dist = 1e9;
      for (var i = 0; i < MOVEIS.length; i++) {
        var M = MOVEIS[i];
        if (!M.obj.visible) continue;
        var h = raio.intersectObject(M.malha, false);
        if (h.length && h[0].distance < dist) { dist = h[0].distance; melhor = M.p; }
      }
      return melhor ? melhor.id : null;
    }

    try { renderer.compile(cena, camera); } catch (e) { /* compila no primeiro quadro */ }

    return {
      definirEstado: definirEstado, definirPontos: definirPontos, definirImovel: definirImovel,
      quadro: quadro, tamanho: tamanho, ancora: ancora, origem: origem, geo: geo, pontoDaRua: pontoDaRua, apontar: apontar,
      distancia: function () { return ultimo.d; },
      pecas: function () { return Object.keys(PECAS).map(function (id) { return { id: id, nome: PECAS[id].nome }; }); },
      renderer: renderer
    };
  }

  return { criar: criar, lerQuadrado: lerQuadrado, quadradosEmVolta: quadradosEmVolta, entorno: entorno, ROTEIRO: ROTEIRO };
})();
