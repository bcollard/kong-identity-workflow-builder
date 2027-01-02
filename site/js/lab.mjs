/** @import { Answers } from "./types.d.ts" */
/* lab-validated combinations */
/** @param {Answers} s @returns {string | null} */
export function labMatch(s){ // core path (record, auth, access, plans) run end to end in the lab on 2026-10-09
  const same=(/** @type {string[]} */ a,/** @type {string[]} */ b)=>a.length===b.length&&a.every(x=>b.includes(x));
  const eq=(/** @type {Partial<Answers>} */ o)=>Object.entries(o).every(([k,v])=>Array.isArray(v)?same(v,/** @type {any} */(s)[k]):/** @type {any} */(s)[k]===v);
  if(eq({product:"ai",deploy:"konnect",caller:"employees",target:"models",cred:"oidc",idp:"keycloak",record:"claims",access:"subcg",plans:["llm"]})) return "AI-1";
  if(eq({product:"ai",deploy:"konnect",caller:"apps",target:"models",cred:"cc",idp:"ki",record:"principals",access:"subcg",plans:["llm"]})) return "AI-2";
  if(eq({product:"ai",deploy:"konnect",caller:"agents",target:"a2a",cred:"cc",idp:"ki",record:"principals",access:"subcg",plans:["none"]})) return "AI-3";
  if(eq({product:"api",deploy:"konnect",version:"3.16",caller:"apps",cred:"apikey",record:"principals",access:"subcg",plans:["tier-cg"]})||
     eq({product:"api",deploy:"konnect",version:"3.16",caller:"apps",cred:"apikey",record:"principals",access:"subcg",plans:["tier-cg","bu-cg"]})) return "API-1";
  if(eq({product:"api",deploy:"konnect",version:"3.16",caller:"employees",cred:"oidc",idp:"keycloak",record:"claims",access:"subcg",plans:["bu-cg"]})) return "API-2";
  return null;
}
