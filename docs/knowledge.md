# Knowledge behind the builder

Product facts the wizard relies on. Versions: Kong Gateway 3.15 / 3.16 / 3.17 (incl. AI plugins, "AI Gateway 1.x"), AI Gateway 2.2 / 2.3 / 2.4, Konnect.
Checked on 2027-01-02: Kong Gateway 3.17.0.0 and AI Gateway 2.4.2 are the latest releases. AI Gateway 2.2 is the stable release
(supported until 2027-03-30); 2.3 is a rolling release whose support ended on 2026-12-04; 2.4 is the current rolling release
(docs `_data/products/ai-gateway.yml`, version support policy). The version step picks 2.4, 2.3 or 2.2 for AI Gateway 2.x.
Each fact names its source: Kong docs (developer.konghq.com), the Kong Gateway source, the Konnect Terraform
provider, or a lab run (`lab-verified`). Check the source before changing a rule in `site/index.html`.

## Identity records

The wizard's "identity record" step decides where Kong finds the caller and its groups.

| Record | What Kong stores | Groups come from | Needs |
|---|---|---|---|
| Token claims | Nothing | A token claim (`consumer_groups_claim`) mapped to existing Consumer Groups by name or UUID | Any OIDC issuer |
| Kong Identity principals | Principal in a Konnect directory: identities, credentials (API keys, basic auth), metadata | `metadata.consumer_groups` (names or UUIDs, `lab-verified`) | Konnect control plane and data planes, Gateway 3.15+ |
| Consumers | One entity per caller per control plane | Consumer membership | Nothing |

### Token claims (virtual credentials)

- `openid-connect` with `credential_claim` (default `["sub"]`) sets `ctx.authenticated_credential = { id = <claim> }`
  when no Consumer was mapped. Consumer mapping only runs if `consumer_claim` is set. `consumer_claims` (array of paths)
  already exists in 3.16, with `consumer_claim` deprecated. `credential_claims` (array of paths, first match wins) arrives in
  Gateway 3.17 and AI Gateway 2.3; `credential_claim` becomes its deprecated shorthand (removal in 4.0) and the control
  plane strips `credential_claims` for older data planes (Kong source). The builder keeps `credential_claim`.
- `consumer_groups_claim` runs independently of Consumer mapping. An array claim is matched element by element, by name
  or UUID; unknown names are skipped. If none match, the request gets 403 unless `consumer_groups_optional: true`.
  Principal groups (`match_consumer_groups`) replace it when the principal has any (Kong source).
- `authenticated_groups_claim` only sets `ctx.authenticated_groups` for the ACL plugin: it never creates Consumer Group
  membership, so Consumer-Group-scoped plugins don't fire from it (Kong source). AI Gateway auth strategies don't document
  it; the config is passed through to the plugin as is.

### Kong Identity principals

