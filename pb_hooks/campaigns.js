/// <reference path="../pb_data/types.d.ts" />
/**
 * Campaigns: a small popup the widget shows on matching pages, N seconds after
 * the page loads — the same idea as Chatwoot campaigns.
 *
 * chat_campaigns = {
 *   site, name, enabled,
 *   start_at, end_at,                          // optional window (one-off)
 *   url_rules: [{mode:"contains"|"equals", value}],   // empty = any page
 *   delay_seconds,
 *   message, image,
 *   cta_label, cta_action: "chat"|"link", prefill, cta_url,
 *   once_per_visitor, impressions, clicks
 * }
 *
 * Only the public fields leave the server (publicCampaign). "once per visitor"
 * is enforced in two places: the ids the widget already showed (localStorage,
 * sent back as `seen`) and chat_visitors.campaigns_seen for visitors that have
 * a token (i.e. who have opened the chat at least once).
 */

function readJSON(rec, field, fallback) {
  try {
    var v = rec.get(field);
    if (v === null || v === undefined || v === "") return fallback;
    if (typeof v === "object" && typeof v.length === "undefined") return v;
    var s = typeof v === "string" ? v : toString(v);
    return JSON.parse(s);
  } catch (err) {
    return fallback;
  }
}

function urlMatches(rules, rawUrl) {
  if (!rules || !rules.length) return true;
  var u = String(rawUrl || "");
  var path = u;
  var i = u.indexOf("://");
  if (i !== -1) {
    var j = u.indexOf("/", i + 3);
    path = j === -1 ? "/" : u.substring(j);
  }
  var noQuery = u.split("?")[0].split("#")[0];
  var pathname = path.split("?")[0].split("#")[0];
  for (var k = 0; k < rules.length; k++) {
    var r = rules[k] || {};
    var v = String(r.value || "").trim();
    if (!v) continue;
    if (String(r.mode || "contains") === "equals") {
      // "equals" accepts the full URL, the path with query, or the bare path
      if (u === v || path === v || pathname === v || noQuery === v) return true;
    } else if (u.indexOf(v) !== -1) {
      return true;
    }
  }
  return false;
}

function inWindow(rec, nowMs) {
  var s = rec.getString("start_at");
  if (s) {
    var ts = Date.parse(s);
    if (!isNaN(ts) && nowMs < ts) return false;
  }
  var e = rec.getString("end_at");
  if (e) {
    var te = Date.parse(e);
    if (!isNaN(te) && nowMs > te) return false;
  }
  return true;
}

function publicCampaign(rec) {
  return {
    id: rec.id,
    name: rec.getString("name"),
    message: rec.getString("message"),
    image: rec.getString("image"),
    delay_seconds: rec.getInt("delay_seconds"),
    cta_label: rec.getString("cta_label"),
    cta_action: rec.getString("cta_action") || "chat",
    cta_url: rec.getString("cta_url"),
    prefill: rec.getString("prefill"),
    once_per_visitor: rec.getBool("once_per_visitor"),
  };
}

function visitorSeenList(visitor) {
  if (!visitor) return [];
  var arr = readJSON(visitor, "campaigns_seen", []);
  return (arr && arr.length) ? arr : [];
}

/**
 * The first campaign that applies to this page for this visitor, or null.
 * `localSeen` = ids the widget already showed (localStorage).
 */
function pick(siteId, url, localSeen, visitor) {
  var rows = null;
  try {
    rows = $app.findRecordsByFilter("chat_campaigns", "site = {:s} && enabled = true", "-created", 50, 0, { s: siteId });
  } catch (err) {
    return null;
  }
  if (!rows || !rows.length) return null;

  var seen = {};
  if (localSeen && localSeen.length) {
    for (var i = 0; i < localSeen.length; i++) seen[String(localSeen[i])] = 1;
  }
  var vseen = visitorSeenList(visitor);
  for (var j = 0; j < vseen.length; j++) seen[String(vseen[j])] = 1;

  var now = new Date().getTime();
  for (var k = 0; k < rows.length; k++) {
    var rec = rows[k];
    if (!inWindow(rec, now)) continue;
    if (!urlMatches(readJSON(rec, "url_rules", []), url)) continue;
    if (rec.getBool("once_per_visitor") && seen[rec.id]) continue;
    return publicCampaign(rec);
  }
  return null;
}

/** impression / click counters; an impression also marks the visitor as shown. */
function recordEvent(siteId, campaignId, type, visitor) {
  if (!campaignId) return false;
  var rec = null;
  try {
    rec = $app.findRecordById("chat_campaigns", campaignId);
  } catch (err) {
    return false;
  }
  if (rec.getString("site") !== siteId) return false;

  if (type === "click") {
    rec.set("clicks", rec.getInt("clicks") + 1);
  } else {
    rec.set("impressions", rec.getInt("impressions") + 1);
  }
  $app.save(rec);

  if (type !== "click" && visitor && rec.getBool("once_per_visitor")) {
    var arr = visitorSeenList(visitor);
    if (arr.indexOf(rec.id) === -1) {
      arr.push(rec.id);
      visitor.set("campaigns_seen", JSON.stringify(arr));
      $app.save(visitor);
    }
  }
  return true;
}

module.exports = {
  pick: pick,
  recordEvent: recordEvent,
  urlMatches: urlMatches,
  publicCampaign: publicCampaign,
};
