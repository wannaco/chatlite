/// <reference path="../pb_data/types.d.ts" />
/**
 * ChatLite routes. Each handler runs in its own isolated JSVM runtime, so the
 * helpers live in utils.js and are pulled in with require(__hooks + "/utils.js").
 */
// ── legacy .html URLs → clean paths ───────────────────────────────────────
// The pages live at pb_public/<name>/index.html, so PocketBase serves them at
// /inbox/, /demo/, /side-by-side/. Keep the old .html links working.
// ── assignment -> "<name> joined the chat" for the visitor ────────────────────
// Runs for every way a chat gets an assignee: the inbox's Assign menu, the
// auto-assign on an agent's first reply, the API.
onRecordAfterUpdateSuccess((e) => {
  var before = "";
  try { before = e.record.original().getString("assignee") || ""; } catch (err) {}
  var after = e.record.getString("assignee") || "";
  if (after && after !== before) {
    try {
      require(__hooks + "/utils.js").announceAssignee(e.record, after);
    } catch (err) {
      $app.logger().warn("chatlite assignee announcement failed", "err", String(err));
    }
  }
  e.next();
}, "chat_conversations");

routerAdd("GET", "/inbox.html", (e) => e.redirect(301, "/inbox/"));
routerAdd("GET", "/demo.html", (e) => e.redirect(301, "/demo/"));
routerAdd("GET", "/side-by-side.html", (e) => e.redirect(301, "/side-by-side/"));

// ── POST /api/chat/session ─────────────────────────────────────────────────

routerAdd("POST", "/api/chat/session", (e) => {
  var h = require(__hooks + "/utils.js");
  var body = e.requestInfo().body || {};
  var site = h.siteByKey(body.site_key);
  if (!site) return e.json(404, { error: "unknown_site" });
  if (site.getBool("enabled") === false) return e.json(403, { error: "site_disabled" });

  var visitor = h.visitorByToken(body.token);
  if (visitor && visitor.getString("site") !== site.id) visitor = null;

  if (!visitor) {
    // one browser can only start so many chats per hour (a bot creating
    // thousands of sessions is the cheapest way to bloat the inbox)
    var ip = h.clientIP(e);
    var ipHash = ip ? $security.sha256(ip + "|" + site.id) : "";
    if (!h.allowHit("sess:" + site.id + ":" + ipHash, 8, 3600 * 1000)) {
      return e.json(429, { error: "rate_limited" });
    }
    var vcol = $app.findCollectionByNameOrId("chat_visitors");
    visitor = new Record(vcol);
    visitor.set("site", site.id);
    visitor.set("token", $security.randomString(40));
    visitor.set("page", toString(body.page || ""));
    visitor.set("name", toString(body.name || ""));
    if (ipHash) visitor.set("ip_hash", ipHash);
    visitor.set("last_seen", new Date().toISOString());
    $app.save(visitor);

    var ccol = $app.findCollectionByNameOrId("chat_conversations");
    var conv = new Record(ccol);
    conv.set("site", site.id);
    conv.set("visitor", visitor.id);
    conv.set("status", "open");
    conv.set("bot", site.getBool("bot_enabled"));
    conv.set("tags", "[]");
    $app.save(conv);

    var greeting = site.getString("greeting");
    if (greeting) h.addMessage(conv, "bot", greeting);
    var menu = h.getMenu(site);
    if (menu) h.sendMenu(conv, menu, site, []);
  }

  visitor.set("last_seen", new Date().toISOString());
  $app.save(visitor);

  var conversation = h.latestConversation(visitor.id);
  return e.json(200, {
    token: visitor.getString("token"),
    site: h.publicSite(site),
    conversation: conversation ? conversation.id : null,
    status: conversation ? conversation.getString("status") : null,
    messages: conversation ? h.messagesOf(conversation.id) : [],
    agent_name: conversation ? h.agentPublicName(conversation.getString("assignee")) : "",
  });
});

// ── POST /api/chat/message ─────────────────────────────────────────────────

