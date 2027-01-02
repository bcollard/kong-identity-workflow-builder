# Tests

`npm ci && npm test` (Node 22.12+). Everything runs offline; no Kong or Konnect needed. `browser.test.js` uses the installed Chrome
(`IWB_CHROME_CHANNEL` picks another channel, e.g. `msedge`). `npm run typecheck` checks the JSDoc types.

## Scope

| Command | Control planes | Paths / runtime classes |
|---|---|---|
| `npm test` (default) | self-managed only | ~28k / ~3.1k |
| `npm run test:all` or `IWB_DEPLOY=self,konnect npm test` | self-managed + Konnect | ~407k / ~25k |

`IWB_DEPLOY` filters the deploy step in every path walk. Konnect-only tests (Dev Portal, principals, kongctl schema,
Terraform, lab badges, Konnect pruning) are reported as skipped when Konnect is out of scope.

| File | What it proves |
|---|---|
| `wizard.test.js` | Step visibility, disabled options and their reasons, pruning after an upstream change, no dead ends, blueprint on incomplete answers |
| `outputs.test.js` | For each runtime class (~25k): YAML parses; every decK plugin matches the real Kong 3.17 / 3.16 / 3.15 plugin schema; kongctl files match `kongctl explain` and the plugin schemas of the AI Gateway runtime they pick (2.2, 2.3, 2.4); curl JSON bodies parse; Terraform uses existing `konnect_*` resources |
| `consistency.test.js` | On every path (~407k): the groups table equals the groups in the config, ACLs only reference declared groups, the identity record shows up in the config, sequence lanes match configured plugins, inspector and analytics agree, nothing 3.16-only for 3.15, tab rules, lab badges |
| `deck-ai.test.js` | Self-managed AI Gateway 2.x: the file only uses fields `ai-deck-converter` reads (it ignores unknown keys silently), and converting it the way `deck ai sync` does gives no warnings (except the known converter false positives listed in `knownFalsePositive`), valid plugins for the runtime the path picks, the chosen auth plugin, the target plugin, subscription ACLs, token budgets, groups and consumer membership |
| `scenario-id.test.js` | Every path has a unique ID that round-trips; every option has a permanent code; codes are append-only versus the last `v*` tag; typos are caught; older and unknown IDs open with the right message; server routes, version stamp and `/api/scenarios/<id>` |
| `browser.test.js` | The served page in Chrome: modules load under the security policy, click-through, Resume, Start over, shared and broken links, copy buttons, diagram controls, packet animation, consent, phone width, no page errors |
| `render.test.js` | The page in jsdom, with its modules inlined by `lib/page.js` because jsdom can't run modules (served path `/identity-paths/`), shared links and the address bar: the DOM shows what the logic computed (lanes, steps, KPIs, groups table, badge, every code tab), a full click-through, disabled options stay unselectable |

Fixtures (`fixtures/`):
- `schemas/<target>/*.json`: `/schemas/plugins/<name>` from real containers. Refresh with `make schemas` when a version changes.
- `kongctl-ai_gateway.schema.json`: `kongctl explain ai_gateway --output json` (version in `kongctl-version.txt`).
  Known gaps handled in the test: `models` is exported as an empty object, and nested items don't need `ai_gateway`
  (both applied fine with kongctl 1.20.1 in the lab; still the case in 1.33.0).
- `schemas/aigw-<version>`: AI Gateway 2.x paths are checked against the snapshot of the version they pick (2.2, 2.3 or 2.4).
  `aigw-2.4` comes from `kong/kong-ai-gateway:2.4.2`.
  Fields that need 2.3+ on entities (Token Vault, MCP `allow_when`, `min_runtime_version`) are checked against the kongctl schema.
- `kongctl-identity.schema.json`: `kongctl explain` of `identity.auth_servers`, `identity.directories` and `policies.acls`. The files the
  kongctl identity script writes are checked against it.
- `terraform-resources.txt`: resource names from the `kong/konnect` and `kong/konnect-beta` provider docs.

- `aigw-entity-model.fields.json`: YAML keys of the `deck ai sync` entity model, reflected from `ai-deck-converter`
  (`cd test/tools/aigw-convert && go run . fields > ../../fixtures/aigw-entity-model.fields.json`).

`tools/aigw-convert/` pins `ai-deck-converter` v0.50.4, the version decK 1.72 vendors. Each path is converted with its own runtime as `MinRuntimeVersion`; decK passes the newest runtime its
converter knows. The conversion test needs Go and is skipped without it; follow decK when it vendors a newer converter.

`node test/classes.js` prints how many paths and runtime classes the wizard has.
