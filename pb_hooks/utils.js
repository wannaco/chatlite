/// <reference path="../pb_data/types.d.ts" />
/**
 * ChatLite — web widget chat + backend automations on PocketBase.
 *
 * Every collection is locked (no public API rules); the widget talks only to
 * the routes below and the handlers run as $app (full access).
 *
 *   POST /api/chat/session    {site_key, token?}  -> visitor token + messages
 *   POST /api/chat/message    {token, text}       -> stores + automations
 *   GET  /api/chat/messages?token=...             -> poll
 *   POST /api/chat/agent-reply {conversation, text} (superuser) -> human reply
 */

// ── helpers ────────────────────────────────────────────────────────────────

function readJSONField(rec, field, fallback) {
  try {
    var v = rec.get(field);
    if (v === null || v === undefined || v === "") return fallback;
    // json fields may come back as a plain JS object, or as raw bytes/string
    if (typeof v === "object" && typeof v.length === "undefined") return v;
    var s = typeof v === "string" ? v : toString(v);
    return JSON.parse(s);
  } catch (err) {
    return fallback;
  }
}

// ── anti-spam guards ────────────────────────────────────────────────────────
// Fixed-window counters kept in PocketBase's in-memory store (per process, they
// reset on restart) — enough to stop a loop or a bot without a new collection.
/** true while the key is under `max` hits in the current `windowMs` window */
function allowHit(key, max, windowMs) {
  try {
    var st = $app.store();
    var now = Date.now();
    var rec = st.get(key);
    if (!rec || !rec.reset || now > rec.reset) {
      st.set(key, { count: 1, reset: now + windowMs });
      return true;
    }
    if (rec.count >= max) return false;
    rec.count = rec.count + 1;
    st.set(key, rec);
    return true;
  } catch (err) {
    return true; // never block on a guard failure
  }
}

/** the visitor's IP as the proxy chain reports it (Cloudflare / Traefik / direct) */
function clientIP(e) {
  try {
    var info = e.requestInfo() || {};
    var h = (info.headers) || {};
    var cf = h["cf-connecting-ip"] || h["CF-Connecting-IP"];
    if (cf) return String(cf).split(",")[0].trim();
    var xff = h["x-forwarded-for"] || h["X-Forwarded-For"];
    if (xff) return String(xff).split(",")[0].trim();
    var xr = h["x-real-ip"] || h["X-Real-IP"];
    if (xr) return String(xr).trim();
    return String(e.realIP ? e.realIP() : "");
  } catch (err) {
    return "";
  }
}

function siteByKey(key) {
  if (!key) return null;
  try {
    return $app.findFirstRecordByData("chat_sites", "site_key", toString(key));
  } catch (err) {
    return null;
  }
}

function visitorByToken(token) {
  if (!token) return null;
  try {
    return $app.findFirstRecordByData("chat_visitors", "token", toString(token));
  } catch (err) {
    return null;
  }
}

function latestConversation(visitorId) {
  // the conversation the visitor is in: the newest one that is still alive.
  // when they all are closed we fall back to the newest closed one, so the
  // widget can show that thread with the "chat ended" divider and the
  // start-new / reopen buttons the site allows.
  var rows = $app.findRecordsByFilter(
    "chat_conversations",
    "visitor = {:v} && status != 'closed'",
    "-created",
    1,
    0,
    { v: visitorId }
  );
  if (rows.length) return rows[0];
  rows = $app.findRecordsByFilter(
    "chat_conversations",
    "visitor = {:v}",
    "-created",
    1,
    0,
    { v: visitorId }
  );
  return rows.length ? rows[0] : null;
}

// what the widget offers once the conversation is closed:
// "new" (start a new one) | "reopen" (reopen this one) | "ask" (both)
function afterClose(site) {
  var a = site ? site.getString("after_close") : "";
  return a === "reopen" || a === "ask" ? a : "new";
}

// close a conversation and record who did it: "visitor" | "agent" | "auto"
function markClosed(conv, by) {
  conv.set("status", "closed");
  conv.set("closed_by", by || "");
  conv.set("closed_at", new Date().toISOString());
  // a closed chat is not waiting for an answer any more
  conv.set("awaiting", "");
  conv.set("awaiting_tries", 0);
  conv.set("awaiting_key", "");
  conv.set("unread_agent", 0);
  $app.save(conv);
}

// put a closed conversation back in play (visitor reopen / agent reply)
function markReopened(conv) {
  conv.set("status", "open");
  conv.set("closed_by", "");
  conv.set("closed_at", "");
  $app.save(conv);
}

function messagesOf(convId, includeInternal) {
  var rows = $app.findRecordsByFilter(
    "chat_messages",
    "conversation = {:c}",
    "created",
    300,
    0,
    { c: convId }
  );
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var role = rows[i].getString("role");
    if (!includeInternal && role === "note") continue;
    var m = {
      id: rows[i].id,
      role: role,
      body: rows[i].getString("body"),
      created: rows[i].getString("created"),
    };
    var opts = readJSONField(rows[i], "options", null);
    if (opts && opts.length) m.options = opts;
    var cards = readJSONField(rows[i], "cards", null);
    if (cards && cards.length) m.cards = cards;
    var collect = readJSONField(rows[i], "collect", null);
    if (collect && collect.kind) m.collect = collect;
    out.push(m);
  }
  return out;
}

