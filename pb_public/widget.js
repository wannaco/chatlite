/*! ChatLite widget — a tiny web chat backed by PocketBase.
 *
 *   <script src="https://chat.example.com/widget.js" data-site="SITE_KEY" defer></script>
 *
 * Optional: data-api="https://chat.example.com" (defaults to the script origin),
 *           data-position="left|right" (default right).
 *
 * No dependencies. State lives in localStorage (visitor token) so a returning
 * visitor keeps their conversation.
 */
(function () {
  'use strict';

  var script = document.currentScript || (function () {
    var s = document.getElementsByTagName('script');
    return s[s.length - 1];
  })();
  if (!script) return;

  var SITE_KEY = script.getAttribute('data-site');
  if (!SITE_KEY) { console.warn('[ChatLite] data-site is required'); return; }

  var API = (script.getAttribute('data-api') || script.src.replace(/\/widget\.js(\?.*)?$/, '')).replace(/\/$/, '');
  var POSITION = script.getAttribute('data-position') === 'left' ? 'left' : 'right';
  var STORE = 'chatlite_token_' + SITE_KEY;

  // ── i18n (en / es) ──────────────────────────────────────────────────────
  var I18N = {
    es: {
      chat: 'Chat', close: 'Cerrar', open: 'Abrir chat',
      placeholder: 'Escribí tu mensaje…', send: 'Enviar',
      note: 'Respuesta automática · si no contestamos, seguimos por WhatsApp',
      noteNoWa: 'Respuesta automática · una persona del equipo puede responder en cualquier momento',
      waLabel: 'Seguir por WhatsApp ↗',
      waMsg: 'Hola, vengo del chat de la web. Quiero hacer una consulta.',
      unavailable: 'El chat no está disponible ahora.',
      connect: 'No se pudo conectar.',
      collectSend: 'Enviar', collectNo: 'No, gracias', collectPhonePh: '+503 7123 4567', collectEmailPh: 'nombre@correo.com',
      collectNamePh: 'Tu nombre', collectTextPh: 'Tu respuesta', formPick: 'Elegí…',
      tooFast: 'Estás escribiendo muy rápido — esperá un segundo.',
      end: 'Terminar chat', ended: 'Chat terminado',
      startNew: 'Iniciar nueva conversación', reopen: 'Reabrir esta conversación',
      withAgent: 'Te atiende {name}',
      noteAgent: 'Una persona del equipo está atendiendo este chat'
    },
    en: {
      chat: 'Chat', close: 'Close', open: 'Open chat',
      placeholder: 'Type your message…', send: 'Send',
      note: 'Automatic reply · if nobody answers, we\'ll continue on WhatsApp',
      noteNoWa: 'Automatic reply · someone from the team can jump in at any time',
      waLabel: 'Continue on WhatsApp ↗',
      waMsg: 'Hi, I am coming from the website chat. I would like to ask a question.',
      unavailable: 'Chat is not available right now.',
      connect: 'Could not connect.',
      collectSend: 'Send', collectNo: 'No, thanks', collectPhonePh: '+503 7123 4567', collectEmailPh: 'name@email.com',
      collectNamePh: 'Your name', collectTextPh: 'Your answer', formPick: 'Pick\u2026',
      tooFast: 'You are sending messages very fast \u2014 give it a second.',
      end: 'End chat', ended: 'Chat ended',
      startNew: 'Start a new conversation', reopen: 'Reopen this conversation',
      withAgent: 'You are chatting with {name}',
      noteAgent: 'A person from the team is handling this chat'
    }
  };
  // data-lang on the script tag wins; otherwise the site's `lang` field (default es)
  var LANG = (script.getAttribute('data-lang') || '').toLowerCase();
  if (LANG !== 'en' && LANG !== 'es') LANG = 'es';
  function t(k) {
    return (I18N[LANG] && I18N[LANG][k]) || I18N.es[k] || k;
  }

  var state = {
    boxAt: {},
    open: false,
    token: null,
    site: null,
    messages: [],
    sending: false,
    polling: null,
    unread: 0,
    seen: 0,
    status: null,
    convId: null,
    closedBy: '',
    afterClose: 'new',
    visitorClose: false
  };

  try { state.token = localStorage.getItem(STORE) || null; } catch (e) {}

  // ── styles ───────────────────────────────────────────────────────────────
  var css = [
    '.cl-root{position:fixed;bottom:20px;' + POSITION + ':20px;z-index:2147483000;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,sans-serif}',
    '.cl-btn{width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;color:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 20px rgba(0,0,0,.25);transition:transform .15s ease;background:var(--cl-accent,#0099e5)}',
    '.cl-btn:hover{transform:scale(1.06)}',
    '.cl-btn svg{width:26px;height:26px;fill:currentColor}',
    '.cl-badge{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;border-radius:9px;background:#e03b3b;color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;padding:0 4px}',
    '.cl-panel{position:absolute;bottom:70px;' + POSITION + ':0;width:min(360px,calc(100vw - 32px));height:min(520px,calc(100vh - 110px));background:#fff;border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.28);display:none;flex-direction:column;overflow:hidden;color:#101318}',
    '.cl-panel.cl-open{display:flex}',
    '.cl-head{background:var(--cl-accent,#0099e5);color:#fff;padding:14px 16px;display:flex;align-items:center;justify-content:space-between}',
    '.cl-head b{font-size:15px}',
    '.cl-tw{display:flex;flex-direction:column;min-width:0}',
    '.cl-sub{font-size:12px;opacity:.92;display:flex;align-items:center;gap:6px;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.cl-sub:before{content:"";width:7px;height:7px;border-radius:50%;background:#3ddc84;flex:none}',
    '.cl-msg.cl-system{align-self:center;max-width:90%;background:none;border:0;padding:2px 8px;font-size:12px;color:#5b6673;text-align:center}',
    '.cl-close{background:none;border:0;color:#fff;font-size:22px;line-height:1;cursor:pointer;opacity:.85;padding:0 4px}',
    '.cl-acts{display:flex;align-items:center;gap:4px}',
    '.cl-end{display:none;background:none;border:0;color:#fff;cursor:pointer;opacity:.85;padding:0 4px;align-items:center}',
    '.cl-end.cl-on{display:inline-flex}',
    '.cl-ended{display:flex;flex-direction:column;gap:8px}',
    '.cl-ended-t{font-size:12px;color:#8b98a5;text-align:center}',
    '.cl-endbtn{border:0;border-radius:10px;background:var(--cl-accent,#0099e5);color:#fff;font:inherit;font-weight:600;padding:9px 12px;cursor:pointer}',
    '.cl-endbtn.cl-ghost{background:#fff;color:var(--cl-accent,#0099e5);border:1px solid var(--cl-accent,#0099e5)}',
    '.cl-ended-div{font-size:11px;color:#8b98a5;text-align:center;margin:6px 0 2px}',
    '.cl-body{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:8px;background:#f6f7f9}',
    '.cl-msg{max-width:82%;padding:8px 12px;border-radius:14px;white-space:pre-wrap;word-break:break-word}',
    '.cl-msg.cl-visitor{align-self:flex-end;background:var(--cl-accent,#0099e5);color:#fff;border-bottom-right-radius:4px}',
    '.cl-msg.cl-bot,.cl-msg.cl-agent{align-self:flex-start;background:#fff;border:1px solid #e3e6ea;border-bottom-left-radius:4px}',
    '.cl-msg.cl-agent{border-color:var(--cl-accent,#0099e5)}',
    '.cl-foot{border-top:1px solid #e3e6ea;padding:10px;display:flex;flex-direction:column;gap:8px;background:#fff}',
    '.cl-form{display:flex;gap:8px}',
    '.cl-input{flex:1;border:1px solid #d6dbe1;border-radius:10px;padding:9px 11px;font:inherit;outline:none}',
    '.cl-input:focus{border-color:var(--cl-accent,#0099e5)}',
    '.cl-send{border:0;border-radius:10px;background:var(--cl-accent,#0099e5);color:#fff;font-weight:600;padding:0 14px;cursor:pointer}',
    '.cl-send[disabled]{opacity:.5;cursor:default}',
    '.cl-wa{font-size:12.5px;text-align:center;text-decoration:none;color:var(--cl-accent,#0099e5);font-weight:600}',
    '.cl-note{font-size:11px;color:#8b98a5;text-align:center}',
    '.cl-opts{display:flex;flex-direction:column;gap:6px;align-items:flex-start;margin:2px 0 6px}',
    '.cl-collect{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:2px 0 8px;width:82%;max-width:300px}',
    '.cl-nav{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 8px}',
    '.cl-frm{display:flex;flex-direction:column;gap:7px;margin:2px 0 8px;width:90%;max-width:320px;background:#fff;border:1px solid #e3e6ea;border-radius:12px;padding:10px}',
    '.cl-hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0;pointer-events:none}',
    '.cl-frm-r{display:flex;flex-direction:column;gap:3px;font-size:12px;color:#5b6673}',
    '.cl-frm-in{border:1px solid #cfd6dd;border-radius:8px;padding:7px 9px;font:inherit;font-size:13px;background:#fff;color:#101318;min-width:0;width:100%}',
    '.cl-frm-in:focus{outline:none;border-color:var(--cl-accent,#0099e5)}',
    '.cl-frm-btns{display:flex;gap:6px;margin-top:2px}',
    '.cl-frm-send{background:var(--cl-accent,#0099e5);color:#fff;border:0;border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer}',
    '.cl-frm-no{background:#fff;color:#5b6673;border:1px solid #cfd6dd;border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer}',
    '.cl-navbtn{background:none;border:0;padding:2px 0;font:inherit;font-size:12.5px;color:var(--cl-accent,#0099e5);text-decoration:underline;cursor:pointer}',
    '.cl-collect-in{flex:1 1 100%;min-width:0;border:1px solid #cfd6dd;border-radius:9px;padding:8px 10px;font:inherit;font-size:13px;background:#fff;color:#101318}',
    '.cl-collect-in:focus{outline:none;border-color:var(--cl-accent,#0099e5)}',
    '.cl-collect button{border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer}',
    '.cl-collect-send{background:var(--cl-accent,#0099e5);color:#fff;border:0}',
    '.cl-collect-no{background:#fff;color:#5b6673;border:1px solid #cfd6dd}',
    '.cl-opt{background:#fff;border:1px solid var(--cl-accent,#0099e5);color:var(--cl-accent,#0099e5);border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer;text-align:left}',
    '.cl-opt:hover{background:var(--cl-accent,#0099e5);color:#fff}',
    '.cl-cards{display:flex;flex-direction:column;gap:6px;margin:2px 0 6px;width:82%;max-width:300px}',
    '.cl-card{display:block;background:#fff;border:1px solid #e3e6ea;border-radius:12px;overflow:hidden;text-decoration:none;color:#101318;box-shadow:0 1px 2px rgba(0,0,0,.05)}',
    '.cl-card:hover{border-color:var(--cl-accent,#0099e5)}',
    '.cl-card img{display:block;width:100%;height:128px;object-fit:cover;background:#eef1f4}',
    '.cl-card-b{padding:8px 10px}',
    '.cl-card-t{font-size:13px;font-weight:600;line-height:1.3;max-height:2.6em;overflow:hidden}',
    '.cl-card-d{font-size:12px;color:#5b6673;line-height:1.35;margin-top:2px;max-height:2.7em;overflow:hidden}',
    '.cl-card-u{font-size:11px;color:#8b98a5;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.cl-camp{position:absolute;bottom:70px;' + POSITION + ':0;width:min(320px,calc(100vw - 32px));background:#fff;border-radius:14px;box-shadow:0 12px 36px rgba(0,0,0,.24);overflow:hidden;color:#101318}',
    '.cl-camp-img{display:block;width:100%;height:120px;object-fit:cover;background:#eef1f4}',
    '.cl-camp-b{padding:12px 14px 14px;position:relative}',
    '.cl-camp-msg{font-size:13.5px;line-height:1.45;white-space:pre-wrap;padding-right:18px}',
    '.cl-camp-cta{margin-top:10px;border:0;border-radius:9px;background:var(--cl-accent,#0099e5);color:#fff;font:inherit;font-weight:600;font-size:13px;padding:9px 14px;cursor:pointer}',
    '.cl-camp-x{position:absolute;top:4px;right:6px;background:none;border:0;font-size:18px;line-height:1;cursor:pointer;color:#8b98a5;padding:2px 4px}',
    // small screens: the panel takes the whole screen instead of floating in a
    // corner, the way a native app screen does (Chatwoot behaves the same)
    '@media (max-width:640px){' +
      '.cl-root.cl-open .cl-btn{display:none}' +
      '.cl-panel{position:fixed;top:0;left:0;right:0;bottom:auto;width:100%;height:100vh;height:100dvh;border-radius:0;box-shadow:none}' +
      '.cl-head{padding-top:calc(14px + env(safe-area-inset-top,0px))}' +
      '.cl-foot{padding-bottom:calc(10px + env(safe-area-inset-bottom,0px))}' +
      '.cl-input{font-size:16px}' +
      '.cl-body{-webkit-overflow-scrolling:touch;overscroll-behavior:contain}' +
    '}'
  ].join('');
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  // ── DOM ──────────────────────────────────────────────────────────────────
  var root = document.createElement('div');
  root.className = 'cl-root';
  root.style.position = 'fixed';
  root.innerHTML =
    '<div class="cl-panel" role="dialog" aria-label="' + t('chat') + '">' +
      '<div class="cl-head"><span class="cl-tw"><b class="cl-title">' + t('chat') + '</b><span class="cl-sub" style="display:none"></span></span><span class="cl-acts">' +
        '<button type="button" class="cl-end" aria-label="' + t('end') + '" title="' + t('end') + '">' +
          '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>' +
        '</button>' +
        '<button class="cl-close" aria-label="' + t('close') + '">×</button></span></div>' +
      '<div class="cl-body"></div>' +
      '<div class="cl-foot">' +
        '<form class="cl-form"><input class="cl-input" type="text" autocomplete="off" placeholder="' + t('placeholder') + '" maxlength="1000">' +
        '<button class="cl-send" type="submit">' + t('send') + '</button></form>' +
        '<div class="cl-ended" style="display:none"><div class="cl-ended-t"></div>' +
          '<button type="button" class="cl-endbtn cl-new"></button>' +
          '<button type="button" class="cl-endbtn cl-ghost cl-reopen"></button></div>' +
        '<a class="cl-wa" target="_blank" rel="noopener" style="display:none"></a>' +
        '<div class="cl-note">' + t('note') + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="cl-camp" style="display:none"></div>' +
    '<button class="cl-btn" aria-label="' + t('open') + '">' +
      '<svg viewBox="0 0 24 24"><path d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z"/></svg>' +
      '<span class="cl-badge" style="display:none">0</span>' +
    '</button>';
  document.body.appendChild(root);

  var panel = root.querySelector('.cl-panel');
  var body = root.querySelector('.cl-body');
  var form = root.querySelector('.cl-form');
  var input = root.querySelector('.cl-input');
  var sendBtn = root.querySelector('.cl-send');
  var btn = root.querySelector('.cl-btn');
  var badge = root.querySelector('.cl-badge');
  var title = root.querySelector('.cl-title');
  var sub = root.querySelector('.cl-sub');
  var waLink = root.querySelector('.cl-wa');
  var endBtn = root.querySelector('.cl-end');
  var endedEl = root.querySelector('.cl-ended');
  var endedText = root.querySelector('.cl-ended-t');
  var newBtn = root.querySelector('.cl-new');
  var reopenBtn = root.querySelector('.cl-reopen');

  // ── api ──────────────────────────────────────────────────────────────────
  function post(path, data) {
    return fetch(API + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, json: j }; }); });
  }

  var noteEl = root.querySelector('.cl-note');
  function applyNote() {
    // once a person has the chat, "Automatic reply" is no longer true
    if (noteEl) noteEl.textContent = state.agentName ? t('noteAgent') : ((state.site && state.site.whatsapp) ? t('note') : t('noteNoWa'));
  }

  function applyLang(l) {
    if (l === 'en' || l === 'es') LANG = l;
    input.placeholder = t('placeholder');
    sendBtn.textContent = t('send');
    root.querySelector('.cl-close').setAttribute('aria-label', t('close'));
    endBtn.setAttribute('aria-label', t('end'));
    endBtn.setAttribute('title', t('end'));
    btn.setAttribute('aria-label', t('open'));
    applyNote();
    if (state.site && state.site.whatsapp) waLink.textContent = t('waLabel');
    applyAgent();
    applyFoot();
  }

  // footer: reply box while the chat is live, or the after-close actions
  function applyFoot() {
    var closed = state.status === 'closed';
    form.style.display = closed ? 'none' : '';
    endedEl.style.display = closed ? '' : 'none';
    endBtn.classList.toggle('cl-on', !closed && state.visitorClose && !!state.token && !!state.convId);
    if (!closed) return;
    var mode = state.afterClose || 'new';
    endedText.textContent = t('ended');
    newBtn.textContent = t('startNew');
    reopenBtn.textContent = t('reopen');
    newBtn.style.display = (mode === 'new' || mode === 'ask') ? '' : 'none';
    reopenBtn.style.display = (mode === 'reopen' || mode === 'ask') ? '' : 'none';
  }

  // one shape for every server reply: session, messages, close, reopen, new
  function applyPayload(d, force) {
    if (!d) return;
    var changed = !!force;
    if (d.conversation !== undefined && d.conversation !== state.convId) { state.convId = d.conversation; changed = true; }
    if (d.status !== undefined && d.status !== state.status) { state.status = d.status; changed = true; }
    if (d.closed_by !== undefined) state.closedBy = d.closed_by || '';
    if (d.visitor_close !== undefined) state.visitorClose = !!d.visitor_close;
    if (d.after_close !== undefined) state.afterClose = d.after_close || 'new';
    if (d.agent_name !== undefined) { state.agentName = d.agent_name || ''; applyAgent(); }
    if (d.messages && (force || d.messages.length !== state.messages.length)) { state.messages = d.messages; changed = true; }
    if (changed) renderMessages();
    applyFoot();
  }

  // who is looking after the chat, under the title (hidden until someone is assigned)
  function applyAgent() {
    var n = state.agentName || '';
    sub.textContent = n ? t('withAgent').replace('{name}', n) : '';
    sub.style.display = n ? '' : 'none';
    applyNote();
  }

  function endChat() {
    if (!state.token) return;
    post('/api/chat/close', { token: state.token })
      .then(function (res) { if (res.ok) applyPayload(res.json, true); })
      .catch(function () {});
  }
  function startNew() {
    if (!state.token) return;
    post('/api/chat/conversation/new', { token: state.token })
      .then(function (res) { if (res.ok) { applyPayload(res.json, true); input.focus(); } })
      .catch(function () {});
  }
  function reopenChat() {
    if (!state.token) return;
    post('/api/chat/reopen', { token: state.token })
      .then(function (res) { if (res.ok) { applyPayload(res.json, true); input.focus(); } })
      .catch(function () {});
  }

  function applySite(site) {
    if (!site) return;
    state.site = site;
    state.afterClose = site.after_close || 'new';
    state.visitorClose = !!site.visitor_close;
    applyNote();
    if (site.lang) applyLang(String(site.lang).toLowerCase());
    if (site.accent) root.style.setProperty('--cl-accent', site.accent);
    title.textContent = site.name || t('chat');
    if (site.whatsapp) {
      var msg = encodeURIComponent(t('waMsg'));
      waLink.href = 'https://wa.me/' + String(site.whatsapp).replace(/\D/g, '') + '?text=' + msg;
      waLink.textContent = t('waLabel');
      waLink.style.display = '';
    }
  }

  function renderMessages() {
    var html = '';
    var lastOpt = -1;
    for (var li = 0; li < state.messages.length; li++) {
      if (state.messages[li].options && state.messages[li].options.length) lastOpt = li;
    }
    for (var i = 0; i < state.messages.length; i++) {
      var m = state.messages[i];
      var role = m.role === 'visitor' ? 'visitor' : (m.role === 'agent' ? 'agent' : (m.role === 'system' ? 'system' : 'bot'));
      html += '<div class="cl-msg cl-' + role + '">' + escapeHtml(m.body) + '</div>';
      if (m.cards && m.cards.length) {
        html += '<div class="cl-cards">';
        for (var ci = 0; ci < m.cards.length; ci++) {
          var c = m.cards[ci] || {};
          if (!c.url) continue;
          html += '<a class="cl-card" href="' + escapeHtml(c.url) + '" target="_blank" rel="noopener noreferrer">';
          if (c.image) html += '<img src="' + escapeHtml(c.image) + '" alt="" loading="lazy">';
          html += '<div class="cl-card-b">';
          if (c.title) html += '<div class="cl-card-t">' + escapeHtml(c.title) + '</div>';
          if (c.description) html += '<div class="cl-card-d">' + escapeHtml(c.description) + '</div>';
          if (c.domain) html += '<div class="cl-card-u">' + escapeHtml(c.domain) + '</div>';
          html += '</div></a>';
        }
        html += '</div>';
      }
      if (state.status !== 'closed' && i === state.messages.length - 1 && m.collect && m.collect.kind === 'form') {
        if (!state.boxAt[m.id]) state.boxAt[m.id] = Date.now();
        var fl = m.collect.fields || [];
        html += '<div class="cl-frm">';
        for (var fi = 0; fi < fl.length; fi++) {
          var f = fl[fi] || {};
          html += '<label class="cl-frm-r"><span>' + escapeHtml(f.label || f.key || '') + '</span>';
          if (f.type === 'select') {
            html += '<select class="cl-frm-in" data-key="' + escapeHtml(f.key || '') + '">' +
              '<option value="">' + escapeHtml(t('formPick')) + '</option>';
            var ops = f.options || [];
            for (var oi = 0; oi < ops.length; oi++) {
              html += '<option value="' + escapeHtml(ops[oi]) + '">' + escapeHtml(ops[oi]) + '</option>';
            }
            html += '</select>';
          } else {
            var ftype = f.type === 'number' ? 'number' : (f.type === 'email' ? 'email' : (f.type === 'tel' ? 'tel' : 'text'));
            html += '<input class="cl-frm-in" data-key="' + escapeHtml(f.key || '') + '" type="' + ftype + '"' +
              (ftype === 'number' ? ' inputmode="numeric"' : '') +
              ' placeholder="' + escapeHtml(f.placeholder || '') + '" maxlength="120" autocomplete="off">';
          }
          html += '</label>';
        }
        html += '<input class="cl-hp" tabindex="-1" autocomplete="off" aria-hidden="true">' +
          '<div class="cl-frm-btns">' +
          '<button type="button" class="cl-frm-send">' + escapeHtml(t('collectSend')) + '</button>' +
          '<button type="button" class="cl-frm-no">' + escapeHtml(t('collectNo')) + '</button>' +
          '</div></div>';
      } else if (state.status !== 'closed' && i === state.messages.length - 1 && m.collect && m.collect.kind) {
        if (!state.boxAt[m.id]) state.boxAt[m.id] = Date.now();
        var kd = m.collect.kind;
        var ck = kd === 'email' ? 'email' : (kd === 'phone' ? 'tel' : 'text');
        var cph = kd === 'email' ? t('collectEmailPh')
          : (kd === 'phone' ? t('collectPhonePh')
          : (kd === 'name' ? t('collectNamePh') : t('collectTextPh')));
        html += '<div class="cl-collect" data-kind="' + escapeHtml(m.collect.kind) + '">' +
          '<input class="cl-collect-in" type="' + ck + '" inputmode="' + ck + '" autocomplete="off" placeholder="' + escapeHtml(cph) + '" maxlength="80">' +
          '<button type="button" class="cl-collect-send">' + escapeHtml(t('collectSend')) + '</button>' +
          '<button type="button" class="cl-collect-no">' + escapeHtml(t('collectNo')) + '</button>' +
          '<input class="cl-hp" tabindex="-1" autocomplete="off" aria-hidden="true">' +
          '</div>';
      }
      if (state.status !== 'closed' && i === lastOpt && i === state.messages.length - 1 && m.options && m.options.length) {
        var mainOpts = [], navOpts = [];
        for (var oj = 0; oj < m.options.length; oj++) {
          (m.options[oj].nav ? navOpts : mainOpts).push(m.options[oj]);
        }
        if (mainOpts.length) {
          html += '<div class="cl-opts">';
          for (var j = 0; j < mainOpts.length; j++) {
            html += '<button type="button" class="cl-opt" data-send="' + escapeHtml(mainOpts[j].label) + '">' + escapeHtml(mainOpts[j].label) + '</button>';
          }
          html += '</div>';
        }
        if (navOpts.length) {
          html += '<div class="cl-nav">';
          for (var jn = 0; jn < navOpts.length; jn++) {
            html += '<button type="button" class="cl-navbtn" data-send="' + escapeHtml(navOpts[jn].label) + '">' + escapeHtml(navOpts[jn].label) + '</button>';
          }
          html += '</div>';
        }
      }
    }
    if (state.status === 'closed') {
      html += '<div class="cl-ended-div">' + escapeHtml(t('ended')) + '</div>';
    }
    body.innerHTML = html;
    body.scrollTop = body.scrollHeight;
    if (state.open) { state.seen = state.messages.length; updateBadge(); }
    applyFoot();
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function updateBadge() {
    var n = state.open ? 0 : Math.max(0, state.messages.length - state.seen);
    state.unread = n;
    badge.style.display = n ? 'flex' : 'none';
    badge.textContent = String(n);
  }

  function startPolling() {
    stopPolling();
    state.polling = setInterval(function () {
      if (!state.token || !state.open) return;
      refreshMessages();
    }, 2500);
  }
  function stopPolling() { if (state.polling) { clearInterval(state.polling); state.polling = null; } }

  // ── flow ─────────────────────────────────────────────────────────────────
  // one session request at a time: open() and the campaign CTA both need it
  var sessionP = null;
  function ensureSession(cb) {
    if (state.token) { if (cb) cb(state.token); return; }
    if (!sessionP) {
      sessionP = post('/api/chat/session', { site_key: SITE_KEY, page: location.href })
        .then(function (res) {
          if (!res.ok) { body.innerHTML = '<div class="cl-note">' + t('unavailable') + ' (HTTP ' + res.status + ' / ' + API + ')</div>'; return null; }
          state.token = res.json.token;
          try { localStorage.setItem(STORE, state.token); } catch (e) {}
          applySite(res.json.site);
          state.messages = [];
          applyPayload(res.json, true);
          if (state.open) { startPolling(); }
          return state.token;
        })
        .catch(function (e) {
          body.innerHTML = '<div class="cl-note">' + t('connect') + ' (' + (e && e.message ? e.message : 'no detail') + ')';
          return null;
        })
        .then(function (tok) { sessionP = null; if (tok && cb) cb(tok); return tok; });
    } else if (cb) {
      sessionP.then(function (tok) { if (tok) cb(tok); });
    }
  }

  // ── mobile: on small screens the panel is the whole screen, so it has to be
  //    pinned to what is actually visible — otherwise the on-screen keyboard
  //    slides over the reply box
  var mqMobile = window.matchMedia ? window.matchMedia('(max-width:640px)') : { matches: false };
  function fitViewport() {
    if (!state.open || !mqMobile.matches) { panel.style.height = ''; panel.style.top = ''; return; }
    var vv = window.visualViewport;
    if (!vv) return;
    panel.style.height = Math.round(vv.height) + 'px';
    panel.style.top = Math.round(vv.offsetTop) + 'px';
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitViewport);
    window.visualViewport.addEventListener('scroll', fitViewport);
  }
  window.addEventListener('resize', fitViewport);
  window.addEventListener('orientationchange', fitViewport);

  function open() {
    state.open = true;
    panel.classList.add('cl-open');
    root.classList.add('cl-open');
    fitViewport();
    if (state.token) {
      // returning visitor: refresh messages then poll
      refreshMessages();
      startPolling();
    } else {
      ensureSession();
    }
    // on a phone, let the visitor see the screen before the keyboard covers half of it
    if (!mqMobile.matches) input.focus();
  }

  function close() {
    state.open = false;
    panel.classList.remove('cl-open');
    root.classList.remove('cl-open');
    panel.style.height = '';
    panel.style.top = '';
    stopPolling();
  }

  btn.addEventListener('click', function () { state.open ? close() : open(); });
  root.querySelector('.cl-close').addEventListener('click', close);
  endBtn.addEventListener('click', endChat);
  newBtn.addEventListener('click', startNew);
  reopenBtn.addEventListener('click', reopenChat);

  // ── bot traps: the hidden field a human never fills, and how long the card
  //    was on screen before it was sent (a script posts in milliseconds)
  function hpVal(rootSel) {
    var el = (rootSel || root).querySelector('.cl-hp');
    return el ? String(el.value || '') : '';
  }
  function boxElapsedMs() {
    var last = state.messages.length ? state.messages[state.messages.length - 1] : null;
    if (!last || !last.collect) return 5000;
    var at = state.boxAt[last.id] || 0;
    return at ? (Date.now() - at) : 5000;
  }

  function sendText(text) {
    text = String(text || '').trim();
    if (!text || state.sending || !state.token) return;
    state.sending = true; sendBtn.disabled = true;
    // optimistic
    state.messages.push({ id: 'tmp-' + Date.now(), role: 'visitor', body: text });
    renderMessages();
    post('/api/chat/message', { token: state.token, text: text, hp: hpVal(), el: boxElapsedMs() })
      .then(function (res) {
        state.sending = false; sendBtn.disabled = false;
        if (res.ok && res.json.messages) { applyPayload(res.json, true); }
        else if (res.status === 429) {
          state.messages.push({ id: 't429-' + Date.now(), role: 'bot', body: t('tooFast') });
          renderMessages();
        }
      })
      .catch(function () { state.sending = false; sendBtn.disabled = false; });
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var text = input.value.trim();
    if (!text || state.sending || !state.token) return;
    input.value = '';
    sendText(text);
  });

  // a multi-field form: one Send for all the fields
  function sendForm(vals) {
    if (state.sending || !state.token) return;
    state.sending = true;
    var box = root.querySelector('.cl-frm');
    post('/api/chat/form', { token: state.token, values: vals, hp: hpVal(box || root), el: boxElapsedMs() })
      .then(function (res) {
        state.sending = false;
        if (res.ok && res.json.messages) { applyPayload(res.json, true); }
        else if (res.status === 429) {
          state.messages.push({ id: 't429-' + Date.now(), role: 'bot', body: t('tooFast') });
          renderMessages();
        }
      })
      .catch(function () { state.sending = false; });
  }

  // "No, thanks" on the collect box -> stop asking for the phone / email
  function declineAsk(label, kind) {
    if (state.sending || !state.token) return;
    state.sending = true;
    post('/api/chat/ask/decline', { token: state.token, label: label || '', kind: kind || '', hp: hpVal() })
      .then(function (res) {
        state.sending = false;
        if (res.ok && res.json.messages) { applyPayload(res.json, true); }
      })
      .catch(function () { state.sending = false; });
  }

  body.addEventListener('click', function (ev) {
    var tgt = ev.target;
    if (!tgt || !tgt.closest) return;
    // menu option buttons
    var el = tgt.closest('.cl-opt');
    if (el) { sendText(el.getAttribute('data-send')); return; }
    // menu navigation (Home / Back)
    var nb = tgt.closest('.cl-navbtn');
    if (nb) { sendText(nb.getAttribute('data-send')); return; }
    // form card: Send (collects every field at once)
    var formSend = tgt.closest('.cl-frm-send');
    if (formSend) {
      var fbox = formSend.closest('.cl-frm');
      var vals = {}, any = false, firstEmpty = null;
      Array.prototype.forEach.call(fbox.querySelectorAll('.cl-frm-in'), function (el) {
        var v = String(el.value || '').trim();
        vals[el.getAttribute('data-key') || ''] = v;
        if (v) any = true; else if (!firstEmpty && el.tagName !== 'SELECT') firstEmpty = el;
      });
      if (!any) { if (firstEmpty) firstEmpty.focus(); return; }
      sendForm(vals);
      return;
    }
    var formNo = tgt.closest('.cl-frm-no');
    if (formNo) { declineAsk(formNo.textContent.trim(), 'form'); return; }
    // collect box: Send
    var sendEl = tgt.closest('.cl-collect-send');
    if (sendEl) {
      var box = sendEl.closest('.cl-collect');
      var inp = box ? box.querySelector('.cl-collect-in') : null;
      var val = inp ? inp.value.trim() : '';
      if (val) { inp.value = ''; sendText(val); } else if (inp) inp.focus();
      return;
    }
    // collect box: No, thanks
    var noEl = tgt.closest('.cl-collect-no');
    if (noEl) { declineAsk(noEl.textContent.trim()); return; }
  });

  // Enter inside the collect input submits it
  body.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Enter' || !ev.target || !ev.target.classList) return;
    if (!ev.target.classList.contains('cl-collect-in')) return;
    ev.preventDefault();
    var box = ev.target.closest('.cl-collect');
    var btn = box ? box.querySelector('.cl-collect-send') : null;
    if (btn) btn.click();
  });

  // ── campaigns (popups shown on matching pages) ───────────────────────────
  var campEl = root.querySelector('.cl-camp');
  var CAMP_SEEN_KEY = STORE + '_seen';
  function campSeen() {
    try { var a = JSON.parse(localStorage.getItem(CAMP_SEEN_KEY) || '[]'); return a && a.length ? a : []; }
    catch (e) { return []; }
  }
  function markCampSeen(id) {
    try {
      var a = campSeen();
      if (a.indexOf(id) === -1) a.push(id);
      localStorage.setItem(CAMP_SEEN_KEY, JSON.stringify(a));
    } catch (e) {}
  }
  function campEvent(id, type, action, cb) {
    try {
      post('/api/chat/campaign/event', { site_key: SITE_KEY, id: id, type: type, token: state.token || null, action: action || 'chat' })
        .then(function () { if (typeof cb === 'function') cb(); })
        .catch(function () {});
    } catch (e) {}
  }
  function refreshMessages() {
    if (!state.token) return;
    fetch(API + '/api/chat/messages?token=' + encodeURIComponent(state.token))
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) applyPayload(d); })
      .catch(function () {});
  }
  function showCampaign(c) {
    if (!c || !c.id || state.open) return;
    var html = '';
    if (c.image) html += '<img class="cl-camp-img" src="' + escapeHtml(c.image) + '" alt="" loading="lazy">';
    html += '<div class="cl-camp-b">';
    if (c.message) html += '<div class="cl-camp-msg">' + escapeHtml(c.message) + '</div>';
    if (c.cta_label) {
      html += '<button type="button" class="cl-camp-cta" data-id="' + escapeHtml(c.id) + '"' +
        ' data-action="' + escapeHtml(c.cta_action || 'chat') + '"' +
        ' data-url="' + escapeHtml(c.cta_url || '') + '"' +
        ' data-prefill="' + escapeHtml(c.prefill || '') + '">' + escapeHtml(c.cta_label) + '</button>';
    }
    html += '<button type="button" class="cl-camp-x" aria-label="' + t('close') + '">×</button></div>';
    campEl.innerHTML = html;
    campEl.style.display = 'block';
    markCampSeen(c.id);
    campEvent(c.id, 'impression');
  }
  campEl.addEventListener('click', function (ev) {
    var tgt = ev.target;
    if (!tgt || !tgt.closest) return;
    if (tgt.closest('.cl-camp-x')) { campEl.style.display = 'none'; return; }
    var cta = tgt.closest('.cl-camp-cta');
    if (!cta) return;
    var id = cta.getAttribute('data-id'), act = cta.getAttribute('data-action');
    var url = cta.getAttribute('data-url'), pre = cta.getAttribute('data-prefill');
    campEl.style.display = 'none';
    if (act === 'link') {
      // even a link CTA records the campaign in the visitor's conversation
      ensureSession(function () { campEvent(id, 'click', 'link'); });
      if (url) window.open(url, '_blank', 'noopener');
    } else {
      open();
      ensureSession(function () {
        // records the click + tags the conversation with the campaign and puts
        // the campaign message in the thread (like Chatwoot), then refresh
        campEvent(id, 'click', 'chat', function () { setTimeout(refreshMessages, 250); });
      });
      if (pre) { input.value = pre; input.focus(); }
    }
  });
  function loadCampaign() {
    post('/api/chat/campaign', { site_key: SITE_KEY, url: location.href, token: state.token || null, seen: campSeen() })
      .then(function (res) {
        if (!res.ok) return;
        var c = res.json && res.json.campaign;
        if (!c) return;
        var d = parseInt(c.delay_seconds || 0, 10);
        if (isNaN(d) || d < 0) d = 0;
        if (d > 600) d = 600;
        setTimeout(function () { showCampaign(c); }, d * 1000);
      })
      .catch(function () {});
  }

  // Returning visitor who already has a token: fetch the site config quietly so
  // the button shows the right colour before the panel is opened.
  if (state.token) {
    post('/api/chat/session', { site_key: SITE_KEY, token: state.token, page: location.href })
      .then(function (res) {
        if (res.ok) { applySite(res.json.site); applyPayload(res.json, true); updateBadge(); }
      })
      .catch(function () {});
  }

  // Public API: the host site's own buttons can open/close the chat
  // (window.ChatLite.toggle() · .open() · .close()).
  window.ChatLite = {
    open: open,
    close: close,
    toggle: function () { if (state.open) close(); else open(); },
  };

  loadCampaign();
})();
