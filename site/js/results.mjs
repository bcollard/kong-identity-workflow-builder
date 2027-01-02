/** @import { Answers, Outputs, RunResult, TabId } from "./types.d.ts" */
import { legacyPayload, scenarioPayload } from "./scenario-id.mjs";
import { config } from "./config.mjs";

/* ---------- end-to-end results ----------
   The server injects the recorded runs (e2e/results/*.json) keyed by scenario payload. A run counts for the page only
   while the generated files it applied are unchanged: each result stores outputHash() of the tabs it ran. */
/** @param {string} text */
export function outputHash(text){ // cyrb53: small, deterministic, same in the browser, the server and the runners
  let h1=0xdeadbeef, h2=0x41c6ce57;
  for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);h1=Math.imul(h1^c,2654435761);h2=Math.imul(h2^c,1597334677)}
  h1=Math.imul(h1^(h1>>>16),2246822507)^Math.imul(h2^(h2>>>13),3266489909);
  h2=Math.imul(h2^(h2>>>16),2246822507)^Math.imul(h1^(h1>>>13),3266489909);
  return (4294967296*(2097151&h2)+(h1>>>0)).toString(16).padStart(14,"0");
}
/** The recorded run for these answers, and whether it applied the files this version generates.
 *  @param {Answers} s @param {Outputs} cfg @returns {(RunResult & { current: boolean }) | null} */
export function e2eStatus(s,cfg){
  const r=config.results[scenarioPayload(s)]||config.results[legacyPayload(s)]; if(!r) return null;
  const current=/** @type {[TabId, string][]} */(Object.entries(r.hashes||{})).every(([tab,h])=>cfg[tab]&&outputHash(cfg[tab].text)===h);
  return {...r, current};
}