- A principal is the identity of an external client, workload or human calling a gateway. It is not a Konnect user.
- One directory per region. The data plane looks principals up over mTLS (`/<directory>/v2/authenticate` and
  `fetch-principal`) and caches them for the lower of the directory TTL (600 s by default) and `db_cache_ttl`; misses
  are cached 60 s at most (the directory also sets `negative_ttl_secs`, 600 s by default; its effect on the data plane
  isn't measured). The docs limit uncached lookups to 100/s per directory.
- `metadata.consumer_groups` entries resolve by UUID or by name in the data plane; the docs only promise UUIDs, so
  generated metadata should switch to UUIDs if names stop resolving (Kong source).
- Identity types: `oidc {issuer, claim{name,value}}` for tokens from any IdP; `auth_server_client {auth_server_id, client_id}`
  for Kong Identity clients; `control_plane_consumer`; `custom`. No certificate (mTLS) identity type.
- Principal `kind` is `agent` (deployed AI agent), `user` (human) or `principal` (default), immutable after creation. `type` is the
  deprecated name: the builder sends `kind` in the API and Terraform tabs (provider 3.32+); kongctl 1.33 still calls it `type`.
  Other principal fields: `active` (inactive principals are treated as nonexistent; portal principals can't be deactivated),
  read-only `groups` and `provisioned_by` (`konnect_user`, `developer_portal`, `trusted_idp`). Metadata: at most 50 keys,
  values are bool, string, int or arrays of strings/ints.
- Directories also hold principal groups (with group API keys), principal basic-auth credentials and trusted IdPs
  (`issuer_url`, `jwks_uri`, JIT provisioning with claim mapping).
- `openid-connect` looks the principal up by issuer + `principals.principal_claim` (default `sub`): the principal's `oidc`
  identity must use the same claim name, so the builder sets `principal_claim` whenever the caller claim isn't `sub`
  (Keycloak `preferred_username`, Entra `preferred_username`/`azp`, AD FS `upn`/`appid`). No match → 401
  (`error_on_miss`, default true); `error_on_miss: false` continues without a principal. Without `principals.enabled`
  the caller is only a credential (the `credential_claim` value) (`openid-connect/handler.lua` `lookup_ki_principal`).
- Claims and principal on one request (`openid-connect/handler.lua`, source-verified 2027-01-02): one plugin run (priority 1050)
  verifies the token, looks up the principal (sending the `principals.jit` claims), resolves the actors, then attaches Consumer
  Groups: `metadata.consumer_groups` overrides `consumer_groups_claim`, which is read only when the principal has none. `acl`
  (950), `access-policy-engine` (940) and the AI rate limits (905) run after it, so CEL can read `principal.*` and
  `access_token.claims.*` together (AI Gateway 2.4, Kong Gateway 3.17).
- Automatic user provisioning (JIT, AI Gateway 2.3.0 and Kong Gateway 3.17 changelogs):
  - gateway: `principals.jit.claims` (named claims) or `principals.jit.all_claims` sends token claims with the lookup.
    By default only the lookup claim goes, so a JIT principal gets no metadata;
  - Konnect: the trusted IdP decides. `jit_provisioning_enabled` (default true; console "Automatic user provisioning")
    creates a principal when none matches issuer + `jit.mapping.identifier` (default `sub`, must equal the gateway's
    `principal_claim`). `jit.mapping` sets `display_name`, `email` (custom identity; an existing principal with that
    email adopts the login), `groups` (Kong Identity groups, created if missing, max 100) and `metadata` (key → claim,
    max 64; console "Set metadata"). On an existing principal the mapped metadata keys are rewritten on each lookup and
    the others kept (Konnect UI strings, AI Gateway 2.3.0 changelog: "provisions or updates");
  - `vault_access_enabled` is separate (default false): a trusted IdP used only for gateway callers leaves it off.
    Trusted IdPs still need `vault_enabled: true` on the directory: without it Konnect answers 403 "Token vault is not
    enabled for this directory" on `/trusted-idps` (`lab-verified` 2026-11-27);
  - IdP changes reach the gateway only when the cached principal expires: directory `ttl_secs` / `negative_ttl_secs`
    (default 600, minimum 300). A group added in Keycloak opened access 305 s after the change with `ttl_secs: 300`;
  - turning provisioning off keeps existing JIT principals working; an unknown user gets 401 (`error_on_miss`);
  - lab note: on 2026-11-27 Konnect started sending an `ai_gateway_settings` entity that an `aigw-master` build cached
    from before 2026-11-26 rejects ("unknown delta type"): the node loads no config and answers 404. Pull a fresh image;
  - `jit.mapping.groups` puts the principal in Kong Identity groups named by a claim (string or array; missing groups
    are created; 100 per token). These are not Consumer Groups: `match_consumer_groups` reads only
    `metadata.consumer_groups` (`openid-connect/handler.lua`). The gateway sees them as `principal.groups`, a list of
    `{id, type}` with no names: CEL in `condition` / `allow_when` (AI Gateway 2.3.0) needs the group UUID
    (`principal.groups.exists(g, g.id == "<uuid>")`), and the analytics payload carries the same list. On 2.4 the
    access-policy-engine (Cedar) uses them as the principal's parents. A group has `type` `group` or `team` (a team can
    have a manager), metadata and its own API keys;
    `lab-verified` 2026-11-27 (2.4.0): JIT created the groups (`provisioned_by: trusted_idp`) and the principal's
    `groups` (plain UUID strings in the Konnect API) listed them; a later run reused the existing groups by name; a model
    `allow_when` on `principal.groups.exists(g, g.id == "<uuid>")` allowed a member (200) and denied a principal outside
    it (403). Deleting a principal leaves the JIT-created groups in the directory;
  - kongctl `identity.directories[].trusted_idps[].jit`, Terraform `konnect_identity_trusted_idp.jit`;
  - client credentials tokens work too (docs: AI Cost Management OIDC attribution how-to). The Konnect UI says JIT "creates a user
    principal", and the docs say admins create agent identities by hand, so the builder recommends the pipeline for apps and
    agents. It maps the client claim (display name) and the groups claim for them: no name, email or department in such a token.
    `lab-verified` 2027-01-02 on 2.4.2 (Keycloak client credentials): principal `kind: user`, `provisioned_by: trusted_idp`, added to a
    Kong Identity group created ahead with the same name;
  - Entra ID v2.0 client credentials token (`lab-verified` 2027-01-02, 2.4.2): claims `aud azp oid roles sub tid ver` and no name or email;
    `oid` = `sub` = the service principal's object ID; `azp` is the client ID (a GUID, so the JIT display name is one); `aud` is the API
    app registration's client ID, never the Application ID URI, hence `audience_required: ["<api app client_id>"]`. App roles assigned
    to the calling app arrive in `roles` and drive the JIT group;
  - Konnect refuses `azp`, `appid`, `client_id`, `aud`, `iss`, `tid`, `jti`, `nonce`, `at_hash` and `c_hash` as
    `jit.mapping.identifier` (400, "must identify a single principal"; `lab-verified` for `azp`). Apps and agents therefore key on
    `sub` (`oid` for Entra ID); AD FS client tokens have no accepted claim, so the builder doesn't offer JIT there;
  - one trusted IdP per issuer in a directory, so one identifier for all callers of that issuer;
  - the builder offers it as the "Principal provisioning" step (tokens from an external IdP, principals, AI Gateway 2.3+ or Kong
    Gateway 3.17 on Konnect). For employees: "Created on first call" (default; IDs from before v1.12.0 open with it) or "Provisioned ahead by your
    pipeline" (a principal per employee, no trusted IdP). With JIT it uses `jit.claims` = name, email,
    department and the groups claim; mapping `bu ← department`, `consumer_groups`/`subscriptions ← groups claim`.
    `lab-verified` 2026-11-27 on Konnect (2.3.2 and 2.4.0 data planes, Keycloak employees, sub-CG ACL + LLM budget):
    first call provisions the principal (display name, `preferred_username` identity, `bu`, `consumer_groups`), the
    groups drive the ACL and budget, a principal created ahead resolves on `principal_claim: [preferred_username]`.
- Plugins with `principals.enabled`: `key-auth`, `basic-auth`, `openid-connect` (`principal_claim`, `principal_by`,
  `match_consumer`, `match_consumer_groups`, `error_on_miss`). In principals mode `key-auth` skips local credentials
  (`identity_realms: []`).
- Plugins can't be attached to a principal. Scope them with `condition` expressions instead.
- Terraform `kong/konnect` 3.28.0 (2026-10-06) manages them: `konnect_identity_directory` (moved from the beta provider),
  `_principal` (`metadata` is a JSON string), `_principal_identity` (one of `oidc`, `auth_server_client`,
  `control_plane_consumer`, `custom`), `_principal_api_key`, `_principal_basic_auth`, `_group`, `_group_membership`,
  `_trusted_idp`. Terraform can't read back a generated (`v1`) API key secret, so the builder imports one (`type: imported`,
  `secret` from a sensitive variable) (`terraform validate` on 3.28). kongctl 1.27+ manages Kong Identity declaratively: `identity.directories` with
  `principals` (`identities`, `api_keys`, `basic_auths`), `groups`, `trusted_idps` and `vault` (`keys`, `providers`), plus
  `identity.auth_servers` (`scopes`, `claims`, `clients`). Generated keys are captured with `apply --secret-output-dir`
  (kongctl docs). The Konnect API tab names the kongctl path under each block. Kong Operator has no principal resource.

### Kong Identity auth servers

- OAuth 2.0 / OIDC servers hosted by Konnect, one subdomain each: `https://<sub>.<region>.identity.konghq.com/auth`.
  Token endpoint `/oauth/token`, JWKS `/.well-known/jwks`.
- Publicly documented grant: `client_credentials`. `authorization_code` and `refresh_token` are internal only; the
  `jwt-bearer` grant (private-key-JWT client auth, ID-JAG) and client ID metadata documents are not generally available.
  Employees should keep a corporate IdP.