routerAdd("POST", "/api/chat/message", (e) => {
  var h = require(__hooks + "/utils.js");
  var body = e.requestInfo().body || {};
  var visitor = h.visitorByToken(body.token);
  if (!visitor) return e.json(401, { error: "unknown_visitor" });

  var text = toString(body.text || "").trim();
  if (!text) return e.json(400, { error: "empty_message" });
  if (text.length > 2000) text = text.substring(0, 2000);

  var site;
  try {
    site = $app.findRecordById("chat_sites", visitor.getString("site"));
  } catch (err) {
    return e.json(404, { error: "unknown_site" });
  }

  var conv = h.latestConversation(visitor.id);

  // honeypot: the widget's hidden field — only a bot fills it
  if (toString(body.hp || "")) {
    return e.json(200, { messages: conv ? h.messagesOf(conv.id) : [], status: conv ? conv.getString("status") : null, conversation: conv ? conv.id : null });
  }
  // pacing: 15 visitor messages a minute — counted per visitor, not per
  // conversation, so closing a chat and starting another does not reset it
  if (!h.allowHit("msg:" + visitor.id, 15, 60 * 1000)) {
    return e.json(429, { error: "too_fast" });
  }
  // 60 visitor messages per visitor in a rolling 24h (same reason: a new
  // conversation must not hand out a fresh budget)
  var sent = 0;
  try {
    var since = new Date(Date.now() - 24 * 3600 * 1000).toISOString().replace("T", " ");
    // chat_messages.conversation is a plain id, not a relation, so walk the
    // visitor's conversations and count their messages in each
    var vconvs = $app.findRecordsByFilter("chat_conversations", "visitor = {:v}", "", 100, 0, { v: visitor.id });
    for (var vi = 0; vi < vconvs.length && sent < 60; vi++) {
      sent += $app.findRecordsByFilter(
        "chat_messages",
        "conversation = {:c} && role = 'visitor' && created >= {:d}",
        "",
        61, 0,
        { c: vconvs[vi].id, d: since }
      ).length;
    }
  } catch (err) {}
  if (sent >= 60) return e.json(429, { error: "conversation_limit" });

  // a closed conversation: the site decides whether the next message reopens
  // it (after_close = reopen | ask) or starts a fresh one (new)
  var reopened = false;
  if (conv && conv.getString("status") === "closed") {
    if (h.afterClose(site) === "reopen") {
      h.markReopened(conv);
      reopened = true;
    } else {
      conv = null;
    }
  }
  if (!conv) {
    var ccol = $app.findCollectionByNameOrId("chat_conversations");
    conv = new Record(ccol);
    conv.set("site", site.id);
    conv.set("visitor", visitor.id);
    conv.set("status", "open");
    conv.set("bot", site.getBool("bot_enabled"));
    conv.set("tags", "[]");
    $app.save(conv);
  }

  h.addMessage(conv, "visitor", text);

  if (conv.getBool("bot")) {
    h.runAutomations(site, visitor, conv, text);
  } else {
    // the bot is off: the visitor is waiting for a human -> queue it as pending
    conv.set("status", "pending");
    $app.save(conv);
    // only ping the team when nobody is actually handling this chat:
    // skip when it is assigned to an agent, or when an agent has already
    // replied in it (the reply auto-assigns, so this covers both). a chat the
    // visitor just reopened always pings again
    var assigned = conv.getString("assignee") || "";
    var handled = false;
    if (!assigned) {
      var prev = $app.findRecordsByFilter(
        "chat_messages",
        "conversation = {:c} && role = 'agent'",
        "-created",
        1, 0,
        { c: conv.id }
      );
      handled = prev.length > 0;
    }
    if (!assigned && (!handled || reopened)) {
      h.notifyWebhook(site, {
        event: "chatlite.message",
        site: site.getString("name"),
        conversation: conv.id,
        visitor: { name: visitor.getString("name"), email: visitor.getString("email"), phone: visitor.getString("phone") },
        message: text,
      });
    }
  }

  return e.json(200, { messages: h.messagesOf(conv.id), status: conv.getString("status"), conversation: conv.id });
});

