// The page's own modules (site/js), for the server and the tests, and the page with the release stamped in.
const fs = require("fs");
const path = require("path");
const logic = require("../site/js/logic.mjs");   // the same files the browser loads

const SITE = path.join(__dirname, "../site");
const RESULTS_DIR = path.join(__dirname, "../e2e/results");
const CONFIG_TAG = '<script type="application/json" id="app-config">{}</script>';

/** Recorded end-to-end runs, keyed by scenario payload (newest run wins). */
function e2eResults() {
  const out = {};
  if (!fs.existsSync(RESULTS_DIR)) return out;
  for (const f of fs.readdirSync(RESULTS_DIR).filter(f => f.endsWith(".json")).sort()) {
    const r = JSON.parse(fs.readFileSync(path.join(RESULTS_DIR, f), "utf8"));
    if (!out[r.payload] || out[r.payload].date < r.date) out[r.payload] = r;
  }
  return out;
}

/** The modules of the page: path under site/js → source. */
function modules() {
  const out = {};
  for (const f of fs.readdirSync(path.join(SITE, "js"), { recursive: true })) if (f.endsWith(".mjs")) out[f.split(path.sep).join("/")] = fs.readFileSync(path.join(SITE, "js", f), "utf8");
  return out;
}

/** What the page loads from its versioned folder: path → content. */
const assets = () => ({ "style.css": fs.readFileSync(path.join(SITE, "style.css"), "utf8"), ...Object.fromEntries(Object.entries(modules()).map(([f, src]) => [`js/${f}`, src])) });

/** The page with the release version, the recorded end-to-end results and the folder of its assets stamped in. */
function pageHtml(version = "dev", folder = "assets") {
  const html = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
  for (const l of [CONFIG_TAG, "{{assets}}"]) if (!html.includes(l)) throw new Error(`index.html lacks ${l}`);
  const config = JSON.stringify({ version, results: e2eResults() }).replace(/</g, "\\u003c");
  const preload = Object.keys(modules()).filter(m => m !== "main.mjs" && m !== "logic.mjs").map(m => `<link rel="modulepreload" href="${folder}/js/${m}">`).join("\n");
  return html.replace(CONFIG_TAG, () => `${CONFIG_TAG.replace("{}", () => config)}\n${preload}`).replaceAll("{{assets}}", folder);
}

/** The logic under a version number. One instance per process: callers share its answers (S). */
function loadLogic(version = "dev") {
  Object.assign(logic.config, { version, results: e2eResults() });
  return logic;
}

module.exports = { RESULTS_DIR, pageHtml, assets, modules, loadLogic, e2eResults };
