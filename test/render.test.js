// Render the real page in jsdom: the DOM shows exactly what the logic computed, and the wizard can be clicked through.
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const { KONNECT, loadLogic, allPaths, runtimeClasses, render, label } = require("./lib/app");
const { inlinedPage } = require("./lib/page");

const X = loadLogic();
const CLASSES = runtimeClasses(allPaths(X));
const HTML = inlinedPage();

function openPage(saved, url = "https://builder.test/identity-paths/") {
  const dom = new JSDOM(HTML, {
    url,
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(w) {
      w.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }); // reduced motion: no packet animation
      w.Element.prototype.scrollIntoView = () => {};
      if (saved) w.localStorage.setItem("iwb", JSON.stringify(saved));
    },
  });
  const w = dom.window;
  if (saved && !/\/s\//.test(url)) w.document.getElementById("b-resume")?.click(); // remembered answers open on Resume
  return w;
}
const text = el => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");

// A spread of runtime classes: every Nth one, plus the lab scenarios, plus each product × deploy × caller once.
function sample() {
  const picked = new Map();
  CLASSES.forEach((c, i) => { if (i % 97 === 0) picked.set(label(c), c); });
  for (const c of CLASSES) {
    const k = `${c.product}/${c.deploy}/${c.caller}/${c.target}`;
    if (![...picked.values()].some(p => `${p.product}/${p.deploy}/${p.caller}/${p.target}` === k)) picked.set(label(c), c);
    if (render(X, c).lab || render(X, c).e2e) picked.set(label(c), c);
  }
  return [...picked.values()];
}
const SAMPLE = sample();

