/** @import { Answers, Blueprint, Group, JitMapping, PrincipalMeta } from "./types.d.ts" */
import { CLIENT_CLAIM, IDP, VAULT, WHO } from "./data.mjs";
import { actorEligible, aigw24, bearerKeys, claimCel, d0issuer, gw316, gw317, isAI, isAI1, isAIany, jitEligible, oidcLike, vaultOn } from "./rules.mjs";

/* ---------- blueprint derivation ---------- */
/** @param {Answers} s @returns {Blueprint} */
function derivePortal(s){
  const who=WHO.portal, idp=IDP[s.idp], co=s.record==="consumers";
  /** @type {Blueprint["tgt"]} */
  const tgt={kind:"API package",name:"orders-api",pkg:"orders-partners",sub:null};
  const credClaim = s.cred==="cc" && idp ? idp.app : null;
  const warns=["ACE match_policy \"required\" rejects every request that matches no published operation with a 404. Start with \"if_present\".",
    "ACE runs after the other authentication plugins: any other auth plugin on the same routes needs config.anonymous.",
    "Each API linked to ACE can have at most 1,000 operations.",
    "The first request of an application waits on a Kong Identity principal lookup, then it is cached."];
  const notes=["The portal registration replaces subscription groups: no sub-CG, no ACL plugin."];
  if(gw316(s)) warns.push("Since Kong Gateway 3.16, routes default to protocols [https]: a plain-HTTP call gets 426 Upgrade Required. Serve the gateway over TLS, or set protocols: [http, https] on the routes that must accept HTTP.");
  if(s.cred==="cc") notes.push(`Each application becomes a client in ${idp?idp.label:"the IdP"} through DCR${idp?`; credential_claim ${credClaim} identifies it`:""}.`);
  if(co) notes.push("Mapping applications to Consumers keeps Consumer-scoped plugins, at the cost of one Consumer per application per control plane.");
  const an=[], A=s.analytics||[];
  if(A.includes("konnect")) an.push({tool:"Konnect Analytics",where:"Observability → Explorer · Dev Portal → Analytics",dims:"application, api_package, portal, status"});
  if(A.includes("prom")) an.push({tool:"Prometheus + Grafana",where:"prometheus plugin + http-log (custom_fields_by_lua: principal id) → Vector",dims:"service, route, status; application via the log pipeline"});
  if(A.includes("otel")) an.push({tool:"OpenTelemetry",where:"opentelemetry plugin → collector",dims:"kong.auth.principal.id / display_name on request counts"});
  return {ai:false,ai1:false,aiAny:false,portal:true,pr:false,cl:false,co,who,idp,tgt,credClaim,groups:[],meta:{},warns,notes,auth:{plugin:"ace",mode:"portal"},authStrategy:false,an,plans:s.plans||[]};
}
/** Extra principals fields: principal_claim when the lookup claim isn't sub, jit claims for automatic user provisioning, actors.
 *  @type {(d: Blueprint) => string} */
export const prExtraYaml = d=>(d.princClaim?`, principal_claim: [${d.princClaim}]`:"")+(d.jit?`, jit: { claims: [${d.jit.claims.join(", ")}] }`:"")
  +(d.actor?`, actors: { enabled: true, sources: [${d.actor.claim?`{ type: claim, claim: [${d.actor.claim}] }`:"{ type: act_chain }"}] }`:"");
/** @type {(d: Blueprint) => string} */
export const prExtraTf = d=>(d.princClaim?`, principal_claim = ["${d.princClaim}"]`:"")+(d.jit?`, jit = { claims = [${d.jit.claims.map(c=>`"${c}"`).join(", ")}] }`:"")
  +(d.actor?`, actors = { enabled = true, sources = [${d.actor.claim?`{ type = "claim", claim = ["${d.actor.claim}"] }`:`{ type = "act_chain" }`}] }`:"");
