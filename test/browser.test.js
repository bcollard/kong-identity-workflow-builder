// The served page in a real Chrome: modules load, the security policy allows them, and the main journeys work.
const test = require("node:test");
const assert = require("node:assert/strict");
const { ROOT, startServer } = require("./lib/server");
const { launch, newPage } = require("./lib/browser");

let browser, srv;
test.before(async () => { [browser, srv] = await Promise.all([launch(), startServer(ROOT)]); });
test.after(async () => { await browser?.close(); srv?.stop(); });
const LINK = "s/v1.13.0-1215332223010023X";   // agent, Entra ID, MCP server, Token Vault: two diagrams, four tabs
const visit = async (path = "", opts) => { const t = await newPage(browser, opts); await t.page.goto(srv.base + path); await t.page.locator("#stepper button").first().waitFor(); return t; };
const choose = (page, text) => page.locator("#question .opt").filter({ has: page.locator(".l", { hasText: text }) }).first().click();

test("click through to a result; the address bar holds the link; Resume and Start over", async () => {
  const { ctx, page, errors } = await visit();
  assert.equal(await page.locator("#result").isVisible(), false);
  for (const o of ["API Gateway", "Self-managed", "Kong Gateway 3.17", "Apps", "API keys", "Kong Consumers", "Subscription groups + ACL", "No plan"]) await choose(page, o);
  assert.match(await page.locator("#question .eyebrow").innerText(), /optional/i);
  assert.match(await page.locator("#code").innerText(), /_format_version/);
  await choose(page, "Prometheus + Grafana");
  assert.match(await page.locator("#code").innerText(), /prometheus/);
  assert.ok(page.url().endsWith("/s/" + await page.locator("#sid").innerText()));
  await page.goto(srv.base); await page.locator("#b-resume").click();
  assert.match(await page.locator("#code").innerText(), /prometheus/);
  await page.locator("#b-reset").click();
  assert.equal(page.url(), srv.base); assert.equal(await page.locator("#result").isVisible(), false);
  assert.deepEqual(errors, []); await ctx.close();
});

test("shared link: tabs, copy buttons, diagram controls and keyboard", async () => {
  const { ctx, page, errors } = await visit(LINK, { permissions: ["clipboard-read", "clipboard-write"] });
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  const seen = new Set();
  for (const t of ["decl", "kid", "api", "tf"]) {
    await page.locator(`[data-t=${t}]`).click(); const code = await page.locator("#code").textContent(); seen.add(code);
    await page.locator("#bcopy").click(); await page.locator("#bcopy", { hasText: "Copied" }).waitFor(); assert.equal(await clip(), code, t);
  }
  assert.equal(seen.size, 4, "four different tabs");
  await page.locator("#bshare").click(); await page.locator("#bshare", { hasText: "Link copied" }).waitFor(); assert.equal(await clip(), page.url());
  const at = () => page.locator("#sn").innerText(), [n] = (await at()).split(" / ").slice(1);
  await page.locator("#bprev").click(); assert.equal(await at(), `${n - 1} / ${n}`);
  await page.locator("h1").click(); await page.keyboard.press("ArrowLeft"); assert.equal(await at(), `${n - 2} / ${n}`);
  await page.locator("#bp").click(); assert.equal(await at(), `1 / ${n}`); assert.equal(await page.locator("#bp").innerText(), "Pause"); await page.locator("#bp").click();
  await page.locator("[data-view=enroll]").click(); assert.match(await page.locator("#diagram").textContent(), /MCP error -32042/);
  assert.deepEqual(errors, []); await ctx.close();
});

test("with motion allowed, the packet moves along the diagram", async () => {
  const { ctx, page, errors } = await visit(LINK, { reducedMotion: "no-preference" });
  await page.locator("#bprev").click();
  await page.waitForFunction(() => Number(document.getElementById("pk").getAttribute("cx")) > 0);
  assert.deepEqual(errors, []); await ctx.close();
});

test("Dev Portal apps with client credentials: the IdP question opens on its own", async () => {
  const { ctx, page, errors } = await visit();
  for (const o of ["API Gateway", "Konnect", "Kong Gateway 3.17", "Dev Portal apps", "OAuth client credentials"]) await choose(page, o);
  assert.match(await page.locator("#stepper [aria-current=step]").innerText(), /OAuth server/);
  assert.deepEqual(errors, []); await ctx.close();
});

test("a broken link explains itself; the example loads; consent is remembered", async () => {
  const { ctx, page, errors } = await visit("s/v1.0.0-nope");
  assert.match(await page.locator("#notice").innerText(), /Can't open/);
  await page.locator("#c-decline").click(); await page.locator("#b-sample").click();
  assert.ok(await page.locator("#result").isVisible());
  await page.reload(); await page.locator("#stepper button").first().waitFor();
  assert.equal(await page.locator("#consent").isVisible(), false);
  assert.match(await page.locator("#appver").innerText(), /^v9\.9\.9$/);
  assert.deepEqual(errors, []); await ctx.close();
});

test("phone width: no sideways scrolling", async () => {
  const { ctx, page, errors } = await visit(LINK, { viewport: { width: 390, height: 844 } });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "page wider than the screen");
  assert.deepEqual(errors, []); await ctx.close();
});