test(`rendered result matches the computed blueprint (${SAMPLE.length} sampled classes)`, () => {
  const errs = [];
  for (const s of SAMPLE) {
    const r = render(X, s);
    const w = openPage({ S: s, cur: "analytics" });
    const doc = w.document, res = doc.getElementById("result");
    const e = m => errs.push(`${label(s)}: ${m}`);
    if (res.hidden) { e("result hidden"); w.close(); continue; }
    if (/undefined|NaN|\[object /.test(res.textContent)) e("undefined/NaN in the rendered result");
    if (/undefined|NaN|\[object /.test(doc.getElementById("blueprint").textContent)) e("undefined/NaN in the blueprint");
    // lanes, steps, step counter
    if (doc.querySelectorAll("#diagram g.hd").length !== r.seq.lanes.length) e("lane count");
    if (doc.querySelectorAll("#diagram g.msg").length !== r.seq.steps.length) e("step count");
    if (text(doc.getElementById("sn")) !== `${r.seq.steps.length} / ${r.seq.steps.length}`) e(`step counter "${text(doc.getElementById("sn"))}"`);
    // KPI and groups table
    const kpi = text(doc.querySelector("#blueprint .kpi b"));
    if (kpi !== String(r.d.groups.length)) e(`KPI groups ${kpi} vs ${r.d.groups.length}`);
    const groupPanel = [...res.querySelectorAll(".panel")].find(p => text(p.querySelector("h3")) === "Consumer Groups to create");
    const rows = groupPanel ? groupPanel.querySelectorAll("tbody tr").length : -1;
    if (rows !== r.d.groups.length && !(r.d.groups.length === 0 && /None\./.test(text(groupPanel)))) e(`group rows ${rows} vs ${r.d.groups.length}`);
    // badge
    const badge = text(res.querySelector(".badge"));
    const want = r.e2e?.current ? (r.e2e.failed ? /checks failed/ : /Tested end to end/) : r.e2e ? /earlier version/ : r.lab ? new RegExp(r.lab) : /draft/i;
    if (!want.test(badge)) e(`badge "${badge}" (e2e=${r.e2e && (r.e2e.current ? "current" : "older")}, lab=${r.lab})`);
    if (r.e2e && !doc.getElementById("e2e")) e("end-to-end panel missing");
    // tabs and code
    const tabs = [...res.querySelectorAll("[data-t]")].map(b => b.dataset.t);
    if (tabs.join() !== r.tabs.join()) e(`tabs [${tabs}] vs [${r.tabs}]`);
    for (const t of tabs) {
      res.querySelector(`[data-t="${t}"]`).click();
      if (doc.getElementById("code").textContent !== r.cfg[t].text) e(`code of tab ${t} differs from the generator`);
    }
    w.close();
  }
  assert.deepEqual(errs.slice(0, 12), []);
});

test("click through the wizard to the API-1 lab path", { skip: !KONNECT && "Konnect control plane out of scope" }, () => {
  const w = openPage(null), doc = w.document;
  doc.getElementById("b-reset").click();
  const choose = lab => {
    const btn = [...doc.querySelectorAll("#question .opt")].find(b => text(b.querySelector(".l")).startsWith(lab));
    assert.ok(btn, `option "${lab}" on step "${text(doc.querySelector("#question h2"))}"`);
    assert.notEqual(btn.getAttribute("aria-disabled"), "true", `option "${lab}" is enabled`);
    btn.click();
  };
  const next = () => doc.getElementById("b-next").click();
  choose("API Gateway"); choose("Konnect"); choose("Kong Gateway 3.16"); choose("Apps"); choose("API keys");
  choose("Kong Identity principals"); choose("Subscription groups + ACL");
  choose("Per-API plan · tier-CG"); next();
  choose("Konnect Analytics"); next();
  const res = doc.getElementById("result");
  assert.equal(res.hidden, false, "result shown");
  assert.match(text(res.querySelector(".badge")), /API-1/);
  assert.match(text(res), /sub-orders-api/);
  assert.match(text(res), /tier-bronze/);
  // going back and changing the version prunes what 3.15 can't do and keeps the result consistent
  [...doc.querySelectorAll("#stepper button")].find(b => text(b).includes("Gateway version")).click();
  choose("Kong Gateway 3.15");
  assert.doesNotMatch(doc.getElementById("code")?.textContent || "", /identifier: principal/);
  w.close();
});

test("click through a self-managed API key path", () => {
  const w = openPage(null), doc = w.document;
  doc.getElementById("b-reset").click();
  const choose = lab => {
    const btn = [...doc.querySelectorAll("#question .opt")].find(b => text(b.querySelector(".l")).startsWith(lab));
    assert.ok(btn, `option "${lab}" on step "${text(doc.querySelector("#question h2"))}"`);
    assert.notEqual(btn.getAttribute("aria-disabled"), "true", `option "${lab}" is enabled`);
    btn.click();
  };
  const next = () => doc.getElementById("b-next").click();
  choose("API Gateway"); choose("Self-managed"); choose("Kong Gateway 3.16"); choose("Apps"); choose("API keys");
  choose("Kong Consumers"); choose("Subscription groups + ACL");
  choose("Per-API plan · tier-CG"); next();
  choose("Prometheus + Grafana"); next();
  const res = doc.getElementById("result");
  assert.equal(res.hidden, false, "result shown");
  assert.match(text(res.querySelector(".badge")), /draft/i);
  assert.match(text(res), /sub-orders-api/);
  assert.match(text(res), /tier-bronze/);
  const tabs = [...res.querySelectorAll("[data-t]")].map(b => b.dataset.t);
  assert.ok(!tabs.includes("tf"), "no Terraform tab on self-managed");
  assert.doesNotMatch(doc.getElementById("code").textContent, /principals|konnect-control-plane-name/);
  w.close();
});

test("disabled options can't be selected", () => {
  const w = openPage({ S: { product: "api", deploy: "self", version: null, caller: null, target: null, cred: null, idp: null, record: null, access: null, plans: [], analytics: [] }, cur: "caller" });
  const doc = w.document;
  const portal = [...doc.querySelectorAll("#question .opt")].find(b => text(b.querySelector(".l")).startsWith("Dev Portal apps"));
  assert.equal(portal.getAttribute("aria-disabled"), "true");
  portal.click();
  assert.equal(portal.getAttribute("aria-pressed"), "false");
  w.close();
});

test("a shared link opens the scenario, ignores what the browser remembered, and the address bar follows edits", () => {
  const s = CLASSES.find(c => c.product === "api" && c.record === "consumers" && c.analytics.includes("prom"));
  const id = X.scenarioId(s, "0.9.0");
  const other = CLASSES.find(c => c.product !== s.product);
  const w = openPage({ S: other, cur: "analytics" }, `https://builder.test/identity-paths/s/${id}`), doc = w.document;
  assert.equal(doc.getElementById("result").hidden, false);
  assert.equal(text(doc.getElementById("sid")), X.scenarioId(s, "dev"), "re-minted with the running version");
  assert.match(text(doc.getElementById("notice")), /Shared from v0\.9\.0/);
  assert.equal(w.location.pathname, `/identity-paths/s/${X.scenarioId(s, "dev")}`);
  doc.getElementById("b-reset").click();
  assert.equal(w.location.pathname, "/identity-paths/", "incomplete answers: base URL");
  w.close();
});

test("a broken link explains itself and leaves the wizard usable", () => {
  const w = openPage(null, "https://builder.test/identity-paths/s/v1.0.0-1111101221040H9"), doc = w.document;
  assert.match(text(doc.getElementById("notice")), /Can't open .*typo/);
  assert.ok(doc.querySelectorAll("#question .opt").length > 0);
  assert.equal(doc.getElementById("result").hidden, true, "no example loaded behind the error");
  w.close();
});

test("the home page starts empty; remembered answers wait behind Resume; Start over forgets them", () => {
  let w = openPage(null), doc = w.document;
  assert.equal(doc.getElementById("result").hidden, true, "no example on a first visit");
  assert.equal(doc.getElementById("notice").hidden, true);
  assert.equal(text(doc.querySelector("#question h2")), "Which gateway receives the calls?", "step 1");
  assert.equal(w.location.pathname, "/identity-paths/");
  w.close();

  const s = CLASSES.find(c => c.product === "api");
  const dom = new JSDOM(HTML, { url: "https://builder.test/identity-paths/", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(win) { win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }); win.Element.prototype.scrollIntoView = () => {};
      win.localStorage.setItem("iwb", JSON.stringify({ S: s, cur: "analytics" })); } });
  w = dom.window; doc = w.document;
  assert.equal(doc.getElementById("result").hidden, true, "remembered answers aren't applied on their own");
  assert.match(text(doc.getElementById("notice")), /remembers answers/);
  assert.ok(JSON.parse(w.localStorage.getItem("iwb")).S.product, "the empty wizard doesn't overwrite them");
  doc.getElementById("b-resume").click();
  assert.equal(doc.getElementById("result").hidden, false);
  assert.equal(doc.getElementById("notice").hidden, true);
  assert.equal(w.location.pathname, `/identity-paths/s/${X.scenarioId(s, "dev")}`);
  doc.getElementById("b-reset").click();
  assert.equal(w.localStorage.getItem("iwb"), null, "Start over forgets the answers");
  w.close();
});

test("analytics consent: banner until the visitor chooses, Consent Mode updated, choice remembered", () => {
  const w = openPage(null), doc = w.document;
  const consentCalls = () => [...w.dataLayer].filter(a => a[0] === "consent").map(a => `${a[1]}:${a[2].analytics_storage}`);
  assert.equal(doc.getElementById("consent").hidden, false, "banner on a first visit");
  assert.deepEqual(consentCalls(), ["default:denied"], "no analytics storage before a choice");
  doc.getElementById("c-accept").click();
  assert.equal(doc.getElementById("consent").hidden, true);
  assert.deepEqual(consentCalls(), ["default:denied", "update:granted"]);
  assert.equal(w.localStorage.getItem("iwb-consent"), "granted");
  w.close();
  const dom = new JSDOM(HTML, { url: "https://builder.test/identity-paths/", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(win) { win.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} }); win.Element.prototype.scrollIntoView = () => {};
      win.localStorage.setItem("iwb-consent", "denied"); } });
  assert.equal(dom.window.document.getElementById("consent").hidden, true, "a stored choice hides the banner");
  dom.window.close();
});