function addMessage(conv, role, body, options, linkUrl, collect) {
  var col = $app.findCollectionByNameOrId("chat_messages");
  var rec = new Record(col);
  rec.set("conversation", conv.id);
  rec.set("role", role);
  rec.set("body", body);
  if (options && options.length) rec.set("options", JSON.stringify(options));
  // inline "collect" box: { kind: "phone" | "email" } -> the widget shows an
  // input + Send + "No, thanks" under this bubble
  if (collect && collect.kind) rec.set("collect", JSON.stringify(collect));
  // link previews: URLs in a bot/agent message (plus an explicit menu link)
  // become small cards the widget renders under the bubble. Visitor messages
  // are never fetched.
  if (role === "bot" || role === "agent") {
    try {
      var lp = require(__hooks + "/links.js");
      var cards = lp.cardsFor(body, linkUrl);
      if (cards && cards.length) rec.set("cards", JSON.stringify(cards));
    } catch (err) {
      $app.logger().warn("chatlite link preview failed", "err", String(err));
    }
  }
  $app.save(rec);

  var bump = 0;
  if (role === "visitor") bump = 1;
  conv.set("last_message", body);
  conv.set("last_message_at", new Date().toISOString());
  conv.set("unread_agent", conv.getInt("unread_agent") + bump);
  if (role === "visitor") {
    // a new visitor message restarts the timed rules for this conversation
    conv.set("followup_sent", "");
    conv.set("reminder_sent", "");
  } else if (role === "agent") {
    // an agent reply restarts the idle follow-up (it fires again if they go quiet)
    conv.set("followup_sent", "");
  }
  $app.save(conv);

  return rec;
}

// ── assignment shown to the visitor ─────────────────────────────────────────
// The name a visitor sees for an agent: their profile name, never the email.
function agentPublicName(userId) {
  if (!userId) return "";
  try {
    var u = $app.findRecordById("users", userId);
    return toString(u.getString("name") || "").trim();
  } catch (err) {
    return "";
  }
}

// Adds a "<name> joined the chat" line (role "system") when a conversation is
// assigned or handed to someone else. It is saved directly so it does not
// become the conversation's last message or count as unread.
function announceAssignee(conv, userId) {
  if (!conv || !userId) return;
  var lang = "es";
  try {
    lang = $app.findRecordById("chat_sites", conv.getString("site")).getString("lang") || "es";
  } catch (err) {}
  var name = agentPublicName(userId);
  var text;
  if (lang === "en") text = name ? name + " joined the chat" : "Someone from the team joined the chat";
  else text = name ? name + " se unió al chat" : "Una persona del equipo se unió al chat";

  // the same person announced last time -> nothing new to tell the visitor
  try {
    var last = $app.findRecordsByFilter(
      "chat_messages", "conversation = {:c} && role = 'system'", "-created", 1, 0, { c: conv.id }
    );
    if (last.length && last[0].getString("body") === text) return;
  } catch (err) {}

  var rec = new Record($app.findCollectionByNameOrId("chat_messages"));
  rec.set("conversation", conv.id);
  rec.set("role", "system");
  rec.set("body", text);
  $app.save(rec);
}

function addTag(conv, tag) {
  if (!tag) return;
  var tags = readJSONField(conv, "tags", []);
  if (!tags) tags = [];
  for (var i = 0; i < tags.length; i++) if (tags[i] === tag) return;
  tags.push(tag);
  conv.set("tags", JSON.stringify(tags));
  $app.save(conv);
}

function publicSite(site) {
  return {
    name: site.getString("name"),
    accent: site.getString("accent") || "#0099e5",
    whatsapp: site.getString("whatsapp"),
    greeting: site.getString("greeting"),
    lang: site.getString("lang") || "es",
    visitor_close: site.getBool("visitor_close"),
    after_close: afterClose(site),
  };
}

// Local time at the site (hours are stored in the site's own local time)
function siteNow(site) {
  // fractional offsets (e.g. +5.5 for India) must survive -> getFloat
  var offset = site.getFloat("utc_offset");
  if (isNaN(offset)) offset = 0;
  return new Date(Date.now() + offset * 3600 * 1000);
}

function withinHours(site) {
  var hours = readJSONField(site, "hours", null);
  if (!hours) return true; // no schedule configured -> always open
  var d = siteNow(site);
  var day = d.getUTCDay(); // 0 = sunday
  var ranges = hours[String(day)];
  if (!ranges || !ranges.length) return false;
  var mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  for (var i = 0; i < ranges.length; i++) {
    var from = ranges[i][0].split(":");
    var to = ranges[i][1].split(":");
    var a = parseInt(from[0], 10) * 60 + parseInt(from[1], 10);
    var b = parseInt(to[0], 10) * 60 + parseInt(to[1], 10);
    if (mins >= a && mins <= b) return true;
  }
  return false;
}

function alreadySaid(convId, body) {
  var rows = $app.findRecordsByFilter(
    "chat_messages",
    "conversation = {:c} && body = {:b}",
    "",
    1,
    0,
    { c: convId, b: body }
  );
  return rows.length > 0;
}

function htmlEsc(s) {
  return String(s == null ? "" : s).replace(/[&<>]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c];
  });
}

/** Digits-only phone in international form (for wa.me and for matching). */
function normalizePhone(raw, dialCode) {
  var s = String(raw || "").trim();
  if (!s) return "";
  var digits = s.replace(/\D/g, "");
  if (!digits) return "";
  if (s.charAt(0) === "+") return digits;
  var cc = String(dialCode || "").replace(/\D/g, "");
  if (cc && digits.indexOf(cc) !== 0) return cc + digits;
  return digits;
}

/**
 * True when a visitor message is a refusal ("no thanks", "no gracias",
 * "prefiero no", "later", "skip"…). The ask-for-phone/email step uses it to
 * stop asking instead of looping on an answer it can never accept.
 */