// ── POST /api/chat/close ───────────────────────────────────────────────────
// the visitor ends the chat themselves (only when the site allows it)

routerAdd("POST", "/api/chat/close", (e) => {
  var h = require(__hooks + "/utils.js");
  var body = e.requestInfo().body || {};
  var visitor = h.visitorByToken(body.token);
  if (!visitor) return e.json(401, { error: "unknown_visitor" });

  var site;
  try {
    site = $app.findRecordById("chat_sites", visitor.getString("site"));
  } catch (err) {
    return e.json(404, { error: "unknown_site" });
  }
  if (!site.getBool("visitor_close")) return e.json(403, { error: "forbidden" });

  var conv = h.latestConversation(visitor.id);
  if (!conv) return e.json(404, { error: "unknown_conversation" });

  if (!h.allowHit("close:" + visitor.id, 10, 60 * 1000)) {
    return e.json(429, { error: "too_fast" });
  }
  if (conv.getString("status") !== "closed") h.markClosed(conv, "visitor");

  return e.json(200, {
    messages: h.messagesOf(conv.id),
    conversation: conv.id,
    status: conv.getString("status"),
    closed_by: conv.getString("closed_by"),
    visitor_close: site.getBool("visitor_close"),
    after_close: h.afterClose(site),
  });
});

// ── POST /api/chat/reopen ──────────────────────────────────────────────────
// the visitor takes a closed chat back (after_close = reopen | ask)

routerAdd("POST", "/api/chat/reopen", (e) => {
  var h = require(__hooks + "/utils.js");
  var body = e.requestInfo().body || {};
  var visitor = h.visitorByToken(body.token);
  if (!visitor) return e.json(401, { error: "unknown_visitor" });

  var site;
  try {
    site = $app.findRecordById("chat_sites", visitor.getString("site"));
  } catch (err) {
    return e.json(404, { error: "unknown_site" });
  }
  if (h.afterClose(site) === "new") return e.json(403, { error: "forbidden" });

  var conv = h.latestConversation(visitor.id);
  if (!conv) return e.json(404, { error: "unknown_conversation" });

  if (conv.getString("status") === "closed") h.markReopened(conv);

  return e.json(200, {
    messages: h.messagesOf(conv.id),
    conversation: conv.id,
    status: conv.getString("status"),
    closed_by: conv.getString("closed_by"),
    visitor_close: site.getBool("visitor_close"),
    after_close: h.afterClose(site),
  });
});

// ── POST /api/chat/conversation/new ────────────────────────────────────────
// the visitor asks for a fresh conversation; the closed one stays in the inbox

routerAdd("POST", "/api/chat/conversation/new", (e) => {
  var h = require(__hooks + "/utils.js");
  var body = e.requestInfo().body || {};
  var visitor = h.visitorByToken(body.token);
  if (!visitor) return e.json(401, { error: "unknown_visitor" });

  var site;
  try {
    site = $app.findRecordById("chat_sites", visitor.getString("site"));
  } catch (err) {
    return e.json(404, { error: "unknown_site" });
  }

  // already in a live conversation -> hand it back instead of stacking another
  var cur = h.latestConversation(visitor.id);
  if (cur && cur.getString("status") !== "closed") {
    return e.json(200, {
      messages: h.messagesOf(cur.id),
      conversation: cur.id,
      status: cur.getString("status"),
      closed_by: cur.getString("closed_by"),
      visitor_close: site.getBool("visitor_close"),
      after_close: h.afterClose(site),
    });
  }
  if (!h.allowHit("new:" + visitor.id, 5, 60 * 1000)) {
    return e.json(429, { error: "too_fast" });
  }

  var ccol = $app.findCollectionByNameOrId("chat_conversations");
  var conv = new Record(ccol);
  conv.set("site", site.id);
  conv.set("visitor", visitor.id);
  conv.set("status", "open");
  conv.set("bot", site.getBool("bot_enabled"));
  conv.set("tags", "[]");
  $app.save(conv);

  var greeting = site.getString("greeting");
  if (greeting) h.addMessage(conv, "bot", greeting);
  var menu = h.getMenu(site);
  if (menu) h.sendMenu(conv, menu, site, []);

  return e.json(200, {
    messages: h.messagesOf(conv.id),
    conversation: conv.id,
    status: conv.getString("status"),
    closed_by: "",
    visitor_close: site.getBool("visitor_close"),
    after_close: h.afterClose(site),
  });
});

