/** @import { Answers, Blueprint, Output } from "../types.d.ts" */
import { WHO } from "../data.mjs";
import { aigw24, aigwAtLeast, audOf, bearerKeys, claimCel, gw316, hitIdentifier, llmPartition } from "../rules.mjs";
import { allowWhen, prExtraYaml } from "../derive.mjs";

/* ---------- config generation ---------- */
/** @param {Answers} s @param {Blueprint} d @returns {Output} */
function genDeclarativePortal(s,d){
  const rl = d.plans.includes("app-cond");
  return {lang:"yaml",title:"deck gateway sync kong.yaml",text:`# deck gateway sync kong.yaml --konnect-control-plane-name acme-apis
_format_version: "3.0"
${d.co?`consumers:
  - username: ${d.who.name}             # application mapped to this Consumer in the portal
${rl?`    plugins:
      - name: rate-limiting-advanced
        config: { identifier: consumer, limit: [1000], window_size: [3600], window_type: fixed }
`:""}`:""}services:
  - name: ${d.tgt.name}
    url: http://orders.internal:8080
    routes: [{ name: orders, paths: [/orders] }]   # operations map to routes through the OpenAPI spec
plugins:
  - name: ace                           # Dev Portal access control for every API linked to this control plane
    config: { match_policy: if_present }
${rl&&!d.co?`  - name: rate-limiting-advanced        # per-application plan (principal ID = application ID)
    condition: 'principal.id == "<application id>"'
    config: { identifier: ${gw316(s)?"principal":"credential"}, limit: [1000], window_size: [3600], window_type: fixed }
`:""}${(s.analytics||[]).includes("prom")?`  - name: prometheus
    config: { status_code_metrics: true, latency_metrics: true }
`:""}${(s.analytics||[]).includes("otel")?`  - name: opentelemetry
    config:
      metrics: { endpoint: http://otel-collector:4318/v1/metrics, enable_request_metrics: true${gw316(s)?", enable_principal_attribute: true":""} }
`:""}`};
}
/** @param {Answers} s @param {Blueprint} d @returns {Output} */
function genDeclarativeAI1(s,d){
  const iss=d.idp?d.idp.issuer:"", g=d.groups, A=s.analytics||[];
  const cg=g.map(x=>{
    let plug="";
    if(x.name==="ai-tier-standard") plug=`
    plugins:
      - name: ai-rate-limiting-advanced    # AI team · one token budget per caller credential
        config:
          identifier: credential
          strategy: local
          tokens_count_strategy: total_tokens
          llm_providers: [{ name: openai, limit: [10000], window_size: [3600] }]`;
    return `  - name: ${x.name}            # ${x.kind} · ${x.owner}${plug}`;
  });
  const auth = d.auth.plugin==="openid-connect"?`      - name: openid-connect
        config:
          issuer: ${iss}/.well-known/openid-configuration
          auth_methods: [bearer]
          audience_required: [${audOf(s)}]
${d.cl||d.pr?`          credential_claim: [${d.credClaim}]\n`:""}${d.cl&&g.length?`          consumer_groups_claim: [${d.idp.groups}]\n          consumer_groups_optional: ${s.access!=="subcg"}\n`:""}${s.access==="claimacl"&&s.target!=="mcp"&&!claimCel(s)?`          authenticated_groups_claim: [${d.idp.groups}]\n`:""}${d.co?`          consumer_claim: [${d.credClaim||"sub"}]\n          consumer_by: [custom_id]\n`:""}${d.pr?`          principals: { enabled: true, directory: default, match_consumer_groups: true, error_on_miss: true${prExtraYaml(d)} }\n`:""}          cache_tokens_salt: change-me
          ssl_verify: true`:`      - name: key-auth
        config:
          key_names: [${s.caller==="employees"&&s.target==="models"?"apikey, x-api-key":"apikey"}]${s.caller==="employees"&&s.target==="models"?"   # x-api-key: Claude Code sends ANTHROPIC_API_KEY there":""}
${d.pr?"          identity_realms: []\n          principals: { enabled: true, directory: default }":"          hide_credentials: true"}`;
  let acl="";
  if(s.access==="subcg"&&s.target!=="mcp") acl=`\n      - name: acl\n        config: { allow: [${d.tgt.sub}], include_consumer_groups: true }`;
  if(s.access==="meta"||claimCel(s)) acl=`\n      - name: acl\n        config:\n          allow_when: ['${allowWhen(s,d)}']`;
  else if(s.access==="claimacl"&&s.target!=="mcp") acl=`\n      - name: acl\n        config: { allow: [${d.tgt.name}-users] }   # group names from authenticated_groups_claim`;
  let svc;
  if(s.target==="models") svc=`  - name: llm-${d.tgt.name}
    url: https://api.openai.com          # ai-proxy-advanced overrides the upstream
    routes: [{ name: ${d.tgt.name}, paths: [/v1/chat/completions] }]
    plugins:
${auth}${acl}
      - name: ai-proxy-advanced
        config:
          targets:
            - route_type: llm/v1/chat
              auth: { header_name: Authorization, header_value: "{vault://env/openai-auth-header}" }   # OPENAI_AUTH_HEADER="Bearer sk-...": a reference must be the whole value
              model: { provider: openai, name: gpt-4.1 }
              logging: { log_statistics: true, log_payloads: false }`;
  else if(s.target==="a2a") svc=`  - name: agent-${d.tgt.name}
    url: http://kongair-agent.internal:10000/
    routes: [{ name: ${d.tgt.name}, paths: [/agents/${d.tgt.name}] }]
    plugins:
${auth}${acl}
      - name: ai-a2a-proxy
        config: { logging: { log_statistics: true, log_payloads: false } }
      - name: post-function                # skill allowance from the JWT claim allowed_skills
        config:
          header_filter: ['kong.response.clear_header("Content-Length")']
          body_filter: ['<trim-agent-card.lua>']`;
  else svc=`  - name: mcp-${d.tgt.name}
    url: https://mcp.github.example/mcp
    routes: [{ name: ${d.tgt.name}, paths: [/mcp/github] }]
    plugins:
${auth}${acl}
      - name: ai-mcp-proxy
        config:
          mode: passthrough-listener
          logging: { log_statistics: true${s.access&&s.access!=="none"?", log_audits: true":""} }${s.access&&s.access!=="none"?"   # audits: one log entry per ACL decision":""}
${s.access==="claimacl"&&!claimCel(s)?`          acl_attribute_type: oauth_access_token\n          access_token_claim_field: .${d.idp.groups}\n          default_acl: [{ scope: tools, allow: [${d.tgt.sub}] }]`:s.access==="subcg"?`          include_consumer_groups: true\n          default_acl: [{ scope: tools, allow: [${d.tgt.sub}] }]`:"          # no tool ACLs"}${d.plans.includes("mcp-hits")?`
      - name: rate-limiting-advanced         # AI team · hit limit on the MCP path, per caller
        config: { identifier: ${hitIdentifier(s)}, limit: [100], window_size: [60], window_type: fixed, strategy: local, namespace: mcp-${d.tgt.name} }`:""}`;
  const glob=[];
  if(A.includes("prom")) glob.push(`  - name: prometheus\n    config: { ai_metrics: true, status_code_metrics: true }`);
  if(A.includes("otel")) glob.push(`  - name: opentelemetry\n    config:\n      metrics: { endpoint: http://otel-collector:4318/v1/metrics, enable_ai_metrics: true, enable_request_metrics: true${d.pr&&gw316(s)?", enable_principal_attribute: true":""} }`);
  if(d.buExpr) glob.push(`  - name: analytics-dimensions       # Konnect Explorer: analytics.business_unit\n    config: { dimensions: [{ name: business_unit, value: ${d.buExpr} }] }`);
  const consumers = d.co?`consumers:\n  - username: ${d.who.name}\n${d.auth.plugin==="key-auth"?"    keyauth_credentials: [{ key: \"<generated>\" }]\n":`    custom_id: "<${d.credClaim||"sub"} value>"\n`}${g.length?`    groups: [${g.map(x=>`{ name: ${x.name} }`).join(", ")}]\n`:""}`:"";
  return {lang:"yaml",title:"deck gateway sync kong.yaml",text:`# deck gateway sync kong.yaml ${s.deploy==="konnect"?"--konnect-control-plane-name acme-ai":"\n# needs a database-backed control plane: DB-less nodes take the same file with POST /config"+""}
# Kong Gateway ${s.version||"3.16"} + AI plugins (AI Gateway 1.x)
_format_version: "3.0"
${cg.length?`consumer_groups:\n${cg.join("\n")}\n`:""}${consumers}services:
${svc}
${glob.length?`plugins:\n${glob.join("\n")}\n`:""}`};
}
/** @param {Answers} s @param {Blueprint} d @returns {Output} */
export function genDeclarative(s,d){
  if(d.portal) return genDeclarativePortal(s,d);
  if(d.ai1) return genDeclarativeAI1(s,d);
  const iss = d.idp?d.idp.issuer:"";
  if(d.ai){
    const strat = d.auth.plugin==="openid-connect"
      ? `  - ref: ${s.caller}-auth
    name: ${s.caller}-auth
    display_name: ${WHO[s.caller].label}s
    type: openid-connect
    config:
      issuer: ${iss}/.well-known/openid-configuration
      auth_methods: [bearer]
      audience_required: [${audOf(s)}]
${d.cl||d.pr?`      credential_claim: [${d.credClaim}]\n`:""}${d.cl&&d.groups.length?`      consumer_groups_claim: [${d.idp.groups}]\n      consumer_groups_optional: ${s.access!=="subcg"}\n`:""}${d.co?`      consumer_claims: [[${d.credClaim||"sub"}]]\n      consumer_by: [custom_id]\n`:""}${d.pr?`      principals: { enabled: true, directory: default, match_consumer_groups: true, error_on_miss: true${prExtraYaml(d)} }\n`:""}${d.vault&&d.vault.protect?`      client_id: [kong-vault-enrollment]   # public client: redirect URI https://<gateway>/_vault/callback/initiate (enrollment sign-in)\n`:""}      cache_tokens_salt: change-me
      ssl_verify: true${d.vault&&d.vault.protect?`
    token_vault: { enable_credential_manager: true }   # enrollment protection + self-service connectors page
    datastores: [{ name: token-vault }]`:""}`
      : `  - ref: ${s.caller}-keys
    name: ${s.caller}-keys
    display_name: ${WHO[s.caller].label} API keys
    type: key-auth
    config:
      key_names: [${bearerKeys(s)?"apikey, x-api-key, authorization":s.caller==="employees"&&s.target==="models"?"apikey, x-api-key":"apikey"}]${bearerKeys(s)?"   # x-api-key: Claude Code · authorization: Codex, Copilot, Cursor\n      header_auth_schemes: [Bearer]   # AI Gateway 2.4: strips \"Bearer \" from the value":s.caller==="employees"&&s.target==="models"?"   # x-api-key: Claude Code sends ANTHROPIC_API_KEY there":""}${d.pr?"\n      principals: { enabled: true, directory: default, error_on_miss: true }":s.target==="mcp"?"":"\n      hide_credentials: true"}`;  // ai-mcp-proxy needs the credential: the converter overrides hide_credentials to false
    // AI Consumers can't list groups: membership is declared on the group (consumers: [refs])
    const cgs = d.groups.map(g=>`  - { ref: ${g.name}, name: ${g.name}, display_name: "${g.kind} · ${g.owner}"${d.co?`, consumers: [${d.who.name}]`:""} }`).join("\n");
    const cons = d.co?`    consumers:
      - ref: ${d.who.name}
        name: ${d.who.name}
        display_name: ${d.who.name}
        type: ${d.auth.plugin==="key-auth"?"api-key":"oauth"}
${d.auth.plugin==="key-auth"?"":`        custom_id: "<${d.credClaim||"sub"} value>"\n`}`:"";
    const pol=[];
    if(d.plans.includes("llm")) pol.push(`  - ref: llm-usage-plans          # global · AI team
    name: llm-usage-plans
    display_name: LLM usage plans
    type: ai-rate-limiting-advanced
    global: true
    config:
${aigw24(s)?"":"      identifier: credential\n"}      strategy: local                # one count per data plane node: use redis with several nodes
      policies:
        - match: [{ type: consumer_group, key: name, values: [ai-tier-standard] },
                  ${llmPartition(s)}]
          window_type: calendar
          limits: [{ limit: 50, period: month, month_day: 1, tokens_count_strategy: cost }]   # 50 USD per caller per month, from the 1st
        - match: [{ type: consumer_group, key: name, values: [ai-tier-standard] },
                  ${llmPartition(s)}]
          window_type: sliding
          limits: [{ limit: 200000, window_size: 60, tokens_count_strategy: total_tokens }]   # burst cap per minute`);
    if(s.target==="a2a") pol.push(`  - ref: trim-agent-card          # skill allowance from the JWT claim allowed_skills
    name: trim-agent-card
    display_name: Trim agent card skills
    type: post-function
    config:
      header_filter: ['kong.response.clear_header("Content-Length")']
      body_filter: ['<trim-agent-card.lua>']`);
    if(d.plans.includes("mcp-hits")) pol.push(`  - ref: mcp-hit-limit            # AI team · hit limit on the MCP path, per caller
    name: mcp-hit-limit
    display_name: MCP hit limit
    type: rate-limiting-advanced
    config: { identifier: ${hitIdentifier(s)}, limit: [100], window_size: [60], window_type: fixed, strategy: local, namespace: mcp-${d.tgt.name} }   # local: per node`);
    if((s.analytics||[]).includes("prom")) pol.push(`  - ref: metrics\n    name: metrics\n    display_name: Metrics\n    type: prometheus\n    global: true\n    config: { ai_metrics: true, status_code_metrics: true }`);
    const allow = s.access==="subcg"?`, acls: { allow: [${d.tgt.sub}] }`
      :s.access==="meta"?`, acls: { allow_when: ['${allowWhen(s,d)}'] }`
      :claimCel(s)?`, acls: { allow_when: ['${allowWhen(s,d)}'] }`:"";
    const stratName = d.auth.plugin==="openid-connect"?`${s.caller}-auth`:`${s.caller}-keys`;
    const mcpSlug = d.tgt.name.replace(/-tools$/,"");
    let ent;
    if(s.target==="models") ent=`    models:
      - ref: ${d.tgt.name}
        name: ${d.tgt.name}
        display_name: ${d.tgt.name}
        type: model
        capabilities: [generate]
        formats: [{ type: openai }]
        config: { route: { paths: [/v1], model: { body_param: model, values: [${d.tgt.name}] } } }
        targets: [{ name: gpt-4.1, provider: openai, config: { type: openai${d.plans.includes("llm")||(s.analytics||[]).includes("cost")?", input_cost: 2, output_cost: 8":""} } }]${d.plans.includes("llm")||(s.analytics||[]).includes("cost")?"   # USD per 1M tokens: use your contract prices":""}
        access: { auth_strategies: [${stratName}]${allow} }`;
    else if(s.target==="a2a") ent=`    agents:
      - ref: ${d.tgt.name}
        name: ${d.tgt.name}
        display_name: ${d.tgt.name}
        type: a2a
        config: { url: http://kongair-agent.internal:10000/, route: { paths: [/agents/${d.tgt.name}] } }   # A2A statistics are logged by default
        access: { auth_strategies: [${stratName}]${allow} }
        policies: [trim-agent-card]`;
    else ent=`    mcp_servers:
      - ref: ${d.tgt.name}
        name: ${d.tgt.name}
        display_name: ${d.tgt.name}
        type: passthrough-listener
        config: { url: https://mcp.${mcpSlug}.example/mcp, route: { paths: [/mcp/${mcpSlug}] }${s.access&&s.access!=="none"&&s.access!=="rules"?", logging: { audits: true }":""} }${s.access&&s.access!=="none"&&s.access!=="rules"?"   # audits: one log entry per ACL decision":""}${d.vault?`
        datastores: [{ name: token-vault }]
        token_vault: { provider: ${d.vault.name}${d.vault.subject==="api_key"?", subject_token_type: api_key":""} }   # ${d.vault.mode==="user"?"each caller's own":"shared"} ${d.vault.label} credential`:""}
        access:
          auth_strategies: [${stratName}]
          acl_attribute_type: ${s.access==="claimacl"&&!claimCel(s)?"oauth_access_token":"consumer"}${s.access==="subcg"?`
          acls: { allow: [${d.tgt.sub}] }`:""}${s.access==="meta"||claimCel(s)?`
          acls: { allow_when: ['${allowWhen(s,d)}'] }`:""}${s.access==="claimacl"&&!claimCel(s)?`
          access_token_claim_field: .${d.idp.groups}
          default_tool_acls: { allow: [${d.tgt.name}-users] }`:""}${d.plans.includes("mcp-hits")?`
        policies: [mcp-hit-limit]`:""}`;
    if(s.deploy==="self"){
      // deck ai sync reads the flat AI Gateway entity model (ai-deck-converter input): no ai_gateways wrapper, no refs,
      // group membership listed on the consumer, providers declared as model_providers.
      const flat = (/** @type {string} */ x) => x.replace(/- ref: (\S+)([^\n]*)\n\s+name: \S+/g, "- name: $1$2").replace(/^ {4}/gm, "");
      const ents = flat(ent)
        .replace(/ model: \{ body_param: model, values: (\[[^\]]*\]) \}/, " model: { values: $1 }")
        .replace(s.target==="mcp"?/config: \{ url: (\S+), route:/:/$^/, "upstream_url: $1\n    config: { route:");
      const consSelf = d.co?`consumers:
  - name: ${d.who.name}
    type: ${d.auth.plugin==="key-auth"?"api-key":"oauth"}
${d.auth.plugin==="key-auth"?`    credentials: [{ name: ${d.who.name}-key, type: api-key, api_key: "<generated key>" }]   # stored as is: key-auth credentials don't resolve vault references\n`:`    custom_id: "<${d.credClaim||"sub"} value>"\n`}${d.groups.length?`    consumer_groups: [${d.groups.map(g=>g.name).join(", ")}]\n`:""}`:"";
      const cgsSelf = d.groups.map(g=>`  - { name: ${g.name}, display_name: "${g.kind} · ${g.owner}" }`).join("\n");
      const prov = s.target==="models"?`model_providers:
  - name: openai
    type: openai
    config: { auth: { type: basic, headers: [{ name: Authorization, value: "{vault://env/openai-auth-header}" }] } }   # OPENAI_AUTH_HEADER="Bearer sk-..." on the data plane
`:"";
      return {lang:"yaml",title:"deck ai sync aigw.yaml",text:`# deck ai sync aigw.yaml   (self-managed; preview the lowered config with: deck file ai2kong -s aigw.yaml)
# needs a database-backed control plane: DB-less nodes take the converted file with POST /config
auth_strategies:
${flat(strat.replace(/^/gm,"    ")).replace(/^/gm,"")}
${cgsSelf?`consumer_groups:\n${cgsSelf}\n`:""}${consSelf}${pol.length?`policies:\n${flat(pol.join("\n").replace(/^/gm,"    "))}\n`:""}${prov}${ents}`};
    }
    return {lang:"yaml",title:"kongctl apply -f aigw.yaml",text:`# kongctl apply -f aigw.yaml
ai_gateways:
  - ref: aigw
    name: acme-aigw
    display_name: ACME AI Gateway
${aigwAtLeast(s,3)?`    min_runtime_version: "${s.version}"\n`:""}${s.access==="rules"?`    settings:
      access_policy_engine: { enabled: true }   # deny by default: create the allow rules first (Konnect API tab)
`:""}${d.vault?`    datastores:
      - ref: token-vault
        name: token-vault
        display_name: Token Vault
        type: token-vault
        config:
          directory: default
          current_version: v1
          keys: [{ version: v1, key: "{vault://env/token-vault-key-v1}" }]   # TOKEN_VAULT_KEY_V1 = vault-private.pem on the data planes
`:""}${s.target==="models"?`    model_providers:
      - ref: openai
        name: openai
        display_name: OpenAI
        type: openai
        config: { auth: { type: basic, headers: [{ name: Authorization, value: "{vault://env/openai-auth-header}" }] } }   # OPENAI_AUTH_HEADER="Bearer sk-..." on the data planes
`:""}    auth_strategies:
${strat.replace(/^/gm,"  ")}
${cgs?`    consumer_groups:\n${cgs.replace(/^/gm,"  ")}\n`:""}${cons}${pol.length?`    policies:\n${pol.join("\n").replace(/^/gm,"  ")}\n`:""}${ent}`};
  }
  // API gateway decK
  const cg=[];
  for(const g of d.groups){
    let plug="";
    if(g.kind==="tier"&&g.owner==="API owner") plug=`\n    plugins:\n      - name: rate-limiting-advanced\n        config: { identifier: ${d.pr&&gw316(s)?"principal":d.pr||d.cl?"credential":"consumer"}, limit: [100], window_size: [5], window_type: fixed, strategy: local, namespace: ${g.name} }`;
    if(g.owner==="Org admin"&&g.kind==="tier") plug=`\n    plugins:\n      - name: rate-limiting\n        config: { minute: 200, limit_by: ${d.pr&&gw316(s)?"principal":d.pr||d.cl?"credential":"consumer"}, policy: local }`;
    cg.push(`  - name: ${g.name}            # ${g.kind} · ${g.owner}${plug}`);
  }
  const authPlug = d.auth.plugin==="openid-connect"?`      - name: openid-connect
        config:
          issuer: ${iss}/.well-known/openid-configuration
          auth_methods: [bearer]
          audience_required: [${audOf(s)}]
${d.cl||d.pr?`          credential_claim: [${d.credClaim}]\n`:""}${d.cl&&d.groups.length?`          consumer_groups_claim: [${d.idp.groups}]\n          consumer_groups_optional: ${s.access!=="subcg"}\n`:""}${s.access==="claimacl"&&!claimCel(s)?`          authenticated_groups_claim: [${d.idp.groups}]\n`:""}${d.co?`          consumer_claim: [${d.credClaim||"sub"}]\n          consumer_by: [custom_id]\n`:""}${d.pr?`          principals: { enabled: true, directory: default, match_consumer_groups: true, error_on_miss: true${prExtraYaml(d)} }\n`:""}          cache_tokens_salt: change-me
          ssl_verify: true`:`      - name: key-auth
        config:
          key_names: [apikey]
${d.pr?"          identity_realms: []\n          principals: { enabled: true, directory: default }":"          hide_credentials: true"}`;
  let acl="";
  if(s.access==="subcg") acl=`\n      - name: acl\n        config: { allow: [${d.tgt.sub}], include_consumer_groups: true }`;
  if(s.access==="meta"||claimCel(s)) acl=`\n      - name: acl\n        config:\n          allow_when: ['${allowWhen(s,d)}']`;
  else if(s.access==="claimacl") acl=`\n      - name: acl\n        config: { allow: [${d.tgt.name}-users] }   # group names from authenticated_groups_claim`;
  const glob=[];
  const metaNote=d.plans.some(p=>p==="tier-meta"||p==="bu-meta")?"# needs decK 1.69+ (plugin expressions)\n":"";
  const apiPlan=d.plans.includes("tier-meta")?`
      - name: rate-limiting-advanced         # API owner · limit read from principal metadata, 10 when it's missing
        config: { identifier: principal, limit: [10], window_size: [5], window_type: fixed, strategy: local, namespace: ${d.tgt.name}-plan }
        expressions: { limit: ["principal.metadata.rl_per_5s"] }`:"";
  if(d.plans.includes("bu-meta")) glob.push(`  - name: rate-limiting                  # Org admin · limit read from principal metadata, 60 when it's missing
    config: { minute: 60, limit_by: principal, policy: local }
    expressions: { minute: principal.metadata.bu_rl_minute }`);
  if((s.analytics||[]).includes("prom")) glob.push(`  - name: prometheus\n    config: { status_code_metrics: true, latency_metrics: true }\n  - name: http-log                   # identity labels for Grafana (Vector log_to_metric)\n    config:\n      http_endpoint: http://vector.observability:8686/\n      custom_fields_by_lua:\n        user: "${d.co?"local c = kong.client.get_consumer(); if c then return c.username end; local cr = kong.client.get_credential(); return cr and cr.id":"local c = kong.client.get_credential(); return c and c.id"}"\n        bu: "${d.buExpr?(d.pr?"local p = kong.client.get_principal(); return p and p.metadata and p.metadata.bu":"local t = kong.client.get_jwt_token_payload(); return t and t.department"):"local gs = kong.client.get_consumer_groups() or {}; for _, g in ipairs(gs) do if g.name:sub(1,3) == 'bu-' then return g.name end end"}"`);
  if((s.analytics||[]).includes("otel")) glob.push(`  - name: opentelemetry\n    config:\n      metrics: { endpoint: http://otel-collector:4318/v1/metrics, push_interval: 5, enable_request_metrics: true${d.pr&&gw316(s)?", enable_principal_attribute: true":""} }`);
  if(d.buExpr) glob.push(`  - name: analytics-dimensions       # Konnect Explorer: analytics.business_unit\n    config: { dimensions: [{ name: business_unit, value: ${d.buExpr} }] }`);
  const consumers = d.co?`consumers:\n  - username: ${d.who.name}\n${d.auth.plugin==="key-auth"?"    keyauth_credentials: [{ key: \"<generated>\" }]\n":`    custom_id: "<${d.credClaim||"sub"} value>"\n`}${d.groups.length?`    groups: [${d.groups.map(g=>`{ name: ${g.name} }`).join(", ")}]\n`:""}`:"";
  return {lang:"yaml",title:"deck gateway sync kong.yaml",text:`# deck gateway sync kong.yaml ${s.deploy==="konnect"?"--konnect-control-plane-name acme-apis":"\n# needs a database-backed control plane: DB-less nodes take the same file with POST /config"}
${metaNote}_format_version: "3.0"
${cg.length?`consumer_groups:\n${cg.join("\n")}\n`:""}${consumers}services:
  - name: ${d.tgt.name}
    url: http://orders.internal:8080
    tags: [order-management]
    routes: [{ name: orders, paths: [/orders], tags: [order-management] }]
    plugins:
${authPlug}${acl}${apiPlan}
${glob.length?`plugins:\n${glob.join("\n")}\n`:""}`};
}