test("How to apply strip renders and its links switch the code tab", () => {
  const s = CLASSES.find(c => c.deploy === "konnect" && c.record === "principals" && c.product === "api") || CLASSES.find(c => c.deploy === "self");
  const w = openPage(null, `https://builder.test/identity-paths/s/${X.scenarioId(s, "dev")}`), doc = w.document;
  const r = render(X, s);
  const plan = X.applyPlan(s, r.d, r.cfg, r.tabs);
  assert.equal(doc.querySelectorAll("#howto li.step").length, plan.length);
  for (const b of doc.querySelectorAll("#howto [data-goto]")) {
    b.click();
    assert.equal(doc.getElementById("code").textContent, r.cfg[b.dataset.goto].text, `link to ${b.dataset.goto}`);
  }
  w.close();
});

test("multi-choice steps: hint and checkboxes, \"No plan\" moves on, other picks wait for Next", () => {
  const w = openPage(null), doc = w.document;
  doc.getElementById("b-reset").click();
  const choose = lab => [...doc.querySelectorAll("#question .opt")].find(b => text(b.querySelector(".l")).startsWith(lab)).click();
  const h2 = () => text(doc.querySelector("#question h2"));
  choose("API Gateway"); choose("Self-managed"); choose("Kong Gateway 3.16"); choose("Apps"); choose("API keys");
  choose("Kong Consumers"); choose("Subscription groups + ACL");
  assert.match(h2(), /usage plans/i);
  assert.ok(doc.querySelector("#question .opts.multi"), "multi-choice options are marked");
  assert.match(text(doc.querySelector("#question .hint")), /Select all that apply/);
  choose("Per-API plan · tier-CG");
  assert.match(h2(), /usage plans/i, "a plan that can stack waits for Next");
  assert.match(text(doc.getElementById("b-next")), /1 selected/);
  choose("No plan");
  assert.match(h2(), /track usage/i, "\"No plan\" moves to the next step");
  // analytics is optional: the workflow is already there, with nothing selected
  const res = doc.getElementById("result");
  assert.equal(res.hidden, false, "result shown without analytics");
  assert.ok(doc.querySelectorAll("#diagram g.msg").length > 0 && doc.getElementById("code").textContent.length > 0, "diagram and code");
  assert.match(text(doc.querySelector("#question .eyebrow")), /Optional/);
  assert.equal(doc.getElementById("b-next").disabled, false);
  const id = text(doc.getElementById("sid"));
  const shared = openPage(null, `https://builder.test/identity-paths/s/${id}`);
  assert.equal(shared.document.getElementById("result").hidden, false, "its shared link opens the result");
  assert.equal(shared.document.getElementById("notice").hidden, true);
  shared.close();
  choose("Prometheus + Grafana");
  assert.match(doc.getElementById("code").textContent, /prometheus/, "a selected tool is added to the config");
  w.close();
});

