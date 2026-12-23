/// <reference path="../pb_data/types.d.ts" />
/**
 * Link previews for ChatLite.
 *
 * A bot or agent message may reference a URL. The widget then renders a small
 * card under the bubble (image + title + description + domain) — the way
 * Telegram and WhatsApp show a link. The page is fetched server-side, Open
 * Graph first with <title>/<meta name="description"> as fallback, and the
 * result is cached in the `chat_links` collection so a URL is fetched once.
 *
 * Only bot/agent messages are unfurled — a visitor's own text is never fetched,
 * so a visitor cannot make the server open arbitrary URLs. On top of that:
 *   - only http(s) is accepted,
 *   - no credentials in the URL (user@host),
 *   - bare hostnames (no dot), localhost, *.local and every private/loopback/
 *     link-local IPv4 range plus IPv6 literals are refused,
 *   - the request has a 5 s timeout and only the first ~250 KB are parsed.
 */

var PREVIEW_MAX_URLS = 2;             // cards per message
var PREVIEW_TTL_MS = 7 * 24 * 3600 * 1000;
var PREVIEW_TIMEOUT = 5;              // seconds
var PREVIEW_MAX_HTML = 250000;        // characters kept from the page

function decodeEntities(s) {
  return String(s || "")
    .replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(parseInt(d, 10)); })
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function clean(s, max) {
  var v = decodeEntities(String(s || "").replace(/\s+/g, " ").trim());
  if (max && v.length > max) v = v.substring(0, max - 1).trim() + "…";
  return v;
}