function isDecline(text) {
  var s = String(text || "").toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")        // strip accents
    .replace(/[!?.,;:\u00a1\u00bf"'()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s) return false;
  var exact = ["no", "nop", "nap", "nah", "nope", "no gracias", "no thanks", "no thank you",
    "no thx", "no ty", "prefiero no", "prefiero no darlo", "no quiero", "no por ahora",
    "ahora no", "not now", "luego", "mas tarde", "later", "skip", "paso", "maybe later",
    "quizas despues", "despues", "otro dia"];
  if (exact.indexOf(s) !== -1) return true;
  var pref = ["no gracias", "no thanks", "prefiero no", "no quiero", "no por ahora"];
  for (var i = 0; i < pref.length; i++) if (s.indexOf(pref[i]) === 0) return true;
  return false;
}

/** Bot lines for the "ask for phone / email" step (site language). */
function askText(site, kind, which, item) {
  var es = String(site.getString("lang") || "") === "es";
  // a per-option question (menu item .ask_prompt) wins for the prompt
  if (which === "prompt" && item && item.ask_prompt && String(item.ask_prompt).trim()) {
    return String(item.ask_prompt).trim();
  }
  // per-site overrides: chat_sites.ask_texts = { phone_prompt, phone_again, phone_done,
  //   phone_declined, email_*, name_*, text_* }
  var custom = readJSONField(site, "ask_texts", null);
  if (custom && typeof custom === "object") {
    var key = kind + "_" + (which === "again" ? "again" : (which === "done" ? "done" : (which === "declined" ? "declined" : "prompt")));
    var v = custom[key];
    if (v && String(v).trim()) return String(v);
  }
  if (kind === "form") {
    if (which === "done") return es
      ? "\u00a1Gracias! Con eso te armamos el plan."
      : "Thanks \u2014 that's all we need to put a plan together.";
    if (which === "declined") return es
      ? "Sin problema \u2014 lo vemos m\u00e1s adelante."
      : "No problem \u2014 we can size it later.";
    return es
      ? "Dos preguntitas para dimensionarlo:"
      : "A couple of quick questions so we can size it:";
  }
  if (kind === "name") {
    if (which === "again") return es
      ? "Mmm, no me quedó el nombre. ¿Me lo escribís de nuevo?"
      : "Hmm, I didn't catch the name. Could you type it again?";
    if (which === "done") return es ? "¡Gracias! Ya tengo tu nombre." : "Thanks! I have your name.";
    if (which === "declined") return es ? "Sin problema." : "No problem.";
    return es ? "¿Cómo te llamás?" : "What's your name?";
  }
  if (kind === "text") {
    if (which === "again") return es ? "¿Me lo escribís de nuevo?" : "Could you type that again?";
    if (which === "done") return es ? "¡Gracias!" : "Thanks!";
    if (which === "declined") return es ? "Sin problema — seguimos." : "No problem — let's keep going.";
    return es ? "Contame:" : "Tell me:";
  }
  if (kind === "phone") {
    if (which === "declined") return es
      ? "Sin problema \u2014 no hace falta. Si alg\u00fan d\u00eda lo necesit\u00e1s, escribime por aqu\u00ed."
      : "No problem \u2014 you don't have to. If you ever need it, just write here.";
    if (which === "again") return es
      ? "Mmm, eso no parece un n\u00famero de WhatsApp. \u00bfMe lo pas\u00e1s con el c\u00f3digo de pa\u00eds? (ej. +503 7123 4567)"
      : "Hmm, that doesn't look like a phone number. Could you send it with the country code? (e.g. +503 7123 4567)";
    if (which === "done") return es
      ? "\u00a1Gracias! Ya tengo tu n\u00famero. Si quer\u00e9s, seguimos por WhatsApp."
      : "Thanks! I have your number. We can continue on WhatsApp if you like.";
    return es ? "\u00bfCu\u00e1l es tu n\u00famero de WhatsApp?" : "What's your WhatsApp number?";
  }
  if (which === "declined") return es
    ? "Sin problema \u2014 no hace falta. Seguimos por aqu\u00ed."
    : "No problem \u2014 you don't have to. We'll keep talking here.";
  if (which === "again") return es
    ? "Mmm, eso no parece un correo. \u00bfMe lo pas\u00e1s de nuevo?"
    : "Hmm, that doesn't look like an email. Could you send it again?";
  if (which === "done") return es
    ? "\u00a1Gracias! Ya tengo tu correo."
    : "Thanks! I have your email.";
  return es ? "\u00bfCu\u00e1l es tu correo electr\u00f3nico?" : "What's your email address?";
}

/** The app's public base URL (PocketBase meta.appURL), no trailing slash. */
function appBaseUrl() {
  try {
    var u = String($app.settings().meta.appURL || "");
    if (u && u.indexOf("localhost") === -1 && u.indexOf("127.0.0.1") === -1) return u.replace(/\/+$/, "");
  } catch (err) {}
  return "";
}

/**
 * Google Chat card for a hand-off: what the chat is about (menu option, page,
 * contact, tags), the last messages, and a button that opens the conversation
 * in the inbox (?conv=<id> deep link).
 */
function handoffCard(payload) {
  var es = payload.lang === "es";
  var L = es
    ? { who: "Visitante", title: " quiere hablar con una persona", about: "De qu\u00e9 se trata",
        topic: "Inter\u00e9s", page: "P\u00e1gina", email: "Email", phone: "Tel\u00e9fono", tags: "Etiquetas",
        conv: "Conversaci\u00f3n", visitor: "Visitante", agent: "Agente", bot: "Bot", open: "Abrir en el inbox" }
    : { who: "Visitor", title: " wants to talk to a person", about: "What it\u2019s about",
        topic: "Topic", page: "Page", email: "Email", phone: "Phone", tags: "Tags",
        conv: "Conversation", visitor: "Visitor", agent: "Agent", bot: "Bot", open: "Open in inbox" };
  var v = payload.visitor || {};
  var who = v.name || v.email || v.phone || L.who;
  var bits = [];
  if (payload.option) bits.push("<b>" + L.topic + ":</b> " + htmlEsc(payload.option));
  if (payload.page || v.page) bits.push("<b>" + L.page + ":</b> " + htmlEsc(payload.page || v.page));
  if (v.email) bits.push("<b>" + L.email + ":</b> " + htmlEsc(v.email));
  if (v.phone) bits.push("<b>" + L.phone + ":</b> " + htmlEsc(v.phone));
  if (payload.tags && payload.tags.length) bits.push("<b>" + L.tags + ":</b> " + htmlEsc(payload.tags.join(" \u00b7 ")));
  var sections = [{ header: L.about, widgets: [{ textParagraph: { text: bits.join("<br>") || "\u2014" } }] }];
  var msgs = payload.messages || [];
  if (msgs.length) {
    var tr = msgs.map(function (m) {
      var role = m.role === "visitor" ? L.visitor : (m.role === "agent" ? L.agent : L.bot);
      return "<b>" + role + ":</b> " + htmlEsc(String(m.text || "").slice(0, 240));
    }).join("<br>");
    sections.push({ header: L.conv, widgets: [{ textParagraph: { text: tr } }] });
  }
  if (payload.url) {
    sections.push({ widgets: [{ buttonList: { buttons: [{
      text: L.open,
      onClick: { openLink: { url: payload.url } },
    }] } }] });
  }
  return { cardId: "chatlite-handoff", card: {
    header: {
      title: "\uD83D\uDE4B " + htmlEsc(who) + L.title,
      subtitle: (payload.site || "ChatLite"),
    },
    sections: sections,
  } };
}

function chatTextFor(payload) {
  var site = payload.site || "ChatLite";
  var v = payload.visitor || {};
  var es = payload.lang === "es";
  var who = v.name || v.phone || v.email || "";
  if (payload.event === "chatlite.reminder") {
    return "⏰ Conversación esperando respuesta en " + site + (who ? " de " + who : "") +
      ": «" + (payload.message || "") + "»";
  }
  if (payload.event === "chatlite.handoff") {
    var hl = es
      ? ["\uD83D\uDE4B " + (who || "Un visitante") + " pide hablar con una persona en " + site]
      : ["\uD83D\uDE4B " + (who || "A visitor") + " wants to talk to a person on " + site];
    if (payload.option) hl.push((es ? "Tema: " : "Topic: ") + payload.option);
    if (payload.page || v.page) hl.push((es ? "P\u00e1gina: " : "Page: ") + (payload.page || v.page));
    var lastM = payload.messages && payload.messages.length ? payload.messages[payload.messages.length - 1] : null;
    if (lastM) hl.push((es ? "\u00daltimo: \u00ab" : "Last: \u201c") + String(lastM.text || "").slice(0, 140) + (es ? "\u00bb" : "\u201d"));
    if (payload.url) hl.push(payload.url);
    return hl.join("\n");
  }
  if (payload.event === "chatlite.lead") {
    var parts = [];
    if (v.phone) parts.push("📞 " + v.phone);
    if (v.email) parts.push("✉️ " + v.email);
    if (v.page) parts.push("↗ " + v.page);
    return "🔔 Nuevo lead en " + site + (parts.length ? " — " + parts.join(" · ") : "") +
      "\n«" + (payload.message || "") + "»";
  }
  return "💬 Nuevo mensaje en " + site + (who ? " de " + who : "") +
    ": «" + (payload.message || "") + "»";
}

/**
 * Some chat platforms need their own JSON shape. Google Chat incoming webhooks
 * and Slack only accept {"text": ...} (they reject unknown fields); Discord
 * wants {"content": ...}. Anything else gets the raw ChatLite payload (n8n etc.).
 */
function asciiOnly(v) {
  return String(v || "").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Per-platform webhook shape (URL tells us the target):
 *  - Google Chat / Slack incoming webhooks -> {"text": "..."}
 *  - Discord -> {"content": "..."}
 *  - ntfy (https://ntfy.sh/<topic>) -> plain-text body + Title / Priority / Tags headers
 *    (phone push via the ntfy app, no PWA needed)
 *  - anything else -> the raw ChatLite JSON payload (n8n, Zapier, your own endpoint)
 */
function webhookRequest(url, payload) {
  var u = String(url || "").toLowerCase();
  var text = chatTextFor(payload);
  var isLead = payload.event === "chatlite.lead";
  var isReminder = payload.event === "chatlite.reminder";
  var json = { "content-type": "application/json" };
  if (u.indexOf("ntfy.") !== -1 || u.indexOf("//ntfy") !== -1 || u.indexOf("/ntfy/") !== -1) {
    return {
      body: text,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "Title": asciiOnly((isLead ? "Nuevo lead" : (isReminder ? "Recordatorio" : "Nuevo mensaje")) + " - " + (payload.site || "ChatLite")),
        "Priority": isLead ? "high" : "default",
        "Tags": isLead ? "bell" : (isReminder ? "alarm_clock" : "speech_balloon"),
      },
    };
  }
  if (u.indexOf("chat.googleapis.com") !== -1) {
    // Google Chat: a hand-off goes as a card (topic + transcript + inbox button)
    if (payload.event === "chatlite.handoff") {
      return { body: JSON.stringify({ cardsV2: [handoffCard(payload)] }), headers: json };
    }
    return { body: JSON.stringify({ text: text }), headers: json };
  }
  if (u.indexOf("hooks.slack.com") !== -1) {
    return { body: JSON.stringify({ text: text }), headers: json };
  }
  if (u.indexOf("discord.com/api/webhooks") !== -1 ||
      u.indexOf("discordapp.com/api/webhooks") !== -1) {
    return { body: JSON.stringify({ content: text }), headers: json };
  }
  return { body: JSON.stringify(payload), headers: json };
}

function notifyWebhook(site, payload) {
  var url = site.getString("notify_webhook");
  if (!url) return;
  // per-site switches: notify_events = ["handoff","lead","message","reminder"]
  // (unset = all on; an empty list = nothing on)
  var ev = String(payload.event || "").replace(/^chatlite\./, "");
  var on = readJSONField(site, "notify_events", null);
  if (on !== null && on !== undefined) {
    if (!on.length || on.indexOf(ev) === -1) return;
  }
  // burst protection: at most N notifications per event per site per hour
  // (a bot looping hand-offs must not turn into 100 cards in the chat space)
  var caps = { handoff: 6, lead: 12, message: 20, reminder: 20 };
  var cap = caps[ev];
  if (cap) {
    if (!allowHit("notify:" + site.id + ":" + ev, cap, 3600 * 1000)) {
      try { $app.logger().warn("chatlite webhook throttled", "event", ev, "site", site.id); } catch (err) {}
      return;
    }
  }
  try {
    var req = webhookRequest(url, payload);
    $http.send({
      url: url,
      method: "POST",
      body: req.body,
      headers: req.headers,
      timeout: 5,
    });
  } catch (err) {
    $app.logger().warn("chatlite webhook failed", "err", String(err), "site", site.id);
  }
}

// ── menus (ChatKit-style) ──────────────────────────────────────────────────
// chat_sites.menu = { prompt, home_keywords:[], handoff_message,
//                     items:[{ key, label, reply, tag, handoff, submenu:[...] }] }

function getMenu(site) {
  var m = readJSONField(site, "menu", null);
  if (!m || !m.items || !m.items.length) return null;
  return m;
}

function nodeItems(node) {
  if (!node) return [];
  return node.items || node.submenu || [];
}

/** Labels of the navigation buttons under a submenu (site language). */
function navLabels(site) {
  var es = String((site && site.getString("lang")) || "es") === "es";
  return {
    home: es ? "🏠 Menú principal" : "🏠 Main menu",
    back: es ? "← Volver" : "← Back"
  };
}

function menuOptions(items, nav) {
  var out = [];
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var label = String(it.label || it.key || ("Opción " + (i + 1)));
    out.push({ key: String(it.key || (i + 1)), label: (i + 1) + ". " + label });
  }
  // navigation buttons (the widget renders them as a ghost row, not numbered)
  if (nav && nav.home) out.push({ key: "__home", label: nav.home, nav: true });
  if (nav && nav.back) out.push({ key: "__back", label: nav.back, nav: true });
  return out;
}

/**
 * Send a menu (root or submenu). `path` = option keys from the root to this
 * node; it is stored on the conversation so "Back" / "Main menu" work.
 */
function sendMenu(conv, node, site, path) {
  var items = nodeItems(node);
  if (!items.length) return false;
  var prompt = node.prompt || "Elegí una opción:";
  path = path || [];
  var nav = null;
  if (path.length >= 1) {
    var L = navLabels(site);
    nav = { home: L.home, back: path.length >= 2 ? L.back : null };
  }
  addMessage(conv, "bot", prompt, menuOptions(items, nav));
  try {
    conv.set("menu_path", JSON.stringify(path));
    $app.save(conv);
  } catch (err) {}
  return true;
}

/** The menu node at `path` (array of option keys), or null. */
function nodeAtPath(menu, path) {
  var node = menu;
  for (var i = 0; i < (path || []).length; i++) {
    var it = findMenuItem(node, path[i]);
    if (!it) return null;
    node = { prompt: it.submenu_prompt || it.reply || it.label || "Elegí una opción:", items: it.submenu || [] };
  }
  return node;
}

function findMenuItem(node, key) {
  var items = nodeItems(node);
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    if (String(it.key != null ? it.key : i + 1) === String(key)) return it;
    if (it.submenu && it.submenu.length) {
      var deep = findMenuItem({ items: it.submenu }, key);
      if (deep) return deep;
    }
  }
  return null;
}

function lastMenuOptions(convId) {
  var rows = $app.findRecordsByFilter(
    "chat_messages",
    "conversation = {:c} && role = 'bot'",
    "-created",
    30,
    0,
    { c: convId }
  );
  for (var i = 0; i < rows.length; i++) {
    var o = readJSONField(rows[i], "options", null);
    if (o && o.length) return o;
  }
  return null;
}

function matchMenuItem(text, items) {
  var l = String(text || "").toLowerCase().trim();
  if (!l) return null;
  for (var i = 0; i < items.length; i++) {
    var it = items[i] || {};
    var key = String(it.key != null ? it.key : "").toLowerCase();
    var lab = String(it.label || "").toLowerCase();
    var n = String(i + 1);
    if (l === key || l === lab || l === n) return it;
    if (l === n + ". " + lab || l === n + ". " + key) return it;
  }
  return null;
}

/**
 * Hand the conversation to a human: bot off, queued as pending, tagged
 * `handoff`, and the webhook fires the card (what it's about + transcript +
 * the Open-in-inbox link).
 */
function performHandoff(site, visitor, conv, item, menu) {
  var hit = item || {};
  addMessage(conv, "bot", hit.reply || (menu && menu.handoff_message) || "Te paso con una persona del equipo.", null, hit.link || null);
  conv.set("bot", false);
  conv.set("status", "pending");   // waiting for a human -> shows in the queue
  $app.save(conv);
  addTag(conv, "handoff");

  // notify: what the chat is about + the last messages + a link to the inbox
  var hist = messagesOf(conv.id, false);
  var tail = hist.slice(Math.max(0, hist.length - 8)).map(function (m) {
    return { role: m.role, text: String(m.body || "").slice(0, 300) };
  });
  var base = appBaseUrl();
  notifyWebhook(site, {
    event: "chatlite.handoff",
    site: site.getString("name"),
    lang: site.getString("lang") || "en",
    conversation: conv.id,
    option: hit.label || hit.key || "",
    page: visitor.getString("page") || "",
    tags: readJSONField(conv, "tags", []),
    visitor: {
      name: visitor.getString("name"),
      email: visitor.getString("email"),
      phone: visitor.getString("phone"),
      page: visitor.getString("page"),
    },
    messages: tail,
    url: base ? base + "/inbox/?conv=" + conv.id : "",
  });
}

/**
 * An option that both asks for something and hands off to a human
 * (e.g. "Talk to a human" -> asks the name): once the question is answered,
 * declined, or given up on, the hand-off runs.
 */
function handoffAfterAsk(site, visitor, conv) {
  var key = String(conv.getString("awaiting_key") || "");
  if (!key) return false;
  var menu = getMenu(site);
  if (!menu) return false;
  var item = findMenuItem(menu, key);
  if (!item || !item.handoff) return false;
  performHandoff(site, visitor, conv, item, menu);
  return true;
}

/**
 * A bot message that ends a branch of the menu (an answer with nothing under
 * it, or a question/form that is finished): it carries "Back" (to the list the
 * option came from) and "Main menu" buttons so the visitor is never stuck
 * having to type "menu". "__leaf" on menu_path tells Back to re-show that list
 * rather than go one level up.
 */
function replyWithNav(site, conv, text, link) {
  var menu = getMenu(site);
  if (!menu) {
    addMessage(conv, "bot", text, null, link || null);
    return;
  }
  var NL = navLabels(site);
  var mpath = (readJSONField(conv, "menu_path", []) || []).filter(function (k) { return k !== "__leaf"; });
  addMessage(conv, "bot", text, menuOptions([], { home: NL.home, back: mpath.length ? NL.back : null }), link || null);
  try {
    conv.set("menu_path", JSON.stringify(mpath.concat(["__leaf"])));
    $app.save(conv);
  } catch (err) {}
}

/**
 * A question asked by a menu option is over (answered, declined, or given up
 * on): an option set to hand off passes the chat to a person; any other option
 * ends with the Back / Main menu buttons.
 */
function finishAsk(site, visitor, conv, text) {
  var key = String(conv.getString("awaiting_key") || "");
  var menu = getMenu(site);
  var item = key && menu ? findMenuItem(menu, key) : null;
  if (item && item.handoff) {
    if (text) addMessage(conv, "bot", text);
    performHandoff(site, visitor, conv, item, menu);
    return;
  }
  if (text) replyWithNav(site, conv, text);
}

/**
 * The backend automations, run after every visitor message while the
 * conversation is still on the bot:
 *   - away message outside business hours (once per conversation)
 *   - keyword rules -> reply + tag
 *   - lead capture: phone/email in the text -> saved on the visitor + webhook
 */
function runAutomations(site, visitor, conv, text) {
  var lower = text.toLowerCase();

  // 0a. the bot asked for a phone / email — read the answer first
  var awaiting = String(conv.getString("awaiting") || "");
  var ASK_KINDS = { phone: 1, email: 1, name: 1, text: 1 };
  if (ASK_KINDS[awaiting]) {
    var answer = String(text || "").trim();

    // the visitor would rather not give it -> stop asking (no endless loop)
    if (isDecline(answer)) {
      conv.set("awaiting", "");
      conv.set("awaiting_tries", 0);
      $app.save(conv);
      finishAsk(site, visitor, conv, askText(site, awaiting, "declined"));
      return;
    }

    if (awaiting === "phone") {
      var norm = normalizePhone(answer, site.getString("dial_code"));
      if (norm.length >= 8 && norm.length <= 15) {
        visitor.set("phone", norm);
        visitor.set("last_seen", new Date().toISOString());
        $app.save(visitor);
        conv.set("awaiting", "");
        $app.save(conv);
        addTag(conv, "lead");
        finishAsk(site, visitor, conv, askText(site, "phone", "done"));
        return;
      }
    } else if (awaiting === "name") {
      if (answer.length >= 2 && !/^[\d\s+()\-]+$/.test(answer)) {
        visitor.set("name", answer.substring(0, 120));
        visitor.set("last_seen", new Date().toISOString());
        $app.save(visitor);
        conv.set("awaiting", "");
        conv.set("awaiting_tries", 0);
        $app.save(conv);
        addTag(conv, "lead");
        finishAsk(site, visitor, conv, askText(site, "name", "done"));
        return;
      }
    } else if (awaiting === "text") {
      // free-text answer -> stored on the contact under the option's key.
      // Escape words (menu / hola / a nav button) still leave the question.
      var lowTxt = answer.toLowerCase();
      var escTxt = ["menu", "menú", "inicio", "hola", "hi", "hello", "buenas", "volver", "back"];
      var L2 = navLabels(site);
      if (escTxt.indexOf(lowTxt) === -1 && lowTxt !== L2.home.toLowerCase() && lowTxt !== L2.back.toLowerCase()) {
        var ansKey = String(conv.getString("awaiting_key") || "answer").substring(0, 60) || "answer";
        var allAns = readJSONField(visitor, "answers", {}) || {};
        allAns[ansKey] = answer.substring(0, 500);
        visitor.set("answers", JSON.stringify(allAns));
        visitor.set("last_seen", new Date().toISOString());
        $app.save(visitor);
        conv.set("awaiting", "");
        conv.set("awaiting_tries", 0);
        $app.save(conv);
        finishAsk(site, visitor, conv, askText(site, "text", "done"));
        return;
      }
    } else {
      var em = answer.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
      if (em) {
        visitor.set("email", em[0].toLowerCase());
        visitor.set("last_seen", new Date().toISOString());
        $app.save(visitor);
        conv.set("awaiting", "");
        $app.save(conv);
        addTag(conv, "lead");
        finishAsk(site, visitor, conv, askText(site, "email", "done"));
        return;
      }
    }
    // not a valid answer: let "menu" / "hola" / a numbered option escape,
    // otherwise ask again — with the inline box — at most twice, then give up
    var lowAns = answer.toLowerCase();
    var escape = ["menu", "men\u00fa", "inicio", "hola", "hi", "hello", "buenas", "volver", "back"];
    if (escape.indexOf(lowAns) !== -1 || /^\d{1,2}(\.|\s|$)/.test(answer)) {
      conv.set("awaiting", "");
      conv.set("awaiting_tries", 0);
      $app.save(conv);
    } else {
      var tries = conv.getInt("awaiting_tries") + 1;
      if (tries >= 2) {
        conv.set("awaiting", "");
        conv.set("awaiting_tries", 0);
        $app.save(conv);
        finishAsk(site, visitor, conv, askText(site, awaiting, "declined"));
        return;
      }
      conv.set("awaiting_tries", tries);
      $app.save(conv);
      addMessage(conv, "bot", askText(site, awaiting, "again"), null, null, { kind: awaiting });
      return;
    }
  }

  // 0. menus: home keyword, or pick of the last menu's options
  var menu = getMenu(site);
  if (menu) {
    var ltrim = String(text || "").toLowerCase().trim();
    var homeK = ["menu", "menú", "inicio", "hola", "hey", "hello", "hi", "buenas", "buen día", "buen dia", "buenas tardes", "buenas noches", "home", "main menu", "menú principal", "menu principal"];
    if (menu.home_keywords && menu.home_keywords.length) homeK = homeK.concat(menu.home_keywords);
    var NL = navLabels(site);
    var mpath = readJSONField(conv, "menu_path", []) || [];
    // the "Main menu" button sends its label text
    if (ltrim === NL.home.toLowerCase()) homeK.push(ltrim);
    for (var hk = 0; hk < homeK.length; hk++) {
      if (ltrim === String(homeK[hk]).toLowerCase()) {
        sendMenu(conv, menu, site, []);
        addTag(conv, "menu");
        return;
      }
    }
    // "Back" button / "volver" -> one level up
    if ((ltrim === NL.back.toLowerCase() || ltrim === "volver" || ltrim === "back" || ltrim === "atrás" || ltrim === "atras") && mpath.length) {
      var upPath = mpath.slice(0, mpath.length - 1);
      var upNode = nodeAtPath(menu, upPath) || menu;
      sendMenu(conv, upNode, site, upPath);
      return;
    }
    var opts = lastMenuOptions(conv.id);
    if (opts) {
      var curItems = [];
      for (var oi = 0; oi < opts.length; oi++) {
        var found = findMenuItem(menu, opts[oi].key);
        if (found) curItems.push(found);
      }
      var hit = matchMenuItem(text, curItems);
      if (hit) {
        if (hit.tag) addTag(conv, hit.tag);
        // a small form: several fields collected in one card, one Send
        if (hit.ask_form && hit.ask_form.length) {
          if (hit.reply) addMessage(conv, "bot", hit.reply);
          var fq = String(hit.ask_prompt || "").trim() || askText(site, "form", "prompt");
          addMessage(conv, "bot", fq, null, null, {
            kind: "form",
            option: String(hit.key || ""),
            fields: hit.ask_form
          });
          return;
        }
        if (hit.ask && ASK_KINDS[hit.ask]) {
          conv.set("awaiting", hit.ask);
          conv.set("awaiting_key", String(hit.key || "").substring(0, 60));
          conv.set("awaiting_tries", 0);
          $app.save(conv);
          // the option's reply (what this is about) first, then the question —
          // the question carries a collect box (input + Send + "No, thanks")
          if (hit.reply) addMessage(conv, "bot", hit.reply);
          addMessage(conv, "bot", askText(site, hit.ask, "prompt", hit), null, null, { kind: hit.ask });
          return;
        }
        if (hit.handoff) {
          performHandoff(site, visitor, conv, hit, menu);
          return;
        }

        if (hit.submenu && hit.submenu.length) {
          addMessage(conv, "bot", hit.reply || hit.label || "Elegí una opción:", null, hit.link || null);
          sendMenu(conv, { prompt: hit.submenu_prompt || "Elegí una opción:", items: hit.submenu }, site, mpath.concat([String(hit.key)]));
          return;
        }
        if (hit.reply) {
          replyWithNav(site, conv, hit.reply, hit.link || null);
          return;
        }
      }
    }
  }

  // 1. business hours
  if (!withinHours(site)) {
    var away = site.getString("away_message");
    if (away && !alreadySaid(conv.id, away)) {
      addMessage(conv, "bot", away);
      addTag(conv, "after-hours");
    }
  }

  // 2. keyword rules
  var rules = readJSONField(site, "rules", []);
  if (rules && rules.length) {
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      var hit = false;
      var keys = r.match || [];
      for (var k = 0; k < keys.length; k++) {
        if (lower.indexOf(String(keys[k]).toLowerCase()) !== -1) {
          hit = true;
          break;
        }
      }
      if (hit && r.reply) {
        if (!alreadySaid(conv.id, r.reply)) addMessage(conv, "bot", r.reply);
        if (r.tag) addTag(conv, r.tag);
      }
    }
  }

  // 3. lead capture
  var email = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
  var phone = text.match(/\+?\d[\d\s-]{6,}/);
  var captured = false;
  if (email) {
    visitor.set("email", email[0]);
    captured = true;
  }
  if (phone) {
    var pn = normalizePhone(phone[0], site.getString("dial_code"));
    visitor.set("phone", pn || phone[0].trim());
    captured = true;
  }
  if (captured) {
    visitor.set("last_seen", new Date().toISOString());
    $app.save(visitor);
    addTag(conv, "lead");
    notifyWebhook(site, {
      event: "chatlite.lead",
      site: site.getString("name"),
      conversation: conv.id,
      visitor: {
        name: visitor.getString("name"),
        email: visitor.getString("email"),
        phone: visitor.getString("phone"),
        page: visitor.getString("page"),
      },
      message: text,
    });
  }
}


