# Backlog

## Test every combination

- Walk each wizard path family in a lab and promote it to `labMatch()` when it passes. Priority order:
  1. AI Gateway 2.2 models and agents with principals and no Consumer Groups: `access.acls.allow_when` on
     `principal.metadata` (generated since v1.7.0 with kongctl 1.23+). Check the 403 for a missing token.
  2. Re-run AI-2 and the API Gateway Konnect principals run (`11112025230M03`): v1.7.0 changed the "↳" tag comments in
     their Konnect API tab (principals now have Terraform resources), so their badges show an earlier output. Also check
     whether Konnect's converter (v0.32.7) still adds the anonymous fallback on single-strategy models (401 vs 403).
  3. Dev Portal applications (key-auth and DCR with Kong Identity), ACE with `if_present`, per-app `condition`.
  4. Okta, Entra ID and AD FS claim names (`sub` / `azp` / `appid`, `groups` / `roles` / `group`).
  5. AI Gateway MCP servers with token-claim tool ACLs.
  6. AI Gateway 1.x on 3.16 and 3.15: OIDC multi-issuer, ACL allow_when on model routes, ai-rate-limiting-advanced llm_providers mode with identifier: credential, ai-mcp-proxy tool ACLs from a claim.
  7. AI Cost Management subjects and tags (needs an org enabled for the Beta and model prices).
- Add a "copy all" export (zip or single markdown) of the generated config.

## End-to-end runs from a scenario ID

Runners exist for AI Gateway 2.x on Konnect (Keycloak employees, Kong Identity apps), API Gateway self-managed (API keys
on Consumers) and API Gateway on Konnect (Kong Identity apps with principals). Results: `e2e/results/`. Next:

- Konnect Analytics attribution (by principal, consumer group, BU) isn't checked yet.
- Runners for AI Gateway 1.x, A2A agents and MCP servers, Dev Portal applications, Okta/Entra/AD FS claim shapes
  (Keycloak standing in), and self-managed AI Gateway 2.x (`deck ai sync`).
- Bulk: `deck gateway validate --online` on every runtime class.
- AI-3 (A2A agents with Kong Identity principals on Konnect) has no recorded run: the Konnect runner only covers models.

## AI Gateway 2.3

The version step offers 2.3 (since v1.8.0): MCP `allow_when` and Token Vault use it. Still to do:

- Lab runs: Token Vault per-user with a real catalog provider (GitHub) and with DCR (Atlassian Rovo), shared static
  secret, Kong Identity API keys as the subject token; MCP `allow_when`. (Per-user `custom-oauth` with Keycloak, both
  enrollment modes, is lab-verified since v1.10.3.)
- Token Vault for model providers (`token_vault` on `model_providers`), selectors on shared credentials (one key per team),
  several upstream MCP servers behind one `listener`, Redis credential cache.
- MCP tool ACLs with CEL.
- Per-tier LLM limits read from principal metadata (`key: metadata.<name>`), without tier-CGs. (Budgets per principal
  are generated since v1.10.1 and lab-verified.)
- MCP hit limits with the native `rate_limiting` block (per tool or method) next to `rate-limiting-advanced`.
- Policy `expressions`, `credential_claims`, `principals.jit`.

## AI Gateway 2.4 and Kong Gateway 3.17

Lab-verified on 2027-01-02 (AI Gateway 2.4.2 on Konnect, Keycloak, MCP server): JIT with client credentials (Keycloak and Entra ID), actors from a client claim and
from an `act` claim, access rules on a group with JIT and API members, Token Vault enrollment behind an access rule. Still to run:

- Entra ID employees (`preferred_username`, `department`, app roles), and the acting agent with an Entra token.
- JIT with access rules: 403 on some first calls (see `docs/knowledge.md`). Find the cause, report it, and re-run the Entra ID scenario, whose
  recorded result has one failed check because of it. Check whether metadata and Consumer Groups have the same problem.
- An `act` claim issued by a real token exchange (the lab used a hardcoded claim).
- Access rules on models, and a rule that lists tools on a server with Token Vault.
- Groups claim ACL with principals on MCP servers (`allow_when` on `access_token.claims`) and on Kong Gateway 3.17.
- `analytics.business_unit` in Konnect Explorer.

Still to generate:

- `principals_cache` (Redis) on the auth strategies; agent and MCP server upstream `targets` + `balancer`.
- Cedar access rules that test the actors; access rules per tool.
- Recommend JIT principals over token claims for employees on Konnect, if AI Cost Management needs to name them.
- Report the converter false positive (`mcpRouteIdentifiesCaller` ignores `consumer_groups_claim`) upstream.
- kongctl script for Dev Portal paths (DCR provider, auth strategy, API, publication).
- DB-less note: `POST /config` rejects decK files whose Consumers list `groups` (500 on 3.17.0.0). The header comment says they work.

## Kong Identity JIT provisioning

- Lab-verified on 2.3.2 and 2.4.0 (Keycloak), including Kong Identity groups and a CEL ACL on a group UUID. Not run: Okta
  or Entra (`oid` as identifier), `subscriptions` mapped from the groups claim (metadata ACL), `jit.all_claims`, whether
  removing a user from an IdP group removes the Kong Identity group membership.
- The "Provisioned ahead by your pipeline" option is the pre-v1.11.0 output (lab-verified as such for the identity link);
  no Konnect-side cleanup of leavers is generated.

## Wizard variables not covered yet

| Variable | Why it matters |
|---|---|
| Several caller populations on one AI model | One `openid-connect` strategy per model: generate `issuers_allowed` + `extra_jwks_uris` on it, with a claim unique across issuers, or a second model per issuer |
| Token exchange (RFC 8693) | `openid-connect` and `ai-mcp-oauth2` token exchange at the gateway. Reading an existing `act` chain is covered (actors) |
| MCP OAuth (`ai-mcp-oauth2`) | MCP clients discovering the auth server through protected-resource metadata (`openid-connect` `protected_resource_metadata`, 3.16 / AI Gateway 2.3) |
| Principal groups and trusted IdPs | Kong Identity groups (`principal.groups` in CEL, 3.17 / AI Gateway 2.3) could replace sub-CGs in metadata; trusted IdPs JIT-provision principals |
| Kong Operator manifests | `AIGateway*` CRDs could fill a Kubernetes tab for AI Gateway 2.x; there are no Kong Identity CRDs |
| mTLS clients | Certificate-bound callers; principal identity by certificate |
| Several control planes or environments | Consumer Group UUIDs per control plane vs names in principal metadata |
| Self-managed Terraform | The Terraform tab is hidden for self-managed control planes; the `kong/kong-gateway` provider could fill it |
| Dev Portal apps on AI routes | ACE on a control plane that also carries AI plugins |

## Generated config gaps

- Terraform AI model, agent and MCP resources are stubs that point to the kongctl tab.
- Terraform plugin `expressions` and `condition` support depends on the provider version; check before relying on them.
- No API or Terraform resource for API packages. Terraform principal API keys are imported (Terraform can't read back a
  generated key).
- DCR provider `dcr_config` is IdP-specific and left as a placeholder.

## UI

- Review on a phone and in light theme.
- Show which answers changed downstream when an earlier answer is edited.
- Link each warning to its source in `docs/knowledge.md`.
