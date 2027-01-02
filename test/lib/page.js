// The page for jsdom, which can't run modules: the same modules, inlined into one script in import order.
// test/browser.test.js covers the real module loading in Chrome.
const path = require("path").posix;
const { pageHtml, modules } = require("../../server/logic");

function inlinedPage(version = "dev") {
  const src = modules(), done = new Set(), out = [];
  (function add(m) {
    if (done.has(m)) return;
    done.add(m);
    for (const i of src[m].matchAll(/^import \{[^}]*\} from "([^"]+)";$/gm)) add(path.join(path.dirname(m), i[1]));
    out.push(src[m].replace(/^import [^\n]*\n/gm, "").replace(/^export (?=const|let|function)/gm, ""));
  })("main.mjs");
  const tag = '<script type="module" src="assets/js/main.mjs"></script>', html = pageHtml(version);
  if (!html.includes(tag)) throw new Error("index.html doesn't load main.mjs");
  return html.replace(tag, () => `<script>\n${out.join("\n")}</script>`);
}
module.exports = { inlinedPage };
