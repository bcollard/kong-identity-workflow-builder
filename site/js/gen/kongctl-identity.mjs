/** @import { Answers, Blueprint, Output } from "../types.d.ts" */
import { principalType } from "../rules.mjs";

/** The same Kong Identity setup with kongctl: a script that writes the files and applies them in order. The gateway file comes after.
 *  @param {Answers} s @param {Blueprint} d @returns {Output} */
export function genKongctlIdentity(s,d){
  if(d.portal) return {lang:"bash",title:"kongctl identity",text:""};
  /** One-line YAML: a scalar, and a mapping. @type {(v: unknown) => string} */
  const q=v=>/^[A-Za-z][\w.-]*$/.test(String(v))&&!/^(true|false|null|yes|no|on|off)$/i.test(String(v))?String(v):JSON.stringify(v);
  /** @type {(o: object) => string} */
  const inl=o=>"{ "+Object.entries(o).map(([k,v])=>`${k}: ${Array.isArray(v)?`[${v.map(x=>q(x)).join(", ")}]`:typeof v==="object"?inl(v):typeof v==="string"?q(v):v}`).join(", ")+" }";
  const ki=s.idp==="ki", dir=d.pr||d.vault, v=d.vault, managed=!!(d.jit||v), rules=s.access==="rules", who=d.who.name, me=s.caller==="employees"?who:"<client_id>";
  const o=[`# kongctl 1.33+ · log in first: kongctl login (or set KONGCTL_DEFAULT_KONNECT_PAT)`];
  if(managed) o.push(`# 1. Directory: kongctl must manage it to add trusted IdPs and Token Vault objects.
# Adopt the existing "default" directory. Skip this line if you have none: the apply below creates it
kongctl adopt identity directory default --namespace acme-identity
cat > directory.yaml <<'EOF'
_defaults: { kongctl: { namespace: acme-identity } }
identity:
  directories:
    - ref: directory
      name: default
      allow_all_control_planes: true   # if you adopted a directory limited to some control planes, keep its own values here and below
      vault: { enabled: true }         # must be on before its keys, providers and trusted IdPs are planned
EOF
kongctl apply -f directory.yaml`);
  if(v) o.push(`# Vault key: Konnect keeps the public half, the data planes keep vault-private.pem (never commit it)
openssl genrsa -out vault-private.pem 2048 && openssl rsa -in vault-private.pem -pubout -out vault-public.pem`);
  const env=[]; if(v&&(v.auth==="client"||v.auth==="custom")) env.push(`export UPSTREAM_CLIENT_SECRET="<oauth app client secret>"`); if(v&&v.auth==="static") env.push(`export UPSTREAM_API_KEY="<upstream api key>"`);
  if(env.length) o.push(`# Secrets are read at apply time and never written to the file\n${env.join("\n")}`);
  const y=["_defaults: { kongctl: { namespace: acme-identity } }","identity:"];
  if(ki){
    y.push(`  auth_servers:
    - ref: acme
      name: acme
      audience: kong-gateway
      scopes:
        - { ref: invoke, name: ${d.aiAny?"llm.invoke":"orders.read"}, enabled: true }`);
    const cl=[];
    if(s.target==="a2a") cl.push(["allowed-skills","allowed_skills","skills"]);
    if(d.cl&&d.groups.length) cl.push(["groups","groups","groups"]);
    if(cl.length) y.push(`      claims:                          # templated from the client labels\n`+cl.map(([ref,n,l])=>`        - ref: ${ref}-claim
          name: ${n}
          value: '\${ .Client.Labels.${l} | default "" | splitList "." | toJson }'
          include_in_token: true
          include_in_all_scopes: true
          enabled: true`).join("\n"));
    y.push(`      clients:
        - ref: ${who}-client
          name: ${who}
          grant_types: [client_credentials]
          response_types: [token]
          allow_scopes: [!ref invoke#id]
          labels: ${inl(Object.assign({app:who},s.target==="a2a"?{skills:"search_flights.get_booking"}:{}))}`);
  }
  if(dir){
    y.push(`  directories:\n    - ref: directory`);
    y.push(managed?`      name: default\n      allow_all_control_planes: true`:`      _external: { selector: { matchFields: { name: default } } }   # the existing directory, left as is`);
    if(v){
      const P=[`            template_name: ${v.tpl}`,`            credential_type: ${v.mode==="shared"?"shared":"user"}`];
      if(v.auth==="client"||v.auth==="custom") P.push(`            client_id: "<oauth app client id>"`,`            client_secret: !secret { source: !env UPSTREAM_CLIENT_SECRET }`);
      if(v.auth==="custom") P.push(`            authorization_endpoint: https://auth.internal.example/authorize`,`            token_endpoint: https://auth.internal.example/token`);
      if(v.auth==="static") P.push(`            shared_credentials:\n              - { ref: upstream-key, secret: !secret { source: !env UPSTREAM_API_KEY } }`);
      y.push(`      vault:
        enabled: true
        keys:
          - { ref: vault-v1, name: v1, public_key: !file vault-public.pem }
        providers:
          - ref: upstream
            name: ${v.name}
${P.join("\n")}`);
    } else if(managed) y.push(`      vault: { enabled: true }`);
    if(d.jit||(v&&v.subject==="access_token")) y.push(`      trusted_idps:
        - ref: ${s.idp}-idp
          issuer_url: ${ki?"!env KI_ISSUER":d.idp.issuer}   # must equal the token's iss
          display_name: ${d.idp.label}
          vault_access_enabled: ${!!(v&&v.subject==="access_token")}${d.jit?`
          jit_provisioning_enabled: true   # principals are created on the first call
          jit:
            mapping: ${inl(d.jit.mapping)}`:""}`);
    const pr=[];
    if(d.pr&&!d.jit) pr.push(`        - ref: ${who}
          display_name: ${who}${principalType(s)?`\n          type: ${principalType(s)}`:""}
          metadata: ${inl(d.meta)}
${s.cred==="apikey"?`          api_keys:\n            - { ref: ${who}-key, type: v1, name: ${who} }   # generated: saved by --secret-output-dir`
  :`          identities:\n            - ${ki?`{ ref: ${who}-login, type: auth_server_client, auth_server_id: !ref acme#id, client_id: !ref ${who}-client#id }`
    :`{ ref: ${who}-login, type: oidc, issuer: "${d.idp.issuer}", claim: { name: ${d.credClaim}, value: ${q(me)} } }`}`}`);
    if(d.actor) pr.push(`        - ref: ${d.actor.name}                # the agent acting for the employee; approved is what the ACL checks
          display_name: ${d.actor.name}
          type: agent
          metadata: { approved: true }
          identities:
            - { ref: ${d.actor.name}-login, type: oidc, issuer: "${d.idp.issuer}", claim: { name: ${d.actor.id}, value: "${d.actor.claim?"<agent client_id>":"<agent sub>"}" } }`);
    if(pr.length) y.push(`      principals:\n${pr.join("\n")}`);
    if(rules) y.push(`      groups:
        - ref: users
          name: ${d.tgt.name}-users
          type: group${d.jit?`   # members come from the ${d.idp.groups} claim (JIT)`:`
          memberships:
            - { ref: ${who}-member, member: { type: principal, id: !ref ${who}#id } }`}`);
  }
  if(rules) y.push(`policies:
  acls:                                # allow rule first: the gateway file turns the engine on
    - ref: users-rule
      display_name: ${d.tgt.name}-users
      type: definition
      effect: allow
      anchor: { type: group, directory_id: !ref directory#id, id: !ref users#id }
      resources: [${s.target==="mcp"?`{ type: McpServer, name: ${d.tgt.name} }`:`{ type: Model, model_id: ${d.tgt.name} }`}]`);
  const gen=ki||(d.pr&&s.cred==="apikey"), flag=gen?" --secret-output-dir ./private-keys":"";
  const ya=y.join("\n"), two=ki&&/!env KI_ISSUER/.test(ya);
  if(two){   // the trusted IdP needs the issuer URL, known once the auth server exists
    const i=ya.indexOf("\n  directories:");
    o.push(`# ${managed?2:1}. Auth server and client. The client secret is saved in ./private-keys: keep it out of Git
cat > auth-server.yaml <<'EOF'
${ya.slice(0,i)}
EOF
kongctl apply -f auth-server.yaml${flag}
export KI_ISSUER=$(kongctl get identity auth-servers -o json | jq -r '.[] | select(.name=="acme") | .issuer')`);
  }
  o.push(`# ${(managed?2:1)+(two?1:0)}. ${dir?"Kong Identity objects":"Auth server and client"}${gen&&!two?`. Generated secrets are saved in ./private-keys: keep them out of Git`:""}
cat > identity.yaml <<'EOF'
${ya}
EOF
kongctl apply -f identity.yaml${two?"":flag}`);
  const tok=`export KONNECT_API=https://us.api.konghq.com   # your region; the calls below use the same token\nexport H="Authorization: Bearer $KONNECT_TOKEN"`, api=[];
  const DIRID=`DIR=$(curl -s $KONNECT_API/v2/directories -H "$H" | jq -r '.data[] | select(.name=="default") | .id')`;
  if(v&&v.mode==="shared"&&v.auth!=="static") api.push(`# Shared credential: admin enrollment (open the URL once and authorize the shared ${v.label} account)
PROV=$(curl -s $KONNECT_API/v2/directories/$DIR/vault/providers -H "$H" | jq -r '.data[] | select(.name=="${v.name}") | .id')
curl -s -X POST $KONNECT_API/v2/directories/$DIR/vault/providers/$PROV/credentials -H "$H" -H 'content-type: application/json' -d '{}' | jq -r .enrollment_url`);
  if(s.caller==="agents"&&d.pr&&!d.jit&&s.deploy==="konnect") api.push(`# Register the calling agent in Konnect Catalog (beta) and link its principal
P=$(curl -s "$KONNECT_API/v2/directories/$DIR/principals?page%5Bsize%5D=100" -H "$H" | jq -r '[.data[] | select(.display_name=="${who}")][0].id')
A=$(curl -s -X POST "$KONNECT_API/v1/agents?create_version=false" -H "$H" -H 'content-type: application/json' \\
  -d '{"source_type":"manual","slug":"${who}","display_name":"${who}"}' | jq -r .id)
curl -s -X POST $KONNECT_API/v1/agents/$A/principals -H "$H" -H 'content-type: application/json' \\
  -d '{"principal_id":"'$P'","directory_id":"'$DIR'"}'`);
  if(api.length) o.push(`# No kongctl resource for the rest: Konnect API calls\n${tok}\n${DIRID}`,...api);
  o.push(`# Then apply the gateway configuration (${d.ai?s.deploy==="konnect"?"kongctl · gateway":"deck ai sync":"decK"} tab)`);
  return {lang:"bash",title:"kongctl identity",text:o.join("\n\n")};
}