- Claims can be static or templated per client: `${ .Client.Labels.skills | default "" | splitList "." | toJson }`
  renders a JSON array (`lab-verified`).
- Terraform: `konnect_identity_auth_server`, `_scope`, `_client`, `_claim`, `_client_secret`.

## Plugin rules the builder encodes

- Kong Gateway 3.16 routes default to `protocols: [https]` (`kong/db/schema/entities/routes.lua`); a plain-HTTP call gets
  **426 Upgrade Required** (`lab-verified` on 3.16.0.0).
- `deck gateway sync` needs a database-backed control plane: a DB-less node answers 405 (`cannot create or update
  'consumers' entities when not using a database`). DB-less nodes load the same file with `POST /config` (`lab-verified`).
- AI Gateway 2.x routes also default to `protocols: [https]` (2.2.0, 2.3.2, 2.4.0 images), and the `deck ai sync` lowered
  config sets none: plain HTTP gets 426 on a self-managed AI Gateway (`lab-verified` on 2.3.2 and 2.4.0). Konnect AI Gateways
  with an `http` proxy URL answered plain HTTP in the lab.
- `key-auth` credential `key` is not referenceable (`kong/plugins/key-auth/daos.lua`): a `{vault://…}` value is stored as
  literal text and no client key matches (`lab-verified` on 2.4.0). The self-managed AI Consumer key is a placeholder.
- `kong.client.get_credential().id` is the credential's UUID; for Consumer records, log `kong.client.get_consumer().username`
  to get a readable caller label.

