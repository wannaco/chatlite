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
  var rows = $app.findRecordsByFilter(
    "chat_conversations",
    "visitor = {:v}",
    "-created",
    1,
    0,
    { v: visitorId }
  );
  return rows.length ? rows[0] : null;
}

function messagesOf(convId) {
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
    out.push({
      id: rows[i].id,
      role: rows[i].getString("role"),
      body: rows[i].getString("body"),
      created: rows[i].getString("created"),
    });
  }
  return out;
}

function addMessage(conv, role, body) {
  var col = $app.findCollectionByNameOrId("chat_messages");
  var rec = new Record(col);
  rec.set("conversation", conv.id);
  rec.set("role", role);
  rec.set("body", body);
  $app.save(rec);

  var bump = 0;
  if (role === "visitor") bump = 1;
  conv.set("last_message", body);
  conv.set("last_message_at", new Date().toISOString());
  conv.set("unread_agent", conv.getInt("unread_agent") + bump);
  $app.save(conv);

  return rec;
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
  };
}

// Local time at the site (hours are stored in the site's own local time)
function siteNow(site) {
  var offset = site.getInt("utc_offset");
  if (!offset && offset !== 0) offset = 0;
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

function chatTextFor(payload) {
  var site = payload.site || "ChatLite";
  var v = payload.visitor || {};
  var who = v.name || v.phone || v.email || "";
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
function webhookBody(url, payload) {
  var u = String(url || "").toLowerCase();
  var text = chatTextFor(payload);
  if (u.indexOf("chat.googleapis.com") !== -1) return { text: text };
  if (u.indexOf("hooks.slack.com") !== -1) return { text: text };
  if (u.indexOf("discord.com/api/webhooks") !== -1 ||
      u.indexOf("discordapp.com/api/webhooks") !== -1) return { content: text };
  return payload;
}

function notifyWebhook(site, payload) {
  var url = site.getString("notify_webhook");
  if (!url) return;
  try {
    $http.send({
      url: url,
      method: "POST",
      body: JSON.stringify(webhookBody(url, payload)),
      headers: { "content-type": "application/json" },
      timeout: 5,
    });
  } catch (err) {
    $app.logger().warn("chatlite webhook failed", "err", String(err), "site", site.id);
  }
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
    visitor.set("phone", phone[0].trim());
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



module.exports = {
  siteByKey: siteByKey,
  visitorByToken: visitorByToken,
  latestConversation: latestConversation,
  messagesOf: messagesOf,
  addMessage: addMessage,
  addTag: addTag,
  publicSite: publicSite,
  withinHours: withinHours,
  alreadySaid: alreadySaid,
  notifyWebhook: notifyWebhook,
  runAutomations: runAutomations,
  readJSONField: readJSONField,
  siteNow: siteNow,
};
