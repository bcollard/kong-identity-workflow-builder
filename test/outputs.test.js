// Generated configuration is parseable and valid against real Kong / kongctl / Terraform schemas.
// One representative per runtime class (analytics collapsed to the richest variant).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const yaml = require("js-yaml");
const Ajv2020 = require("ajv/dist/2020");
const { KONNECT, loadLogic, allPaths, runtimeClasses, render, label } = require("./lib/app");
const { checkPlugin, checkConfig } = require("./lib/kong-schema");

const X = loadLogic();
const CLASSES = runtimeClasses(allPaths(X));
const FIX = path.join(__dirname, "fixtures");
const TF_RESOURCES = new Set(fs.readFileSync(path.join(FIX, "terraform-resources.txt"), "utf8").split("\n").filter(Boolean));
const ajv = new Ajv2020({ strict: false, allErrors: true });
const validateGateway = ajv.compile(JSON.parse(fs.readFileSync(path.join(FIX, "kongctl-ai_gateway.schema.json"), "utf8")));

const target = s => s.product === "ai" ? `aigw-${s.version || "2.2"}` : `gw-${s.version || "3.16"}`;

/** Every plugin object in a decK file, with a readable location. */
function deckPlugins(doc) {
  const out = [];
  (doc.plugins || []).forEach((p, i) => out.push([p, `plugins[${i}]`]));
  (doc.consumer_groups || []).forEach(g => (g.plugins || []).forEach((p, i) => out.push([p, `consumer_groups(${g.name}).plugins[${i}]`])));
  (doc.consumers || []).forEach(c => (c.plugins || []).forEach((p, i) => out.push([p, `consumers(${c.username}).plugins[${i}]`])));
  (doc.services || []).forEach(sv => {
    (sv.plugins || []).forEach((p, i) => out.push([p, `services(${sv.name}).plugins[${i}]`]));
    (sv.routes || []).forEach(r => (r.plugins || []).forEach((p, i) => out.push([p, `routes(${r.name}).plugins[${i}]`])));
  });
  return out;
}

const failures = [];
const fail = (s, msg) => failures.push(`${label(s)}: ${msg}`);
const report = name => { const f = failures.splice(0); assert.equal(f.length, 0, `${name}\n${f.slice(0, 15).join("\n")}${f.length > 15 ? `\n… ${f.length - 15} more` : ""}`); };

test(`runtime classes enumerated (${CLASSES.length})`, () => { assert.ok(CLASSES.length > 1000); });

test("no undefined, NaN or [object Object] in any output", () => {
  for (const s of CLASSES) {
    const r = render(X, s);
    for (const [k, o] of Object.entries(r.cfg)) if (/undefined|NaN|\[object /.test(o.text)) fail(s, `${k} output contains undefined/NaN/[object]`);
  }
  report("bad tokens");
});

test("declarative output parses as YAML with the expected top-level shape", () => {
  for (const s of CLASSES) {
    const r = render(X, s);
    let doc;
    try { doc = yaml.load(r.cfg.decl.text); } catch (e) { fail(s, `YAML: ${e.message.split("\n")[0]}`); continue; }
    if (s.product === "ai" && s.deploy === "konnect") { if (!Array.isArray(doc?.ai_gateways)) fail(s, "kongctl file without ai_gateways"); }
    else if (s.product === "ai") { if (doc?.ai_gateways || !Array.isArray(doc?.auth_strategies)) fail(s, "deck ai sync file must be the flat entity model"); }
    else if (doc?._format_version !== "3.0") fail(s, "decK file without _format_version 3.0");
  }
  report("YAML");
});

test("decK plugins match the Kong plugin schemas of the selected version", () => {
  for (const s of CLASSES.filter(c => c.product !== "ai")) {
    const doc = yaml.load(render(X, s).cfg.decl.text);
    for (const [p, where] of deckPlugins(doc)) for (const e of checkPlugin(p, target(s), where)) fail(s, e);
  }
  report("decK plugin schema");
});

test("AI Gateway 2.x auth strategies and policies match the plugin schemas of the runtime they pick", () => {
  for (const s of CLASSES.filter(c => c.product === "ai")) {
    const doc = yaml.load(render(X, s).cfg.decl.text);
    for (const gw of doc.ai_gateways || [doc]) {
      for (const a of gw.auth_strategies || []) for (const e of checkConfig(a.type, a.config, target(s), `auth_strategies(${a.name})`)) fail(s, e);
      for (const p of gw.policies || []) for (const e of checkConfig(p.type, p.config, target(s), `policies(${p.name})`)) fail(s, e);
    }
  }
  report("AI Gateway 2.x plugin schema");
});

test("kongctl AI Gateway files match the kongctl schema", { skip: !KONNECT && "Konnect control plane out of scope" }, () => {
  for (const s of CLASSES.filter(c => c.product === "ai" && c.deploy === "konnect")) {
    const doc = yaml.load(render(X, s).cfg.decl.text);
    for (const gw of doc.ai_gateways) {
      const forAjv = JSON.parse(JSON.stringify(gw));
      // The explain schema describes top-level resource files, which carry an "ai_gateway" back-reference.
      // Nested items get it implicitly (lab-verified), so add it before validating.
      for (const k of Object.keys(forAjv)) if (Array.isArray(forAjv[k])) forAjv[k].forEach(it => { if (it && typeof it === "object") it.ai_gateway ??= "!ref aigw"; });
      // `kongctl explain` (1.20.1 to 1.29.0) exports models as an empty closed object; check the fields the lab-applied file used instead.
      for (const m of forAjv.models || []) for (const k of ["ref", "name", "display_name", "type", "formats", "targets", "config"]) if (!(k in m)) fail(s, `kongctl model ${m.name} lacks ${k}`);
      delete forAjv.models;
      if (!validateGateway(forAjv)) for (const e of validateGateway.errors.slice(0, 3))
        fail(s, `kongctl ${e.instancePath || "/"} ${e.message}${e.params?.additionalProperty ? " (" + e.params.additionalProperty + ")" : ""}${e.params?.allowedValues ? " " + JSON.stringify(e.params.allowedValues) : ""}`);
    }
  }
  report("kongctl schema");
});

// Files the kongctl identity script writes, parsed (kongctl tags become marker objects) and checked against `kongctl explain`.
const heredocs = t => [...t.matchAll(/cat > (\S+) <<'EOF'\n([\s\S]*?)\nEOF/g)].map(m => [m[1], m[2]]);
const untag = t => t.replace(/!secret \{ source: !env \w+ \}/g, "secret").replace(/!(ref|env|file) ([^\s,}\]]+)/g, '"$1:$2"');
const KID = JSON.parse(fs.readFileSync(path.join(FIX, "kongctl-identity.schema.json"), "utf8"));
// Nested items get their parent implicitly, like ai_gateway above: don't require the back-reference.
(function relax(n) { if (n && typeof n === "object") { if (Array.isArray(n.required)) n.required = n.required.filter(k => !["principal", "directory", "auth_server", "group"].includes(k)); Object.values(n).forEach(relax); } })(KID);
const kidSchemas = Object.fromEntries(Object.entries(KID).map(([k, v]) => [k, ajv.compile(v)]));