// ── POST /api/chat/form ─────────────────────────────────────────────────────
// The multi-field collect card: { token, values: { fieldKey: value, ... } }.
// Answers land in chat_visitors.answers (keyed by field), the transcript gets
// a readable summary, and the bot confirms.
routerAdd("POST", "/api/chat/form", (e) => {
  var h = require(__hooks + "/utils.js");
  var body = e.requestInfo().body || {};
  var visitor = h.visitorByToken(body.token);
  if (!visitor) return e.json(401, { error: "unknown_visitor" });
  var conv = h.latestConversation(visitor.id);
  if (!conv) return e.json(404, { error: "unknown_conversation" });
  var site = null;
  try { site = $app.findRecordById("chat_sites", visitor.getString("site")); } catch (err) {}

  // bot traps: hidden field filled, or the card submitted faster than a human can
  if (toString(body.hp || "") || (body.el !== undefined && Number(body.el) < 800)) {
    return e.json(200, { messages: h.messagesOf(conv.id) });
  }
  var values = body.values || {};
  var existing = h.readJSONField(visitor, "answers", {}) || {};
  var pairs = [];
  var n = 0;
  for (var k in values) {
    if (n >= 12) break;
    var key = String(k || "").replace(/[^a-zA-Z0-9_\-]/g, "_").substring(0, 40);
    var val = String(values[k] == null ? "" : values[k]).trim().substring(0, 300);
    if (!key || !val) continue;
    existing[key] = val;
    pairs.push([key, val]);
    n++;
  }
  if (!n) return e.json(400, { error: "empty_form" });
  // stable order in the transcript summary (field keys sorted)
  pairs.sort(function (a, b) { return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0); });
  var parts = [];
  for (var pi = 0; pi < pairs.length; pi++) {
    parts.push(pairs[pi][0].replace(/[_\-]+/g, " ") + ": " + pairs[pi][1]);
  }

  visitor.set("answers", JSON.stringify(existing));
  visitor.set("last_seen", new Date().toISOString());
  $app.save(visitor);

  // readable summary in the thread (visitor side, so it reads like an answer)
  h.addMessage(conv, "visitor", parts.join(" \u00b7 ").substring(0, 900));
  if (site) h.replyWithNav(site, conv, h.askText(site, "form", "done"));
  return e.json(200, { messages: h.messagesOf(conv.id) });
});

// ── POST /api/chat/ask/decline ──────────────────────────────────────────────
// "No, thanks" on the inline collect box: stop asking for the phone / email,
// record the refusal and answer politely (no loop).
routerAdd("POST", "/api/chat/ask/decline", (e) => {
  var h = require(__hooks + "/utils.js");
  var body = e.requestInfo().body || {};
  var visitor = h.visitorByToken(body.token);
  if (!visitor) return e.json(401, { error: "unknown_visitor" });
  var conv = h.latestConversation(visitor.id);
  if (!conv) return e.json(404, { error: "unknown_conversation" });

  if (toString(body.hp || "")) return e.json(200, { messages: h.messagesOf(conv.id) });
  var awaiting = String(conv.getString("awaiting") || "");
  // the decline can also come from a form card (no awaiting state behind it)
  var kind = awaiting;
  if (["phone", "email", "name", "text"].indexOf(kind) === -1) {
    if (String(body.kind || "") === "form") {
      kind = "form";
    } else {
      return e.json(200, { messages: h.messagesOf(conv.id) });
    }
  }
  var site = null;
  try { site = $app.findRecordById("chat_sites", visitor.getString("site")); } catch (err) {}

  // record the refusal as a visitor message so the inbox thread reads naturally
  h.addMessage(conv, "visitor", toString(body.label || "No, gracias").substring(0, 200));
  conv.set("awaiting", "");
  conv.set("awaiting_tries", 0);
  $app.save(conv);
  // same ending as a typed "no": hand off if the option says so, otherwise
  // Back / Main menu buttons
  if (site) {
    if (kind === "form") h.replyWithNav(site, conv, h.askText(site, kind, "declined"));
    else h.finishAsk(site, visitor, conv, h.askText(site, kind, "declined"));
  }
  return e.json(200, { messages: h.messagesOf(conv.id) });
});

