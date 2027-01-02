// A real Chrome, driven by playwright-core (uses the installed Chrome: nothing is downloaded).
const { chromium } = require("playwright-core");
const launch = () => chromium.launch({ channel: process.env.IWB_CHROME_CHANNEL || "chrome" });
/** A page that never leaves localhost (fonts and analytics are blocked) and records every error. */
async function newPage(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 }, reducedMotion: "reduce", ...opts });
  await ctx.route(u => u.hostname !== "127.0.0.1", r => r.abort());
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", e => errors.push(`page error: ${e.message}`));
  page.on("console", m => { if (m.type() === "error" && !/ERR_FAILED/.test(m.text())) errors.push(`console: ${m.text()}`); });
  page.on("response", r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  return { ctx, page, errors };
}
module.exports = { launch, newPage };