test("kongctl identity files match the kongctl schemas, and every !ref points to a declared object", () => {
  for (const s of CLASSES) {
    const r = render(X, s); if (!r.tabs.includes("kid")) continue;
    for (const [name, text] of heredocs(r.cfg.kid.text)) {
      let doc; try { doc = yaml.load(untag(text)); } catch (e) { fail(s, `${name}: ${e.message.split("\n")[0]}`); continue; }
      for (const [k, list] of [["auth_servers", doc.identity?.auth_servers], ["directories", doc.identity?.directories], ["acls", doc.policies?.acls]])
        for (const it of list || []) if (!kidSchemas[k](it._external ? { name: "external", ...it } : it)) for (const e of kidSchemas[k].errors.slice(0, 2)) fail(s, `${name} ${k}${e.instancePath} ${e.message} ${JSON.stringify(e.params)}`);
      const refs = new Set([...text.matchAll(/\bref: ([\w-]+)/g)].map(m => m[1]));
      for (const m of text.matchAll(/!ref ([\w-]+)/g)) if (!refs.has(m[1])) fail(s, `${name}: !ref ${m[1]} isn't declared`);
    }
  }
  report("kongctl identity");
});

test("plugins created through the Konnect API tab match the Kong plugin schemas", () => {
  for (const s of CLASSES.filter(c => c.product === "api")) {
    const text = render(X, s).cfg.api.text;
    for (const m of text.matchAll(/core-entities\/plugins[^\n]*\n\s*-d '((?:[^']|'\$[A-Z_]+')*)'/g)) {
      const p = JSON.parse(m[1].replace(/'\$[A-Z_]+'/g, "X"));
      delete p.service; // FK by id
      for (const e of checkPlugin(p, target(s), "api-tab")) fail(s, e);
    }
  }
  report("API-tab plugin schema");
});

test("API calls carry valid JSON bodies", () => {
  for (const s of CLASSES) {
    const text = render(X, s).cfg.api.text;
    for (const m of text.matchAll(/-d '((?:[^']|'\$[A-Z_]+')*)'/g)) {
      const body = m[1].replace(/'\$[A-Z_]+'/g, "X");
      try { JSON.parse(body); } catch (e) { fail(s, `JSON body: ${e.message} in ${body.slice(0, 80)}`); }
    }
  }
  report("API JSON");
});

test("Terraform uses existing konnect resources and balanced braces", { skip: !KONNECT && "Konnect control plane out of scope" }, () => {
  for (const s of CLASSES.filter(c => c.deploy === "konnect")) {
    const text = render(X, s).cfg.tf.text;
    for (const m of text.matchAll(/resource "([a-z0-9_]+)"/g)) if (!TF_RESOURCES.has(m[1])) fail(s, `unknown Terraform resource ${m[1]}`);
    const code = text.replace(/#.*$/gm, "").replace(/"(?:[^"\\]|\\.)*"/g, '""');
    for (const [o, c] of [["{", "}"], ["[", "]"], ["(", ")"]]) {
      const n = ch => code.split(ch).length - 1;
      if (n(o) !== n(c)) fail(s, `unbalanced ${o}${c} in Terraform`);
    }
  }
  report("Terraform");
});

test("syntax highlighting never changes the text, and colours each language", () => {
  const unhtml = h => h.replace(/<\/?span[^>]*>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const coloured = {};
  for (const s of CLASSES) for (const o of Object.values(render(X, s).cfg)) {
    const h = X.highlight(o.text, o.lang);
    if (unhtml(h) !== o.text) { fail(s, `${o.lang} highlight changes the text`); continue; }
    if (/<(?!\/?span[ >])/.test(h.replace(/&lt;/g, ""))) fail(s, `${o.lang} highlight emits unescaped markup`);
    for (const c of h.matchAll(/class="(\w)"/g)) (coloured[o.lang] ??= new Set()).add(c[1]);
  }
  report("highlight");
  for (const [lang, want] of [["yaml", "kcs"], ["hcl", "wks"], ["bash", "csv"]])
    for (const c of want) assert.ok(coloured[lang]?.has(c), `${lang} gets class ${c}`);
});
