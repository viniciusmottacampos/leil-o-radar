/* MCF On The Road: a história em 3D, presa à rolagem.
   Do mapa do Brasil até Curitiba, pelas ruas até a porta e para dentro do restaurante.
   Usa three.js r128. O mapa e as ruas são reais; restaurante, quarteirões e pontos são ilustrativos. */
(function () {
  'use strict';
  var raiz = document.documentElement;
  var palco = document.getElementById('historia'), pin = document.getElementById('h-pin'), tela = document.getElementById('gl');
  if (!palco || !pin || !tela) return;
  function semCena(e) { raiz.classList.add('sem-cena'); if (e && window.console) console.warn('MCF On The Road: a cena 3D não abriu.', e); }
  // o three.js vem do cdnjs; se não chegar, a página tenta a cópia que fica na pasta assets
  if (window.THREE) iniciar();
  else (function () { var s = document.createElement('script'); s.src = '/otr/assets/three.min.js'; s.onload = iniciar; s.onerror = function () { semCena(); }; document.head.appendChild(s); })();

  function iniciar() {
  var T = window.THREE, GEO = window.OTR_GEO, RU = window.OTR_RUAS;
  if (!T || !GEO || !RU) { semCena(); return; }
  var calmo = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  /* ---------- utilidades */
  var RAD = Math.PI / 180, VERDE = 0xb3f302;
  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sm(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function faixa(v, a, b) { return sm((v - a) / (b - a)); }           // 0 em a, 1 em b (a pode ser maior que b)
  function cor(hex) { return new T.Color(hex).convertSRGBToLinear(); }
  function rng(seed) { var a = seed >>> 0; return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function angCurto(d) { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
  function V(x, y, z) { return new T.Vector3(x, y, z); }

  /* ---------- roteiro: cenas, pesos e trechos da rolagem */
  var CENAS = [
    ['abertura', 'Início', 1], ['brasil', 'O Brasil', 1], ['parana', 'Paraná', 0.9], ['curitiba', 'Curitiba', 1.2],
    ['estrada', 'Na estrada', 1.3], ['chegando', 'Quase lá', 1.2], ['chegada', 'A chegada', 1.1], ['teto', 'A mesa', 1.6], ['parceiros', 'Parceiros MCF', 0.9],
    ['novatos', 'Novatos', 0.9], ['tema', 'O assunto', 1], ['anfitriao', 'O anfitrião', 1], ['cadeira', 'A sua cadeira', 1],
    ['paradas', 'Próximas paradas', 1.25]
  ];
  var ROTEIRO = {};
  (function () { var soma = 0, ac = 0; CENAS.forEach(function (c) { soma += c[2]; }); CENAS.forEach(function (c) { ROTEIRO[c[0]] = [ac / soma, (ac + c[2]) / soma]; ac += c[2]; }); })();
  function P(id, f) { var r = ROTEIRO[id]; return r[0] + (r[1] - r[0]) * f; }
  function F(id, p) { var r = ROTEIRO[id]; return (p - r[0]) / (r[1] - r[0]); }
  function janela(id, p, a, b, c, d) { var f = F(id, p); return sm((f - a) / (b - a)) * (1 - sm((f - c) / (d - c))); }
  function presenca(i, p) {
    var f = F(CENAS[i][0], p); if (f < -0.001 || f > 1.001) return 0;
    var ent = i === 0 ? 1 : sm(f / 0.14), sai = i === CENAS.length - 1 ? 1 : 1 - sm((f - 0.86) / 0.14);
    return Math.min(ent, sai);
  }

  /* ---------- renderizador */
  var renderer;
  try { renderer = new T.WebGLRenderer({ canvas: tela, antialias: true, alpha: false, powerPreference: 'high-performance' }); }
  catch (e) { semCena(e); return; }
  renderer.setClearColor(0x000000, 1);
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.toneMapping = T.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  var cena = new T.Scene();
  cena.fog = new T.Fog(0x000000, 1e9, 2e9);
  var camera = new T.PerspectiveCamera(30, 1, 1, 1e7);
  var W = 1, H = 1, retrato = false, DX = 0, DY = 0, escKm = 1;

  cena.add(new T.HemisphereLight(0xffffff, 0x60606a, 0.56));
  var sol = new T.DirectionalLight(0xffffff, 0.74), contra = new T.DirectionalLight(0xffffff, 0.2);
  cena.add(sol); cena.add(sol.target); cena.add(contra);

  /* ---------- mapa: Brasil, estados, Paraná, Curitiba */
  var PJ = GEO.proj;
  function ll(lon, lat) { return [(lon - PJ.lon0) * PJ.kx * 1000, -(lat - PJ.lat0) * PJ.ky * 1000]; }
  function camadaKm(c) { var u = c.u * 1000; return c.l.map(function (a) { var x = a[0], y = a[1], p = [[x * u, -y * u]], i; for (i = 2; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; p.push([x * u, -y * u]); } return p; }); }
  function deltaM(a, ini) { var U = RU.u, x = a[ini], z = a[ini + 1], p = [[x * U, z * U]], i; for (i = ini + 2; i < a.length; i += 2) { x += a[i]; z += a[i + 1]; p.push([x * U, z * U]); } return p; }
  function formaDe(p) { var s = new T.Shape(), i; s.moveTo(p[0][0], -p[0][1]); for (i = 1; i < p.length; i++) s.lineTo(p[i][0], -p[i][1]); return s; }
  function solto(g) { return g.index ? g.toNonIndexed() : g; }
  function chao(formas) { var g = new T.ShapeGeometry(formas); g.rotateX(-Math.PI / 2); return g; }

  var pais = camadaKm(GEO.pais), BR = { x0: 1e12, x1: -1e12, z0: 1e12, z1: -1e12 }, continente = pais[0];
  pais.forEach(function (p) { if (p.length > continente.length) continente = p; p.forEach(function (q) { if (q[0] < BR.x0) BR.x0 = q[0]; if (q[0] > BR.x1) BR.x1 = q[0]; if (q[1] < BR.z0) BR.z0 = q[1]; if (q[1] > BR.z1) BR.z1 = q[1]; }); });

  var mapa = new T.Group(); cena.add(mapa);
  (function () {
    // lateral da placa
    var pos = [], FUNDO = 90000;
    pais.forEach(function (p) { for (var i = 0; i < p.length; i++) { var a = p[i], b = p[(i + 1) % p.length]; pos.push(a[0], 0, a[1], b[0], 0, b[1], b[0], -FUNDO, b[1], a[0], 0, a[1], b[0], -FUNDO, b[1], a[0], -FUNDO, a[1]); } });
    var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    var lado = new T.Mesh(g, new T.MeshBasicMaterial({ color: cor(0x2e2e31), side: T.DoubleSide })); lado.renderOrder = -20; mapa.add(lado);
    var topo = new T.Mesh(chao(pais.map(formaDe)), new T.MeshBasicMaterial({ color: cor(0x19191b), depthWrite: false })); topo.renderOrder = -10; mapa.add(topo);
  })();
  function tracos(listas, hex, fechado) {
    var pos = [], i;
    listas.forEach(function (p) { for (i = 1; i < p.length; i++) pos.push(p[i - 1][0], 0, p[i - 1][1], p[i][0], 0, p[i][1]); if (fechado) pos.push(p[p.length - 1][0], 0, p[p.length - 1][1], p[0][0], 0, p[0][1]); });
    var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    var m = new T.LineSegments(g, new T.LineBasicMaterial({ color: cor(hex), transparent: true, opacity: 1, depthTest: false, depthWrite: false, fog: false }));
    m.renderOrder = -8; mapa.add(m); return m;
  }
  var cwbP = camadaKm(GEO.cwb);
  var prP = camadaKm(GEO.pr);
  var prCheio = new T.Mesh(chao(prP.map(formaDe)), new T.MeshBasicMaterial({ color: cor(0x2a2a2e), transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }));
  prCheio.renderOrder = -9.5; mapa.add(prCheio);
  var lDiv = tracos(camadaKm(GEO.divisas), 0x58585d, false);
  var lMun = tracos(camadaKm(GEO.mun), 0x4c4c51, false);
  var lPais = tracos(pais, 0x6e6e73, true);
  var lPr = tracos(prP, 0xd2d2d7, true);
  var cwbCheio = new T.Mesh(chao(cwbP.map(formaDe)), new T.MeshBasicMaterial({ color: cor(0x3d5208), transparent: true, opacity: 0, depthTest: false, depthWrite: false, fog: false }));
  cwbCheio.renderOrder = -9; mapa.add(cwbCheio);
  var lCwb = tracos(cwbP, VERDE, true);

  /* ---------- pontos: os parceiros pelo país (posições ilustrativas, puxadas pelas cidades grandes) */
  var NM = 360, masc = new Uint8Array(NM * NM);
  (function () {
    var p = continente, j, i, k, z, xs, a, b, i0, i1;
    for (j = 0; j < NM; j++) {
      z = BR.z0 + (j + 0.5) / NM * (BR.z1 - BR.z0); xs = [];
      for (i = 0; i < p.length; i++) { a = p[i]; b = p[(i + 1) % p.length]; if ((a[1] > z) !== (b[1] > z)) xs.push(a[0] + (z - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
      xs.sort(function (m, n) { return m - n; });
      for (k = 0; k + 1 < xs.length; k += 2) { i0 = Math.ceil((xs[k] - BR.x0) / (BR.x1 - BR.x0) * NM - 0.5); i1 = Math.floor((xs[k + 1] - BR.x0) / (BR.x1 - BR.x0) * NM - 0.5); for (i = Math.max(0, i0); i <= i1 && i < NM; i++) masc[j * NM + i] = 1; }
    }
  })();
  function noBrasil(x, z) { var i = Math.floor((x - BR.x0) / (BR.x1 - BR.x0) * NM), j = Math.floor((z - BR.z0) / (BR.z1 - BR.z0) * NM); return i >= 0 && j >= 0 && i < NM && j < NM && masc[j * NM + i] === 1; }
  // lon, lat, peso, capital, nome
  var CID = [
    [-46.63, -23.55, 21, 1, 'São Paulo'], [-43.2, -22.91, 12, 1, 'Rio de Janeiro'], [-43.94, -19.92, 5.5, 1, 'Belo Horizonte'], [-47.93, -15.78, 4.3, 1, 'Brasília'],
    [-51.23, -30.03, 4.2, 1, 'Porto Alegre'], [-38.54, -3.73, 4, 1, 'Fortaleza'], [-34.88, -8.05, 4, 1, 'Recife'], [-38.5, -12.97, 3.9, 1, 'Salvador'],
    [-49.27, -25.43, 3.8, 2, 'Curitiba'], [-47.06, -22.91, 3.2, 0, ''], [-60.02, -3.12, 2.3, 1, 'Manaus'], [-49.25, -16.68, 2.6, 1, 'Goiânia'],
    [-48.5, -1.46, 2.2, 1, 'Belém'], [-40.31, -20.32, 2, 1, 'Vitória'], [-48.55, -27.59, 1.3, 1, 'Florianópolis'], [-35.21, -5.79, 1.4, 1, 'Natal'],
    [-34.86, -7.12, 1.2, 1, 'João Pessoa'], [-35.74, -9.67, 1.1, 1, 'Maceió'], [-37.07, -10.91, 0.9, 1, 'Aracaju'], [-44.3, -2.53, 1.4, 1, 'São Luís'],
    [-42.8, -5.09, 1.1, 1, 'Teresina'], [-54.62, -20.44, 0.9, 1, 'Campo Grande'], [-56.1, -15.6, 0.9, 1, 'Cuiabá'], [-63.9, -8.76, 0.5, 1, 'Porto Velho'],
    [-67.81, -9.97, 0.4, 1, 'Rio Branco'], [-51.07, 0.03, 0.4, 1, 'Macapá'], [-60.67, 2.82, 0.4, 1, 'Boa Vista'], [-48.33, -10.18, 0.3, 1, 'Palmas'],
    [-47.81, -21.18, 0.9, 0, ''], [-48.28, -18.92, 0.8, 0, ''], [-51.16, -23.31, 0.9, 0, 'Londrina'], [-51.94, -23.42, 0.8, 0, 'Maringá'],
    [-48.85, -26.3, 0.9, 0, ''], [-51.18, -29.17, 0.6, 0, ''], [-38.97, -12.27, 0.6, 0, ''], [-43.35, -21.76, 0.6, 0, ''],
    [-45.89, -23.18, 1, 0, ''], [-47.46, -23.5, 0.9, 0, ''], [-53.46, -24.96, 0.4, 0, 'Cascavel'], [-54.59, -25.55, 0.3, 0, 'Foz do Iguaçu'],
    [-50.16, -25.09, 0.4, 0, 'Ponta Grossa'], [-51.46, -25.39, 0.2, 0, 'Guarapuava'], [-49.38, -20.82, 0.5, 0, ''], [-35.88, -7.23, 0.5, 0, ''],
    [-40.5, -9.39, 0.4, 0, ''], [-47.49, -5.53, 0.3, 0, ''], [-54.71, -2.44, 0.3, 0, ''], [-52.62, -27.1, 0.3, 0, ''],
    [-52.34, -31.77, 0.4, 0, ''], [-40.84, -14.86, 0.4, 0, ''], [-43.86, -16.73, 0.4, 0, ''], [-54.81, -22.22, 0.3, 0, ''],
    [-55.5, -11.86, 0.2, 0, ''], [-49.13, -5.37, 0.3, 0, ''], [-49.07, -26.92, 0.5, 0, ''], [-46.33, -23.96, 1, 0, ''], [-49.06, -22.31, 0.5, 0, '']
  ];
  var pontos, uPontos = { uA: { value: 1 }, uEsc: { value: 1 }, uPx: { value: 1 } };
  (function () {
    var NP = 15000, R = rng(15000), pos = new Float32Array(NP * 3), tipo = new Float32Array(NP), tam = new Float32Array(NP), n = 0, soma = 0, i, k, c, q, x, z, r, a, s, t;
    function poe(px, pz) { pos[n * 3] = px; pos[n * 3 + 1] = 0; pos[n * 3 + 2] = pz; tipo[n] = R() < 0.16 ? 1 : 0; tam[n] = 0.7 + R() * 0.8; n++; }
    CID.forEach(function (ci) { soma += ci[2]; });
    for (i = 0; i < CID.length; i++) {
      c = CID[i]; q = ll(c[0], c[1]); k = Math.round(NP * 0.74 * c[2] / soma); s = (30 + 38 * Math.sqrt(c[2])) * 1000;
      for (; k > 0 && n < NP; k--) for (t = 0; t < 6; t++) { r = Math.sqrt(-2 * Math.log(1 - R() * 0.9999)) * s; a = R() * 6.2832; x = q[0] + Math.cos(a) * r; z = q[1] + Math.sin(a) * r; if (noBrasil(x, z)) { poe(x, z); break; } }
    }
    for (t = 0; n < NP && t < 400000; t++) { x = lerp(BR.x0, BR.x1, R()); z = lerp(BR.z0, BR.z1, R()); if (!noBrasil(x, z)) continue; if (R() > clamp((x / 1000 + 1500) / 1900, 0.05, 1)) continue; poe(x, z); }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos.subarray(0, n * 3), 3)); g.setAttribute('tipo', new T.BufferAttribute(tipo.subarray(0, n), 1)); g.setAttribute('tam', new T.BufferAttribute(tam.subarray(0, n), 1));
    pontos = new T.Points(g, new T.ShaderMaterial({
      uniforms: uPontos, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: 'attribute float tipo; attribute float tam; uniform float uEsc; uniform float uPx; varying float vT;\nvoid main(){ vT = tipo; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uEsc * tam / -mv.z, 1.25, 5.5) * uPx; }',
      fragmentShader: 'uniform float uA; varying float vT;\nvoid main(){ float r = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.3, r); vec3 c = mix(vec3(0.82, 0.82, 0.85), vec3(0.702, 0.953, 0.008), vT); gl_FragColor = vec4(c, a * uA * mix(0.5, 0.95, vT)); }'
    }));
    pontos.renderOrder = -7; pontos.frustumCulled = false; mapa.add(pontos);
  })();

  /* ---------- Curitiba: ruas reais, áreas e o caminho até a porta */
  var CH = RU.chegada, DEST = V(CH.x, 0, CH.z), RUA0 = V(CH.rua[0], 0, CH.rua[1]);
  var CHAO = cor(0x19191b);
  function distDest(x, z) { return Math.hypot(x - CH.x, z - CH.z); }
  // fita: tira de triângulos ao longo de uma linha, com emenda em esquadria
  function fita(p, meia, y, corL, r0, r1, pos, col) {
    var n = p.length, i, a, b, ox = [], oz = [], nx, nz, l, mx, mz, d, k;
    for (i = 0; i < n; i++) {
      var ax = 0, az = 0, bx = 0, bz = 0;
      if (i > 0) { ax = p[i][0] - p[i - 1][0]; az = p[i][1] - p[i - 1][1]; l = Math.hypot(ax, az) || 1; ax /= l; az /= l; }
      if (i < n - 1) { bx = p[i + 1][0] - p[i][0]; bz = p[i + 1][1] - p[i][1]; l = Math.hypot(bx, bz) || 1; bx /= l; bz /= l; }
      if (i === 0) { ax = bx; az = bz; } if (i === n - 1) { bx = ax; bz = az; }
      nx = -(az + bz); nz = ax + bx; l = Math.hypot(nx, nz) || 1; mx = nx / l; mz = nz / l; d = Math.max(0.5, mx * -az + mz * ax);
      ox.push(mx * meia / d); oz.push(mz * meia / d);
    }
    function v(i, s) { var x = p[i][0] + ox[i] * s, z = p[i][1] + oz[i] * s; pos.push(x, y, z); if (col) { k = r1 ? 1 - sm((distDest(x, z) - r0) / (r1 - r0)) : 1; col.push(lerp(CHAO.r, corL.r, k), lerp(CHAO.g, corL.g, k), lerp(CHAO.b, corL.b, k)); } }
    for (i = 0; i < n - 1; i++) { v(i, 1); v(i + 1, 1); v(i, -1); v(i, -1); v(i + 1, 1); v(i + 1, -1); }
  }
  var cidade = new T.Group(); cena.add(cidade);
  var mVias, mAreas;
  (function () {
    var MEIA = [3.2, 4.6, 6.2, 8.2], COR = [cor(0x242427), cor(0x2c2c30), cor(0x3a3a3f), cor(0x4b4b51)], grupos = [[[], []], [[], []]];
    RU.vias.forEach(function (v) { var c = v[0], g = grupos[c >= 2 ? 1 : 0]; fita(deltaM(v, 1), MEIA[c], c >= 2 ? 0.07 : 0.05, COR[c], c >= 2 ? 1500 : 1050, c >= 2 ? 2700 : 1850, g[0], g[1]); });
    mVias = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
    grupos.forEach(function (gr, i) { var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(gr[0], 3)); g.setAttribute('color', new T.Float32BufferAttribute(gr[1], 3)); var m = new T.Mesh(g, mVias); m.renderOrder = -6 + i; cidade.add(m); });
    // áreas: verde, calçadão e água
    var CA = [cor(0x1b2a1e), cor(0x232326), cor(0x131d2b)], pos = [], col = [];
    RU.areas.forEach(function (a) {
      var p = deltaM(a, 1), g, arr, i, k, c = CA[a[0]];
      try { g = new T.ShapeGeometry(formaDe(p)); } catch (e) { return; }
      g = solto(g); arr = g.attributes.position.array;
      for (i = 0; i < arr.length; i += 3) { var x = arr[i], z = -arr[i + 1]; k = 1 - sm((distDest(x, z) - 1000) / 850); pos.push(x, 0.02, z); col.push(lerp(CHAO.r, c.r, k), lerp(CHAO.g, c.g, k), lerp(CHAO.b, c.b, k)); }
    });
    mAreas = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide });
    var ga = new T.BufferGeometry(); ga.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); ga.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    var ma = new T.Mesh(ga, mAreas); ma.renderOrder = -7; cidade.add(ma);
  })();

  var rota = deltaM(RU.rota, 0), rotaAc = [0], LROTA, rotaCx = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
  (function () { for (var i = 0; i < rota.length; i++) { if (i) rotaAc.push(rotaAc[i - 1] + Math.hypot(rota[i][0] - rota[i - 1][0], rota[i][1] - rota[i - 1][1])); var q = rota[i]; rotaCx.x0 = Math.min(rotaCx.x0, q[0]); rotaCx.x1 = Math.max(rotaCx.x1, q[0]); rotaCx.z0 = Math.min(rotaCx.z0, q[1]); rotaCx.z1 = Math.max(rotaCx.z1, q[1]); } LROTA = rotaAc[rotaAc.length - 1]; })();
  function naRota(s, o) {
    s = clamp(s, 0, LROTA); var a = 0, b = rotaAc.length - 1, m;
    while (b - a > 1) { m = (a + b) >> 1; if (rotaAc[m] <= s) a = m; else b = m; }
    var t = (s - rotaAc[a]) / ((rotaAc[b] - rotaAc[a]) || 1); o.x = lerp(rota[a][0], rota[b][0], t); o.y = 0; o.z = lerp(rota[a][1], rota[b][1], t); return o;
  }
  var uRota = { uL: { value: 3 }, uAte: { value: 0 }, uCarro: { value: 0 }, uA: { value: 0 } }, mRota;
  (function () {
    var n = rota.length, pos = [], lado = [], uu = [], ss = [], idx = [], i, ax, az, bx, bz, l, nx, nz, d;
    for (i = 0; i < n; i++) {
      ax = az = bx = bz = 0;
      if (i > 0) { ax = rota[i][0] - rota[i - 1][0]; az = rota[i][1] - rota[i - 1][1]; l = Math.hypot(ax, az) || 1; ax /= l; az /= l; }
      if (i < n - 1) { bx = rota[i + 1][0] - rota[i][0]; bz = rota[i + 1][1] - rota[i][1]; l = Math.hypot(bx, bz) || 1; bx /= l; bz /= l; }
      if (i === 0) { ax = bx; az = bz; } if (i === n - 1) { bx = ax; bz = az; }
      nx = -(az + bz); nz = ax + bx; l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; d = Math.max(0.88, nx * -az + nz * ax);
      pos.push(rota[i][0], 0.12, rota[i][1], rota[i][0], 0.12, rota[i][1]); lado.push(nx / d, nz / d, -nx / d, -nz / d); uu.push(rotaAc[i], rotaAc[i]); ss.push(1, -1);
      if (i < n - 1) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    var g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('lado', new T.Float32BufferAttribute(lado, 2)); g.setAttribute('u', new T.Float32BufferAttribute(uu, 1)); g.setAttribute('s', new T.Float32BufferAttribute(ss, 1)); g.setIndex(idx);
    mRota = new T.Mesh(g, new T.ShaderMaterial({
      uniforms: uRota, transparent: true, depthWrite: false, side: T.DoubleSide,
      vertexShader: 'attribute vec2 lado; attribute float u; attribute float s; uniform float uL; varying float vU; varying float vS;\nvoid main(){ vU = u; vS = s; vec3 p = position + vec3(lado.x, 0.0, lado.y) * uL; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }',
      fragmentShader: 'uniform float uAte; uniform float uCarro; uniform float uA; uniform float uL; varying float vU; varying float vS;\nvoid main(){ if (vU > uAte) discard; float borda = smoothstep(1.0, 0.7, abs(vS)); float feito = 1.0 - smoothstep(uCarro - uL * 2.0, uCarro, vU); float ponta = smoothstep(uAte - uL * 14.0, uAte, vU) * step(uCarro, 0.5); vec3 c = vec3(0.702, 0.953, 0.008) * mix(1.0, 0.36, feito) + vec3(0.25) * ponta; gl_FragColor = vec4(c, uA * borda * mix(1.0, 0.7, feito)); }'
    }));
    mRota.renderOrder = -4; mRota.frustumCulled = false; cidade.add(mRota);
  })();

  /* ---------- quarteirões ilustrativos e prédios mapeados: crescem quando o carro chega perto */
  var uCar = { value: new T.Vector2(1e7, 1e7) }, uRaio = { value: new T.Vector2(250, 470) }, blocos = new T.Group(); cidade.add(blocos);
  function cresce(mat) {
    mat.onBeforeCompile = function (sh) {
      sh.uniforms.uCar = uCar; sh.uniforms.uRaio = uRaio;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 centro;\nuniform vec2 uCar;\nuniform vec2 uRaio;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat gk = 1.0 - smoothstep(uRaio.x, uRaio.y, distance(centro, uCar));\ntransformed.y *= gk * gk * (3.0 - 2.0 * gk);');
    };
    return mat;
  }
  (function () {
    var cx = RU.caixas, nb = cx.length / 6, U = RU.u, base = solto(new T.BoxGeometry(1, 1, 1)), bp, bn, R = rng(77), pos = [], nor = [], cen = [], col = [], lp = [], lc = [], i, j;
    base.translate(0, 0.5, 0); bp = base.attributes.position.array; bn = base.attributes.normal.array;
    for (i = 0; i < nb; i++) {
      var x = cx[i * 6] * U, z = cx[i * 6 + 1] * U, w = cx[i * 6 + 2] / 2, d = cx[i * 6 + 3] / 2, h = cx[i * 6 + 4] / 2, a = cx[i * 6 + 5] / 1000, cs = Math.cos(a), sn = Math.sin(a), tom = 0.048 + R() * 0.04;
      for (j = 0; j < bp.length; j += 3) {
        var lx = bp[j] * w, lz = bp[j + 2] * d;
        pos.push(x + lx * cs - lz * sn, bp[j + 1] * h, z + lx * sn + lz * cs); nor.push(bn[j] * cs - bn[j + 2] * sn, bn[j + 1], bn[j] * sn + bn[j + 2] * cs); cen.push(x, z); col.push(tom, tom, tom * 1.07);
      }
      var q = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(function (c) { return [x + c[0] * cs - c[1] * sn, z + c[0] * sn + c[1] * cs]; });
      for (j = 0; j < 4; j++) { var q0 = q[j], q1 = q[(j + 1) % 4]; lp.push(q0[0], h, q0[1], q1[0], h, q1[1], q0[0], 0, q0[1], q0[0], h, q0[1]); lc.push(x, z, x, z, x, z, x, z); }
    }
    RU.predios.forEach(function (b) {
      var p = deltaM(b, 1), h = Math.max(8, b[0]), g, arr, nr, cxm = 0, czm = 0, k;
      p.forEach(function (q) { cxm += q[0]; czm += q[1]; }); cxm /= p.length; czm /= p.length;
      try { g = new T.ExtrudeGeometry(formaDe(p), { depth: h, bevelEnabled: false }); } catch (e) { return; }
      g.rotateX(-Math.PI / 2); g = solto(g); arr = g.attributes.position.array; nr = g.attributes.normal.array;
      for (k = 0; k < arr.length; k += 3) { pos.push(arr[k], arr[k + 1], arr[k + 2]); nor.push(nr[k], nr[k + 1], nr[k + 2]); cen.push(cxm, czm); col.push(0.1, 0.1, 0.108); }
    });
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('centro', new T.Float32BufferAttribute(cen, 2)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    var m = new T.Mesh(g, cresce(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }))); m.frustumCulled = false; blocos.add(m);
    var gl = new T.BufferGeometry(); gl.setAttribute('position', new T.Float32BufferAttribute(lp, 3)); gl.setAttribute('centro', new T.Float32BufferAttribute(lc, 2));
    var l = new T.LineSegments(gl, cresce(new T.LineBasicMaterial({ color: cor(0xb4b4bc), transparent: true, opacity: 0.3 }))); l.frustumCulled = false; blocos.add(l);
  })();

  /* ---------- peças de maquete */
  function caixa(w, h, d, x, y, z) { var g = new T.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }
  function cil(rt, rb, h, seg, x, y, z) { var g = new T.CylinderGeometry(rt, rb, h, seg); g.translate(x, y, z); return g; }
  function juntar(geos) {
    var n = 0, i, g, lista = [];
    for (i = 0; i < geos.length; i++) { g = geos[i].index ? geos[i].toNonIndexed() : geos[i]; lista.push(g); n += g.attributes.position.count; }
    var pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), o = 0;
    for (i = 0; i < lista.length; i++) { pos.set(lista[i].attributes.position.array, o); nor.set(lista[i].attributes.normal.array, o); o += lista[i].attributes.position.count * 3; }
    var out = new T.BufferGeometry(); out.setAttribute('position', new T.BufferAttribute(pos, 3)); out.setAttribute('normal', new T.BufferAttribute(nor, 3)); return out;
  }
  var materiais = [];
  function novoMat(hex, o) {
    var m = new T.MeshStandardMaterial({ color: cor(hex), roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    if (o && o.transp) m.transparent = true;
    m.userData.base = m.color.clone(); m.userData.foco = o && o.foco || ''; m.userData.mesa = !!(o && o.mesa); m.userData.fora = !!(o && o.fora); materiais.push(m); return m;
  }
  function novaLinha(op) { return new T.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: op === undefined ? 0.26 : op }); }
  var linhaPadrao = novaLinha();
  function peca(pai, geos, mat, o) {
    o = o || {}; var g = geos.isBufferGeometry ? geos : juntar(geos), grupo = new T.Group(), malha = new T.Mesh(g, mat);
    malha.castShadow = o.sombra !== false; malha.receiveShadow = true; grupo.add(malha);
    if (o.linhas !== false) grupo.add(new T.LineSegments(o.arestas || new T.EdgesGeometry(g, 28), o.linha || linhaPadrao));
    pai.add(grupo); return grupo;
  }
  var letreiros = [];
  function texto(larg, alt, desenha) {
    var c = document.createElement('canvas'); c.width = larg; c.height = alt; desenha(c.getContext('2d'), larg, alt);
    var t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    letreiros.push(function () { var x = c.getContext('2d'); x.clearRect(0, 0, larg, alt); desenha(x, larg, alt); t.needsUpdate = true; }); return t;
  }
  var FONTE = '"SF Pro Display", "Inter", "Helvetica Neue", Helvetica, Arial, sans-serif';

  /* ---------- o restaurante (modelo ilustrativo) */
  var rest = new T.Group(); rest.position.copy(DEST); rest.rotation.y = CH.ang; cena.add(rest); rest.updateMatrixWorld(true);
  function noMundo(x, y, z) { return rest.localToWorld(V(x, y, z)); }
  var HX = 10, HZ = 5, Y0 = 0.2, ALT = 4.2, MX = -0.2, NLADO = 15, PASSO = 0.62, CAD_Z = 0.95;
  var mClay = novoMat(0xececf0), mPiso = novoMat(0x2a2a2e), mCalcada = novoMat(0xc9c9cf, { fora: true }), mFora = novoMat(0xececf0, { fora: true }), mMesa = novoMat(0xf5f5f7, { mesa: true }), mLouca = novoMat(0xffffff, { mesa: true }), mJogo = novoMat(0x2c2c30, { mesa: true }), mLustre = novoMat(0xececf0, { mesa: true }), mEscuro = novoMat(0x1d1d1f);
  var mCadP = novoMat(0xececf0, { foco: 'parceiros', mesa: true }), mCadN = novoMat(0xececf0, { foco: 'novatos', mesa: true }), mCadH = novoMat(0xececf0, { foco: 'anfitriao', mesa: true }), mCadS = novoMat(0xececf0, { foco: 'cadeira', mesa: true });
  var mTeto = novoMat(0xececf0, { transp: true }), lTeto = novaLinha(), mFrente = novoMat(0xececf0, { transp: true }), lFrente = novaLinha();
  var mVidro = new T.MeshStandardMaterial({ color: cor(0x1d1d1f), roughness: 0.25, metalness: 0.3, transparent: true, opacity: 0.66 });
  var mVerde = new T.MeshStandardMaterial({ color: cor(VERDE), emissive: cor(VERDE), emissiveIntensity: 0.45, roughness: 0.6 });
  var mLuz = new T.MeshStandardMaterial({ color: cor(0xffffff), emissive: cor(0xfff4d6), emissiveIntensity: 0.9, roughness: 0.6 });
  var verdeLin = cor(VERDE), brancoLin = cor(0xffffff);

  // piso escuro, calçada clara e paredes fixas (a do fundo é ripada, como a sala das fotos)
  peca(rest, [caixa(HX * 2 + 0.6, Y0, HZ * 2 + 0.6, 0, Y0 / 2, 0)], mPiso, { linhas: false });
  peca(rest, [caixa(HX * 2 + 7, 0.15, 5.05, 0, 0.075, HZ + 2.675)], mCalcada, { sombra: false });
  (function () {
    var g = [caixa(HX * 2, ALT, 0.3, 0, Y0 + ALT / 2, -HZ + 0.15), caixa(0.3, ALT, HZ * 2 - 0.6, -HX + 0.15, Y0 + ALT / 2, 0), caixa(0.3, ALT, HZ * 2 - 0.6, HX - 0.15, Y0 + ALT / 2, 0)], x;
    for (x = -HX + 0.62; x < HX - 0.5; x += 0.5) g.push(caixa(0.08, ALT - 0.9, 0.07, x, Y0 + 0.45 + (ALT - 0.9) / 2, -HZ + 0.335));
    peca(rest, g, mClay);
  })();
  // aparador ao fundo e bar à direita
  peca(rest, [caixa(5.2, 0.9, 0.5, -2.2, Y0 + 0.45, -HZ + 0.75), caixa(0.7, 1.1, 3.6, 7.6, Y0 + 0.55, -2.4), caixa(0.36, 2.3, 4.2, HX - 0.5, Y0 + 1.15, -2.4), cil(0.2, 0.2, 0.74, 14, 6.75, Y0 + 0.37, -3.5), cil(0.2, 0.2, 0.74, 14, 6.75, Y0 + 0.37, -2.4), cil(0.2, 0.2, 0.74, 14, 6.75, Y0 + 0.37, -1.3)], mClay);
  // frente: vidro à esquerda, porta e parede cega com o letreiro à direita (some quando o teto sobe)
  var frente = new T.Group(); rest.add(frente);
  (function () {
    var zf = HZ - 0.15, xv = 3.4, lv = xv + HX, cv = (xv - HX) / 2, hv = ALT - 1.05, xp = 4.5, xc = 5.8, k;
    var g = [caixa(HX - xc, ALT, 0.3, (xc + HX) / 2, Y0 + ALT / 2, zf), caixa(lv, 0.5, 0.3, cv, Y0 + 0.25, zf), caixa(xc + HX, 0.55, 0.3, (xc - HX) / 2, Y0 + ALT - 0.275, zf)];
    for (k = 0; k <= 6; k++) g.push(caixa(0.14, hv, 0.22, Math.max(-HX + 0.07, -HX + k * lv / 6), Y0 + 0.5 + hv / 2, zf));
    g.push(caixa(0.16, ALT - 0.55, 0.36, xp - 1.08, Y0 + (ALT - 0.55) / 2, zf), caixa(2.3, 0.16, 0.36, xp, Y0 + 2.78, zf), caixa(3.3, 0.14, 1.7, xp, Y0 + 3.0, zf + 0.9));
    peca(frente, g, mFrente, { linha: lFrente });
    frente.add(new T.Mesh(juntar([caixa(lv - 0.2, hv, 0.05, cv, Y0 + 0.5 + hv / 2, zf), caixa(2.0, 2.6, 0.05, xp, Y0 + 1.36, zf), caixa(2.0, ALT - 3.5, 0.05, xp, Y0 + 2.86 + (ALT - 3.5) / 2, zf)]), mVidro));
    var placa = new T.Mesh(new T.PlaneGeometry(3.7, 0.72), new T.MeshBasicMaterial({ transparent: true, map: texto(1040, 200, function (c, w, h) {
      c.fillStyle = '#1d1d1f'; c.fillRect(0, 0, w, h); c.fillStyle = '#b3f302'; c.beginPath(); c.arc(92, h / 2, 26, 0, 6.2832); c.fill();
      c.fillStyle = '#f5f5f7'; c.font = '600 84px ' + FONTE; c.textBaseline = 'middle'; c.fillText('MCF On The Road', 150, h / 2 + 4);
    }) }));
    placa.position.set((xc + HX) / 2, Y0 + 2.55, HZ + 0.02); frente.add(placa); frente.userData.placa = placa;
  })();
  // teto: laje, platibanda e máquinas
  var teto = new T.Group(); rest.add(teto);
  (function () {
    var yt = Y0 + ALT, lx = HX * 2 + 1.6, lz = HZ * 2 + 1.8, cz = 0.3;
    peca(teto, [caixa(lx, 0.35, lz, 0, yt + 0.175, cz), caixa(lx, 0.5, 0.25, 0, yt + 0.6, cz + lz / 2 - 0.125), caixa(lx, 0.5, 0.25, 0, yt + 0.6, cz - lz / 2 + 0.125), caixa(0.25, 0.5, lz - 0.5, -lx / 2 + 0.125, yt + 0.6, cz), caixa(0.25, 0.5, lz - 0.5, lx / 2 - 0.125, yt + 0.6, cz),
      caixa(2.2, 0.9, 1.4, 6.6, yt + 0.8, -2.8), caixa(2.2, 0.9, 1.4, 3.8, yt + 0.8, -2.8), caixa(6, 0.25, 2.4, -3.4, yt + 0.475, 0.8)], mTeto, { linha: lTeto });
  })();
  // luminárias sobre a mesa: sobem na vista explodida
  var lustres = new T.Group(); rest.add(lustres);
  (function () {
    var yt = Y0 + ALT, g = [], i, x;
    for (i = 0; i < 5; i++) { x = MX - 3.84 + i * 1.92; g.push(caixa(0.025, 1.45, 0.025, x, yt - 0.725, 0), cil(0.13, 0.3, 0.3, 20, x, yt - 1.6, 0)); }
    peca(lustres, g, mLustre, { sombra: false });
    for (i = 0; i < 5; i++) { x = MX - 3.84 + i * 1.92; lustres.add(new T.Mesh(cil(0.11, 0.26, 0.04, 16, x, yt - 1.74, 0), mLuz)); }
  })();
  // mesa: base fixa, tampo e louça sobem na vista explodida
  var COMP = NLADO * PASSO + 0.3, tampo, louca, jogo;
  (function () {
    var g = [], i, x;
    for (i = 0; i < 5; i++) { x = MX - COMP / 2 + 0.55 + i * (COMP - 1.1) / 4; g.push(caixa(0.08, 0.72, 0.08, x, Y0 + 0.36, 0.4), caixa(0.08, 0.72, 0.08, x, Y0 + 0.36, -0.4), caixa(0.06, 0.06, 0.8, x, Y0 + 0.2, 0)); }
    g.push(caixa(COMP - 1.2, 0.06, 0.06, MX, Y0 + 0.2, 0));
    peca(rest, g, mMesa);
    tampo = peca(rest, [caixa(COMP, 0.07, 1.12, MX, Y0 + 0.755, 0)], mMesa);
    var gl = [], gj = [], s, z;
    for (i = 0; i < NLADO; i++) for (s = -1; s <= 1; s += 2) {
      x = MX - COMP / 2 + 0.15 + PASSO / 2 + i * PASSO; z = s * 0.34;
      gj.push(caixa(0.44, 0.012, 0.3, x, Y0 + 0.797, z)); gl.push(cil(0.13, 0.1, 0.022, 20, x, Y0 + 0.815, z), cil(0.034, 0.028, 0.11, 10, x + 0.19 * s, Y0 + 0.86, z - s * 0.17));
    }
    gj.push(caixa(0.3, 0.012, 0.44, MX - COMP / 2 + 0.24, Y0 + 0.797, 0)); gl.push(cil(0.13, 0.1, 0.022, 20, MX - COMP / 2 + 0.24, Y0 + 0.815, 0));
    jogo = peca(rest, gj, mJogo, { linhas: false, sombra: false }); louca = peca(rest, gl, mLouca, { sombra: false });
  })();
  // cadeiras: 15 de parceiros, 15 de novatos (intercaladas), a poltrona da cabeceira e a que pode ser sua
  var cadeiras = [], SUA_I = 9, cadSua, cadHost, cadP0, cadN0, aro;
  (function () {
    var g = juntar([caixa(0.46, 0.05, 0.44, 0, 0.45, 0), caixa(0.46, 0.5, 0.05, 0, 0.74, -0.215), caixa(0.04, 0.43, 0.04, 0.2, 0.215, 0.19), caixa(0.04, 0.43, 0.04, -0.2, 0.215, 0.19), caixa(0.04, 0.43, 0.04, 0.2, 0.215, -0.19), caixa(0.04, 0.43, 0.04, -0.2, 0.215, -0.19)]), ar = new T.EdgesGeometry(g, 28), i, s, x, c, tipo, mat;
    for (s = 1; s >= -1; s -= 2) for (i = 0; i < NLADO; i++) {
      x = MX - COMP / 2 + 0.15 + PASSO / 2 + i * PASSO; tipo = ((i + (s > 0 ? 0 : 1)) % 2 === 0) ? 'P' : 'N';
      if (s > 0 && i === SUA_I) tipo = 'S';
      mat = tipo === 'P' ? mCadP : tipo === 'S' ? mCadS : mCadN;
      c = peca(rest, g, mat, { arestas: ar }); c.position.set(x, Y0, s * CAD_Z); c.rotation.y = s > 0 ? Math.PI : 0;
      cadeiras.push({ g: c, tipo: tipo, x: x, s: s }); if (tipo === 'S') cadSua = cadeiras[cadeiras.length - 1];
      if (s > 0 && i === 4) cadP0 = cadeiras[cadeiras.length - 1]; if (s > 0 && i === 5) cadN0 = cadeiras[cadeiras.length - 1];
    }
    // poltrona da cabeceira: mais larga, espaldar alto e braços
    var gh = [caixa(0.58, 0.07, 0.52, 0, 0.46, 0), caixa(0.58, 0.78, 0.07, 0, 0.88, -0.26), caixa(0.05, 0.43, 0.05, 0.25, 0.215, 0.22), caixa(0.05, 0.43, 0.05, -0.25, 0.215, 0.22), caixa(0.05, 0.43, 0.05, 0.25, 0.215, -0.22), caixa(0.05, 0.43, 0.05, -0.25, 0.215, -0.22),
      caixa(0.06, 0.05, 0.5, 0.29, 0.7, 0), caixa(0.06, 0.05, 0.5, -0.29, 0.7, 0), caixa(0.06, 0.2, 0.06, 0.29, 0.59, 0.22), caixa(0.06, 0.2, 0.06, -0.29, 0.59, 0.22)];
    c = peca(rest, gh, mCadH); c.position.set(MX - COMP / 2 - 0.66, Y0, 0); c.rotation.y = Math.PI / 2;
    cadHost = { g: c, tipo: 'H', x: MX - COMP / 2 - 0.66, s: 0 }; cadeiras.push(cadHost);
    aro = new T.Mesh(new T.RingGeometry(0.78, 0.86, 64), new T.MeshBasicMaterial({ color: cor(VERDE), transparent: true, opacity: 0, depthWrite: false, side: T.DoubleSide }));
    aro.rotation.x = -Math.PI / 2; aro.position.set(cadHost.x, Y0 + 0.015, 0); rest.add(aro);
  })();
  // telão na parede da esquerda, atrás da cabeceira
  var mTela = new T.MeshBasicMaterial({ map: texto(1360, 760, function (c, w, h) {
    c.fillStyle = '#0b0b0c'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#a1a1a6'; c.font = '500 44px ' + FONTE; c.textBaseline = 'alphabetic'; c.fillText('MCF On The Road, Curitiba', 84, 124);
    c.fillStyle = '#f5f5f7'; c.font = '600 82px ' + FONTE; c.fillText('O futuro da construção', 84, 330);
    c.fillStyle = '#b3f302'; c.font = '700 300px ' + FONTE; c.fillText('2027', 70, 630);
    c.fillStyle = '#b3f302'; c.fillRect(84, 668, 250, 10);
  }) });
  (function () {
    peca(rest, [caixa(0.1, 2.14, 3.64, -HX + 0.35, Y0 + 2.3, 0)], mEscuro);
    var t = new T.Mesh(new T.PlaneGeometry(3.4, 1.9), mTela); t.rotation.y = Math.PI / 2; t.position.set(-HX + 0.41, Y0 + 2.3, 0); rest.add(t);
  })();
  // vasos ao lado da porta
  (function () {
    var copa = solto(new T.IcosahedronGeometry(0.62, 1)); copa.computeVertexNormals();
    var c1 = copa.clone(); c1.translate(2.75, 1.35, HZ + 1.0); var c2 = copa.clone(); c2.translate(6.25, 1.35, HZ + 1.0);
    peca(rest, [caixa(0.62, 0.7, 0.62, 2.75, 0.5, HZ + 1.0), caixa(0.62, 0.7, 0.62, 6.25, 0.5, HZ + 1.0), c1, c2], mFora);
  })();

  /* ---------- praça: árvores de maquete nas áreas verdes de verdade em frente */
  (function () {
    var verdes = RU.areas.filter(function (a) { return a[0] === 0; }).map(function (a) { return deltaM(a, 1); }).filter(function (p) { return p.some(function (q) { return distDest(q[0], q[1]) < 190; }); });
    function dentro(x, z) { for (var k = 0; k < verdes.length; k++) { var p = verdes[k], c = false, i, j; for (i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; if (c) return true; } return false; }
    var R = rng(4970), postas = [], geos = [], t, lx, lz, w, ok, i, e, copa, s;
    for (t = 0; t < 2600 && postas.length < 54; t++) {
      lx = lerp(-92, 92, R()); lz = lerp(15, 118, R());
      if (Math.abs(lx) < 20 + lz * 0.3 && lz < 88) continue;            // corredor livre para a câmera
      w = noMundo(lx, 0, lz); if (!dentro(w.x, w.z)) continue;
      ok = true; for (i = 0; i < postas.length; i++) if (Math.hypot(postas[i][0] - lx, postas[i][1] - lz) < 7.5) { ok = false; break; }
      if (!ok) continue; postas.push([lx, lz]); e = 0.8 + R() * 0.7;
      copa = solto(new T.IcosahedronGeometry(1.9 * e, 1)); copa.scale(1, 1.18, 1); copa.rotateY(R() * 6.28); copa.computeVertexNormals(); copa.translate(lx, 1.5 + 2.2 * e, lz);
      geos.push(cil(0.12, 0.17, 1.9, 7, lx, 0.95, lz), copa);
    }
    // duas árvores na calçada, nas pontas
    for (s = -1; s <= 1; s += 2) { copa = solto(new T.IcosahedronGeometry(1.5, 1)); copa.scale(1, 1.15, 1); copa.computeVertexNormals(); copa.translate(s * 12.4, 3.3, HZ + 3.9); geos.push(cil(0.1, 0.14, 2, 7, s * 12.4, 1, HZ + 3.9), copa); }
    if (geos.length) peca(rest, geos, mFora, { linhas: false });
    var sombra = new T.Mesh(new T.PlaneGeometry(260, 260), new T.ShadowMaterial({ opacity: 0.42, transparent: true, depthWrite: false }));
    sombra.rotation.x = -Math.PI / 2; sombra.position.set(0, 0.16, 40); sombra.receiveShadow = true; sombra.renderOrder = -3; rest.add(sombra);
  })();

  /* ---------- o carro */
  var carro = new T.Group(); cena.add(carro);
  (function () {
    var roda = function (x, z) { var g = new T.CylinderGeometry(0.33, 0.33, 0.24, 16); g.rotateX(Math.PI / 2); g.translate(x, 0.33, z); return g; };
    peca(carro, [caixa(4.3, 0.6, 1.8, 0, 0.58, 0), caixa(2.36, 0.06, 1.66, -0.25, 1.44, 0)], novoMat(0xf5f5f7));
    peca(carro, [caixa(2.3, 0.54, 1.6, -0.25, 1.14, 0), roda(1.35, 0.86), roda(1.35, -0.86), roda(-1.35, 0.86), roda(-1.35, -0.86)], novoMat(0x1d1d1f), { linhas: false });
    var f = new T.Mesh(juntar([caixa(2.36, 0.03, 0.4, -0.25, 1.485, 0)]), mVerde); carro.add(f);
    var farol = new T.Mesh(juntar([caixa(0.06, 0.13, 0.32, 2.16, 0.64, 0.62), caixa(0.06, 0.13, 0.32, 2.16, 0.64, -0.62)]), mLuz); carro.add(farol);
  })();

  /* ---------- etiquetas presas a pontos do 3D */
  var marcas = [], vt = V(0, 0, 0);
  function marca(el, pos, vis) { var m = { el: el, p: pos, vis: vis, on: false }; marcas.push(m); return m; }
  function criar(pai, classe, txt) { var d = document.createElement('div'); d.className = 'marca-3d ' + classe; d.innerHTML = txt; pai.appendChild(d); return d; }
  var ctx = { p: 0, km: 1e4, pr: [], nav: 0 };
  (function () {
    var pe = document.getElementById('h-estados'), pc = document.getElementById('h-cidades'), pb = document.getElementById('h-bairros');
    if (pe) GEO.ufs.forEach(function (u) { if (u[0] === 'DF') return; marca(criar(pe, 'etiq uf', '<span>' + u[0] + '</span>'), V(u[1] * 1000, 0, -u[2] * 1000), function (c) { return faixa(c.km, 2600, 4600) * 0.9; }); });
    if (pc) CID.forEach(function (c) { if (!c[4] || c[3] !== 0) return; var q = ll(c[0], c[1]); marca(criar(pc, 'etiq cidade', '<span>' + c[4] + '</span>'), V(q[0], 0, q[1]), function (x) { return faixa(x.km, 260, 520) * faixa(x.km, 2300, 1500); }); });
    if (pb) RU.bairros.forEach(function (b) { marca(criar(pb, 'etiq bairro', '<span>' + b[0] + '</span>'), V(b[1], 0, b[2]), function (x) { return faixa(x.km, 2.3, 3.4) * faixa(x.km, 15, 8.5); }); });
  })();
  var pino = document.getElementById('h-pino'), pinoTxt = pino && pino.querySelector('span');
  if (pino) marca(pino, DEST.clone(), function (c) { return faixa(c.km, 7, 20); }).vira = 190;
  function etiqueta(id, pos, visFn) { var el = document.getElementById(id); if (el) marca(el, pos, visFn).vira = 150; }
  var iCena = {}; CENAS.forEach(function (c, i) { iCena[c[0]] = i; });
  function naCena(id) { return function (c) { return c.pr[iCena[id]]; }; }
  etiqueta('h-mesa', noMundo(MX + 2.6, Y0 + 2.75, 0), function (c) { return c.pr[iCena.teto] * sm((F('teto', c.p) - 0.5) / 0.14); });
  etiqueta('h-tampo', noMundo(MX - 3.6, Y0 + 1.72, 0.56), function (c) { return c.pr[iCena.teto] * sm((F('teto', c.p) - 0.56) / 0.14); });
  etiqueta('h-parc', noMundo(cadP0.x, Y0 + 1.5, CAD_Z + 0.55), function (c) { return c.pr[iCena.parceiros] * sm((F('parceiros', c.p) - 0.25) / 0.2); });
  etiqueta('h-nov', noMundo(cadN0.x, Y0 + 1.5, CAD_Z + 0.55), function (c) { return c.pr[iCena.novatos] * sm((F('novatos', c.p) - 0.25) / 0.2); });
  etiqueta('h-host', noMundo(cadHost.x, Y0 + 1.45, 0), function (c) { return c.pr[iCena.anfitriao] * sm((F('anfitriao', c.p) - 0.25) / 0.2); });
  etiqueta('h-sua', noMundo(cadSua.x, Y0 + 1.5, CAD_Z + 0.75), function (c) { return c.pr[iCena.cadeira] * sm((F('cadeira', c.p) - 0.3) / 0.2); });
  etiqueta('h-porta', noMundo(4.5, Y0 + 4.75, HZ + 0.2), function (c) { return c.pr[iCena.chegada] * sm((F('chegada', c.p) - 0.4) / 0.2); });
  var navEl = document.getElementById('h-nav'), navTxt = navEl && navEl.querySelector('b'), navM = null, navAnt = '';
  if (navEl) { navM = marca(navEl, V(0, 0, 0), function (c) { return c.nav; }); navM.vira = 110; }
  function faltaTxt(m) { if (m < 25) return 'Chegou'; if (m < 1000) return (Math.round(m / 10) * 10) + ' m'; return (m / 1000).toFixed(1).replace('.', ',') + ' km'; }
  // próximas paradas: interrogações que pulam de capital em capital
  var misterio = [], capitais = CID.filter(function (c) { return c[3] === 1; }).map(function (c) { var q = ll(c[0], c[1]); return V(q[0], 0, q[1]); });
  (function () {
    var pm = document.getElementById('h-misterio'), R = rng(2027), i, livres = capitais.map(function (_, k) { return k; });
    if (!pm) return;
    function sorteia() { return livres.splice(Math.floor(R() * livres.length), 1)[0]; }
    for (i = 0; i < 6; i++) (function () {
      var k = sorteia(), m = marca(criar(pm, 'alfinete misterio', '<i></i><span>?</span>'), capitais[k].clone(), function (c) { return c.pr[iCena.paradas] * sm((F('paradas', c.p) - 0.3) / 0.25) * m.fase; });
      m.k = k; m.fase = 1; misterio.push(m);
    })();
    var vez = 0;
    setInterval(function () {
      if (calmo || !ctx.pr[iCena.paradas] || F('paradas', ctx.p) < 0.4) return;
      var m = misterio[vez++ % misterio.length]; m.fase = 0; rotulos();
      setTimeout(function () { var k = sorteia(); livres.push(m.k); m.k = k; m.p.copy(capitais[k]); m.fase = 1; rotulos(); }, 420);
    }, 1300);
  })();

  /* ---------- câmera: quadros por cena */
  var K = [], BRc = V((BR.x0 + BR.x1) / 2, 0, (BR.z0 + BR.z1) / 2), BRw = BR.x1 - BR.x0, BRh = BR.z1 - BR.z0;
  var rotaMeio = V((rotaCx.x0 + rotaCx.x1) / 2, 0, (rotaCx.z0 + rotaCx.z1) / 2);
  function distancia(larg, alt) { var th = Math.tan(15 * RAD), tw = th * (W / H), fw = retrato ? 0.9 : 0.5, fh = retrato ? 0.5 : 0.78; return Math.max(larg / (2 * tw * fw), (alt || 0) / (2 * th * fh)); }
  function novaPose() { return { a: V(0, 0, 0), d: 1, az: 0, el: 1 }; }
  function mistura(A, B, t, o) {
    var dd = Math.exp(lerp(Math.log(A.d), Math.log(B.d), t)), tm = t, raz = A.d > B.d ? A.d / B.d : B.d / A.d;
    if (raz > 4) tm = (A.d - dd) / (A.d - B.d);                           // o alvo anda junto com a distância
    o.a.lerpVectors(A.a, B.a, tm); o.d = dd; o.az = A.az + angCurto(B.az - A.az) * t; o.el = lerp(A.el, B.el, t); return o;
  }
  var pA = V(0, 0, 0), pB = V(0, 0, 0), larga = novaPose(), perto = novaPose(), carroPos = V(0, 0, 0), carroRumo = 0;
  function dirige(f, o) {
    var s = sm(f), sL = s * LROTA, falta = LROTA - sL;
    naRota(sL, perto.a); naRota(sL - 170, pA); naRota(sL + 60, pB);
    var azC = Math.atan2(-(pB.x - pA.x), -(pB.z - pA.z));
    perto.d = (retrato ? 1.5 : 1) * (112 + 0.42 * falta); perto.az = angCurto(azC) * sm((s - 0.06) / 0.4); perto.el = lerp(58, 31, sm(s / 0.62)) * RAD;
    larga.a.copy(rotaMeio); larga.d = distancia((rotaCx.x1 - rotaCx.x0) * 1.3 + 500, (rotaCx.z1 - rotaCx.z0) * 1.1 + 400); larga.az = 0; larga.el = 62 * RAD;
    return mistura(larga, perto, sm(s / 0.24), o);
  }
  function quadroK(p, alvo, d, az, elGraus) { K.push({ p: p, a: alvo.clone(), d: d, az: az, el: elGraus * RAD }); }
  function montarQuadros() {
    K.length = 0; var th = CH.ang, dBR = distancia(BRw * 1.0, BRh * 0.82), q, a, b, c;
    quadroK(0, BRc, dBR, 0, 55); quadroK(P('abertura', 0.72), BRc, dBR, 0, 55);
    a = retrato ? V(BRc.x + BRw * 0.02, 0, BRc.z + BRh * 0.04) : V(BRc.x + BRw * 0.07, 0, BRc.z + BRh * 0.1); b = dBR * (retrato ? 0.86 : 0.74); quadroK(P('brasil', 0.3), a, b, 6 * RAD, 61); quadroK(P('brasil', 0.76), a, b, 6 * RAD, 61);
    q = ll(-51.6, -24.75); a = V(q[0], 0, q[1]); b = distancia(780e3, 470e3); quadroK(P('parana', 0.34), a, b, 0, 62); quadroK(P('parana', 0.8), a, b, 0, 62);
    b = distancia(44e3, 40e3); quadroK(P('curitiba', 0.22), DEST, b, 0, 64); quadroK(P('curitiba', 0.42), DEST, b, 0, 64);
    quadroK(P('curitiba', 0.72), rotaMeio, distancia(9e3, 7e3), 0, 62);
    c = dirige(0, novaPose()); K.push({ p: P('curitiba', 1), a: c.a.clone(), d: c.d, az: c.az, el: c.el });
    c = dirige(1, novaPose()); K.push({ p: P('chegando', 1), a: c.a.clone(), d: c.d, az: c.az, el: c.el });
    function par(id, f0, f1, alvo, d, az, el) { quadroK(P(id, f0), alvo, d, az, el); quadroK(P(id, f1), alvo, d, az, el); }
    if (retrato) {
      par('chegada', 0.5, 0.86, noMundo(6.1, 2.2, 3.5), distancia(14.8, 20), th + 0.42, 13);
      par('teto', 0.26, 0.4, noMundo(0, 1.6, 0), distancia(13.5, 27), th + 1.3, 44);
      par('teto', 0.62, 0.88, noMundo(MX, 1.9, 0), distancia(6.4, 15), th + 1.2, 30);
      par('parceiros', 0.3, 0.82, noMundo(MX, 0.9, 0), distancia(5.6, 13.5), th + 1.26, 52);
      par('novatos', 0.3, 0.82, noMundo(MX, 0.9, 0), distancia(5.6, 13.5), th + 1.0, 50);
      par('tema', 0.3, 0.82, noMundo(-7, 1.9, 0), distancia(6.4, 9), th + 1.42, 17);
      par('anfitriao', 0.3, 0.82, noMundo(cadHost.x, 1.15, 0), distancia(3.5, 5), th + 1.2, 24);
      par('cadeira', 0.3, 0.82, noMundo(cadSua.x, 0.95, CAD_Z + 0.5), distancia(2.9, 4.2), th - 0.45, 34);
    } else {
      par('chegada', 0.5, 0.86, noMundo(0.6, 2.2, 2.5), distancia(25.5, 11), th + 0.5, 12);
      par('teto', 0.26, 0.4, noMundo(0, 2.3, 0), distancia(26.5, 17), th + 0.38, 42);
      par('teto', 0.62, 0.88, noMundo(MX + 0.4, 1.9, 0), distancia(15.5, 7.4), th + 0.44, 24);
      par('parceiros', 0.3, 0.82, noMundo(MX, 0.9, 0), distancia(13.6, 8), th + 0.24, 48);
      par('novatos', 0.3, 0.82, noMundo(MX, 0.9, 0), distancia(13.6, 8), th - 0.22, 45);
      par('tema', 0.3, 0.82, noMundo(-6.4, 1.9, 0), distancia(10.5, 6), th + 0.9, 17);
      par('anfitriao', 0.3, 0.82, noMundo(cadHost.x + 0.5, 1.1, 0), distancia(6, 3.6), th + 0.6, 25);
      par('cadeira', 0.3, 0.82, noMundo(cadSua.x - 0.3, 0.9, CAD_Z + 0.7), distancia(5, 2.9), th + 0.78, 31);
    }
    quadroK(P('paradas', 0.5), BRc, dBR * 0.97, 0, 66); quadroK(1, BRc, dBR * 0.97, 0, 66);
  }
  var poseAtual = novaPose();
  function pose(p, o) {
    var e0 = ROTEIRO.estrada[0], e1 = ROTEIRO.chegando[1], i;
    if (p > e0 && p < e1) return dirige((p - e0) / (e1 - e0), o);
    for (i = 0; i < K.length - 1; i++) if (p <= K[i + 1].p) break;
    i = Math.min(i, K.length - 2); var A = K[i], B = K[i + 1];
    return mistura(A, B, sm((p - A.p) / ((B.p - A.p) || 1)), o);
  }
  function aplicarCamera(ps) {
    var ce = Math.cos(ps.el);
    camera.position.set(ps.a.x + Math.sin(ps.az) * ce * ps.d, ps.a.y + Math.sin(ps.el) * ps.d, ps.a.z + Math.cos(ps.az) * ce * ps.d);
    camera.near = Math.max(0.25, ps.d * 0.02); camera.far = ps.d * 60 + 4000; camera.up.set(0, 1, 0); camera.lookAt(ps.a);
    camera.setViewOffset(W, H, -DX * W, DY * H, W, H); camera.updateMatrixWorld();
    cena.fog.near = ps.d * 1.5 + 40; cena.fog.far = ps.d * 6.5 + 300;
  }

  /* ---------- estado das peças por ponto da rolagem */
  var S = {}, corTmp = new T.Color();
  function estado(p, t) {
    S.teto = sm(F('teto', p) / 0.36);
    S.abre = sm((F('teto', p) - 0.4) / 0.24) * (1 - sm(F('parceiros', p) / 0.34));
    S.parc = janela('parceiros', p, 0.08, 0.36, 0.84, 1.02);
    S.nov = janela('novatos', p, 0.08, 0.36, 0.84, 1.02);
    S.corP = sm((F('parceiros', p) - 0.04) / 0.3);
    S.tela = 0.3 + 0.7 * sm((F('tema', p) + 0.15) / 0.4);
    S.host = janela('anfitriao', p, 0.05, 0.32, 0.86, 1.04);
    S.sua = sm((F('cadeira', p) - 0.06) / 0.32);
    S.pulso = calmo ? 0.5 : 0.5 + 0.5 * Math.sin(t / 420);
    S.foco = { parceiros: S.parc, novatos: S.nov, anfitriao: S.host, cadeira: janela('cadeira', p, 0.05, 0.32, 0.9, 1.1), tema: janela('tema', p, 0.05, 0.3, 0.86, 1.04) * 0.6 };
    S.somaFoco = S.foco.parceiros + S.foco.novatos + S.foco.anfitriao + S.foco.cadeira + S.foco.tema;
  }
  function posicionar() {
    var i, c, fora, k;
    teto.position.y = 8.5 * S.teto; mTeto.opacity = 1 - sm(S.teto / 0.85); lTeto.opacity = 0.26 * mTeto.opacity; teto.visible = mTeto.opacity > 0.01;
    k = sm((S.teto - 0.1) / 0.6); frente.position.y = -1.6 * k; mFrente.opacity = 1 - k; lFrente.opacity = 0.26 * (1 - k); mVidro.opacity = 0.7 * (1 - k); frente.visible = k < 0.99;
    if (frente.userData.placa) frente.userData.placa.material.opacity = 1 - k;
    tampo.position.y = 0.95 * S.abre; louca.position.y = jogo.position.y = 2.0 * S.abre; lustres.position.y = 1.7 * S.abre;
    aro.material.opacity = S.host; aro.visible = S.host > 0.01; aro.scale.setScalar(1 + 0.06 * S.pulso * S.host);
    for (i = 0; i < cadeiras.length; i++) {
      c = cadeiras[i]; fora = 0.8 * S.abre;
      if (c.tipo === 'P') fora += 0.5 * S.parc; else if (c.tipo === 'N') fora += 0.5 * S.nov; else if (c.tipo === 'S') fora += 0.5 * S.nov * (1 - S.sua) + 0.8 * S.sua;
      if (c.tipo === 'H') { c.g.position.x = c.x - (0.8 * S.abre + 0.3 * S.host); aro.position.x = c.g.position.x; }
      else { c.g.position.z = c.s * (CAD_Z + fora); if (c.tipo === 'S') c.g.rotation.y = Math.PI - 0.6 * S.sua; }
    }
  }
  function pintar() {
    var i, m, dim, f, k;
    for (i = 0; i < materiais.length; i++) {
      m = materiais[i]; f = m.userData.foco; dim = 0.52 * clamp(S.somaFoco - (f ? S.foco[f] : 0) + (m.userData.mesa ? 0 : S.abre * 0.9), 0, 1);
      if (m.userData.fora) dim = Math.max(dim, 0.82 * sm((S.teto - 0.35) / 0.65));
      if (m === mCadP) { k = S.corP; m.color.copy(m.userData.base).lerp(verdeLin, k).multiplyScalar(1 - dim * 0.75); m.emissive.copy(verdeLin).multiplyScalar(k * (0.16 + 0.2 * S.parc)); }
      else if (m === mCadS) { k = S.sua; m.color.copy(m.userData.base).lerp(verdeLin, k).multiplyScalar(1 - dim); m.emissive.copy(verdeLin).multiplyScalar(k * (0.22 + 0.3 * S.pulso)); }
      else if (m === mCadH) { m.color.copy(m.userData.base).multiplyScalar(1 - dim); m.emissive.copy(brancoLin).multiplyScalar(0.22 * S.host); }
      else if (m === mCadN) { m.color.copy(m.userData.base).multiplyScalar(1 - dim); m.emissive.copy(brancoLin).multiplyScalar(0.2 * S.nov); }
      else m.color.copy(m.userData.base).multiplyScalar(1 - dim);
    }
    mTela.color.setScalar(S.tela);
  }

  /* ---------- textos e trilha */
  var copias = [].slice.call(pin.querySelectorAll('.copy[data-cena]')).map(function (el) { return { el: el, i: iCena[el.getAttribute('data-cena')], on: null }; });
  var trilha = document.getElementById('h-trilha'), botoes = [], cenaAtual = -1;
  if (trilha) CENAS.forEach(function (c, i) {
    var b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', c[1]); b.title = c[1];
    b.addEventListener('click', function () { irPara(c[0], i === 0 ? 0 : 0.56); }); trilha.appendChild(b); botoes.push(b);
  });
  function irPara(id, f) { var r = palco.getBoundingClientRect(), topo = r.top + (window.pageYOffset || raiz.scrollTop), tot = palco.offsetHeight - H; window.scrollTo({ top: topo + P(id, f === undefined ? 0.56 : f) * tot, behavior: calmo ? 'auto' : 'smooth' }); }
  [].slice.call(document.querySelectorAll('[data-go]')).forEach(function (a) { a.addEventListener('click', function (e) { var id = a.getAttribute('data-go'); if (ROTEIRO[id]) { e.preventDefault(); irPara(id); } }); });
  // teclado: quando o foco cai num botão de uma cena fora da tela, a rolagem vai até ela
  copias.forEach(function (c) { c.el.addEventListener('focusin', function () { if (!c.on && c.i !== undefined) irPara(CENAS[c.i][0], c.i === 0 ? 0 : 0.56); }); });
  function textos(p) {
    var i, c, a, melhor = -1, ma = 0;
    for (i = 0; i < CENAS.length; i++) { ctx.pr[i] = presenca(i, p); if (ctx.pr[i] > ma) { ma = ctx.pr[i]; melhor = i; } }
    for (i = 0; i < copias.length; i++) {
      c = copias[i]; a = c.i === undefined ? 0 : ctx.pr[c.i]; var f = F(CENAS[c.i][0], p);
      c.el.style.opacity = a.toFixed(3); c.el.style.setProperty('--y', ((1 - a) * (f < 0.5 ? 26 : -26)).toFixed(1) + 'px');
      if ((a > 0.5) !== c.on) { c.on = a > 0.5; c.el.classList.toggle('on', c.on); }
    }
    if (melhor !== cenaAtual) { cenaAtual = melhor; for (i = 0; i < botoes.length; i++) botoes[i].setAttribute('aria-current', i === melhor ? 'true' : 'false'); pin.setAttribute('data-cena', melhor >= 0 ? CENAS[melhor][0] : ''); }
  }
  function rotulos() {
    var i, m, a, x, y;
    for (i = 0; i < marcas.length; i++) {
      m = marcas[i]; a = m.vis(ctx);
      if (a > 0.01) { vt.copy(m.p).project(camera); if (vt.z > 1 || vt.z < -1 || Math.abs(vt.x) > 1.15 || Math.abs(vt.y) > 1.15) a = 0; }
      if (a > 0.01) { x = (vt.x * 0.5 + 0.5) * W; y = (-vt.y * 0.5 + 0.5) * H; m.el.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)'; m.el.style.opacity = a.toFixed(3); if (!m.on) { m.on = true; m.el.style.visibility = 'visible'; }
        if (m.vira) { var es = x > W - m.vira; if (es !== m.esq) { m.esq = es; m.el.classList.toggle('esq', es); } } }
      else if (m.on) { m.on = false; m.el.style.opacity = '0'; m.el.style.visibility = 'hidden'; }
    }
  }

  /* ---------- um quadro */
  var prog = 0, alvoP = 0, sujo = true, vivo = false, pronto = false, textoPino = '', t0 = null, intro = calmo ? 1 : 0;
  function quadro(t) {
    var p = prog, ps = pose(p, poseAtual), km = ps.d / 1000 * escKm, i, s, f, e0 = ROTEIRO.estrada[0], e1 = ROTEIRO.chegando[1];
    if (intro < 1) {
      if (t0 === null && t > 0) t0 = t;
      if (t0 !== null) intro = clamp((t - t0) / 1900, 0, 1);
      if (p > 0.012) intro = 1;
    }
    var ei = 1 - Math.pow(1 - intro, 3);
    if (ei < 1) { ps.d *= 1 + 0.5 * (1 - ei); ps.el -= 0.2 * (1 - ei); ps.az -= 0.22 * (1 - ei); }
    aplicarCamera(ps); ctx.p = p; ctx.km = km;
    textos(p);
    // camadas do mapa
    uPontos.uA.value = faixa(km, 250, 900) * lerp(0.5, 1, faixa(km, 1500, 4200)) * ei; pontos.visible = uPontos.uA.value > 0.005;
    uPontos.uEsc.value = 13000 * H / (2 * Math.tan(15 * RAD));
    lDiv.material.opacity = 0.9 * faixa(km, 60, 300); lDiv.visible = lDiv.material.opacity > 0.01;
    lMun.material.opacity = 0.85 * faixa(km, 35, 120) * faixa(km, 2600, 1500); lMun.visible = lMun.material.opacity > 0.01;
    lPais.material.opacity = faixa(km, 20, 120); lPais.visible = lPais.material.opacity > 0.01;
    s = faixa(km, 60, 240) * faixa(km, 3900, 2300); lPr.material.opacity = 0.9 * s; lPr.visible = prCheio.visible = s > 0.01; prCheio.material.opacity = 0.85 * s;
    s = faixa(km, 2.6, 7) * faixa(km, 2100, 1000); lCwb.material.opacity = s; lCwb.visible = cwbCheio.visible = s > 0.01; cwbCheio.material.opacity = 0.55 * s * faixa(km, 42, 80);
    s = faixa(km, 34, 11); mVias.opacity = mAreas.opacity = s; cidade.visible = s > 0.005;
    var perto3 = ps.d < 9000; blocos.visible = perto3; rest.visible = perto3; carro.visible = perto3;
    sol.castShadow = ps.d < 1400;
    // caminho e carro
    f = (p - e0) / (e1 - e0); var sCar = sm(clamp(f, 0, 1)) * LROTA;
    uRota.uAte.value = LROTA * sm((F('curitiba', p) - 0.4) / 0.5); uRota.uCarro.value = f > 0 ? sCar : 0;
    uRota.uA.value = faixa(km, 20, 8) * (1 - 0.6 * sm((F('chegada', p) - 0.2) / 0.5)) * (1 - sm(F('teto', p) / 0.3) * (1 - sm((F('paradas', p) - 0.05) / 0.2))); uRota.uL.value = Math.max(1.5, ps.d * 0.0052); mRota.visible = uRota.uA.value > 0.01 && uRota.uAte.value > 1;
    naRota(sCar, carroPos); naRota(sCar - 2.5, pA); naRota(sCar + 2.5, pB);
    ctx.nav = sm((f - 0.07) / 0.08) * (1 - sm((F('chegada', p) - 0.1) / 0.25));
    if (navM) { navM.p.set(carroPos.x, 2.4 * Math.max(1, ps.d / 240), carroPos.z); var nt = faltaTxt(LROTA - sCar); if (nt !== navAnt && navTxt) { navAnt = nt; navTxt.textContent = nt; navEl.classList.toggle('chegou', nt === 'Chegou'); } }
    if (sCar > LROTA - 2.5) { pB.x = carroPos.x + CH.dir[0]; pB.z = carroPos.z + CH.dir[1]; pA.copy(carroPos); }
    carroRumo = Math.atan2(-(pB.z - pA.z), pB.x - pA.x);
    carro.position.copy(carroPos); carro.rotation.y = carroRumo; s = Math.max(1, ps.d / 240) * sm((F('curitiba', p) - 0.86) / 0.14) * (1 - sm((F('teto', p) - 0.3) / 0.16)); carro.scale.setScalar(Math.max(0.001, s)); if (s < 0.01) carro.visible = false;
    uCar.value.set(carroPos.x, carroPos.z);
    // maquete
    estado(p, t || 0); posicionar(); pintar();
    vivo = intro < 1 || (!calmo && S.sua > 0.02 && F('paradas', p) < 0.25);
    if (pinoTxt) { var tx = p < ROTEIRO.parana[0] ? 'Curitiba' : 'Curitiba, 15 de março'; if (tx !== textoPino) { textoPino = tx; pinoTxt.textContent = tx; } }
    renderer.render(cena, camera);
    rotulos();
    if (!pronto) { pronto = true; raiz.classList.add('cena-pronta'); }
  }

  /* ---------- medidas, rolagem e laço */
  function medir() { var r = palco.getBoundingClientRect(), tot = palco.offsetHeight - H; alvoP = tot > 0 ? clamp(-r.top / tot, 0, 1) : 0; }
  var larguraAnt = 0;
  function ajustar() {
    var w = pin.clientWidth || window.innerWidth, toque = 'ontouchstart' in window;
    if (!toque || Math.abs(w - larguraAnt) > 2 || !larguraAnt) raiz.style.setProperty('--vh', window.innerHeight + 'px');
    larguraAnt = w; W = w; H = pin.clientHeight || window.innerHeight; retrato = W / H < 0.9;
    DX = retrato ? 0 : (W < 900 ? 0.15 : 0.185); DY = retrato ? 0.12 : 0;
    escKm = Math.min(1.25, Math.tan(15 * RAD) * (W / H) * (retrato ? 0.9 : 0.5) / 0.2382);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.setSize(W, H, false); uPontos.uPx.value = renderer.getPixelRatio();
    camera.aspect = W / H; montarQuadros(); medir(); sujo = true; pedir();
  }
  var rodando = false, tAnt = 0;
  function pedir() { if (!rodando) { rodando = true; requestAnimationFrame(passo); } }
  function passo(t) {
    rodando = false; var dif = alvoP - prog, dt = Math.min(120, Math.max(4, t - tAnt)); tAnt = t;
    // suavização pelo tempo (igual em telas de 60 Hz, 120 Hz ou aparelhos lentos)
    if (Math.abs(dif) > 0.00003) { prog += dif * (calmo ? 1 : 1 - Math.exp(-dt / 95)); sujo = true; } else if (dif !== 0) { prog = alvoP; sujo = true; }
    if (sujo || vivo) { sujo = false; quadro(t); }
    if (Math.abs(alvoP - prog) > 0.00003 || vivo) pedir();
  }
  // luz: sol de frente e de lado, com sombra só em volta do restaurante
  (function () {
    var c = noMundo(0, 0, 4), d = noMundo(-26, 46, 38).sub(c).normalize();
    sol.position.copy(c).addScaledVector(d, 140); sol.target.position.copy(c); sol.target.updateMatrixWorld();
    sol.shadow.mapSize.set(2048, 2048); var sc = sol.shadow.camera; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 320; sc.updateProjectionMatrix(); sol.shadow.bias = -0.0005; sol.shadow.normalBias = 0.03;
    var e = noMundo(30, 20, -30).sub(c).normalize(); contra.position.copy(c).addScaledVector(e, 100); contra.target.position.copy(c); cena.add(contra.target);
  })();
  try { ajustar(); quadro(0); } catch (e) { semCena(e); return; }
  window.addEventListener('scroll', function () { medir(); pedir(); }, { passive: true });
  window.addEventListener('resize', ajustar);
  window.addEventListener('orientationchange', function () { larguraAnt = 0; setTimeout(ajustar, 120); });
  tela.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
  tela.addEventListener('webglcontextrestored', function () { sujo = true; pedir(); });
  prog = alvoP; sujo = true; pedir();
  if (document.fonts && document.fonts.load) {
    Promise.all([document.fonts.load('600 84px Inter'), document.fonts.load('700 300px Inter'), document.fonts.load('500 44px Inter')]).then(function () { letreiros.forEach(function (f) { f(); }); sujo = true; pedir(); }, function () {});
  }
  window.OTR = { roteiro: ROTEIRO, P: P, ir: function (p) { intro = 1; prog = alvoP = clamp(p, 0, 1); sujo = false; quadro(performance.now()); }, irPara: irPara, estado: function () { return { prog: prog, alvo: alvoP, intro: intro, vivo: vivo, cena: pin.getAttribute('data-cena') }; } };
  }
})();
