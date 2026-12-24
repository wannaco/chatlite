/// <reference path="../pb_data/types.d.ts" />

// ── HTML shells must always revalidate ─────────────────────────────────────
//
// PocketBase serves pb_public files with only a `Last-Modified` header and no
// `Cache-Control`. Browsers then apply heuristic freshness (≈10% of the file
// age) and happily keep serving a pre-deploy copy of /inbox/ — which is how a
// freshly shipped setting "isn't there" on a phone until a hard refresh.
//
// Inbox + any HTML page therefore get `Cache-Control: no-cache` (the browser
// may keep the file but must revalidate with If-Modified-Since → 304 when
// unchanged). Static assets (widget.js, images) are left alone.

routerUse((e) => {
  try {
    var p = String(e.request.url.path || "");
    var isHtml = p === "/" ||
      p === "/inbox" ||
      p.indexOf("/inbox/") === 0 ||
      p.slice(-5).toLowerCase() === ".html" ||
      p.slice(-1) === "/";
    if (isHtml) {
      e.response.header().set("Cache-Control", "no-cache, must-revalidate");
    }
  } catch (err) {
    $app.logger().warn("cache hook failed", "err", String(err));
  }
  return e.next();
});