/** CEL for acl allow_when: the subscription (principal metadata or token claim), plus the approved agent when one acts for the user. */
const ACTOR_CEL = "actors != null && actors.exists(a, has(a.metadata.approved) && a.metadata.approved == true)";
/** @param {Answers} s @param {Pick<Blueprint, "idp" | "tgt" | "actor">} d @returns {string | null} */
export function allowWhen(s,d){
  const g=d.idp?d.idp.groups:"groups";
  const sub = s.access==="meta"?`principal.metadata.subscriptions != null && "${d.tgt.name}" in principal.metadata.subscriptions`
    :claimCel(s)?`has(access_token.claims.${g}) && "${d.tgt.name}-users" in access_token.claims.${g}`:null;
  return sub&&d.actor?`${sub} && ${ACTOR_CEL}`:sub;
}
/** @type {(x: string) => string} */
export const tfStr = x=>`"${x.replace(/"/g,'\\"')}"`;
/** @param {Answers} s @returns {Blueprint} */
export function derive(s){
  if(s.caller==="portal") return derivePortal(s);
  const ai=isAI(s), ai1=isAI1(s), aiAny=ai||ai1, pr=s.record==="principals", cl=s.record==="claims", co=s.record==="consumers";
  const who=WHO[s.caller]||WHO.apps, idp=IDP[s.idp];
  const tgt=aiAny?(s.target==="models"?{kind:"model",name:"gpt-large",sub:"ai-sub-gpt-large"}:s.target==="a2a"?{kind:"agent",name:"kongair",sub:"a2a-sub-kongair"}:{kind:"MCP server",name:"github-tools",sub:"mcp-sub-github"}):{kind:"API",name:"orders-api",sub:"sub-orders-api"};
  const vp = ai&&vaultOn(s)&&VAULT[s.provider] ? VAULT[s.provider] : null;
  if(vp && s.target==="mcp"){ tgt.name=`${vp.slug}-tools`; tgt.sub=`mcp-sub-${vp.slug}`; }
  // Token Vault: provider named after the service; the caller's token (or Kong Identity API key) is the subject token
  /** @type {Blueprint["vault"]} */
  const vault = vp ? {mode:s.upstream==="vault-user"?"user":"shared", prov:s.provider, tpl:vp.tpl, auth:vp.auth, label:vp.label,
    /* enrollment protection needs the person signing in to be the caller: employees only, an app or agent can't sign in */
    protect:s.upstream==="vault-user"&&s.caller==="employees"&&s.cred==="oidc", name:`${vp.slug}${vp.auth==="static"?"-key":""}`, subject:s.cred==="apikey"?"api_key":"access_token"} : null;
  const credClaim = cl||pr ? (idp?(s.caller==="employees"?idp.user:idp.app):null) : null;
  const /** @type {Group[]} */ groups=[], /** @type {PrincipalMeta} */ meta={}, /** @type {string[]} */ warns=[], /** @type {string[]} */ notes=[];
  const memb = pr?"principal metadata consumer_groups":cl?`${idp?idp.groups:"groups"} claim`:"Consumer membership";
  if(s.access==="subcg") groups.push({name:tgt.sub,kind:"sub",owner:aiAny?"AI team":"Security team",carries:ai?`${tgt.kind} access.acls.allow`:ai1?`acl allow on the ${tgt.kind} route`:"acl allow on the service",memb});
  if(s.access==="meta") meta.subscriptions=[tgt.name];
  const plans=s.plans||[];
  if(plans.includes("tier-cg")) groups.push({name:"tier-bronze",kind:"tier",owner:"API owner",carries:"rate-limiting-advanced 100 / 5 s",memb});
  if(plans.includes("tier-meta")) meta.rl_per_5s=100;
  if(plans.includes("bu-cg")) groups.push({name:`bu-${who.bu}`,kind:"tier",owner:"Org admin",carries:"rate-limiting 200 / minute",memb});
  if(plans.includes("bu-meta")) meta.bu_rl_minute=200;
  if(plans.includes("llm")) groups.push({name:"ai-tier-standard",kind:"tier",owner:"AI team",carries:ai1?"ai-rate-limiting-advanced (identifier: credential)":"rule in the global ai-rate-limiting-advanced",memb});
  const buDim = (s.analytics||[]).includes("bu");
  // Kong Gateway 3.17: BU as a custom Konnect dimension, no group needed, when metadata or an employee's token carries it
  const cc = pr&&jitEligible(s)&&s.provision==="jit"&&s.caller!=="employees";   // JIT from a client credentials token: no department claim
  const buExpr = buDim&&gw317(s)&&s.analytics.includes("konnect") ? (pr&&!cc?"principal.metadata.bu":cl&&s.caller==="employees"?"access_token.claims.department":null) : null;
  if(buDim && !buExpr && !groups.some(g=>g.name.startsWith("bu-")) && (s.analytics.includes("konnect")||ai)) groups.push({name:`bu-${who.bu}`,kind:"bu",owner:ai?"AI team":"Org admin",carries:"nothing: lets analytics group by BU",memb});
  if(pr){ if(!cc) meta.bu=who.bu; if(groups.length) meta.consumer_groups=groups.map(g=>g.name); }
  // OIDC principal lookups key on principal_claim (default sub): the oidc identity must use the same claim
  // JIT for apps and agents: Konnect refuses claims that name the client (azp, appid, client_id…) as identifier, so they key on sub (oid in Entra ID)
  const princClaim = cc ? (s.idp==="entra"?"oid":null) : pr && s.cred!=="apikey" && idp && s.idp!=="ki" && credClaim && credClaim!=="sub" ? credClaim : null;
  // Automatic user provisioning (JIT): the trusted IdP creates the caller's principal on the first call
  const jit = jitEligible(s) && s.provision==="jit" ? (()=>{
    const emp=s.caller==="employees", /** @type {NonNullable<JitMapping["metadata"]>} */ metadata=emp?{bu:"department"}:{};   // client credentials tokens carry no name, email or department
    if(meta.consumer_groups) metadata.consumer_groups=idp.groups;
    if(meta.subscriptions) metadata.subscriptions=idp.groups;
    const mapping=Object.assign(princClaim?{identifier:princClaim}:{}, emp?{display_name:"name",email:"email"}:{display_name:CLIENT_CLAIM[s.idp]}, {groups:idp.groups}, Object.keys(metadata).length?{metadata}:{});
    return {emp, mapping, claims:[...new Set([...(emp?["name","email"]:[CLIENT_CLAIM[s.idp]]),idp.groups,...Object.values(metadata)])]};
  })() : null;
  // The agent behind the employee: a second principal, looked up from a client claim or the act chain
  const actor = actorEligible(s) && s.actor && s.actor!=="none" ? {name:"support-agent", claim:s.actor==="client"?CLIENT_CLAIM[s.idp]:null, id:s.actor==="client"?CLIENT_CLAIM[s.idp]:"act.sub"} : null;
  // auth
  let auth;
  if(s.cred==="apikey") auth = pr?{plugin:"key-auth",mode:"principals"}:{plugin:"key-auth",mode:"consumers"};
  else auth = {plugin:"openid-connect",mode:s.record};
  const authStrategy = ai;
  // warnings
  if(ai && oidcLike(s)) warns.push("One openid-connect auth strategy per model, agent or MCP server. Several issuers: list them on that strategy (issuers_allowed + extra_jwks_uris) and map callers on a claim unique across issuers, or give the other issuer its own model.");
  if(!ai && gw316(s)) warns.push("Since Kong Gateway 3.16, routes default to protocols [https]: a plain-HTTP call gets 426 Upgrade Required. Serve the gateway over TLS, or set protocols: [http, https] on the routes that must accept HTTP.");
  if(ai && s.deploy==="self") warns.push("AI Gateway 2.x routes default to protocols [https], and deck ai sync sets none: a plain-HTTP call gets 426 Upgrade Required. Serve the gateway over TLS.");
  if(isAIany(s) && s.caller==="employees" && s.target==="models"){
    if(s.cred==="apikey"&&bearerKeys(s)) notes.push("Coding agents send the key in their own header. Claude Code uses x-api-key (ANTHROPIC_API_KEY); Codex, GitHub Copilot and Cursor send Authorization: Bearer <key>. key_names lists both headers, and header_auth_schemes: [Bearer] (AI Gateway 2.4) strips the scheme. A value without the scheme, like x-api-key, is read as is.");
    else if(s.cred==="apikey") notes.push(`Coding agents send the key in their own header. Claude Code uses x-api-key (ANTHROPIC_API_KEY), so key_names lists it. key-auth reads the header value as is, so tools that send Authorization: Bearer <key> (Codex, GitHub Copilot, Cursor) don't match: give them OIDC tokens, or a custom header if the tool has that setting. AI Gateway 2.4 adds header_auth_schemes, which strips the Bearer scheme.`);
    else notes.push("Claude Code: an apiKeyHelper script can print a short-lived token from your IdP, sent as Authorization: Bearer. Set CLAUDE_CODE_API_KEY_HELPER_TTL_MS below the token lifetime, and clear ANTHROPIC_API_KEY and ANTHROPIC_AUTH_TOKEN: when set, Claude Code doesn't call the helper.");
  }
  if(plans.some(p=>!["none","pkg"].includes(p))) notes.push(`Rate-limit counters use strategy: local, so each data plane node counts on its own: with N nodes a caller can reach N × the limit. With several nodes, set strategy: redis and a shared Redis${s.deploy==="konnect"?" (cluster doesn't work on Konnect data planes, which run in hybrid mode)":" (cluster needs a traditional, database-backed deployment)"}.`);
  if(ai && (plans.includes("llm")||(s.analytics||[]).includes("cost"))) notes.push("Costs and cost budgets use the prices on each model target (input_cost, output_cost, plus cache_read_cost and cache_write_cost if the provider discounts cached tokens), in USD per million tokens. A target without prices counts as free.");
  if(vault){
    notes.push(`Token Vault releases the ${vault.label} credential to the AI Gateway only (mTLS); the caller and its agent never see it.`);
    if(vault.mode==="user") notes.push(aigw24(s)
      ? "A caller who hasn't enrolled sees only the virtual token_vault_authenticate and token_vault_check_authentication_status tools. token_vault_authenticate returns the enrollment URL (valid 10 minutes): as an MCP URL elicitation (-32042) when the client declared URL mode at initialize (AI Gateway 2.4), otherwise in the tool result text. After enrollment the gated session ends (404) and the client re-initializes to get the real tools."
      : "A caller who hasn't enrolled sees only the virtual token_vault_authenticate and token_vault_check_authentication_status tools; token_vault_authenticate returns the enrollment URL (valid 10 minutes) in its result text. After enrollment the gated session ends (404) and the client re-initializes to get the real tools.");
    if(vault.mode==="user"&&vault.auth!=="static") notes.push(`The enrollment runs through the gateway's /_vault routes: register https://<gateway>/_vault/callback as the redirect URI of ${vault.auth==="dcr"?"the client Token Vault registers (DCR does it)":`your ${vault.label} OAuth app`}${vault.protect?`, and https://<gateway>/_vault/callback/initiate on the public ${d0issuer(s)?IDP[s.idp].label:"IdP"} client in the strategy's client_id (the enrollment sign-in)`:""}.`);
    if(vault.auth!=="static") notes.push(`The RFC 8693 exchange runs between the AI Gateway and Token Vault only. ${vault.label} never receives your IdP token: ${vault.mode==="user"?"each caller":"an admin"} authorizes ${vault.auth==="dcr"?"the client Token Vault registered (DCR)":"your OAuth app"} once on ${vault.label}'s consent screen; the gateway's /_vault/callback redeems the authorization code, encrypts the token with the vault key and stores it in Token Vault, which then refreshes the token before it expires (provider refresh_buffer_seconds).`);
    if(vault.subject==="access_token") warns.push(`Token Vault only accepts tokens from a trusted IdP on the directory with vault_access_enabled: true. Its issuer_url must match the token's iss exactly (${d0issuer(s)}).`);
    warns.push("Keep the vault private key on the data planes only (vault reference in the token-vault datastore). Konnect keeps the public key and can't decrypt stored credentials. Generated config never contains the key.");
    if(vault.protect) notes.push("Enrollment protection (token_vault on the openid-connect auth strategy) makes callers sign in before they authorize an upstream account, so an enrollment link can't store someone else's credential.");
    if(vault.mode==="user" && s.caller!=="employees") warns.push(`Anyone who opens the enrollment link can complete it, and ${who.name} then uses the account that person authorized. Enrollment protection can't help: it only accepts the caller itself, and an ${s.caller==="agents"?"agent":"app"} can't sign in. Send the link to one owner over a private channel (it lasts 10 minutes), or use one shared account that an admin enrolls.`);
    else if(vault.mode==="user" && s.cred==="apikey") warns.push("Enrollment protection needs an openid-connect auth strategy: with API keys, anyone holding an enrollment link can complete it.");
  }
  if(ai && s.target==="mcp" && s.access==="meta") notes.push("On a passthrough-listener MCP server, a server-level allow_when gates the tools, not the MCP connection itself.");
  if(ai && claimCel(s)){
    notes.push(`${tgt.kind==="model"?"Model":tgt.kind==="agent"?"Agent":"MCP server"} access.acls.allow_when on access_token.claims needs AI Gateway runtime 2.4${s.deploy==="konnect"?" (min_runtime_version: \"2.4\")":""}. Group membership stays in ${idp?idp.label:"the IdP"}: add callers to the ${tgt.name}-users group there.`);
    if(s.idp==="adfs") warns.push("AD FS sends a single group as a string, not a list: the allow_when \"in\" test then fails and the caller gets 403. Send groups as a list, or test the string with ==.");
  }
  if(!ai && claimCel(s)){
    notes.push(`ACL allow_when on access_token.claims needs Kong Gateway 3.17. Group membership stays in ${idp?idp.label:"the IdP"}: add callers to the ${tgt.name}-users group there.`);
    if(s.idp==="adfs") warns.push("AD FS sends a single group as a string, not a list: the allow_when \"in\" test then fails and the caller gets 403. Send groups as a list, or test the string with ==.");
  }
  if(pr && claimCel(s)) notes.push("One request carries both identities. openid-connect verifies the token, looks up the principal (sending the JIT claims, if any), then attaches groups; the ACL runs after it. So one allow_when can combine both, e.g. access_token.claims for the group and principal.metadata.bu for the business unit. Claims are as fresh as the token; the principal can be up to one cache period old.");
  if(s.access==="rules"){
    warns.push("Turning on access_policy_engine makes the gateway deny by default: every principal without an allow rule gets 403 on all its models and MCP servers, not only this one. Create the allow rules first. To undo it, set access_policy_engine.enabled to false; the rules are kept.");
    if(jit) warns.push("First calls can be refused: in lab runs, some callers in the right group got 403 on the call that created their principal, and kept getting it until the gateway refreshed its cached principal (about 4 minutes with ttl_secs: 300, so longer with the default 600). Create principals and their group membership ahead when a first call must work.");
    notes.push(`Access rules belong to the Konnect organization and are enforced on each AI Gateway that turns the engine on. A deny always wins over an allow. Rules can target a group, one user or agent, or everyone; ${s.target==="mcp"?"a rule on an MCP server can list the tools it allows, and matches those tool names on every server":"a model rule matches the name the client sends (the alias if the model has one) and accepts wildcards (gpt-*)"}.`);
    notes.push("A new organization-wide rule applies within about 30 seconds. A rule on a group or a principal, and a membership change, apply when the cached principal expires (directory ttl_secs, 10 minutes by default).");
    notes.push("Access rules, access.acls and the ACL policy are evaluated independently: a refusal from any of them rejects the request.");
  }
  if(actor){
    notes.push(`The employee is the subject and ${actor.name} the actor: ${actor.claim?`the strategy reads the agent's OAuth client from ${actor.claim}`:"the strategy reads the agents from act.sub, outermost first"} and looks it up in the same directory. Create each agent's principal first: ${jit?"with provisioning on the first call, Konnect also creates a principal for an agent it doesn't know, as a user without metadata, and the kind can't change later":"an agent the directory doesn't know gets 401 (error_on_miss)"}. An actor never brings its own Consumer Groups.`);
    if(allowWhen(s,{idp,tgt,actor})) notes.push(`The ACL needs both: the employee's subscription and an agent with approved: true in its metadata. So an employee calling without a registered agent gets 403.${actor.claim?"":" Tokens without an act claim have no actor."}`);
    else warns.push(`This access option doesn't check the agent: ${jit?"any agent, even one never registered (the first call creates its principal),":"any agent the directory knows"} gets what the employee has. To require an approved one, ${s.access==="rules"?"write a Cedar access rule that tests the actors":`pick an allow_when option (principal metadata or groups claim) and add: ${ACTOR_CEL}`}.`);
  }
  if(ai && s.access==="meta") notes.push(`${tgt.kind==="model"?"Model":tgt.kind==="agent"?"Agent":"MCP server"} access.acls.allow_when needs kongctl 1.23+ (AI Gateway runtime ${s.target==="mcp"?"2.3":"2.2"}+). One rule type per ACL: allow_when replaces allow.`);
  // Missing or unknown token. The converter drops the anonymous fallback on a model with one auth strategy and never adds one to
  // an MCP server, so the auth plugin answers 401 (lab-verified on 2.3.2, Konnect). Agents keep the fallback: their ACL answers.
  if(ai) warns.push(s.target==="models"
      ? "AI Gateway answers 401 for a missing or unknown token on a model: with one auth strategy there is no anonymous fallback, so the auth plugin rejects the call itself."
    : s.target==="mcp"
      ? "AI Gateway answers 401 for a missing or unknown token on an MCP server: MCP servers get no anonymous fallback, so the auth plugin rejects the call itself."
    : s.access==="subcg"&&aigw24(s)
      ? `AI Gateway 2.4 answers 401 for a missing or unknown token on an agent: the anonymous fallback has no groups, and the 2.4 ACL answers 401 for it (2.3 and earlier answered 403).${cl?" A valid token with none of the gateway's groups gets 401 too: consumer_groups_optional is false, so it falls back to anonymous.":""}`
    : s.access==="subcg"||s.access==="meta"||s.access==="claimacl"
      ? "AI Gateway answers 403 (not 401) for a missing or unknown token on an agent: the anonymous fallback hits the ACL first."
      : "AI Gateway answers 401 for a missing or unknown token on an agent: the anonymous fallback ends in a request-termination (no ACL to answer 403).");
  if(ai&&co&&oidcLike(s)) notes.push("A valid token whose claim matches no AI Consumer is rejected like a missing token (consumer_optional: false): add the AI Consumer before the caller's first request.");
  if(cl&&groups.length&&s.access!=="subcg") notes.push("Token groups are optional (consumer_groups_optional: true): callers with no known group still get through; plans and BU attribution apply to group members only.");
  if(!ai && auth.plugin==="openid-connect") warns.push("Kong Gateway 3.16 and later reject the config if openid-connect has ssl_verify: false. Keep it true and set cache_tokens_salt for decK.");
  if(ai1 && oidcLike(s)) notes.push("Plain openid-connect accepts several issuers on one route (issuers_allowed + extra_jwks_uris).");
  if(ai1 && plans.includes("llm")) warns.push("ai-rate-limiting-advanced policy mode has no credential matcher on 3.15 to 3.17: per-caller budgets without Consumers use the deprecated llm_providers mode with identifier: credential.");
  if(ai1 && s.target==="a2a") notes.push("ai-a2a-proxy needs Kong Gateway 3.14+ and is generally available.");
  if(s.idp==="entra") notes.push("Register the gateway as an API in Entra ID (app registration, access token version 2) and put its client ID in audience_required: v2.0 tokens carry it as aud, whatever the Application ID URI. "+(s.caller==="employees"?"Assign users or groups to its app roles to fill the roles claim.":"Assign its app roles to the calling app (an admin consents) to fill the roles claim."+(jit?" azp is a client ID, so JIT principals show a GUID as display name.":"")));
  if(s.idp==="entra" && cl) warns.push("Entra ID groups are object IDs. Use app roles (roles claim) and name the groups after the roles.");
  if(pr) warns.push("Principals are cached on the data plane (10 min by default): metadata changes are not instant.");
  if(pr && (aigw24(s)||gw317(s))) notes.push((ai?"AI Gateway 2.4":"Kong Gateway 3.17")+" refreshes a cached principal in the background during the last quarter of its TTL and keeps serving it while Kong Identity is briefly unreachable. Data plane nodes can also share the cache through Redis (principals_cache on key-auth and openid-connect).");
  if(pr && groups.length && s.access!=="meta" && !jit) warns.push("Two teams write the same metadata key (consumer_groups). Run membership changes through one provisioning pipeline.");
  if(s.cred==="apikey" && s.caller==="employees") warns.push("Personal API keys don't follow joiners/leavers. Rotate them and set expires_at.");
  if(co) notes.push("Consumers are created per control plane. With several control planes, every Consumer and its credentials is duplicated.");
  if(plans.includes("tier-cg") && plans.includes("bu-cg")) notes.push("The API plan (rate-limiting-advanced) and the BU plan (rate-limiting) are different plugins, so both apply.");
  if(cl && groups.length) notes.push(`Group membership is managed in ${idp?idp.label:"the IdP"}: Kong only defines the groups and their plugins.`);
  // analytics plan
  const an=[];
  const A=s.analytics||[];
  if(A.includes("konnect")) an.push({tool:"Konnect Analytics",where:"Observability → Explorer, or /v2/api-requests",dims:[pr?"principal":cl?"oidc_credential":"consumer", ...(groups.length?["consumer group"]:[]), ...(buExpr?["analytics.business_unit"]:[]), ...(aiAny?["model","provider","tokens"]:["route","status"])].join(", ")});
  if(A.includes("cost")) an.push({tool:"AI Cost Management (Beta)",where:"Applications → AI Cost Management · global pre-function for ai-cost-* tags",dims:`subject ${pr?"principal/<uuid>":cl?"oidc/<"+credClaim+">":"consumer/<uuid>"}, tags${buDim?" incl. bu":""}`});
  if(A.includes("agentan")) an.push({tool:"Agent analytics",where:"Konnect Analytics · ai-a2a-proxy log_statistics (on by default)",dims:"method, task, context, error, principal"});
  if(A.includes("prom")) an.push({tool:"Prometheus + Grafana",where:ai?"prometheus policy (AI metrics) + http-log → Vector → Prometheus for identity labels":ai1?"prometheus plugin (ai_metrics: true) + http-log → Vector for identity labels":"prometheus plugin + http-log (custom_fields_by_lua) → Vector log_to_metric",dims:aiAny?"model, provider, tokens; caller and BU via the log pipeline":"service, route, status; caller and BU via the log pipeline"});
  if(A.includes("otel")) an.push({tool:"OpenTelemetry",where:"opentelemetry plugin/policy → collector",dims:!ai&&pr&&gw316(s)?`kong.auth.principal.display_name on request counts${ai1?", gen_ai.* metrics":""}`:aiAny?"gen_ai.* metrics, traces":"traces, request metrics"});
  if(buExpr) notes.push(`The analytics-dimensions plugin (Kong Gateway 3.17, global only) sends ${buExpr} as analytics.business_unit: filter and group by it in Konnect Explorer. No BU group needed; data starts when the plugin is on.`);
  else if(buDim && pr && !groups.some(g=>g.kind==="bu"||g.name.startsWith("bu-"))) notes.push(aigw24(s)
    ? "AI Gateway 2.4 sends principal.metadata (bu included) with each analytics record, but Konnect Explorer can't group by it yet: keep a BU group or a log label to report by BU."
    : "Principal metadata isn't an analytics dimension: keep a BU group or a log label to report by BU.");
  if(princClaim) notes.push(`The principal lookup reads principal_claim (default sub), so the strategy sets principal_claim: [${princClaim}] to match the oidc identity on ${princClaim}.`);
  if(jit){
    const jm=jit.mapping.metadata||{}, mk=Object.keys(jm);
    notes.push(`Automatic user provisioning (JIT): no principal to create per ${jit.emp?"employee":"caller"}. On ${who.name}'s first call the lookup finds no principal, and the trusted IdP (jit_provisioning_enabled, "Automatic user provisioning" in Konnect) creates one keyed on ${jit.mapping.identifier||"sub"}. principals.jit.claims sends ${jit.claims.join(", ")} with the lookup; ${jit.emp?`the trusted IdP mapping ("Set metadata") turns them into the display name, an email identity and metadata (${mk.join(", ")})`:`the trusted IdP mapping turns them into the display name (${jit.mapping.display_name}, the client), groups${mk.length?` and metadata (${mk.join(", ")})`:""}. Konnect refuses ${jit.mapping.display_name==="cid"?"client_id and similar claims":jit.mapping.display_name} as the identifier, hence ${jit.mapping.identifier||"sub"}`}. On later calls Kong Identity rewrites the mapped keys and keeps the others.`);
    if(jm.consumer_groups||jm.subscriptions) notes.push(`The ${idp.groups} claim fills ${/** @type {const} */(["consumer_groups","subscriptions"]).filter(k=>jm[k]).join(" and ")}: name the ${idp.label} groups after ${jm.consumer_groups?`the Consumer Groups (${groups.map(g=>g.name).join(", ")})`:""}${jm.consumer_groups&&jm.subscriptions?" and ":""}${jm.subscriptions?`the ${tgt.kind}s (${tgt.name})`:""}. ${jit.emp?"department fills bu: a missing claim leaves the key unset.":"A client credentials token carries this claim only if the IdP is set up for it (app roles in Entra ID)."}`);
    notes.push(`The mapping also puts the principal in Kong Identity groups named after its ${idp.groups} claim (created if missing, 100 per token). They are not Consumer Groups: plans and subscription ACLs use metadata.consumer_groups. Kong Identity groups show in analytics (principal.groups) and in CEL as {id, type} entries, so an allow_when on one needs its UUID: principal.groups.exists(g, g.id == "<group id>").`);
    notes.push("IdP changes reach the gateway when its cached principal expires: the directory's ttl_secs (600 s by default, 300 s minimum). A group added in the IdP opens access up to that long after the next token.");
    if(!vault) notes.push("Trusted IdPs live under Token Vault: the directory needs vault_enabled: true even without a Token Vault provider (Konnect answers 403 \"Token vault is not enabled for this directory\" otherwise). Keep vault_access_enabled off on the trusted IdP.");
    notes.push("With provisioning off, a caller without a principal gets 401 (principals.error_on_miss, default true). Without principals.enabled there is no principal at all: the caller is only a credential (the credential_claim value).");
    warns.push("A directory has one trusted IdP per issuer, with one identifier claim. If employees and apps from the same issuer are both provisioned on the first call, key both on the same claim"+(s.idp==="entra"?" (oid works for both)":" (sub works for both)")+".");
    if(!jit.emp) warns.push(`Konnect creates JIT principals as users, and the kind can't be changed later: ${who.name} shows up under Users, not ${s.caller==="agents"?"Agents, and access rules written for agents don't match it":"as an app"}. Create its principal ahead if that matters.`);
  }
  return {ai,ai1,aiAny,pr,cl,co,who,idp,tgt,credClaim,groups,meta,warns,notes,auth,authStrategy,an,plans,vault,princClaim,jit,actor,buExpr};
}
