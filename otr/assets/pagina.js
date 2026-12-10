/* MCF On The Road: botões de reserva, dados do evento, contagem de dias e cor da barra do topo.
   Preço, data, vagas e "esgotado" vêm do evento cadastrado no app (Admin > Experiências & Eventos).
   Se o app não responder, a página fica com os textos que já estão no index.html. */
(function () {
  'use strict';
  var CFG = window.OTR_CONFIG || {};
  function todos(sel) { return [].slice.call(document.querySelectorAll(sel)); }
  function texto(sel, t) { todos(sel).forEach(function (el) { el.textContent = t; }); }

  // botões de reserva: levam para a tela de reserva do app e carregam os parâmetros do link (utm etc.)
  var destino = String(CFG.reservar || (CFG.slug ? '/evento/' + CFG.slug + '/reservar' : '#reserva')).trim();
  if (destino.charAt(0) === '/' && location.search.length > 1) destino += (destino.indexOf('?') < 0 ? '?' : '&') + location.search.slice(1);
  var botoes = todos('[data-checkout]');
  botoes.forEach(function (a) { a.href = destino; });

  // contagem de dias até o jantar (AAAA-MM-DD)
  function contagem(dia) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia || ''); if (!m) return;
    var hoje = new Date(), dias = Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())) / 864e5);
    var txt = dias > 1 ? 'Faltam ' + dias + ' dias.' : dias === 1 ? 'Falta 1 dia.' : dias === 0 ? 'É hoje.' : '';
    if (txt) texto('[data-faltam]', txt);
  }
  contagem(CFG.data);

  function reais(v) { return 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); }

  // data do evento escrita por extenso, sempre no horário de Brasília
  function datas(iso) {
    var d = new Date(iso); if (isNaN(d.getTime()) || !window.Intl || !Intl.DateTimeFormat.prototype.formatToParts) return null;
    try {
      var p = {};
      new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
        .formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
      var n = {};
      new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' })
        .formatToParts(d).forEach(function (x) { n[x.type] = x.value; });
      var sem = p.weekday.charAt(0).toUpperCase() + p.weekday.slice(1);
      return { curto: p.day + ' de ' + p.month, longo: sem + ', ' + p.day + ' de ' + p.month + ' de ' + p.year, semAno: sem + ', ' + p.year + '.', dia: n.year + '-' + n.month + '-' + n.day };
    } catch (e) { return null; }
  }

  // quadradinhos do resumo: um por cadeira, parceiros (verde) e novatos intercalados
  function quadradinhos(total, parceiros) {
    var caixa = document.querySelector('[data-lugares]'); if (!caixa || total < 2 || total > 80) return;
    var html = '', k;
    for (k = 0; k < total; k++) html += '<i style="background:var(' + (Math.floor((k + 1) * parceiros / total) > Math.floor(k * parceiros / total) ? '--verde' : '--papel-3') + ')"></i>';
    caixa.innerHTML = html; caixa.style.gridTemplateColumns = 'repeat(' + Math.ceil(total / 2) + ', 1fr)';
  }

  function aplicar(ev) {
    if (!ev || typeof ev !== 'object') return;
    if (+ev.valor > 0) texto('[data-preco]', reais(+ev.valor));
    var d = ev.data_hora ? datas(ev.data_hora) : null;
    if (d) { texto('[data-quando="curto"]', d.curto); texto('[data-quando="longo"]', d.longo); texto('[data-quando="sem-ano"]', d.semAno); contagem(d.dia); }

    var par = +ev.vagas_parceiros, nov = +ev.vagas_novatos, tot = +ev.vagas_total;
    if (par > 0 && nov > 0) {
      tot = par + nov;
      texto('[data-n="parceiros"]', String(par)); texto('[data-n="novatos"]', String(nov));
      if (par !== 15 || nov !== 15) quadradinhos(tot, par);
    }
    if (tot > 0) texto('[data-n="total"]', String(tot));

    var rt = ev.restantes_total, rp = ev.restantes_parceiros, rn = ev.restantes_novatos, msg = '';
    function restam(q) { return q === 1 ? 'Resta 1 cadeira' : 'Restam ' + q + ' cadeiras'; }
    if (ev.esgotado === true) {
      msg = 'As cadeiras de Curitiba acabaram.';
      botoes.forEach(function (a) { a.textContent = 'Esgotado'; a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); a.classList.add('off'); });
    } else if (rp === 0 && rn > 0) msg = 'As cadeiras de parceiros acabaram. ' + restam(rn) + ' para novatos.';
    else if (rn === 0 && rp > 0) msg = 'As cadeiras de novatos acabaram. ' + restam(rp) + ' para parceiros MCF.';
    else if (typeof rt === 'number' && rt > 0 && rt <= 8) msg = restam(rt) + '.';
    var aviso = document.querySelector('[data-aviso-vagas]');
    if (aviso && msg) { aviso.textContent = msg; aviso.hidden = false; }
  }

  if (CFG.api && CFG.chave && CFG.slug && window.fetch) {
    fetch(String(CFG.api).replace(/\/+$/, '') + '/rest/v1/rpc/evento_vitrine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: CFG.chave, Authorization: 'Bearer ' + CFG.chave },
      body: JSON.stringify({ p_slug: CFG.slug })
    }).then(function (r) { return r.ok ? r.json() : null; }).then(aplicar).catch(function () {});
  }

  // barra do topo: escura sobre as partes pretas, clara sobre as seções de leitura
  var nav = document.getElementById('nav'), escuras = todos('[data-nav="dark"]'), pedido = false;
  function pintaNav() {
    pedido = false; if (!nav) return; var escuro = false, i, r;
    for (i = 0; i < escuras.length; i++) { r = escuras[i].getBoundingClientRect(); if (r.top <= 26 && r.bottom > 26) { escuro = true; break; } }
    nav.classList.toggle('dark', escuro);
  }
  window.addEventListener('scroll', function () { if (!pedido) { pedido = true; requestAnimationFrame(pintaNav); } }, { passive: true });
  window.addEventListener('resize', pintaNav);
  pintaNav();
})();