// ── timed rules (cron every 5 minutes) ─────────────────────────────────────
// chat_sites.timers = { idle_minutes, idle_message, pending_minutes, autoclose_days }
// (legacy idle_hours is still honoured: idle_minutes missing -> idle_hours * 60)

function dateMs(s) {
  if (!s) return 0;
  var t = new Date(String(s).replace(" ", "T")).getTime();
  return isNaN(t) ? 0 : t;
}

function lastMessage(convId) {
  var rows = $app.findRecordsByFilter(
    "chat_messages",
    "conversation = {:c}",
    "-created",
    1,
    0,
    { c: convId }
  );
  return rows.length ? rows[0] : null;
}

function visitorById(id) {
  try { return $app.findRecordById("chat_visitors", toString(id)); } catch (err) { return null; }
}

/**
 * Timed rules, run by cron (see chatlite.pb.js):
 *  - idle follow-up: bot still on and the visitor has been quiet for N hours after the last bot message
 *  - pending reminder: a conversation has been waiting for a human for N minutes -> webhook again
 *  - auto-close: nothing for N days -> closed
 * Every step is skipped for closed conversations.
 */
function runTimers() {
  var now = Date.now();
  var sites = $app.findRecordsByFilter("chat_sites", "", "", 200, 0);
  for (var si = 0; si < sites.length; si++) {
    var site = sites[si];
    if (site.getBool("enabled") === false) continue;
    var t = readJSONField(site, "timers", null);
    if (!t) continue;
    var convs = $app.findRecordsByFilter(
      "chat_conversations",
      "site = {:s}",
      "-last_message_at",
      500,
      0,
      { s: site.id }
    );
    for (var i = 0; i < convs.length; i++) {
      var conv = convs[i];
      if (conv.getString("status") === "closed") continue;
      var lastAt = dateMs(conv.getString("last_message_at"));
      if (!lastAt) continue;
      var age = now - lastAt;

      // 1. idle follow-up (minutes; legacy idle_hours is still honoured)
      //    fires when the visitor goes quiet after the last BOT message (bot still on)
      //    or after the last AGENT message (human took over)
      var idleMin = t.idle_minutes;
      if ((idleMin === undefined || idleMin === null) && t.idle_hours > 0) idleMin = t.idle_hours * 60;
      if (idleMin > 0 && t.idle_message && !conv.getString("followup_sent") &&
          age > idleMin * 60 * 1000) {
        var last = lastMessage(conv.id);
        var lastRole = last ? last.getString("role") : "";
        if ((lastRole === "bot" && conv.getBool("bot")) || lastRole === "agent") {
          addMessage(conv, "bot", t.idle_message);
          conv.set("followup_sent", new Date(now).toISOString());
          $app.save(conv);
          addTag(conv, "followup");
        }
      }

      // 2. pending reminder -> notify the webhook again
      if (t.pending_minutes > 0 && conv.getString("status") === "pending" &&
          !conv.getString("reminder_sent") && age > t.pending_minutes * 60 * 1000) {
        var v = visitorById(conv.getString("visitor"));
        notifyWebhook(site, {
          event: "chatlite.reminder",
          site: site.getString("name"),
          conversation: conv.id,
          visitor: v ? {
            name: v.getString("name"),
            email: v.getString("email"),
            phone: v.getString("phone"),
            page: v.getString("page"),
          } : {},
          message: conv.getString("last_message"),
        });
        conv.set("reminder_sent", new Date(now).toISOString());
        $app.save(conv);
        addTag(conv, "reminded");
      }

      // 3. auto-close after N days of silence
      if (t.autoclose_days > 0 && age > t.autoclose_days * 86400 * 1000) {
        markClosed(conv, "auto");
        addTag(conv, "auto-closed");
      }
    }
  }
}