test("click through an AI Gateway 2.3 MCP server with Token Vault", { skip: !KONNECT && "Konnect control plane out of scope" }, () => {
  const w = openPage(null), doc = w.document;
  doc.getElementById("b-reset").click();
  const choose = lab => {
    const btn = [...doc.querySelectorAll("#question .opt")].find(b => text(b.querySelector(".l")).startsWith(lab));
    assert.ok(btn, `option "${lab}" on step "${text(doc.querySelector("#question h2"))}"`);
    assert.notEqual(btn.getAttribute("aria-disabled"), "true", `option "${lab}" is enabled`);
    btn.click();
  };
  choose("AI Gateway 2.x"); choose("Konnect"); choose("AI Gateway 2.3"); choose("Employees"); choose("MCP servers");
  choose("OIDC login"); choose("Okta"); choose("Token claims only"); choose("Any authenticated caller");
  choose("Token Vault · each caller's own account"); choose("GitHub");
  assert.match(text(doc.querySelector("#question h2")), /usage plans/i);
  assert.ok(!doc.querySelector("#question .opts.multi") && !doc.querySelector("#question .hint"), "one plan besides \"No plan\": shown as single-choice");
  choose("Hit limit on the MCP path");
  assert.match(text(doc.querySelector("#question h2")), /track usage/i, "the only plan moves to the next step");
  choose("Konnect Analytics"); doc.getElementById("b-next").click();
  const res = doc.getElementById("result");
  assert.equal(res.hidden, false, "result shown");
  const code = doc.getElementById("code").textContent;
  assert.match(code, /min_runtime_version: "2\.3"/);
  assert.match(code, /type: token-vault/);
  assert.match(code, /token_vault: \{ provider: github \}/);
  assert.match(code, /enable_credential_manager: true/);
  assert.match(text(res), /Token Vault/);
  assert.match(text(res), /GitHub never receives your IdP token/);
  const fold = [...res.querySelectorAll("details.fold")].find(x => /Watch out/.test(text(x.querySelector("summary"))));
  assert.ok(fold && !fold.open, "Watch out is folded by default");
  const ctx = res.querySelector("details.inspector");
  assert.ok(ctx && !ctx.open && ctx.querySelector("#kv").children.length > 0, "request context is folded under the diagram and filled");
  // sequence switch: steady state by default, the first call (enrollment) on demand
  const views = [...res.querySelectorAll("[data-view]")];
  assert.deepEqual(views.map(b => text(b)), ["Steady state", "First call (enrollment)"]);
  assert.equal(views[0].getAttribute("aria-pressed"), "true");
  const steadyCount = text(doc.getElementById("sn"));
  views[1].click();
  assert.equal(res.querySelector('[data-view="enroll"]').getAttribute("aria-pressed"), "true");
  assert.notEqual(text(doc.getElementById("sn")), steadyCount, "the diagram plays other steps");
  assert.match(doc.getElementById("diagram").textContent, /Browser/);
  assert.match(text(doc.getElementById("sh")), /new session with the real tools/, "ends on the re-initialized session");
  res.querySelector('[data-view="steady"]').click();
  assert.equal(text(doc.getElementById("sn")), steadyCount);
  w.close();
});

test("Load an example, then Build the workflow, shows the result", { skip: !KONNECT && "Konnect control plane out of scope" }, () => {
  const w = openPage();
  const d = w.document;
  d.getElementById("b-sample").click();
  d.getElementById("b-next").click();
  assert.equal(d.getElementById("result").hidden, false, "the example answers every visible step");
  assert.equal(d.querySelector("[data-view]"), null, "no sequence switch without Token Vault");
});

test("Build the workflow with a step left unanswered goes to that step", () => {
  const w = openPage();
  const d = w.document;
  d.getElementById("b-sample").click();
  w.eval('S.version = null; render()');
  d.getElementById("b-next").click();
  assert.equal(d.getElementById("result").hidden, true);
  assert.match(text(d.querySelector("#question h2, #question h3, #question")), /version/i);
});
