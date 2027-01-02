/** @import { Answers, Blueprint, Output } from "../types.d.ts" */
import { principalType } from "../rules.mjs";

/* Each Konnect API block says whether Terraform can do the same, or only the API (or only the console) can. */
/** @type {[match: RegExp, tag: string, terraform?: string][]} */
const API_TAGS=[
  [/^# Kong Identity auth server, scope and client/, "tf:konnect_identity_auth_server, konnect_identity_auth_server_scope, konnect_identity_auth_server_client", "identity.auth_servers (scopes, clients)"],
  [/^# (Claim templated|Groups claim templated)/, "tf:konnect_identity_auth_server_claim", "identity.auth_servers[].claims"],
  [/^# Directory/, "tf:konnect_identity_directory", "identity.directories"],
  [/^# Token Vault: enable/, "tf:konnect_identity_directory (vault_enabled)", "identity.directories[].vault.enabled"],
  [/^# Vault key/, "tf:konnect_identity_vault_key", "identity.directories[].vault.keys"],
  [/^# Trusted IdP/, "tf:konnect_identity_trusted_idp", "identity.directories[].trusted_idps"],
  [/^# Token Vault provider/, "tf:konnect_identity_vault_provider", "identity.directories[].vault.providers"],
  [/^# Shared credential: store/, "tf:konnect_identity_vault_provider_credential", "vault.providers[].shared_credentials"],
  [/^# Shared credential: admin enrollment/, "api"],
  [/^# Principal/, "tf:konnect_identity_principal", "identity.directories[].principals"],
  [/^# API key, generated/, "tf:konnect_identity_principal_api_key (type imported: Terraform can't read back a generated key)", "principals[].api_keys (apply --secret-output-dir captures the key)"],
  [/^# Link the/, "tf:konnect_identity_principal_identity", "principals[].identities"],
  [/^# consumer_groups metadata takes/, "read"],
  [/^# Register the calling agent in Konnect Catalog/, "api"],
  [/^# Kong Identity as DCR provider/, "tf:konnect_dcr_provider"],
  [/^# DCR provider/, "tf:konnect_dcr_provider"],
  [/^# Application auth strategy/, "tf:konnect_application_auth_strategy"],
  [/^# API, linked to the control plane/, "tf:konnect_api, konnect_api_implementation"],
  [/^# Publish to the portal/, "tf:konnect_api_publication"],
  [/^# API package /, "console"],
  [/^# Per-application plan/, "read"],
  [/^# Agent principal/, "tf:konnect_identity_principal, konnect_identity_principal_identity", "identity.directories[].principals"],
  [/^# Group for the access rule/, "tf:konnect_identity_group, konnect_identity_group_membership", "identity.directories[].groups"],
  [/^# Access rule/, "tf:konnect_identity_acl", "policies.acls (kongctl 1.33+)"]];
/** @param {string} b */
function tagApiBlock(b){
  const m=API_TAGS.find(([re])=>re.test(b)); if(!m) return b;
  const line=m[1]==="api"?"# ↳ API only: no decK, kongctl or Terraform resource":m[1]==="read"?"# ↳ lookup: read-only"
    :m[1]==="console"?"# ↳ console only: no API or Terraform resource yet"
    :`# ↳ or Terraform: ${m[1].slice(3)}${m[2]?`\n# ↳ or kongctl 1.27+: ${m[2]}`:""}`;
  const nl=b.indexOf("\n"); return nl<0?`${b}\n${line}`:`${b.slice(0,nl)}\n${line}${b.slice(nl)}`;
}
/** @param {Answers} s @param {Blueprint} d @returns {Output} */
function genApiPortal(s,d){
  const o=[`export KONNECT_API=https://us.api.konghq.com   # your region\nexport H="Authorization: Bearer $KONNECT_TOKEN"`];
  if(s.cred==="cc"){
    if(s.idp==="ki") o.push(`# Kong Identity as DCR provider: pick it under Dev Portal → Application Auth → DCR providers
# (Terraform: konnect_dcr_provider with a kong_identity block)`);
    else o.push(`# DCR provider (${d.idp.label})
DCR=$(curl -s -X POST $KONNECT_API/v2/dcr-providers -H "$H" -H 'content-type: application/json' \\
  -d '{"name":"${s.idp}-dcr","provider_type":"${s.idp==="okta"?"okta":"azureAd"}","issuer":"${d.idp.issuer}","dcr_config":{ "...": "IdP-specific, see the DCR how-to" }}' | jq -r .id)`);
    o.push(`# Application auth strategy: OpenID Connect + DCR
AUTH=$(curl -s -X POST $KONNECT_API/v2/application-auth-strategies -H "$H" -H 'content-type: application/json' \\
  -d '{"name":"partners-oidc","display_name":"Partners (OAuth)","strategy_type":"openid_connect",
       "configs":{"openid-connect":{"issuer":"${d.idp.issuer}","credential_claim":["${d.credClaim}"],
                                    "scopes":["openid"],"auth_methods":["client_credentials","bearer"]}},
       "dcr_provider_id":"'$DCR'"}' | jq -r .id)`);
  } else o.push(`# Application auth strategy: portal-issued API keys
AUTH=$(curl -s -X POST $KONNECT_API/v2/application-auth-strategies -H "$H" -H 'content-type: application/json' \\
  -d '{"name":"partners-keys","display_name":"API key","strategy_type":"key_auth","configs":{"key-auth":{"key_names":["apikey"]}}}' | jq -r .id)`);
  o.push(`# API, linked to the control plane that runs ACE
API=$(curl -s -X POST $KONNECT_API/v3/apis -H "$H" -H 'content-type: application/json' -d '{"name":"Orders API","version":"v1"}' | jq -r .id)
curl -s -X POST $KONNECT_API/v3/apis/$API/implementations -H "$H" -H 'content-type: application/json' \\
  -d '{"control_plane_reference":{"control_plane":{"id":"'$CP'"}}}'

# Publish to the portal with the auth strategy; registrations need approval
curl -s -X PUT $KONNECT_API/v3/apis/$API/publications/$PORTAL -H "$H" -H 'content-type: application/json' \\
  -d '{"auth_strategy_ids":["'$AUTH'"],"visibility":"public","auto_approve_registrations":false}'

# API package "${d.tgt.pkg}" with its operations${d.plans.includes("pkg")?" and rate limits":""}: Catalog → API packages
# (operations are mapped from the OpenAPI spec)`);
  if(d.plans.includes("app-cond")&&!d.co) o.push(`# Per-application plan: the principal ID is the application ID
curl -s "$KONNECT_API/v3/portals/$PORTAL/applications?filter%5Bname%5D%5Beq%5D=${d.who.name}" -H "$H" | jq -r '.data[0].id'`);
  return {lang:"bash",title:"Konnect API",text:o.join("\n\n").split(/\n\n(?=# )/).map(tagApiBlock).join("\n\n")};
}
/** Token Vault setup on the directory: enable, vault key, trusted IdP, provider, shared credential.
 *  @param {Answers} s @param {Blueprint} d */
function apiVault(s,d){
  const v=d.vault, /** @type {string[]} */ out=[], j=(/** @type {unknown} */ o)=>JSON.stringify(o);
  if(!d.jit) out.push(`# Token Vault: enable it on the directory
curl -s -X PATCH $KONNECT_API/v2/directories/$DIR -H "$H" -H 'content-type: application/json' -d '{"vault_enabled":true}'`);
  out.push(`# Vault key: Konnect keeps the public half, the data planes keep vault-private.pem (never commit it)
openssl genrsa -out vault-private.pem 2048 && openssl rsa -in vault-private.pem -pubout -out vault-public.pem
curl -s -X POST $KONNECT_API/v2/directories/$DIR/vault/keys -H "$H" -H 'content-type: application/json' \\
  -d "$(jq -n --rawfile k vault-public.pem '{name:"v1",public_key:$k}')"`);
  if(v.subject==="access_token" && !d.jit) out.push(`# Trusted IdP: Token Vault accepts tokens from this issuer (must equal the token's iss)
curl -s -X POST $KONNECT_API/v2/directories/$DIR/trusted-idps -H "$H" -H 'content-type: application/json' \\
  -d '{"issuer_url":"${s.idp==="ki"?"'$ISSUER'":d.idp.issuer}","display_name":"${d.idp.label}","vault_access_enabled":true}'`);
  /** @type {Record<string, string>} */
  const body={template_name:v.tpl,name:v.name};
  if(v.auth==="client"||v.auth==="custom") Object.assign(body,{client_id:"<oauth app client id>",client_secret:"<oauth app client secret>"});
  if(v.auth==="custom") Object.assign(body,{authorization_endpoint:"https://auth.internal.example/authorize",token_endpoint:"https://auth.internal.example/token"});
  if(v.mode==="shared") body.credential_type="shared";
  out.push(`# Token Vault provider (${v.label}${v.auth==="dcr"?": registered with DCR on first use":""})
PROV=$(curl -s -X POST $KONNECT_API/v2/directories/$DIR/vault/providers -H "$H" -H 'content-type: application/json' \\
  -d '${j(body)}' | jq -r .id)`);
  if(v.auth==="static") out.push(`# Shared credential: store the API key (encrypted with the vault key)
curl -s -X POST $KONNECT_API/v2/directories/$DIR/vault/providers/$PROV/credentials -H "$H" -H 'content-type: application/json' \\
  -d '{"secret":"'$UPSTREAM_API_KEY'"}'`);
  else if(v.mode==="shared") out.push(`# Shared credential: admin enrollment (open the URL once and authorize the shared ${v.label} account)
curl -s -X POST $KONNECT_API/v2/directories/$DIR/vault/providers/$PROV/credentials -H "$H" -H 'content-type: application/json' -d '{}' | jq -r .enrollment_url`);
  return out;
}
/** @param {Answers} s @param {Blueprint} d @returns {Output} */
export function genApi(s,d){
  if(d.portal) return genApiPortal(s,d);
  const out=[];
  out.push(`export KONNECT_API=https://us.api.konghq.com   # your region\nexport H="Authorization: Bearer $KONNECT_TOKEN"`);
  if(s.idp==="ki"){
    out.push(`# Kong Identity auth server, scope and client (security team)
AS=$(curl -s -X POST $KONNECT_API/v1/auth-servers -H "$H" -H 'content-type: application/json' \\
  -d '{"name":"acme","audience":"kong-gateway"}' | jq -r .id)
SCOPE=$(curl -s -X POST $KONNECT_API/v1/auth-servers/$AS/scopes -H "$H" -H 'content-type: application/json' \\
  -d '{"name":"${d.aiAny?"llm.invoke":"orders.read"}","enabled":true}' | jq -r .id)
CLIENT=$(curl -s -X POST $KONNECT_API/v1/auth-servers/$AS/clients -H "$H" -H 'content-type: application/json' \\
  -d '{"name":"${d.who.name}","grant_types":["client_credentials"],"response_types":["token"],
       "allow_scopes":["'$SCOPE'"],"labels":{"app":"${d.who.name}"${s.target==="a2a"?',"skills":"search_flights.get_booking"':""}}}')
CLIENT_ID=$(echo "$CLIENT" | jq -r .id)
echo "client_id=$CLIENT_ID client_secret=$(echo "$CLIENT" | jq -r .client_secret)   # the secret is shown once: store it"
ISSUER=$(curl -s $KONNECT_API/v1/auth-servers/$AS -H "$H" | jq -r .issuer)
echo "issuer=$ISSUER   # use it as the openid-connect issuer (append /.well-known/openid-configuration)"`);
    if(s.target==="a2a") out.push(`# Claim templated from the client label (renders a JSON array)
curl -s -X POST $KONNECT_API/v1/auth-servers/$AS/claims -H "$H" -H 'content-type: application/json' \\
  -d '{"name":"allowed_skills","value":"\${ .Client.Labels.skills | default \\"\\" | splitList \\".\\" | toJson }",
       "include_in_token":true,"include_in_all_scopes":true,"enabled":true}'`);
    if(d.cl && d.groups.length) out.push(`# Groups claim templated from a client label (claims-only record)
curl -s -X POST $KONNECT_API/v1/auth-servers/$AS/claims -H "$H" -H 'content-type: application/json' \\
  -d '{"name":"groups","value":"\${ .Client.Labels.groups | default \\"\\" | splitList \\".\\" | toJson }",
       "include_in_token":true,"include_in_all_scopes":true,"enabled":true}'`);
  }
  if(d.pr||d.vault) out.push(`# Directory (one per region; reuse it if it exists)
DIR=$(curl -s $KONNECT_API/v2/directories -H "$H" | jq -r '.data[0].id // empty')
[ -n "$DIR" ] || DIR=$(curl -s -X POST $KONNECT_API/v2/directories -H "$H" -H 'content-type: application/json' \\
  -d '{"name":"default","allow_all_control_planes":true}' | jq -r .id)`);
  if(d.jit) out.push(`# Token Vault: enable it on the directory (trusted IdPs need it: Konnect answers 403 "Token vault is not enabled" otherwise)
curl -s -X PATCH $KONNECT_API/v2/directories/$DIR -H "$H" -H 'content-type: application/json' -d '{"vault_enabled":true}'`);
  if(d.jit) out.push(`# Trusted IdP with automatic user provisioning: the ${d.jit.emp?"employee":"caller"}'s principal is created on the first call
# (Konnect: AI → Access Management → Identity Providers · "Automatic user provisioning" + "Set metadata")
curl -s -X POST $KONNECT_API/v2/directories/$DIR/trusted-idps -H "$H" -H 'content-type: application/json' \\
  -d '${JSON.stringify({issuer_url:d.idp.issuer,display_name:d.idp.label,jit_provisioning_enabled:true,vault_access_enabled:!!(d.vault&&d.vault.subject==="access_token"),jit:{mapping:d.jit.mapping}})}'`);
  else if(d.pr){
    out.push(`
# Principal (identity / security pipeline)
P=$(curl -s -X POST $KONNECT_API/v2/directories/$DIR/principals -H "$H" -H 'content-type: application/json' \\
  -d '${JSON.stringify(Object.assign({display_name:d.who.name},principalType(s)?{kind:principalType(s)}:{}, {metadata:d.meta}))}' | jq -r .id)`);
    if(s.cred==="apikey") out.push(`# API key, generated by Kong Identity (secret returned once)
curl -s -X POST $KONNECT_API/v2/directories/$DIR/principals/$P/api-keys -H "$H" -H 'content-type: application/json' -d '{"type":"v1"}'`);
    else if(s.idp==="ki") out.push(`# Link the Kong Identity client to the principal
curl -s -X POST $KONNECT_API/v2/directories/$DIR/principals/$P/identities -H "$H" -H 'content-type: application/json' \\
  -d '{"type":"auth_server_client","auth_server_id":"'$AS'","client_id":"'$CLIENT_ID'"}'`);
    else out.push(`# Link the ${d.idp.label} identity to the principal (issuer + claim)
curl -s -X POST $KONNECT_API/v2/directories/$DIR/principals/$P/identities -H "$H" -H 'content-type: application/json' \\
  -d '{"type":"oidc","issuer":"${d.idp.issuer}","claim":{"name":"${d.credClaim}","value":"${s.caller==="employees"?d.who.name:"<client_id>"}"}}'`);
    if(d.groups.length && d.ai) out.push(`# consumer_groups metadata takes AI Gateway group UUIDs (or names)
curl -s "$KONNECT_API/v1/ai-gateways/$AIGW/consumer-groups" -H "$H" | jq -r '.data[] | "\\(.name) \\(.id)"'`);
  }
  if(d.vault) out.push(...apiVault(s,d));
  if(d.actor) out.push(`# Agent principal: the agent acting for the employee. approved is what the ACL checks
AG=$(curl -s -X POST $KONNECT_API/v2/directories/$DIR/principals -H "$H" -H 'content-type: application/json' \\
  -d '${JSON.stringify({display_name:d.actor.name,kind:"agent",metadata:{approved:true}})}' | jq -r .id)
curl -s -X POST $KONNECT_API/v2/directories/$DIR/principals/$AG/identities -H "$H" -H 'content-type: application/json' \\
  -d '{"type":"oidc","issuer":"${d.idp.issuer}","claim":{"name":"${d.actor.id}","value":"${d.actor.claim?"<agent client_id>":"<agent sub>"}"}}'`);
  if(s.access==="rules"){
    out.push(`# Group for the access rule${d.jit?`: same name as the ${d.idp.label} group, so JIT adds members from the ${d.idp.groups} claim`:""}
G=$(curl -s -X POST $KONNECT_API/v2/directories/$DIR/groups -H "$H" -H 'content-type: application/json' \\
  -d '{"name":"${d.tgt.name}-users","kind":"group"}' | jq -r .id)${d.jit?"":`
curl -s -X POST $KONNECT_API/v2/directories/$DIR/groups/$G/membership -H "$H" -H 'content-type: application/json' \\
  -d '{"member":{"id":"'$P'","type":"principal"}}'`}`);
    out.push(`# Access rule: the group may use ${d.tgt.name}. Create it before the gateway turns the engine on
curl -s -X POST $KONNECT_API/v1/policies/acls -H "$H" -H 'content-type: application/json' \\
  -d '{"type":"definition","display_name":"${d.tgt.name}-users","effect":"allow","anchor":{"type":"group","id":"'$G'","directory_id":"'$DIR'"},
       "resources":[${s.target==="mcp"?`{"type":"McpServer","name":"${d.tgt.name}"}`:`{"type":"Model","model_id":"${d.tgt.name}"}`}]}'`);
  }
  if(s.caller==="agents" && d.pr && !d.jit && s.deploy==="konnect") out.push(`# Register the calling agent in Konnect Catalog (beta) and link its principal
A=$(curl -s -X POST "$KONNECT_API/v1/agents?create_version=false" -H "$H" -H 'content-type: application/json' \\
  -d '{"source_type":"manual","slug":"${d.who.name}","display_name":"${d.who.name}"}' | jq -r .id)
curl -s -X POST $KONNECT_API/v1/agents/$A/principals -H "$H" -H 'content-type: application/json' \\
  -d '{"principal_id":"'$P'","directory_id":"'$DIR'"}'`);
  if(out.length===1) out.push("# Nothing to call: everything for this workflow is declarative.");
  return {lang:"bash",title:"Konnect API",text:out.join("\n\n").split(/\n\n(?=# )/).map(tagApiBlock).join("\n\n")};
}