// ── GET /api/chat/messages ─────────────────────────────────────────────────

routerAdd("GET", "/api/chat/messages", (e) => {
  var h = require(__hooks + "/utils.js");
  var token = e.request.url.query().get("token");
  var visitor = h.visitorByToken(token);
  if (!visitor) return e.json(401, { error: "unknown_visitor" });
  var conv = h.latestConversation(visitor.id);
  var out = {
    messages: conv ? h.messagesOf(conv.id) : [],
    conversation: conv ? conv.id : null,
    status: conv ? conv.getString("status") : null,
    closed_by: conv ? conv.getString("closed_by") : "",
    // who is looking after this chat, by profile name ("" = nobody yet)
    agent_name: conv ? h.agentPublicName(conv.getString("assignee")) : "",
  };
  try {
    var site = $app.findRecordById("chat_sites", visitor.getString("site"));
    out.visitor_close = site.getBool("visitor_close");
    out.after_close = h.afterClose(site);
  } catch (err) {}
  return e.json(200, out);
});

// ── POST /api/chat/agent-reply (agent or superuser) ────────────────────────

routerAdd("POST", "/api/chat/agent-reply", (e) => {
  var h = require(__hooks + "/utils.js");
  var body = e.requestInfo().body || {};
  var conv;
  try {
    conv = $app.findRecordById("chat_conversations", toString(body.conversation || ""));
  } catch (err) {
    return e.json(404, { error: "unknown_conversation" });
  }
  var text = toString(body.text || "").trim();
  if (!text) return e.json(400, { error: "empty_message" });

  var agentName = toString(body.agent || "");
  var signature = toString(body.signature || "");
  var agentId = "";
  try {
    if (e.auth) {
      agentId = e.auth.id;
      if (!agentName) agentName = toString(e.auth.getString("name") || e.auth.getString("email") || "");
      if (!signature) signature = toString(e.auth.getString("signature") || "");
    }
  } catch (err) {}
  if (!agentName) agentName = "agent";

  var internal = body.internal === true || toString(body.internal) === "true" || toString(body.internal) === "1";

  if (internal) {
    // internal note: invisible to the visitor, does not change the bot state
    h.addMessage(conv, "note", text);
    return e.json(200, { messages: h.messagesOf(conv.id, true) });
  }

  conv.set("bot", false); // a human took over
  conv.set("agent", agentName);
  if (!conv.getString("assignee") && agentId) conv.set("assignee", agentId);
  // answered -> leaves the pending queue; a closed chat is reopened by the reply
  h.markReopened(conv);

  var out = text;
  if (signature && toString(body.sign) !== "false") out = text + "\n\n" + signature;
  h.addMessage(conv, "agent", out);

  return e.json(200, { messages: h.messagesOf(conv.id, true) });
}, $apis.requireAuth());

