// Serves the builder under /identity-paths/ (Cloud Run, or `make serve` locally). No dependencies.
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { pageHtml, assets, loadLogic } = require("./logic");

const BASE = "/identity-paths";
const VERSION = process.env.APP_VERSION || require("../package.json").version;
const ASSET_BASE = `${BASE}/assets/${VERSION}`;   // versioned folder: a release never mixes with cached files of another one
const HTML = pageHtml(VERSION, ASSET_BASE);
const ASSETS = assets();
const ASSET_CACHE = process.env.APP_VERSION ? "public, max-age=31536000, immutable" : "no-cache";   // local checkouts change without a new version
const NOT_FOUND = fs.readFileSync(path.join(__dirname, "../site/404.html"), "utf8").replace('href="./"', `href="${BASE}/"`);
const X = loadLogic(VERSION);
const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://kong.runlocal.dev${BASE}/</loc></url>
</urlset>
`;
const OG_IMAGE = fs.readFileSync(path.join(__dirname, "../site/og.png")); // social preview card (og:image)

// Content Security Policy: this site's stylesheet and modules, the one inline script (the Google tag loader, hashed at startup),
// the Google tag, Google Fonts and Analytics endpoints. No framing, no forms, no plugins.
const inlineHashes = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map(m => `'sha256-${crypto.createHash("sha256").update(m[1]).digest("base64")}'`);
const CSP = [
  "default-src 'none'",
  `script-src 'self' ${inlineHashes.join(" ")} https://www.googletagmanager.com`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data: https://*.google-analytics.com https://*.googletagmanager.com",
  "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "object-src 'none'",
].join("; ");
const SECURITY_HEADERS = {
  "content-security-policy": CSP,
  "strict-transport-security": "max-age=31536000",
  "x-frame-options": "DENY",
  "cross-origin-opener-policy": "same-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
};
const BLANK = JSON.stringify(X.S);

/** Decode a scenario ID with the running version: answers, and whether this version can reproduce them. */
function scenario(id) {
  Object.assign(X.S, JSON.parse(BLANK));
  const r = X.openScenario(id);
  const state = JSON.parse(JSON.stringify(X.S));
  const out = { id, running: VERSION, minted: r.version || null, supported: r.ok, message: r.message || null };
  if (r.dropped || r.unknown) Object.assign(out, { answers: state, dropped: r.dropped, unknown: r.unknown,
    canonical: r.ok ? X.scenarioId(state, VERSION) : null });
  return out;
}

function send(res, code, type, body, extra = {}) {
  res.writeHead(code, { "content-type": type, "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin",
    "cache-control": "no-cache", "x-app-version": VERSION, ...SECURITY_HEADERS, ...extra });
  res.end(res.req.method === "HEAD" ? undefined : body);
}

const server = http.createServer((req, res) => {
  if (!["GET", "HEAD"].includes(req.method)) return send(res, 405, "text/plain", "method not allowed\n", { allow: "GET, HEAD" });
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  if (p === "/" || p === BASE) return send(res, 301, "text/plain", "", { location: `${BASE}/` });
  if (p === `${BASE}/` || /^\/identity-paths\/s\/[^/]+\/?$/.test(p)) return send(res, 200, "text/html; charset=utf-8", HTML);
  if (p === `${BASE}/sitemap.xml`) return send(res, 200, "application/xml; charset=utf-8", SITEMAP);
  if (p === `${BASE}/og.png`) return send(res, 200, "image/png", OG_IMAGE, { "cache-control": "public, max-age=86400" });
  const asset = p.startsWith(`${ASSET_BASE}/`) ? p.slice(ASSET_BASE.length + 1) : "";
  if (Object.hasOwn(ASSETS, asset)) return send(res, 200, `text/${asset.endsWith(".css") ? "css" : "javascript"}; charset=utf-8`, ASSETS[asset], { "cache-control": ASSET_CACHE });
  if (p === `${BASE}/version.json`) return send(res, 200, "application/json", JSON.stringify({ version: VERSION, idFormat: "1" }) + "\n");
  const m = /^\/identity-paths\/api\/scenarios\/([^/]+)$/.exec(p);
  if (m) {
    const body = scenario(decodeURIComponent(m[1]));
    return send(res, body.minted === null ? 400 : 200, "application/json", JSON.stringify(body, null, 2) + "\n");
  }
  return send(res, 404, "text/html; charset=utf-8", NOT_FOUND);
});

if (require.main === module) {
  const port = Number(process.env.PORT || 8080);
  server.listen(port, () => console.log(`identity-paths v${VERSION} on :${port}${BASE}/`));
}
module.exports = { server, scenario, VERSION, CSP };
