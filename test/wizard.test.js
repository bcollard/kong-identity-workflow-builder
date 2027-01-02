// Wizard rules: visibility, disabled options, pruning, no dead ends.
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadLogic, KONNECT, allPaths, explorable, runtimeClasses } = require("./lib/app");

const X = loadLogic();
const BLANK = JSON.stringify(X.S);
const reset = (state = {}) => { Object.assign(X.S, JSON.parse(BLANK), state); };
const step = id => X.STEPS.find(s => s.id === id);
const opt = (id, v) => step(id).options(X.S).find(o => o.v === v);
const visible = id => X.visibleSteps().some(s => s.id === id);
const konnectOnly = { skip: !KONNECT && "Konnect control plane out of scope (IWB_DEPLOY=self,konnect to run)" };

test("step ids are unique and every option has a label and a description", () => {
  const ids = X.STEPS.map(s => s.id);
  assert.equal(new Set(ids).size, ids.length);
  reset({ product: "api", deploy: KONNECT ? "konnect" : "self", version: "3.16", caller: "apps", cred: "cc", idp: "ki", record: KONNECT ? "principals" : "claims", access: "subcg" });
  for (const st of X.STEPS) for (const o of st.options(X.S)) {
    assert.ok(o.label, `${st.id}/${o.v} has a label`);
    assert.ok(typeof o.s === "string", `${st.id}/${o.v} has a description`);
  }
});

test("version step: Kong Gateway versions for API Gateway and AI Gateway 1.x, AI Gateway runtimes for 2.x", () => {
  const vals = () => step("version").options(X.S).map(o => o.v);
  for (const product of ["api", "ai1"]) { reset({ product }); assert.ok(visible("version")); assert.deepEqual(JSON.parse(JSON.stringify(vals())), ["3.17", "3.16", "3.15"]); }
  reset({ product: "ai" }); assert.ok(visible("version")); assert.deepEqual(JSON.parse(JSON.stringify(vals())), ["2.4", "2.3", "2.2"]);
  reset({ product: "api", version: "3.16" }); X.S.product = "ai"; X.prune(); assert.equal(X.S.version, null, "a Kong Gateway version is dropped for AI Gateway 2.x");
});

test("Token Vault: AI Gateway 2.3 MCP servers on Konnect, with an IdP token or a Kong Identity API key", () => {
  const base = { product: "ai", deploy: "konnect", version: "2.3", caller: "employees", target: "mcp", cred: "oidc", idp: "okta", record: "claims" };
  reset(base); assert.ok(visible("upstream")); assert.ok(!opt("upstream", "vault-user").disabled);
  assert.ok(!visible("provider")); X.S.upstream = "vault-user"; assert.ok(visible("provider"));
  assert.ok(opt("provider", "static_secret").disabled, "a static secret is shared only");
  X.S.upstream = "vault-shared"; assert.ok(!opt("provider", "static_secret").disabled);
  reset({ ...base, version: "2.2" }); assert.match(opt("upstream", "vault-user").disabled, /2\.3/);
  reset({ ...base, deploy: "self" }); assert.match(opt("upstream", "vault-user").disabled, /Konnect/);
  reset({ ...base, caller: "apps", cred: "apikey", idp: null, record: "consumers" }); assert.match(opt("upstream", "vault-shared").disabled, /Consumer keys/);
  reset({ ...base, caller: "apps", cred: "apikey", idp: null, record: "principals" }); assert.ok(!opt("upstream", "vault-shared").disabled);
  reset({ ...base, target: "models" }); assert.ok(!visible("upstream"));
});

test("scenario IDs: answers without the later steps keep their payload; AI Gateway IDs from before the version step open as 2.2", () => {
  const api = { product: "api", deploy: "konnect", version: "3.16", caller: "apps", target: null, cred: "apikey", idp: null, record: "principals", access: "subcg", plans: ["tier-cg"], analytics: ["konnect"], upstream: null, provider: null, provision: null, actor: null };
  assert.equal(X.scenarioPayload(api).length, 1 + 9 + 2 * 2, "no characters for unanswered later steps");
  const ai = { ...api, product: "ai", version: null, target: "models", cred: "cc", idp: "ki", plans: ["llm"] };
  const old = X.scenarioId(ai, "1.7.0"), p = X.parseScenarioId(old);
  assert.ok(!p.error); assert.equal(p.state.version, "2.2");
  assert.equal(X.legacyPayload(p.state), X.scenarioPayload(ai));
  const tv = { ...ai, version: "2.3", target: "mcp", upstream: "vault-user", provider: "github" };
  assert.deepEqual(JSON.parse(JSON.stringify(X.parseScenarioId(X.scenarioId(tv)).state)), tv);
});

