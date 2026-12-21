/* Nuvem: o que cada pessoa guarda sobre os imóveis (etapa, teto, dívidas, lista de conferência, notas),
   as fotos que quem cuida da página sobe e a leitura de documentos pelo Claude.
   Com a página publicada e a pessoa identificada, os dados dela ficam na conta dela. Sem isso, ficam neste navegador.
   Nada aqui é obrigatório: se um recurso não responder, a página segue sem ele. */
(function (raiz) {
  'use strict';

  var CHAVE = 'radar-carteira-v1';
  var itens = new Map(), ouvintes = [], filas = new Map();
  var fora = { user: null, db: null, assets: null, sample: null, estudo: null, uid: null };
  // lido: dá para ler o dado compartilhado; estudo: o hospedeiro faz estudo de mercado ({ ativo, pode, dias, admin }) ou null.
  // Os ouvintes do estudo recebem o número do imóvel cujo estudo mudou, ou null quando as regras chegam.
  var S = { onde: 'navegador', nuvem: false, lido: false, fotos: false, ia: false, iaImagens: null, estudo: null, pronto: false };
  var indiceFotos = new Map(), fotosDe = new Map();

  function copia(v) { return JSON.parse(JSON.stringify(v)); }
  function avisar(id) { ouvintes.slice().forEach(function (f) { try { f(id); } catch (e) { /* um ouvinte com defeito não para os outros */ } }); }
  function anotar(t) { try { if (raiz.Radar && raiz.Radar.anotar) raiz.Radar.anotar('nuvem: ' + t); } catch (e) { /* sem diário */ } }

  /* ---------- neste navegador */
  function lerLocal() {
    try {
      var t = JSON.parse(localStorage.getItem(CHAVE) || '{}');
      if (t && typeof t === 'object') Object.keys(t).forEach(function (k) { if (/^\d{4,20}$/.test(k) && t[k] && typeof t[k] === 'object') itens.set(k, t[k]); });
    } catch (e) { /* sem armazenamento: vale só nesta visita */ }
  }
  function gravarLocal() {
    try { var o = {}; itens.forEach(function (v, k) { o[k] = v; }); localStorage.setItem(CHAVE, JSON.stringify(o)); } catch (e) { /* idem */ }
  }

  /* ---------- na conta da pessoa: um documento por imóvel, uma gravação por vez em cada um */
  function docDe(id) { return fora.db.collection('data/users/' + fora.uid).doc('im-' + id); }
  function agendar(id) {
    if (!S.nuvem) return;
    var f = filas.get(id);
    if (!f) filas.set(id, f = { relogio: 0, gravando: false, denovo: false });
    clearTimeout(f.relogio);
    f.relogio = setTimeout(function () { enviar(id); }, 700);
  }
  function enviar(id) {
    var f = filas.get(id);
    if (!f || !S.nuvem) return;
    if (f.gravando) { f.denovo = true; return; }
    f.gravando = true;
    var v = itens.get(id);
    var p = v ? docDe(id).set(copia(v)) : docDe(id).delete();
    p.then(function () { f.gravando = false; if (f.denovo) { f.denovo = false; enviar(id); } }, function (e) {
      f.gravando = false;
      var cod = e && e.code;
      if (cod === 'unavailable' && !f.tentou) { f.tentou = true; setTimeout(function () { enviar(id); }, 1500 + Math.random() * 1500); return; }
      // sem permissão para gravar (ou o recurso saiu do ar): os dados continuam valendo neste navegador
      S.nuvem = false; S.onde = 'navegador';
      anotar('a gravação na conta parou (' + (cod || 'sem código') + ')');
      avisar(null);
    });
  }

  function usar(nome) {
    try { return Promise.resolve(raiz.claude.use(nome)).catch(function () { return null; }); } catch (e) { return Promise.resolve(null); }
  }
  function comPrazo(p, ms) {
    return new Promise(function (ok, falha) {
      var t = setTimeout(function () { falha(new Error('demorou demais')); }, ms);
      p.then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); falha(e); });
    });
  }

  function ligar() {
    if (!raiz.claude || typeof raiz.claude.use !== 'function') { S.pronto = true; return Promise.resolve(); }
    // o estudo de mercado só existe com a página dentro de um aplicativo: a página solta nem pergunta por ele
    var hospedada = !!(raiz.RADAR_CFG && raiz.RADAR_CFG.hospedado);
    return Promise.all([usar('user'), usar('db'), usar('assets'), usar('sample'), hospedada ? usar('estudo') : null, hospedada ? usar('matricula') : null]).then(function (r) {
      fora.user = r[0]; fora.db = r[1]; fora.assets = r[2]; fora.sample = r[3];
      if (r[5] && typeof r[5].compartilhar === 'function') { fora.matricula = r[5]; if (r[1]) carregarMatriculas(); }
      if (r[4] && typeof r[4].pedir === 'function' && typeof r[4].ultimo === 'function') {
        fora.estudo = r[4];
        Promise.resolve(r[4].regras()).then(function (g) { S.estudo = g || null; avisarEstudo(null); if (S.estudo) carregarIndiceDeEstudos(); }, function () { S.estudo = null; });
      }
      S.fotos = !!(r[1] && r[2]);
      S.ia = typeof r[3] === 'function';
      if (S.ia && typeof r[3].limits === 'function') {
        r[3].limits().then(function (l) { S.iaImagens = l && l.images ? l.images : null; avisar(null); }, function () { S.iaImagens = null; });
      }
      var esperas = [];
      if (r[1]) { S.lido = true; esperas.push(carregarIndiceDeFotos()); esperas.push(carregarLocais()); }
      // quem só pode ver a página (visitante de fora, pelo link público) não grava na conta: para ele vale este navegador
      var podeGravar = typeof r[0] === 'object' && r[0] && typeof r[0].can === 'function' ? Promise.resolve(r[0].can('data.write')).catch(function () { return null; }) : Promise.resolve(null);
      if (r[0] && r[1]) esperas.push(Promise.all([r[0].id(), podeGravar]).then(function (q) {
        var uid = q[0];
        if (!uid) return;
        if (q[1] === false) { anotar('esta visita só lê: o plano fica neste navegador'); return; }
        fora.uid = uid;
        return comPrazo(fora.db.collection('data/users/' + uid).limit(1000).get(), 10000).then(function (foto) {
          var daConta = new Map();
          foto.docs.forEach(function (d) {
            var v = d.exists !== false && d.data && d.data();
            if (v && d.id.indexOf('im-') === 0) daConta.set(d.id.slice(3), copia(v));
          });
          S.nuvem = true; S.onde = 'conta';
          daConta.forEach(function (v, id) { var meu = itens.get(id); if (!meu || (v.em || 0) >= (meu.em || 0)) itens.set(id, v); });
          itens.forEach(function (v, id) { var n = daConta.get(id); if (!n || (n.em || 0) < (v.em || 0)) agendar(id); });   // o que só existia aqui sobe
          gravarLocal();
          anotar('dados da conta: ' + daConta.size + ' imóveis');
        });
      }));
      return Promise.all(esperas.map(function (p) { return p.catch(function (e) { anotar('não respondeu: ' + (e && (e.code || e.message))); }); }));
    }).catch(function (e) { anotar('recursos de fora: ' + (e && e.message)); }).then(function () { S.pronto = true; avisar(null); });
  }

  /* ---------- matrícula que vale para todos: a análise que alguém já fez para o imóvel, lida por qualquer um.
     Uma nova só pode ser feita depois de 90 dias (a função radar-ia confere). */
  var matriculas = new Map();                     // id -> análise guardada para todos
  var ouvintesDaMatricula = [];
  function carregarMatriculas() {
    return comPrazo(fora.db.collection('matricula').get(), 15000).then(function (foto) {
      foto.docs.forEach(function (d) { var v = d.exists !== false && d.data && d.data(); if (v && typeof v === 'object' && d.id.indexOf('im-') === 0) matriculas.set(d.id.slice(3), v); });
      anotar('matrículas analisadas para todos: ' + matriculas.size);
      if (matriculas.size) ouvintesDaMatricula.forEach(function (f) { try { f('*'); } catch (e) { /* um ouvinte não derruba os outros */ } });
    }).catch(function (e) { anotar('matrículas para todos não responderam: ' + (e && (e.code || e.message))); });
  }
  function diasDe(v) { var t = v && Date.parse(v.compartilhada_em || ''); return isFinite(t) ? (Date.now() - t) / 864e5 : Infinity; }
  function compartilharMatricula(id, analise) {
    id = String(id);
    if (!fora.matricula) return Promise.resolve(null);
    return fora.matricula.compartilhar(id, analise).then(function (r) {
      if (r && r.dados) { matriculas.set(id, r.dados); ouvintesDaMatricula.forEach(function (f) { try { f(id); } catch (e) { /* idem */ } }); }
      return r;
    });
  }

  /* ---------- fotos: os arquivos ficam com a página; a lista de cada imóvel, num documento que todos leem */
  var ID_FOTO = /^[A-Za-z0-9][A-Za-z0-9_~.-]{7,79}$/;       // o identificador vira um pedaço de endereço: só letras, números e - _ . ~
  /* Onde a foto mora: na página solta, com ela; hospedada, no endereço que o aplicativo informa. */
  function urlDaFoto(id) { var c = raiz.RADAR_CFG; return c && typeof c.foto === 'function' ? c.foto(id) : '/_blob/' + id; }
  function limpar(lista) {
    return (Array.isArray(lista) ? lista : []).filter(function (f) { return f && typeof f.id === 'string' && ID_FOTO.test(f.id) && f.id.indexOf('..') < 0; })
      .map(function (f) { return { id: f.id, url: urlDaFoto(f.id), em: +f.em || 0 }; });
  }
  /* ---------- preço de mercado: a pesquisa que um agente gravou para o imóvel. Lida uma vez por imóvel, quando a ficha abre. */
  var mercados = new Map();                       // id -> { em, busca, obs, itens } | null (não há); sem a chave: ainda não lido
  function arrumarMercado(v) {
    if (!v || !Array.isArray(v.itens)) return null;
    var txt = function (x, n) { return typeof x === 'string' ? x.trim().slice(0, n) : ''; };
    var itens = v.itens.map(function (x) {
      x = x && typeof x === 'object' ? x : {};
      return { p: +x.p, a: +x.a, q: +x.q > 0 && +x.q < 20 ? Math.round(+x.q) : 0, onde: txt(x.onde, 90), fonte: txt(x.fonte, 40), url: /^https:\/\/[^\s"'<>]+$/.test(x.url || '') ? String(x.url).slice(0, 300) : '' };
    }).filter(function (x) { return x.p >= 10000 && x.p < 1e9 && x.a >= 10 && x.a < 100000; }).slice(0, 40);
    return { em: +v.em || 0, busca: txt(v.busca, 120), obs: txt(v.obs, 240), itens: itens };
  }
  function buscarMercado(id) {
    id = String(id);
    if (!fora.db || mercados.has(id)) return Promise.resolve(mercados.get(id) || null);
    return comPrazo(fora.db.doc('mercado/im-' + id).get(), 10000).then(function (foto) {
      mercados.set(id, foto && foto.exists ? arrumarMercado(foto.data()) : null);
      return mercados.get(id);
    }).catch(function () { mercados.set(id, null); return null; });
  }
  /* ---------- estudo de mercado: um por imóvel, feito por agentes do aplicativo e lido por todos. A página pede,
     acompanha enquanto roda (uma olhada a cada 3 s) e, se o estudo parar no meio, manda continuar. */
  var estudos = new Map();                        // id -> linha do estudo | null (não há); sem a chave: ainda não lido
  var indiceEstudos = new Map();                  // id -> o estudo terminado mais novo, só com o resultado (para a lista e o mapa)
  function terminado(l) { return !!l && (l.status === 'pronto' || l.status === 'parcial'); }
  /* A lista dos estudos terminados chega uma vez, logo depois das regras. Avisa com '*'. */
  function carregarIndiceDeEstudos() {
    if (!fora.estudo || !fora.estudo.indice) return;
    comPrazo(Promise.resolve(fora.estudo.indice()), 12000).then(function (linhas) {
      (linhas || []).forEach(function (l) {                      // vêm do mais novo para o mais velho: fica o primeiro terminado de cada imóvel
        var id = l && String(l.imovel_id || '');
        if (id && !indiceEstudos.has(id) && terminado(l)) indiceEstudos.set(id, l);
      });
      anotar('estudos de mercado terminados: ' + indiceEstudos.size);
      if (indiceEstudos.size) avisarEstudo('*');
    }).catch(function () { /* sem a lista, o estudo de cada imóvel aparece quando a ficha dele abre */ });
  }
  /* O estudo terminado que vale para as contas: a linha inteira, se a ficha já leu; senão, o resumo da lista.
     Enquanto um estudo novo roda, continua valendo o anterior. */
  function estudoPronto(id) {
    id = String(id);
    var l = estudos.get(id);
    return terminado(l) ? l : indiceEstudos.get(id) || null;
  }
  var ouvintesDoEstudo = [], rondas = new Map();  // rondas: id -> { relogio, desde, empurrou }
  var PASSO_ESTUDO = 3000, RONDA_MAXIMA = 15 * 60 * 1000, SEM_NOVIDADE = 200 * 1000, SEM_COMECAR = 25 * 1000, ENTRE_EMPURROES = 45 * 1000;
  function avisarEstudo(id) { ouvintesDoEstudo.slice().forEach(function (f) { try { f(id); } catch (e) { /* um ouvinte com defeito não para os outros */ } }); }
  function pararRonda(id) { var r = rondas.get(id); if (r) { clearTimeout(r.relogio); rondas.delete(id); } }
  /* O estudo parou? Nada mudou há minutos, ou alguma das quatro primeiras partes nem começou. Quem decide o que fazer é o servidor. */
  function precisaDeEmpurrao(l) {
    var agora = Date.now(), mexeu = Date.parse(l.atualizado_em || l.criado_em || '') || agora;
    if (agora - mexeu > SEM_NOVIDADE) return true;
    return l.fase === 1 && agora - mexeu > SEM_COMECAR && ['venda', 'aluguel', 'bairro', 'mercado'].some(function (a) { return !l[a]; });
  }
  function rondar(id) {
    if (!fora.estudo || rondas.has(id)) return;
    var r = { relogio: 0, desde: Date.now(), empurrou: 0 };
    rondas.set(id, r);
    (function olhar() {
      r.relogio = setTimeout(function () {
        if (rondas.get(id) !== r) return;
        fora.estudo.ultimo(id).then(function (l) {
          if (rondas.get(id) !== r) return;
          var antes = estudos.get(id), mudou = !antes || !l || antes.id !== l.id || antes.atualizado_em !== l.atualizado_em || antes.status !== l.status;
          estudos.set(id, l || null);
          if (!l || l.status !== 'rodando') {
            pararRonda(id);
            if (terminado(l)) indiceEstudos.set(id, l);
            if (l && l.venda && l.venda.st === 'ok') { mercados.delete(id); buscarMercado(id); }     // os anúncios do estudo entram no Preço de mercado
            return avisarEstudo(id);
          }
          if (mudou) avisarEstudo(id);
          if (precisaDeEmpurrao(l) && Date.now() - r.empurrou > ENTRE_EMPURROES) { r.empurrou = Date.now(); fora.estudo.continuar(l.id, false).catch(function () { /* tenta na próxima */ }); }
          if (Date.now() - r.desde > RONDA_MAXIMA) return pararRonda(id);     // fica como está; reabrir a ficha volta a acompanhar
          olhar();
        }, function () { if (rondas.get(id) === r) { if (Date.now() - r.desde > RONDA_MAXIMA) pararRonda(id); else olhar(); } });
      }, PASSO_ESTUDO);
    })();
  }
  /* Lê o estudo do imóvel (uma vez por visita; deNovo força a leitura). Se estiver rodando, passa a acompanhar. */
  function buscarEstudo(id, deNovo) {
    id = String(id);
    if (!fora.estudo) return Promise.resolve(null);
    if (estudos.has(id) && !deNovo) { if ((estudos.get(id) || {}).status === 'rodando') rondar(id); return Promise.resolve(estudos.get(id)); }
    return comPrazo(fora.estudo.ultimo(id), 12000).then(function (l) {
      estudos.set(id, l || null);
      if (terminado(l)) indiceEstudos.set(id, l);
      if (l && l.status === 'rodando') rondar(id);
      avisarEstudo(id);
      return l || null;
    }).catch(function () { if (!estudos.has(id)) estudos.set(id, null); avisarEstudo(id); return estudos.get(id); });
  }
  /* Pede o estudo (ou, com retomar, manda refazer só o que faltou no estudo que já existe). Devolve a linha lida em seguida. */
  function pedirEstudo(id, op) {
    id = String(id); op = op || {};
    if (!fora.estudo) return Promise.reject({ code: 'sem_recurso' });
    var atual = estudos.get(id);
    var p = op.retomar && atual ? fora.estudo.continuar(atual.id, true) : fora.estudo.pedir(id, !!op.refazer);
    return Promise.resolve(p).then(function () { pararRonda(id); return buscarEstudo(id, true); });
  }

  /* ---------- posições corrigidas por quem cuida da página: valem para todos que abrem com a conta */
  var locais = new Map();
  function posValida(v) { return !!v && typeof v.la === 'number' && typeof v.lo === 'number' && v.la >= -34 && v.la <= 5.5 && v.lo >= -74.5 && v.lo <= -28; }
  function carregarLocais() {
    return comPrazo(fora.db.collection('locais').limit(1000).get(), 10000).then(function (foto) {
      foto.docs.forEach(function (d) {
        var v = d.exists !== false && d.data && d.data();
        if (d.id.indexOf('im-') === 0 && posValida(v)) locais.set(d.id.slice(3), { la: v.la, lo: v.lo });
      });
      anotar('posições corrigidas na página: ' + locais.size);
    });
  }
  function carregarIndiceDeFotos() {
    return comPrazo(fora.db.collection('fotos').limit(1000).get(), 10000).then(function (foto) {
      foto.docs.forEach(function (d) {
        var v = d.data && d.data(), lista = limpar(v && v.itens);
        if (d.id.indexOf('im-') === 0 && lista.length) { indiceFotos.set(d.id.slice(3), lista[0]); fotosDe.set(d.id.slice(3), lista); }
      });
    });
  }
  function fotos(id) {
    if (!fora.db) return Promise.resolve([]);
    return fora.db.doc('fotos/im-' + id).get().then(function (d) {
      var lista = d.exists ? limpar((d.data() || {}).itens) : [];
      fotosDe.set(id, lista);
      if (lista.length) indiceFotos.set(id, lista[0]); else indiceFotos.delete(id);
      return lista;
    }, function () { return fotosDe.get(id) || []; });
  }
  /* Foto grande vira JPEG de até 1800 px no lado maior, para caber mais no espaço da página. */
  function encolher(arquivo) {
    return new Promise(function (ok) {
      if (!/^image\/(jpeg|png|webp)$/.test(arquivo.type) || typeof createImageBitmap !== 'function') return ok(arquivo);
      createImageBitmap(arquivo).then(function (bmp) {
        var k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
        if (k === 1 && arquivo.size < 900e3 && arquivo.type === 'image/jpeg') return ok(arquivo);
        var c = document.createElement('canvas');
        c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        c.toBlob(function (b) { ok(b || arquivo); }, 'image/jpeg', 0.84);
      }, function () { ok(arquivo); });
    });
  }
  function gravarFotos(id, lista) {
    var ref = fora.db.doc('fotos/im-' + id);
    var corpo = { itens: lista.map(function (f) { return { id: f.id, em: f.em }; }), em: Date.now() };
    return (lista.length ? ref.set(corpo) : ref.delete()).then(function () {
      fotosDe.set(id, lista);
      if (lista.length) indiceFotos.set(id, lista[0]); else indiceFotos.delete(id);
      avisar(id);
      return lista;
    });
  }
  function subirFoto(id, arquivo) {
    if (!S.fotos) return Promise.reject({ code: 'sem_recurso' });
    return encolher(arquivo).then(function (b) {
      return fora.assets.upload(b, b.type ? undefined : { type: 'image/jpeg' });
    }).then(function (r) {
      return fotos(id).then(function (lista) { return gravarFotos(id, lista.concat([{ id: r.id, url: r.url || urlDaFoto(r.id), em: Date.now() }])); });
    });
  }
  function tirarFoto(id, fotoId) {
    if (!S.fotos) return Promise.reject({ code: 'sem_recurso' });
    return fotos(id).then(function (lista) {
      return gravarFotos(id, lista.filter(function (f) { return f.id !== fotoId; }));
    }).then(function (lista) {
      return fora.assets.delete(fotoId).then(function () { return lista; }, function () { return lista; });
    });
  }

  var Nuvem = {
    estado: function () { return S; },
    pronto: null,
    aoMudar: function (f) { ouvintes.push(f); },
    item: function (id) { return itens.get(String(id)) || null; },
    /* A posição que quem cuida da página marcou para o imóvel, ou null. */
    posicao: function (id) { return locais.get(String(id)) || null; },
    /* A pesquisa de mercado do imóvel: undefined enquanto não foi lida, null se não há, ou { em, busca, obs, itens }. */
    mercado: function (id) { return mercados.get(String(id)); },
    buscarMercado: buscarMercado, arrumarMercado: arrumarMercado,
    /* O estudo de mercado do imóvel: undefined enquanto não foi lido, null se não há, ou a linha do estudo. */
    estudoDe: function (id) { return estudos.get(String(id)); }, estudoPronto: estudoPronto,
    buscarEstudo: buscarEstudo, pedirEstudo: pedirEstudo,
    aoMudarEstudo: function (f) { ouvintesDoEstudo.push(f); },
    /* A análise da matrícula guardada para todos (ou null), e se ela ainda trava uma nova (menos de 90 dias). */
    matriculaComum: function (id) { return matriculas.get(String(id)) || null; },
    matriculaTrava: function (id) { var v = matriculas.get(String(id)), dias = fora.matricula ? fora.matricula.dias : 90; return !!v && diasDe(v) < dias; },
    matriculaLiberaEm: function (id) { var v = matriculas.get(String(id)), t = v && Date.parse(v.compartilhada_em || ''); return isFinite(t) ? t + (fora.matricula ? fora.matricula.dias : 90) * 864e5 : 0; },
    compartilharMatricula: compartilharMatricula,
    aoMudarMatricula: function (f) { ouvintesDaMatricula.push(f); },
    /* Grava (ou, com null, apaga) a posição que vale para todos. Só quem edita a página consegue. */
    gravarPosicao: function (id, pos) {
      id = String(id);
      if (!S.fotos || (pos && !posValida(pos))) return Promise.reject({ code: 'sem_recurso' });
      var ref = fora.db.doc('locais/im-' + id);
      return (pos ? ref.set({ la: pos.la, lo: pos.lo, em: Date.now() }) : ref.delete()).then(function () {
        if (pos) locais.set(id, { la: pos.la, lo: pos.lo }); else locais.delete(id);
        avisar(id);
      });
    },
    todos: function () { var a = []; itens.forEach(function (v, k) { a.push({ id: k, v: v }); }); return a; },
    /* Junta "parcial" ao que já existe para o imóvel e guarda. Campo com valor undefined some. */
    gravar: function (id, parcial) {
      id = String(id);
      var v = Object.assign({}, itens.get(id) || {}, parcial, { em: Date.now() });
      Object.keys(v).forEach(function (k) { if (v[k] === undefined) delete v[k]; });
      itens.set(id, v);
      gravarLocal(); agendar(id); avisar(id);
      return v;
    },
    apagar: function (id) {
      id = String(id);
      if (!itens.has(id)) return;
      itens.delete(id);
      gravarLocal(); agendar(id); avisar(id);
    },
    fotos: fotos, subirFoto: subirFoto, tirarFoto: tirarFoto,
    capa: function (id) { return indiceFotos.get(String(id)) || null; },
    fotosJaLidas: function (id) { return fotosDe.get(String(id)) || null; },
    /* Pergunta ao Claude e devolve o JSON da resposta. Só existe com a página publicada. */
    perguntar: function (texto, op) {
      if (!S.ia) return Promise.reject({ code: 'sem_recurso' });
      return fora.sample.json(texto, op || {});
    }
  };

  lerLocal();
  Nuvem.pronto = ligar();
  raiz.Nuvem = Nuvem;
})(typeof self !== 'undefined' ? self : this);