/**
 * A campaign CTA was clicked: attach the campaign to the visitor's latest
 * conversation (field + tag) and, for the "chat" CTA, drop the campaign message
 * into the thread so the agent sees what the visitor reacted to — the way
 * Chatwoot records a campaign on the conversation.
 */
function campaignClick(visitor, campaignId, action) {
  var rec = null;
  try { rec = $app.findRecordById("chat_campaigns", campaignId); } catch (err) { return null; }
  var siteId = rec.getString("site");
  if (!siteId) return null;

  var conv = latestConversation(visitor.id);
  if (!conv || conv.getString("status") === "closed") {
    var site = null;
    try { site = $app.findRecordById("chat_sites", siteId); } catch (err) {}
    var ccol = $app.findCollectionByNameOrId("chat_conversations");
    conv = new Record(ccol);
    conv.set("site", siteId);
    conv.set("visitor", visitor.id);
    conv.set("status", "open");
    conv.set("bot", site ? site.getBool("bot_enabled") : true);
    conv.set("tags", "[]");
    $app.save(conv);
  }

  conv.set("campaign", rec.getString("name") || campaignId);
  $app.save(conv);
  addTag(conv, "campaign");

  var msg = rec.getString("message");
  if (msg) {
    var last = null;
    try { last = lastMessage(conv.id); } catch (err) {}
    if (!last || last.getString("body") !== msg) addMessage(conv, "bot", msg);
  }
  return conv;
}

module.exports = {
  siteByKey: siteByKey,
  visitorByToken: visitorByToken,
  latestConversation: latestConversation,
  afterClose: afterClose,
  markClosed: markClosed,
  markReopened: markReopened,
  messagesOf: messagesOf,
  addMessage: addMessage,
  addTag: addTag,
  agentPublicName: agentPublicName,
  announceAssignee: announceAssignee,
  publicSite: publicSite,
  withinHours: withinHours,
  alreadySaid: alreadySaid,
  notifyWebhook: notifyWebhook,
  runAutomations: runAutomations,
  runTimers: runTimers,
  campaignClick: campaignClick,
  readJSONField: readJSONField,
  normalizePhone: normalizePhone,
  isDecline: isDecline,
  allowHit: allowHit,
  clientIP: clientIP,
  askText: askText,
  siteNow: siteNow,
  getMenu: getMenu,
  sendMenu: sendMenu,
  navLabels: navLabels,
  nodeAtPath: nodeAtPath,
  nodeItems: nodeItems,
  menuOptions: menuOptions,
  replyWithNav: replyWithNav,
  finishAsk: finishAsk,
};