test("target step: AI products only", () => {
  reset({ product: "api" }); assert.ok(!visible("target"));
  reset({ product: "ai" }); assert.ok(visible("target"));
  reset({ product: "ai1" }); assert.ok(visible("target"));
});

test("Kong Identity can't log employees in", () => {
  reset({ product: "api", deploy: "self", caller: "employees", cred: "oidc" });
  assert.ok(opt("idp", "ki").disabled);
  reset({ product: "api", deploy: "self", caller: "apps", cred: "cc" });
  assert.ok(!opt("idp", "ki").disabled);
});

test("Dev Portal apps are unavailable on a self-managed control plane", () => {
  for (const product of ["api", "ai", "ai1"]) { reset({ product, deploy: "self" }); assert.ok(opt("caller", "portal").disabled, product); }
});

test("Dev Portal apps: API Gateway on Konnect only; no Keycloak/AD FS DCR", konnectOnly, () => {
  for (const product of ["ai", "ai1"]) { reset({ product, deploy: "konnect" }); assert.ok(opt("caller", "portal").disabled, product); }
  reset({ product: "api", deploy: "konnect", caller: "portal", cred: "cc" });
  assert.ok(!opt("caller", "portal").disabled);
  assert.ok(opt("idp", "keycloak").disabled); assert.ok(opt("idp", "adfs").disabled); assert.ok(!opt("idp", "okta").disabled);
});

test("self-managed: no principals; API keys map to Consumers", () => {
  for (const product of ["api", "ai", "ai1"]) {
    reset({ product, deploy: "self", version: "3.16", caller: "apps", target: "models", cred: "cc", idp: "okta" });
    assert.ok(opt("record", "principals").disabled, product);
    assert.ok(!opt("record", "claims").disabled, product);
  }
  reset({ product: "api", deploy: "self", version: "3.16", caller: "apps", cred: "apikey" });
  assert.ok(opt("record", "claims").disabled);
  assert.ok(!opt("record", "consumers").disabled);
});

test("self-managed: principal-metadata access and plans, Konnect Analytics and AI Cost Management are disabled", () => {
  reset({ product: "api", deploy: "self", version: "3.16", caller: "apps", cred: "apikey", record: "consumers" });
  assert.ok(opt("access", "meta").disabled);
  assert.ok(opt("plans", "tier-meta").disabled); assert.ok(opt("plans", "bu-meta").disabled);
  assert.ok(opt("analytics", "konnect").disabled);
  assert.ok(!opt("analytics", "prom").disabled); assert.ok(!opt("analytics", "otel").disabled);
  reset({ product: "ai", deploy: "self", caller: "apps", target: "models" });
  assert.ok(opt("analytics", "cost").disabled);
});

test("principals need Konnect; claims need a token", konnectOnly, () => {
  reset({ product: "api", deploy: "konnect", caller: "apps", cred: "apikey" });
  assert.ok(opt("record", "claims").disabled);
  assert.ok(!opt("record", "principals").disabled);
});

test("3.15 disables allow_when and metadata-driven plans", konnectOnly, () => {
  const base = { product: "api", deploy: "konnect", caller: "apps", cred: "apikey", record: "principals" };
  reset({ ...base, version: "3.15" });
  assert.ok(opt("access", "meta").disabled);
  assert.ok(opt("plans", "tier-meta").disabled); assert.ok(opt("plans", "bu-meta").disabled);
  reset({ ...base, version: "3.16" });
  assert.ok(!opt("access", "meta").disabled);
  assert.ok(!opt("plans", "tier-meta").disabled); assert.ok(!opt("plans", "bu-meta").disabled);
});

test("principal-metadata subscriptions: AI Gateway 2.x models and agents, not MCP servers; 1.x on every target", konnectOnly, () => {
  const base = { deploy: "konnect", caller: "apps", cred: "cc", idp: "ki", record: "principals" };
  for (const target of ["models", "a2a", "mcp"]) {
    reset({ ...base, target, product: "ai" }); assert.equal(!!opt("access", "meta").disabled, target === "mcp", `ai ${target}`);
    reset({ ...base, target, product: "ai1", version: "3.16" }); assert.ok(!opt("access", "meta").disabled, `ai1 ${target}`);
  }
});

test("Terraform creates principals with the stable kong/konnect identity resources", konnectOnly, () => {
  for (const [cred, idp, res] of [["apikey", null, "konnect_identity_principal_api_key"], ["cc", "ki", "konnect_identity_principal_identity"], ["cc", "okta", "konnect_identity_principal_identity"]]) {
    reset({ product: "api", deploy: "konnect", version: "3.16", caller: "apps", cred, idp, record: "principals", access: "meta", plans: ["none"], analytics: ["konnect"] });
    const tf = X.genTf(X.S, X.derive(X.S)).text;
    for (const r of ["konnect_identity_directory", "konnect_identity_principal", res]) assert.match(tf, new RegExp(`resource "${r}"`), `${cred}/${idp}: ${r}`);
    assert.doesNotMatch(tf, /konnect-beta/);
  }
});

