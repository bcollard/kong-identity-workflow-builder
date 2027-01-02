/** @import { Answers, Codes, ParsedId, StepId } from "./types.d.ts" */
import { S, blankAnswers } from "./state.mjs";
import { actorEligible, isAI, jitEligible, provisionDefault } from "./rules.mjs";
import { complete, prune } from "./wizard.mjs";
import { config } from "./config.mjs";

/* ---------- scenario IDs ----------
   An ID names one complete set of answers and the app version that minted it: v<semver>-<format><payload><check>.
   The payload encodes the answers with permanent codes, so any later version can decode it. Same answers, same payload.
   CODES and ID_STEPS are append-only: never reorder, reuse or delete an entry (a retired option keeps its code). */
const ID_FORMAT = "1";     // format 1: one char per single-choice step, two chars (10-bit mask) per multi-choice step
/** @type {StepId[]} */
export const ID_STEPS = ["product","deploy","version","caller","target","cred","idp","record","access","plans","analytics","upstream","provider","provision","actor"];
const ID_BASE_STEPS = 11;   // steps of the first layout: later steps are omitted from the payload while they're unanswered
/** @type {Codes} */
export const CODES = {
  product:["api","ai","ai1"], deploy:["konnect","self"], version:["3.16","3.15","2.3","2.2","2.4","3.17"],
  caller:["employees","apps","agents","portal"], target:["models","a2a","mcp"], cred:["oidc","cc","apikey"],
  idp:["okta","entra","keycloak","adfs","ki"], record:["claims","principals","consumers","portalapp"],
  access:["none","subcg","meta","claimacl","portal","rules"],
  plans:["none","tier-cg","tier-meta","bu-cg","bu-meta","llm","pkg","app-cond","mcp-hits"],
  analytics:["konnect","bu","cost","agentan","prom","otel"],
  upstream:["none","vault-user","vault-shared"], provider:["github","slack","atlassian-rovo","google","datadog","custom-oauth","static_secret"],
  provision:["jit","pipeline"], actor:["none","client","chain"]};
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford base32
/** @type {Set<StepId>} */
export const MULTI_STEPS = new Set(["plans","analytics"]);
/** @type {(str: string) => string} */
const idCheck = str => B32[[...str].reduce((a,c,i)=>(a*31+c.charCodeAt(0)*(i+1))%32,7)];
/** @param {Answers} s */
export function scenarioPayload(s){
  const codes = /** @type {Record<StepId, string[]>} */(CODES);
  // The answers that IDs without these steps decode to (legacyState) are encoded as absent: their payload stays
  if(jitEligible(s) && s.provision===provisionDefault(s)) s={...s, provision:null};
  if(s.actor==="none") s={...s, actor:null};
  let out = ID_FORMAT;
  for(const k of ID_STEPS){
    if(MULTI_STEPS.has(k)){
      let m = 0; for(const v of /** @type {string[]} */(s[k])||[]){ const i = codes[k].indexOf(v); if(i<0||i>9) throw new Error(`no code for ${k}=${v}`); m |= 1<<i; }
      out += B32[m>>5] + B32[m&31];
    } else {
      const v = /** @type {string} */(s[k]); const i = v==null ? -1 : codes[k].indexOf(v);
      if(v!=null&&(i<0||i>30)) throw new Error(`no code for ${k}=${v}`);
      out += B32[i+1];
    }
  }
  // Steps added after the first layout are single-choice and dropped while unanswered (trailing "0"),
  // so answers that don't use them keep the payload they always had.
  const base = 1 + ID_STEPS.slice(0,ID_BASE_STEPS).reduce((n,k)=>n+(MULTI_STEPS.has(k)?2:1),0);
  while(out.length>base && out.endsWith("0")) out = out.slice(0,-1);
  return out;
}
/** Answers saved before a step existed: AI Gateway 2.x had no version step until v1.8.0 and generated 2.2 config.
 *  @param {Answers} st */
