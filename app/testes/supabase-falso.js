// Dublê do cliente do Supabase para os testes da página hospedada: tabelas e arquivos em memória,
// com as mesmas travas das políticas de verdade (cada um só mexe no que é seu; dado de todos, só quem administra grava).
// Fica em window.__sb do "aplicativo" de mentira; quem está logado fica em window.__eu ({ id, admin } ou null).
(function () {
  var T = { radar_meus_imoveis: [], radar_imovel_dados: [], radar_ia_pedidos: [], radar_config: [], radar_listas: [] };
  var reg = { consultas: [], subidas: [], apagados: [], funcoes: [] };
  var falhas = {};      // { gravar: true } recusa gravações; { rede: true } derruba tudo; { funcao: 429 } faz a função responder com esse código
  var CHAVES = { radar_meus_imoveis: ['user_id', 'imovel_id'], radar_imovel_dados: ['colecao', 'imovel_id'], radar_ia_pedidos: ['id'] };
  function eu() { return window.__eu || null; }
  function copia(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function proibido() { return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } }; }

  function rodar(q) {
    reg.consultas.push({ t: q._t, op: q._op, f: q._f.slice(), faixa: q._range });
    if (falhas.rede) return Promise.resolve({ data: null, error: { message: 'TypeError: Failed to fetch' } });
    var u = eu(), linhas = T[q._t];
    if (!linhas) return Promise.resolve({ data: null, error: { code: '42P01', message: 'relation does not exist' } });
    var bate = function (l) { return q._f.every(function (f) { return String(l[f[0]]) === String(f[1]); }); };
    // o que a pessoa enxerga
    var visiveis = linhas.filter(function (l) {
      if (q._t === 'radar_imovel_dados' || q._t === 'radar_config') return true;
      if (q._t === 'radar_listas') return !!(u && u.admin);
      return !!u && l.user_id === u.id;
    });
    if (q._op === 'select') {
      var r = visiveis.filter(bate).sort(function (a, b) { return String(a.imovel_id || a.id) < String(b.imovel_id || b.id) ? -1 : 1; });
      if (q._range) r = r.slice(q._range[0], q._range[1] + 1);
      var cols = q._cols === '*' ? null : q._cols.split(',').map(function (c) { return c.trim(); });
      r = r.map(function (l) { if (!cols) return copia(l); var o = {}; cols.forEach(function (c) { o[c] = copia(l[c]); }); return o; });
      return Promise.resolve({ data: q._um ? (r[0] || null) : r, error: null });
    }
    if (falhas.gravar) return Promise.resolve(proibido());
    if (q._op === 'insert') {
      var nova = copia(q._linha);
      if (q._t !== 'radar_listas' || !u || !u.admin || nova.enviada_por !== u.id) return Promise.resolve(proibido());
      nova.id = nova.id || 'lista-' + (linhas.length + 1); nova.status = nova.status || 'pendente'; nova.enviada_em = new Date().toISOString();
      linhas.push(nova);
      return Promise.resolve({ data: null, error: null });
    }
    if (q._op === 'upsert') {
      var n = copia(q._linha);
      if (q._t === 'radar_meus_imoveis' && (!u || n.user_id !== u.id)) return Promise.resolve(proibido());
      if (q._t === 'radar_imovel_dados' && (!u || !u.admin)) return Promise.resolve(proibido());
      if (q._t === 'radar_ia_pedidos') return Promise.resolve(proibido());
      var ch = CHAVES[q._t], i = linhas.findIndex(function (l) { return ch.every(function (c) { return String(l[c]) === String(n[c]); }); });
      if (i >= 0) linhas[i] = Object.assign({}, linhas[i], n); else linhas.push(n);
      return Promise.resolve({ data: null, error: null });
    }
    if (q._op === 'delete') {
      if (q._t === 'radar_imovel_dados' && (!u || !u.admin)) return Promise.resolve({ data: null, error: null });      // a política esconde: nada é apagado, sem erro
      T[q._t] = linhas.filter(function (l) { return !(visiveis.indexOf(l) >= 0 && bate(l)); });
      return Promise.resolve({ data: null, error: null });
    }
    return Promise.resolve({ data: null, error: { message: 'operação desconhecida' } });
  }
  function consulta(tabela) {
    var q = { _t: tabela, _f: [], _op: 'select', _cols: '*', _range: null, _um: false, _linha: null };
    q.select = function (c) { if (q._op === 'select') q._cols = c || '*'; return q; };
    q.eq = function (c, v) { q._f.push([c, v]); return q; };
    q.order = function () { return q; };
    q.limit = function () { return q; };
    q.range = function (a, b) { q._range = [a, b]; return q; };
    q.maybeSingle = function () { q._um = true; return q; };
    q.upsert = function (linha) { q._op = 'upsert'; q._linha = linha; return q; };
    q.insert = function (linha) { q._op = 'insert'; q._linha = linha; return q; };
    q.delete = function () { q._op = 'delete'; return q; };
    q.then = function (ok, falha) { return rodar(q).then(ok, falha); };
    return q;
  }

  var arquivos = {};      // 'balde/caminho' -> { tipo, bytes }
  function balde(nome) {
    return {
      upload: function (caminho, b, op) {
        var u = eu();
        if (falhas.rede) return Promise.resolve({ data: null, error: { message: 'TypeError: Failed to fetch' } });
        var pode = nome === 'radar' ? !!(u && u.admin && /^fotos\//.test(caminho)) : nome === 'radar-privado' ? !!(u && (caminho.indexOf('ia/' + u.id + '/') === 0 || (u.admin && /^listas\//.test(caminho)))) : false;
        if (pode && op && op.upsert === false && arquivos[nome + '/' + caminho]) pode = false;      // sem política de alteração: não sobrescreve
        if (!pode || falhas.subir) return Promise.resolve({ data: null, error: { statusCode: '403', message: 'new row violates row-level security policy' } });
        arquivos[nome + '/' + caminho] = { tipo: (op && op.contentType) || b.type, bytes: b.size };
        reg.subidas.push({ balde: nome, caminho: caminho, tipo: (op && op.contentType) || b.type, bytes: b.size });
        return Promise.resolve({ data: { path: caminho }, error: null });
      },
      remove: function (caminhos) {
        caminhos.forEach(function (c) { delete arquivos[nome + '/' + c]; reg.apagados.push({ balde: nome, caminho: c }); });
        return Promise.resolve({ data: [], error: null });
      }
    };
  }

  var RESPOSTA = { confere: true, matricula: '45.678', veredito: 'atencao', resumo: 'Resposta de teste.', onus: [], legivel: 'boa' };
  var funcoes = {
    invoke: function (nome, op) {
      var corpo = (op && op.body) || {}, u = eu();
      reg.funcoes.push({ nome: nome, corpo: copia(corpo) });
      if (falhas.funcao) return Promise.resolve({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: falhas.funcao } } });
      if (nome !== 'radar-ia' || !u) return Promise.resolve({ data: null, error: { message: 'não autenticado', context: { status: 401 } } });
      if (corpo.cancelar) {
        T.radar_ia_pedidos.forEach(function (l) { if (l.id === corpo.cancelar && l.user_id === u.id && l.status !== 'pronto') l.status = 'cancelado'; });
        return Promise.resolve({ data: { ok: true }, error: null });
      }
      var linha = { id: corpo.pedido, user_id: u.id, status: 'lendo', resposta: null, erro: null };
      T.radar_ia_pedidos.push(linha);
      setTimeout(function () {
        if (linha.status !== 'lendo') return;
        if (window.__sb_cfg.erroDaIa) { linha.status = 'erro'; linha.erro = window.__sb_cfg.erroDaIa; return; }
        linha.status = 'pronto'; linha.resposta = copia(window.__sb_cfg.resposta || RESPOSTA);
      }, window.__sb_cfg.demora || 2500);
      return Promise.resolve({ data: { id: corpo.pedido }, error: null });
    }
  };

  window.__sb_cfg = { demora: 2500, resposta: null, erroDaIa: '' };
  window.__sb_estado = { tabelas: function () { return T; }, arquivos: arquivos, reg: reg, falhas: falhas };
  window.__sb = { from: consulta, storage: { from: balde }, functions: funcoes };
})();