test("token budgets only on LLM models", () => {
  for (const product of ["ai", "ai1"]) for (const target of ["a2a", "mcp", "models"]) {
    reset({ product, deploy: "self", version: "3.16", caller: "apps", target, cred: "cc", idp: "okta", record: "claims", access: "subcg" });
    assert.equal(!!opt("plans", "llm").disabled, target !== "models", `${product} ${target}`);
  }
});

test("AI Cost Management only on AI Gateway 2.x models", konnectOnly, () => {
  reset({ product: "ai1", deploy: "konnect", version: "3.16", caller: "apps", target: "models" }); assert.ok(opt("analytics", "cost").disabled);
  reset({ product: "ai", deploy: "konnect", caller: "apps", target: "models" }); assert.ok(!opt("analytics", "cost").disabled);
});

test("prune drops answers made invalid by an upstream change", () => {
  reset({ product: "api", deploy: "self", version: "3.16", caller: "apps", cred: "cc", idp: "okta", record: "claims", access: "claimacl", plans: ["tier-cg"], analytics: ["prom"] });
  X.S.cred = "apikey"; X.prune();
  assert.equal(X.S.idp, null, "no IdP for API keys");
  assert.equal(X.S.record, null, "claims need a token");
  assert.equal(X.S.access, null, "groups claim ACL needs claims");
  reset({ product: "ai", deploy: "self", caller: "apps", target: "models" });
  X.S.product = "api"; X.prune();
  assert.equal(X.S.target, null, "target cleared when it becomes invisible");
});

test("prune: moving from Konnect to self-managed drops principals and Konnect Analytics", konnectOnly, () => {
  reset({ product: "api", deploy: "konnect", version: "3.16", caller: "apps", cred: "apikey", record: "principals", access: "meta", plans: ["tier-meta"], analytics: ["konnect"] });
  X.S.deploy = "self"; X.prune();
  assert.equal(X.S.record, null);
  assert.equal(X.S.access, null);
  assert.deepEqual([...X.S.plans], []);
  assert.deepEqual([...X.S.analytics], []);            // Konnect Analytics needs Konnect
});

test("no dead ends: every reachable visible step offers at least one enabled option", () => {
  const dead = [];
  (function walk(i) {
    const vs = X.visibleSteps();
    if (i >= vs.length) return;
    const st = vs[i], opts = explorable(st, X.S);
    if (!opts.length) { dead.push(`${st.id} after ${JSON.stringify(X.S)}`); return; }
    const saved = JSON.stringify(X.S);
    for (const o of opts) { Object.assign(X.S, JSON.parse(saved)); X.S[st.id] = st.multi ? [o.v] : o.v; walk(i + 1); }
    Object.assign(X.S, JSON.parse(saved));
  })(0);
  reset();
  assert.deepEqual(dead.slice(0, 3), []);
});

test("AI Gateway 2.x LLM budget: monthly cost budget, burst cap, prices on the target, per-node counter note", () => {
  for (const version of ["2.2", "2.3", "2.4"]) {
    reset({ product: "ai", deploy: "self", version, caller: "apps", target: "models", cred: "cc", idp: "okta", record: "claims", access: "claimacl", plans: ["llm"], analytics: ["prom"] });
    const d = X.derive(X.S), y = X.genDeclarative(X.S, d).text;
    assert.match(y, /window_type: calendar/); assert.match(y, /period: month, month_day: 1, tokens_count_strategy: cost/);   // month_day is required by the plugin's calendar validator (not in the JSON schema)
    assert.match(y, /input_cost: 2, output_cost: 8/);
    assert.ok(d.notes.some(n => /strategy: local/.test(n) && /redis/.test(n)), version);
  }
});