| Rule | Consequence |
|---|---|
| A plugin is unique per `{name, route, service, consumer, consumer_group}`. `condition` isn't part of the key | Two `rate-limiting-advanced` instances with different conditions on one route are rejected. Use `expressions` instead. |
| With several Consumer Groups carrying the same plugin, the first group in the request's list wins. Each batch of groups is sorted by name, but a second auth step appends its batch after the first, and the source calls the order "subject to change". A group-scoped plugin also shadows a route-level one | Stack plans with different plugins: API plans on `rate-limiting-advanced`, BU plans on basic `rate-limiting` (`lab-verified`: both header sets on one response) |
| Basic `rate-limiting` only has fixed periods (second → year) | "100 per 5 s" needs `rate-limiting-advanced` (`window_size: [5]`) |
| `service-protection` has `no_consumer_group` | It can only be a service-wide ceiling, not a plan |
| Consumer-group-scoped plugins fire from `ctx.authenticated_consumer_groups`, without a Consumer | Groups from claims or principal metadata carry plans |
| RLA `identifier: consumer` falls back to the credential, then to `missing_identifier_behavior` (default: client IP, 3.17) | Per-caller counters work with an OIDC virtual credential under `consumer` or `credential`; the builder emits `credential` to make it explicit |
| ACL with `include_consumer_groups: true` matches group names with no Consumer | Subscription groups work with claims and principals |
| 3.16: ACL `allow_when` / `deny_when`, RLA and basic RL `identifier`/`limit_by: principal`, plugin `expressions` (`limit`, `minute`…) reading `principal.metadata` | API Gateway can drop Consumer Groups entirely with principals |
| `condition` variables: `principal.id/display_name/metadata`, `consumer_group.names/ids`, `route.tags`, `service.tags`, `http.headers.*`, `kong.ctx.shared` | Scope global plugins to tagged APIs: `route.tags != null && "order-management" in route.tags` |
| Gateway 3.16 rejects the whole config if `openid-connect` has `ssl_verify: false` | Always set `ssl_verify: true`; decK also requires `cache_tokens_salt` (`lab-verified`) |
| Rate-limit `strategy: local` counts per data plane node; `cluster` needs a traditional, database-backed deployment (not hybrid, Konnect or DB-less) | Generated plans keep `local` and a note says to use `redis` with several nodes |
| A vault reference must be the whole field value: `"Bearer {vault://…}"` reaches the provider as literal text (401, measured on AI Gateway 2.3.1) | Store `Bearer <key>` in the secret and reference it as the whole header value, on 1.x and 2.x |
| `key-auth` reads the header value as is, with no `Bearer` prefix handling (AI Gateway source, `kong/plugins/key-auth/handler.lua`). AI Gateway 2.4 adds `header_auth_schemes` (`min_ai_gateway_version = "2.4"`): a value that starts with a listed scheme loses it, any other value is read as is. Konnect key-auth strategies accept it too (kongctl 1.33, Terraform 3.32) | Claude Code sends `ANTHROPIC_API_KEY` as `x-api-key`: added to `key_names` when employees call models. On 2.4, `key_names` also lists `authorization` with `header_auth_schemes: [Bearer]` for Codex, Copilot and Cursor. Elsewhere those clients don't match `key-auth` |
| `acl` with `include_consumer_groups: true`: an anonymous Consumer without groups got 403; AI Gateway 2.4 answers 401 (kong-ee `aigw-master` changelog, `kong/plugins/acl/handler.lua`) | On 2.4 a missing or unknown token on an agent (the only target that keeps the anonymous fallback) gets 401 with a sub-CG ACL. `allow_when` / `deny_when` ACLs still answer 403 to any caller they don't allow, the anonymous fallback included (`acl/handler.lua`) |
| `ai-mcp-proxy` `acl_attribute_type: oauth_access_token` reads the claims in `kong.ctx.shared.ai_mcp_oauth2`. `openid-connect` fills it in Kong Gateway 3.16 and AI Gateway 2.3+, not in 3.15 or AI Gateway 2.2 (`openid-connect/handler.lua` on `release/3.16.0.2`, `release/3.15.0.10`, `aigw-release/2.2.3`; converter feature `OIDCProtectedResourceMetadata` = 2.3) | MCP tool ACLs on a groups claim are offered on 3.16 and AI Gateway 2.3+ only: elsewhere they match nothing and deny every call |
| `ai-rate-limiting-advanced` calendar windows (`window_type: calendar`, `limits[].period: week/month`) and `tokens_count_strategy: cost` exist in the 2.2 and 2.3 schemas | The 2.x LLM plan is a monthly cost budget plus a per-minute token cap. A monthly limit needs `month_day` (the plugin's calendar validator, Lua code not visible in the JSON schema; Konnect answers 400 `limits[1].month_day is required when period is 'month'`, `lab-verified` on 2.3.2): the builder sets `month_day: 1`. Cost uses target `input_cost` / `output_cost` (USD per 1M tokens, developer.konghq.com/ai-gateway/model-cost-management/); a target without prices counts as free |
| `ai-mcp-proxy` `logging.log_audits` and `log_statistics` default to `false` (3.15, 3.16, 2.2, 2.3 schemas); the 2.x MCP server entity exposes `config.logging.audits` and `payloads` only (kongctl 1.23) | MCP servers with an ACL get audits on: one log entry per ACL decision |

## AI Gateway 2.2 specifics

- Models, agents and MCP servers authenticate only through an **AuthStrategy** (`key-auth` or `openid-connect`).
  Auth plugins are rejected as policies.
- Konnect allows **one `openid-connect` auth strategy per model, agent or MCP server** (`only 1 auth strategy of type
  "openid-connect" is allowed`, `lab-verified`); a model may add one `key-auth` strategy. There is no gateway-wide limit:
  models with different strategy sets get separate routes (Kong source). One strategy accepts several issuers with
  `issuers_allowed` + `extra_jwks_uris` (passed through to the plugin), except on MCP servers with `access.metadata`,
  which lower to `ai-mcp-oauth2` and drop both fields. With several issuers, map callers on a claim unique across them.
- Missing or unknown tokens. A model with one auth strategy (what the builder generates) gets no anonymous fallback: the
  auth plugin answers **401** itself, with or without an ACL (`lab-verified` 2026-11-25 on Konnect with 2.3.2 and 2.4.0 data
  planes; converter v0.32.1 and v0.45.0 both drop it, `withoutAnonymousFallback`). The 403 measured in October came from an
  older Konnect converter. Agents keep the `anonymous` fallback consumer with a `request-termination` (401): with an ACL the
  ACL answers it first (403; 401 on 2.4 for a group ACL, see AI Gateway 2.4). MCP servers never get a fallback.
- A valid token whose `consumer_claims` value matches no AI Consumer is rejected the same way (`consumer_optional`
  defaults to false); it is never proxied (Kong source).
- Model and agent `access.acls` take exactly one of `allow`, `deny`, `allow_when`, `deny_when`; the CEL forms need runtime
  2.2 and can read `principal.metadata` (Kong source). kongctl declares them from 1.23.0; the builder emits `allow_when` on
  models and agents for "Principal metadata + ACL allow_when" (not run in a lab yet). MCP server ACLs accept CEL from
  runtime 2.3 only, so the builder offers it on MCP servers with 2.3. The `acl` policy is global-only.
- Konnect agent `config.logging` accepts only `payloads` and `max_payload_size` (kongctl 1.23.0 schema); A2A statistics
  are logged by default (`ai-deck-converter` `DefaultLogStatistics = true`).
- Both auth strategy types accept `config.principals` (`enabled`, `directory`, `principal_claim`, `principal_by`,
  `match_consumer`, `match_consumer_groups`, `error_on_miss`).
- `ai-rate-limiting-advanced`: no `principal` identifier; rules use `match` on `consumer_group` (`key: name`) plus
  `{type: credential, partition_by: true}` for per-caller budgets (the `credential` and `service` match types need
  runtime 2.2; `principal` needs 2.3, see AI Gateway 2.3). The counter key comes only from `partition_by` matchers;
  `identifier` is ignored in `policies` mode.
  Not allowed on agents or MCP servers.
  One global policy with one rule per tier avoids the one-instance-per-plugin limit.
- Policies accept `condition` (2.1+) but there are no plugin `expressions` in 2.2.
- A2A: `ai-a2a-proxy` rewrites agent card URLs to the gateway. Skill trimming needs a `post-function` `body_filter`
  (runs after the proxy: priority −1000 < 819) reading `kong.client.get_jwt_token_payload()`; the strict sandbox has no
  `setmetatable` (use `cjson.empty_array`). A2A `message/send` carries no skill id, so trimming governs discovery only.
- MCP tool ACLs can read a token claim directly: `acl_attribute_type: oauth_access_token` + `access_token_claim_field`,
  from runtime 2.3 with an `openid-connect` strategy (see the plugin rules table). On 2.2 only `ai-mcp-oauth2` hands over claims.
- Two file formats. Konnect: `kongctl apply` with an `ai_gateways: [{ref, …}]` wrapper and `ref` on every entity.
  Self-managed: `deck ai sync` reads the flat entity model of `ai-deck-converter` (top-level `models`, `agents`,
  `mcp_servers`, `auth_strategies`, `policies`, `consumers`, `consumer_groups`, `model_providers`), with group membership
  listed on each consumer and passthrough MCP servers using top-level `upstream_url`. The converter ignores unknown keys,
  so a kongctl file given to `deck ai sync` becomes an empty config. Preview the lowered config with
  `deck file ai2kong -s aigw.yaml`.

## AI Gateway 2.3

AI Gateway 2.3.0 shipped on 2026-11-04 and is the Konnect default runtime. With version 2.3 the builder sets
`min_runtime_version: "2.3"` on the gateway (kongctl and Terraform), offers `allow_when` on MCP servers, offers Token
Vault upstream credentials, and partitions principals' LLM budgets by `principal`. Not used yet (backlog): per-tier limits
from metadata, `custom_key` and policy expressions. What 2.3 adds (Kong source,
kongctl docs, Konnect AI Gateway OpenAPI):

- MCP server ACLs: `access.acls`, `default_tool_acls` and per-tool ACLs accept `allow_when` / `deny_when`. A server-level
  rule takes exactly one form; a tool entry may pair `allow`+`deny` or `allow_when`+`deny_when`, not mix them. On a
  `passthrough-listener`, a server-level `allow_when` gates tools, not the MCP connection.
- CEL can read `principal.groups` and `principal.type`.
- `ai-rate-limiting-advanced`: `match: [{type: principal, key: id | display_name | metadata.<name>, partition_by: true}]`
  and `custom_key` (with `expressions.custom_key`). Still not allowed on agents or MCP servers. With principals on 2.3+ the
  builder partitions the LLM budget by `principal` (`key: id`): every credential of a principal (two Kong Identity clients
  linked to it) draws from one budget, where `credential` gives each its own (`lab-verified` 2026-11-25 on Konnect, 2.3.2
  and 2.4.0 data planes).
- Policies take `expressions` (CEL per field, static fallback).
- MCP servers: native `rate_limiting.limits[{method | tool, limit, window_size}]` per node, listener types only.
- `openid-connect` strategies: `credential_claims`, `principals.jit.{all_claims, claims}` (claims sent to the principal lookup).
  An MCP strategy with `access.metadata` now lowers to `openid-connect` instead of `ai-mcp-oauth2`.
- Token Vault (below) on MCP servers, model providers and OIDC auth strategies.

## Token Vault

- Generally available since 2026-11-04 with AI Gateway 2.3, included with Kong Gateway subscriptions
  (konghq.com/blog/product-releases/kong-token-vault). Docs: developer.konghq.com/identity/token-vault/.
- Konnect-only credential broker in Kong Identity: a directory with `vault_enabled: true` stores upstream OAuth tokens or
  static secrets, encrypted with the directory's vault public key (RSA ≥ 2048 or EC ≥ 256, up to 5 keys). The matching
  private key stays on the data planes, so Konnect can't decrypt them. The AI Gateway exchanges the caller's token for the
  upstream credential (RFC 8693, over mTLS) and injects it; a caller who hasn't enrolled gets an enrollment URL (valid
  10 minutes) through the virtual `token_vault_authenticate` / `token_vault_check_authentication_status` MCP tools (see
  First-call enrollment). Exchanges are cached 5 minutes
  per node, optionally in Redis.
