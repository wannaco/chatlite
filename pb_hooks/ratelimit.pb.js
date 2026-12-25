/// <reference path="../pb_data/types.d.ts" />

// ── PocketBase's built-in rate limiter, on by default ───────────────────────
//
// PocketBase ships an IP rate limiter (settings.rateLimits) but a fresh
// instance has it disabled, which leaves /api/chat/session (public, writes 4
// rows per call) and the agent login with no ceiling at all.
//
// On boot: enable it and make sure the ChatLite rules exist. Existing rules are
// never overwritten, so an operator can tune them in /_/ → Settings → Rate
// limits and the change sticks.



onBootstrap((e) => {
  e.next();
  var CHATLITE_RULES = [
    // chat session creation: 6 new chats per minute per IP
    { label: "/api/chat/session", duration: 60, maxRequests: 6 },
    // visitor messages: 40 per minute per IP (the hooks also pace per conversation)
    { label: "/api/chat/message", duration: 60, maxRequests: 40 },
    // the catch-all: keep PocketBase's own generous default
    { label: "/api/", duration: 10, maxRequests: 300 }
  ];
  try {
    var settings = $app.settings();
    var rl = settings.rateLimits;
    var changed = false;
    if (!rl.enabled) { rl.enabled = true; changed = true; }
    // copy the existing rules into a new array (pushing into the Go slice does
    // not stick) and append ours when missing
    var rules = [];
    var have = {};
    for (var i = 0; i < rl.rules.length; i++) {
      var rr = rl.rules[i];
      have[rr.label] = true;
      rules.push({ label: rr.label, audience: rr.audience || "", duration: rr.duration, maxRequests: rr.maxRequests });
    }
    for (var j = 0; j < CHATLITE_RULES.length; j++) {
      var r = CHATLITE_RULES[j];
      if (have[r.label]) continue;
      rules.push({ label: r.label, audience: "", duration: r.duration, maxRequests: r.maxRequests });
      changed = true;
    }
    if (changed) rl.rules = rules;
    if (changed) {
      $app.save(settings);
      $app.logger().info("chatlite: rate limits enabled");
    }
  } catch (err) {
    $app.logger().warn("chatlite: could not configure rate limits", "err", String(err));
  }
});
