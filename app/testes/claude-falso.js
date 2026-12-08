// Dublê do window.claude para os testes: usuário, banco em memória, arquivos e o Claude respondendo uma matrícula pronta.
(function () {
  var banco = new Map(), n = 0, pedidos = [];
  window.__dubles = { banco: banco, pedidos: pedidos, falhas: {}, maxImagens: 20 };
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
  // a análise pronta que o "Claude" devolve; traz de propósito um CPF e uma marcação, que não podem chegar à tela
  var PARECER = { confere: true, matricula: '45.678', cartorio: '2º Ofício de Registro de Imóveis de Niterói', certidao: '10/03/2026', inscricao_imobiliaria: '123.456-7',
    descricao: 'Apartamento 301 do Bloco 03 do Edifício Camboinhas', area: '94,00 m² de área privativa', vaga: 'Uma vaga de garagem, vinculada à unidade',
    dono_atual: 'Caixa Econômica Federal', devedores: ['Fulano de Tal', 'Beltrana de Tal, CPF 123.456.789-09'], consolidacao: '02/04/2024', veredito: 'atencao',
    resumo: 'Há duas penhoras ativas: uma do condomínio e uma da prefeitura. São dívidas do próprio imóvel, que entram na conta de quem comprar. Ex-proprietário, CPF 123.456.789-09.',
    onus: [ { tipo: 'alienação fiduciária', ato: 'R-2', quem: 'Caixa Econômica Federal', valor: 'R$ 336.000,00', data: '10/03/2012', situacao: 'cancelado', obs: 'Cancelada pela AV-6, com a consolidação.' },
      { tipo: 'penhora', ato: 'AV-3', quem: 'Condomínio do Edifício Camboinhas', valor: 'R$ 38.450,22', data: '05/08/2021', situacao: 'ativo', obs: 'Cobrança de condomínio. Não há baixa na matrícula.' },
      { tipo: 'penhora', ato: 'AV-4', quem: 'Município de Niterói', valor: 'R$ 9.870,10', data: '19/11/2022', situacao: 'ativo', obs: 'Execução fiscal de IPTU.' } ],
    extras: [ { rotulo: 'Fração ideal', valor: '0,012345 do terreno' }, { rotulo: 'Leilões', valor: '1º e 2º leilões negativos averbados em 2024' } ],
    diferencas: ['A matrícula traz 94,00 m² privativos; o anúncio diz 94 m²: bate.', '<img src=x onerror=alert(1)> texto estranho vindo da leitura'],
    historico: ['2012: compra e venda e alienação fiduciária para a Caixa', '2021: penhora do condomínio', '2024: consolidação em nome da Caixa'],
    perguntas: ['Quanto a unidade deve hoje de condomínio, com multa e juros?', 'A penhora da prefeitura (AV-4) continua ativa?'], legivel: 'boa' };
  var PARTE = { cabecalho: 'Matrícula 45.678, 2º Ofício de Niterói. Apartamento 301, Bloco 03, Ed. Camboinhas.', certidao: '10/03/2026',
    atos: [ { ato: 'R-2', data: '10/03/2012', tipo: 'alienação fiduciária', texto: 'Em favor da Caixa Econômica Federal, R$ 336.000,00. Devedor, CPF 123.456.789-09.' },
      { ato: 'AV-3', data: '05/08/2021', tipo: 'penhora', texto: 'Exequente: Condomínio do Edifício Camboinhas. R$ 38.450,22.' } ], legivel: 'parcial' };
  function sample(input, op) { return sample.json(input, op).then(function (v) { return { text: JSON.stringify(v), truncated: false }; }); }
  sample.json = function (input, op) {
    var texto = String(input), parte = /transcrever, de forma estruturada, uma PARTE/.test(texto);
    var paginas = (/as páginas (\d+ a \d+) de/.exec(texto) || /a página (\d+) de/.exec(texto) || /da (\d+ª à \d+ª) de/.exec(texto) || [])[1] || '';
    var D = window.__dubles, registro = { tipo: parte ? 'parte' : 'parecer', paginas: paginas, texto: texto.length, temTexto: /TEXTO DA MATRÍCULA/.test(texto), temAtos: /ATOS TRANSCRITOS/.test(texto), privacidade: /não copie CPF/.test(texto), anuncio: /DADOS DO ANÚNCIO/.test(texto),
      duasFormas: /leia pelas imagens/.test(texto), conferencia: /para conferência/.test(texto), pulou: (/a transcrição pulou ([^.]+)\./.exec(texto) || [])[1] || '', nomeDoDevedor: /devedor fiduciante/.test(texto), cpfNosAtos: /ATOS TRANSCRITOS[\s\S]*123\.456\.789-09/.test(texto), imagens: op && op.images ? [].map.call(op.images, function (b) { return b.size; }) : null, tier: op && op.modelTier, inicio: Date.now(), fim: 0 };
    pedidos.push(registro);
    D.juntas = (D.juntas || 0) + 1; D.picoJuntas = Math.max(D.picoJuntas || 0, D.juntas);
    return new Promise(function (ok, falha) {
      var demora = D.demora || 900, acabou = false;
      function fim() { if (!acabou) { acabou = true; D.juntas--; registro.fim = Date.now(); } }
      var meio = setTimeout(function () { if (op && op.onText && !D.falhas.ia) op.onText({ text: '{', delta: '{' }); }, demora * 0.6);
      var t = setTimeout(function () {
        fim();
        var f = D.falhas.ia;
        if (f) return falha({ code: f, message: f });
        if (parte && D.buraco) return ok({ cabecalho: 'Matrícula 45.678', certidao: '', atos: /^1 /.test(paginas) ? [{ ato: 'R-1', tipo: 'compra e venda', texto: 'x' }, { ato: 'AV-2', tipo: 'averbação', texto: 'x' }] : [{ ato: 'R.6', tipo: 'penhora', texto: 'x' }, { ato: 'AV-7', tipo: 'cancelamento', texto: 'x' }], legivel: 'boa' });
        if (parte) return ok(D.parteVazia ? { cabecalho: '', certidao: '', atos: [], legivel: D.parteVazia } : JSON.parse(JSON.stringify(PARTE)));
        ok(D.naoEh ? { e_matricula: false, resumo: 'É um edital de leilão.' } : JSON.parse(JSON.stringify(PARECER)));
      }, demora);
      if (op && op.signal) op.signal.addEventListener('abort', function () { clearTimeout(t); clearTimeout(meio); fim(); registro.parou = true; falha({ code: 'cancelled', message: 'cancelled' }); });
    });
  };
  sample.limits = function () { return Promise.resolve({ maxPromptBytes: 262144, images: { maxCount: window.__dubles.maxImagens, maxInputBytes: 20971520, mediaTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] } }); };
  var tudo = { user: user, db: db, assets: assets, sample: sample, downloads: null };
  window.claude = { use: function (nome) { return new Promise(function (ok) { setTimeout(function () { ok(Object.prototype.hasOwnProperty.call(tudo, nome) ? tudo[nome] : null); }, 120); }); } };
})();
