// Dublê do window.claude para os testes: usuário, banco em memória, arquivos e o Claude respondendo uma matrícula pronta.
(function () {
  var banco = new Map(), n = 0, pedidos = [];
  window.__dubles = { banco: banco, pedidos: pedidos, falhas: {} };
  function foto(id, v) { return { id: id, exists: v !== undefined, data: function () { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); } }; }
  function doc(caminho) {
    return { id: caminho.split('/').pop(),
      get: function () { return Promise.resolve(foto(caminho.split('/').pop(), banco.get(caminho))); },
      set: function (v) { if (window.__dubles.falhas.gravar) return Promise.reject({ code: 'permission-denied' }); banco.set(caminho, JSON.parse(JSON.stringify(v))); return Promise.resolve(); },
      delete: function () { banco.delete(caminho); return Promise.resolve(); } };
  }
  function colecao(caminho) {
    var q = { doc: function (id) { return doc(caminho + '/' + id); }, limit: function () { return q; }, where: function () { return q; }, orderBy: function () { return q; },
      get: function () { var docs = []; banco.forEach(function (v, k) { if (k.indexOf(caminho + '/') === 0 && k.slice(caminho.length + 1).indexOf('/') < 0) docs.push(foto(k.slice(caminho.length + 1), v)); }); return Promise.resolve({ docs: docs, size: docs.length, empty: !docs.length }); } };
    return q;
  }
  var db = { doc: doc, collection: colecao };
  var user = { id: function () { return Promise.resolve('pessoa-1'); }, me: function () { return Promise.resolve({ id: 'pessoa-1' }); }, isOwner: function () { return Promise.resolve(true); }, canEdit: function () { return Promise.resolve(true); }, can: function () { return Promise.resolve(true); } };
  var assets = { upload: function (b) { n++; var id = 'fotofalsa' + String(n).padStart(4, '0'); window.__dubles.subidas = (window.__dubles.subidas || []).concat([{ id: id, tipo: b.type, bytes: b.size }]); return Promise.resolve({ id: id, url: '/_blob/' + id, sizeBytes: b.size, contentType: b.type }); },
    delete: function (id) { window.__dubles.apagadas = (window.__dubles.apagadas || []).concat([id]); return Promise.resolve(); }, list: function () { return Promise.resolve({ assets: [], usage: {} }); } };
  var RESPOSTA = { confere: true, matricula: '45.678', cartorio: '2º Ofício de Registro de Imóveis de Niterói', inscricao_imobiliaria: '123.456-7', area: '94,00 m² de área privativa',
    dono_atual: 'Caixa Econômica Federal', consolidacao: '02/04/2024',
    onus: [ { tipo: 'alienação fiduciária', ato: 'R-2', quem: 'Caixa Econômica Federal', valor: 'R$ 336.000,00', data: '10/03/2012', situacao: 'cancelado', obs: 'Cancelada pela AV-6, com a consolidação.' },
      { tipo: 'penhora', ato: 'AV-3', quem: 'Condomínio do Edifício Camboinhas', valor: 'R$ 38.450,22', data: '05/08/2021', situacao: 'ativo', obs: 'Cobrança de condomínio. Não há baixa na matrícula.' },
      { tipo: 'penhora', ato: 'AV-4', quem: 'Município de Niterói', valor: 'R$ 9.870,10', data: '19/11/2022', situacao: 'ativo', obs: 'Execução fiscal de IPTU.' } ],
    alertas: ['Há penhora do condomínio de R$ 38.450,22: peça o valor atualizado à administradora.', 'Há execução fiscal de IPTU do Município de Niterói.', '<img src=x onerror=alert(1)> texto estranho vindo da leitura'], legivel: 'boa' };
  function sample(input, op) { return sample.json(input, op).then(function (v) { return { text: JSON.stringify(v), truncated: false }; }); }
  sample.json = function (input, op) {
    pedidos.push({ texto: String(input).length, temTexto: /TEXTO DA MATRÍCULA/.test(String(input)), imagens: op && op.images ? op.images.map(function (b) { return b.size; }) : null, tier: op && op.modelTier });
    return new Promise(function (ok, falha) {
      var t = setTimeout(function () { var f = window.__dubles.falhas.ia; if (f) falha({ code: f, message: f }); else ok(JSON.parse(JSON.stringify(RESPOSTA))); }, window.__dubles.demora || 900);
      if (op && op.signal) op.signal.addEventListener('abort', function () { clearTimeout(t); falha({ code: 'cancelled', message: 'cancelled' }); });
    });
  };
  sample.limits = function () { return Promise.resolve({ images: { maxCount: 20, maxBytes: 5e6 } }); };
  var tudo = { user: user, db: db, assets: assets, sample: sample, downloads: null };
  window.claude = { use: function (nome) { return new Promise(function (ok) { setTimeout(function () { ok(Object.prototype.hasOwnProperty.call(tudo, nome) ? tudo[nome] : null); }, 120); }); } };
})();
