// Dublê do cliente do Supabase para os testes da página hospedada: tabelas e arquivos em memória,
// com as mesmas travas das políticas de verdade (cada um só mexe no que é seu; dado de todos, só quem administra grava).
// Fica em window.__sb do "aplicativo" de mentira; quem está logado fica em window.__eu ({ id, admin } ou null).
(function () {
  var T = { radar_meus_imoveis: [], radar_imovel_dados: [], radar_ia_pedidos: [], radar_config: [], radar_listas: [], radar_estudos: [] };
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
      if (q._t === 'radar_estudos') return !!u;                  // conta aprovada lê os estudos de todos
      return !!u && l.user_id === u.id;
    });
    if (q._op === 'select') {
      var r = visiveis.filter(bate).sort(function (a, b) { return String(a.imovel_id || a.id) < String(b.imovel_id || b.id) ? -1 : 1; });
      if (q._ordem) r.sort(function (a, b) { var x = String(a[q._ordem[0]]), y = String(b[q._ordem[0]]); return (x < y ? -1 : x > y ? 1 : 0) * (q._ordem[1] ? 1 : -1); });
      if (q._limite) r = r.slice(0, q._limite);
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
    q.order = function (c, op) { if (q._t === 'radar_estudos') q._ordem = [c, !(op && op.ascending === false)]; return q; };
    q.limit = function (n) { if (q._t === 'radar_estudos') q._limite = n; return q; };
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

  /* O avaliador de mentira: cria a linha do estudo e faz as partes andarem no relógio, como a função de verdade faz em minutos.
     window.__sb_cfg.estudo: { passo (ms entre as etapas), partes (o que cada agente "achou"), resultado, falha (parte que não sai),
     recusa ({ status, erro }) }. */
  function recusa(status, erro) {
    return Promise.resolve({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: status, json: function () { return Promise.resolve({ erro: erro }); } } } });
  }
  function carimbo(l) { l.atualizado_em = new Date().toISOString(); }
  function andar(l, quais) {
    var c = window.__sb_cfg.estudo, P = c.partes || {}, agora = function () { return new Date().toISOString(); };
    var parte = function (a) { return a === c.falha ? { st: 'erro', erro: 'ia_fora', tent: 2, em: agora() } : Object.assign({ st: 'ok', em: agora(), tent: 1 }, copia(P[a] || { dados: {}, nota: null, fontes: [] })); };
    quais.forEach(function (a) { l[a] = { st: 'rodando', ini: agora(), tent: 1 }; });
    carimbo(l);
    setTimeout(function () { quais.filter(function (a) { return a !== 'venda'; }).forEach(function (a) { l[a] = parte(a); }); carimbo(l); }, c.passo);
    setTimeout(function () { if (quais.indexOf('venda') >= 0) l.venda = parte('venda'); l.fase = 2; l.investimento = { st: 'rodando', ini: agora(), tent: 1 }; carimbo(l); }, c.passo * 2);
    setTimeout(function () {
      l.investimento = parte('investimento');
      var faltou = ['venda', 'aluguel', 'bairro', 'mercado', 'investimento'].filter(function (a) { return l[a] && l[a].st === 'erro'; });
      l.fase = 3; l.status = faltou.length ? 'parcial' : 'pronto'; l.terminado_em = agora();
      l.resultado = Object.assign({}, copia(c.resultado || {}), { faltou: faltou });
      l.uso = { entrada: 310000, saida: 9000, cache_lido: 90000, cache_gravado: 40000, buscas: 13, ms: 240000 };
      // como a função de verdade: os anúncios de venda com link conferido vão para o Preço de mercado
      var comLink = l.venda && l.venda.st === 'ok' ? ((l.venda.dados || {}).comparaveis || []).filter(function (x) { return x.url && x.a >= 10; }) : [];
      if (comLink.length >= 3) {
        T.radar_imovel_dados = T.radar_imovel_dados.filter(function (x) { return !(x.colecao === 'mercado' && x.imovel_id === l.imovel_id); });
        T.radar_imovel_dados.push({ colecao: 'mercado', imovel_id: l.imovel_id, dados: { em: Date.now(), busca: 'do estudo', obs: 'Anúncios do estudo de mercado deste imóvel.', itens: copia(comLink) } });
      }
      carimbo(l);
    }, c.passo * 3);
  }
  function avaliador(corpo, u) {
    var c = window.__sb_cfg.estudo;
    if (c.recusa) return recusa(c.recusa.status, c.recusa.erro);
    var conf = T.radar_config[0] || {}, regras = conf.avaliador || {}, pode = regras.ativo !== false && (regras.quem === 'aprovados' || u.admin);
    if (corpo.acao === 'pedir') {
      var deste = T.radar_estudos.filter(function (l) { return l.imovel_id === corpo.imovel; }).sort(function (a, b) { return a.criado_em < b.criado_em ? 1 : -1; })[0];
      if (deste && (deste.status === 'rodando' || ((deste.status === 'pronto' || deste.status === 'parcial') && !(corpo.refazer && u.admin) && Date.now() - Date.parse(deste.terminado_em) < 30 * 864e5))) return Promise.resolve({ data: { id: deste.id, status: deste.status, ja: true }, error: null });
      if (!pode) return recusa(403, regras.ativo === false ? 'desligado' : 'so_admin');
      var l = { id: 'estudo-' + (T.radar_estudos.length + 1), imovel_id: corpo.imovel, pedido_por: u.id, status: 'rodando', fase: 1, rodadas: 1, entrada: Object.assign({ i: corpo.imovel }, copia(c.entrada || {})),
        venda: null, aluguel: null, bairro: null, mercado: null, investimento: null, resultado: null, uso: null, criado_em: new Date().toISOString(), atualizado_em: new Date().toISOString(), terminado_em: null };
      T.radar_estudos.push(l);
      andar(l, ['venda', 'aluguel', 'bairro', 'mercado']);
      return Promise.resolve({ data: { id: l.id, status: 'rodando' }, error: null });
    }
    if (corpo.acao === 'continuar') {
      var e = T.radar_estudos.filter(function (x) { return x.id === corpo.estudo; })[0];
      if (!e) return recusa(404, 'nao_achei');
      if (corpo.forcar && e.status !== 'rodando') {
        if (!pode) return recusa(403, 'so_admin');
        var refazer = ['venda', 'aluguel', 'bairro', 'mercado'].filter(function (a) { return !e[a] || e[a].st === 'erro'; });
        e.status = 'rodando'; e.fase = 1; e.rodadas++; e.resultado = null; e.investimento = null;
        andar(e, refazer);
      } else if (e.status === 'rodando' && c.aoContinuar === 'anda') andar(e, ['venda', 'aluguel', 'bairro', 'mercado'].filter(function (a) { return !e[a]; }));
      return Promise.resolve({ data: { id: e.id, status: e.status }, error: null });
    }
    return recusa(400, 'formato');
  }
  var funcoes = {
    invoke: function (nome, op) {
      var corpo = (op && op.body) || {}, u = eu();
      reg.funcoes.push({ nome: nome, corpo: copia(corpo) });
      if (falhas.funcao) return Promise.resolve({ data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status: falhas.funcao } } });
      if (nome === 'radar-avaliador' && u) return avaliador(corpo, u);
      if (nome !== 'radar-ia' || !u) return Promise.resolve({ data: null, error: { message: 'não autenticado', context: { status: 401 } } });
      if (corpo.cancelar) {
        T.radar_ia_pedidos.forEach(function (l) { if (l.id === corpo.cancelar && l.user_id === u.id && l.status !== 'pronto') l.status = 'cancelado'; });
        return Promise.resolve({ data: { ok: true }, error: null });
      }
      // a análise de matrícula que vale para todos: uma por imóvel a cada 90 dias, sem CPF e sem nomes de devedores
      var comum = function (id) { var l = T.radar_imovel_dados.filter(function (x) { return x.colecao === 'matricula' && x.imovel_id === id; })[0]; return l && Date.now() - Date.parse(l.dados.compartilhada_em) < 90 * 864e5 ? l : null; };
      if (corpo.compartilhar) {
        var c = corpo.compartilhar, ja = comum(c.imovel);
        if (ja) return Promise.resolve({ data: { ok: false, erro: 'ja_analisada', dados: copia(ja.dados) }, error: null });
        if (!T.radar_ia_pedidos.some(function (x) { return x.user_id === u.id && x.status === 'pronto'; })) return Promise.resolve({ data: { ok: false, erro: 'sem_leitura' }, error: null });
        var limpo = JSON.parse(JSON.stringify(c.analise, function (k, v) { return k === 'devedores' || k === 'cpf' ? undefined : typeof v === 'string' ? v.replace(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/g, '[CPF]') : v; }));
        limpo.compartilhada_em = new Date().toISOString();
        T.radar_imovel_dados = T.radar_imovel_dados.filter(function (x) { return !(x.colecao === 'matricula' && x.imovel_id === c.imovel); });
        T.radar_imovel_dados.push({ colecao: 'matricula', imovel_id: c.imovel, dados: limpo, atualizado_por: u.id });
        return Promise.resolve({ data: { ok: true, dados: copia(limpo) }, error: null });
      }
      if (corpo.imovel && comum(corpo.imovel)) return Promise.resolve({ data: { erro: 'ja_analisada' }, error: null });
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

  window.__sb_cfg = { demora: 2500, resposta: null, erroDaIa: '', estudo: { passo: 700, partes: null, resultado: null, entrada: null, falha: '', recusa: null, aoContinuar: '' } };
  window.__sb_estado = { tabelas: function () { return T; }, arquivos: arquivos, reg: reg, falhas: falhas };
  window.__sb = { from: consulta, storage: { from: balde }, functions: funcoes };
})();