function parseUrl(raw) {
  var s = String(raw || "").trim();
  var m = /^(https?):\/\/([^\/?#\s]+)([^\s]*)$/i.exec(s);
  if (!m) return null;
  var host = m[2];
  if (host.indexOf("@") !== -1) return null;        // no userinfo (host@evil tricks)
  var hostname = host, port = "";
  if (host.charAt(0) !== "[") {
    var ci = host.indexOf(":");
    if (ci !== -1) { hostname = host.substring(0, ci); port = host.substring(ci + 1); }
  }
  hostname = hostname.toLowerCase();
  return {
    url: m[1].toLowerCase() + "://" + host + (m[3] || ""),
    protocol: m[1].toLowerCase(),
    host: host.toLowerCase(),
    hostname: hostname,
    port: port,
  };
}

function isPrivateHost(h) {
  var s = String(h || "").toLowerCase();
  if (!s) return true;
  if (s.indexOf(".") === -1) return true;           // bare hostname: localhost, intranet…
  if (s === "localhost" || s.substring(s.length - 6) === ".local") return true;
  if (s.indexOf(":") !== -1) return true;           // any IPv6 literal ([::1] etc.)
  var p = s.split(".");
  if (p.length !== 4) return false;
  for (var i = 0; i < 4; i++) {
    var n = parseInt(p[i], 10);
    if (isNaN(n) || n < 0 || n > 255) return false; // not an IPv4 literal
  }
  var a = parseInt(p[0], 10), b = parseInt(p[1], 10);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;          // link-local
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true;                        // multicast / reserved
  return false;
}

function safeUrl(raw) {
  var u = parseUrl(raw);
  if (!u) return null;
  if (u.protocol !== "http" && u.protocol !== "https") return null;
  if (isPrivateHost(u.hostname)) return null;
  return u;
}

function metaTags(html) {
  var out = {};
  var re = /<meta\b[^>]*>/gi, m;
  while ((m = re.exec(html)) !== null) {
    var tag = m[0];
    var k = /(?:property|name|itemprop)\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(tag);
    var c = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    if (!k || !c) continue;
    var key = String(k[1] || k[2] || "").toLowerCase();
    var val = String(c[1] !== undefined && c[1] !== null ? c[1] : (c[2] || ""));
    if (key && !out[key]) out[key] = val;
  }
  return out;
}

function tagText(html, tag) {
  var m = new RegExp("<" + tag + "\\b[^>]*>([\\s\\S]*?)</" + tag + ">", "i").exec(html);
  return m ? m[1] : "";
}

function absoluteUrl(src, u) {
  var s = decodeEntities(String(src || "").trim());
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf("//") === 0) return u.protocol + ":" + s;
  if (s.charAt(0) === "/") return u.protocol + "://" + u.host + s;
  return u.protocol + "://" + u.host + "/" + s.replace(/^\.?\//, "");
}

function parseHtml(baseUrl, html) {
  var u = parseUrl(baseUrl);
  if (!u) return null;
  var meta = metaTags(html);
  var title = clean(meta["og:title"] || meta["twitter:title"] || tagText(html, "title"), 120);
  var desc = clean(meta["og:description"] || meta["twitter:description"] || meta["description"], 240);
  var image = absoluteUrl(meta["og:image"] || meta["og:image:secure_url"] || meta["twitter:image"] || meta["twitter:image:src"] || "", u);
  if (image && !/^https?:\/\//i.test(image)) image = "";
  var domain = clean(meta["og:site_name"], 60) || u.hostname.replace(/^www\./, "");
  if (!title && !desc && !image) return null;
  return { url: u.url, title: title, description: desc, image: image, domain: domain };
}

function bodyText(res) {
  try {
    if (res && typeof res.raw === "string" && res.raw.length) return res.raw;
  } catch (err) {}
  try {
    if (typeof toString === "function") return String(toString(res.body));
  } catch (err) {}
  try { return String(res.body || ""); } catch (err) {}
  return "";
}

function cardFromRecord(rec) {
  return {
    url: rec.getString("url"),
    title: rec.getString("title"),
    description: rec.getString("description"),
    image: rec.getString("image"),
    domain: rec.getString("domain"),
  };
}

function cacheGet(url) {
  try {
    var rows = $app.findRecordsByFilter("chat_links", "url = {:u}", "-fetched", 1, 0, { u: url });
    if (!rows || !rows.length) return null;
    var rec = rows[0];
    var fetched = Date.parse(rec.getString("fetched") || "");
    if (isNaN(fetched) || (new Date().getTime() - fetched) > PREVIEW_TTL_MS) return null;
    return cardFromRecord(rec);
  } catch (err) {
    return null;
  }
}

function cachePut(card) {
  try {
    var col = $app.findCollectionByNameOrId("chat_links");
    var rows = null;
    try { rows = $app.findRecordsByFilter("chat_links", "url = {:u}", "-fetched", 1, 0, { u: card.url }); } catch (err) {}
    var rec = (rows && rows.length) ? rows[0] : new Record(col);
    rec.set("url", card.url);
    rec.set("title", card.title || "");
    rec.set("description", card.description || "");
    rec.set("image", card.image || "");
    rec.set("domain", card.domain || "");
    rec.set("fetched", new Date().toISOString());
    $app.save(rec);
  } catch (err) {
    $app.logger().warn("chatlite link cache failed", "err", String(err));
  }
}

/** Fetch (or read from the cache) one URL's preview card. Returns null on any problem. */
function preview(raw) {
  var u = safeUrl(raw);
  if (!u) return null;
  var cached = cacheGet(u.url);
  if (cached) return cached;

  var res = null;
  try {
    res = $http.send({
      url: u.url,
      method: "GET",
      timeout: PREVIEW_TIMEOUT,
      headers: {
        "User-Agent": "ChatLite/1.0 (link preview)",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "es,en;q=0.8",
      },
    });
  } catch (err) {
    return null;
  }
  if (!res || res.statusCode < 200 || res.statusCode >= 400) return null;

  var html = bodyText(res);
  if (!html) return null;
  if (html.length > PREVIEW_MAX_HTML) html = html.substring(0, PREVIEW_MAX_HTML);

  var card = parseHtml(u.url, html);
  if (!card) return null;
  cachePut(card);
  return card;
}

function extractUrls(text) {
  var out = [];
  var s = String(text || "");
  var re = /https?:\/\/[^\s<>"'`]+/gi;
  var m;
  while ((m = re.exec(s)) !== null) {
    var u = m[0].replace(/[)\],.;:!?*_~]+$/, "");
    if (u && out.indexOf(u) === -1) out.push(u);
  }
  return out;
}

/**
 * Cards for one message: URLs found in the body plus an explicit link (menu
 * items carry `link`). Capped at PREVIEW_MAX_URLS; failures are dropped.
 */
function cardsFor(body, extraLink) {
  var urls = extractUrls(body);
  if (extraLink) {
    var ex = extractUrls(extraLink);
    if (!ex.length && String(extraLink).trim()) ex = [String(extraLink).trim()];
    for (var k = 0; k < ex.length; k++) {
      if (urls.indexOf(ex[k]) === -1) urls.push(ex[k]);
    }
  }
  var cards = [];
  for (var i = 0; i < urls.length && cards.length < PREVIEW_MAX_URLS; i++) {
    var c = preview(urls[i]);
    if (c) cards.push(c);
  }
  return cards;
}

module.exports = {
  preview: preview,
  cardsFor: cardsFor,
  extractUrls: extractUrls,
  safeUrl: safeUrl,
  parseHtml: parseHtml,
};
