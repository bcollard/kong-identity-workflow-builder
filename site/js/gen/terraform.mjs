/** @import { Answers, Blueprint, Output } from "../types.d.ts" */
import { WHO } from "../data.mjs";
import { aigw24, aigwAtLeast, audOf, bearerKeys, gw316, hitIdentifier, llmUnit, principalType } from "../rules.mjs";
import { allowWhen, prExtraTf, tfStr } from "../derive.mjs";

/** @param {Answers} s @param {Blueprint} d @returns {Output} */
function genTfPortal(s,d){
  const t=[`terraform {\n  required_providers {\n    konnect = { source = "kong/konnect" }\n  }\n}`];
  if(s.cred==="cc"){
    t.push(s.idp==="ki"?`resource "konnect_dcr_provider" "partners" {
  kong_identity = {
    name   = "kong-identity-dcr"
    issuer = "${d.idp.issuer}"
  }
}`:`resource "konnect_dcr_provider" "partners" {
  # ${d.idp.label}: use the ${s.idp==="okta"?"okta":"azure_ad"} block, see the provider docs for dcr_config
}`);
    t.push(`resource "konnect_application_auth_strategy" "partners" {
  openid_connect = {
    name            = "partners-oidc"
    display_name    = "Partners (OAuth)"
    strategy_type   = "openid_connect"
    dcr_provider_id = konnect_dcr_provider.partners.id
    configs = {
      openid_connect = {
        issuer           = "${d.idp.issuer}"
        credential_claim = ["${d.credClaim}"]
        scopes           = ["openid"]
        auth_methods     = ["client_credentials", "bearer"]
      }
    }
  }
}`);
  } else t.push(`resource "konnect_application_auth_strategy" "partners" {
  key_auth = {
    name          = "partners-keys"
    display_name  = "API key"
    strategy_type = "key_auth"
    configs       = { key_auth = { key_names = ["apikey"] } }
  }
}`);
  t.push(`resource "konnect_api" "orders" {
  name    = "Orders API"
  version = "v1"
}
resource "konnect_api_implementation" "orders" {
  api_id                  = konnect_api.orders.id
  control_plane_reference = { control_plane = { id = "<control plane id>" } }
}
resource "konnect_api_publication" "orders" {
  api_id                     = konnect_api.orders.id
  portal_id                  = "<portal id>"
  auth_strategy_ids          = [konnect_application_auth_strategy.partners.id]
  visibility                 = "public"
  auto_approve_registrations = false
}
resource "konnect_gateway_plugin_ace" "portal_access" {
  control_plane_id = "<control plane id>"
  config           = { match_policy = "if_present" }
}
# API packages have no Terraform resource yet: create "${d.tgt.pkg}" in Catalog.`);
  if(d.plans.includes("app-cond")&&!d.co) t.push(`resource "konnect_gateway_plugin_rate_limiting_advanced" "per_app" {
  control_plane_id = "<control plane id>"
  condition        = "principal.id == \\"<application id>\\""
  config           = { identifier = "${gw316(s)?"principal":"credential"}", limit = [1000], window_size = [3600], window_type = "fixed" }
}`);
  return {lang:"hcl",title:"Terraform",text:t.join("\n\n")};
}
// Directory, principal, identity and API key with the kong/konnect 3.28+ identity resources
/** @type {(d: Blueprint) => string} */
const tfDirectory = d => `resource "konnect_identity_directory" "default" {
  name                     = "default"   # one directory per region: import the existing one if you have it
  allow_all_control_planes = true${d.vault||d.jit?`\n  vault_enabled            = true${d.vault?"":"   # trusted IdPs (automatic user provisioning) need it"}`:""}
}`;
/** Token Vault on the directory: vault key, trusted IdP, provider and shared credential (kong/konnect 3.28+).
 *  @param {Answers} s @param {Blueprint} d */