test("AI Gateway 2.4: group-claim ACLs on models and agents, 401 for a missing token on group ACLs, no rate-limit identifier", () => {
  const base = { product: "ai", deploy: "self", caller: "employees", target: "models", cred: "oidc", idp: "keycloak", record: "claims" };
  for (const version of ["2.2", "2.3"]) { reset({ ...base, version }); assert.ok(opt("access", "claimacl").disabled, `${version}: models can't read claims in allow_when`); }
  reset({ ...base, version: "2.4" }); assert.ok(!opt("access", "claimacl").disabled);
  reset({ ...base, version: "2.4", target: "a2a" }); assert.ok(!opt("access", "claimacl").disabled);
  reset({ ...base, version: "2.4", access: "claimacl", plans: ["llm"], analytics: ["prom"] });
  const d = X.derive(X.S), y = X.genDeclarative(X.S, d).text;
  assert.match(y, /allow_when: \['has\(access_token\.claims\.groups\) && "gpt-large-users" in access_token\.claims\.groups'\]/);
  assert.doesNotMatch(y, /identifier: credential/, "identifier is deprecated and ignored in policies mode on 2.4");
  assert.ok(d.warns.some(w => /401 for a missing or unknown token on a model/.test(w)), "models: no anonymous fallback (lab-verified on 2.3.2)");
  reset({ ...base, version: "2.3", access: "subcg", plans: ["llm"], analytics: ["prom"] });
  assert.match(X.genDeclarative(X.S, X.derive(X.S)).text, /identifier: credential/);
  // agents keep the anonymous fallback: their ACL answers it
  const agent = { ...base, target: "a2a", plans: ["none"], analytics: ["prom"] };
  const warn = st => { reset({ ...agent, ...st }); return X.derive(X.S).warns.join(" "); };
  assert.match(warn({ version: "2.4", access: "subcg" }), /2\.4 answers 401/, "group ACLs answer 401 to the anonymous fallback on 2.4");
  assert.match(warn({ version: "2.3", access: "subcg" }), /403 \(not 401\)/);
  assert.match(warn({ version: "2.4", access: "claimacl" }), /403 \(not 401\)/, "allow_when ACLs answer 403 to the anonymous fallback");
  assert.match(warn({ version: "2.4", access: "none" }), /request-termination/);
});

test("MCP tool ACLs on a token claim need openid-connect to hand the claims over (AI Gateway 2.3+, Kong Gateway 3.16)", () => {
  const base = { deploy: "self", caller: "employees", target: "mcp", cred: "oidc", idp: "okta", record: "claims" };
  reset({ ...base, product: "ai", version: "2.2" }); assert.ok(opt("access", "claimacl").disabled);
  reset({ ...base, product: "ai", version: "2.3" }); assert.ok(!opt("access", "claimacl").disabled);
  reset({ ...base, product: "ai1", version: "3.15" }); assert.ok(opt("access", "claimacl").disabled);
  reset({ ...base, product: "ai1", version: "3.16" }); assert.ok(!opt("access", "claimacl").disabled);
});

test("AI Gateway 2.4 key-auth reads Bearer keys, self-managed and Konnect", () => {
  const base = { product: "ai", version: "2.4", caller: "employees", target: "models", cred: "apikey", record: "consumers", access: "none", plans: ["none"], analytics: ["prom"] };
  reset({ ...base, deploy: "self" });
  let d = X.derive(X.S), y = X.genDeclarative(X.S, d).text;
  assert.match(y, /key_names: \[apikey, x-api-key, authorization\]/); assert.match(y, /header_auth_schemes: \[Bearer\]/);
  reset({ ...base, deploy: "self", version: "2.3" });
  assert.doesNotMatch(X.genDeclarative(X.S, X.derive(X.S)).text, /header_auth_schemes/);
  reset({ ...base, deploy: "konnect", analytics: ["konnect"] });
  d = X.derive(X.S); y = X.genDeclarative(X.S, d).text;
  assert.match(y, /header_auth_schemes: \[Bearer\]/); assert.match(y, /min_runtime_version: "2\.4"/);
  reset({ ...base, deploy: "konnect", version: "2.3", analytics: ["konnect"] });
  assert.doesNotMatch(X.genDeclarative(X.S, X.derive(X.S)).text, /header_auth_schemes/);
});

