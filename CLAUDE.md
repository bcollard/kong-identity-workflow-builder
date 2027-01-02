# kong-identity-workflow-builder

Read `docs/knowledge.md` (verified product facts behind every wizard rule) and `docs/backlog.md` (what's untested or missing) before changing the wizard.

- `site/index.html` holds the markup, `site/style.css` the styles, `site/js/` the code as ES modules (no framework, no build; map in `README.md`). `server/server.js` serves them under `/identity-paths/` and
  stamps the release version. Keep the page self-contained: Google Fonts and the Google Analytics tag (`G-XM8T0PF7G7`, in `<head>`) are the only external resources.
- Scenario IDs (`scenarioId`, `CODES`, `ID_STEPS`): codes are append-only. A new option gets a new code at the end of its
  list; never reorder, reuse or delete one. A new step goes at the end of `ID_STEPS`. A layout change needs a new `ID_FORMAT`
  and a decoder that still reads the old one. Releases are plain semver tags matching `package.json` (no pre-release suffix).
- Tests (`test/README.md`) load `site/js/logic.mjs` and walk every answer path; `browser.test.js` runs the page in Chrome.
  Keep pure logic in modules exported by `logic.mjs` and DOM code in `site/js/ui/` or `main.mjs`. Run `npm run typecheck` and `npm test` before pushing;
  a schema failure means the generator emits a field Kong doesn't accept: fix the generator, not the fixture.
- Types are JSDoc comments checked by `tsc` (shapes in `site/js/types.d.ts`). A new answer, option value or blueprint field goes there first.
  The live blueprint derives from incomplete answers, so `derive()` must work when any answer is missing.
- Generated config must follow Kong Gateway 3.15 to 3.17 / AI Gateway 2.2 to 2.4 field names (version-specific fields only when the version step says so). When adding an option, verify the field
  in the Kong source or docs first; `labMatch()` badges only paths that were actually run in a lab.
- Versioning: patch for UI and hardening changes, minor for new wizard options or outputs, major for an ID format change.
- Actions are pinned by commit SHA and the base image by digest (Actions settings require SHA pinning); let Dependabot bump them.
- No Kong-internal material (roadmap IDs, internal tickets, Slack, customer names): this repo is public-facing.