function tfVault(s,d){
  const v=d.vault, out=[];
  out.push(`resource "konnect_identity_vault_key" "v1" {
  directory_id = konnect_identity_directory.default.id
  name         = "v1"
  public_key   = file("vault-public.pem")   # the data planes keep vault-private.pem
}`);
  if(v.subject==="access_token" && !d.jit) out.push(`resource "konnect_identity_trusted_idp" "${s.idp}" {
  directory_id         = konnect_identity_directory.default.id
  issuer_url           = ${s.idp==="ki"?"konnect_identity_auth_server.acme.issuer":`"${d.idp.issuer}"`}   # must equal the token's iss
  display_name         = "${d.idp.label}"
  vault_access_enabled = true
}`);
  const extra = (v.auth==="client"||v.auth==="custom"?`\n  client_id     = var.${v.name.replace(/-/g,"_")}_client_id\n  client_secret = var.${v.name.replace(/-/g,"_")}_client_secret`:"")
    + (v.auth==="custom"?`\n  authorization_endpoint = "https://auth.internal.example/authorize"\n  token_endpoint         = "https://auth.internal.example/token"`:"")
    + (v.mode==="shared"?`\n  credential_type = "shared"`:"");
  if(v.auth==="client"||v.auth==="custom") out.push(["client_id","client_secret"].map(f=>`variable "${v.name.replace(/-/g,"_")}_${f}" {\n  type      = string\n  sensitive = ${f==="client_secret"}\n}`).join("\n"));
  out.push(`resource "konnect_identity_vault_provider" "${v.name.replace(/-/g,"_")}" {
  directory_id  = konnect_identity_directory.default.id
  template_name = "${v.tpl}"
  name          = "${v.name}"${extra}
}`);
  if(v.auth==="static") out.push(`variable "upstream_api_key" {
  type      = string
  sensitive = true
}
resource "konnect_identity_vault_provider_credential" "default" {
  directory_id = konnect_identity_directory.default.id
  provider_id  = konnect_identity_vault_provider.${v.name.replace(/-/g,"_")}.id
  secret       = var.upstream_api_key
}`);
  return out;
}
/** @param {Answers} s @param {Blueprint} d */
function tfPrincipal(s,d){
  const n=d.who.name.replace(/-/g,"_"), pt=principalType(s), out=[];
  if(d.jit){
    const m=d.jit.mapping, md=Object.entries(m.metadata||{}).map(([k,v])=>`${k} = "${v}"`).join(", ");
    out.push(`# Automatic user provisioning: principals are created on the first call, none declared here
resource "konnect_identity_trusted_idp" "${s.idp}" {
  directory_id             = konnect_identity_directory.default.id
  issuer_url               = "${d.idp.issuer}"   # must equal the token's iss
  display_name             = "${d.idp.label}"
  jit_provisioning_enabled = true
  vault_access_enabled     = ${!!(d.vault&&d.vault.subject==="access_token")}
  jit = {
    mapping = {
${m.identifier?`      identifier   = "${m.identifier}"\n`:""}      display_name = "${m.display_name}"
${m.email?`      email        = "${m.email}"
`:""}      groups       = "${m.groups}"   # Kong Identity groups, not Consumer Groups${md?`
      metadata     = { ${md} }`:""}
    }
  }
}`);
    return out;
  }
  out.push(`resource "konnect_identity_principal" "${n}" {
  directory_id = konnect_identity_directory.default.id
  display_name = "${d.who.name}"${pt?`\n  kind         = "${pt}"`:""}
  metadata     = jsonencode(${JSON.stringify(d.meta)})
}`);
  if(s.cred==="apikey") out.push(`variable "${n}_api_key" {
  type      = string
  sensitive = true   # Terraform can't read back a key Kong Identity generates: import your own
}
resource "konnect_identity_principal_api_key" "${n}" {
  directory_id = konnect_identity_directory.default.id
  principal_id = konnect_identity_principal.${n}.id
  type         = "imported"
  secret       = var.${n}_api_key
}`);
  else out.push(`resource "konnect_identity_principal_identity" "${n}" {
  directory_id = konnect_identity_directory.default.id
  principal_id = konnect_identity_principal.${n}.id
${s.idp==="ki"?`  auth_server_client = {
    auth_server_id = konnect_identity_auth_server.acme.id
    client_id      = konnect_identity_auth_server_client.${n}.id
  }`:`  oidc = {
    issuer = "${d.idp.issuer}"
    claim  = { name = "${d.credClaim}", value = "${s.caller==="employees"?d.who.name:"<client_id>"}" }
  }`}
}`);
  return out;
}
/** @param {Answers} s @param {Blueprint} d @returns {Output} */
export function genTf(s,d){
  if(d.portal) return genTfPortal(s,d);
  const t=[];
  t.push(`terraform {\n  required_providers {\n    konnect = { source = "kong/konnect"${d.pr||d.vault?`, version = ">= 3.32.0" }   # Kong Identity principals, Token Vault, access rules`:" }"}\n  }\n}`);
  if(s.idp==="ki") t.push(`resource "konnect_identity_auth_server" "acme" {
  name     = "acme"
  audience = "kong-gateway"
}
resource "konnect_identity_auth_server_scope" "invoke" {
  auth_server_id = konnect_identity_auth_server.acme.id
  name           = "${d.aiAny?"llm.invoke":"orders.read"}"
  enabled        = true
}
resource "konnect_identity_auth_server_client" "${d.who.name.replace(/-/g,"_")}" {
  auth_server_id   = konnect_identity_auth_server.acme.id
  name             = "${d.who.name}"
  grant_types      = ["client_credentials"]
  response_types   = ["token"]
  allow_all_scopes = false
  allow_scopes     = [konnect_identity_auth_server_scope.invoke.id]
  labels           = { app = "${d.who.name}" }
}`);
  if(d.pr||d.vault) t.push(tfDirectory(d));
  if(d.pr) t.push(...tfPrincipal(s,d));
  if(d.actor) t.push(`resource "konnect_identity_principal" "support_agent" {   # the agent acting for the employee
  directory_id = konnect_identity_directory.default.id
  display_name = "${d.actor.name}"
  kind         = "agent"
  metadata     = jsonencode({ approved = true })   # what the ACL checks
}
resource "konnect_identity_principal_identity" "support_agent" {
  directory_id = konnect_identity_directory.default.id
  principal_id = konnect_identity_principal.support_agent.id
  oidc = {
    issuer = "${d.idp.issuer}"
    claim  = { name = "${d.actor.id}", value = "${d.actor.claim?"<agent client_id>":"<agent sub>"}" }
  }
}`);
  if(s.access==="rules") t.push(`resource "konnect_identity_group" "users" {
  directory_id = konnect_identity_directory.default.id
  name         = "${d.tgt.name}-users"
  kind         = "group"
}${d.jit?`   # members come from the ${d.idp.groups} claim (JIT)`:`
resource "konnect_identity_group_membership" "${d.who.name.replace(/-/g,"_")}" {
  directory_id = konnect_identity_directory.default.id
  group_id     = konnect_identity_group.users.id
  member       = { id = konnect_identity_principal.${d.who.name.replace(/-/g,"_")}.id, entity_type = "principal" }
}`}
resource "konnect_identity_acl" "users" {
  definition = {
    type         = "definition"
    display_name = "${d.tgt.name}-users"
    effect       = "allow"
    anchor       = { group = { directory_id = konnect_identity_directory.default.id, id = konnect_identity_group.users.id } }
    resources    = [{ ${s.target==="mcp"?`mcp_server = { name = "${d.tgt.name}" }`:`model = { id = "${d.tgt.name}" }`} }]
  }
}
resource "konnect_ai_gateway_settings" "acme" {
  gateway_id           = konnect_ai_gateway.acme.id
  access_policy_engine = { enabled = true }   # deny by default
  depends_on           = [konnect_identity_acl.users]
}`);
  if(d.vault) t.push(...tfVault(s,d));
  if(d.ai1){
    t.push(`resource "konnect_gateway_control_plane" "acme" {
  name         = "acme-ai"
  cluster_type = "CLUSTER_TYPE_CONTROL_PLANE"
  auth_type    = "pki_client_certs"
}`);
    d.groups.forEach(g=>t.push(`resource "konnect_gateway_consumer_group" "${g.name.replace(/-/g,"_")}" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  name             = "${g.name}"        # ${g.kind} · ${g.owner}
}`));
    const oc=d.auth.plugin==="openid-connect", route=`{ id = "<${d.tgt.name} route id>" }`;
    t.push(`resource "konnect_gateway_plugin_${oc?"openid_connect":"key_auth"}" "auth" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  route            = ${route}
  config = {
${oc?`    issuer            = "${d.idp.issuer}/.well-known/openid-configuration"
    auth_methods      = ["bearer"]
    audience_required = [${audOf(s).startsWith('"')?audOf(s):`"${audOf(s)}"`}]
${d.cl||d.pr?`    credential_claim  = ["${d.credClaim}"]\n`:""}${d.cl&&d.groups.length?`    consumer_groups_claim = ["${d.idp.groups}"]\n`:""}    ssl_verify        = true`:`    key_names       = ["apikey"]\n    identity_realms = []`}
${d.pr?`    principals = { enabled = true, directory = "default"${prExtraTf(d)} }`:""}
  }
}`);
    if(s.access==="subcg"&&s.target!=="mcp") t.push(`resource "konnect_gateway_plugin_acl" "subscription" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  route            = ${route}
  config           = { allow = ["${d.tgt.sub}"], include_consumer_groups = true }
}`);
    if(allowWhen(s,d)) t.push(`resource "konnect_gateway_plugin_acl" "subscription" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  route            = ${route}
  config           = { allow_when = [${tfStr(allowWhen(s,d))}] }
}`);
    if(s.target==="models") t.push(`resource "konnect_gateway_plugin_ai_proxy_advanced" "${d.tgt.name.replace(/-/g,"_")}" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  route            = ${route}
  config = {
    targets = [{
      route_type = "llm/v1/chat"
      auth       = { header_name = "Authorization", header_value = "{vault://env/openai-auth-header}" }   # OPENAI_AUTH_HEADER="Bearer sk-..."
      model      = { provider = "openai", name = "gpt-4.1" }
    }]
  }
}`);
    if(s.target==="a2a") t.push(`resource "konnect_gateway_plugin_ai_a2a_proxy" "${d.tgt.name}" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  route            = ${route}
  config           = { logging = { log_statistics = true } }
}`);
    if(s.target==="mcp") t.push(`resource "konnect_gateway_plugin_ai_mcp_proxy" "${d.tgt.name.replace(/-/g,"_")}" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  route            = ${route}
  config           = { mode = "passthrough-listener" }
}`);
    if(d.plans.includes("mcp-hits")) t.push(`resource "konnect_gateway_plugin_rate_limiting_advanced" "mcp_hits" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  route            = ${route}
  config           = { identifier = "${hitIdentifier(s)}", limit = [100], window_size = [60], window_type = "fixed", strategy = "local", namespace = "mcp-${d.tgt.name}" }
}`);
    if(d.plans.includes("llm")) t.push(`resource "konnect_gateway_plugin_ai_rate_limiting_advanced" "tier_standard" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  consumer_group   = { id = konnect_gateway_consumer_group.ai_tier_standard.id }
  config = {
    identifier            = "credential"
    strategy              = "local"
    tokens_count_strategy = "total_tokens"
    llm_providers         = [{ name = "openai", limit = [10000], window_size = [3600] }]
  }
}`);
  if(d.buExpr) t.push(`resource "konnect_gateway_plugin_analytics_dimensions" "business_unit" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  config           = { dimensions = [{ name = "business_unit", value = "${d.buExpr}" }] }   # provider 3.33+
}`);
    return {lang:"hcl",title:"Terraform",text:t.join("\n\n")};
  }
  if(d.ai){
    t.push(`resource "konnect_ai_gateway" "acme" {
  name            = "acme-aigw"
  display_name    = "ACME AI Gateway"
  deployment_type = "hybrid"${aigwAtLeast(s,3)?`\n  min_runtime_version = "${s.version}"`:""}
}`);
    if(d.vault) t.push(`resource "konnect_ai_gateway_datastore" "token_vault" {
  gateway_id = konnect_ai_gateway.acme.id
  token_vault = {
    name         = "token-vault"
    display_name = "Token Vault"
    config = {
      directory       = konnect_identity_directory.default.name
      current_version = "v1"
      keys            = [{ version = "v1", key = "{vault://env/token-vault-key-v1}" }]   # TOKEN_VAULT_KEY_V1 = vault-private.pem on the data planes
    }
  }
}`);
    const oc = d.auth.plugin==="openid-connect";
    t.push(`resource "konnect_ai_gateway_auth_strategy" "${s.caller}" {
  gateway_id = konnect_ai_gateway.acme.id
  ${oc?"openid_connect":"key_auth"} = {
    name         = "${s.caller}-${oc?"auth":"keys"}"
    display_name = "${WHO[s.caller].label}s"
    config = {
${oc?`      issuer            = "${d.idp.issuer}/.well-known/openid-configuration"
      auth_methods      = ["bearer"]
      audience_required = [${audOf(s).startsWith('"')?audOf(s):`"${audOf(s)}"`}]
${d.cl||d.pr?`      credential_claim  = ["${d.credClaim}"]\n`:""}${d.cl&&d.groups.length?`      consumer_groups_claim = ["${d.idp.groups}"]\n`:""}      cache_tokens_salt = "change-me"\n      ssl_verify        = true`:bearerKeys(s)?`      key_names = ["apikey", "x-api-key", "authorization"]\n      header_auth_schemes = ["Bearer"]`:`      key_names = ["apikey"]`}
${d.pr?`      principals = { enabled = true, directory = "default", error_on_miss = true${oc?", match_consumer_groups = true":""}${prExtraTf(d)} }`:""}
    }${oc&&d.vault&&d.vault.protect?`
    token_vault = { enable_credential_manager = true }   # enrollment protection
    datastores  = [{ name = konnect_ai_gateway_datastore.token_vault.token_vault.name }]`:""}
  }
}`);
    d.groups.forEach(g=>t.push(`resource "konnect_ai_gateway_consumer_group" "${g.name.replace(/-/g,"_")}" {
  gateway_id   = konnect_ai_gateway.acme.id
  name         = "${g.name}"            # ${g.kind} · ${g.owner}
  display_name = "${g.name}"
}`));
    if(d.plans.includes("llm")) t.push(`resource "konnect_ai_gateway_policy" "llm_usage_plans" {
  gateway_id   = konnect_ai_gateway.acme.id
  name         = "llm-usage-plans"
  display_name = "LLM usage plans"
  type         = "ai-rate-limiting-advanced"
  global       = true
  config = jsonencode({
    ${aigw24(s)?"":`identifier = "credential", `}strategy = "local",   # one count per data plane node: use redis with several nodes
    policies = [{
      match       = [{ type = "consumer_group", key = "name", values = ["ai-tier-standard"] },
                     ${llmUnit(s)==="principal"?`{ type = "principal", key = "id", partition_by = true }`:`{ type = "credential", partition_by = true }`}]
      window_type = "calendar"
      limits      = [{ limit = 50, period = "month", month_day = 1, tokens_count_strategy = "cost" }]   # 50 USD per caller per month
    }, {
      match       = [{ type = "consumer_group", key = "name", values = ["ai-tier-standard"] },
                     ${llmUnit(s)==="principal"?`{ type = "principal", key = "id", partition_by = true }`:`{ type = "credential", partition_by = true }`}]
      window_type = "sliding"
      limits      = [{ limit = 200000, window_size = 60, tokens_count_strategy = "total_tokens" }]   # burst cap per minute
    }]
  })
}`);
    if(d.plans.includes("mcp-hits")) t.push(`resource "konnect_ai_gateway_policy" "mcp_hit_limit" {
  gateway_id   = konnect_ai_gateway.acme.id
  name         = "mcp-hit-limit"
  display_name = "MCP hit limit"
  type         = "rate-limiting-advanced"
  config = jsonencode({ identifier = "${hitIdentifier(s)}", limit = [100], window_size = [60], window_type = "fixed", strategy = "local", namespace = "mcp-${d.tgt.name}" })
}   # attach it to the MCP server: policies = ["mcp-hit-limit"] (kongctl tab)`);
    const res = s.target==="models"?"konnect_ai_gateway_model":s.target==="a2a"?"konnect_ai_gateway_agent":"konnect_ai_gateway_mcp_server";
    t.push(`resource "${res}" "${d.tgt.name.replace(/-/g,"_")}" {
  gateway_id = konnect_ai_gateway.acme.id
  # name, config, targets: see the kongctl tab for the same entity
${d.vault?`  # token_vault = { provider = "${d.vault.name}" }, datastores = [{ name = "token-vault" }]\n`:""}  # access = { auth_strategies = ["${s.caller}-${oc?"auth":"keys"}"]${s.access==="subcg"?`, acls = { allow = ["${d.tgt.sub}"] }`:allowWhen(s,d)?`, acls = { allow_when = [${tfStr(allowWhen(s,d))}] }`:""} }
}`);
  } else {
    t.push(`resource "konnect_gateway_control_plane" "acme" {
  name         = "acme-apis"
  cluster_type = "CLUSTER_TYPE_CONTROL_PLANE"
  auth_type    = "pki_client_certs"
}`);
    d.groups.forEach(g=>t.push(`resource "konnect_gateway_consumer_group" "${g.name.replace(/-/g,"_")}" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  name             = "${g.name}"        # ${g.kind} · ${g.owner}
}`));
    const oc=d.auth.plugin==="openid-connect";
    t.push(`resource "konnect_gateway_plugin_${oc?"openid_connect":"key_auth"}" "auth" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  service          = { id = "<orders-api service id>" }
  config = {
${oc?`    issuer            = "${d.idp.issuer}/.well-known/openid-configuration"
    auth_methods      = ["bearer"]
    audience_required = [${audOf(s).startsWith('"')?audOf(s):`"${audOf(s)}"`}]
${d.cl||d.pr?`    credential_claim  = ["${d.credClaim}"]\n`:""}${d.cl&&d.groups.length?`    consumer_groups_claim = ["${d.idp.groups}"]\n`:""}    ssl_verify        = true`:`    key_names       = ["apikey"]\n    identity_realms = []`}
${d.pr?`    principals = { enabled = true, directory = "default"${prExtraTf(d)} }`:""}
  }
}`);
    if(s.access==="subcg") t.push(`resource "konnect_gateway_plugin_acl" "subscription" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  service          = { id = "<orders-api service id>" }
  config           = { allow = ["${d.tgt.sub}"], include_consumer_groups = true }
}`);
    if(allowWhen(s,d)) t.push(`resource "konnect_gateway_plugin_acl" "subscription" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  service          = { id = "<orders-api service id>" }
  config           = { allow_when = [${tfStr(allowWhen(s,d))}] }
}`);
    if(d.plans.includes("tier-cg")) t.push(`resource "konnect_gateway_plugin_rate_limiting_advanced" "tier_bronze" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  consumer_group   = { id = konnect_gateway_consumer_group.tier_bronze.id }
  config = { identifier = "${d.pr&&gw316(s)?"principal":"credential"}", limit = [100], window_size = [5], window_type = "fixed", strategy = "local", namespace = "tier-bronze" }
}`);
    if(d.plans.includes("bu-cg")) t.push(`resource "konnect_gateway_plugin_rate_limiting" "bu_${d.who.bu}" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  consumer_group   = { id = konnect_gateway_consumer_group.bu_${d.who.bu}.id }
  config           = { minute = 200, limit_by = "${d.pr&&gw316(s)?"principal":"credential"}", policy = "local" }
}`);
    if(d.plans.includes("tier-meta")) t.push(`resource "konnect_gateway_plugin_rate_limiting_advanced" "api_plan" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  service          = { id = "<${d.tgt.name} service id>" }
  config           = { identifier = "principal", limit = [10], window_size = [5], window_type = "fixed" }
  expressions      = { limit = ["principal.metadata.rl_per_5s"] }   # 3.16: limit read from principal metadata
}`);
    if(d.plans.includes("bu-meta")) t.push(`resource "konnect_gateway_plugin_rate_limiting" "bu_plan" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  config           = { minute = 60, limit_by = "principal", policy = "local" }
  expressions      = { minute = "principal.metadata.bu_rl_minute" }
}`);
  if(d.buExpr) t.push(`resource "konnect_gateway_plugin_analytics_dimensions" "business_unit" {
  control_plane_id = konnect_gateway_control_plane.acme.id
  config           = { dimensions = [{ name = "business_unit", value = "${d.buExpr}" }] }   # provider 3.33+
}`);
  }
  return {lang:"hcl",title:"Terraform",text:t.join("\n\n")};
}