test("Token Vault first-call view: only for per-user enrollment; lanes and steps agree; version-aware hand-off", () => {
  const base = { product: "ai", deploy: "konnect", caller: "employees", target: "mcp", cred: "oidc", idp: "okta", record: "claims", access: "none", upstream: "vault-user", provider: "github", plans: ["none"], analytics: ["konnect"] };
  const view = st => { reset({ ...base, ...st }); return X.buildSeqEnroll(X.S, X.derive(X.S)); };
  assert.equal(view({ version: "2.4", upstream: "vault-shared" }), null, "shared account: an admin enrolls once, no first-call flow");
  assert.equal(view({ version: "2.4", upstream: "none", provider: null }), null);
  for (const version of ["2.3", "2.4"]) {
    const v = view({ version }), ids = v.lanes.map(l => l.id);
    for (const s of v.steps) assert.ok(ids.includes(s.f) && ids.includes(s.t), `${version}: step "${s.l}" uses declared lanes`);
    for (const id of ids) assert.ok(v.steps.some(s => s.f === id || s.t === id), `${version}: lane ${id} is used`);
    assert.ok(ids.includes("idp"), "employees with OIDC sign in before they enroll (enrollment protection)");
    const labels = v.steps.map(s => s.l).join(" ");
    assert.match(labels, /token_vault_authenticate/);
    assert.match(labels, version === "2.4" ? /open this URL to enroll \(MCP error -32042\).*elicitation\/complete/ : /tool result text.*check_authentication_status/);
    assert.match(labels, /GET \/_vault\/callback\/initiate.*GET \/_vault\/callback \(code, state\)/, "the browser flow goes through the gateway's /_vault routes");
    assert.ok(!v.steps.some(s => s.f === "svc" && s.t === "tv"), "the service calls back the gateway, not Token Vault");
    assert.ok(v.steps.length <= 15, "the view stays short");
  }
  const keys = view({ version: "2.4", cred: "apikey", idp: null, record: "principals" });
  assert.ok(keys && !keys.lanes.some(l => l.id === "idp"), "Kong Identity API keys: no sign-in step");
  reset({ ...base, version: "2.4" });
  const y = X.genDeclarative(X.S, X.derive(X.S)).text;
  assert.match(y, /client_id: \[kong-vault-enrollment\]/, "enrollment protection needs a client_id for the sign-in");
  assert.ok(X.derive(X.S).notes.some(n => /_vault\/callback/.test(n) && /_vault\/callback\/initiate/.test(n)), "redirect URIs are spelled out");
  const app = view({ version: "2.4", caller: "apps", cred: "cc", idp: "ki", record: "principals" });
  assert.match(app.steps.find(s => s.t === "br").h, /app owner/, "a person enrolls for an app");
  // the person signing in must be the caller (lab): no enrollment protection for apps and agents, and a warning instead
  for (const caller of ["apps", "agents"]) {
    const v = view({ version: "2.4", caller, cred: "cc", idp: "keycloak", record: "principals", provision: "pipeline" }), d = X.derive(X.S);
    assert.ok(!v.lanes.some(l => l.id === "idp"), caller); assert.doesNotMatch(X.genDeclarative(X.S, d).text + X.genTf(X.S, d).text, /enable_credential_manager|kong-vault-enrollment/);
    assert.ok(d.warns.some(w => /Anyone who opens the enrollment link/.test(w)), caller);
  }
});

test("MCP servers with an ACL: the apply steps list the access tests", () => {
  reset({ product: "ai", deploy: "self", version: "2.3", caller: "employees", target: "mcp", cred: "oidc", idp: "okta", record: "claims", access: "claimacl", plans: ["none"], analytics: ["prom"] });
  const d = X.derive(X.S), cfg = { decl: X.genDeclarative(X.S, d), api: X.genApi(X.S, d) };
  const notes = X.applyPlan(X.S, d, cfg, X.outputTabs(X.S, cfg)).map(st => st.note).join(" ");
  assert.match(notes, /empty groups claim/);
});