- Provider templates (`template_name`): `github`, `slack`, `atlassian`, `google` (OAuth app: `client_id` + `client_secret`);
  `snowflake`, `databricks` (plus your endpoints); `atlassian-rovo`, `datadog`, `miro` (DCR, no client); `custom-oauth`
  (client + endpoints); `static_secret` (API key stored on the provider, shared only). `credential_type`: `user` (default
  for OAuth: each principal enrolls) or `shared` (an admin enrolls once, or stores the secret).
- Upstream services need no RFC 8693 support (GitHub and Atlassian have none): the exchange runs between the gateway and
  Token Vault. At enrollment the user consents on the service and the gateway's `/_vault/callback` redeems the code (see
  First-call enrollment); Token Vault then refreshes the token before expiry (provider `refresh_buffer_seconds`, with
  locking; a failed refresh keeps releasing a still-valid token). Source: developer.konghq.com/kong-identity/token-vault/
  (which says Token Vault redeems the code; the 2.3.3 and 2.4 source and the lab show the gateway does).
- Enrollment protection and apps or agents (`lab-verified` 2027-01-02, 2.4.2, Keycloak client credentials): the person who signs in must be the
  caller the link was issued to, so the app owner gets "Enrollment failed" and the agent can never enroll. Without the datastore on the
  auth strategy the enrollment completes, but anyone who opens the link can authorize their own account (docs: "anyone who opens the
  link can complete enrollment"). The link isn't single-use: two people completed the same one, and the agent used the second person's account in 2 of 3 runs, the first's in the other. The builder turns protection on for employees only.
- First-call enrollment (`lab-verified` 2026-11-25 on Konnect with 2.3.2 and 2.4.0 data planes, Keycloak as IdP and as the
  upstream OAuth service through `custom-oauth`, scripted MCP client and browser; source `kong/llm/token_vault/enrollment.lua`,
  `kong/plugins/ai-mcp-proxy/vault_mcp.lua`):
  1. A caller with no stored credential sees only `token_vault_authenticate` and `token_vault_check_authentication_status`
     in `tools/list` (prefixed `<provider>/` when one route aggregates several providers).
  2. `token_vault_authenticate` returns the enrollment URL, which points to the gateway: `<gateway>/_vault/callback/initiate?token=…`.
     On 2.4 a client that declared URL elicitation at `initialize` (`capabilities.elicitation.url`) gets JSON-RPC error
     `-32042` with `data.elicitations[0].url`; other clients, and 2.3, get the URL in the tool result text.
  3. `/_vault/callback/initiate` (`token-vault-callback-handler`, lowered by the converter) logs the user in with the
     strategy's `openid-connect` (authorization code, `token_endpoint_auth_method: none`), so the strategy needs a
     `client_id`: a public client with redirect URI `<gateway>/_vault/callback/initiate`. The builder emits a placeholder.
  4. The gateway resolves the enrollment with Kong Identity, passing the signed-in user's token: a different user gets
     "Enrollment failed" (`invalid_target`) before any consent screen (enrollment protection).
  5. The gateway redirects to the service's consent screen with the OAuth state as a cookie; the service redirects back
     to `<gateway>/_vault/callback`, which checks the state cookie, redeems the code at the service's token endpoint,
     encrypts the token with the vault key and stores it in Kong Identity. The page says "Authorization complete".
     The OAuth app's redirect URI is `<gateway>/_vault/callback`.
  6. 2.4 with URL elicitation: the session's SSE stream (GET) receives `notifications/elicitation/complete` and
     `notifications/tools/list_changed` (the gateway polls every 2 s); retrying `token_vault_authenticate` answers "Already
     authorized". Text clients call `token_vault_check_authentication_status` ("Authorization complete"); it also clears
     the cached "not enrolled" answer, which the retry alone does not.
  7. The gated session then answers 404 and the client re-initializes (MCP spec); the new session lists the real tools,
     and the upstream receives the user's stored token, never the gateway token.
- Callers are identified from a trusted IdP token (`iss` + `sub`; trusted IdP on the directory with
  `vault_access_enabled: true`, issuer equal to the token's `iss`; principals are provisioned just in time) or from a Kong
  Identity API key (`subject_token_type: api_key`). Consumer credentials can't be exchanged. Kong Identity auth servers
  can be trusted IdPs.
- Gateway side: AI Gateway 2.3 only (`ai-mcp-proxy` `auth.provider: token_vault`, plus `token-vault-exchange`,
  `token-vault-callback-handler`, `token-vault-credential-manager` plugins). Not in Kong Gateway 3.16 or 3.17.
- Konnect entities: a `token-vault` datastore (`directory`, `current_version`, `keys` as `{vault://…}` references);
  `token_vault {provider, subject_token_type, credential, cache}` + `datastores` on MCP servers and model providers;
  `token_vault.enable_credential_manager` on OIDC auth strategies. kongctl docs require the datastore whenever `token_vault`
  is set; the Konnect validator and converter only when `enable_credential_manager: true`.
- Terraform 3.28: `konnect_ai_gateway_datastore`, `konnect_identity_vault_key`, `_vault_provider`, `_vault_provider_credential`.
- The entity docs show `config.upstream.auth: {type: token_vault, token_vault: {directory, provider}}` on MCP servers,
  while the Konnect API (and kongctl 1.23) put `token_vault` and `datastores` on the MCP server entity. The builder follows
  the API, which the kongctl schema validates. The 2.3 `ai-mcp-proxy` plugin schema (`schemas/aigw-2.3`) carries the lowered
  form: `auth.provider: token_vault` and `auth.token_vault {directory, provider, subject_token_type (access_token | api_key),
  storage {backend: konnect, current_version, keys}, cache.redis, credential.inbound/outbound}`. When `subject_token_type` is
  unset the plugin infers it: a JWS is an access token, anything else an API key.

## Agents acting for a user (actors)

AI Gateway 2.4 and Kong Gateway 3.17, `openid-connect` `principals.actors` (docs: AI Gateway OpenID Connect, "Restrict a destructive
MCP tool to approved agents"). `lab-verified` 2027-01-02 on 2.4.2 with Keycloak, MCP server, `allow_when`: approved agent 200, known but
not approved 403, no `act` claim 403, unsubscribed employee 403. The `act` claim came from a hardcoded mapper, not a token exchange.

- The subject is resolved as usual; `sources` adds lookups: `claim` (e.g. `azp`), `act_chain` (RFC 8693 `act.sub`) or `client_id`. The
  builder doesn't offer `client_id`: it is the strategy's own client, the same for every request.
- The actor's `oidc` identity uses the source name as claim name: `azp`, `cid` (Okta), `appid` (AD FS) or `act.sub`.
- An unknown actor gets 401 (`error_on_miss`) when principals are created ahead. With JIT on for the issuer, the actor lookup creates a
  principal for it too (`kind: user`, no metadata), so only an ACL that checks the agent stops it (403) (`lab-verified`). A token without the claim has no actor and passes, so the rule must require one.
- CEL `actors` is null without an actor. Match on metadata, not on position: the docs warn that `actors[0]` can change.
- Actors never map to Consumers or Consumer Groups. Only the `allow_when` options check the agent in the generated config.

## Access rules (Access Policy Engine)

AI Gateway 2.4 on Konnect (docs: Access Policy Engine). `lab-verified` 2027-01-02 on 2.4.2, MCP server, rule on a group: member 200,
principal outside the group 403 (`{"message":"Forbidden"}`), with JIT members and with members added through the API.
- JIT with access rules, intermittent 403 (`lab-verified` 2027-01-02, 2.4.2): 6 of 18 fresh Keycloak callers and 1 of 2 Entra ID runs got 403
  ("default deny") on the call that created their principal, although Konnect showed them in the allowed group. The refusal stays while
  the principal is cached: with `ttl_secs: 300` a refused caller got 200 after 256 s. Cause not identified. Principals created ahead
  weren't affected in the runs made (2).

- Rules (`/v1/policies/acls`, Terraform `konnect_identity_acl`, kongctl `policies.acls`) belong to the organization; each gateway opts in
  with `settings.access_policy_engine.enabled`. They cover models and MCP servers, not A2A agents.
- Once on, a principal without a matching allow rule gets 403 on the whole gateway. A deny wins over an allow. Hence the generated
  order: group, allow rule, then the gateway setting (Terraform `depends_on`).
- A model rule matches the client-facing name; an MCP rule matches the MCP server name (the route name lost its `-route` suffix in 2.4).
- Independent of `access.acls` and the ACL policy: any refusal rejects the request.

## AI Gateway 2.4

AI Gateway 2.4 is released (2.4.2 on 2026-12-24). Plugin schemas in `test/fixtures/schemas/aigw-2.4` come from the
`kong/kong-ai-gateway:2.4.2` image. With 2.4 the
builder sets `min_runtime_version: "2.4"`, offers "Groups claim + ACL" on models and agents, reads Bearer API
keys, and drops `identifier` from the LLM policy. Sources: the `changelog/unreleased` entries on
`aigw-master`, the plugin source, and the Konnect AI Gateway OpenAPI (`x-min-runtime-version: '2.4'`).

- CEL: `access_token.token`, `access_token.claims`, `tokens` (all verified tokens by type) and `actors` in plugin `condition`,
  dynamic fields and ACL `allow_when` / `deny_when` (`kong/runloop/plugin_condition.lua`). The Konnect CEL validator declares
  the same variables (`internal/cel/validator.go`). The builder emits
  `allow_when: ['has(access_token.claims.<groups>) && "<model>-users" in access_token.claims.<groups>']` on models and agents.
  `lab-verified` on a self-managed 2.4.0 data plane (Keycloak: a member 200, a non-member 403, no groups claim 403, no token
  401). A claim sent as a string (AD FS with one group) fails the `in` test and the caller gets 403.
- `acl` anonymous fix: 401 instead of 403 for an anonymous Consumer without groups, on group lists only; `allow_when` keeps 403
  (see the plugin rules table). `lab-verified` on agents (self-managed): a missing token gets 401 on 2.4.0 and 403 on 2.3.2.
  A valid token with none of the gateway's groups gets the same answer: with `consumer_groups_optional: false` the
  `openid-connect` plugin fails and falls back to anonymous.
- `key-auth` / `key-auth-enc` `header_auth_schemes` (see the plugin rules table). `lab-verified` on a self-managed 2.4.0 data
  plane: `x-api-key: <key>`, `apikey: <key>` and `Authorization: Bearer <key>` all reach the model, a wrong Bearer key gets 401.
- `openid-connect` `principals.actors` (`enabled`, `principal_by`, `sources`, e.g. `act_chain`): resolves the agents acting
  for the user as principals (see Agents acting for a user).
- `key-auth`, `basic-auth`, `openid-connect` `principals_cache` (Redis) shares the principal cache across nodes. All principal
  caches revalidate in the background during the last quarter of the TTL and keep serving while Kong Identity is briefly
  unreachable. Konnect auth strategies accept `principals_cache` and `header_auth_schemes` (kongctl 1.33, Terraform 3.32).
- Analytics payloads carry `principal.metadata` (objects and nested lists skipped). Whether Konnect Explorer can group by it
  is unverified, so the builder still keeps a BU group for BU reports.
- `ai-rate-limiting-advanced`: `identifier`, `header_name` and `path` are deprecated and ignored in policies mode (warning
  logged); per-caller counters come only from `partition_by`. `request_prompt_count_function` and `custom_cost_count_function`
  have no effect (removal in 3.0). 429s carry `Retry-After`.
- Token Vault: enrollment through MCP URL elicitation when the client supports it, otherwise the URL stays in the tool result
  text; `invalid_grant` now gives 401 (was 502/500), and 401s carry `WWW-Authenticate`.
- `ai-mcp-oauth2`: 401 for a missing Consumer or Consumer Group now carries `WWW-Authenticate`; `kong.client.get_token()` on
  its routes returns the exchanged token.
- `access-policy-engine` (Cedar policies polled from Kong Identity `GET /v1/acls`, MCP `tools/list` filtering, typed
  principal metadata tags): breaking changes in 2.4 (no plugin config, MCP always enforced, `Action::"Connect"`). See Access
  rules.
- Konnect entity model (2.4 only): agent and MCP server upstream `targets` + `balancer`, model session affinity, Fireworks,
  Meta and Together AI providers, target `upstream_base_url`.
- `ai-proxy` is deprecated (removal after 2.5; the builder uses `ai-proxy-advanced`), the `pricing` partial is removed (the
  builder puts prices on targets), the llama2 provider is deprecated.

## Tooling versions

- kongctl 1.33.0 (2026-12-17) knows AI Gateway 2.4, gateway `settings` and `policies.acls`; `models` is still exported empty.
- kongctl 1.33.0 covers every Kong Identity object the builder generates: auth servers (scopes, claims, clients), directories, principals
  (identities, generated and imported API keys), groups and memberships, trusted IdPs with JIT, vault keys, providers and static shared
  credentials, access rules. Terraform isn't needed to fill gaps. Not covered: basic-auth passwords, imported group keys, `kind` under its
  new name (it uses `type`), OAuth enrollment of a shared account, and Catalog agents (`/v1/agents`, not in Terraform either).
- The "kongctl · identity" tab writes and applies these files in order (`lab-verified` 2027-01-02 with kongctl 1.33.0: access rules with a
  Token Vault enrollment, access rules with a principal created ahead, both with traffic; Kong Identity client with a shared vault account and
  API keys, apply only). Trusted IdPs and vault objects need a directory kongctl manages (`kongctl adopt identity directory`) with the
  vault already enabled, hence `directory.yaml` first. Otherwise the directory stays `_external`. `--secret-output-dir` saves generated keys.
- decK 1.69+ syncs plugin `expressions` (plans read from principal metadata are in the decK file since then); 1.71+ converts AI Gateway
  2.4; 1.72 supports Kong Gateway 3.17 and vendors `ai-deck-converter` v0.50.4, the version the tests pin.
- Terraform `kong/konnect` 3.32.0 adds `kind`, `konnect_identity_acl` and `konnect_ai_gateway_settings`; 3.33.0 adds Kong Gateway 3.17.
- kongctl 1.29.0 (2026-11-20): `kongctl explain ai_gateway` still exports `models` as an empty object; policies accept
  `datastores` (1.28.4); `auth_strategies.config.anonymous` is gone (read-only, always `anonymous`).
- decK 1.70.x vendors `ai-deck-converter` v0.32.1 and passes `MinRuntimeVersion: "2.3"`. Converter v0.45.0 (2026-11-25) knows
  runtimes up to 2.5. Changes since v0.19.10, the version the tests used before:
  - MCP server `access.acls` lowers to an `acl` plugin on the route (not `ai-mcp-proxy` `default_acl`); `allow_when` /
    `deny_when` are read on models, agents and MCP servers.
  - It warns when `acl_attribute_type: oauth_access_token` meets an `openid-connect` strategy on runtime 2.2.
  - It warns that an MCP route with `access.acls` "identifies no consumer or consumer group" when `openid-connect` only sets
    `consumer_groups_claim`. That is a false positive: the claim's groups reach the ACL (AI-1). The test skips it.
- Terraform `kong/konnect` 3.30.0 (2026-11-25).

## Kong Operator

- Latest: v2.4.0-rapid.3.1 (2026-11-04); latest non-rapid v2.3.3. No CRDs for Kong Identity directories, principals or
  auth servers: identity objects come from Terraform or the Konnect API.
- AI Gateway CRDs (`aiconfiguration.konghq.com`): `AIGatewayAuthStrategy` (`key-auth` / `openid-connect`, `principals`,
  `tokenVault`), `AIGatewayMCPServer` (`tokenVault`, ACLs referencing `AIGatewayConsumerGroup`), `AIGatewayDatastore`
  (`redis-ce`, `redis-ee`, `vectordb`, `token-vault`), `AIGatewayConsumer`, `AIGatewayConsumerCredential` (`api-key` only).

## Kong Gateway 3.17

Released; 3.17.0.0 schemas are in `test/fixtures/schemas/gw-3.17`. Sources: the 3.17.0.0 changelog, `kong-ee` `master` and the docs.
Generated 3.17 decK files were loaded into a 3.17.0.0 container on 2027-01-02 (schema and CEL checks only, no traffic).

Used by the builder:
- `openid-connect` `principals.jit` and `principals.actors`, CEL `access_token.claims` and `actors` in ACL `allow_when`.
- `analytics-dimensions` (new, global only, Konnect only): up to 10 CEL values sent as `analytics.<name>`, which Explorer can filter and
  group by. It replaces the reporting-only BU group when metadata (`principal.metadata.bu`) or an employee's `department` claim has it.
- Principal caches refresh in the background, and can be shared through Redis (`principals_cache`).

Not used:
- `openid-connect` `credential_claims` (several claim paths); `rate-limiting-advanced` `missing_identifier_behavior`: `ip` (default), `reject`
  (403), `skip`, `fixed_key`; CEL `principal.type` and `principal.groups`; `opentelemetry` `metrics.enable_credential_attribute`.
- `acl` with `include_consumer_groups` answers 401 instead of 403 to an anonymous Consumer without groups (as AI Gateway 2.4).
- When several rate-limiting plugins run, a refusal by one rolls back the counters of the others.
- `ai-rate-limiting-advanced` policies still have no credential or principal matcher (3.17.0.0 schema): AI Gateway 1.x keeps `llm_providers`.
- No AI Access Policy Engine, Token Vault or `header_auth_schemes`: AI Gateway 2.x only.

## AI Gateway 1.x (Kong Gateway + AI plugins)

- Limiting MCP traffic (`lab-verified` on 3.16.0.0, ai-mcp-proxy passthrough-listener):
  - `rate-limiting-advanced` on the MCP route counts every MCP message (initialize, tools/list, notifications,
    tools/call), per caller with `identifier: credential` / `consumer` / `principal`. Works on AI Gateway 2.x too
    (policy scope `mcp-servers`).
  - `ai-rate-limiting-advanced` `policies` mode only counts LLM tokens or cost: it never limits MCP calls.
  - A tool-call-only budget works with the deprecated `llm_providers: [{name: requestPrompt}]` mode and a
    `request_prompt_count_function` that returns 1 for `tools/call` and 0 otherwise. The mode is deprecated (removed
    after 4.0) and absent from the AI Gateway 2.x plugin; on 2.4 `request_prompt_count_function` has no effect.
- MCP tool ACLs on a groups claim (`oauth_access_token`) need Kong Gateway 3.16: the 3.15 `openid-connect` doesn't hand the
  claims to `ai-mcp-proxy`.
  - Plugin order on the route: openid-connect (1050) → rate-limiting-advanced (910) → ai-rate-limiting-advanced (905)
    → ai-mcp-proxy (820).

AI plugins configured as ordinary plugins on services and routes (decK, Admin API, Konnect control planes, KIC).

| Topic | AI Gateway 1.x (Gateway 3.15 / 3.16) | AI Gateway 2.x (2.2) |
|---|---|---|
| Authentication | Any auth plugin on the route. One `openid-connect` can accept several issuers (`issuers_allowed` + `extra_jwks_uris`) | AuthStrategy only, one `openid-connect` strategy per model |
| Subscriptions without groups | ACL `allow_when` on principal metadata (3.16), or `authenticated_groups_claim` | Not possible: access lists take group names |
| Token budgets | `ai-rate-limiting-advanced` policy mode (3.14+) matches `consumer`, `consumer_group`, `ip`, `header`, `path`, `model`, `provider` only; counters come from matched values. Per caller without Consumers: deprecated `llm_providers` mode with `identifier: credential`, scoped to a tier group | Global policy, `consumer_group` match + `credential` partition |
| A2A / MCP | `ai-a2a-proxy` (3.14+), `ai-mcp-proxy` (`passthrough-listener`, `default_acl: [{scope: tools, allow, deny}]`), `ai-mcp-oauth2` (3.12+) | Agent and MCP server entities |
| Metrics | Prometheus `ai_metrics: true`; OTel `enable_ai_metrics` (+ principal attribute on 3.16) | prometheus / opentelemetry policies |
| AI Cost Management | Not available (AI Gateway 2.x only) | Beta, US |
| Terraform | `konnect_gateway_plugin_ai_proxy_advanced`, `_ai_rate_limiting_advanced`, `_ai_a2a_proxy`, `_ai_mcp_proxy`, `_ai_mcp_oauth2` | `konnect_ai_gateway_*` |

None of the 1.x paths has been run in a lab yet.

## Dev Portal applications

- `ace` plugin (Gateway 3.13+), linked to a whole control plane, does authentication (with the API's application auth strategy)
  and access control per API or API package. `match_policy: if_present` lets unmatched routes through; `required` 404s them.
  It runs after other auth plugins, which then need `config.anonymous`. Max 1,000 operations per API.
- Since 3.15 the portal creates a Kong Identity principal per application (principal ID = application ID). Per-app plugins:
  `condition: principal.id == "<application id>"`, or map the application to an existing Consumer.
- Application auth strategies: `key_auth` or `openid_connect` + DCR provider (`okta`, `azureAd`, `auth0`, Curity, Kong Identity,
  HTTP bridge for anything else).
- API package rate limits apply cumulatively across the package's operations. No API or Terraform resource for packages.
- Terraform: `konnect_application_auth_strategy`, `konnect_dcr_provider`, `konnect_api`, `konnect_api_implementation`
  (`control_plane_reference`), `konnect_api_publication`, `konnect_gateway_plugin_ace`.

## IdP claim defaults used by the builder

| IdP | User claim | App claim | Groups claim | Note |
|---|---|---|---|---|
| Kong Identity | — | `sub` (client_id) | templated from client labels | Machine tokens only |
| Okta | `sub` | `sub` | `groups` | Needs a custom authorization server and a groups filter |
| Entra ID | `preferred_username` | `azp` | `roles` | `groups` holds object IDs; use app roles |
| Keycloak | `preferred_username` | `azp` | `groups` | Group membership mapper, full path off (`lab-verified`) |
| AD FS | `upn` | `appid` | `group` | Issuance transform rule; one group arrives as a string |

Only Keycloak and Kong Identity were run in the lab; the others are documented defaults to test.

## Analytics

| Need | Source |
|---|---|
| Per caller without Consumers | Konnect `/v2/api-requests`: `oidc_credential` (virtual credential), `principal`, `consumer_group` / `ai_gateway_consumer_group` IDs, `application`, `api_package`, AI token counts (`lab-verified`) |
| Per BU | A BU Consumer Group (analytics dimension) or a log label. Principal metadata is not an analytics dimension: up to AI Gateway 2.3 the data plane only reports `principal.id`; 2.4 adds `principal.metadata` to the payload, but Explorer grouping by it is unverified |
| Prometheus | Only a `consumer` label. Identity labels need http-log `custom_fields_by_lua` → Vector `log_to_metric` (`lab-verified`) |
| OpenTelemetry | `enable_principal_attribute` (3.16) adds `kong.auth.principal.*` to request counts (`lab-verified`) |
| AI Cost Management (Beta, US) | Subjects `principal/<uuid>` > `consumer/<uuid>` > `oidc/<claim>`; tags from `ai-cost-*` headers via a global pre-function. Not lab-verified |

## Lab-verified scenarios

`labMatch()` badges these core paths (run end to end on 2026-10-09, Gateway 3.16.0.0 and AI Gateway 2.2.0, Konnect US):

| ID | Path |
|---|---|
| AI-1 | AI · employees · models · OIDC Keycloak · token claims · sub-CG · LLM token budget |
| AI-2 | AI · apps · models · client credentials Kong Identity · principals · sub-CG · LLM token budget |
| AI-3 | AI · agents · A2A · client credentials Kong Identity · principals · sub-CG · no plan |
| API-1 | API · apps · API keys · principals · sub-CG · tier-CG (± BU-CG) |
| API-2 | API · employees · OIDC Keycloak · token claims · sub-CG · BU-CG |

Re-run on 2026-11-25 (builder v1.10.1, results in `e2e/results/`): AI-1 on 2.3.2 and AI-2 on 2.3.2 and 2.4.0 (Konnect, with
the monthly cost budget and the per-principal partition), plus self-managed 2.4.0 Bearer API keys, 2.4.0 claim `allow_when`
on a model, and agents with a sub-CG ACL on 2.4.0 and 2.3.2.
