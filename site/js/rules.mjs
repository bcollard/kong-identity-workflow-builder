/** @import { Answers } from "./types.d.ts" */
import { IDP } from "./data.mjs";

/* ---------- predicates on the answers (s) ---------- */
/** @type {(s: Answers) => boolean} */
export const isAI = s=>s.product==="ai";            // AI Gateway 2.x entity model
/** @type {(s: Answers) => boolean} */
export const isAI1 = s=>s.product==="ai1";          // AI Gateway 1.x: Kong Gateway + AI plugins
/** @type {(s: Answers) => boolean} */
export const isAIany = s=>isAI(s)||isAI1(s);
/** @type {(s: Answers) => boolean} */
export const gw316 = s=>s.version!=="3.15";
/** @type {(s: Answers) => boolean} */
export const gw317 = s=>!isAI(s)&&s.version==="3.17";
/** @type {(s: Answers) => number} */
const aigwMinor = s=>isAI(s)?Number(String(s.version||"2.2").split(".")[1]):0;   // AI Gateway 2.x runtime minor (2.2 when unset)
/** @type {(s: Answers, minor: number) => boolean} */
export const aigwAtLeast = (s,minor)=>aigwMinor(s)>=minor;
/** @type {(s: Answers) => boolean} */
export const aigw24 = s=>aigwAtLeast(s,4);
/** @type {(s: Answers) => boolean} */
export const vaultOn = s=>/^vault-/.test(s.upstream||"");
/** key-auth reads "Authorization: Bearer <key>" (header_auth_schemes, AI Gateway 2.4).
 *  @type {(s: Answers) => boolean} */
export const bearerKeys = s=>aigw24(s)&&s.caller==="employees"&&s.target==="models";
/** @type {(s: Answers) => boolean} */
export const oidcLike = s=>s.cred==="oidc"||s.cred==="cc";
/** Entra ID v2.0 tokens always carry the API app registration's client ID as aud; the other issuers can be set to send kong-gateway.
 *  @type {(s: Answers) => string} */
export const audOf = s => s.idp==="entra" ? '"<api app client_id>"' : "kong-gateway";
/** @type {(s: Answers) => string} */
export const d0issuer = s => s.idp ? IDP[s.idp].issuer : "";
/** Automatic user provisioning (JIT): callers with a token from an external IdP, Konnect, AI Gateway 2.3+ or Kong Gateway 3.17.
 *  @type {(s: Answers) => boolean} */
export const jitEligible = s=>s.deploy==="konnect"&&(aigwAtLeast(s,3)||gw317(s))&&oidcLike(s)&&s.caller!=="portal"&&!!s.idp&&s.idp!=="ki"&&s.record==="principals"
  &&!(s.idp==="adfs"&&s.caller!=="employees");   // AD FS client tokens name the caller in appid only, which Konnect refuses as an identifier
/** What answers without the provisioning step mean: employees always got JIT, apps and agents a principal created ahead.
 *  @type {(s: Answers) => "jit" | "pipeline"} */
export const provisionDefault = s=>s.caller==="employees"?"jit":"pipeline";
/** An agent calling with an employee's token can be resolved as a second principal (principals.actors): AI Gateway 2.4, Kong Gateway 3.17.
 *  @type {(s: Answers) => boolean} */
export const actorEligible = s=>s.deploy==="konnect"&&(aigw24(s)||gw317(s))&&s.caller==="employees"&&s.cred==="oidc"&&!!s.idp&&s.record==="principals";
/** Principals with an ACL on a token claim: CEL allow_when on access_token.claims (AI Gateway 2.4, Kong Gateway 3.17).
 *  @type {(s: Answers) => boolean} */
export const claimCel = s=>s.access==="claimacl"&&(s.record==="principals"||(isAI(s)&&s.target!=="mcp"));
/** Per-caller LLM budget key: the principal on AI Gateway 2.3+ (all its credentials share one budget), else the (virtual) credential.
 *  @type {(s: Answers) => string} */
export const llmUnit = s=>s.record==="principals"&&aigwAtLeast(s,3)?"principal":"credential";
/** @type {(s: Answers) => string} */
export const llmPartition = s=>llmUnit(s)==="principal"?"{ type: principal, key: id, partition_by: true }":"{ type: credential, partition_by: true }";
/** rate-limiting-advanced identifier for a per-caller limit: the Consumer, the 3.16 principal, or the (virtual) credential.
 *  @type {(s: Answers) => string} */
export const hitIdentifier = s=>s.record==="consumers"?"consumer":(s.record==="principals"&&!isAI(s)&&gw316(s))?"principal":"credential";
// Kong Identity principal kind: agent (deployed AI agent), user (human), or unclassified
/** @type {(s: Answers) => "agent" | "user" | null} */
export const principalType = s => s.caller==="agents"?"agent":s.caller==="employees"?"user":null;