// ── POST /api/chat/visitor/merge ───────────────────────────────────────────
// Merge one contact (visitor) into another: move their conversations, keep the
// tags + notes, fill blanks, delete the source. Agent/superuser only.
routerAdd("POST", "/api/chat/visitor/merge", (e) => {
  var h = require(__hooks + "/utils.js");
  var body = e.requestInfo().body || {};
  var from = toString(body.from || "");
  var into = toString(body.into || "");
  if (!from || !into || from === into) return e.json(400, { error: "bad_request" });
  var src, dst;
  try { src = $app.findRecordById("chat_visitors", from); } catch (err) { return e.json(404, { error: "unknown_visitor" }); }
  try { dst = $app.findRecordById("chat_visitors", into); } catch (err) { return e.json(404, { error: "unknown_visitor" }); }
  if (src.getString("site") !== dst.getString("site")) return e.json(400, { error: "different_site" });

  // 1 · move the conversations
  var rows = $app.findRecordsByFilter("chat_conversations", "visitor = {:v}", "-last_message_at", 500, 0, { v: from });
  for (var i = 0; i < rows.length; i++) {
    rows[i].set("visitor", into);
    $app.save(rows[i]);
  }

  // 2 · merge the contact fields (fill blanks, union tags, append notes)
  if (!dst.getString("name") && src.getString("name")) dst.set("name", src.getString("name"));
  if (!dst.getString("email") && src.getString("email")) dst.set("email", src.getString("email"));
  if (!dst.getString("phone") && src.getString("phone")) dst.set("phone", src.getString("phone"));
  var dt = h.readJSONField(dst, "tags", []); if (!dt) dt = [];
  var st = h.readJSONField(src, "tags", []); if (!st) st = [];
  for (var j = 0; j < st.length; j++) if (dt.indexOf(st[j]) === -1) dt.push(st[j]);
  dst.set("tags", JSON.stringify(dt));
  var dn = dst.getString("notes") || "";
  var sn = src.getString("notes") || "";
  if (sn && dn.indexOf(sn) === -1) dn = dn ? (dn + "\n" + sn) : sn;
  dst.set("notes", dn);
  $app.save(dst);

  // 3 · drop the source visitor
  try { $app.delete(src); } catch (err) {}

  return e.json(200, { ok: true, moved: rows.length, into: into });
}, $apis.requireAuth());

// ── timed rules (cron, every minute) ───────────────────────────────────────
// Idle follow-up / pending reminder / auto-close (see utils.js runTimers).
cronAdd("chatlite_timers", "* * * * *", (e) => {
  var h = require(__hooks + "/utils.js");
  h.runTimers();
});

// ── campaigns (popup shown by the widget on matching pages) ────────────────

routerAdd("POST", "/api/chat/campaign", (e) => {
  var h = require(__hooks + "/utils.js");
  var c = require(__hooks + "/campaigns.js");
  var body = e.requestInfo().body || {};
  var site = h.siteByKey(body.site_key);
  if (!site) return e.json(404, { error: "unknown_site" });
  if (site.getBool("enabled") === false) return e.json(403, { error: "site_disabled" });

  var visitor = body.token ? h.visitorByToken(body.token) : null;
  var seen = [];
  if (body.seen && body.seen.length) {
    for (var i = 0; i < body.seen.length && i < 100; i++) seen.push(toString(body.seen[i]));
  }
  var campaign = c.pick(site.id, toString(body.url || ""), seen, visitor);
  return e.json(200, { campaign: campaign });
});

routerAdd("POST", "/api/chat/campaign/event", (e) => {
  var h = require(__hooks + "/utils.js");
  var c = require(__hooks + "/campaigns.js");
  var body = e.requestInfo().body || {};
  var site = h.siteByKey(body.site_key);
  if (!site) return e.json(404, { error: "unknown_site" });
  var visitor = body.token ? h.visitorByToken(body.token) : null;
  var type = toString(body.type || "impression");
  if (type !== "impression" && type !== "click") return e.json(400, { error: "bad_type" });
  var action = toString(body.action || "chat");
  var ok = c.recordEvent(site.id, toString(body.id || ""), type, visitor);
  if (type === "click" && visitor) {
    try { h.campaignClick(visitor, toString(body.id || ""), action); } catch (err) {}
  }
  return e.json(200, { ok: ok });
});
