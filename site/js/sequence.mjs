/** @import { Answers, Blueprint, ContextChange, Lane, SeqStep, Sequence } from "./types.d.ts" */
import { IDP } from "./data.mjs";
import { aigw24, claimCel, hitIdentifier, llmUnit, oidcLike } from "./rules.mjs";
import { allowWhen } from "./derive.mjs";

/* ---------- sequence generation ---------- */
/** @type {(id: string, label: string, sub: string, kind: Lane["kind"]) => Lane} */
const L=(id,label,sub,kind)=>({id,label,sub,kind});
/** @param {Answers} s @param {Blueprint} d @returns {Sequence} */
function buildSeqPortal(s,d){
  const lanes=[L("c","Portal app",d.who.name,"actor"),L("dp","Dev Portal","registration","store")];
  if(s.cred==="cc") lanes.push(L("idp",d.idp.label,"DCR provider","idp"));
  lanes.push(L("ace","ace","Dev Portal access","plugin"));
  if(d.plans.includes("app-cond")) lanes.push(L("rla","rate-limiting-adv",d.co?"Consumer-scoped":"principal.id","plugin"));
  lanes.push(L("up",d.tgt.name,"upstream","upstream"));
  const /** @type {SeqStep[]} */ st=[];
  st.push({f:"c",t:"dp",l:`register app · request ${d.tgt.pkg}`,h:"A developer registers the application",p:"The portal creates a Kong Identity principal for it, with the same ID as the application."});
  st.push({f:"dp",t:"dp",l:"API owner approves the registration",h:"Approval",p:"Or auto_approve_registrations on the publication. The registration is the subscription: no sub-CG.",set:{decision:`registration: ${d.who.name} → ${d.tgt.pkg} approved`}});
  if(s.cred==="cc"){
    st.push({f:"dp",t:"idp",l:"DCR: create client",h:"Dynamic client registration",p:`The portal creates the OAuth client in ${d.idp.label}.`});
    st.push({f:"idp",t:"dp",l:"client_id + secret",h:"Client created",p:"The developer reads the credentials in the portal."});
    st.push({f:"c",t:"idp",l:"client_credentials",h:"Token request",p:"Standard OAuth flow against the IdP."});
    st.push({f:"idp",t:"c",l:"access token (JWT)",h:"Short-lived token",p:"",set:{claims:`iss: ${d.idp.issuer}\n${d.credClaim}: <client_id>`}});
  } else st.push({f:"dp",t:"c",l:"API key (generated in the portal)",h:"Key issued",p:"The key-auth application auth strategy issues the key."});
  st.push({f:"c",t:"ace",l:`GET /orders · ${s.cred==="cc"?"Bearer":"apikey"}`,h:"Call through the gateway",p:"ACE is linked to the whole control plane and authenticates with the API's application auth strategy."});
  st.push({f:"ace",t:"ace",l:"authenticate (application auth strategy)",h:"Application identified",p:"ACE resolves the application and its principal (cached).",set:{principal:`application ${d.who.name} (portal principal)`,consumer:d.co?`${d.who.name} (mapped Consumer)`:undefined}});
  st.push({f:"ace",t:"ace",l:`operation → ${d.tgt.pkg} · registration ✓`,h:"Access check",p:"A request outside the registered packages gets a 403. With match_policy if_present, routes without a published operation pass through untouched.",set:{decision:`ace: ${d.tgt.pkg} registered`}});
  let prev="ace";
  if(d.plans.includes("pkg")) st.push({f:"ace",t:"ace",l:"package rate limit",h:"API package plan",p:"Package limits apply across all its operations; operations can have tighter limits.",set:{decision:`ace: ${d.tgt.pkg} registered\npackage limit: within`}});
  if(d.plans.includes("app-cond")){ st.push({f:"ace",t:"rla",l:d.co?"Consumer-scoped limit":`condition principal.id == "<app id>"`,h:"Per-application plan",p:"Over the limit returns 429."}); prev="rla"; }
  st.push({f:prev,t:"up",l:"proxied",h:"Proxied",p:""});
  st.push({f:"up",t:"c",l:"200 OK",h:"Response",p:"Usage is attributed to the application.",set:d.an.length?{analytics:d.an.map(a=>`${a.tool}: ${a.dims}`).join("\n")}:undefined});
  st.forEach(x=>{if(x.set) for(const k of /** @type {(keyof ContextChange)[]} */(Object.keys(x.set))) if(x.set[k]===undefined) delete x.set[k]});
  return {lanes,steps:st,band:`KONG GATEWAY ${s.version||"3.16"} · CONTROL PLANE LINKED TO DEV PORTAL`};
}
/** @param {Answers} s @param {Blueprint} d @returns {Sequence} */
export function buildSeq(s,d){
  if(d.portal) return buildSeqPortal(s,d);
  const /** @type {Lane[]} */ lanes=[], /** @type {SeqStep[]} */ steps=[];
  const who=d.who, ai=d.aiAny, ver=s.version||"3.16";
  lanes.push(L("c",who.label,who.name,"actor"));
  const tokenFlow=oidcLike(s);
  if(tokenFlow) lanes.push(L("idp",d.idp.label,"OAuth server","idp"));
  if(d.pr) lanes.push(L("dir","KI directory","principals","store"));
  const authLabel=d.auth.plugin;
  lanes.push(L("auth",authLabel,d.ai?"AuthStrategy":d.auth.mode==="principals"?"principals mode":"plugin","plugin"));
  const mcpToolAcl = d.ai1 && s.target==="mcp" && (s.access==="subcg"||(s.access==="claimacl"&&!claimCel(s)));   // 1.x MCP: ai-mcp-proxy enforces default_acl itself
  if(s.access==="rules") lanes.push(L("ape","access-policy-eng","access rules","plugin"));
  else if(s.access&&s.access!=="none"&&!mcpToolAcl) lanes.push(L("acl","acl",s.access==="meta"||d.actor&&claimCel(s)?"allow_when":s.access==="claimacl"?"groups claim":"sub-CG","plugin"));
  const rl=[];
  if(d.plans.includes("llm")) rl.push(L("rla","ai-rate-limit-adv","token budget","plugin"));
  if(d.plans.includes("mcp-hits")) rl.push(L("rlh","rate-limiting-adv","MCP hits","plugin"));
  if(d.plans.includes("tier-cg")||d.plans.includes("tier-meta")) rl.push(L("rla","rate-limiting-adv","API plan","plugin"));
  if(d.plans.includes("bu-cg")||d.plans.includes("bu-meta")) rl.push(L("rl","rate-limiting","BU plan","plugin"));
  lanes.push(...rl);
  if(ai) lanes.push(s.target==="models"?L("px","ai-proxy-adv","model route","plugin"):s.target==="a2a"?L("px","ai-a2a-proxy","A2A","plugin"):L("px","ai-mcp-proxy","MCP","plugin"));
  if(ai&&s.target==="a2a") lanes.push(L("post","post-function","skill trim","plugin"));
  if(d.vault) lanes.push(L("tv","Token Vault","Kong Identity","store"));
  lanes.push(L("up",ai?(s.target==="models"?"LLM":s.target==="a2a"?"Remote agent":"MCP server"):d.tgt.name,"upstream","upstream"));
  const claimsTxt = ()=>{ const g=d.idp?d.idp.groups:"groups"; const cc=d.credClaim||"sub";
    const names=[...(d.cl||d.jit?d.groups.map(x=>x.name):[]),...(s.access==="claimacl"||(s.access==="rules"&&d.jit)?[`${d.tgt.name}-users`]:[])];
    const gl=d.cl||names.length?`\n${g}: [${names.join(", ")}]`:"";
    const al=d.actor?(d.actor.claim?`\n${d.actor.claim}: <${d.actor.name} client_id>`:`\nact: { sub: ${d.actor.name} }`):""; return `iss: ${d.idp?d.idp.issuer:""}\n${cc}: ${s.caller==="employees"?who.name:"<client_id>"}${gl}${al}`; };
  if(tokenFlow){
    if(s.caller==="employees") steps.push({f:"c",t:"idp",l:"sign in (auth code + PKCE)",h:`${who.label} signs in at ${d.idp.label}`,p:"Group membership and lifecycle stay with IAM."});
    else steps.push({f:"c",t:"idp",l:"client_credentials",h:"Exchange client ID and secret for a token",p:d.idp===IDP.ki?"Kong Identity client in the regional auth server.":`Client registered in ${d.idp.label}.`});
    steps.push({f:"idp",t:"c",l:"access token (JWT)",h:"Short-lived token",p:d.cl||claimCel(s)?"The token carries the groups the gateway needs.":d.jit?"The token proves who the caller is, and its claims fill the principal.":"The token proves who the caller is; groups come from elsewhere.",set:{claims:claimsTxt()}});
  } else if(d.pr) steps.push({f:"dir",t:"c",l:"API key (issued once)",h:"Key issued by Kong Identity",p:"Generated in the directory and shown once. Only a hash is stored."});
  else steps.push({f:"auth",t:"c",l:"API key (Consumer credential)",h:"Key stored on a Consumer",p:"Classic model: the key lives in the control plane config."});
  const target = ai?(s.target==="models"?"POST /v1/chat/completions":s.target==="a2a"?"GET …/agent-card.json":"POST /mcp (tools/call)"):"GET /orders";
  steps.push({f:"c",t:"auth",l:`${target}${tokenFlow?" · Bearer":" · apikey"}`,h:"Call through the gateway",p:d.ai?"On AI Gateway 2.x the AuthStrategy is the only way to authenticate a model, agent or MCP server.":d.ai1?"A plain auth plugin on the AI route, like any Kong Gateway route.":"The auth plugin runs first (highest priority)."});
  if(tokenFlow) steps.push({f:"auth",t:"auth",l:"verify signature (JWKS)",h:"Token verified",p:"Issuer, audience and expiry checked locally; JWKS cached."});
  if(d.cl) steps.push({f:"auth",t:"auth",l:`credential_claim → '${s.caller==="employees"?who.name:"<client_id>"}'`,h:"Virtual credential, no Consumer",p:"The claim becomes ctx.authenticated_credential. No Consumer lookup happens.",set:{credential:`{ id: "${s.caller==="employees"?who.name:"<client_id>"}" }  (virtual)`}});
  if(d.pr){
    steps.push({f:"auth",t:"dir",l:tokenFlow?"fetch principal (mTLS, cached)":"authenticate key (mTLS, cached)",h:"Principal lookup",p:d.idp===IDP.ki?"Linked by an auth_server_client identity (auth server + client_id).":d.jit?`Lookup by issuer + ${d.princClaim||"sub"}, with the claims in principals.jit. First call: no principal yet, so the trusted IdP provisions one (JIT) and maps the claims to metadata.`:tokenFlow?`Linked by an oidc identity: issuer + ${d.credClaim}.`:"Key hash checked in the directory."});
    steps.push({f:"dir",t:"auth",l:`principal ${who.name} + metadata`,h:"Identity and metadata",p:"Metadata drives groups, limits and conditions.",set:{principal:`${who.name}\nmetadata: ${JSON.stringify(d.meta)}`}});
    if(d.actor){
      steps.push({f:"auth",t:"dir",l:`fetch actor (${d.actor.id})`,h:"Which agent is calling?",p:"A second lookup in the same directory, with the same cache. "+(d.jit?"An agent the directory doesn't know gets a principal too, without approval.":"An agent the directory doesn't know gets 401.")});
      steps.push({f:"dir",t:"auth",l:`actor ${d.actor.name}`,h:"The agent, next to the employee",p:`The subject stays ${who.name}. Rules read the agent as actors, with its own metadata and groups.`,set:{principal:`${who.name}\nmetadata: ${JSON.stringify(d.meta)}\nactors: [${d.actor.name} { approved: true }]`}});
    }
  }
  if(d.co) steps.push({f:"auth",t:"auth",l:"Consumer matched",h:"Consumer entity",p:"Classic path: the Consumer must exist in this control plane.",set:{consumer:`${who.name} (Consumer)`}});
  if(d.groups.length) steps.push({f:"auth",t:"auth",l:`${d.groups.length} group(s) on the request`,h:"Groups attached",p:d.pr?"From metadata consumer_groups (names or UUIDs).":d.cl?"From the groups claim, matched by name to existing groups.":"From Consumer membership.",set:{groups:d.groups.map(g=>`${g.name}  (${g.kind} · ${g.owner})`).join("\n")}});
  let prev="auth";
  if(lanes.find(l=>l.id==="acl")){
    const why = s.access==="meta"?`allow_when: "${d.tgt.name}" in principal.metadata.subscriptions`:s.access==="claimacl"?(claimCel(s)?`allow_when: "${d.tgt.name}-users" in access_token.claims.${d.idp.groups}`:"allow: group from the token"):`allow [${d.tgt.sub}]`;
    steps.push({f:prev,t:"acl",l:`${why}${d.actor&&allowWhen(s,d)?" + approved agent":""} ✓`,h:"Subscription check",p:d.actor&&allowWhen(s,d)?"Both must pass: the employee's subscription and the agent's approval. Otherwise 403.":"A caller without the subscription gets a 403 here.",set:{decision:"acl: allowed"}}); prev="acl";
  }
  if(s.access==="rules"){
    steps.push({f:prev,t:"ape",l:`allow: group ${d.tgt.name}-users → ${d.tgt.name} ✓`,h:"Access rules",p:"The rules come from Konnect. No matching allow rule, or a matching deny: 403.",set:{decision:"access rules: allowed"}}); prev="ape";
  }
  for(const r of rl){
    if(r.sub==="MCP hits"){ steps.push({f:prev,t:r.id,l:`${hitIdentifier(s)} · 100 hits / min`,h:"Hit limit on the MCP path",p:"rate-limiting-advanced counts every MCP message on this route, per caller. Over the limit returns 429.",set:{decision:"rate-limiting-advanced: within limit"}}); prev=r.id; continue; }
    const txt = r.sub==="token budget"?(d.ai1?"CG ai-tier-standard · identifier credential":`tier rule · per ${llmUnit(s)} · 50 USD / month + 200k tokens / min`):r.sub==="API plan"?(d.plans.includes("tier-meta")?"limit = principal.metadata.rl_per_5s":"CG tier-bronze · 100 / 5 s"):(d.plans.includes("bu-meta")?"minute = principal.metadata.bu_rl_minute":"BU-CG · 200 / minute");
    steps.push({f:prev,t:r.id,l:txt,h:r.sub==="token budget"?"LLM token budget":r.sub==="API plan"?"API usage plan (API owner)":"BU-wide plan (org admin)",p:r.sub==="token budget"?(d.ai1?"ai-rate-limiting-advanced scoped to the tier group, one counter per credential (llm_providers mode).":"One global policy; its rules match tier groups, so a caller in several groups never conflicts. Cost comes from the prices on the target; prompt tokens are estimated before the call and corrected from the provider's usage after it."):"Over the limit returns 429.",set:{decision:(s.access==="rules"?"access rules: allowed\n":lanes.some(l=>l.id==="acl")?"acl: allowed\n":"")+r.label+": within limit"}}); prev=r.id;
  }
  steps.push({f:prev,t:ai?"px":"up",l:ai?"":"proxied",h:ai?"Gateway-side protocol handling":"Proxied",p:""});
  if(ai){
    if(s.target==="a2a"){
      steps.push({f:"px",t:"up",l:"GET /.well-known/agent-card.json",h:"Fetch the real card",p:"The upstream card advertises its internal URL and every skill."});
      steps.push({f:"up",t:"px",l:"card (internal url, 4 skills)",h:"Upstream card",p:""});
      steps.push({f:"px",t:"px",l:"rewrite url → gateway",h:"Native URL rewrite",p:"Follow-up calls come back through Kong."});
      steps.push({f:"px",t:"post",l:"skills ∩ jwt.allowed_skills",h:"Skill trimming",p:"Discovery governance only: A2A calls carry no skill id."});
      steps.push({f:"post",t:"c",l:"trimmed card",h:"The caller sees what it may use",p:""});
    } else {
      if(mcpToolAcl) steps.push({f:"px",t:"px",l:s.access==="claimacl"?`tool ACL from .${d.idp.groups} claim ✓`:`tool ACL allow [${d.tgt.sub}] ✓`,h:"Tool-level access",p:"ai-mcp-proxy filters tools/list and rejects tools/call for tools the caller may not use.",set:{decision:"tool ACL: allowed"}});
      if(d.vault){
        steps.push({f:"px",t:"tv",l:`RFC 8693 exchange (${d.vault.subject}) · provider ${d.vault.name}`,h:"Upstream credential request",p:`RFC 8693 exchange with Token Vault over mTLS, not with ${d.vault.label}. Token Vault identifies the caller from the ${d.vault.subject==="api_key"?"Kong Identity API key":"token's iss and sub"}. Cached up to 5 minutes.`});
        steps.push({f:"tv",t:"px",l:d.vault.mode==="user"?`${who.name}'s ${d.vault.label} token`:`shared ${d.vault.label} credential`,h:d.vault.mode==="user"?"The caller's own credential":"The directory's shared credential",p:d.vault.mode==="user"?`Stored at enrollment and refreshed by Token Vault. Until the caller enrolls, an enrollment URL comes back instead: switch the diagram to "First call (enrollment)".`:d.vault.auth==="static"?"Stored once by an admin.":"Enrolled once by an admin, refreshed by Token Vault.",set:{decision:`token vault: ${d.vault.name} credential released`}});
      }
      steps.push({f:"px",t:"up",l:s.target==="models"?"chat completion":"tools/call",h:"Upstream call",p:s.target==="models"?"Provider key injected by the gateway.":d.vault?`${d.vault.label} credential injected by the gateway.`:"Tool-level ACLs filter tools/list and tools/call."});
      steps.push({f:"up",t:"c",l:"200 OK",h:"Response",p:""});
    }
  } else steps.push({f:"up",t:"c",l:"200 OK",h:"Response",p:""});
  const lastSet = d.an.length?{analytics:d.an.map(a=>`${a.tool}: ${a.dims}`).join("\n")}:null;
  if(lastSet) steps[steps.length-1].set=Object.assign({},steps[steps.length-1].set||{},lastSet);
  steps[steps.length-1].p = steps[steps.length-1].p || "Usage is attributed without a Consumer when the record is claims or principals.";
  const band = d.ai?`KONG AI GATEWAY ${s.version||"2.2"} · ${d.tgt.kind.toUpperCase()} ${d.tgt.name}`:d.ai1?`KONG GATEWAY ${ver} + AI PLUGINS · ${d.tgt.kind.toUpperCase()} ROUTE ${d.tgt.name}`:`KONG GATEWAY ${ver} · SERVICE ${d.tgt.name}`;
  return {lanes,steps,band};
}