export function legacyState(st){ if(st.product==="ai" && st.version==null) st.version="2.2";
  if(st.provision==null && jitEligible(st)) st.provision=provisionDefault(st);   // before the step covered these answers, they always generated this
  if(st.actor==null && actorEligible(st)) st.actor="none";
  return st; }
/** Payload an earlier version minted for the same answers (AI Gateway 2.2 IDs had no version).
 *  @type {(s: Answers) => string | null} */
export const legacyPayload = s => isAI(s)&&s.version==="2.2" ? scenarioPayload({...s,version:null}) : null;
/** @param {Answers} s */
export function scenarioId(s, version=config.version){ const body = `v${version}-${scenarioPayload(s)}`; return body + idCheck(body); }
/** Decode an ID. Returns {version, state} or {error}. Unknown codes (from a newer version) are reported, not guessed.
 *  @param {string} id @returns {ParsedId} */
export function parseScenarioId(id){
  const m = /^v([0-9a-z.+]+)-([0-9a-z]+)$/i.exec(String(id||"").trim()); // versions are plain semver (or "dev"), no "-"
  if(!m) return {error:"Not a scenario ID."};
  const version = m[1].toLowerCase(), rest = m[2].toUpperCase().replace(/[IL]/g,"1").replace(/O/g,"0"), payload = rest.slice(0,-1);
  if(idCheck(`v${version}-${payload}`) !== rest.slice(-1)) return {error:"This ID has a typo (check character mismatch)."};
  if(payload[0] !== ID_FORMAT) return {version, error:`ID format ${payload[0]} is newer than this app understands.`};
  /** @type {any} */ const state = {}; /** @type {string[]} */ const unknown = []; let p = 1;
  const num = (/** @type {string} */ c) => { const n = B32.indexOf(c); if(n<0) throw 0; return n; };
  try{
    for(const [i,k] of ID_STEPS.entries()){
      if(i>=ID_BASE_STEPS && p>=payload.length){ state[k] = null; continue; }   // later step, unanswered
      if(MULTI_STEPS.has(k)){
        const mask = num(payload[p])*32 + num(payload[p+1]); p += 2; state[k] = [];
        for(let i=0;i<10;i++) if(mask&(1<<i)){ if(CODES[k][i]) state[k].push(CODES[k][i]); else unknown.push(`${k}#${i}`); }
      } else {
        const n = num(payload[p]); p += 1;
        state[k] = n===0 ? null : CODES[k][n-1] ?? null;
        if(n>0 && !CODES[k][n-1]) unknown.push(`${k}#${n-1}`);
      }
    }
  }catch(e){ return {version, error:"This ID is truncated or malformed."}; }
  if(p !== payload.length) return {version, error:"This ID is truncated or malformed."};
  legacyState(state);
  return {version, state, unknown};
}
/** Apply a decoded state to the live wizard. Reports what this version can't reproduce.
 *  @param {string} id @returns {{ ok: boolean, version?: string, message: string, dropped?: StepId[], unknown?: string[] }} */
export function openScenario(id){
  const r = parseScenarioId(id);
  if(r.error) return {ok:false, version:r.version, message:r.error};
  Object.assign(S, blankAnswers(), r.state);
  const before = JSON.stringify(S); prune(); const after = JSON.stringify(S);
  const dropped = ID_STEPS.filter(k => JSON.stringify(JSON.parse(before)[k]) !== JSON.stringify(S[k]));
  const ok = !r.unknown.length && before === after && complete();
  return {ok, version:r.version, dropped, unknown:r.unknown,
    message: ok ? (r.version===config.version ? "" : `Shared from v${r.version}, opened with v${config.version}.`)
      : `This scenario was shared from v${r.version} and isn't fully supported by v${config.version}`
        + (r.unknown.length ? ` (unknown options: ${r.unknown.join(", ")})` : "")
        + (dropped.length ? ` (answers no longer valid: ${dropped.join(", ")})` : "") + (complete() ? "." : ". Pick the missing answers to continue.")};
}