test("employees on AI Gateway 2.3+: principals provisioned just in time by the trusted IdP; lookup claim matches the identity", konnectOnly, () => {
  const base = { product: "ai", deploy: "konnect", caller: "employees", target: "models", cred: "oidc", record: "principals", access: "subcg", plans: ["llm"], analytics: ["konnect"], provision: "jit" };
  reset({ ...base, version: "2.3", idp: "okta" });
  assert.ok(visible("provision"), "provisioning step on 2.3 with an external IdP");
  let d = X.derive(X.S);
  assert.ok(d.jit, "JIT on 2.3 with an external IdP");
  assert.equal(JSON.stringify(d.jit.mapping.metadata), JSON.stringify({ bu: "department", consumer_groups: "groups" }));
  assert.equal(d.princClaim, null, "Okta employees are looked up on sub, the default");
  assert.match(X.genDeclarative(X.S, d).text, /principals: \{ enabled: true, directory: default, match_consumer_groups: true, error_on_miss: true, jit: \{ claims: \[name, email, groups, department\] \} \}/);
  assert.equal(d.jit.mapping.groups, "groups", "Kong Identity groups from the groups claim");
  assert.ok(d.notes.some(n => /not Consumer Groups/.test(n) && /g\.id ==/.test(n)));
  // IDs minted before the step (v1.11.0 generated JIT) open as JIT, and JIT keeps their payload
  const legacy = X.parseScenarioId(X.scenarioId({ ...X.S, provision: null }, "1.11.0"));
  assert.equal(legacy.state.provision, "jit");
  assert.equal(X.scenarioPayload({ ...X.S, provision: null }), X.scenarioPayload(X.S));
  const api = X.genApi(X.S, d).text;
  assert.match(api, /"jit_provisioning_enabled":true,"vault_access_enabled":false,"jit":\{"mapping":\{"display_name":"name"/);
  assert.doesNotMatch(api, /# Principal \(identity/, "no principal to create per employee");
  assert.ok(d.notes.some(n => /401 \(principals\.error_on_miss/.test(n)));
  // Keycloak keys employees on preferred_username: the lookup and the JIT identifier follow it
  reset({ ...base, version: "2.4", idp: "keycloak" });
  d = X.derive(X.S);
  assert.equal(d.princClaim, "preferred_username");
  assert.equal(d.jit.mapping.identifier, "preferred_username");
  assert.match(X.genDeclarative(X.S, d).text, /principal_claim: \[preferred_username\]/);
  // 2.2 has no principals.jit: principals are created ahead, with principal_claim matching their identity
  reset({ ...base, version: "2.2", idp: "keycloak", provision: null });
  assert.ok(!visible("provision"), "no provisioning step on 2.2");
  d = X.derive(X.S);
  assert.equal(d.jit, null);
  assert.match(X.genApi(X.S, d).text, /# Principal \(identity/);
  assert.match(X.genDeclarative(X.S, d).text, /principal_claim: \[preferred_username\]/);
  // pipeline: a principal per employee, no trusted IdP, no vault_enabled
  reset({ ...base, version: "2.3", idp: "okta", provision: "pipeline" });
  d = X.derive(X.S);
  assert.equal(d.jit, null);
  const pipeApi = X.genApi(X.S, d).text;
  assert.match(pipeApi, /# Principal \(identity/); assert.doesNotMatch(pipeApi, /trusted-idps|vault_enabled/);
  assert.equal(X.parseScenarioId(X.scenarioId(X.S)).state.provision, "pipeline");
});

test("apps and agents: principals ahead by default, JIT on request without the employee claims", konnectOnly, () => {
  const base = { product: "ai", deploy: "konnect", version: "2.4", caller: "agents", target: "mcp", cred: "cc", idp: "entra", record: "principals", access: "subcg", plans: ["none"], upstream: "none" };
  reset(base); assert.ok(visible("provision")); assert.equal(opt("provision", "pipeline").tag, "rec"); assert.match(opt("provision", "jit").why, /user/);
  // IDs from before the step covered agents created the principal ahead: same payload, same meaning
  const old = X.scenarioPayload({ ...X.S, provision: null });
  assert.equal(X.scenarioPayload({ ...X.S, provision: "pipeline" }), old);
  assert.notEqual(X.scenarioPayload({ ...X.S, provision: "jit" }), old);
  assert.equal(X.parseScenarioId(X.scenarioId({ ...X.S, provision: null }, "1.12.0")).state.provision, "pipeline");
  reset({ ...base, provision: "pipeline" });
  assert.match(X.genApi(X.S, X.derive(X.S)).text, /"kind":"agent"/); assert.match(X.genTf(X.S, X.derive(X.S)).text, /kind\s+= "agent"/);
  reset({ ...base, provision: "jit" });
  const d = X.derive(X.S), api = X.genApi(X.S, d).text;
  assert.equal(JSON.stringify(d.jit), JSON.stringify({ emp: false, mapping: { identifier: "oid", display_name: "azp", groups: "roles", metadata: { consumer_groups: "roles" } }, claims: ["azp", "roles"] }));
  assert.ok(!("bu" in d.meta), "no business unit in a client credentials token");
  assert.doesNotMatch(api, /\$P'|v1\/agents/, "no principal to link before the first call");
  assert.ok(d.warns.some(w => /as users/.test(w)));
  // Konnect rejects these claims as jit.mapping.identifier (lab, 2027-01-02)
  for (const idp of ["okta", "entra", "keycloak"]) { reset({ ...base, idp, provision: "jit" }); const j = X.derive(X.S); assert.doesNotMatch(String(j.jit.mapping.identifier), /^(azp|appid|client_id|aud|iss|tid)$/); assert.equal(j.princClaim || "sub", j.jit.mapping.identifier || "sub"); }
  reset({ ...base, idp: "adfs" }); assert.ok(!visible("provision"), "AD FS client tokens have no claim Konnect accepts");
  reset({ ...base, idp: "ki" }); assert.ok(!visible("provision"), "Kong Identity clients are linked, not provisioned");
});

test("Kong Gateway 3.17: JIT, token-claim ACLs with principals and actors; not on 3.16", konnectOnly, () => {
  const base = { product: "api", deploy: "konnect", caller: "employees", cred: "oidc", idp: "okta", record: "principals", plans: ["none"] };
  reset({ ...base, version: "3.16" });
  assert.ok(!visible("provision")); assert.ok(!visible("actor")); assert.match(opt("access", "claimacl").disabled, /3\.17/);
  reset({ ...base, version: "3.17" });
  assert.ok(visible("provision")); assert.ok(visible("actor")); assert.ok(!opt("access", "claimacl").disabled);
  reset({ ...base, version: "3.17", access: "claimacl", provision: "jit", actor: "client" });
  const y = X.genDeclarative(X.S, X.derive(X.S)).text;
  assert.match(y, /jit: \{ claims: \[name, email, groups, department\] \}, actors: \{ enabled: true, sources: \[\{ type: claim, claim: \[cid\] \}\] \}/);
  assert.match(y, /allow_when: \['has\(access_token\.claims\.groups\) && "orders-api-users" in access_token\.claims\.groups && actors != null && actors\.exists/);
  assert.doesNotMatch(y, /authenticated_groups_claim/);
  reset({ ...base, cred: "apikey", idp: null, version: "3.17" }); assert.match(opt("access", "claimacl").disabled, /API keys/);
});

test("agents acting for an employee: second principal, checked only by allow_when options", konnectOnly, () => {
  const base = { product: "ai", deploy: "konnect", version: "2.4", caller: "employees", target: "mcp", cred: "oidc", idp: "entra", record: "principals", provision: "jit", upstream: "none", plans: ["none"] };
  reset({ ...base, version: "2.3" }); assert.ok(!visible("actor"), "2.4 only");
  reset({ ...base, access: "meta", actor: "chain" });
  let d = X.derive(X.S);
  assert.match(X.genDeclarative(X.S, d).text, /actors: \{ enabled: true, sources: \[\{ type: act_chain \}\] \}/);
  assert.match(X.genApi(X.S, d).text, /# Agent principal[\s\S]*"name":"act\.sub"/);
  assert.ok(X.buildSeq(X.S, d).steps.some(s => /actor support-agent/.test(s.l)));
  assert.ok(!d.warns.some(w => /doesn't check the agent/.test(w)));
  reset({ ...base, access: "subcg", actor: "client" });
  d = X.derive(X.S); assert.ok(d.warns.some(w => /doesn't check the agent: any agent, even one never registered/.test(w)), "JIT creates principals for unknown agents too (lab)");
  reset({ ...base, access: "subcg", actor: "client", provision: "pipeline" }); assert.ok(X.derive(X.S).warns.some(w => /any agent the directory knows/.test(w)));
  reset({ ...base, access: "subcg", actor: "client" });
  // "none" is what earlier IDs mean
  assert.equal(X.scenarioPayload({ ...X.S, actor: "none" }), X.scenarioPayload({ ...X.S, actor: null }));
  assert.equal(X.parseScenarioId(X.scenarioId({ ...X.S, actor: null }, "1.12.0")).state.actor, "none");
  assert.equal(X.parseScenarioId(X.scenarioId(X.S)).state.actor, "client");
});

test("access rules: AI Gateway 2.4 models and MCP servers with principals; allow rule before the engine is on", konnectOnly, () => {
  const base = { product: "ai", deploy: "konnect", version: "2.4", caller: "agents", target: "mcp", cred: "cc", idp: "entra", record: "principals", provision: "pipeline", upstream: "none", plans: ["none"] };
  reset({ ...base, version: "2.3" }); assert.match(opt("access", "rules").disabled, /2\.4/);
  reset({ ...base, target: "a2a" }); assert.match(opt("access", "rules").disabled, /A2A/);
  reset({ ...base, record: "claims" }); assert.match(opt("access", "rules").disabled, /principals/);
  reset({ ...base, product: "api", version: "3.17" }); assert.equal(opt("access", "rules"), undefined);
  for (const [target, res] of [["mcp", /"type":"McpServer","name":"github-tools"/], ["models", /"type":"Model","model_id":"gpt-large"/]]) {
    reset({ ...base, target, upstream: target === "mcp" ? "none" : null, access: "rules" });
    const d = X.derive(X.S), cfg = { decl: X.genDeclarative(X.S, d), api: X.genApi(X.S, d), tf: X.genTf(X.S, d) };
    assert.match(cfg.decl.text, /access_policy_engine: \{ enabled: true \}/); assert.match(cfg.api.text, res); assert.match(cfg.api.text, /groups\/\$G\/membership/);
    assert.match(cfg.tf.text, /depends_on\s+= \[konnect_identity_acl\.users\]/);
    assert.ok(d.warns.some(w => /deny by default/.test(w)));
    assert.match(X.applyPlan(X.S, d, cfg, X.outputTabs(X.S, cfg))[0].note, /without an allow rule get 403/);
  }
  reset({ ...base, access: "rules", provision: "jit" });
  assert.ok(X.derive(X.S).warns.some(w => /First calls can be refused/.test(w)));
  assert.doesNotMatch(X.genApi(X.S, X.derive(X.S)).text, /\/membership/, "JIT fills the group from the claim");
});

test("business unit on Kong Gateway 3.17: a custom dimension replaces the reporting-only group", konnectOnly, () => {
  const base = { product: "api", deploy: "konnect", caller: "apps", cred: "apikey", record: "principals", access: "none", plans: ["none"], analytics: ["konnect", "bu"] };
  reset({ ...base, version: "3.16" }); assert.equal(X.derive(X.S).groups.length, 1);
  reset({ ...base, version: "3.17" });
  const d = X.derive(X.S); assert.equal(d.groups.length, 0);
  assert.match(X.genDeclarative(X.S, d).text, /name: business_unit, value: principal\.metadata\.bu/);
  reset({ ...base, version: "3.17", record: "consumers" }); assert.equal(X.derive(X.S).groups.length, 1, "Consumers carry no business unit");
});

test("the directory's vault is enabled once, before the trusted IdP (Konnect answers 403 otherwise)", konnectOnly, () => {
  const base = { product: "ai", deploy: "konnect", version: "2.4", caller: "employees", target: "mcp", cred: "oidc", idp: "keycloak", record: "principals", access: "rules", plans: ["none"], actor: "none" };
  for (const st of [{ provision: "jit", upstream: "none" }, { provision: "jit", upstream: "vault-user", provider: "custom-oauth" }, { provision: "pipeline", upstream: "vault-user", provider: "custom-oauth" }]) {
    reset({ ...base, ...st }); const t = X.genApi(X.S, X.derive(X.S)).text;
    assert.equal(t.split('{"vault_enabled":true}').length, 2, JSON.stringify(st));
    assert.ok(t.indexOf('{"vault_enabled":true}') < t.indexOf("/trusted-idps"), JSON.stringify(st));
  }
});

test("kongctl identity script: directory first, allow rule before the engine, API only for what kongctl lacks", konnectOnly, () => {
  const base = { product: "ai", deploy: "konnect", version: "2.4", caller: "agents", target: "mcp", cred: "cc", idp: "entra", record: "principals", access: "rules", provision: "jit", upstream: "none", plans: ["none"] };
  const kid = st => { reset({ ...base, ...st }); return X.genKongctlIdentity(X.S, X.derive(X.S)).text; };
  let t = kid({});
  assert.ok(t.indexOf("kongctl adopt identity directory") < t.indexOf("apply -f directory.yaml") && t.indexOf("apply -f directory.yaml") < t.indexOf("apply -f identity.yaml"));
  assert.match(t, /policies:\n  acls:/); assert.doesNotMatch(t, /curl/);
  t = kid({ provision: "pipeline", access: "meta" });
  assert.match(t, /_external/, "the directory isn't adopted when only principals are added"); assert.doesNotMatch(t, /adopt/);
  assert.match(t, /v1\/agents/, "Catalog agents have no kongctl resource");
  t = kid({ idp: "ki", provision: null, access: "meta", upstream: "vault-shared", provider: "github" });
  assert.ok(t.indexOf("apply -f auth-server.yaml --secret-output-dir") < t.indexOf("export KI_ISSUER") && t.indexOf("export KI_ISSUER") < t.indexOf("apply -f identity.yaml"));
  assert.match(t, /enrollment_url/);
  t = kid({ cred: "apikey", idp: null, provision: null, access: "meta" }); assert.match(t, /--secret-output-dir/);
  reset({ ...base }); const d = X.derive(X.S), cfg = { decl: X.genDeclarative(X.S, d), kid: X.genKongctlIdentity(X.S, d), api: X.genApi(X.S, d), tf: X.genTf(X.S, d) };
  assert.equal([...X.outputTabs(X.S, cfg)].join(), "decl,kid,api,tf");
  assert.equal(X.applyPlan(X.S, d, cfg, X.outputTabs(X.S, cfg))[0].items[0].role, "recommended");
});

test("Entra ID: the audience is the API's client ID (aud in v2.0 tokens), kong-gateway elsewhere", () => {
  for (const product of ["api", "ai", "ai1"]) for (const idp of ["entra", "okta"]) {
    reset({ product, deploy: "self", version: product === "ai" ? "2.4" : "3.17", caller: "apps", target: product === "api" ? null : "models", cred: "cc", idp, record: "claims", access: "none", plans: ["none"] });
    const d = X.derive(X.S); assert.match(X.genDeclarative(X.S, d).text, idp === "entra" ? /audience_required: \["<api app client_id>"\]/ : /audience_required: \[kong-gateway\]/, `${product} ${idp}`);
    assert.match(X.genTf(X.S, d).text, idp === "entra" ? /= \["<api app client_id>"\]/ : /= \["kong-gateway"\]/);
  }
});

test("the live blueprint works on incomplete answers: every prefix of every path, and every path with one answer missing", () => {
  const seen = new Set(), errs = new Map();
  const check = (s, what) => { const k = JSON.stringify(s); if (seen.has(k)) return; seen.add(k); try { X.derive(s); } catch (e) { errs.set(`${what}: ${e.message}`, k); } };
  for (const p of runtimeClasses(allPaths(X))) {
    const s = JSON.parse(BLANK);
    for (const k of X.ID_STEPS) { s[k] = p[k]; check(structuredClone(s), `up to ${k}`); check({ ...p, [k]: Array.isArray(p[k]) ? [] : null }, `without ${k}`); }
  }
  assert.ok(seen.size > 1000); assert.deepEqual([...errs].slice(0, 5), []);
});