/** First-call view for "Token Vault · each caller's own account": the caller has no stored credential yet, so the gateway
 *  hands out an enrollment URL; the caller consents on the service once, then retries. null when the path has no enrollment. */
/** @type {(d: Blueprint) => boolean} */
export const hasEnrollView = d=>!!(d.vault&&d.vault.mode==="user");
/** @param {Answers} s @param {Blueprint} d @returns {Sequence} */
export function buildSeqEnroll(s,d){
  if(!hasEnrollView(d)) return null;
  const v=d.vault, who=d.who, human=s.caller==="employees";
  const signIn = v.protect;   // enrollment protection: the strategy's openid-connect login on /_vault/callback/initiate
  const elicit = aigw24(s);
  const lanes=[L("c",who.label,who.name,"actor"),L("gw","ai-mcp-proxy","MCP route","plugin"),L("vh","/_vault","callback handler","plugin"),
    L("tv","Token Vault","Kong Identity","store"),L("br","Browser",human?who.name:"app owner","actor")];
  if(signIn) lanes.push(L("idp",d.idp.label,"sign-in","idp"));
  lanes.push(L("svc",v.label,"OAuth consent","idp"));
  const /** @type {SeqStep[]} */ st=[];
  st.push({f:"c",t:"gw",l:`POST /mcp tools/list${s.cred==="apikey"?" · apikey":" · Bearer"}`,h:"First call to the MCP server",
    p:"The caller authenticates and passes the access checks exactly as in the steady state."});
  st.push({f:"gw",t:"tv",l:`RFC 8693 exchange → not enrolled`,h:`No ${v.label} credential for ${who.name} yet`,
    p:"The same exchange as on every call, over mTLS. Token Vault has nothing stored for this caller and provider.",set:{decision:`token vault: ${who.name} not enrolled`}});
  st.push({f:"gw",t:"c",l:"2 virtual Token Vault tools",h:"Gated session",p:"Until the caller enrolls, tools/list returns only token_vault_authenticate and token_vault_check_authentication_status."});
  st.push({f:"c",t:"gw",l:"tools/call token_vault_authenticate",h:"The client starts the authorization",p:"An agent calls it on its own: the tool description tells it to."});
  st.push(elicit
    ? {f:"gw",t:"c",l:"open this URL to enroll (MCP error -32042)",h:"The client asks the user to open the link",p:"-32042 is the MCP error code for \"URL elicitation required\" (spec 2025-11-25): the call can't finish until someone opens the URL. AI Gateway 2.4 sends it when the client declared URL mode at initialize; other clients get the URL in the tool result text. The URL points to the gateway's /_vault/callback/initiate and is valid 10 minutes."}
    : {f:"gw",t:"c",l:"enrollment URL (tool result text)",h:"The client shows the link",p:"The URL points to the gateway's /_vault/callback/initiate and is valid 10 minutes."});
  st.push({f:"c",t:"br",l:"open the enrollment URL",h:human?`${who.name} opens the link`:"The app owner opens the link",
    p:human?"In the browser.":"An app or agent can't consent itself: a person enrolls the account it will use, once per app or agent."});
  st.push({f:"br",t:"vh",l:"GET /_vault/callback/initiate",h:"Enrollment starts at the gateway",p:"Served by the token-vault-callback-handler policy."});
  if(signIn){
    st.push({f:"br",t:"idp",l:"sign in (redirected by the gateway)",h:`Sign in at ${d.idp.label}`,p:"Enrollment protection: the initiate route logs the user in with openid-connect (authorization code, the strategy's client_id)."});
    st.push({f:"idp",t:"vh",l:`code → session (${who.name})`,h:"Signed in at the gateway",p:"",set:{decision:`token vault: ${who.name} signed in at the gateway`}});
  }
  st.push({f:"vh",t:"tv",l:signIn?"resolve enrollment + signed-in user's token":"resolve enrollment",h:"Token Vault checks the link",
    p:signIn?"Kong Identity checks the signed-in user is the caller the link was issued to. Someone else signing in gets \"Enrollment failed\" and never reaches the consent screen.":"Kong Identity returns the provider's authorization URL for this enrollment."});
  st.push({f:"br",t:"svc",l:v.auth==="dcr"?"consent (client registered by DCR)":"consent (your OAuth app)",h:`Consent on ${v.label}'s own screen`,
    p:`The gateway redirects the browser to ${v.label}'s authorization URL and sets the OAuth state as a cookie. ${v.label} never sees your IdP token.`});
  st.push({f:"svc",t:"vh",l:"GET /_vault/callback (code, state)",h:"Back to the gateway",
    p:`The callback handler checks the state against the cookie, redeems the code at ${v.label}'s token endpoint and encrypts the token with the vault key.`});
  st.push({f:"vh",t:"tv",l:"store the sealed credential",h:"Enrolled",p:`Token Vault keeps ${who.name}'s ${v.label} token for this provider and refreshes it before it expires. The browser shows "Authorization complete".`,
    set:{decision:`token vault: ${v.label} token stored for ${who.name}`}});
  st.push(elicit
    ? {f:"gw",t:"c",l:"SSE: notifications/elicitation/complete",h:"The client learns it's done",p:"While the user is in the browser, the client keeps the session's SSE stream open; the gateway polls Token Vault, then sends elicitation/complete and tools/list_changed."}
    : {f:"c",t:"gw",l:"token_vault_check_authentication_status → complete",h:"The client checks",p:"Once the user confirms, the client calls the check tool; it answers \"Authorization complete\"."});
  st.push({f:"c",t:"gw",l:"re-initialize → real tools",h:"A new session with the real tools",
    p:`The gated session ends (404 on its next request) and the client starts a new one. From here every call follows the steady state: the exchange returns ${who.name}'s ${v.label} token.`});
  st.forEach(x=>{if(x.set) for(const k of /** @type {(keyof ContextChange)[]} */(Object.keys(x.set))) if(x.set[k]===undefined) delete x.set[k]});
  return {lanes,steps:st,band:`KONG AI GATEWAY ${s.version} · FIRST CALL`};
}
