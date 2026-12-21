/* Hospede: o Radar rodando dentro de outro aplicativo (hoje, o MCF Capital App).
   A página fica numa moldura do próprio aplicativo, que entrega por window.__RADAR_HOSPEDE__:
     { vista: 'inicio' | 'radar', supabase, usuario: { id, admin } | null,
       dados: { data, mapa, fotos, gz }, navegar(vista, hash) }
   Este arquivo traduz isso para o que o resto da página já sabe usar:
     - RADAR_CFG: de onde vêm os dados e o mapa, onde moram as fotos e quem troca de vista;
     - window.claude.use(nome): os mesmos recursos da página solta (usuário, banco, arquivos, leitura por IA),
       só que guardados no Supabase do aplicativo, e mais um que só existe aqui: o estudo de mercado ("estudo").
   Só entra na montagem hospedada (app/montar.py --alvo mcf). */
(function (raiz) {
  'use strict';

  var H = null;
  try { H = raiz.parent && raiz.parent !== raiz ? raiz.parent.__RADAR_HOSPEDE__ : null; } catch (e) { H = null; }
  if (!H || !H.dados || !H.supabase) {
    // aberta fora do aplicativo: não há login nem de onde ler os dados; volta para a rota dele
    raiz.RADAR_CFG = { hospedado: true };
    try { if (raiz.top === raiz) raiz.location.replace('/radar-leiloes' + (raiz.location.hash || '')); } catch (e) { /* fica como está */ }
    return;
  }

  var sb = H.supabase, eu = H.usuario && H.usuario.id ? { id: String(H.usuario.id), admin: !!H.usuario.admin } : null;
  var T_MEUS = 'radar_meus_imoveis', T_COMUM = 'radar_imovel_dados', T_IA = 'radar_ia_pedidos';
  var BALDE = 'radar', BALDE_PRIVADO = 'radar-privado';

  var CFG = raiz.RADAR_CFG = {
    hospedado: true,
    vista: H.vista === 'inicio' ? 'inicio' : 'radar',
    data: H.dados.data, mapa: H.dados.mapa, gz: Array.isArray(H.dados.gz) ? H.dados.gz : [],
    foto: function (id) { return H.dados.fotos + encodeURIComponent(id); },
    trocar: function (vista, hash) { try { H.navegar(vista, hash || ''); } catch (e) { /* o aplicativo não respondeu */ } },
    // pedido "Quero que a MCF resolva pra mim": fica gravado em radar_meus_imoveis (dados.etapa = 'mcf', dados.mcf) e,
    // se o aplicativo entregar H.pedidoMcf, ele é avisado na hora (é ali que o aplicativo dispara o webhook do CRM)
    avisarMcf: function (pedido) { try { if (typeof H.pedidoMcf === 'function') H.pedidoMcf(pedido); } catch (e) { /* o aplicativo não respondeu */ } }
  };

  function copia(v) { return JSON.parse(JSON.stringify(v)); }
  function aleatorio(n) {
    var letras = 'abcdefghijklmnopqrstuvwxyz0123456789', s = '', b = new Uint8Array(n);
    try { crypto.getRandomValues(b); } catch (e) { for (var i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256); }
    for (var k = 0; k < n; k++) s += letras[b[k] % letras.length];
    return s;
  }
  function novoId() {
    try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) { /* monta à mão */ }
    var h = '', b = new Uint8Array(16);
    try { crypto.getRandomValues(b); } catch (e) { for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256); }
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    for (var k = 0; k < 16; k++) h += (b[k] + 256).toString(16).slice(1) + (k === 3 || k === 5 || k === 7 || k === 9 ? '-' : '');
    return h;
  }

  /* O Supabase devolve { data, error } sem lançar. Aqui o erro vira o código que a página conhece:
     'permission-denied' (não pode) ou 'unavailable' (rede ou serviço fora, vale tentar de novo). */
  function erro(e) {
    var c = e && (e.code || e.status || e.statusCode), msg = (e && e.message) || '';
    var proibido = c === '42501' || c === 'PGRST301' || c === 401 || c === 403 || c === '401' || c === '403' || /row-level security|permission denied|not authorized|jwt/i.test(msg);
    return { code: proibido ? 'permission-denied' : 'unavailable', message: msg || 'falha' };
  }
  function pg(consulta) {
    return Promise.resolve(consulta).then(function (r) {
      if (r && r.error) throw erro(r.error);
      return r ? r.data : null;
    }, function (e) { throw erro(e); });
  }

  /* ---------- quem é a pessoa */
  var user = {
    id: function () { return Promise.resolve(eu ? eu.id : null); },
    me: function () { return Promise.resolve(eu ? { id: eu.id } : null); },
    isOwner: function () { return Promise.resolve(!!(eu && eu.admin)); },
    canEdit: function () { return Promise.resolve(!!(eu && eu.admin)); },
    can: function (o) { return Promise.resolve(o === 'data.write' ? !!eu : !!(eu && eu.admin)); }
  };

  /* ---------- banco: os mesmos caminhos da página solta, em duas tabelas
       data/users/<pessoa>/im-<imóvel>  ->  radar_meus_imoveis (só a própria pessoa lê e grava)
       fotos|locais|mercado/im-<imóvel> ->  radar_imovel_dados (todos leem; só quem administra grava)
       matricula/im-<imóvel>            ->  radar_imovel_dados (todos leem; quem grava é a função radar-ia) */
  function partes(caminho) {
    var m;
    if ((m = /^data\/users\/([^/]+)(?:\/im-(\d{4,20}))?$/.exec(caminho))) return { meu: true, uid: m[1], id: m[2] || null };
    if ((m = /^(fotos|locais|mercado|matricula)(?:\/im-(\d{4,20}))?$/.exec(caminho))) return { col: m[1], id: m[2] || null };
    return null;
  }
  function retrato(nome, v) {
    return { id: nome, exists: v !== null && v !== undefined, data: function () { return v === null || v === undefined ? undefined : copia(v); } };
  }
  function nao() { return Promise.reject({ code: 'permission-denied', message: 'caminho fora do combinado' }); }
  function doc(caminho) {
    var p = partes(caminho), nome = String(caminho).split('/').pop();
    if (!p || !p.id || (p.meu && (!eu || p.uid !== eu.id))) {
      return { id: nome, get: function () { return p && p.id ? nao() : Promise.resolve(retrato(nome, null)); }, set: nao, delete: nao };
    }
    if (p.meu) {
      return {
        id: nome,
        get: function () {
          return pg(sb.from(T_MEUS).select('dados').eq('user_id', eu.id).eq('imovel_id', p.id).maybeSingle())
            .then(function (l) { return retrato(nome, l ? l.dados : null); });
        },
        set: function (v) {
          return pg(sb.from(T_MEUS).upsert({ user_id: eu.id, imovel_id: p.id, dados: copia(v), atualizado_em: new Date().toISOString() }, { onConflict: 'user_id,imovel_id' }))
            .then(function () { });
        },
        delete: function () { return pg(sb.from(T_MEUS).delete().eq('user_id', eu.id).eq('imovel_id', p.id)).then(function () { }); }
      };
    }
    return {
      id: nome,
      get: function () {
        return pg(sb.from(T_COMUM).select('dados').eq('colecao', p.col).eq('imovel_id', p.id).maybeSingle())
          .then(function (l) { return retrato(nome, l ? l.dados : null); });
      },
      set: function (v) {
        if (!eu || p.col === 'matricula') return nao();
        return pg(sb.from(T_COMUM).upsert({ colecao: p.col, imovel_id: p.id, dados: copia(v), atualizado_em: new Date().toISOString(), atualizado_por: eu.id }, { onConflict: 'colecao,imovel_id' }))
          .then(function () { });
      },
      delete: function () {
        if (!eu || p.col === 'matricula') return nao();
        return pg(sb.from(T_COMUM).delete().eq('colecao', p.col).eq('imovel_id', p.id)).then(function () { });
      }
    };
  }
  /* Uma coleção inteira, de mil em mil linhas (o limite de cada consulta), até 40 mil. */
  function todas(montar) {
    var docs = [];
    function pagina(n) {
      return pg(montar().order('imovel_id', { ascending: true }).range(n * 1000, n * 1000 + 999)).then(function (linhas) {
        linhas = linhas || [];
        linhas.forEach(function (l) { docs.push(retrato('im-' + l.imovel_id, l.dados)); });
        return linhas.length === 1000 && n < 39 ? pagina(n + 1) : docs;
      });
    }
    return pagina(0).then(function (d) { return { docs: d, size: d.length, empty: !d.length }; });
  }
  function colecao(caminho) {
    var p = partes(caminho);
    var q = {
      doc: function (id) { return doc(caminho + '/' + id); },
      limit: function () { return q; }, where: function () { return q; }, orderBy: function () { return q; },
      get: function () {
        if (!p || p.id) return Promise.resolve({ docs: [], size: 0, empty: true });
        if (p.meu) {
          if (!eu || p.uid !== eu.id) return nao();
          return todas(function () { return sb.from(T_MEUS).select('imovel_id, dados').eq('user_id', eu.id); });
        }
        return todas(function () { return sb.from(T_COMUM).select('imovel_id, dados').eq('colecao', p.col); });
      }
    };
    return q;
  }
  var db = { doc: doc, collection: colecao };

  /* ---------- fotos que valem para todos: só quem administra o aplicativo sobe e tira */
  var assets = eu && eu.admin ? {
    upload: function (b, op) {
      var tipo = (b && b.type) || (op && op.type) || 'image/jpeg';
      var id = 'f' + Date.now().toString(36) + aleatorio(10) + (tipo === 'image/png' ? '.png' : tipo === 'image/webp' ? '.webp' : '.jpg');
      return pg(sb.storage.from(BALDE).upload('fotos/' + id, b, { contentType: tipo, cacheControl: '31536000', upsert: false }))
        .then(function () { return { id: id, url: CFG.foto(id), sizeBytes: b.size, contentType: tipo }; });
    },
    delete: function (id) { return pg(sb.storage.from(BALDE).remove(['fotos/' + id])).then(function () { }); },
    list: function () { return Promise.resolve({ assets: [], usage: {} }); }
  } : null;

  /* ---------- leitura por IA (a análise da matrícula): as imagens sobem para uma pasta só da pessoa, uma função
     do aplicativo chama o modelo em segundo plano e a página acompanha o pedido até a resposta chegar. */
  var ESPERA_MAXIMA = 9 * 60 * 1000, PASSO = 2500;
  function codigoDaFuncao(e) {
    var st = e && e.context && e.context.status;
    if (st === 401 || st === 403) return 'not_granted';
    if (st === 402 || st === 429) return 'rate_limited';
    if (st === 413) return 'prompt_too_large';
    return 'unavailable';
  }
  function perguntar(input, op) {
    op = op || {};
    var sinal = op.signal, imagens = op.images ? [].slice.call(op.images) : [], pedido = novoId(), pasta = 'ia/' + eu.id + '/' + pedido + '/';
    var parado = false, relogio = 0, falhar = null;
    return new Promise(function (ok, falha) {
      falhar = falha;
      function parar() {
        if (parado) return;
        parado = true; clearTimeout(relogio);
        // o modelo não para no meio; o pedido fica marcado e a resposta é descartada do outro lado
        try { sb.functions.invoke('radar-ia', { body: { cancelar: pedido } }).catch(function () { }); } catch (e) { /* tanto faz */ }
        falha({ code: 'cancelled', message: 'cancelled' });
      }
      if (sinal) {
        if (sinal.aborted) { parado = true; return falha({ code: 'cancelled', message: 'cancelled' }); }
        sinal.addEventListener('abort', parar);
      }
      var caminhos = [];
      function subir(i) {
        if (parado || i >= imagens.length) return Promise.resolve();
        var b = imagens[i], tipo = (b && b.type) || 'image/jpeg', nome = pasta + (i + 101) + (tipo === 'image/png' ? '.png' : tipo === 'image/webp' ? '.webp' : '.jpg');
        return pg(sb.storage.from(BALDE_PRIVADO).upload(nome, b, { contentType: tipo, upsert: false })).then(function () { caminhos.push(nome); return subir(i + 1); },
          function () { throw { code: 'image_rejected', message: 'a imagem ' + (i + 1) + ' não subiu' }; });
      }
      subir(0).then(function () {
        if (parado) return;
        var corpo = { pedido: pedido, texto: String(input), imagens: caminhos, nivel: op.modelTier || 'default' };
        if (/^\d{4,20}$/.test(String(op.imovel || ''))) corpo.imovel = String(op.imovel);       // leitura de matrícula: a função confere se o imóvel já tem análise valendo
        return Promise.resolve(sb.functions.invoke('radar-ia', { body: corpo })).then(function (r) {
          if (r && r.error) throw { code: codigoDaFuncao(r.error), message: r.error.message || 'a função não respondeu' };
          if (r && r.data && r.data.erro) throw { code: String(r.data.erro), message: String(r.data.erro) };
        });
      }).then(function () {
        if (parado) return;
        var inicio = Date.now(), avisou = false;
        function olhar() {
          if (parado) return;
          pg(sb.from(T_IA).select('status, resposta, erro').eq('id', pedido).maybeSingle()).then(function (l) {
            if (parado) return;
            if (l && l.status === 'pronto') { parado = true; return ok(l.resposta); }
            if (l && l.status === 'erro') { parado = true; return falha({ code: l.erro || 'empty_completion', message: l.erro || 'sem resposta' }); }
            if (l && l.status === 'cancelado') { parado = true; return falha({ code: 'cancelled', message: 'cancelled' }); }
            if (!avisou && typeof op.onText === 'function' && Date.now() - inicio > 6000) { avisou = true; try { op.onText({ text: '', delta: '' }); } catch (e) { /* aviso é enfeite */ } }
            if (Date.now() - inicio > ESPERA_MAXIMA) { parado = true; return falha({ code: 'unavailable', message: 'demorou demais' }); }
            relogio = setTimeout(olhar, PASSO);
          }, function () {
            if (parado) return;
            if (Date.now() - inicio > ESPERA_MAXIMA) { parado = true; return falha({ code: 'unavailable', message: 'demorou demais' }); }
            relogio = setTimeout(olhar, PASSO * 2);       // rede oscilou: o pedido segue do outro lado
          });
        }
        relogio = setTimeout(olhar, 1500);
      }).catch(function (e) { if (!parado) { parado = true; falhar(e && e.code ? e : { code: 'unavailable', message: (e && e.message) || 'falha' }); } });
    });
  }
  function fazerSample() {
    function s(input, op) { return perguntar(input, op).then(function (v) { return { text: JSON.stringify(v), truncated: false }; }); }
    s.json = perguntar;
    s.limits = function () {
      return Promise.resolve({ maxPromptBytes: 262144, images: { maxCount: 20, maxInputBytes: 20971520, mediaTypes: ['image/jpeg', 'image/png', 'image/webp'] } });
    };
    return s;
  }
  var sample = eu ? fazerSample() : null;

  /* ---------- estudo de mercado: cinco agentes do aplicativo pesquisam o imóvel na internet aberta e o resultado
     vale para todos. Quem cria e conclui o estudo é a função radar-avaliador; a página pede, lê a linha do estudo
     e, se algo parar no meio, manda continuar. O pedido leva só o número do imóvel. */
  var T_ESTUDO = 'radar_estudos';
  var COLUNAS_ESTUDO = 'id, imovel_id, status, fase, rodadas, entrada, venda, aluguel, bairro, mercado, investimento, resultado, uso, criado_em, atualizado_em, terminado_em';
  function chamarAvaliador(corpo) {
    return Promise.resolve(sb.functions.invoke('radar-avaliador', { body: corpo })).then(function (r) {
      if (!r || !r.error) return (r && r.data) || {};
      var resp = r.error.context, st = (resp && resp.status) || 0;
      // o motivo da recusa vem escrito no corpo da resposta
      var corpoDoErro = resp && typeof resp.json === 'function' ? Promise.resolve().then(function () { return resp.json(); }).catch(function () { return null; }) : Promise.resolve(null);
      return corpoDoErro.then(function (c) {
        var motivo = c && typeof c.erro === 'string' ? c.erro : '';
        throw { code: motivo || (st === 401 ? 'not_granted' : st === 403 ? 'so_admin' : st === 429 ? 'limite_do_dia' : 'unavailable'), status: st };
      });
    }, function () { throw { code: 'unavailable', status: 0 }; });
  }
  var estudo = eu ? {
    /* Se o estudo está ligado no aplicativo e se esta pessoa pode pedir um. Sem a configuração, fica desligado. */
    regras: function () {
      return pg(sb.from('radar_config').select('avaliador').eq('id', true).maybeSingle()).then(function (l) {
        var c = l && l.avaliador && typeof l.avaliador === 'object' ? l.avaliador : {}, ativo = !!l && c.ativo !== false;
        return { ativo: ativo, pode: ativo && (c.quem === 'aprovados' || eu.admin), dias: +c.validade_dias >= 1 ? Math.round(+c.validade_dias) : 30, admin: eu.admin };
      }, function () { return { ativo: false, pode: false, dias: 30, admin: eu.admin }; });
    },
    /* O estudo mais novo do imóvel, ou null. */
    ultimo: function (imovel) {
      return pg(sb.from(T_ESTUDO).select(COLUNAS_ESTUDO).eq('imovel_id', String(imovel)).order('criado_em', { ascending: false }).limit(1))
        .then(function (linhas) { return (linhas && linhas[0]) || null; });
    },
    /* Os estudos mais novos, só com o resultado de cada um: é o que a lista e o mapa precisam para dar a nota final. */
    indice: function () {
      return pg(sb.from(T_ESTUDO).select('imovel_id, status, criado_em, terminado_em, resultado').order('criado_em', { ascending: false }).limit(1000))
        .then(function (linhas) { return linhas || []; });
    },
    pedir: function (imovel, refazer) { return chamarAvaliador({ acao: 'pedir', imovel: String(imovel), refazer: !!refazer }); },
    continuar: function (id, forcar) { return chamarAvaliador({ acao: 'continuar', estudo: String(id), forcar: !!forcar }); }
  } : null;

  /* ---------- análise de matrícula que vale para todos: a primeira pessoa que analisa manda a análise pronta para a
     função radar-ia, que tira CPF e nomes de devedores e guarda em radar_imovel_dados. Outra só depois de 90 dias. */
  var matricula = eu ? {
    dias: 90,
    compartilhar: function (id, analise) {
      return Promise.resolve(sb.functions.invoke('radar-ia', { body: { compartilhar: { imovel: String(id), analise: analise } } })).then(function (r) {
        if (r && r.error) throw { code: codigoDaFuncao(r.error), message: r.error.message || 'a função não respondeu' };
        return r && r.data;
      });
    }
  } : null;
  var tudo = { user: user, db: db, assets: assets, sample: sample, downloads: null, estudo: estudo, matricula: matricula };
  raiz.claude = { use: function (nome) { return Promise.resolve(Object.prototype.hasOwnProperty.call(tudo, nome) ? tudo[nome] : null); } };
})(typeof self !== 'undefined' ? self : this);
