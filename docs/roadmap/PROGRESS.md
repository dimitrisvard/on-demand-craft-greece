# Roadmap progress log

Work order: `docs/roadmap/PLAN.md` (version 4). Read this file first in every session.
Order of the packages: PLAN 0.2. One entry per package, newest on top.

## Status

| # | Package | State | Deployed |
|---|---|---|---|
| 1 | WP 0 Ground truth | in progress | |
| 2 | WP 0.1 Secret scan | done | |

States: `done`, `partial` (what is missing is in the entry), `needs owner test`, `open`.

## Map (what later packages reuse)

- Test database: `workers/shared/test/helpers/sqlite-driver.ts` builds the migrated database once per day and copies it
  per test. Never replay the migrations by hand in a test.
- Production facts: workflow "Ops diagnostics (read only)" (`ops-diagnostics.yml`), sections in
  `workers/ops/scripts/diagnostics.mjs`. Its logs are public: a new count goes into `COUNT_QUERIES`, a new text passes
  `redact()` or `label()`.
- Provider keys: Workflow `provider-check` (`workers/ops/src/workflows/provider-check.ts`). A new provider = one entry in
  `checks` there and its name in `PROVIDERS` of `diagnostics.mjs`.

## Entries

### WP 0.1 Secret scan

- **Changed:** `.gitleaks.toml` (default rules plus the key formats of this project) and a job "Secret scan" in
  `auto-merge-claude.yml`: it scans the files and the new commits of every `claude/**` push, and the merge waits for it.
- **Scan of the whole history (929 commits, all branches), 24 December 2026:** gitleaks 23 findings, own patterns 21
  findings; each read by hand. On `main`: 0 credentials (all placeholders, header names or synthetic test values). In
  older commits: 3 credentials and 1 public browser key. Which ones: only in the message to the owner.
- **Checked:** the current tree is clean; a file with three generated keys is found; `git` mode over `origin/main..HEAD`.
- **Flags:** none. **Migrations:** none. **Deploy:** pending
- **Not checked:** whether the old credentials still work. They were not tried; they are to be treated as valid.
- **Owner:** rotate the credentials named in the message.

### WP 0 Ground truth

- **Changed:** `ops-diagnostics.yml` has one switch per section: `flags`, `secret_names`, `counts`, `resources`,
  `providers` (off by default: it holds two tiny paid AI calls), `translations` (as before; `tail_seconds` is now 0).
  New Workflow `provider-check` in microns-ops, started by hand only, one call per provider, fixed words as result.
- **Checked:** unit tests of every answer mapping and of the log filters; the queries run on the migrated test schema.
  Against Cloudflare itself only after the deploy: the API paths and what the token may read.
- **Flags:** none. **Migrations:** none. **Deploy:** pending
- **Provider key results** go into the message to the owner, not into this file (PLAN rule 12).

State on 24 December 2026 (`pending` = to be filled from the first diagnostics run):

| # | Item | State |
|---|---|---|
| 1 | Commit each Worker runs | pending |
| 2 | Feature flags (enabled, value) and KV mirror | pending |
| 3 | Optional secrets present on microns-ops (names) | pending |
| 4 | Provider keys | in the message to the owner |
| 5 | AI Gateway: Gemini route, one Anthropic call | pending |
| 6 | Email Routing on `rfq.micronshub.eu`, authserv-id | pending |
| 7 | Counts: inbound mail, agent runs, quotes, pricing rules, leads, requests, orders | pending |
| 8 | Deploy result visible from the session | pending |
| 9 | Open rows of `OWNER-TASKS.md` and `MANUAL_STEPS.md` OW-9 to OW-26 | pending |

Owner steps that block stages 1 and 2: pending
