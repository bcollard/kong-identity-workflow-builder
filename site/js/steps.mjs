/** @import { Step } from "./types.d.ts" */
import { CLIENT_CLAIM, IDP, VAULT } from "./data.mjs";
import { actorEligible, aigw24, aigwAtLeast, gw316, gw317, isAI, isAI1, isAIany, jitEligible, llmUnit, oidcLike, vaultOn } from "./rules.mjs";

/* ---------- wizard definition ---------- */
/** @type {Step[]} */
export const STEPS = [
 {id:"product",title:"Product",ask:"Which gateway receives the calls?",options:s=>[
   {v:"api",label:"API Gateway",s:"REST/gRPC APIs on Kong Gateway 3.15 to 3.17",ex:"services · routes · plugins"},
   {v:"ai",label:"AI Gateway 2.x",tag:"rec",tagText:"Recommended",s:"LLMs, A2A agents and MCP servers with the AI Gateway entity model (2.2 to 2.4)",ex:"models · agents · auth strategies · policies"},
   {v:"ai1",label:"AI Gateway 1.x",s:"Kong Gateway 3.15 to 3.17 with AI plugins on services and routes",ex:"ai-proxy-advanced · ai-a2a-proxy · ai-mcp-proxy"}]},
 {id:"deploy",title:"Control plane",ask:"Where is the control plane?",help:s=>"<b>Kong Identity principals</b> are stored in a Konnect directory and looked up by Konnect-connected data planes only. A self-managed control plane can still validate Kong Identity tokens as a plain OIDC issuer.",options:s=>[
   {v:"konnect",label:"Konnect",s:"Hybrid or dedicated cloud data planes",tag:"rec",tagText:"Recommended"},
   {v:"self",label:"Self-managed",s:isAI(s)?"AI Gateway entities applied with deck ai sync or the AI Manager UI":"Kong Gateway with its own control plane (decK, Admin API, KIC)"}]},
 {id:"version",title:"Gateway version",ask:"Which version runs the data planes?",help:s=>isAI(s)?"2.4 lets model and agent ACLs read token claims (<b>access_token.claims</b> in CEL), reads API keys sent as <b>Authorization: Bearer</b>, adds organization-wide <b>access rules</b> and resolves the agent behind a user (<b>actors</b>). 2.3 adds <b>Token Vault</b> upstream credentials and CEL <b>allow_when</b> ACLs on MCP servers. Token Vault is Konnect only. 2.2 is the stable release (6 months of support); the others are rolling releases, supported for a month or until the next one.":"3.17 adds <b>automatic user provisioning</b> (JIT), token claims in ACLs (<b>access_token.claims</b>), the agent behind a user (<b>actors</b>) and custom Konnect Analytics dimensions. 3.16 adds ACL <b>allow_when</b>, plugin <b>expressions</b> (limits read from principal metadata), <b>principal</b> rate-limit identifiers and OpenTelemetry principal attributes. Principals themselves need 3.15.",options:s=>isAI(s)?[
   {v:"2.4",label:"AI Gateway 2.4",s:"Access rules, token-claim ACLs, agents acting for a user, Bearer API keys",tag:"rec",tagText:"Recommended"},
   {v:"2.3",label:"AI Gateway 2.3",s:"Token Vault for MCP upstreams, JIT principals, allow_when on MCP servers",why:"Rolling release, support ended on 2026-12-04. Use 2.4, or 2.2 (stable)."},
   {v:"2.2",label:"AI Gateway 2.2",s:"Stable release, supported until 2027-03-30. Auth strategies, principals, CEL ACLs on models and agents"}]:[
   {v:"3.17",label:"Kong Gateway 3.17",s:"JIT principals, ACLs on token claims, agents acting for a user, custom analytics dimensions",tag:"rec",tagText:"Recommended"},
   {v:"3.16",label:"Kong Gateway 3.16",s:"Principals with metadata-driven ACLs and limits"},
   {v:"3.15",label:"Kong Gateway 3.15",s:"Principals for authentication and attribution; groups still carry ACLs and limits"}]},
 {id:"caller",title:"Who calls",ask:"Who authenticates to the gateway?",options:s=>[
   {v:"employees",label:"Employees",s:"Humans with a corporate account",ex:"IDE, chat UI, internal portal"},
   {v:"apps",label:"Apps",s:"Services and scripts with their own credentials",ex:"back-office jobs, partner apps"},
   {v:"agents",label:"Agents",s:"AI agents acting as themselves",ex:"A2A clients, autonomous workers"},
   {v:"portal",label:"Dev Portal apps",s:"Applications that partner or external developers register in a Konnect Dev Portal",ex:"self-service, approval, API packages",
     disabled:isAIany(s)?"Dev Portal applications on AI routes aren't covered by the builder yet.":s.deploy==="self"?"Needs a Konnect Dev Portal.":null}]},
 {id:"target",title:"Target",ask:"What do they call on the AI Gateway?",visible:isAIany,options:s=>[
   {v:"models",label:"LLM models",s:"Chat, embeddings, Responses",ex:"Model → ai-proxy-advanced"},
   {v:"a2a",label:"A2A agents",s:"Remote agents behind the gateway",ex:"Agent → ai-a2a-proxy"},
   {v:"mcp",label:"MCP servers",s:"Tools exposed over MCP",ex:"MCP server → ai-mcp-proxy"}]},
 {id:"cred",title:"Credential",ask:"How do they prove who they are?",options:s=>{
   if(s.caller==="portal") return [
     {v:"cc",label:"OAuth client credentials (DCR)",s:"The portal registers each application as a client in your IdP (dynamic client registration).",ex:"Kong Identity · Okta · Entra ID · Auth0 · Curity",tag:"rec",tagText:"Recommended"},
     {v:"apikey",label:"Portal-issued API keys",s:"Key-auth application auth strategy: developers generate keys in the portal.",ex:"strategy_type: key_auth"}];
   if(s.caller==="employees") return [
     {v:"oidc",label:"OIDC login",s:"Interactive sign-in at the corporate IdP (authorization code, device code)",ex:"Okta · Entra ID · Keycloak · AD FS",tag:"rec",tagText:"Recommended"},
     {v:"apikey",label:"API keys",s:"A personal key per employee",ex:"key-auth",why:"Shared secrets for humans don't follow leavers or MFA. Use only for tooling that can't do OAuth."}];
   return [
     {v:"cc",label:"OAuth client credentials",s:"A client ID and secret exchanged for a short-lived JWT",ex:"Kong Identity · Okta · Entra ID · Keycloak · AD FS",tag:"rec",tagText:"Recommended"},
     {v:"apikey",label:"API keys",s:"A long-lived key sent on every call",ex:"key-auth",why:s.caller==="agents"?"Agents should use short-lived tokens. Keep keys for legacy clients.":null}];
 }},
 {id:"idp",title:"OAuth server",ask:"Which server issues the tokens?",visible:oidcLike,help:s=>s.idp?IDP[s.idp].note:"Pick the issuer. The builder adapts claims, group mapping and principal lookup to it.",options:s=>Object.entries(IDP).map(([k,d])=>({v:k,label:d.label,s:d.ex,ex:d.issuer,
   disabled:(k==="ki"&&s.caller==="employees")?"Kong Identity issues machine tokens. Interactive employee sign-in isn't generally available, so federate employees from your corporate IdP."
     :(s.caller==="portal"&&(k==="keycloak"||k==="adfs"))?"Not a built-in Dev Portal DCR provider. Use the HTTP DCR bridge.":null}))},
 {id:"record",title:"Identity record",ask:"Where does Kong find the caller's identity and groups?",help:s=>`This choice decides whether Consumer Groups are still required. <b>Token claims</b> keep everything in the IdP. <b>Kong Identity principals</b> add a central record with metadata, independent of the issuer.${s.deploy==="konnect"&&(aigwAtLeast(s,3)||gw317(s))&&oidcLike(s)&&s.idp!=="ki"?" Both can work together: Konnect can create and update the principal from the token claims (JIT)"+(aigw24(s)||gw317(s)?", and ACLs can read the claims and the principal on the same request":"")+".":""} <b>Consumers</b> are the classic per-control-plane entities.`,options:s=>{
   const k=s.deploy==="konnect", key=s.cred==="apikey";
   if(s.caller==="portal") return [
     {v:"portalapp",label:"Portal application",s:"The portal creates a Kong Identity principal per application (principal ID = application ID). Credentials stay with the auth strategy.",tag:"rec",tagText:"Recommended"},
     {v:"consumers",label:"Mapped to a Consumer",s:"Map the application to an existing Consumer to reuse Consumer-scoped plugins.",tag:"legacy",tagText:"Classic"}];
   const recPrinc = k && (s.caller!=="employees" || key);
   return [
   {v:"claims",label:"Token claims only",s:`Virtual credential from ${s.idp?"<code>"+(s.caller==="employees"?IDP[s.idp].user:IDP[s.idp].app)+"</code>":"a claim"}, groups from <code>${s.idp?IDP[s.idp].groups:"groups"}</code>. Nothing stored in Kong.`,
     disabled:key?"API keys carry no claims. Pick principals or Consumers.":null,tag:(!recPrinc&&!key)?"rec":null,tagText:"Recommended"},
   {v:"principals",label:"Kong Identity principals",s:key?"Keys generated and hashed in the Konnect directory, metadata on each principal.":(s.idp==="ki"?"Each Kong Identity client is linked to a principal (auth_server_client identity).":`Principal looked up by issuer + claim (oidc identity), metadata on each principal${jitEligible({...s,record:"principals"})?", created ahead or from the token on the first call":""}.`),
     disabled:k?null:"Principals need a Konnect control plane and data planes.",tag:recPrinc?"rec":null,tagText:"Recommended"},
   {v:"consumers",label:isAI(s)?"AI Consumers":"Kong Consumers",s:"One entity per caller in the control plane, with credentials or a mapped claim.",tag:"legacy",tagText:"Classic"}];
 }},
 {id:"access",title:"Access control",ask:"How do you decide what each caller may use?",help:s=>s.caller==="portal"?"Subscriptions are portal registrations, approved by the <b>API owner</b> or a portal admin and enforced by the ACE plugin.":`Subscriptions are owned by the <b>${isAI(s)?"AI team (models, providers, agents)":"security team"}</b>. The options show whether they need subscription groups (sub-CGs).`,options:s=>{
   const ai=isAI(s), ai1=isAI1(s), pr=s.record==="principals", cl=s.record==="claims";
   if(s.caller==="portal") return [
     {v:"portal",label:"Approved in the portal (ACE)",s:"Developers request an API or API package. The API owner approves, or the publication auto-approves. The registration is the subscription.",tag:"nocg",tagText:"No CG"}];
   const subSrc = pr?"principal metadata consumer_groups":cl?`the ${IDP[s.idp]?.groups||"groups"} claim`:"Consumer membership";
   return [
   {v:"none",label:"Any authenticated caller",s:"No per-resource subscription.",tag:"nocg",tagText:"No CG"},
   {v:"subcg",label:"Subscription groups + ACL",s:`One sub-CG per ${(ai||ai1)?(s.target==="models"?"model":s.target==="a2a"?"agent":"MCP server"):"API"}. Membership from ${subSrc}.`,tag:"cg",tagText:"sub-CG"},
   {v:"meta",label:"Principal metadata + ACL allow_when",s:"<code>allow_when: '\"orders-api\" in principal.metadata.subscriptions'</code>",tag:"nocg",tagText:"No CG",
     disabled:!pr?"Needs Kong Identity principals.":ai?(s.target==="mcp"&&!aigwAtLeast(s,3)?"MCP server ACLs accept allow_when from AI Gateway 2.3.":null):!gw316(s)?"ACL allow_when needs Kong Gateway 3.16.":null},
   {v:"claimacl",label:"Groups claim + ACL",s:(ai||ai1)&&s.target==="mcp"&&!pr?"MCP tool ACLs read a token claim directly (acl_attribute_type: oauth_access_token).":ai?`${s.target==="models"?"Model":"Agent"} access.acls.allow_when reads the ${IDP[s.idp]?.groups||"groups"} claim (access_token.claims), no Consumer Groups.`:pr?`ACL allow_when reads the ${IDP[s.idp]?.groups||"groups"} claim (access_token.claims), no Consumer Groups.`:"ACL matches group names from the token (authenticated_groups_claim), no Consumer Groups.",tag:"nocg",tagText:"No CG",
     disabled:pr?(!oidcLike(s)?"API keys carry no claims.":!(aigw24(s)||gw317(s))?`With principals, ACLs read token claims from ${ai?"AI Gateway 2.4":"Kong Gateway 3.17"} (access_token.claims in allow_when).`:null)
       :!cl?"Needs a token: pick token claims or principals as the identity record."
       :(ai&&s.target==="mcp"&&!aigwAtLeast(s,3))?"MCP tool ACLs on a token claim need AI Gateway 2.3: openid-connect hands the claims to ai-mcp-proxy from 2.3. On 2.2 they match nothing and deny every call."
       :(ai1&&s.target==="mcp"&&!gw316(s))?"MCP tool ACLs on a token claim need Kong Gateway 3.16: openid-connect hands the claims to ai-mcp-proxy from 3.16. On 3.15 they match nothing and deny every call."
       :(ai&&s.target!=="mcp"&&!aigw24(s))?"Model and agent ACLs read token claims from AI Gateway 2.4 (access_token.claims in allow_when). On 2.2 and 2.3, use subscription groups.":null},
   ...(ai?[{v:"rules",label:"Access rules (organization-wide)",s:"Allow and deny rules on models and MCP servers, written once in Konnect for Kong Identity groups, users or agents. Enforced by the Access Policy Engine on each AI Gateway that turns it on.",tag:"nocg",tagText:"No CG",
     disabled:s.deploy!=="konnect"?"Needs Konnect.":!aigw24(s)?"Access rules need AI Gateway 2.4.":s.target==="a2a"?"The Access Policy Engine doesn't evaluate A2A agents.":!pr?"Needs Kong Identity principals.":null,
     why:"Once on, every principal without an allow rule gets 403, on all models and MCP servers of that gateway."}]:[])];
 }},
 {id:"provision",title:"Principal provisioning",ask:"How does each caller get a principal?",visible:jitEligible,help:s=>"A principal must exist before the gateway can match it: a caller without one gets 401 (<code>principals.error_on_miss</code>). <b>Automatic user provisioning</b> (AI Gateway 2.3+, Kong Gateway 3.17) lets the trusted IdP in Konnect create it on the first call from the token claims. A pipeline gives you full control but has to run before the first call."+(s.caller==="employees"?"":" Konnect creates JIT principals as <b>users</b>, and the kind can't change later: create apps and agents ahead to record what they are."),options:s=>[
   {v:"jit",label:"Created on first call",s:`Automatic user provisioning: the trusted IdP creates the principal from the ${IDP[s.idp]?.label||"IdP"} token. Metadata, Consumer Groups and Kong Identity groups come from its claims and follow IdP changes.`,ex:"principals.jit + trusted IdP jit.mapping",tag:s.caller==="employees"?"rec":null,tagText:"Recommended",
     why:s.caller==="employees"?null:`The principal is recorded as a user, not as ${s.caller==="agents"?"an agent":"an app"}.`},
   {v:"pipeline",label:"Provisioned ahead by your pipeline",s:"Your identity pipeline creates each principal (oidc identity + metadata) through the Konnect API, kongctl or Terraform, and removes leavers.",ex:"konnect_identity_principal",tag:s.caller==="employees"?null:"rec",tagText:"Recommended"}]},
 {id:"actor",title:"Agent in between",ask:"Does an AI agent call with the employee's token?",visible:actorEligible,help:s=>"The employee stays the subject: groups, plans and usage are theirs. <b>principals.actors</b> adds a second lookup, so the gateway also knows which agent makes the call. Without it, an agent acting for a user looks like the user.",options:s=>[
   {v:"none",label:"No, or no need to tell",s:"Only the employee is identified."},
   {v:"client",label:"Yes · agent's OAuth client",s:`The agent signs the employee in with its own client: the <code>${CLIENT_CLAIM[s.idp]||"azp"}</code> claim names it.`,ex:"principals.actors · claim"},
   {v:"chain",label:"Yes · delegation chain",s:"The token comes from a token exchange (RFC 8693) and lists the agents in its <code>act</code> claim. Check that your IdP emits it.",ex:"principals.actors · act_chain"}]},
 {id:"upstream",title:"Upstream auth",ask:"How does the gateway authenticate to the MCP server's upstream?",visible:s=>isAI(s)&&s.target==="mcp",help:s=>"<b>Token Vault</b> (Kong Identity) stores upstream credentials for GitHub, Slack and other services. The AI Gateway exchanges the caller's token with Token Vault (RFC 8693) for the matching credential and injects it: the caller and its agent never hold it. The upstream service only sees standard OAuth (consent once, then refresh), so it needs no token exchange support.",options:s=>{
   const why=!aigwAtLeast(s,3)?"Token Vault needs AI Gateway 2.3 or later.":s.deploy!=="konnect"?"Token Vault is Konnect only.":(s.cred==="apikey"&&s.record!=="principals")?"Token Vault exchanges an IdP token or a Kong Identity API key. Consumer keys can't be exchanged: pick principals.":null;
   return [
   {v:"none",label:"No upstream credential",s:"The gateway forwards the call as is. The MCP server is open to the gateway or handles its own auth."},
   {v:"vault-user",label:"Token Vault · each caller's own account",s:"Per-user OAuth: each caller enrolls once on the service's consent screen, then the gateway uses their own token. The service sees who is calling.",tag:s.caller==="employees"?"rec":null,tagText:"Recommended",disabled:why,
     why:s.caller!=="employees"?"Someone completes the OAuth consent once for each app or agent, with no check on who opens the link.":null},
   {v:"vault-shared",label:"Token Vault · one shared account",s:"An admin enrolls one OAuth account or stores one API key. Every authorized caller uses it.",disabled:why}];
 }},
 {id:"provider",title:"Upstream service",ask:"Which service does the MCP server call?",visible:s=>isAI(s)&&s.target==="mcp"&&vaultOn(s),help:s=>"Each service is a Token Vault provider built from a template. One provider per MCP server.",options:s=>Object.entries(VAULT).map(([k,v])=>({v:k,label:v.label,
   s:v.auth==="client"?"OAuth app you register in the service (client ID and secret).":v.auth==="dcr"?"No OAuth app to register: Token Vault registers itself (DCR) on first use.":v.auth==="custom"?"Any OAuth authorization-code service: client ID, secret and endpoints.":"A pre-issued API key or token, stored once for the whole directory.",
   ex:`template_name: ${v.tpl}`,
   disabled:(v.auth==="static"&&s.upstream==="vault-user")?"A stored API key is a shared credential: pick \"one shared account\".":null}))},
 {id:"plans",title:"Usage plans",multi:true,ask:"Which usage plans apply? Pick several if they stack.",help:s=>isAIany(s)?"LLM token budgets are owned by the <b>AI team</b>.":"Per-API plans are owned by the <b>API owner</b>, BU-wide plans by the <b>org admin</b>. They use different plugins, so both apply to one caller.",options:s=>{
   const ai=isAI(s), ai1=isAI1(s), pr=s.record==="principals";
   if(ai1) return [
     {v:"none",label:"No plan",s:"Only access control."},
     {v:"llm",label:"LLM token budget per tier",s:"ai-rate-limiting-advanced on each tier-CG with identifier: credential. Policy mode has no credential matcher on 3.15 to 3.17, so this uses the deprecated llm_providers mode.",tag:"cg",tagText:"tier-CG",
      disabled:s.target!=="models"?"Token budgets apply to LLM routes. Use rate-limiting-advanced on agent or MCP routes.":null},
     {v:"mcp-hits",label:"Hit limit on the MCP path",s:"rate-limiting-advanced per caller on the MCP route. It counts every MCP message (initialize, tools/list, notifications, tools/call), so size the limit for whole sessions.",tag:"nocg",tagText:"No CG",
      disabled:s.target!=="mcp"?"MCP servers only.":null}];
   if(s.caller==="portal") return [
     {v:"none",label:"No plan",s:"Only portal access control."},
     {v:"pkg",label:"API package rate limits",s:"Set on the package and per operation in Catalog. ACE enforces them, cumulatively across the package.",tag:"nocg",tagText:"No CG"},
     {v:"app-cond",label:"Per-application plan",s:s.record==="consumers"?"rate-limiting-advanced scoped to the mapped Consumer.":"rate-limiting-advanced with condition principal.id == the application ID.",tag:"nocg",tagText:"No CG"}];
   if(ai) return [
     {v:"none",label:"No plan",s:"Only access control."},
     {v:"llm",label:"LLM token budget per tier",s:`Global ai-rate-limiting-advanced, rules per tier-CG, per caller (${llmUnit(s)==="principal"?"principal: shared by all its credentials":"credential"}): a monthly cost budget (calendar window, prices on the targets) and a per-minute token cap.`,tag:"cg",tagText:"tier-CG",
      disabled:s.target!=="models"?"AI rate limiting isn't available on agents or MCP servers (2.2 and 2.3).":null},
     {v:"mcp-hits",label:"Hit limit on the MCP path",s:"rate-limiting-advanced per caller on the MCP route. It counts every MCP message (initialize, tools/list, notifications, tools/call), so size the limit for whole sessions.",tag:"nocg",tagText:"No CG",
      disabled:s.target!=="mcp"?"MCP servers only.":null}];
   return [
     {v:"none",label:"No plan",s:"Only access control."},
     {v:"tier-cg",label:"Per-API plan · tier-CG",s:"rate-limiting-advanced on a tier-CG, e.g. 100 calls / 5 s per caller. The API owner owns the group.",tag:"cg",tagText:"tier-CG"},
     {v:"tier-meta",label:"Per-API plan · metadata",s:"One rate-limiting-advanced, limit read from principal.metadata (expressions.limit).",tag:"nocg",tagText:"No CG",disabled:!pr?"Needs Kong Identity principals.":!gw316(s)?"Plugin expressions need Kong Gateway 3.16.":null},
     {v:"bu-cg",label:"BU-wide plan · BU-CG",s:"Basic rate-limiting on each BU group, e.g. 200 / minute per caller.",tag:"cg",tagText:"BU-CG"},
     {v:"bu-meta",label:"BU-wide plan · metadata",s:"Basic rate-limiting, limit read from principal.metadata (expressions.minute).",tag:"nocg",tagText:"No CG",disabled:!pr?"Needs Kong Identity principals.":!gw316(s)?"Plugin expressions need Kong Gateway 3.16.":null}];
 }},
 {id:"analytics",title:"Analytics",multi:true,optional:true,ask:"How will you track usage?",help:s=>"Per caller is always on. Grouping by business unit needs a dimension that analytics can read: a Consumer Group, a cost tag, a log label, or a custom dimension (Kong Gateway 3.17).",options:s=>{
   const ai=isAI(s), ai1=isAI1(s), k=s.deploy==="konnect";
   return [
     {v:"konnect",label:"Konnect Analytics",s:s.caller==="portal"?"Explorer and dashboards: application, API package, portal, status.":"Explorer and dashboards: principal, OIDC credential, consumer group, model, status.",disabled:k?null:"Needs Konnect."},
     {v:"bu",label:"Break down by business unit",disabled:s.caller==="portal"?"Portal usage groups by application, developer team or portal.":null,s:gw317(s)&&k&&s.record!=="consumers"?"BU as a custom analytics dimension (analytics-dimensions), or a BU group when no claim or metadata carries it.":s.record==="principals"?"BU kept in principal metadata, plus a BU group or label for reporting.":"BU from the groups claim, mapped to a BU group or label."},
     {v:"cost",label:"AI Cost Management",s:"Cost per subject and tag (Beta, US region).",disabled:ai1?"AI Cost Management works with AI Gateway 2.x.":!ai?"AI Gateway only.":s.target!=="models"?"Applies to LLM traffic.":!k?"Needs Konnect.":null},
     {v:"agentan",label:"Agent analytics",s:"A2A methods, tasks, contexts and errors.",disabled:!((ai||ai1)&&s.target==="a2a")?"A2A agents only.":null},
     {v:"prom",label:"Prometheus + Grafana",s:"Service, route and model metrics. Identity labels come from a log-to-metric pipeline."},
     {v:"otel",label:"OpenTelemetry",s:ai?"Traces and GenAI metrics to your collector.":ai1?"GenAI metrics (enable_ai_metrics), traces, principal attributes on 3.16+.":"Request metrics with principal attributes (3.16+), traces."}];
 }}
];
