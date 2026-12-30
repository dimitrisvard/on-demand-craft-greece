# Phase 7 build spec: Supabase replaced by a compatible data plane on Cloudflare (D1, R2, Workers)

Status: built and gated locally · 2026-12-08 · build specification, second version of 2026-12-06 (the independent review of the security, compatibility and delivery lenses is folded in, dispositions in Appendix D) · the code is built and tested locally on the branch `claude/microns-cloudflare-migration-j6ffpt`; gate G7 passed on every row on 2026-12-08 after an adversarial verification of the build; build record, gate results and follow-ups in [PLAN.md](../PLAN.md) §5.7; nothing is deployed or applied. The owner-accepted deviations DV7-29…DV7-45 (§11.1) and the build amendments BA7-1…BA7-39 (§11.4) are current where they differ from §1–§10; the amendments of 2026-12-08 (BA7-26…BA7-39) are also written into §3.2, §4.3.6, §4.4.3, §4.4.6, §4.6.1–§4.6.4, §4.7.1, §4.7.2, §4.9.3, §4.9.5, §4.9.6, §4.10.1, §4.10.3, §4.10.4, §4.11, §4.14, §4.18, §5.3, §5.4 (the link expectation of DV7-31), §5.5, §5.8 and §9.3 (OW7-7). The owner steps are executed with [COWORK_RUNBOOK.md](../COWORK_RUNBOOK.md), which is current where its order or detail differs from §9–§10 (for example: the first ops deploy follows the name-server switch, because a Workers Custom Domain needs an active zone; the Telegram webhook secret is generated in the same command that sets the webhook).

Scope: PLAN.md §5.7 (Phase 7, made mandatory by the owner on 2026-12-06) under the owner decisions D7-1…D7-18 recorded in §1.1. Everything Supabase provides today (Postgres with PostgREST, GoTrue auth, Storage, Edge Functions, pg_cron, Realtime) is replaced on Cloudflare this week, after which the Supabase project is paused and later deleted. The unchanged `@supabase/supabase-js` 2.101.1 browser client and the unchanged server code (`api/*.js`, `lib/*`, the Phase 2–5 Worker code) keep working against a Supabase-compatible subset served by `microns-ops` on D1 and R2.

Related (repo): [PLAN.md](../PLAN.md) §5.7 (outline), §5.2–§5.6 (build records) · [MANUAL_STEPS.md](../MANUAL_STEPS.md) · [RISKS.md](../RISKS.md) (R-64…R-70) · [PHASE2_SPEC.md](PHASE2_SPEC.md) · [PHASE4_SPEC.md](PHASE4_SPEC.md) · [PHASE5_SPEC.md](PHASE5_SPEC.md) · [PHASE36_SPEC.md](PHASE36_SPEC.md).
Related (scratch, not in the repo): `p7/live-schema.json`, `live-functions.sql`, `live-triggers.json`, `live-policies.json`, `live-cron.json`, `live-storage.json`, `live-auth.json`, `extensions.json`, `migration-drift.md` (live structure, read-only dump 2026-12-06); `frontend-calls.json`, `frontend-features.md` (every supabase-js call in `src/`); `server-side.md`, `edge-functions.json`; `wire-protocol.md` (supabase-js 2.101.1 wire protocol from the locked tarballs); `cloudflare-facts.md`; `harness-and-conventions.md`.

> **Handling.** §0–§12 and Appendix C follow the public-repository rules (no secret values, no hostnames that are not already public, security only as intended rules, no description of how the live project is configured today). **Appendix P is private** and lives outside the repository (`p7/PHASE7_PRIVATE.md` in the build scratchpad): never copy it, or anything it says, into the repository, a commit message, a PR, a code comment, a test name or a log line. Builders of WP7-3, WP7-5, WP7-6, WP7-8b and WP7-9 read Appendix P together with this file.

Evidence tags:

| Tag | Meaning |
|---|---|
| `path:line` | Repository branch `claude/microns-cloudflare-migration-j6ffpt`, HEAD `dac30d9` (2026-10-09, tree clean) |
| live 2026-12-06 | Read-only SELECTs on the Supabase project (catalog data and counts only) |
| wire §x | `p7/wire-protocol.md` section x (supabase-js 2.101.1, every request recorded with the real package code) |
| FE §x / SS §x | `p7/frontend-features.md` / `p7/server-side.md` section x |
| CF §x | `p7/cloudflare-facts.md` section x (CF docs fetched 2026-12-06; PROBE = measured locally) |
| HC §x | `p7/harness-and-conventions.md` section x |
| DR §x | `p7/migration-drift.md` section x |

Verification runs made for this spec (2026-12-06):

| Run | Result |
|---|---|
| Live: duplicates of `marketing_campaign_recipients` on `(campaign_id, subscriber_id, sequence_number)` and on `(campaign_id, subscriber_id)` | 0 and 0; no NULL `sequence_number` (the unique key of §4.3.6 can be created on the imported data; `export.mjs` repeats this check before every copy, §4.18) |
| Not recorded: the PostgREST "Max rows" setting of the project | The engine uses Supabase's default 1,000 (F7-29); the owner reads the setting at OW7-7 (read-only) and Claude changes the one constant if it differs |
| Live: largest values | `articles.content` max 55,002 bytes, 0 rows above 90 KB; `content_pages.sections` max 26,609 bytes; largest `service_pages` row 16,754 bytes (every value fits one D1 statement; the chunked-append path of §4.18 is a safeguard only) |
| Live: database collation and time zone | `en_US.UTF-8`, `TimeZone = UTC`, Postgres 15.8 (RFQ and PO numbers are dated in UTC; text ordering is approximated, F7-10) |
| Live: users without a password hash | 0 of 23 (all can sign in with their existing password, D7-9) |
| Repo read: `workers/site/test/fixtures/seo/rest.json` | 50 recorded REST answers; timestamps in the form `2026-02-22T07:01:54.50318+00:00` (the canonical format of §4.3.2 is exactly this form) |
| Repo read: `workers/ops/src/db/postgrest.ts:46-51`, `workers/shared/src/auth/postgrest.ts:55-96`, `workers/shared/src/auth/supabase-jwt.ts:22-27`, `workers/site/src/auth/db.ts:31-37`, `workers/mail/src/db.ts`, `workers/site/src/sitemap.ts`, `workers/site/src/seo/handler.ts:125-128, :180, :480-486`, `workers/ops/src/mcp/context.ts:78-83`, `workers/ops/src/ports/index.ts:316` | Every server-side data caller either takes a `fetch` seam or calls the global `fetch` against `SUPABASE_URL` (or the hard-coded project origin in `api/sitemap.js:24`); the in-process design of §4.13 relies on this |
| Repo read: `src/utils/partnerAuthUtils.ts:26, :59` | The two partner helpers call the relative path `/functions/v1/<name>`; with the same-origin data plane (F7-1) they reach the function router without a frontend change |

---

## 0. Ground rules for every builder

| # | Rule | Evidence |
|---|---|---|
| G7-1 | The ground rules of the earlier phases apply unchanged (P2 G-1…G-9, P4 R-1…R-10, P5 G5-1…G5-8, P36 G36-1…G36-8): one owner work package per file; never deploy, upload, `secret put`, create a Cloudflare resource or apply SQL to a remote database; never call `www.micronshub.eu`, the apex, a tenant host or `*.vercel.app`; Supabase is read-only (SELECT) and only where a work package says so; never print a key, a token, a password hash or personal data; toolchain pins wrangler 4.145.0, vitest 5.0.3, TypeScript 7.0.2, `@cloudflare/workers-types` 5.20260930.2, Node 22 (≥ 22.18 for TypeScript type stripping in the tools); British spelling; no emojis | PHASE36_SPEC.md G36-1; HC §1.1 |
| G7-2 | Vercel stays deployable and is the rollback target until the Supabase project is paused (D7-15). No work package edits, moves or deletes `vercel.json`, `middleware.ts`, `middleware/**`, `api/**`, `lib/**`, `index.html`, `vite.config.ts`, the root lockfile, `supabase/migrations/**`, `supabase/rollback/**`, `supabase/functions/**`, `supabase/tests/**` (WP7-13 retires some of them after the cutover, §6) | PLAN.md §2; G36-2 |
| G7-3 | Frontend changes reach Vercel production on merge (P2 G-6) and must not change what the Vercel build does: every new runtime behaviour in `src/` is gated by the build variable `VITE_DATA_SAME_ORIGIN`, which Vercel never sets (F7-7) | G36-4 |
| G7-4 | Earlier test files change only at the extension points of §3.3 and for the deliberate deviations of §11.1 (DV7-n); every other earlier expectation stays as written. A failing earlier test that is not on those lists is a defect of the new code | R-10 (PHASE4_SPEC.md:48); F5-24; HC §1.7 |
| G7-5 | Public wording (G36-6): comments, test names, READMEs, commit messages and this spec state the rule a change enforces ("rows of other customers are not returned"), never what the live project allows today; masked columns are named by mask ID in prose (M1, M2); code, tests, READMEs and commits never mention Appendix P or its content; secret-shaped test literals are built at runtime | G36-6 |
| G7-6 | Data: fixtures are synthetic; no file in the repository contains a row of the live database, an e-mail address of a real user or a password hash. The committed schema snapshot is structure only (§4.3.7). The data-move tools print counts, checksums and table names only | D7-14 |
| G7-7 | D1 dialect: generated SQL uses only `json_object`, `json_group_array`, `json_each`, `json_extract`, `json_valid`, `json_type`, `json_array_length`, `json`, `json_set`, `json_insert`, `json_remove`, `instr`, `lower`, `length`, `substr`, `trim`, `rtrim`, `replace`, `hex`, `randomblob`, `abs`, `round`, `coalesce`, `nullif`, `ifnull`, `typeof`, `CAST`, `strftime`, `count`, `sum`, `max`, `min`, `CASE`, `EXISTS`, `IN`, `LIKE … ESCAPE`, `GLOB`, `JOIN`/`LEFT JOIN`, `GROUP BY`, `ORDER BY`, `LIMIT`/`OFFSET`, CTEs, `INSERT … SELECT`, `INSERT … ON CONFLICT … DO UPDATE/NOTHING`, `RETURNING`; no transaction statements; at most 100 bound parameters and 100 KB per statement; at most 127 arguments per SQL function call (so a `json_object` holds at most 63 key/value pairs; wider objects are built as `json_insert(json_object(<first 63 pairs>), <next pairs>)` chains, each call within 127 arguments, asserted by the SQL builder); LIKE/GLOB patterns at most 50 bytes; no compound SELECT; every multi-statement write is one `batch()`. `node:sqlite` accepts more than D1 (for example more function arguments), so the builder's own assertions, not T1, enforce these limits | CF §1.1, §1.3, §1.8 |
| G7-8 | Logging: prefixes `[microns-site]`, `[microns-ops]`, `[microns-mail]`; one line per data-plane request `data <surface> <table or function> <method> <status> <ms>`; never a query string, filter value, body, token, cookie, password, e-mail address or storage path | P2 G-7 |
| G7-9 | The in-process interceptor (§4.13) is never active outside workerd unless a test installs it explicitly; the T2-only vars `T2_DATA_ADMIN` and `T2_DATA_STUB_URL` never appear in a production configuration (the bundle checks refuse them) **and** fail closed at run time (§5.5 "Runtime guards"): the T2 seams refuse to act when a production-only binding is bound, outside a loopback host, or with a non-loopback stub URL, and log the refusal | P4 §6.4; PHASE4_SPEC.md:1027 |
| G7-10 | Wave 0 signatures (§4) are frozen once WP7-0 lands; a builder who needs a change stops and records it as a build amendment (BA7-n) agreed with the WP7-0 owner; nobody edits a file owned by another work package | P4 §3.3 |

---

## 1. Decisions

### 1.1 Owner decisions (binding, 2026-12-06; the owner asked for the best choice and the whole move this week)

| # | Decision (short form) | Where it is built |
|---|---|---|
| D7-1 | Phase 7 is mandatory; every Supabase service is replaced (D1, Workers, R2, Cron, Durable Objects); no Supabase dependency remains at runtime | whole spec |
| D7-2 | Supabase-compatible data plane ("compat") so the unchanged supabase-js 2.101.1 client and the server code keep working: PostgREST subset `/rest/v1`, GoTrue subset `/auth/v1`, Storage subset `/storage/v1`, function router `/functions/v1`, Realtime stub `/realtime/v1/websocket`; exactly the used features, everything else fails closed with a PostgREST- or GoTrue-style error. Rejected: rewriting 77 frontend files to a typed `/api/data` client | §4.4, §4.9–§4.12 |
| D7-3 | A pure engine in `workers/shared/src/data/` behind a `SqlDriver` (D1 in production, `node:sqlite` in tests); HTTP surfaces in `microns-ops`; `microns-site` routes `/rest/v1/*`, `/auth/v1/*`, `/storage/v1/*`, `/functions/v1/*`, `/realtime/v1/*` on every host it serves to ops over `OPS`, before the SEO handler; same origin in production; CORS only for local dev and the build-time prerender | §3, §4.2, §4.14 |
| D7-4 | `src/integrations/supabase/client.ts` resolves the URL at runtime (micronshub hosts and the preview host → `window.location.origin`, else `VITE_SUPABASE_URL`); `VITE_SUPABASE_ANON_KEY` becomes a public constant; the session storage key changes and every user signs in once | §4.15 (with F7-7) |
| D7-5 | Server code never calls the data plane over the public network: the ops `Db` port gets a D1 implementation with the same semantics (incl. `23505`); supabase-js users in Workers get an in-process fetch; `restRequest` callers, the mail Worker, the SEO handler and the sitemap use the engine in-process; per caller the variant that keeps existing tests byte-identical | §4.13 |
| D7-6 | One D1 database `microns-db` (jurisdiction `eu`), binding `DB` on ops, site and mail; schema generated by a committed generator from a committed structure-only snapshot of the live database plus the unapplied agent-layer migration and the fixes for known breakages; type mapping, canonical formats, defaults and output codecs defined; the generator also emits the TypeScript schema metadata and regenerates `src/integrations/supabase/types.ts` | §4.3 |
| D7-7 | Policies as code over an auth context; live intent and UI expectations as the start, over-exposures closed; default deny; policies apply to embedded resources; the in-process service principal bypasses policies; the public spec describes the intended model only | §4.5, §4.6 |
| D7-8 | Every live public function (36) and every agent-layer function is re-implemented in TypeScript on D1 or dropped with a reason; only allow-listed functions are callable through `/rest/v1/rpc`; every live trigger (23) becomes an engine hook or is dropped; the engine maintains `updated_at` on every table that has it | §4.7, §4.8 |
| D7-9 | GoTrue-compatible subset in ops on D1 auth tables; existing bcrypt hashes verified with bcryptjs; new hashes cost 10; weaker hashes rehashed on login; HS256 access tokens (3,600 s) signed with `AUTH_JWT_SECRET`; opaque refresh tokens stored hashed with one-time rotation and a short reuse grace; auto-confirmed sign-up; the intended effect of the `auth.users` triggers; recovery mail through Resend with `/auth/v1/verify` redirecting to `redirect_to#access_token=…&type=recovery`; redirect allow-list; verbatim error texts; 503 (never 500) for temporary failures; rate limits by e-mail and IP; admin subset for the partner functions; `workers/shared/src/auth/supabase-jwt.ts` verifies locally with a cached session-revocation check; sessions are not migrated | §4.9 |
| D7-10 | One EU R2 bucket for files, key `<bucket>/<path>`; Supabase bucket names keep working; public reads at `/storage/v1/object/public/…`; HMAC-signed URLs; tight write rules per bucket; bucket-admin calls answered harmlessly; stored Supabase Storage URLs rewritten during the data move; sitemaps served from R2 | §4.10, §4.18 |
| D7-11 | NOT_PORTED functions ported and PARTIAL ones finished in ops under `/functions/v1/<name>` with the same contracts and role checks; OBSOLETE and live-only functions dropped with reasons; the relative callers work through the same-origin router; one Telegram webhook serves lead and tender commands | §4.11 |
| D7-12 | The 10 pg_cron jobs run from the ops schedule table on D1; the Phase 5 per-job flags are kill-switches seeded ON; no 7-day parity windows; Supabase crons stop at cutover, right after the final copy, so the two never both write (built as a write freeze at the final copy and the pause after the smoke test, F7-31, DV7-15) | §4.16, §9 |
| D7-13 | Realtime: a Phoenix-protocol stub that acks join, heartbeat and leave; polling in the e-mail inbox page | §4.12, §4.15 |
| D7-14 | Data-move tools in `scripts/phase7/` (read-only export by DSN, transform with the generated schema, chunked `wrangler d1 execute --remote` import, per-table counts and checksums, storage copy, auth-user export; idempotent full reload; counts only on screen; credential-bearing rows move as data and are never readable from a browser) | §4.18 |
| D7-15 | Rollback until Supabase is paused: the Phase 3 route rollback to Vercel (still on Supabase); writes made on Cloudflare after the cutover are not copied back; after the pause: D1 Time Travel (30 days) plus the owner's final private export | §9.4 |
| D7-16 | One-week schedule with compressed waits (48 h → about 24 h observation; no 7-day parity windows; Vercel paused after one good day and kept paused, not deleted, until the end of the week; VPS stopped after the CAD Container is confirmed); the risk of each compression stated | §10 |
| D7-17 | The Phase 6 access-model bundle (DB6) is dropped; its intent lives in §4.6 and its tests; Supabase-only manual rows are superseded | §9.1 |
| D7-18 | Tests: engine on `node:sqlite`; conformance suite with the real supabase-js 2.101.1 for every distinct live call shape; policy matrix per table × role × command; auth, storage and transform tests; the T2 harness runs on the real compat over local D1; SEO parity stays green; pinned tests that change are declared | §5 |

### 1.2 Fixed decisions (where the evidence left a choice; binding for the build)

| ID | Decision | Reason |
|---|---|---|
| F7-1 | The data plane enters ops through the existing `OPS` binding's `fetch()`: `OpsApi.fetch(request)` serves `/rest/v1`, `/auth/v1`, `/storage/v1`, `/functions/v1` and answers 404 with no body for anything else (and for a call without a request, as today) | No new binding (the pinned service list `workers/site/test/env-api.test.ts:249` stays), HTTP semantics and streamed bodies over the service binding, `OpsApi.handle()` untouched |
| F7-2 | The Realtime stub is served by `microns-site` itself (`workers/shared/src/data/realtime-stub.ts`), not by ops | It touches no data; it avoids holding a second Worker invocation per socket; a WebSocket response stays inside one Worker |
| F7-3 | In-process origin `https://data.microns.internal` (reserved `.internal` name, never resolvable, same convention as `cad-input.internal` of Phase 5). Each Worker installs an interceptor (§4.13) that answers requests to this origin and to the legacy project origin `https://cfjrtmtaitwzggzpkhxi.supabase.co` in-process; every other URL goes to the real `fetch` | Unchanged server code (`api/*.js`, `lib/*`, `api/sitemap.js` with its hard-coded origin, `restRequest`, the SEO handler) keeps working byte-identically and never reaches the network (D7-1, D7-5) |
| F7-4 | The env names `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` are kept with new meanings: the var `SUPABASE_URL` = the in-process origin; the secret `SUPABASE_ANON_KEY` = the public anon constant `microns-public-anon-key`; the secret `SUPABASE_SERVICE_ROLE_KEY` = the **in-process service key**, a random value set by the owner per Worker that never leaves Cloudflare | Every consumer (`process.env` in `api/*.js`, the names checks of the site gate, `secrets.required` of all three Workers) keeps working without an edit; renaming is FU7-3 |
| F7-5 | The service principal exists only in-process: the interceptor grants it only when (a) the Worker's in-process service key is at least 32 characters, (b) the request's `apikey` header equals it (constant-time compare) and (c) the `Authorization` header is absent or `Bearer <the same key>`. A request with the service `apikey` and a user's bearer resolves to that user (as PostgREST takes the role from the bearer); any other bearer is resolved as on the public plane. A missing or short key never grants service. The public data plane never grants it, whatever the request carries | Least privilege; an outbound fetch of a URL a user supplied (scrapers) cannot become a service call, because it cannot set that header; `api/_lib/admin-auth.js:31-34` pairs a key with a user bearer and must get the user |
| F7-6 | One cutover window C7 combines the Phase 3 `www`/apex/wildcard flip with the data cutover; there is no dual-backend mode and no flag `data.backend` | Before the flip nothing in production uses the Workers, so they can run on D1 from their first deploy; a Worker on Supabase and a frontend on D1 (or the reverse) would split writes; rollback stays the Phase 3 record flip (D7-15) |
| F7-7 | The runtime URL rule of D7-4 is active only when the build variable `VITE_DATA_SAME_ORIGIN` is `1`: the preview workflow always sets it, the production workflow sets it once the repository variable `DATA_CUTOVER` is `done`, Vercel never sets it | Vercel and the pre-cutover production build keep talking to Supabase, so the Vercel rollback of D7-15 works and merging changes nothing on Vercel (G7-3) |
| F7-8 | New EU bucket `microns-storage` (binding `STORAGE_FILES` on ops and site), not a prefix in `microns-private` | Objects that may be served publicly are isolated from the private archive (raw e-mail, CAD inputs): a path-handling defect in the storage surface can never reach those objects |
| F7-9 | Canonical timestamp = the PostgREST JSON output with session time zone UTC: `YYYY-MM-DDTHH:MM:SS[.f]+00:00`, fraction of 1–6 digits without trailing zeros. It sorts correctly as text (§4.3.2) | Imported values need no conversion; responses equal what the app received; the 51 SEO cases and the replay test (§5.6) compare equal |
| F7-10 | `numeric` is stored as REAL and returned as a JSON number; text `ORDER BY` uses `COLLATE NOCASE` then the binary order; `ilike` folds ASCII only; `%term%` patterns use `instr()` (§4.4.3, §4.4.4) | D1 has no decimal type, no ICU and a 50-byte LIKE limit; values compare equal after `JSON.parse`; volumes are small |
| F7-11 | Ownership of customer rows is by `user_id` only, never by an e-mail address in a row predicate. An existing unlinked `customers` row is linked to an account only (a) after the owner of its address opened the one-time link mailed at sign-up (§4.9.3 `type=link`), or (b) once, at the data move, for accounts that exist at the final copy (§4.18 transform). The quote RPC never links: a signed-in caller uses its own row (or gets a new one), an anonymous caller is attached only to an unlinked row (§4.7.1). A customer cannot change the e-mail address of its row to another address (column guard, §4.6.3) | Sign-up does not verify an e-mail address (it stays auto-confirmed, D7-9), so row ownership rests on the account id and an address is trusted only after a mailed link was opened |
| F7-12 | The public quote flow's follow-up writes (file references, direct-order row) are accepted only for an RFQ created at most 30 minutes earlier, with the column constraints of §4.6 (a file reference's path must start with that RFQ's id or number, at most 50 files, one order). Only the anonymous `create_public_rfq` call counts against the per-IP limit `DATA_RATE_LIMIT_PUBLIC`; the follow-up inserts are bounded by these rules, not by a rate limit | The same rule as the Phase 2 upload gate (`workers/site/src/auth/gate.ts:395-437`); the quote form needs these writes (`src/components/quote-form/MultiStepQuoteForm.tsx:495, :510, :542`) and makes one insert per file, logging failures only (`:477-530`), so a per-insert rate limit would drop file references silently |
| F7-13 | Hooks run in the engine (JavaScript and SQL inside the write statements), not as SQLite triggers | Imports write raw SQL and must not fire hooks (checksums stay exact); every API write path (REST, `Db`, RPC helpers) goes through the engine |
| F7-14 | `AUTH_JWT_SECRET` is an optional env field checked where it is used, not in `secrets.required`. On ops a missing secret makes the auth surface and user-bearer resolution answer 503. On the site a missing secret only disables the local fast path: the site gate and the site's in-process handler forward user-token work to ops over `OPS` (§4.13), so nothing breaks; OW7-12 checks that the secret is listed on the production site version | Convention DV-9 (a listed secret that does not exist blocks every deploy); the pinned `secrets.required` tests stay as written |
| F7-15 | Refresh token = `<id>.<mac>` with `id` 16 random bytes and `mac` = HMAC-SHA256(`AUTH_JWT_SECRET`, `rt:` + id), both base64url; D1 stores the id, the SHA-256 of the token, the parent id and the state | Stored hashed (D7-9); within the 10 s reuse grace the engine can return the same child token by recomputing its MAC, as GoTrue does, without storing it |
| F7-16 | The per-job flags are seeded ON in D1 (D7-12); `scripts/phase7/flags.mjs off\|on` is the kill-switch the runbook uses to hold the jobs off during rehearsals and until the Supabase pause | Rehearsal imports must not run jobs with side effects (Telegram alerts, IndexNow, e-mail) next to the live pg_cron jobs |
| F7-17 | The production build uploaded at C7 prerenders from Supabase (still live, published content equal to the final copy); right after the pause the owner changes the `VITE_*` secrets and runs one more production upload and deploy, which prerenders from `https://www.micronshub.eu`; every later build does the same. The browser's data and function URLs never depend on the build value on micronshub hosts (F7-32) | The prerender needs a data source the build machine can reach before `www` serves the Worker; the extra rebuild removes the Supabase host from the deployed bundle and proves the post-pause build path the same day |
| F7-18 | The SEO handler and the sitemap read in-process as the **anonymous** principal (they send the public anon key, as today) | Least privilege; they read only published rows; the 51 offline SEO cases pass `fetch` explicitly and are not affected (DV7-13) |
| F7-19 | The partner functions call the auth core in-process (`auth/admin.ts`); `/auth/v1/admin/*` answers 403 `not_admin` to every caller | No caller needs the admin HTTP API after the port; fail closed (D7-2) |
| F7-20 | `D1Db implements Db` over the engine API (no HTTP layer); `PostgrestDb` stays in the repository, constructed only when `DB` is not bound (tests), until WP7-13 | Same semantics and error codes from one engine; the earlier `Db` contract tests run unchanged |
| F7-21 | Every row a read returns is built in SQL as one JSON object (`json_object`), embedded resources as correlated `json_object` / `json_group_array` subqueries; the engine `JSON.parse`s one column per row | One codec path for top-level and embedded rows (booleans, JSON, arrays converted in SQL); no 100-column result limit |
| F7-22 | A `WITH CHECK` predicate that cannot be decided in JavaScript is enforced by a guard statement in the same batch: `INSERT INTO _policy_guard(ok) SELECT NOT EXISTS (…violating rows…)`; the table's `CHECK (ok = 1)` named `policy_check` aborts the batch; a final `DELETE FROM _policy_guard` empties it | D1 has no interactive transactions (CF §1.3); the batch rolls back atomically; the error is recognised by its constraint name and answered 42501 |
| F7-23 | Unknown function names answer 404 `{"code":"NOT_FOUND","message":"Requested function was not found"}` | The Supabase answer for a missing function; functions-js turns any non-2xx into `FunctionsHttpError` |
| F7-24 | The single-subreddit scan of the lead monitor requires a staff session; the page sends the session token (one call site, `src/pages/dashboard/LeadMonitorPage.tsx:241`) | Every function route has a role check (D7-11); the page is staff-only |
| F7-25 | Telegram: one handler `functions/telegram.ts` serves `/functions/v1/telegram-leads-bot` and `/functions/v1/telegram-tenders-bot`; the webhook points at the first; updates must carry `X-Telegram-Bot-Api-Secret-Token` = `TELEGRAM_WEBHOOK_SECRET` and come from `TELEGRAM_CHAT_ID` | One bot token = one webhook (D7-11) |
| F7-26 | The list of masked columns and their mask expressions is in Appendix P §P-4; the code (`policy/masks.ts`) is public and states only the rule | G7-5 |
| F7-27 | Sitemap writes of the Phase 5 `sitemap` Workflow (`workers/ops/src/ports/p5.ts:305-333`, unchanged) reach R2 through the in-process storage surface; `api/sitemap.js` reads them back in-process through the legacy origin; R2 is the served source (D7-10, FU-13 closed) | No change in `sitemap.ts`, `api/sitemap.js` or `p5.ts`; their tests stay byte-identical |
| F7-28 | Column write rules are **value guards**, not name bans (§4.6.3): an insert may carry a guarded column with its permitted value (for example `source = 'web'`, `inbound_email_id = null`), an update may carry it unchanged; only a different value is refused (42501 `permission denied for column <col>`) | The rules they replace checked values (`supabase/migrations/20261005_agent_layer.sql:579-616`); UI flows send whole rows back (`src/pages/customer/MyProjectsPage.tsx:59-79`, `src/pages/OrderDetailsPage.tsx:1000-1010`) |
| F7-29 | Reads are capped at `MAX_ROWS = 1000` rows per request (Supabase's default "Max rows"), applied by `engine.select()` as an implicit `LIMIT` when the request has none or a larger one; `Content-Range` and `count` behave as on PostgREST with the cap. Raising it is FU7-8 | Unchanged clients (`api/sitemap.js:186`, the SEO console) get the same answers as today; the parity checks of OW7-12 compare like with like |
| F7-30 | No account lockout. Password attempts are limited per IP and per (e-mail, IP); the unknown-e-mail path runs a bcrypt compare against a cost-10 dummy hash (computed once per isolate, §4.9.4), and recovery mail is sent after the answer (`ctx.waitUntil`), so timing does not reveal which addresses exist | D7-9 asks for rate limits, not a lockout; an account-wide lockout lets anyone keep a known account locked; GoTrue has none |
| F7-31 | Supabase writers are frozen at the start of the final copy (OW7-13): the 10 pg_cron jobs are deactivated and anonymous and signed-in execution of the quote RPC is revoked, both by SQL the owner runs and the rollback reverses. The project is paused after the smoke test; a read-only delta export before the pause shows whether anything else was written (`run.mjs delta`, `diff.mjs`) | D7-12 (the two never both write) while keeping Supabase alive for the rollback until the smoke test passed |
| F7-32 | The browser resolves every data-plane URL at run time, not only the client's: `data-url.ts` exports `dataBaseUrl()`, used by `client.ts` and by the 12 direct function calls in six dashboard files; on micronshub hosts and the preview host it is the page's origin | Those calls built their URL from the build-time `VITE_SUPABASE_URL` (frontend-calls.json `direct_fetches` D01, D05–D15) and would otherwise reach Supabase from a bundle built before the pause |
| F7-33 | The schema migrations `0001_schema.sql` and `0002_seed.sql` are frozen once applied to the production database (OW7-5). Later schema changes are additive migrations `000N_<name>.sql` generated from `scripts/phase7/schema/changes/000N_<name>.json`; before C7 a non-additive fix uses `reset-schema.mjs` (empties the database and re-applies, then holds the jobs off) | D1 records applied migrations in `d1_migrations` and never re-applies an edited file (CF §1.7) |

---

## 2. Architecture

### 2.1 Request paths after the cutover

```
browser on https://www.micronshub.eu, https://<tenant>.micronshub.eu, the preview host
  supabase-js (same origin) ──► microns-site router
        1 redirects · 2 sitemaps · 3 /api/* · 3b data plane · 4 SEO · 5-6 assets
        3b: /realtime/v1/websocket ──► realtime stub (site, F7-2)
            /rest/v1/* /auth/v1/* /storage/v1/* /functions/v1/* ──► env.OPS.fetch(request) (F7-1)
                 microns-ops data-plane app: CORS → principal (anon | user; never service)
                   /rest/v1      engine (parse → policy → SQL → D1)            workers/shared/src/data/**
                   /auth/v1      GoTrue subset on D1 auth tables               workers/ops/src/data-plane/auth/**
                   /storage/v1   R2 microns-storage + policies                 workers/ops/src/data-plane/storage/**
                   /functions/v1 function router → ported handlers             workers/ops/src/data-plane/functions/**

server code inside a Worker (site, ops, mail; Workflows, queues, crons, Durable Objects)
  fetch("https://data.microns.internal/…")  or the legacy project origin
        ──► interceptor (F7-3) ──► same handlers in-process; principal service only with the in-process key (F7-5)
  ops Db port ──► D1Db ──► engine API (no HTTP)                                F7-20
```

### 2.2 What stays as it is

The Phase 2 `/api/*` router, its gates and the shim; the Phase 4 and 5 code paths (Workflows, queues, Durable Objects, the schedule table); the SEO handler and the sitemap route; the redirect table; `api/*.js`, `api/_lib/*`, `lib/*`; the Vercel copy. Their data access changes only underneath (§4.13).

### 2.3 Cutover model (F7-6)

Until C7 nothing in production uses the Cloudflare Workers; the preview runs on D1 loaded by a rehearsal copy. At C7: production site version uploaded with `VITE_DATA_SAME_ORIGIN=1` and checked → Supabase writers frozen (F7-31) → final copy → that version deployed → DNS flips (Phase 3 S12–S14) → smoke test → delta check → Supabase paused → production rebuilt from `www` (F7-17) → per-job flags on. Rollback before the pause is the Phase 3 record flip back to Vercel plus lifting the freeze; after the pause it is restoring the project first (§9.4).

---

## 3. Layout and file ownership

### 3.1 Work packages (one builder each; files disjoint; details and acceptance in §6)

| WP | Name | Wave | Depends on |
|---|---|---|---|
| WP7-0 | Contracts (types, signatures, throwing stubs, package pins) | 0 | — |
| WP7-1 | Schema generator, snapshot, D1 migrations, generated metadata and frontend types | 1 | WP7-0 |
| WP7-2 | Engine core (parser, SQL builder, codecs, embedding, writes, count, single, errors, REST surface); delivers `codec.ts` (with `time.ts`) first | 1 | WP7-0 (WP7-1 output for the full-schema tests) |
| WP7-3 | Policies (auth context, rules, compiler, masks) and the policy matrix | 1 | WP7-0 |
| WP7-4 | RPC registry and table hooks | 1 | WP7-0, WP7-2 (`codec.ts`: `roundNumeric`) |
| WP7-5 | Auth (GoTrue subset, tokens, sessions, local verification) | 1 | WP7-0 |
| WP7-6 | Storage (bucket registry, R2 surface, signed URLs) | 1 | WP7-0 |
| WP7-7 | Data-plane app, in-process interceptor, `D1Db`, Worker wiring | 2 | WP7-2…WP7-6 |
| WP7-8a | Function router and content, leads, collectors, campaign, social handlers | 1 | WP7-0 |
| WP7-8b | Partner auth, user e-mail, Telegram, Xometry review, CAD and manufacturing PDF handlers | 1 | WP7-0, WP7-5 (admin API) |
| WP7-9 | Data-move tools | 1 | WP7-0, WP7-1 (metadata), WP7-2 (`codec.ts`) |
| WP7-10 | Frontend (client URL, function URLs, inbox poll) and build workflows | 1 | WP7-0 |
| WP7-11 | Conformance suite, SEO replay, T2 on local D1 | 2 | WP7-1…WP7-8 |
| WP7-12 | Configuration, bundle checks, pinned-test updates, gate G7 | 2–3 | all |
| WP7-13 | Post-cutover retirement and documentation (after the gate and C7) | 4 | C7 + 24 h |

### 3.2 Tree and owners (`+` new, `~` changed at an extension point, `=` unchanged; owner in brackets)

```
workers/shared/src/data/
  + types.ts                         [WP7-0 → WP7-2]  every shared type of §4 (frozen after wave 0)
  + constants.ts                     [WP7-0 → WP7-2]  origins, anon constant, default tenant, limits
  + schema.generated.ts              [WP7-1]          generated, never edited by hand
  + driver.ts                        [WP7-2]          SqlDriver, d1Driver(), SqlError mapping
  + codec.ts                         [WP7-2]          codecs and the timestamp functions; no runtime imports, `import type` only, erasable
                                                      TypeScript only (no enum, namespace, parameter property or decorator): loaded
                                                      by Node type stripping in scripts/phase7
  + time.ts                          [WP7-2]          re-exports the timestamp functions of codec.ts for engine code (bundled, never loaded by Node)
  + errors.ts                        [WP7-2]          PostgREST error bodies and status map
  + engine.ts  rest.ts               [WP7-2]          programmatic API and the /rest/v1 HTTP surface
  + query/{ast,parse-select,parse-filters,parse-request}.ts            [WP7-2]
  + sql/{build-read,build-write,embed,order,like,json-expr}.ts         [WP7-2]
  + write/{insert,update,delete,upsert,guard,defaults}.ts              [WP7-2]
  + policy/{classes,context,rules,compile,masks,guards}.ts             [WP7-3]
  + rpc/{registry,public-rfq,po-number,my-rfq-ids,article-queue,stock-summary,nesting,
         agent-runs,email-rfq,order-from-quote,stock-holds,retention,staff-for-email,feature-flags}.ts  [WP7-4]
  + hooks.ts                         [WP7-4]
  + principal.ts  inprocess.ts  service-only.ts  realtime-stub.ts  t2-bridge.ts   [WP7-7]
workers/shared/src/storage/compat/
  + {buckets,keys,public-read,signed-url,headers,multipart}.ts         [WP7-6]  (multipart.ts: BA7-29)
workers/shared/src/auth/
  + session-token.ts                 [WP7-5]          verifyAccessToken(), SessionChecker
  ~ supabase-jwt.ts                  [WP7-5]          extension: optional `local` config (§3.3 row 1)
workers/shared/test/
  + helpers/{sqlite-driver,data-fixtures}.ts                           [WP7-2]
  + data/engine/**                   [WP7-2]   + data/policy/**   [WP7-3]   + data/rpc/**, data/hooks.test.ts [WP7-4]
  + data/{inprocess,principal,realtime-stub,service-only,t2-bridge}.test.ts  [WP7-7]
  + storage/compat/**                [WP7-6]   + auth/{session-token,supabase-jwt-local}.test.ts [WP7-5]

workers/ops/
  + migrations/0001_schema.sql  0002_seed.sql  (000N_<name>.sql later) [WP7-1] generated; 0001/0002 frozen after OW7-5 (F7-33)
  + src/data-plane/{env,app,cors,principal,inprocess,log}.ts           [WP7-7]
  + src/data-plane/auth/{router,tokens,passwords,sessions,users,signup,recovery,link,redirects,admin,errors,rate-limit,mail}.ts [WP7-5]
  + src/data-plane/storage/{router,objects,list,upload,buckets}.ts     [WP7-6]
  + src/data-plane/functions/{router,registry,auth-gate,content,leads,collectors,campaign,social}.ts [WP7-8a]
  + src/data-plane/functions/{partner-auth,send-user-email,telegram,xometry-review,cad}.ts           [WP7-8b]
  + src/cad/pdf-builder.ts                                             [WP7-8b]
  + src/data-plane/t2-admin.ts                                         [WP7-11]
  + src/db/{d1,factory}.ts                                             [WP7-7]
  ~ src/index.ts  src/ports/index.ts  src/entrypoints/mail-ingest.ts  src/scrapers/route.ts
    src/do/{sender-limiter,rfq-thread,material-stock}.ts  src/mcp/context.ts                     [WP7-7] (§3.3)
  + test/data-plane/{app,cors,inprocess,d1-db}.test.ts                 [WP7-7]   + test/data-plane/t2-guards.test.ts [WP7-11]
  + test/data-plane/auth/**          [WP7-5]   + test/data-plane/storage/** [WP7-6]
  + test/data-plane/functions/**     [WP7-8a: router, content, leads, collectors, campaign, social; WP7-8b: the rest]
  + test/compat/**                   [WP7-11]  supabase-js conformance; fixtures/{call-shapes,server-call-shapes}.json
  + vitest.t2.data.config.ts  test/t2-data/**                          [WP7-11]
  ~ package.json  package-lock.json  [WP7-0 deps and scripts → WP7-12]
  ~ wrangler.jsonc  .dev.vars.example  scripts/check-bundle.mjs  test/config.test.ts             [WP7-12]

workers/site/
  + src/data/{env,route,inprocess}.ts                                  [WP7-7]
  ~ src/index.ts                     [WP7-7]  step 3b, 101 pass-through, interceptor install (§3.3)
  ~ src/auth/supabase-jwt.ts         [WP7-5]  local config when AUTH_JWT_SECRET and DB are bound
  + test/data-route.test.ts          [WP7-7]  + test/auth-local.test.ts [WP7-5]  + test/seo-d1-replay.test.ts [WP7-11]
  ~ test/integration/{harness.mjs,global-setup.mjs,stub-server.mjs,stub-client.ts,stubs/postgrest.mjs} [WP7-11]
  ~ wrangler.jsonc  .dev.vars.example  scripts/check-bundle.mjs  (and env tests only if §11.1 lists them) [WP7-12]
  = src/seo/**  src/sitemap.ts  src/redirects.ts  src/api/**  src/preview.ts  test/fixtures/seo/**  test/helpers/seo-harness.ts

workers/mail/
  ~ src/index.ts                     [WP7-7]  interceptor install, `DB?` in MailEnv
  + test/inprocess.test.ts           [WP7-7]
  ~ wrangler.jsonc  .dev.vars.example                                  [WP7-12]

scripts/phase7/
  + schema/{live-structure.json,additions.json,changes/*.json,generate.mjs,snapshot.mjs,lib/*.mjs}  [WP7-1]
  + test/schema.test.mjs                                               [WP7-1]
  + {package.json,package-lock.json,run.mjs,export.mjs,transform.mjs,import.mjs,verify.mjs,
     storage-copy.mjs,flags.mjs,diff.mjs,purge-kv.mjs,reset-schema.mjs,README.md}  lib/*.mjs
     test/{transform,chunk,topo,checksum,import-plan,flags,safety,storage-plan,diff,purge-kv,
     reset-schema,export-preflight}.test.mjs  test/fixtures/**                                 [WP7-9]

src/integrations/supabase/
  ~ client.ts                        [WP7-10]  + data-url.ts [WP7-10]  ~ types.ts [WP7-1, generated]
src/pages/dashboard/
  ~ EmailInbox.tsx  LeadMonitorPage.tsx  SettingsPage.tsx  AutoBlogDashboard.tsx  BlogEditor.tsx
    BlogList.tsx  TenderMonitorPage.tsx                                [WP7-10]
src/components/dashboard/
  ~ SocialPostDialog.tsx                                               [WP7-10]
tests/frontend-api/
  + data-url.test.ts  function-urls.test.ts  email-inbox-poll.test.tsx  lead-monitor-reddit-auth.test.ts  [WP7-10]
tests/e2e/agent-dashboard.spec.ts    ~ [WP7-10] same-origin mocks (DV7-24)
.env.example  .github/workflows/{cf-preview,cf-site-production}.yml   ~ [WP7-10]
package.json (root, scripts only)    ~ [WP7-0 → WP7-12]
docs/migration/**                    ~ [WP7-13, after the gate]
index.html                           ~ [WP7-13, after C7 + 24 h]
```

### 3.3 Extension points in files written before Phase 7 (the only allowed edits; owner last)

| # | File | Allowed change | Owner |
|---|---|---|---|
| 1 | `workers/shared/src/auth/supabase-jwt.ts` | `SupabaseAuthConfig` gains optional `local?: LocalAuthConfig` (§4.9.6); with `local` set, `verifySupabaseJwt` verifies the signature, issuer and session locally and reads roles through `local.rolesOf`; without it the existing remote path runs unchanged (its tests stay as written) | WP7-5 |
| 2 | `workers/site/src/auth/supabase-jwt.ts` | `userAuth` passes `local` built from `env.AUTH_JWT_SECRET` and `env.DB` when both are bound | WP7-5 |
| 3 | `workers/site/src/index.ts` | `installSiteData(env)` as the first statement of `fetch()` (idempotent; no-op outside workerd; the site's T1 config has no `cloudflare:workers` alias, so no module-scope env); router step 3b after step 3: `if (isDataPlanePath(url.pathname)) return await handleDataPlane(request, env, ctx);`; in `fetch()`, a response with status 101 is returned without `finalise()` | WP7-7 |
| 4 | `workers/ops/src/index.ts` | `OpsApi.fetch(request?)`: with a request whose path starts with a data-plane prefix → `handleDataPlane(request, this.env, this.ctx)`; otherwise 404 with no body (the existing test "OpsApi.fetch answers 404 with no body" calls it without a request and stays green); module-scope `installOpsData()` | WP7-7 |
| 5 | `workers/ops/src/ports/index.ts:316` | `db: dbFromEnv(env, fetchImpl)` instead of `new PostgrestDb(…)` | WP7-7 |
| 6 | `workers/ops/src/entrypoints/mail-ingest.ts:70`, `src/scrapers/route.ts:50`, `src/do/sender-limiter.ts:97-98`, `src/do/rfq-thread.ts:80-81`, `src/do/material-stock.ts:211-212` | The `new PostgrestDb(…)` expression becomes `dbFromEnv(env)` (one line each) | WP7-7 |
| 7 | `workers/ops/src/mcp/context.ts:78-83` | `serviceSupabase(env, fetchImpl)` passes `global.fetch = withTimeout(createOpsDataFetch(env, fetchImpl), …)` (D7-5) | WP7-7 |
| 8 | `workers/mail/src/index.ts` | `MailEnv` gains `DB?: D1Database` and `T2_DATA_STUB_URL?: string`; `installMailData(env)` as the first statement of the `email()` handler | WP7-7 |
| 9 | `workers/site/test/integration/{harness.mjs,global-setup.mjs,stub-server.mjs,stub-client.ts,stubs/postgrest.mjs}` | Profile `data` added; every profile on local D1 (§5.5) | WP7-11 |
| 10 | Existing T2 test files (`workers/site/test/integration/*.t2.ts`, `workers/ops/test/**/*.t2.ts`, `workers/ops/test/t2/*.t2.ts`, `workers/ops/test/t2-jobs/**/*.jobs.ts`) | Only assertions that depended on the stub PostgREST's own semantics (DV7-20), each change listed in the WP7-11 hand-over | WP7-11 |
| 11 | `workers/ops/test/config.test.ts:180` | The `SUPABASE_URL` literal becomes `https://data.microns.internal` (DV7-19) | WP7-12 |
| 12 | `workers/ops/scripts/check-bundle.mjs` | `bcryptjs` in `SINGLE_COPY_PACKAGES`; `T2_DATA_ADMIN`, `T2_DATA_STUB_URL` in the T2-only var list | WP7-12 |
| 13 | `src/integrations/supabase/client.ts` | URL and key from `data-url.ts` (§4.15); file keeps the `supabase` export | WP7-10 |
| 14 | `src/pages/dashboard/EmailInbox.tsx`, `src/pages/dashboard/LeadMonitorPage.tsx` | 30 s visible-tab poll; in `LeadMonitorPage.tsx` only line 83 (`const supabaseUrl = dataBaseUrl();`) and the session headers on the reddit-collector call, so the pinned `tests/frontend-api/leads-api-callers.test.ts` stays green unchanged | WP7-10 |
| 14b | `src/pages/dashboard/{SettingsPage,AutoBlogDashboard,BlogEditor,BlogList,TenderMonitorPage}.tsx`, `src/components/dashboard/SocialPostDialog.tsx` | Each `import.meta.env.VITE_SUPABASE_URL` in code (not in comments) becomes `dataBaseUrl()` (F7-32): SettingsPage :153, AutoBlogDashboard :241, BlogEditor :247, :340, :516, BlogList :229, :278, :299, SocialPostDialog :164, TenderMonitorPage :117 (unused variable kept as `dataBaseUrl()`); one added import each; nothing else | WP7-10 |
| 15 | `.github/workflows/cf-preview.yml`, `cf-site-production.yml` | `VITE_DATA_SAME_ORIGIN`, `VITE_DATA_PREVIEW_HOSTS` in the build env; the post-pause guard and the version-id summary line (§4.15.3) | WP7-10 |

### 3.4 Waves

| Wave | Work | Exit |
|---|---|---|
| 0 (≈ 2 h, WP7-0 alone) | `types.ts`, `constants.ts`, every module of §3.2 as a stub whose exported functions have the §4 signatures and throw `new Error('not implemented: WP7-n')`; `workers/ops/package.json` gains `bcryptjs` 3.0.3 (exact) and the script `test:integration:data`; root `package.json` gains `cf:p7:tools`; lockfile regenerated with `npm --prefix workers/ops install` | `npm run cf:typecheck:all` green with the stubs |
| 1 (parallel) | WP7-1…WP7-6, WP7-8a, WP7-8b, WP7-9, WP7-10; WP7-1 hands over `schema.generated.ts` and WP7-2 hands over `codec.ts` (and `time.ts`) first (target: the first quarter of the wave), because WP7-3, WP7-4 and WP7-9 test against them | each WP's own acceptance (§6) |
| 2 (parallel) | WP7-7, then WP7-11 and WP7-12 | own acceptance |
| 3 | Gate G7 (§5.8) run by the WP7-12 builder; every WP fixes its own failures | all G7 rows green |
| 4 | WP7-13 after C7 + 24 h | §6 |

---

## 4. Binding contracts (names, signatures, shapes; bodies per work package)

### 4.1 Names

| Item | Value |
|---|---|
| D1 database | `microns-db`, jurisdiction `eu`, binding `DB` on `microns-ops`, `microns-site`, `microns-mail` (top level and the site's `env.production`); id placeholder `<D1_ID_MICRONS_DB>`; `migrations_dir` `migrations` in `workers/ops` |
| R2 bucket | `microns-storage`, jurisdiction `eu`, binding `STORAGE_FILES` on ops and site |
| In-process origin | `INTERNAL_DATA_ORIGIN = 'https://data.microns.internal'` |
| Legacy origin (intercepted, never fetched) | `LEGACY_DATA_ORIGINS = ['https://cfjrtmtaitwzggzpkhxi.supabase.co']` |
| Public anon constant | `PUBLIC_ANON_KEY = 'microns-public-anon-key'` (value of the secret `SUPABASE_ANON_KEY` and of `VITE_SUPABASE_ANON_KEY` after the cutover; not a credential) |
| Default tenant | `DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001'` |
| Data-plane prefixes | `/rest/v1/`, `/auth/v1/`, `/storage/v1/`, `/functions/v1/`, `/realtime/v1/` (exact path `/realtime/v1/websocket` for the stub) |
| Access-token issuer | `${SITE_ORIGIN}/auth/v1` (`SITE_ORIGIN` = `https://www.micronshub.eu`, existing var on site and ops) |
| Rate-limit bindings (ops) | `AUTH_RATE_LIMIT_EMAIL` namespace `2005` (5 per 60 s; keys of §4.9.4), `AUTH_RATE_LIMIT_IP` namespace `2006` (30 per 60 s, key `ip:<CF-Connecting-IP>`), `DATA_RATE_LIMIT_PUBLIC` namespace `2007` (10 per 60 s, key `rfq:<CF-Connecting-IP>`; counts only anonymous calls of `create_public_rfq`, F7-12) |
| Read cap | `MAX_ROWS = 1000` (`constants.ts`, F7-29) |
| Internal tables | `_policy_guard` (constraint `policy_check`), `_sequences`, `_p7_state` |
| Build variables | `VITE_DATA_SAME_ORIGIN` (`1` or empty), `VITE_DATA_PREVIEW_HOSTS` (comma list) |
| Repository variables | `DATA_CUTOVER` (`done` from C7), `DATA_PREVIEW_HOSTS`, `SUPABASE_PAUSED` (`true` from the pause) |
| T2-only vars | `T2_DATA_ADMIN` (`1`), `T2_DATA_STUB_URL` (stub server URL; only an `http://127.0.0.1:<port>` or `http://localhost:<port>` value is ever used, §5.5) |
| Reserved subdomain labels (never a tenant for redirects or CORS) | `www`, `files`, `mcp`, `cad-vps`, `api`, `mail`, `admin`, `auth`, `data` (`constants.ts`) |

### 4.2 Engine interfaces (`workers/shared/src/data/types.ts`, `driver.ts`, `engine.ts`, `rest.ts`)

```ts
// ===== types.ts (WP7-0; frozen) =====
export type SqlValue = string | number | null;                      // booleans are 0/1, bigint is never bound
export interface SqlStatement { sql: string; params: SqlValue[] }   // positional '?' only (D1 binds no named parameters)
export interface SqlResult { rows: Array<Record<string, SqlValue>>; changes: number; lastRowId: number | null }
export interface SqlDriver {
  all(stmt: SqlStatement): Promise<SqlResult>;
  batch(stmts: SqlStatement[]): Promise<SqlResult[]>;               // one transaction, all or nothing (D1 batch)
}
export type SqlErrorKind = 'unique' | 'foreign_key' | 'check' | 'not_null' | 'policy' | 'too_big' | 'unavailable' | 'other';
export interface SqlErrorShape { kind: SqlErrorKind; constraint: string | null; table: string | null; column: string | null }

export type ColumnKind = 'uuid' | 'text' | 'int' | 'bigint' | 'real' | 'bool' | 'timestamptz' | 'date' | 'time'
  | 'json' | 'text_array' | 'int_array' | 'uuid_array' | 'enum';
export type DefaultSpec =
  | { kind: 'literal'; sql: string; json: unknown }                  // static, also a SQLite DEFAULT clause
  | { kind: 'uuid' } | { kind: 'now' } | { kind: 'current_date' } | { kind: 'identity' };
export interface ColumnMeta { name: string; kind: ColumnKind; pgType: string; nullable: boolean; default: DefaultSpec | null;
  enumValues?: readonly string[]; maxLength?: number;
  precision?: number; scale?: number }                               // numeric(p,s) only (§4.3.1); absent for plain numeric
export interface ForeignKeyMeta { name: string; columns: readonly string[]; refTable: string; refColumns: readonly string[];
  onDelete: 'NO ACTION' | 'CASCADE' | 'SET NULL' | 'RESTRICT' }
export interface TableMeta { name: string; kind: 'table' | 'view'; columns: readonly ColumnMeta[]; primaryKey: readonly string[];
  uniques: ReadonlyArray<readonly string[]>; foreignKeys: readonly ForeignKeyMeta[];
  conflictAliases: Readonly<Record<string, readonly string[]>>;      // on_conflict text -> unique key (§4.3.6)
  hasUpdatedAt: boolean; origin: 'live' | 'agent_layer' | 'phase7' | 'auth' | 'internal' }
export interface SchemaMeta { version: string; tables: Readonly<Record<string, TableMeta>> }

export type DataPrincipal =
  | { kind: 'service' }
  | { kind: 'anon' }
  | { kind: 'user'; uid: string; email: string | null; sessionId: string };
export interface AuthContext {
  principal: DataPrincipal; uid: string | null; email: string | null;
  roles: readonly string[];                                          // user_roles.role
  staff: boolean; admin: boolean; superAdmin: boolean; partner: boolean;
  customerIds: readonly string[]; partnerIds: readonly string[];
  tenantIds: readonly string[]; tenantAdminIds: readonly string[];
  now: string;                                                       // canonical timestamp (F7-9)
}

export type FilterOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'like' | 'ilike' | 'is' | 'in' | 'cs' | 'ov';
export interface Condition { kind: 'cond'; column: string; op: FilterOp; negate: boolean; value: string | readonly string[] }
export interface Logic { kind: 'or' | 'and'; items: ReadonlyArray<Condition | Logic> }
export type SelectItem =
  | { kind: 'star' }
  | { kind: 'column'; name: string }
  | { kind: 'embed'; relation: string; alias: string | null; items: readonly SelectItem[] };
export interface OrderTerm { column: string; desc: boolean; nulls: 'first' | 'last' | null }
export interface ReadQuery { select: readonly SelectItem[]; where: ReadonlyArray<Condition | Logic>;
  order: readonly OrderTerm[]; limit: number | null; offset: number | null; count: boolean; single: boolean; head: boolean }
export interface WriteOptions { onConflict: readonly string[] | null; resolution: 'merge' | 'ignore' | null;
  returning: readonly SelectItem[] | null; missingDefault: boolean; columns: readonly string[] | null; single: boolean }
export interface ReadResult { rows: unknown[]; total: number | null }          // total only when count was asked
export interface WriteResult { rows: unknown[] | null; changes: number }
export interface PostgrestErrorBody { code: string; details: string | null; hint: string | null; message: string }
export class DataError extends Error {                                 // explicit fields (erasable syntax, as every class of §4)
  readonly status: number; readonly body: PostgrestErrorBody;
  constructor(status: number, body: PostgrestErrorBody) { super(body.message); this.status = status; this.body = body; }
}

// ===== driver.ts (WP7-2) =====
export function d1Driver(db: D1Database): SqlDriver;                  // maps D1 failures with sqlErrorShape()
export function sqlErrorShape(err: unknown): SqlErrorShape;           // message patterns of §4.4.9

// ===== engine.ts (WP7-2) =====
export interface EngineOptions { driver: SqlDriver; schema?: SchemaMeta; now?: () => Date; uuid?: () => string }
export interface DataEngine {
  readonly schema: SchemaMeta;
  context(p: DataPrincipal): Promise<AuthContext>;                     // WP7-3 builds it; one batch, per call
  select(table: string, q: ReadQuery, ctx: AuthContext): Promise<ReadResult>;
  insert(table: string, rows: ReadonlyArray<Record<string, unknown>>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult>;
  update(table: string, patch: Record<string, unknown>, where: ReadonlyArray<Condition | Logic>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult>;
  delete(table: string, where: ReadonlyArray<Condition | Logic>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult>;
  rpc(name: string, args: Record<string, unknown>, ctx: AuthContext, via: 'rest' | 'server'): Promise<{ value: unknown; kind: 'rows' | 'scalar' | 'scalars' | 'json' | 'void' }>;
}
export function createEngine(o: EngineOptions): DataEngine;           // throws DataError; never SqlError

// ===== rest.ts (WP7-2) =====
export interface RestOptions { engine: DataEngine; principal: DataPrincipal; maxBodyBytes?: number /* default 4 MiB */;
  publicRpcAllowed?: (fn: string) => Promise<boolean> }   // called only for an anonymous RPC; false → 429 PGRST429 (ops passes
                                                          // DATA_RATE_LIMIT_PUBLIC.limit({key: 'rfq:' + ip}) for create_public_rfq; absent → allowed)
/** `path` is the part after /rest/v1/ (e.g. 'rfqs', 'rpc/create_public_rfq'). */
export function handleRest(request: Request, path: string, o: RestOptions): Promise<Response>;
```

### 4.3 Schema, types and canonical formats (WP7-1 generates; WP7-2 implements the codecs)

#### 4.3.1 Type mapping (generator and codecs)

| Postgres (live) | `ColumnKind` | SQLite declaration | CHECK emitted | Stored form | JSON output |
|---|---|---|---|---|---|
| `uuid` | uuid | `TEXT` | — | lower-case `8-4-4-4-12` | string |
| `text`, `character varying(n)` | text | `TEXT` | `length(c) <= n` for `(n)` | as given | string |
| `integer`, `smallint` | int | `INTEGER` | — | integer | number |
| `bigint` (incl. serial and identity ids) | bigint | `INTEGER` (`INTEGER PRIMARY KEY AUTOINCREMENT` for the four sequence-backed ids) | — | integer (all values < 2^53) | number |
| `numeric`, `numeric(p,s)` | real | `REAL` | — | double; for `numeric(p,s)` rounded half away from zero to `s` digits on every write (REST, `Db`, RPC and hook arithmetic use the same `roundNumeric()` of `codec.ts`); more than `p − s` integer digits → 400 `22003` `numeric field overflow` | number (F7-10) |
| `boolean` | bool | `INTEGER` | `c IN (0,1)` | 0/1 | `true`/`false` |
| `timestamp with time zone` | timestamptz | `TEXT` | — | canonical (§4.3.2) | string, identical |
| `date` | date | `TEXT` | — | `YYYY-MM-DD` | string |
| `time without time zone` | time | `TEXT` | — | `HH:MM:SS[.f]` | string |
| `jsonb` | json | `TEXT` | `json_valid(c)` | JSON text, key order as written | parsed value |
| `text[]`, `integer[]`, `uuid[]` | text_array / int_array / uuid_array | `TEXT` | `json_valid(c) AND json_type(c) = 'array'` | JSON array | array |
| each of the 9 enums | enum | `TEXT` | `c IN ('…', …)` (labels of `live-schema.json` `enums`) | label | string |

Every CHECK is wrapped `(c IS NULL OR …)` for nullable columns. FKs to `auth.users(id)` (6, `live-schema.json` summary) point at `auth_users(id)` with the live `ON DELETE` action. GIN indexes (4) are not emitted. Live CHECK and partial-index expressions are translated mechanically: `x = ANY (ARRAY['a'::text, …])` → `x IN ('a', …)`, casts (`::text`, `::numeric`, `::<enum>`) removed, `= true/false` → `= 1/0`, `(0)::numeric` → `0`; an expression the translator does not recognise fails the generator (no silent drop).

#### 4.3.2 Canonical timestamp (F7-9)

Format: `YYYY-MM-DDTHH:MM:SS` + optional `.` and 1–6 fraction digits without trailing zeros + `+00:00`, always UTC. This is exactly what PostgREST returned (`rest.json` fixtures, live 2026-12-06). Text order equals time order because the prefix is fixed-width, `+` (0x2B) sorts before `.` (0x2E) and every digit, and a shorter fraction is a prefix of a longer one only when it is smaller.

| Function (defined in `codec.ts`, re-exported by `time.ts`) | Contract |
|---|---|
| `canonicalTimestamp(input: string \| Date): string` | Accepts ISO 8601 with `T` or space, `Z`, `±HH:MM`, `±HHMM`, `±HH` or no offset (no offset = UTC, as the live session time zone), 0–6 fraction digits (more digits rounded half-up to 6); also, as Postgres does, a date alone `YYYY-MM-DD` (midnight UTC; `<input type=date>` values, `src/pages/RfqManagement.tsx:154`, `src/pages/OrderDetailsPage.tsx:1603-1619`) and a time without seconds `YYYY-MM-DD[T ]HH:MM[offset]`; converts to UTC; throws `CodecError('22P02', …)` for anything else (including `Date.prototype.toString()` output) |
| `nowCanonical(d = new Date()): string` | millisecond precision, trimmed (`…:08.9+00:00`, `…:10+00:00`) |
| `canonicalDate(input)`, `canonicalTime(input)` | `YYYY-MM-DD` (a timestamp input is truncated to its UTC date) / `HH:MM:SS[.f]` |

Filter values on timestamptz, date and time columns are canonicalised before they are bound, so text comparison is correct.

#### 4.3.3 Codecs (`codec.ts`; no runtime imports, `import type` only, erasable TypeScript only, so `scripts/phase7` loads it with Node type stripping)

`codec.ts` defines its own error class with explicit fields: `export class CodecError extends Error { readonly code: string; constructor(code: string, message: string) { super(message); this.code = code; } }` (the engine maps it to `DataError(400, {code, …})`).

| Function | Contract |
|---|---|
| `encodeValue(col: ColumnMeta, v: unknown): SqlValue` | JSON value → stored form. uuid: canonicalise the Postgres input forms (upper case, braces, no hyphens); invalid → `22P02` `invalid input syntax for type uuid: "<v>"`. bool: `true/false` or the Postgres text forms (`t f true false yes no on off 1 0`, case-insensitive) → 1/0. int/bigint: integer numbers or integer strings. real: finite numbers or numeric strings, then `roundNumeric(col, n)` when `col.scale` is set. json: any JSON value → `JSON.stringify`. arrays: a JSON array, or a Postgres array literal `{a,"b c"}` → JSON array; elements encoded by element kind. enum: one of the labels, else `22P02` `invalid input value for enum <type>: "<v>"`. timestamptz/date/time: `canonicalTimestamp` / `canonicalDate` / `canonicalTime`. `null` → NULL |
| `roundNumeric(col: ColumnMeta, n: number): number` | Decimal rounding half away from zero to `col.scale` digits computed on the decimal string (not `Math.round(n * 10^s)`, which mis-rounds 1.005); the integer part with more than `precision − scale` digits → `CodecError('22003', 'numeric field overflow')`; the same rule as `decRound` and `applyScale` of `workers/ops/test/helpers/memory-rpc.ts:197-205, :751-757` (the `Db` contract oracle) |
| `decodeValue(col, v: SqlValue): unknown` | stored form → JSON value (the inverse) |
| `jsonExpr(col, ref: string): string` | SQL expression that yields the JSON value inside `json_object`: bool `CASE WHEN ref IS NULL THEN NULL WHEN ref THEN json('true') ELSE json('false') END`; json and arrays `json(ref)`; everything else `ref` |
| `sqlLiteral(col, v: SqlValue): string` | Literal for the data-move SQL files (strings with `'` doubled; numbers as is; NULL) |

#### 4.3.4 Defaults

| Live default | Engine (insert path, F7-13) | SQLite DEFAULT clause (raw SQL paths) |
|---|---|---|
| `gen_random_uuid()` | `crypto.randomUUID()` generated before the statement (needed for guards and RETURNING order) | `(lower(hex(randomblob(4))) \|\| '-' \|\| … \|\| '4' \|\| … )` v4 expression in `schema/lib/ddl.mjs` |
| `now()`, `timezone('utc', now())` | `nowCanonical()` of the request (one value per request) | `(rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f','now'),'0'),'.') \|\| '+00:00')` |
| `CURRENT_DATE` | UTC date | `(strftime('%Y-%m-%d','now'))` |
| `nextval(…)`, identity | omitted; `AUTOINCREMENT` assigns | — |
| static literal (`'pending'`, `0`, `'[]'::jsonb`, `'{}'::text[]` → `'[]'`, `'{1,2,3,4,5}'::integer[]` → `'[1,2,3,4,5]'`, `'09:00:00'::time`) | from `DefaultSpec.json` when the column is omitted | literal |

Columns present in the payload keep the given value (also `id`). With `?columns=` (bulk insert), a column listed but missing from one object is NULL unless `Prefer: missing=default` (wire §3.5).

#### 4.3.5 Generated artefacts (WP7-1)

| Artefact | Content |
|---|---|
| `workers/ops/migrations/0001_schema.sql` | Every table of the live snapshot (72) plus `additions.json` (7 agent-layer tables and the 6 agent columns of `rfqs`/`rfq_files` from `supabase/migrations/20261005_agent_layer.sql`; `impressum_settings` from `20260311_create_impressum_settings.sql`; the auth tables of §4.9.1; `_policy_guard (ok INTEGER NOT NULL CONSTRAINT policy_check CHECK (ok = 1))`; `_sequences (name TEXT PRIMARY KEY, value INTEGER NOT NULL)`; `_p7_state (key TEXT PRIMARY KEY, value TEXT NOT NULL)`), the view `gsc_latest_submissions` (`SELECT url, MAX(submitted_at) AS submitted_at, submitted_by FROM gsc_indexing_log WHERE status = 'success' GROUP BY url`, SQLite returns `submitted_by` of the row with the maximum), all PK/UNIQUE/FK/CHECK, every btree index (partial and expression indexes translated), the indexes of the agent-layer migration, the new unique index of §4.3.6; tables in FK topological order; `PRAGMA defer_foreign_keys = true;` first |
| `workers/ops/migrations/000N_<name>.sql` (after OW7-5 only) | One additive migration per `scripts/phase7/schema/changes/000N_<name>.json` (operations `create_table`, `add_column`, `create_index`, `insert_rows`; anything else fails the generator); `0001`/`0002` stay byte-identical once OW7-5 ran (F7-33) |
| `workers/ops/migrations/0002_seed.sql` | `_sequences ('feature_flags_rev', 13)`; the 13 `feature_flags` rows of `20261005_agent_layer.sql:1004-1017` with revision 1…13, except that the six per-job flags are seeded `enabled = 1`, `kv_seed_pending = 0` and with exactly these `value` texts (the Phase 5 end state of `scripts/phase5/flag-values.sql`, seed value merged with every step up to the last one that enables the flag; D7-12): `agent.growth.reddit` `{"mode":"assist"}` (S2); `agent.growth.hn` `{"mode":"assist"}` (S1); `agent.growth.tenders` `{"mode":"assist","relevance":false,"llm_cap":20}` (S3 b); `agent.growth.xometry` `{"mode":"assist","borderline_exclude":[],"notify_new":false,"token_reminder_hours":24}` (S8 a then b); `agent.content_daily` `{"mode":"assist","steps":["generate","translate","fix_links","sitemap"],"model":"claude-sonnet-5","backfill_per_language_per_day":5,"shadow_generate":false}` (S4 then S5); `agent.ops_digest` `{"mode":"assist","ads_upload":false,"purge":true}` (S7 without `recipient`; the address is data set at OW7-18, never in the repository). The impressum seed row of `20260311_create_impressum_settings.sql` translated |
| `workers/shared/src/data/schema.generated.ts` | `export const SCHEMA: SchemaMeta` of the cumulative schema (0001 plus every change file), with `precision`/`scale` for `numeric(p,s)` columns; types imported as `import type` only and erasable syntax only, so Node type stripping loads it |
| `src/integrations/supabase/types.ts` | `Database` type in the layout `supabase gen types typescript` produces (public `Tables`/`Views`/`Functions`/`Enums`; enums as unions; arrays and JSON as `Json`), for every exposed table, view and allow-listed RPC; regenerated as UTF-8 |

The generator is deterministic (`generate.mjs --check` exits 1 when a committed artefact differs, including a change to a frozen `0001`/`0002` once `scripts/phase7/schema/frozen.json` lists them) and never reads a database. After OW7-5 the WP7-1 owner commits `frozen.json` (`{"frozen": ["0001_schema.sql", "0002_seed.sql"], "sha256": {…}}`); from then on a schema fix is a new `changes/000N_<name>.json` (F7-33). `snapshot.mjs --dsn-env P7_SOURCE_DSN --out scripts/phase7/schema/live-structure.json` (owner or Claude, read-only session) refreshes the snapshot: tables, columns, types, defaults, PK, UNIQUE, FK, CHECK, indexes, enums, sequences without `last_value`, the view definition; it drops row counts, sizes, policies, grants, function bodies and comments. The committed snapshot is derived from `p7/live-schema.json` (2026-12-06) by the same stripping.

#### 4.3.6 Fixes for known breakages (generated or engine-level)

| Fix | Where |
|---|---|
| `impressum_settings` exists (table of the repo migration; one seed row) | `0001`, `0002` |
| Unique index `marketing_campaign_recipients_campaign_subscriber_seq_key` on `(campaign_id, subscriber_id, sequence_number)`; `conflictAliases['campaign_id,subscriber_id'] = ['campaign_id','subscriber_id','sequence_number']` for that table, used only when every row in the payload carries `sequence_number` | `0001`; `schema.generated.ts`; engine on_conflict resolution (§4.4.6). Live data has no duplicate on the triple (verify 2026-12-06); follow-up rows (sequence ≥ 2) stay insertable |
| `increment_keyword_match_count` is not registered: the Worker collector already dropped the call (`workers/ops/src/collectors/reddit.ts:34`) and the edge function is retired | §4.7 |
| `cs` on a `json` column accepts a Postgres array literal `{a,b}` as the JSON array `["a","b"]` (array-of-scalars containment) | engine (§4.4.3) |
| Two non-unique indexes `idx_rfqs_rfq_number ON rfqs (rfq_number)` and `idx_rfqs_rfq_number_lower ON rfqs (lower(rfq_number))` (BA7-39). They serve the `FPATH` clauses (§4.6.1), the storage and site read lookups (§4.10.1), the unique value rule on `rfqs.rfq_number` (§4.6.3) and the daily-number search (§4.7.1). They are non-unique so that copied data holding a shared number still loads; such data is counted by `verify.mjs` (§4.18) | `additions.json` → `0001`; not in `schema.generated.ts` (non-unique indexes are not part of its metadata) |

Repository migrations that are not live: `20261005_agent_layer.sql` is translated through `additions.json` (above); `20261008_deactivate_ported_crons.sql` and `20261008_unschedule_ported_crons.sql` act on pg_cron only and have no D1 counterpart (the schedule table replaces pg_cron, §4.16); `20261009_create_public_rfq_qualified_columns.sql` qualifies column names inside the Postgres function body, which the TypeScript port (§4.7.1) does not have, so nothing is translated.

No unique key is added to `orders`: `create_order_from_quote` stays idempotent through one guarded `INSERT … SELECT … WHERE NOT EXISTS` (§4.7.2), so staff and customers keep creating more than one order per RFQ as today (`src/pages/RfqDetails.tsx:520-538`, `src/pages/RfqManagement.tsx:472-485`, `src/pages/customer/QuoteDetailPage.tsx:422-431`).

#### 4.3.7 Snapshot rules (G7-6)

Structure only. `scripts/phase7/test/schema.test.mjs` fails when the snapshot contains a key named `row_count`, `total_bytes`, `last_value`, `policy_count`, `policies`, `definition` of a function, or any string matching an e-mail pattern.

### 4.4 PostgREST subset (`rest.ts`; exactly the shapes the inventories show, everything else fails closed)

#### 4.4.1 Paths and methods

| Request | Supported |
|---|---|
| `GET` / `HEAD /rest/v1/<table or view>` | yes |
| `POST /rest/v1/<table>` (insert, upsert) | yes (tables only) |
| `PATCH /rest/v1/<table>` | yes, at least one filter |
| `DELETE /rest/v1/<table>` | yes, at least one filter |
| `POST /rest/v1/rpc/<fn>` with a JSON object body (`{}` for none) | yes, allow-listed functions only (§4.7) |
| `GET/HEAD /rest/v1/rpc/<fn>`, `PUT`, `OPTIONS` (outside CORS), `GET /rest/v1/` | 405 `PGRST117` "Unsupported HTTP method" / 404 for the root |

Header rules: an `apikey` header (any value) or an `Authorization` header must be present, else 401 `{"message":"No API key found in request","hint":"No \`apikey\` request header or url param was found."}`. `Accept-Profile` / `Content-Profile` absent or `public`, else 406 `PGRST106` "The schema must be one of the following: public". `Accept`: absent, `*/*`, `application/json` or `application/vnd.pgrst.object+json`; anything else 406 `PGRST107`. Query string decoded with `URLSearchParams` (`+` is a space).

#### 4.4.2 Select grammar

```
select     := item ("," item)*
item       := "*" | column | embed
column     := name | '"' quoted '"'
embed      := [alias ":"] relation "(" select ")"         (depth ≤ 3)
```

Not accepted (400 `PGRST100`): column aliases, casts (`::`), JSON paths (`->`, `->>`), aggregates, `!inner`, `!left`, FK hints (`rel!fk`), spread (`...rel`), filters/order/limit on embedded resources (`rel.col=…`, `rel.order=…`), `or` on embedded resources. Unknown column → 400 `42703` `column <table>.<col> does not exist`. Unknown relation → 400 `PGRST200` "Could not find a relationship between '<parent>' and '<rel>' in the schema cache".

Embedding rules: the relation is resolved by table name. Many-to-one when the parent holds exactly one FK to the target (→ object or `null`); one-to-many when the target holds exactly one FK to the parent (→ array, `[]` when none, ordered by the target's rowid); more than one candidate → 300 `PGRST201` (ambiguous). The embedded rows are filtered by the target table's SELECT policy (§4.6) for the same principal; a to-one target the principal may not see is `null`. Embeds used today (all resolve uniquely): `customers(…)` from `orders`/`rfqs`; `rfqs(…, customers(…))` from `orders`; `marketing_analytics(…)` from `marketing_campaigns` (array); `marketing_subscribers(…)` from `marketing_campaign_recipients`/`marketing_events`; `category:material_categories(*)` and `documents:material_documents(*)` from `catalog_materials`; `capabilities_registry(*)` from `tenant_capabilities`; `customer:customers(*)` from `rfqs`; `material:materials(*)`, `jobs:nesting_session_jobs(*)`, `sheets:nesting_session_sheets(*)` (server code, FE §2.3, SS §B.4).

#### 4.4.3 Filters

`<column>=[not.]<op>.<value>`; several parameters on one column are ANDed; `or=(<term>,…)` with `<term> := <column>.[not.]<op>.<value>`; one top-level `or` parameter. Not accepted (400 `PGRST100`): `and=`, nested `and()`/`or()` inside `or`, `cd`, `sl`, `sr`, `nxl`, `nxr`, `adj`, `fts`/`plfts`/`phfts`/`wfts`, `match`, `imatch`, `isdistinct`, `like(any)`/`like(all)`, an unknown operator.

List grammar (BA7-31): `or=` terms and `in.()` lists follow PostgREST's list grammar. A value is quoted only when it begins with `"` and its closing quote (backslash escapes inside) is followed by `,` or `)`. In an `or=` term, a `{…}` value is read whole up to the first `}` (so `cs.{a,b}` and `cs.{"k":"v"}` are one term). Any other value runs to the next `,` or `)`, so `(` and a `"` after the first character are ordinary characters. Each term is followed by `,` or the closing `)`; anything else → 400 `PGRST100`. The parameter is read up to that `)`: PostgREST parses a parameter with no end-of-input check, so the text after the `)` is not read (`or=(a.eq.1)x` is `a = 1`). Spaces and tabs are skipped where PostgREST's `lexeme` skips them: before and after the `(`, before and after each `,` between terms, and around a term's column name (`or=( a .eq.1, b.eq.2)` is `a = 1 OR b = 2`). A value starts right after its operator's `.` and keeps its spaces; a plain value runs to the next `,` or `)`. After a `{…}` value or an `is` value, spaces and tabs are skipped before a `,` but not before the closing `)` (`or=(a.is.null )` → 400 `PGRST100`). An `is` value in a term is the text up to the next `,` or `)` without its trailing spaces and tabs, and is never unquoted (`or=(a.is."null")` → 400 `PGRST100`). A nested `and(`/`or(`/`not.and(`/`not.or(` is recognised (and refused, above) only at the start of a term, also with spaces or tabs before its `(`.

| Operator | SQL (typed by column kind) |
|---|---|
| `eq`, `neq`, `gt`, `gte`, `lt`, `lte` | `c = ?`, `c <> ?`, … with the value encoded by `encodeValue` (timestamps canonicalised; booleans 1/0; uuid canonical). A value that does not encode → 400 `22P02` (e.g. `eq.undefined` on a uuid column) |
| `like`, `ilike`: pattern parsing (`sql/like.ts`, shared by both) | `*` → `%` first. Then the pattern is read left to right: `\x` is the literal character `x` (so `\%`, `\_`, `\\` are literals, as in Postgres with its default escape), an unescaped `%` is "any run", an unescaped `_` is "one character", everything else is literal. The result is a list of tokens (literal runs, `%`, `_`) from which the SQL is chosen below; the bound values are the **unescaped** literal runs, never the raw pattern |
| `like` | No wildcard token → `c = ?` (binary, no length cap). Exactly `%`, one literal run, `%` → `instr(c, ?) > 0`. Otherwise, when the GLOB form (`%`→`*`, `_`→`?`, literal GLOB metacharacters `*?[` bracket-escaped) is ≤ 50 bytes → `c GLOB ?` (case-sensitive, as Postgres `like`). Otherwise, when the only wildcards are `_` → `length(c) = <n chars> AND substr(c, <pos>, <len>) = ? AND …` (one `substr` per literal run). Otherwise 400 `PGRST100` "pattern too long" |
| `ilike` | As `like` with both sides folded: no wildcard → `lower(c) = lower(?)` (no length cap; this is how `D1Db` sends its literal, escaped match, `workers/ops/src/db/postgrest.ts:80-82`, and how `email.ilike.<address>` inside `or=()` of `src/utils/myCustomer.ts:17-19` is answered); `%run%` → `instr(lower(c), lower(?)) > 0`; otherwise `lower(c) LIKE lower(?) ESCAPE '\'` with the pattern re-escaped for SQLite when ≤ 50 bytes; otherwise the `_`-only `length`/`substr` form over `lower(c)`; otherwise 400. ASCII case folding only (F7-10) |
| `is` | `null` → `c IS NULL`; `true`/`false` → `c = 1`/`c = 0`; other → 400 |
| `in` | `in.(a,"b,c",…)`: an element is quoted only when it begins with `"` and its closing quote is followed by `,` or `)` (backslash escapes, wire §3.3); otherwise it runs to the next `,` or `)`, so `in.(1/2" pipe)` is one value `1/2" pipe` and `in.(a(b,c)` is `['a(b','c']`. Spaces and tabs before and after the list's `(` are skipped (`in.( a)` and `in. (a)` are `['a']`); around a `,` they belong to the values (`in.(a, b)` is `['a',' b']`). A list whose only element is empty (`in.()`, `in.( )`, `in.("")`) is the empty list → false. In a filter parameter the parameter is read up to the list's closing `)`, and the text after it is not read (`in.(a)b` is `['a']`; `in.(a,())` is `['a','(']`). In an `or=` term, spaces and tabs after the list's `)` are skipped and a `,` or the closing `)` of `or=()` must follow (`or=(a.in.(1) )` is `a IN (1)`; `or=(a.in.(1)x)` → 400 `PGRST100`). SQL: `c IN (SELECT value FROM json_each(?))` with one JSON-array parameter of encoded values |
| `cs` (array operand) | array columns and json columns: `{a,b}` (array literal) or a JSON array → every element present. Array columns: `CASE WHEN c IS NULL THEN NULL ELSE NOT EXISTS (SELECT 1 FROM json_each(?) v WHERE NOT EXISTS (SELECT 1 FROM json_each(c) e WHERE e.value = v.value)) END`; a NULL element on either side never matches, as in Postgres arrays (`ARRAY['cnc',NULL] @> ARRAY['medical']` is false, and `cs.{x,NULL}` is false). json columns: `CASE WHEN c IS NULL THEN NULL ELSE (json_type(c) = 'array' AND NOT EXISTS (SELECT 1 FROM json_each(?) v WHERE NOT EXISTS (SELECT 1 FROM json_each(c) e WHERE K(e) = K(v) AND e.value IS v.value))) END`, where K(x) = `(CASE WHEN x.type IN ('integer', 'real') THEN 'number' ELSE x.type END)`: the JSON types must agree (true/false are not 1/0; integer and real count as one numeric type), and null matches null, as in jsonb. `contains('cpv_codes', [])` (`api/tenders.js:76`) is true for every non-NULL row |
| `cs` (object operand, json columns) | A JSON object operand (supabase-js sends `cs.{"url":"…"}` for `.contains('metadata', {url})`, `api/marketing.js:146-153`) is compiled recursively into `CASE WHEN c IS NULL THEN NULL ELSE (<terms>) END`, each term over a bound JSON path `$."<key>"…` (a key containing `"` or `\` → 400): a scalar value `v` → `json_type(c, ?) = '<type of v>' AND json_extract(c, ?) = ?` (types `text`, `integer`/`real`, `true`/`false`, `null`); a nested object → its own terms one level down; an array of scalars → `json_type(c, ?) = 'array'` and each element present in `json_each(c, ?)` with the same typed membership as the json array operand (types agree, integer and real one type, null matches null); an array containing objects → 400 `PGRST100`. An operand that is neither an array, an array literal nor an object → 400 |
| `ov` | array columns: `CASE WHEN c IS NULL THEN NULL ELSE EXISTS (SELECT 1 FROM json_each(c) e WHERE e.value IN (SELECT value FROM json_each(?))) END` (Db port, `replies/match.ts:89`) |
| `not.<op>` | `NOT (…)` of the above; for `not.is.null` → `c IS NOT NULL`. Because `cs` and `ov` yield NULL for a NULL column, `not.cs` / `not.ov` exclude rows whose column is NULL, as Postgres does (`not.cs.["_csv_only"]` on the nullable `marketing_subscribers.tags`, `src/components/dashboard/marketing/SubscribersTable.tsx:53`) |

Values are bound, never interpolated. User text inside `or=(…)` follows the list grammar above (FE §2.4). A `(`, or a `"` that is not the first character of the value, is ordinary text: `%1/2" pipe%` and `%bracket (open%` searches, and the SEO slug lookup with a `(` in the slug, parse. A `,` ends the value, so `%a,b%` gives an unparsable result → 400 `PGRST100`. A `)` ends the value and closes the list, as on PostgREST: `or=(title.ilike.%M8 (A2)%,body.ilike.%M8 (A2)%)` answers 200, filtered by `title ilike '%M8 (A2'` alone, and the text after that `)`, the body term included, is not read. The SEO slug lookup `or=(slug.eq.<s>,localized_slug.eq.<s>)` with a `)` in the slug likewise looks up the slug text up to that `)`, on the canonical slug only. The remaining differences from PostgREST's grammar outside these lists all fail closed with 400 `PGRST100` (DV7-45).

#### 4.4.4 Modifiers and result shapes

| Item | Rule |
|---|---|
| `order=c[.asc\|.desc][.nullsfirst\|.nullslast],…` | Postgres defaults: ASC → NULLS LAST, DESC → NULLS FIRST, emitted as `(c IS NULL) <dir>, c <dir>`; text columns `COLLATE NOCASE` then binary (F7-10); unknown column → 400 `42703` |
| `limit=n`, `offset=n` | non-negative integers; else 400. The effective limit is `min(n, MAX_ROWS)`; without `limit` it is `MAX_ROWS` (F7-29), for every principal; embedded arrays are not capped (as PostgREST) |
| `Range` request header | ignored (postgrest-js 2.101.1 sends none) |
| `Prefer: count=exact` (also `planned`, `estimated`, answered exactly) | `SELECT count(*)` with the same WHERE and policy; `Content-Range: <first>-<last>/<total>` or `*/<total>` when no row is returned |
| without count | `Content-Range: <first>-<last>/*` or `*/*` |
| `HEAD` | same headers, no body |
| `Accept: application/vnd.pgrst.object+json` | exactly one row → that object, `Content-Type: application/vnd.pgrst.object+json; charset=utf-8`; otherwise 406 `{"code":"PGRST116","details":"The result contains <n> rows","hint":null,"message":"JSON object requested, multiple (or no) rows returned"}` |
| `maybeSingle()` | no header (client-side, wire §3.7): the array is returned |
| arrays | `Content-Type: application/json; charset=utf-8`, status 200 |

#### 4.4.5 `Prefer` header

Comma-split tokens; recognised: `return=minimal|representation|headers-only` (headers-only = minimal), `count=…`, `resolution=merge-duplicates|ignore-duplicates`, `missing=default`; others ignored.

#### 4.4.6 Writes

| Item | Rule |
|---|---|
| POST body | object or array of objects (else 400 `PGRST102`); at most 1,000 rows; `?columns="a","b"` restricts the inserted columns to that list; a key that is not a column → 400 `PGRST204` `Could not find the '<key>' column of '<table>' in the schema cache` (the quote form's `part_id` retry, FE §1.4, keeps working) |
| Defaults | §4.3.4; the engine fills uuid PKs before the statement |
| Insert | one `INSERT … RETURNING <pk>` statement per row inside one batch, followed by hook statements and the guard (§4.6.4); column guards of §4.6.3 checked in JavaScript before any SQL |
| Upsert (`resolution` set) | conflict target = `on_conflict` columns resolved to the PK or a unique key (directly or through `conflictAliases`), else 400 `42P10` "there is no unique or exclusion constraint matching the ON CONFLICT specification"; no `on_conflict` → the PK. Phase A: one `SELECT <pk>, <conflict columns>, <guarded columns present in the payload> FROM <t> WHERE (<conflict columns>) IN (SELECT … FROM json_each(?))` splits the payload rows into **new** and **existing** (guards of §4.6.3 use the existing values). `merge-duplicates` → `ON CONFLICT(<key>) DO UPDATE SET <every provided non-key column> = excluded.<col>` (plus `updated_at`, hooks, the M1 keep rule of §4.6.3) `WHERE <UPDATE using predicate on the existing row>`; `ignore-duplicates` → `ON CONFLICT(<key>) DO NOTHING` (skipped rows are not returned). For a partial unique index the matching `WHERE` is appended to the conflict target. Guards (§4.6.4): new rows get the insert check, existing rows the update check |
| PATCH | body one object (array → 400 `PGRST102`); no filter → 400 `{"code":"21000","message":"UPDATE requires a WHERE clause"}`; `UPDATE … SET … WHERE <filters> AND <using> RETURNING …` |
| DELETE | no filter → 400 `21000` "DELETE requires a WHERE clause" |
| `select=` after a write | Same grammar as reads, embeds included (`lib/inventory/index.js:222-228` inserts with `select('*, material:materials(*)')`). Plain columns and `*` come from `RETURNING` (masked columns as their mask expression, §4.6.3); when the list holds an embed, the engine runs the read of §4.4.2 over `pk IN (<written pks>)` right after the batch, with the principal's SELECT rules on the table and on every embedded resource, and returns those rows in write order (a row the principal may not select is left out) |
| Status | POST 201; PATCH/DELETE 204 with no body, 200 with `return=representation`; with `single` the object (406 `PGRST116` when the write returned ≠ 1 row; the batch has already committed, so the write is kept, DV7-36) |
| Guarded columns | §4.6.3 value guards (F7-28); a refused value → 403/401 `42501` `permission denied for column <col>` |

#### 4.4.7 RPC

`POST /rest/v1/rpc/<fn>`: body = named arguments. Unknown name → 404 `PGRST202` "Could not find the function public.<fn> without parameters in the schema cache" (with parameters: listed). A registered function the principal may not call → 401 (anon) / 403 `42501` `permission denied for function <fn>`. Results: `rows` → JSON array of objects; `scalars` → JSON array of values; `scalar` and `json` → the value (`"PO-…"`, an object); `void` → 204 with no body. A function's own failure → 400 `P0001` with its message.

#### 4.4.8 Errors (body `{code, details, hint, message}`; `Content-Type: application/json; charset=utf-8`)

| Code | Status | When |
|---|---|---|
| `PGRST100` | 400 | query-string parse error, unsupported grammar |
| `PGRST102` | 400 | invalid body |
| `PGRST106` / `PGRST107` | 406 | schema / Accept not supported |
| `PGRST116` | 406 | single-object request with ≠ 1 row |
| `PGRST117` | 405 | method not supported |
| `PGRST200` / `PGRST201` | 400 / 300 | relationship not found / ambiguous |
| `PGRST202` | 404 | function not found |
| `PGRST204` | 400 | column not found (write) |
| `PGRST205` | 404 | `Could not find the table 'public.<t>' in the schema cache` (unknown name) |
| `PGRST301` | 401 | bearer is not a valid access token (bad signature, expired, revoked session) |
| `PGRST000` | 503 | the database could not be asked (D1 unavailable or overloaded after one retry of an idempotent read); also any uncaught failure on the way (site route, service binding, ops app), §4.14 |
| `21000` | 400 | unfiltered UPDATE/DELETE |
| `22P02` | 400 | value does not encode for its column type |
| `22003` | 400 | `numeric field overflow` (more integer digits than `numeric(p,s)` allows) |
| `PGRST429` | 429 | `{"code":"PGRST429","details":null,"hint":null,"message":"Too many requests"}` with `Retry-After: 60`: an anonymous `create_public_rfq` over `DATA_RATE_LIMIT_PUBLIC` (the quote form shows its error toast and nothing was written) |
| `23502` | 400 | NOT NULL |
| `23503` | 409 | FK (`insert or update on table "<t>" violates foreign key constraint "<fk>"` / `update or delete on table "<t>" violates foreign key constraint "<fk>" on table "<child>"`) |
| `23505` | 409 | unique (`duplicate key value violates unique constraint "<name>"`) |
| `23514` | 400 | CHECK (`new row for relation "<t>" violates check constraint "<name>"`) |
| `42501` | 401 anon / 403 user | server-only table; refused column value (`permission denied for column <col>`, §4.6.3); failed WITH CHECK (`new row violates row-level security policy for table "<t>"`); denied RPC |
| `42703` | 400 | unknown column in select, filter or order |
| `42P10` | 400 | on_conflict without a matching unique key |
| `P0001` | 400 | RPC raised |
| `PGRST413` | 413 | body above 4 MiB |

#### 4.4.9 D1 error mapping (`sqlErrorShape`)

`UNIQUE constraint failed: <t>.<c>[, …]` → unique (constraint = the generated unique-key name of those columns); `FOREIGN KEY constraint failed` → foreign_key (the engine names the FK from the statement's table and columns); `CHECK constraint failed: policy_check` → policy; `CHECK constraint failed: <name>` → check; `NOT NULL constraint failed: <t>.<c>` → not_null; `string or blob too big`, `statement too long`, `too many SQL variables`, `LIKE or GLOB pattern too complex` → too_big (500 is never answered: the engine maps it to 400 `PGRST100` and logs it); D1 `overloaded`, network or `D1_ERROR` without a SQLite message → unavailable (503 `PGRST000`).

### 4.5 Principal and auth context (`principal.ts` WP7-7; `policy/context.ts`, `policy/classes.ts` WP7-3)

```ts
// ===== principal.ts (WP7-7) =====
export type SessionState = 'active' | 'revoked' | 'unavailable';
export interface SessionChecker {
  check(sessionId: string, uid: string): Promise<SessionState>;     // cached, §4.9.6
  invalidate(sessionIds: readonly string[]): void;                   // drop cached entries (logout, revocation, password change)
}
export interface ResolveOptions {
  jwtSecret: string | undefined; issuer: string; sessions: SessionChecker;
  inProcessServiceKey: string | undefined;          // undefined on the public plane (F7-5)
}
export type ResolveResult = { ok: true; principal: DataPrincipal } | { ok: false; status: 401 | 503; code: 'PGRST301' | 'PGRST000'; message: string };
export function resolvePrincipal(headers: Headers, o: ResolveOptions): Promise<ResolveResult>;
// ===== policy/context.ts (WP7-3) =====
export function buildAuthContext(driver: SqlDriver, p: DataPrincipal, now: string): Promise<AuthContext>;
// ===== policy/classes.ts (WP7-3) =====
export type PolicyClass = 'anon' | 'customer' | 'partner' | 'staff' | 'admin' | 'super_admin' | 'tenant_admin';
export function classesOf(ctx: AuthContext): readonly PolicyClass[];
```

Resolution order: (1) in-process only: F7-5 (key ≥ 32 characters, constant-time equal `apikey`, `Authorization` absent or `Bearer <key>`) → `service`; a user JWT bearer continues at (3); (2) no `Authorization`, or a bearer equal to the `apikey` value, or a bearer that is not three base64url segments, or a JWT whose payload `role` is not `authenticated` → `anon`; (3) a JWT with `role: 'authenticated'` → verify HS256 with `AUTH_JWT_SECRET` (missing secret → 503), `iss` = issuer, `aud` = `authenticated`, `exp` > now (no leeway), `sub` and `session_id` UUIDs, then `sessions.check` → `active` = `user`; bad signature/claims → 401 `PGRST301` `invalid JWT`; expired → 401 `PGRST301` `JWT expired`; revoked → 401 `PGRST301` `JWT session revoked`; check unavailable → 503 `PGRST000`.

Auth context (one batch of four SELECTs, built per request only for `user`; `anon` gets empty sets; `service` never needs one): roles from `user_roles` (by `user_id`); tenant roles from `user_tenant_roles`; `customerIds` = `customers.id` where `user_id = uid` (F7-11); `partnerIds` = `production_partners.id` where `lower(email) = lower(<token e-mail>)`, only when the user holds a partner role. Flags: `staff` = a role in `admin, sales_rep, production_manager, accountant` **or** a tenant role `super_admin`; `admin` = role `admin` or `super_admin`; `superAdmin` = tenant role `super_admin`; `partner` = role `partner_seller` or `supplier`; `tenantIds` = every tenant of the user's tenant roles; `tenantAdminIds` = tenants where the role is `tenant_admin`.

Classes held: every principal holds `anon` (public rows are public to signed-in users too); every signed-in user also holds `customer`; plus `partner`, `staff`, `admin`, `super_admin`, `tenant_admin` when the flags say so. A rule list is OR-ed over the classes the principal holds.

### 4.6 Access model (`policy/rules.ts`, `policy/compile.ts`, `policy/masks.ts`, WP7-3)

```ts
export interface Binder { value(v: SqlValue): string; json(v: readonly string[]): string }   // returns '?' and appends the parameter
export type Pred = true | ((r: string, ctx: AuthContext, b: Binder) => string);          // r = SQL alias of the row under test
export interface TableRules {
  exposure: 'browser' | 'server';                                                         // server = service principal only
  select?: Partial<Record<PolicyClass, Pred>>;
  insert?: Partial<Record<PolicyClass, Pred>>;                                            // WITH CHECK on the new row
  update?: Partial<Record<PolicyClass, { using: Pred; check?: Pred }>>;                   // check defaults to using
  delete?: Partial<Record<PolicyClass, Pred>>;
}
export const RULES: Readonly<Record<string, TableRules>>;                                 // every table and view of SCHEMA
export type Compiled = { kind: 'all' } | { kind: 'none' } | { kind: 'sql'; sql: string; params: SqlValue[] };
export function compileRule(table: string, command: 'select' | 'insert' | 'update_using' | 'update_check' | 'delete', ctx: AuthContext, rowAlias: string): Compiled;
// ===== policy/masks.ts =====
export interface MaskSpec {
  expr(r: string): string;                 // replaces the column wherever it is read (select, embed, filter, order, RETURNING)
  marker: string;                          // what the mask shows for a stored protected value
  onWrite: 'refuse' | 'keep';              // refuse: a written value containing the marker → 42501; keep: §4.6.3
  protectedRow?(r: string): string;        // 'keep' only: SQL true for rows whose stored value is protected
}
export const MASKS: Readonly<Record<string, Readonly<Record<string, MaskSpec>>>>;         // table -> column -> mask (Appendix P §P-4)
// ===== policy/guards.ts =====
export interface ColumnGuard {
  column: string;
  exempt: readonly PolicyClass[];          // the guard does not apply when the principal holds one of these classes; service is always exempt
  insert: 'free' | ((v: unknown, ctx: AuthContext) => boolean);            // value as sent (undefined = column absent); false → 42501
  update: 'free' | 'unchanged' | ((next: unknown, current: unknown, ctx: AuthContext) => boolean);
}
export const COLUMN_GUARDS: Readonly<Record<string, readonly ColumnGuard[]>>;              // table -> guards (§4.6.3)
```

#### 4.6.1 Predicate macros (row alias `r`; arrays bound as one JSON parameter)

| Macro | SQL |
|---|---|
| `OWN(c)` | `r.c = ?uid` |
| `CUST(c)` | `r.c IN (SELECT value FROM json_each(?customer_ids))` |
| `MYRFQ(c)` | `r.c IN (SELECT id FROM rfqs WHERE customer_id IN (SELECT value FROM json_each(?customer_ids)))` |
| `MYORD(c)` | `r.c IN (SELECT id FROM orders WHERE customer_id IN (SELECT value FROM json_each(?customer_ids)))` |
| `PVIS` | `(o.partner_id IN (SELECT value FROM json_each(?partner_ids)) OR (o.status = 'new' AND o.partner_id IS NULL))` over `orders o` |
| `PORD(c)` | `r.c IN (SELECT o.id FROM orders o WHERE PVIS)` |
| `PRFQ(c)` | `r.c IN (SELECT o.rfq_id FROM orders o WHERE PVIS AND o.rfq_id IS NOT NULL)` |
| `PART(c)` | `r.c IN (SELECT value FROM json_each(?partner_ids))` |
| `TADM(c)` | `r.c IN (SELECT value FROM json_each(?tenant_admin_ids))` |
| `DEFT(c)` | `r.c = '00000000-0000-0000-0000-000000000001'` |
| `RECENT(c)` | `r.c IN (SELECT id FROM rfqs WHERE created_at >= ?recent_cutoff)`, cutoff = request time − 30 min, canonical (F7-12) |
| `PUB` | `r.status = 'published'` |
| `ANONORD` | `r.status = 'new' AND coalesce(r.total_amount, 0) = 0 AND RECENT(rfq_id) AND EXISTS (SELECT 1 FROM rfqs q WHERE q.id = r.rfq_id AND q.status = 'approved' AND (r.customer_id IS NULL OR r.customer_id = q.customer_id)) AND NOT EXISTS (SELECT 1 FROM orders o2 WHERE o2.rfq_id = r.rfq_id AND o2.id <> r.id)` |
| `FPATH` | `EXISTS (SELECT 1 FROM rfqs q WHERE q.id = r.rfq_id AND ((substr(r.file_path, 1, 37) = q.id \|\| '/' AND NOT EXISTS (SELECT 1 FROM rfqs o WHERE lower(o.rfq_number) = q.id AND o.id <> q.id)) OR (q.rfq_number IS NOT NULL AND q.rfq_number <> '' AND instr(q.rfq_number, '/') = 0 AND substr(r.file_path, 1, length(q.rfq_number) + 1) = q.rfq_number \|\| '/' AND NOT EXISTS (SELECT 1 FROM rfqs o WHERE o.rfq_number = q.rfq_number AND o.id <> q.id) AND NOT EXISTS (SELECT 1 FROM rfqs o WHERE o.id = lower(q.rfq_number) AND o.id <> q.id)))) AND instr('/' \|\| r.file_path \|\| '/', '/../') = 0 AND instr('/' \|\| r.file_path \|\| '/', '/./') = 0 AND instr(r.file_path, '//') = 0 AND instr(r.file_path, '\') = 0`: the stored key starts with the referenced RFQ's id or number followed by `/`, as both upload paths build it (`src/components/quote-form/MultiStepQuoteForm.tsx:489` `<rfq_number>/part-…/<name>`, `src/utils/rfqFileStorage.ts:23-28` `<rfq_id>/<part_id>/<name>`; `api/s3.js:159` adds no prefix), and the whole key stays under that prefix (no `.` or `..` segment, no empty segment, no backslash). The id counts as a prefix only while no other RFQ has it, in any letter case, as its number. A number counts only when it is not empty and holds no `/` (it is the key's whole first segment), and only while it belongs to its RFQ alone: no other RFQ carries the same number and no other RFQ has it as its id. While a prefix is not one RFQ's alone, neither RFQ gains or reads keys under it (fail closed); the write rules of §4.6.3 keep such numbers and ids from arising through the API (except an insert whose explicit id equals another RFQ's number, which stays fail-closed, §4.6.3), and `verify.mjs` counts them in copied data (§4.18). `instr()` only; no bound parameter (DV7-33, BA7-34, BA7-37, BA7-39) |
| `ANONFILE` | `RECENT(rfq_id) AND FPATH AND (SELECT count(*) FROM rfq_files f WHERE f.rfq_id = r.rfq_id) <= 50` |

#### 4.6.2 Matrix (browser-exposed tables and views; S = select, I = insert, U = update, D = delete; a predicate applies to the commands listed before it; `—` = nothing; the service principal may do everything everywhere; every table not listed is `server` exposure)

| Table | anon (everyone) | customer (any signed-in) | partner | staff | admin | super_admin | tenant_admin |
|---|---|---|---|---|---|---|---|
| `agent_runs`, `inbound_emails`, `quote_workflows`, `feature_flags`, `pricing_rules`, `cad_jobs`, `stock_reservations` | — | — | — | S | — | — | — |
| `app_settings` | — | — | — | — | SIUD; mask M1 | (as admin) | — |
| `article_generation_logs`, `article_titles`, `silo_categories` | — | — | — | SIUD | — | — | — |
| `articles` | S `PUB` | — | — | SIUD | — | — | — |
| `capabilities_registry` | S | — | — | — | — | IUD | — |
| `catalog_materials`, `material_categories` | S `DEFT(tenant_id)` | — | — | SIUD; I/U check `DEFT(tenant_id)` | — | — | — |
| `catalog_stock_log` | — | — | — | S I | — | — | — |
| `company_leads`, `lead_keywords`, `leads`, `monitored_subreddits`, `saved_searches` | — | — | — | SIUD | — | — | — |
| `content_pages`, `service_pages` | S `PUB` | — | — | — | — | — | — |
| `customer_profiles` | — | S I U `OWN(user_id)` | — | — | — | — | — |
| `customers` | — | S U `OWN(user_id)` (check same; column guards on `email` and `user_id`, §4.6.3); I `(OWN(user_id) OR r.user_id IS NULL) AND lower(r.email) = lower(?email)` (DV7-33) | — | SIUD | — | — | SIUD `TADM(tenant_id)`; column guard on `user_id` (staff only may link a row to another account, §4.6.3) |
| `gsc_inspection_cache`, `gsc_latest_submissions` (view) | — | — | — | S | — | — | — |
| `gsc_monitored_urls` | — | — | — | SIUD | — | — | — |
| `impressum_settings` | S | — | — | I U | — | — | — |
| `marketing_analytics`, `marketing_campaign_recipients`, `marketing_campaigns`, `marketing_events`, `marketing_settings`, `marketing_subscribers`, `marketing_templates` | — | — | — | SIUD | — | — | — |
| `marketing_sender_accounts` | — | — | — | SIUD; mask M2 | — | — | — |
| `material_documents`, `materials`, `partner_ratings`, `quote_files` | — | — | — | SIUD | — | — | — |
| `order_items` | — | S I `MYORD(order_id)` | S `PORD(order_id)` | SIUD | — | — | — |
| `orders` | I `ANONORD` | S `CUST(customer_id)`; I `CUST(customer_id) OR (r.customer_id IS NULL AND MYRFQ(rfq_id))` | S `PORD(id)`; U using `PORD(id)`, check `PART(partner_id)`; column guards on `rfq_id`, `customer_id`, `tenant_id`, `total_amount`, `currency` (unchanged, §4.6.3) | SIUD | — | — | SIUD `TADM(tenant_id)` |
| `production_partners` | — | — | S `PART(id)` | SIUD | — | — | SIUD `TADM(tenant_id)` |
| `products` | — | — | — | SIUD | — | — | SIUD `TADM(tenant_id)` |
| `quote_fields_registry` | S | — | — | — | — | — | — |
| `rfq_files` | I `ANONFILE` | S D `MYRFQ(rfq_id)`; I `(MYRFQ(rfq_id) AND FPATH) OR ANONFILE` | S `PRFQ(rfq_id)` | SIUD | — | — | — |
| `rfq_items` | — | S `MYRFQ(rfq_id)` | — | SIUD | — | — | — |
| `rfqs` | — | S U `CUST(customer_id)` (check same); I `CUST(customer_id)`; D `CUST(customer_id) AND r.status = 'draft'`; column guards on `id`, `rfq_number` and the agent columns, and the unique value rule on `rfq_number` for every class but service (§4.6.3) | S `PRFQ(id)` | SIUD | — | — | SIUD `TADM(tenant_id)` |
| `tenant_capabilities`, `tenant_quote_fields` | S | — | — | — | — | IUD | IUD `TADM(tenant_id)` |
| `tenant_pages` | S `r.is_published = 1` | — | — | — | — | SIUD | SIUD `TADM(tenant_id)` |
| `tenants` | S `r.is_active = 1` | — | — | — | — | SIUD | S U `TADM(id)` |
| `user_emails` | — | SIUD `OWN(user_id)` | — | — | — | — | — |
| `user_roles` | — | S `OWN(user_id)` | — | S | — | — | — |
| `user_tenant_roles` | — | S `OWN(user_id)` | — | — | — | SIUD | — |

Server exposure (service principal only; every browser request → 42501): `article_generation_queue`, `customer_contacts`, `funded_startups`, `funding_feeds`, `funding_scan_logs`, `gsc_config`, `gsc_index_log`, `gsc_indexing_log`, `inventory_settings`, `lead_activity`, `lead_notifications`, `logs`, `low_stock_alerts`, `nesting_session_jobs`, `nesting_session_sheets`, `nesting_sessions`, `rfq_part_files`, `rfq_parts`, `scan_logs`, `stock_items`, `stock_transactions`, `tender_connectors`, `tender_scan_logs`, `tenders`, `xometry_offers`, the auth tables (`auth_*`) and the internal tables (`_*`). These are used by server code only (`/api/*` handlers, Workflows, the MCP tools; SS §B), all of which run as the service principal.

Rules for the matrix: (1) `customer` rules apply to every signed-in user (also staff); (2) a browser table with no rule for any class the principal holds answers `[]` to S and affects 0 rows on U/D (row-level semantics), and 42501 on I; (3) `update` without an explicit check uses the `using` predicate as check; (4) a staff rule marked "check" constrains the new row only.

#### 4.6.3 Columns (value guards F7-28, masks)

Column guards (`policy/guards.ts`; every non-service principal unless a class in "exempt" is held):

| Table.column | Insert (value as sent; absent = the column default) | Update | Exempt |
|---|---|---|---|
| `rfqs.id` | free (a new RFQ may carry its id) | unchanged | — (binds customers, partners, staff, admins and tenant administrators; only the service principal changes an id) |
| `rfqs.source`, `rfq_files.source` | absent, `'web'`, or `'manual'` when `ctx.staff` | unchanged | — |
| `rfqs.inbound_email_id`, `rfq_files.r2_key`, `rfq_files.sha256` | absent or `null` | unchanged | — |
| `rfqs.rfq_number` | absent or `null` (numbers come from the RPCs and staff) | unchanged | staff, tenant_admin (the unique value rule below binds them too) |
| `customers.email` | free (the insert rule decides) | unchanged, or equal (case-insensitive) to the account's own e-mail (`ctx.email`) | staff, tenant_admin |
| `customers.user_id` | absent, `null` or the caller's own account id | unchanged | staff (tenant_admin is bound) |
| `orders.rfq_id`, `orders.customer_id`, `orders.tenant_id`, `orders.total_amount`, `orders.currency` | free (the insert rules decide) | unchanged | staff, tenant_admin |
| `app_settings.is_secret` | free | unchanged, or set to `true` (a protected row never becomes readable) | — |

The `rfq_number` guard keeps the `FPATH` rule (§4.6.1) meaningful: a customer cannot give its own RFQ another RFQ's number and then reference that RFQ's files (customer writes to `rfqs` never carry `rfq_number`: frontend-calls F198, F202, F206–F208, F212). The `rfqs.id` guard keeps each RFQ's id, which is a key prefix of its files and the value the unique value rule compares numbers with; it is a column guard, not an entry of the hooks' immutable columns, because those bind the service principal too. No frontend or server call shape writes `rfqs.id`: the inserts of `RfqManagement`, `MicronsMultiStepForm` and the `MyProjectsPage` duplicate (which strips `id`) send none, every `rfqs` update filters by `id` without sending it, and the server shapes run as service; `rfqs` has one unique key (`rfqs_pkey`), so a merge upsert conflicts on `id` and never sets it. The `customers.user_id` guard makes linking a customer row to another account, or moving it between accounts, a staff action: every other principal links a row to its own account only, and only when it creates it. The live call shapes keep working: `AuthContext` inserts the own uid, the `CustomersPage` save sends `user_id` unchanged, `Login` upserts without `user_id`, and the linking at sign-up, the quote RPC and the e-mail RPC write through internal SQL. The agent-column guards reproduce the agent-layer guard by value (`supabase/migrations/20261005_agent_layer.sql:579-616`; `rfq_files.content_type` is not guarded there and is not guarded here), so whole-row writes keep working: the customer portal's "Duplicate" (`src/pages/customer/MyProjectsPage.tsx:59-79`, a `select('*')` row spread into an insert) carries `source: 'web'` and `inbound_email_id: null` and is accepted; the partner order form sends `total_amount` unchanged (`src/pages/OrderDetailsPage.tsx:1007`, the input is disabled for partners at `:1557`) and is accepted. "Unchanged" compares stored forms after `encodeValue` (so `12.30` equals `12.3`).

Mechanics (§4.6.4): insert guards run in JavaScript before any SQL. Update guards: Phase A of the update (or of the upsert) also selects the current values of the guarded columns present in the payload; a row whose current value the guard refuses → 42501 `permission denied for column <col>` (the first such column in schema order) before Phase B; Phase B adds `AND r.<col> IS ?` (the new value) for every guarded column whose new value is not allowed whatever the current one is (for "unchanged" always; for `customers.email` unless it equals the account's e-mail; for `is_secret` unless it is `true`), so a concurrent change between the phases leaves that row untouched instead of bypassing the guard. For an upsert the same condition goes into the `DO UPDATE … WHERE`. The `rfqs.id` guard works as every "unchanged" guard: Phase A reads `id`, Phase B pins `r.id IS ?`; a change answers 403 42501 `permission denied for column id` and nothing is written (anon has no update rule on `rfqs`, so its PATCH matches no row and answers 204).

Unique value rules (`UNIQUE_VALUE_RULES` in `policy/guards.ts`, BA7-39; every principal except service, staff and tenant_admin included): a row that a write inserts, or whose value of the column the write changes, may not carry a value that another row already holds under the rule's `taken` clause. One rule exists:

| Table.column | Taken when | Answer |
|---|---|---|
| `rfqs.rfq_number` | another RFQ carries the same number (exact match), or the number equals another RFQ's id (`lower(number) = id`); taken clause `(r.rfq_number <> '' AND EXISTS (…))` | 409 `23505` `duplicate key value violates unique constraint "rfqs_rfq_number_key"`, `details` null |

Checked: an insert, an update that changes the stored value, and a merge upsert that changes the stored value. Not checked: NULL; `''` (the empty number counts as no number, as NULL, because `FPATH` never uses it as a key prefix, so several RFQs may carry it); an RFQ's own id as its number; a number that differs from another only in letter case; a write that keeps the stored value; an existing row under ignore-duplicates. Numbers holding `/` are still checked (fail safe), although `FPATH` never uses them as a prefix. A kept value is pinned in Phase B (`AND r.rfq_number IS ?`), so a concurrent renumbering of that row is not undone. A change of `rfqs.id` is refused by its column guard and a merge upsert cannot change it, so the only case outside both rules is an insert whose explicit id equals another RFQ's uuid-shaped number: it stays fail-closed under `FPATH` and is counted by `verify.mjs` (§4.18).

Masks (`policy/masks.ts`; every non-service principal; expressions in Appendix P §P-4):

| Table.column | Mask | On write |
|---|---|---|
| `app_settings.value` | M1: a protected row shows the marker when a value is stored | **keep**: for a row whose stored `is_secret` is true, a written `null`, `''` or the marker keeps the stored value: `SET value = CASE WHEN <protectedRow> AND (?v IS NULL OR ?v IN ('', <marker>)) THEN value ELSE ?v END` in PATCH, and the same `CASE` over `excluded.value` in the `DO UPDATE` of an upsert; a new row given the marker stores `null`. The settings page loads every integration key and saves them all back in one upsert with `value \|\| null` (`src/pages/dashboard/SettingsPage.tsx:82-121`): stored secrets survive, a typed new value replaces one, and the Apollo check `!!data?.value` sees a key (`src/components/dashboard/marketing/ApolloEnrichment.tsx:113-121`) |
| `marketing_sender_accounts.provider_config` | M2: token fields show the marker | **refuse**: a written value containing the marker → 42501 and the row unchanged (the sender page writes a new `{api_key}` or nothing, `SenderAccountsManager.tsx:105-176`) |

A masked column is replaced by its mask expression wherever the column appears (select list, embedded select, filter, order, `RETURNING` with the table name as the row alias), so a filter cannot test the hidden value and a write's representation cannot reveal it.

M3 (added 30 December 2026, `policy/partner-columns.ts`): a principal of class `partner` reads the rows of `rfqs`, `orders`, `order_items` and `rfq_files` without the customer's data. `PARTNER_READS` names the columns it may read; every other column of these tables, a new one included, reads as `NULL` in all the places above, `rfqs.title` reads as the RFQ number and `orders.title` as the PO number (else the RFQ number, else `PO-` and the start of the id); an order title written back as read keeps the stored one. Rows the account may read without being a partner stay complete: every row for staff, its own requests and orders for an account that is also a customer, the rows of a tenant it administers. `rfq_files` rows without a part are not returned to a partner, except STEP files. Oracle: `test/data/policy/partner-columns.test.ts`.

#### 4.6.4 Enforcement (engine, F7-22)

| Command | Execution |
|---|---|
| S (top level and every embed) | `WHERE <filters> AND (<OR of the class predicates>)`; masks substituted; server exposure → 42501 before any SQL |
| I | No class rule → 42501. Insert column guards in JavaScript (§4.6.3). A rule that compiles to `all` → plain insert. Otherwise the batch is `[INSERT … RETURNING pk]×n, <hook statements>, INSERT INTO _policy_guard(ok) SELECT NOT EXISTS (SELECT 1 FROM <t> r WHERE <pk of the new rows> AND NOT (<insert check>)), DELETE FROM _policy_guard` |
| Upsert | Phase A of §4.4.6 splits new and existing rows (by conflict key; existing rows also bring their guarded column values). Batch: the `INSERT … ON CONFLICT …` statements, hook statements, then **two** guard statements: `INSERT INTO _policy_guard(ok) SELECT NOT EXISTS (SELECT 1 FROM <t> r WHERE <conflict key IN the new rows> AND NOT (<insert check>))` and the same over the existing rows with `compileRule(update_check)`; then `DELETE FROM _policy_guard`. A row that turned from new to existing between the phases is checked with the insert check only; both checks are evaluated on the resulting row, so this changes nothing a principal can reach |
| U | Phase A: `SELECT <pk>, <guarded columns in the patch> FROM <t> r WHERE <filters> AND <using>`; column guards (§4.6.3); Phase B batch: `UPDATE <t> SET … WHERE <pk> IN (<phase A list>) AND <filters> AND <using> [AND r.<guarded col> IS ?] RETURNING …`, then, when the check is not `all`, the guard over the rows by their keys after the UPDATE: for each Phase A key, the key with the patch's primary-key values applied, plus the key as it was (BA7-34). A PATCH that sets primary-key columns must keep the row inside the caller's rules under its new key; otherwise 42501 and the row is unchanged. The upsert path needs no such step: existing rows are checked by their conflict key, whose columns are never in the `SET` list |
| D | `DELETE FROM <t> WHERE <filters> AND <using> RETURNING <pk or select>` |
| RPC | §4.7 roles; RPC bodies run with the service driver and enforce their own rules |

`policy_check` failures answer 42501 `new row violates row-level security policy for table "<t>"` (401 for anon, 403 for users).

Unique value rules (§4.6.3) run as one more guard statement in the write's batch, after the insert or update check and before the cleanup: `INSERT INTO _policy_guard (ok) SELECT CASE WHEN EXISTS (<the rows named by (key, written value)> AND <the rule's taken clause>) THEN NULL ELSE 1 END`. The NOT NULL failure of `_policy_guard.ok` answers 409 `23505` named by the rule (`SqlFailureContext.uniqueGuard`; without it the name is `<table>_key`). A row that fails the insert or update check therefore answers 42501 before its value is judged, and because the check runs inside the batch, two concurrent writes cannot take the same value. A write without a value for the column, or with NULL, adds no statement; a write of `''` adds the statement, which never refuses. Phase A of an update reads the column whenever the patch sets it to a value. Interfaces (additive): `UniqueValueRule`, `UNIQUE_VALUE_RULES`, `uniqueValueRulesFor` (`policy/guards.ts`); `applicableValueRules`, `valueRuleRows`, `valueRuleGuard`, `valueOf` (`write/guard.ts`).

### 4.7 SQL functions (`rpc/*.ts`, WP7-4; D7-8)

```ts
export type RpcResultKind = 'rows' | 'scalar' | 'scalars' | 'json' | 'void';
export interface RpcContext { driver: SqlDriver; engine: DataEngine; ctx: AuthContext; now: Date; uuid(): string }
export interface RpcSpec {
  name: string; args: Readonly<Record<string, { kind: ColumnKind | 'json_object'; required: boolean }>>;
  result: RpcResultKind;
  callers: ReadonlyArray<'anon' | 'signed_in'>;           // who may call it through /rest/v1/rpc; [] = service only
  run(args: Record<string, unknown>, rc: RpcContext): Promise<unknown>;
}
export const RPCS: Readonly<Record<string, RpcSpec>>;
export class RpcError extends Error {
  readonly code: string; readonly status: number; readonly details: string | null;
  constructor(code: string, message: string, status = 400, details: string | null = null) { super(message); this.code = code; this.status = status; this.details = details; }
}
```

#### 4.7.1 Allow-list for `/rest/v1/rpc` (every other registered function is service-only)

| Function | Callers | Result | Semantics (D1) |
|---|---|---|---|
| `create_public_rfq(p_payload json)` | anon, signed-in (only the anonymous calls count against `DATA_RATE_LIMIT_PUBLIC`; over the limit → 429, §4.4.8) | rows `[{id, rfq_number, customer_id}]` | RFQ numbering, parts and RFQ row as the live body (`p7/live-functions.sql:239-376`): `company_name` required (`P0001 company_name is required`); payload ≤ 256 KB, `parts` an array of ≤ 50 objects. **Customer (F7-11; never by an unverified address, no linking):** signed-in → (1) the oldest `customers` row with `user_id = uid` (`ORDER BY created_at, id`); (2) else, when no `customers` row has `lower(email) = lower(<the account's e-mail from auth_users>)`, a new row with `user_id = uid` and that e-mail; (3) else `customer_id` NULL (the contact fields stay on the RFQ; staff attach it). Anonymous → with a non-empty `contact_email`: the row with `lower(email) = lower(contact_email)` **and** `user_id IS NULL`; if no row has that e-mail, a new row with `user_id` NULL; if the row with that e-mail belongs to an account, `customer_id` NULL; without an e-mail, NULL. A new row carries `email`, `first_name`, `last_name`, `contact_name` = trimmed join or NULL, `company_name`, `phone`, `mobile`, `vat_tax_id` ← `vat_id`, `address`, `city`, `zip_code`, `country`, `status 'active'` (hooks H-contact and H-upd apply). Number: `RFQ` or `ORD` (`is_order`), `-DDMMYYYY-` (UTC), then `k`: it starts at 1 + the largest of today's suffixes with that prefix that are digits only and at most 18 digits long (`RFQ_SUFFIX_MAX_DIGITS`; a longer suffix does not count), and steps up while `<prefix><k>` is carried by any RFQ (exact match) or equals any RFQ's id (in any letter case), so a new number is never another RFQ's number or id (one recursive CTE inside the RFQ `INSERT`, `freeRfqNumberCtes()`, served by the `rfq_number` index and the primary key; BA7-39); the normal case gives 1 + the day's largest suffix as before. Parts: each part object without `rfq_id`/`product_name`, plus `rfq_id` (new id, text) and `product_name` `Part <i> <number>-<i>` (i from 1, array order). RFQ row: `title` `<number> - <company>`, contact fields as given, `status` `approved` (order) or `draft`, `currency 'EUR'`, `due_date` = canonical(`due_date`) or now + 7 days, `version 1`, `description`, `parts_details`, `rfq_number`. One batch of two statements: (a) the customer `INSERT … SELECT … WHERE NOT EXISTS (SELECT 1 FROM customers WHERE lower(email) = lower(?))` (signed-in: also `AND NOT EXISTS (SELECT 1 FROM customers WHERE user_id = ?)`) `ON CONFLICT DO NOTHING`; (b) `WITH num AS (…) INSERT INTO rfqs … VALUES (…, (<customer subquery of the branch above>), …) RETURNING id, rfq_number, customer_id` (number, title and parts computed inside the statement, so numbering is serialised by D1's single writer). The function never updates an existing `customers` row |
| `next_po_number()` | signed-in | scalar text | `PO-<DDMMYYYY UTC>-<1 + largest n of today>` (`dailyNumberSql`, unchanged by the RFQ numbering rule above); no reservation (as live); `create_order_from_quote` computes its own number inside its INSERT |
| `my_rfq_ids()` | signed-in | scalars (uuid array) | ids of `rfqs` with `customer_id IN ctx.customerIds` (used in-process by the site upload gate, `workers/site/src/auth/db.ts:86`) |

#### 4.7.2 Every live public function (36) and every agent-layer function

| Function | Disposition | D1 implementation (service-only unless §4.7.1) |
|---|---|---|
| `complete_nesting_session(p_session_id)` | port | Behaviour of `live-functions.sql:45-174`: read session (must be `cutting`, else the live `P0001` messages) and its sheets, compute every write in TS, then one batch whose first statement is `UPDATE nesting_sessions SET status = 'completed', completed_at = ?, totals… WHERE id = ? AND status = 'cutting'` and whose later statements carry `WHERE EXISTS (SELECT 1 FROM nesting_sessions WHERE id = ? AND completed_at = ?)`; stock writes apply hook H-stock; returns the live JSON object |
| `create_customer_from_rfq()` | drop | Trigger function attached to no trigger (live) |
| `create_public_rfq(jsonb)` | port | §4.7.1 |
| `enqueue_next_article()` | port | `INSERT INTO article_generation_queue (id, title_id, status, created_at) SELECT ?, id, 'pending', ? FROM article_titles WHERE processed = 0 ORDER BY created_at LIMIT 1 RETURNING id` → uuid or NULL (no duplicate check, as live) |
| `fn_stock_remaining()` | hook H-stock | §4.8 |
| `get_next_queue_job()` | port | `UPDATE article_generation_queue SET status = 'processing', started_at = ? WHERE id = (SELECT q.id FROM article_generation_queue q JOIN article_titles t ON t.id = q.title_id WHERE q.status IN ('pending','failed') AND q.retry_count < 3 AND t.processed = 0 ORDER BY (q.status = 'pending') DESC, q.created_at LIMIT 1) RETURNING id, title_id, retry_count`, then title and silo read → 0 or 1 row `{queue_id, title_id, title, silo_category, retry_count}` |
| `get_stock_summary(p_tenant_id)` | port | One SELECT with `SUM(CASE …)`, `LEFT JOIN`, `GROUP BY` per `live-functions.sql:503-529` (default tenant when omitted) |
| `get_user_tenant_ids()`, `has_role()`, `has_tenant_role()`, `is_partner()`, `is_staff()`, `is_super_admin()`, `my_customer_ids()`, `my_order_ids()`, `my_partner_ids()`, `partner_visible_order_ids()`, `partner_visible_rfq_ids()` | policy context | §4.5, §4.6.1 (not callable) |
| `handle_marketing_event()` | hook H-mkt | §4.8 |
| `handle_new_user()` | drop | Superseded by sign-up hook S1, which defines the intended outcome of the three `auth.users` triggers (§4.8) |
| `handle_new_user_customer()`, `handle_new_user_role()` | sign-up hook S1 | §4.8 |
| `mark_queue_job_completed(queue_job_id, article_id)` | port | Batch: queue row `completed`, `completed_at`; its title `processed = 1`, `processed_at` (article id ignored, as live) → void |
| `mark_queue_job_failed(queue_job_id, error_msg)` | port | `status 'failed'`, `error_message`, `retry_count + 1`, `completed_at` → void |
| `my_rfq_ids()` | policy context and §4.7.1 | — |
| `next_po_number()` | port | §4.7.1 |
| `populate_contact_name()` | hook H-contact | §4.8 |
| `select_stock_for_session(p_material_id, p_required_area_mm2, p_tenant_id)` | port | Read-only: smallest sufficient available remnant first, then available full sheets by `received_at`, `created_at` (`live-functions.sql:956-1007`) |
| `service_pages_touch_updated_at()`, `touch_updated_at()`, `update_catalog_updated_at()`, `update_company_leads_updated_at()`, `update_tenant_updated_at()`, `update_tenders_updated_at()`, `update_updated_at_column()` | hook H-upd | §4.8 (generic for every table with `updated_at`) |
| `sync_tender_connector_scan_fields()` | hook H-tender | §4.8 |
| `has_staff_role()` (agent layer) | policy context | `staff` flag without `super_admin` is not used by policies; agent rows are staff-readable (§4.6.2) |
| `agent_run_begin`, `agent_run_claim_approval`, `create_email_rfq`, `create_order_from_quote`, `stock_hold`, `stock_commit`, `stock_release`, `agent_retention_purge`, `agent_staff_for_email`, `feature_flags_kv_key`, `feature_flags_kv_value`, `feature_flags_sync_batch`, `feature_flags_mark_synced`, `feature_flags_seed_from_kv` (agent layer) | port | Behavioural spec: `workers/ops/test/helpers/memory-rpc.ts` and every case of `supabase/tests/agent_layer/vectors/rpc.json` and `flags-sync.json` (the vectors of the agent-layer RPC parity runner, 95/95 at the Phase 4 close; all must pass against D1); D1 forms per SS §C.1: single guarded `UPDATE … RETURNING` for claims, `INSERT … ON CONFLICT DO NOTHING` then SELECT for `agent_run_begin`; `create_email_rfq` writes the RFQ as `create_public_rfq` does (numbering, parts) in one batch whose every statement requires `inbound_emails.rfq_id IS NULL` and whose last statement links the e-mail (`UPDATE inbound_emails SET rfq_id = ? WHERE id = ? AND rfq_id IS NULL`; BA7-20), and its customer follows the e-mail intake rule: the RFQ attaches to the `customers` row of the contact address only when that row is unlinked (`user_id IS NULL`) or linked to an account whose own e-mail address equals the row's address (case-insensitive); a new unlinked row is created only when no row has that address; otherwise the RFQ has no customer, its contact fields stay on the RFQ and `inbound_emails.customer_id` stays NULL; nothing is ever linked (BA7-37, DV7-37; the behavioural spec `memory-rpc.ts` keeps the broader match, and both agree on every case of `vectors/rpc.json`, whose linked row belongs to an account with the same address); `create_order_from_quote` as one batch with the order id generated in TS: `UPDATE rfqs SET status = 'approved' WHERE id = ? AND NOT EXISTS (SELECT 1 FROM orders WHERE rfq_id = ? AND from_rfq_number = ?)`, then `INSERT INTO orders (…) SELECT …, <in-statement PO number> WHERE NOT EXISTS (SELECT 1 FROM orders WHERE rfq_id = ? AND from_rfq_number = ?) RETURNING id, po_number`, then the `order_items` `INSERT … SELECT … WHERE EXISTS (SELECT 1 FROM orders WHERE id = ?<new id>)`; when the insert returned no row, a SELECT of the oldest matching order answers `created = false` (each statement is serialised by D1's single writer, so no unique index is needed, §4.3.6); totals rounded with `roundNumeric` (§4.3.3); validation in TS and one batch per call for the stock functions (the `MaterialStock` Durable Object already serialises per material), `meta.changes` counts for the retention purge, revision from `_sequences` in the same batch for the flag functions |
| `feature_flags_before_write`, `feature_flags_no_truncate` (agent layer triggers) | hook H-flags | §4.8 |
| `agent_columns_guard` (agent layer trigger) | policy | column value guards §4.6.3 |
| `increment_keyword_match_count` | not registered | Not live; the Worker collector dropped the call |
| `increment_analytics_opens` | not registered | Defined nowhere; `api/marketing.js:113` catches the error and falls back; hook H-mkt counts unique opens |

### 4.8 Hooks (`hooks.ts`, WP7-4; auth hook S1 in WP7-5; one row per live trigger, D7-8)

```ts
export interface HookContext { now: string; uuid(): string; principal: DataPrincipal }
export interface SetExpr { sql: string; params: SqlValue[] }                   // right-hand side of SET col = …
export interface TableHooks {
  beforeInsert?(row: Record<string, unknown>, hc: HookContext): Record<string, unknown>;   // full row after defaults
  updateSet?(patch: Record<string, unknown>, hc: HookContext): Record<string, SetExpr>;  // extra SET terms, may reference current columns
  afterInsert?(row: Record<string, unknown>, hc: HookContext): SqlStatement[];         // appended to the same batch
  deny?: { delete?: string; truncate?: string };                                        // RpcError code for refused commands
}
export const HOOKS: Readonly<Record<string, TableHooks>>;
export function updatedAtTables(schema: SchemaMeta): readonly string[];
```

| # | Live trigger (table) | Disposition | Hook |
|---|---|---|---|
| 1 | `on_auth_user_created_assign_role` (`auth.users`) | port | S1 (WP7-5, `auth/signup.ts`): in the same batch as the user row: `INSERT INTO user_roles (id, user_id, role, created_at) VALUES (…, 'customer', …) ON CONFLICT DO NOTHING`; the partner admin path (`auth/admin.ts`) inserts `partner_seller` instead |
| 2 | `on_auth_user_created_customer` (`auth.users`) | port | S1, intended outcome (F7-11): (a) no customer row when the e-mail matches a `production_partners.email` (case-insensitive); (b) else, when a `customers` row with `lower(email) = lower(<email>)` exists and has `user_id IS NULL`, nothing is linked at sign-up: a one-time `link` token is issued and mailed (§4.9.3), and opening it links that row; (c) else, when no row has that e-mail, insert one row (`user_id`, `email`, `first_name`, `last_name`, `contact_name` = trimmed join or NULL, `company_name` = metadata `company_name` if non-empty, else the name, else the e-mail, `status 'active'`); (d) a row with that e-mail that belongs to another account is left alone. Statements are guarded (`WHERE NOT EXISTS`, `ON CONFLICT DO NOTHING`), so they never fail the sign-up |
| 3 | `on_auth_user_created_handle_customer` (`auth.users`) | drop | Not ported; S1 defines the one intended outcome of the three sign-up triggers |
| 4–19 | `update_article_titles_updated_at`, `trg_cat_mat_updated`, `trg_company_leads_updated_at`, `content_pages_touch_updated_at`, `update_funded_startups_updated_at`, `update_marketing_analytics_updated_at`, `update_marketing_campaigns_updated_at`, `update_marketing_sender_accounts_updated_at`, `update_marketing_subscribers_updated_at`, `update_marketing_templates_updated_at`, `trg_mat_cat_updated`, `trg_service_pages_touch`, `update_silo_categories_updated_at`, `trigger_update_tenant_page_updated_at`, `trigger_update_tenant_updated_at`, `tenders_updated_at_trigger` | port | H-upd: every UPDATE (and the update branch of an upsert) of a table whose `hasUpdatedAt` is true sets `updated_at = <request now>`, for all tables with the column (D7-8), including the ones without a live trigger, **except `feature_flags`**, whose `updated_at` follows H-flags only |
| 20 | `trigger_populate_contact_name` (`customers`, INSERT and UPDATE) | port | H-contact: `contact_name` of the resulting row = `first_name \|\| ' ' \|\| last_name` when it is NULL and both names are not NULL (insert: in TS; update: a `CASE` over the patched or current values) |
| 21 | `on_marketing_event_insert` (`marketing_events`) | port | H-mkt (`afterInsert`): `opened`/`clicked` → `UPDATE marketing_analytics SET opens\|clicks = opens\|clicks + 1 WHERE campaign_id = ? AND NOT EXISTS (SELECT 1 FROM marketing_events WHERE campaign_id = ? AND subscriber_id = ? AND event_type = ? AND id <> ?)`; `bounced` → `bounces + 1` |
| 22 | `trg_stock_remaining` (`stock_items`, INSERT and UPDATE) | port | H-stock: `total_area_mm2 = width_mm * height_mm` (insert, or update when NULL); on insert `remaining_area_mm2` ← total and `remaining_quantity` ← `quantity` when NULL; remaining ≤ 0 → `status 'depleted'` and clamped to 0; `updated_at` = now |
| 23 | `trg_sync_scan_fields` (`tender_connectors`, UPDATE) | port | H-tender: a patch that sets `last_scan_at` also sets `last_scanned_at`, `last_scan_count` also sets `scan_count` |
| A1 | `feature_flags_before_write`, `feature_flags_no_truncate` (agent layer) | port | H-flags, exactly as `supabase/migrations/20261005_agent_layer.sql:170-196` and `workers/ops/test/helpers/memory-rpc.ts:759-785`: **insert** → `rev` = next `_sequences('feature_flags_rev')` in the same batch (a caller's `rev` ignored), `created_at` = `updated_at` = now (caller values ignored); **update** → a change of `key` or `tenant_id` → 403 `42501` `feature_flags key and tenant_id are immutable`; when `enabled` or `value` change (JSON compared semantically) → new `rev`, else `rev` kept (a caller's `rev` ignored); when `enabled`, `value`, `description` or `updated_by` change → `kv_seed_pending = 0` and `updated_at` = now, else `updated_at` kept (sync bookkeeping such as `kv_synced_rev` does not count as an edit); **delete** → 403 `42501` `feature_flags rows are not deleted; set enabled = false instead` for every principal, the service principal included. In SQL: the `SET` terms are `CASE` expressions over the current and new values, and the revision is taken in the same batch (`UPDATE _sequences SET value = value + 1 … RETURNING value` first, used only when the `CASE` says so) |
| A2 | `agent_columns_guard` | policy | column value guards, §4.6.3 |

The 11 Supabase Storage platform triggers are not ported (platform code).

### 4.9 Auth (GoTrue subset in ops, WP7-5; D7-9)

#### 4.9.1 Tables (in `additions.json`, generated into `0001_schema.sql`)

| Table | Columns | Keys |
|---|---|---|
| `auth_users` | `id` uuid PK, `email` text NOT NULL (stored lower-case, trimmed), `encrypted_password` text NOT NULL, `email_confirmed_at`, `confirmed_at`, `last_sign_in_at`, `created_at`, `updated_at` timestamptz, `raw_app_meta_data` json NOT NULL default `{"provider":"email","providers":["email"]}`, `raw_user_meta_data` json NOT NULL default `{}`, `deleted_at` timestamptz | UNIQUE `auth_users_email_key (email)` |
| `auth_sessions` | `id` uuid PK, `user_id` FK → `auth_users` ON DELETE CASCADE, `created_at`, `refreshed_at`, `not_after` timestamptz, `revoked_at` timestamptz, `aal` text default `aal1`, `amr` text (`password`, `recovery` or `otp`) | index `(user_id)` |
| `auth_refresh_tokens` | `id` text PK (the token id of F7-15), `token_sha256` text NOT NULL, `session_id` FK → `auth_sessions` CASCADE, `user_id` uuid NOT NULL, `parent_id` text, `revoked_at` timestamptz, `created_at` timestamptz | UNIQUE `(token_sha256)`, index `(session_id)`, index `(parent_id)` |
| `auth_one_time_tokens` | `id` uuid PK, `user_id` FK CASCADE, `token_type` text CHECK `IN ('recovery', 'link')`, `token_sha256` text NOT NULL, `redirect_to` text (the checked redirect, used by `/verify`), `created_at`, `expires_at`, `used_at` timestamptz | UNIQUE `(token_sha256)`, index `(user_id, created_at)` |

FKs of `customers.user_id` (SET NULL), `customer_profiles.user_id`, `user_emails.user_id`, `user_roles.user_id` (CASCADE), `articles.author_id`, `gsc_indexing_log.submitted_by` point at `auth_users(id)`.

#### 4.9.2 Tokens

| Item | Contract |
|---|---|
| Access token | JWT, header `{"alg":"HS256","typ":"JWT"}` (no `kid`), signed with `AUTH_JWT_SECRET` (jose 6.2.12 from `workers/shared`); claims `iss` (`${SITE_ORIGIN}/auth/v1`), `sub`, `aud: "authenticated"`, `exp` (= `iat` + 3,600), `iat`, `email`, `phone: ""`, `app_metadata`, `user_metadata`, `role: "authenticated"`, `aal: "aal1"`, `amr: [{method, timestamp}]`, `session_id`, `is_anonymous: false`; base64url without padding (wire §1.5) |
| Refresh token | F7-15; one-time: a successful refresh revokes the presented token and issues a child; presenting a revoked token within 10 s of its revocation, while its child is still unrevoked, returns a new access token and the **same** child (recomputed); outside the 10 s window the whole session is revoked (and invalidated in this isolate's checker) and the answer is 400 `refresh_token_already_used` |
| Session | `not_after` = created + 30 days (no inactivity limit); `refreshed_at` updated on refresh |
| Session JSON | `{access_token, token_type: "bearer", expires_in: 3600, expires_at, refresh_token, user}` |
| User JSON | wire §2.2: `id`, `aud`, `role`, `email`, `email_confirmed_at`, `phone: ""`, `confirmed_at`, `last_sign_in_at`, `app_metadata`, `user_metadata`, `identities: [one synthesised email identity]`, `created_at`, `updated_at`, `is_anonymous: false` |

#### 4.9.3 Endpoints (every JSON response carries `X-Supabase-Api-Version: 2024-01-01`; every error body is `{"code":<c>,"error_code":<c>,"msg":<m>,"message":<m>}`; a temporary failure is 503 `unexpected_failure` "Temporary failure, please retry", never 500)

| Method and path | Request | Success | Errors (status, code, message verbatim) |
|---|---|---|---|
| `POST /auth/v1/token?grant_type=password` | `{email, password, gotrue_meta_security?}` | 200 Session; `last_sign_in_at`; a hash with cost < 10 is replaced by a cost-10 hash in the same request. The session is created only while the stored `encrypted_password` still equals the hash the password was verified against (the rehashed value when a cost < 10 hash is replaced in the same batch, that replacement itself conditioned on `deleted_at IS NULL`) and the user is not deleted; the refresh token and `last_sign_in_at` depend on that session row; otherwise 400 `invalid_credentials` and nothing is written (BA7-35) | 400 `invalid_credentials` "Invalid login credentials" (unknown e-mail and wrong password give the identical answer; the unknown-e-mail path compares against the cost-10 dummy hash of §4.9.4, so both take one bcrypt compare, F7-30); 400 `validation_failed` "missing email or phone" (empty fields); 429 `over_request_rate_limit` "Request rate limit reached"; 503 |
| `POST /auth/v1/token?grant_type=refresh_token` | `{refresh_token}` | 200 Session (with `user`) | 400 `refresh_token_not_found` "Invalid Refresh Token: Refresh Token Not Found" (unknown, malformed, expired session, revoked session); 400 `refresh_token_already_used` "Invalid Refresh Token: Already Used"; 503 |
| `POST /auth/v1/token?grant_type=<other>` | — | — | 400 `unsupported_grant_type` "unsupported_grant_type" |
| `POST /auth/v1/signup` | `{email, password, data?, gotrue_meta_security?, code_challenge?, code_challenge_method?}` | 200 Session (auto-confirmed: `email_confirmed_at` = `confirmed_at` = now); `data` stored as `raw_user_meta_data` (≤ 16 KB JSON object); hook S1 in the same batch; in case S1 (b) a `link` token (32 random bytes, SHA-256 stored, expires in 24 h, redirect = `<request origin>/reset-password` when the request host passes the redirect check below, else `${SITE_ORIGIN}/reset-password`; DV7-31) is issued in that batch and its mail ("Confirm your e-mail address to see your earlier requests", link `<redirect origin>/auth/v1/verify?token=<t>&type=link&lang=<l>`) is sent after the answer (`ctx.waitUntil`) | 422 `user_already_exists` "User already registered"; 422 `weak_password` "Password should be at least 6 characters." with `weak_password: {reasons: ["length"]}`; 422 `validation_failed` "Password cannot be longer than 72 characters"; 400 `validation_failed` "Unable to validate email address: invalid format"; 429; 503 |
| `POST /auth/v1/logout?scope=global\|local\|others` | Bearer access token, no body | 204 no body; `global`: every session of the user revoked; `local`: this session; `others`: all but this one; the refresh tokens of revoked sessions revoked in the same batch; `sessions.invalidate(<revoked ids>)` on this isolate's checker. The caller's session is read in D1 (not the per-isolate cache) and the batch runs behind a guard statement that aborts it unless that session is still live (not revoked, `not_after` > now, user not deleted; `batchForLiveSession`, BA7-35) | 401 `bad_jwt` (the client ignores 401/403/404); 403 `session_not_found` when the session is not live at the read or when the batch runs (nothing written) |
| `POST /auth/v1/recover?redirect_to=<url>` | `{email, …}` | 200 `{}` always (also for an unknown e-mail), answered after the user lookup only: for a known user and when no recovery token was issued in the last 60 s, the token (32 random bytes, base64url; SHA-256 stored; expires in 1 h) is written and the e-mail sent through the existing Resend mailer of ops (`from` = var `AUTH_MAIL_FROM`) inside `ctx.waitUntil`, so timing does not depend on the address. Link `<origin of the checked redirect>/auth/v1/verify?token=<t>&type=recovery&lang=<l>` (the link host is the host the user asked from: the preview host before C7, `www` or a tenant host after; the token issuer stays `${SITE_ORIGIN}/auth/v1`) | 429 `over_email_send_rate_limit` "email rate limit exceeded"; 503 |
| `GET /auth/v1/verify?token=&type=recovery\|link[&lang=]` (and `HEAD`) | — | The page behind the link in the language of the link, else of the stored redirect, else of the browser (DV7-32, built 30 December 2026; `verify-page.ts`). It reads the token row and changes nothing, however often it is opened. Live link: 200 with a button that posts `token`, `type` and `lang` to the same path; it works without JavaScript | No whole secret in the address: 200 with the text "incomplete". 410 with the text "used" (also when the password was changed after the mail) or "no longer valid" (too old, unknown, wrong type). Each with a way to a new link. The kind is taken from the row when the address does not name it. When the look-up fails and the address names the kind, the button is shown and the POST decides |
| `POST /auth/v1/verify` | form `token=&type=recovery\|link&lang=` | One batch (BA7-35): it first creates the session from a token row that is live at that point (`token_sha256`, `token_type`, `used_at IS NULL`, `expires_at > now`, user not deleted), then consumes the token for the user of that session (`RETURNING user_id, redirect_to`); every later statement (refresh token, `last_sign_in_at`, the link-only statements) depends on that session row, so a token that is not live when the batch runs creates no session and links, revokes and changes nothing. The redirect is the one stored with the token, checked again; no address of the request reaches it. `recovery`: a new session with `amr` `recovery` → 303 `Location: <redirect>#access_token=…&expires_at=…&expires_in=3600&refresh_token=…&token_type=bearer&type=recovery`. `link` (DV7-31): in the same batch the unlinked `customers` rows of the account's address are linked, every earlier session and refresh token of the account is revoked (and invalidated in this isolate), every other unused one-time token is voided and the password is replaced by an unusable value; a new session with `amr` `otp` → 303 to `<redirect>` (`/reset-password`) with the same fragment and `type=recovery` | The page again, without a session and without a redirect: 410 for a link that is not live, for another type and for a POST that another site started (`Sec-Fetch-Site`, `Origin`); 429 over the limit per IP; 503 |
| `GET /auth/v1/user` | Bearer access token | 200 User | 401 `bad_jwt` "invalid JWT: unable to parse or verify signature, token is malformed" / "… token has invalid claims: token is expired"; 403 `session_not_found` "Session from session_id claim in JWT does not exist"; 503 |
| `PUT /auth/v1/user` | `{password}` or `{data}` (+ `code_challenge*`) | 200 User; password: new cost-10 hash, `updated_at`, and in the same batch every **other** session of the user and its refresh tokens revoked and every unused one-time token of the user marked used (as GoTrue does on a password change); `sessions.invalidate(<revoked ids>)`; the calling session stays valid; data: merged into `raw_user_meta_data`. The caller's session is read in D1 (not the per-isolate cache) and the batch runs behind the live-session guard statement, as logout (BA7-35) | 422 `same_password` "New password should be different from the old password."; 422 `weak_password` / `validation_failed` as sign-up; 401; 403 `session_not_found` (also when the session is not live at the read or when the batch runs; nothing written); 503 |
| `* /auth/v1/admin/*` | — | — | 403 `not_admin` "User not allowed" (F7-19) |
| `GET /auth/v1/health` | — | 200 `{"name":"GoTrue","description":"microns compat"}` | — |
| any other path or method | — | — | 404 `not_found` "Not found" |

`redirect_to` check (`auth/redirects.ts`; recover, sign-up link, verify errors): an absolute `https:` URL without userinfo and without a port whose host is (a) `www.micronshub.eu`, (b) `<slug>.micronshub.eu` where `<slug>` is the `slug` of a `tenants` row with `is_active = 1` and is not a reserved label (§4.1) — one indexed lookup, cached per isolate for 60 s — or (c) exactly a host listed in the ops var `AUTH_REDIRECT_HOSTS` (comma list; the owner adds the preview host). `http://localhost:<port>` and `http://127.0.0.1:<port>` only under the T2 runtime guard of §5.5. On every accepted host the path of the normalised URL must be exactly `/reset-password` or `/` (`REDIRECT_PATHS`, BA7-35), the pages that receive a session or an error in the fragment; the query may stay; the accepted URL is returned normalised and without a fragment. The path rule applies to recover, the success re-check of the stored redirect in `/verify`, the `/verify` error redirect and the sign-up link. Anything else (or none) → `${SITE_ORIGIN}/` (the app forwards a recovery event to `/reset-password`, `src/contexts/AuthContext.tsx:80-84`). Hosts the site Worker does not serve (`files.`, `mcp.`, `cad-vps.`, any DNS-only record; PLAN.md DV36-12) therefore never receive tokens.

#### 4.9.4 Passwords and limits

| Item | Rule |
|---|---|
| Verification | `bcryptjs` 3.0.3 `compare` (accepts `$2a$` and `$2b$`; about 75 ms CPU at cost 10, CF §2.2); hashing only inside handlers (never at module scope, CF §2.2 gotcha); the dummy hash of the unknown-e-mail path is computed once per isolate on first use, inside the handler (`bcrypt.hash(<16 random bytes, hex>, 10)`), so no hash literal is committed (G7-6, G7-k) |
| New hashes | bcrypt cost 10 (`$2b$10$`); rehash on a successful login when the stored cost is below 10 |
| Policy | 6 to 72 bytes (bcrypt input limit); no other rule (GoTrue default) |
| Rate limits | `AUTH_RATE_LIMIT_IP.limit({key: 'ip:' + CF-Connecting-IP})` on password grant, sign-up and recover; `AUTH_RATE_LIMIT_EMAIL.limit({key: 'pw:' + lower(email) + ':' + ip})` on the password grant (keyed by e-mail **and** IP, so nobody can exhaust another person's budget from elsewhere) and `AUTH_RATE_LIMIT_EMAIL.limit({key: 'mail:' + lower(email)})` on recover (the mail is the cost; plus one token per user per 60 s); refresh is not limited; a missing binding (tests, T2) allows the call and logs once |
| Lockout | none (F7-30): no per-account failure counter, so no account can be locked by someone else; the timing of unknown and known e-mails is equal (dummy compare) |

#### 4.9.5 Admin core (`auth/admin.ts`, used in-process by the partner functions)

```ts
export interface AuthCore { db: SqlDriver; now(): Date; uuid(): string; sessions: SessionChecker }
export function findUserByEmail(core: AuthCore, email: string): Promise<{ id: string; email: string } | null>;
export function isPartnerOnlyUser(core: AuthCore, userId: string): Promise<boolean>;   // user_roles non-empty and ⊆ {partner_seller, supplier}, no user_tenant_roles row
export function createUser(core: AuthCore, o: { email: string; password: string; role: 'partner_seller' }): Promise<{ id: string }>;   // confirmed, no customer row, user_roles partner_seller
export function setPassword(core: AuthCore, userId: string, password: string): Promise<void>;
// cost 10; in the same batch every session and refresh token of the user revoked and unused one-time tokens marked used;
// core.sessions.invalidate(<those ids>)
// ----- additive (BA7-38) -----
export type CallerSession = Pick<AccessClaims, 'sessionId' | 'sub'>;            // the signed-in caller of an admin operation
export function callerSessionLive(core: AuthCore, caller: CallerSession): Promise<boolean>;
// a direct D1 read of the caller's session (never the per-isolate cache); a session that is not live is dropped from core.sessions
export function createUserAsCaller(core: AuthCore, caller: CallerSession, o: { email: string; password: string; role: 'partner_seller' }): Promise<{ id: string } | null>;
// createUser's batch behind batchForLiveSession; null = the caller's session was not live, nothing written
export type PartnerPasswordOutcome = 'updated' | 'session_not_live' | 'not_partner_only';
export function setPartnerPasswordAsCaller(core: AuthCore, caller: CallerSession, userId: string, password: string): Promise<PartnerPasswordOutcome>;
// setPassword's batch behind the live-session guard and a second guard statement: the target is still partner-only when it runs
```

`isPartnerOnlyUser` evaluates one SQL condition in one read (at least one `user_roles` row, none outside `partner_seller` and `supplier`, no `user_tenant_roles` row); the guard of `setPartnerPasswordAsCaller` uses the same condition. `setPartnerPasswordAsCaller` is the admin core's only writer that sets a password on behalf of a caller; `createUser` and `setPassword` are unchanged. `auth/sessions.ts` exports `sessionLiveInD1(c, sessionId, userId)` and types the first parameter of `batchForLiveSession` as `LiveSessionCall = Pick<AuthCall, 'driver' | 'now' | 'sessions'>`.

The partner functions (§4.11 rows 5, 33) act only on a partner-only user: `update-partner-password` answers 404 `{error: "Auth user not found for this partner"}` when the user found by the partner row's e-mail is not `isPartnerOnlyUser`; `create-partner-auth-user` answers 409 `{error: "Auth user already exists for this partner"}` whenever any user has that e-mail (it never reuses or changes an existing account). Both set a credential, so neither relies on the per-isolate session cache (BA7-38): after the role gate and before the body each reads the staff caller's session in D1 (`callerSessionLive`) and runs its batch behind the live-session guard of `PUT /auth/v1/user` (`createUserAsCaller`, `setPartnerPasswordAsCaller`). A session that is not live, at that read or when the batch runs, answers 401 `{error: "Authentication required"}` (the function's unauthenticated body) and writes nothing. The `update-partner-password` batch also applies only while the target is still partner-only when it runs: if that guard refuses, the whole batch is aborted, the revocation of the partner's sessions included, and the answer is the 404 above; the two refusals are told apart by reading the caller's session in D1 again after the refusal.

#### 4.9.6 Local verification in the Workers (`session-token.ts`, `supabase-jwt.ts` extension)

```ts
// ===== workers/shared/src/auth/session-token.ts (WP7-5) =====
export interface AccessClaims { sub: string; email: string | null; sessionId: string; exp: number; iat: number }
export type AccessCheck = { ok: true; claims: AccessClaims } | { ok: false; reason: 'malformed' | 'signature' | 'claims' | 'expired' };
export function verifyAccessToken(token: string, o: { secret: string; issuer: string; nowSec: number }): Promise<AccessCheck>;
export function d1SessionChecker(db: D1Database | SqlDriver, o?: { ttlMs?: number /* 60,000 */; maxEntries?: number /* 1,000 */ }): SessionChecker;
// active = auth_sessions row with revoked_at IS NULL and not_after > now, joined to auth_users with deleted_at IS NULL;
// cached per isolate for min(ttl, exp); 'unavailable' is never cached; invalidate() drops entries at once.
// One checker per isolate: ops data-plane app (handed to handleAuth, resolvePrincipal and the auth core), site adapter.
// ===== workers/shared/src/auth/supabase-jwt.ts (extension point §3.3 row 1) =====
export interface LocalAuthConfig { jwtSecret: string; issuer: string; sessions: SessionChecker; rolesOf(uid: string): Promise<string[] | 'unavailable'> }
// SupabaseAuthConfig gains `local?: LocalAuthConfig`; JwtResult and VerifiedUser are unchanged
```

With `local`, `verifySupabaseJwt` keeps its pre-check, then `verifyAccessToken`, then the session check (revoked → 401 `unauthorized`, unavailable → 503 `auth_unavailable`), then `rolesOf` (direct `SELECT role FROM user_roles WHERE user_id = ?`); results cached as today. The site adapter builds `local` when `AUTH_JWT_SECRET` and `DB` are bound; T1 gate tests (which bind neither) keep the remote path; without the secret the remote path's `GET /auth/v1/user` reaches ops in-process (§4.13), so production works either way.

Revocation window (accepted, stated): logout, refresh-reuse revocation and a password change drop the affected sessions from the checker of the isolate that handled them at once; other isolates (other ops isolates and the site) see the revocation when their cache entry expires, at most 60 s later. Access tokens are short (3,600 s) and the refresh token of a revoked session is refused at once everywhere (it is checked in D1, not cached). The 60 s window applies only to read-only routes and to the REST, storage and functions principals; a change of the caller's own credentials or sessions on `/auth/v1` (`PUT /user`, logout) and the two partner functions that set a credential (§4.9.5) read the caller's session in D1 and run their batch behind the live-session guard, so they never act on a session ended in another isolate (BA7-35, BA7-38).

Shared reads (BA7-26): `d1SessionChecker` shares no pending read between calls. A cache miss runs its own read and awaits only that read; only settled `{state, expiresMs}` entries are shared. Reads are numbered as they start: a read that started before the latest `invalidate()` never caches, an older read never replaces a cached answer whose read started later, and the TTL is counted from the start of the read, so a cached answer is never older than the TTL and a read that outlasts the TTL caches nothing. In local mode `verifySupabaseJwt` likewise runs each request's own verification (session read and `rolesOf`) and shares only settled results. The remote path (used only while `AUTH_JWT_SECRET` or `DB` is not bound, the window before the cutover) keeps its shared pending `/auth/v1/user` verification, accepted as transitional because production binds both after C7.

### 4.10 Storage (WP7-6; D7-10)

#### 4.10.1 Bucket registry (`storage/compat/buckets.ts`) and rules

| Bucket | Public GET | Read (download, sign, list) | Upload | Delete | Limits |
|---|---|---|---|---|---|
| `rfq-files` | no | staff; a customer or partner may download or sign an object whose path equals the `file_path` of an `rfq_files` row they may select (§4.6.2) **and** passes the `FPATH` rule of §4.6.1 at read time with the same clauses: `fpathMatches(path, rfq, numberHolders)`, where `numberHolders` are the RFQs that carry the path's number, have it as their id, or carry the RFQ's id as their number in any letter case; if the id prefix is refused, the number branch is still evaluated, as the SQL `OR` does. `rfqFileVisibleVia` reads those RFQs as the service principal (one more read for a number-prefixed path and one for a path under an RFQ id; BA7-34, BA7-37). The site's `/api/s3` presign-download and delete gates apply the same rule (DV7-42) | staff | staff | 50 MiB; any type |
| `quote-files` | no | staff | staff | staff | 50 MiB |
| `documents` | no | staff | staff | staff | 10 MiB |
| `sitemaps` | yes | list: staff | service only | service only | 10 MiB; `application/xml`, `text/xml` |
| `tenant-<slug>` (a slug of an existing tenant) | yes | list: super_admin; tenant_admin of that tenant | super_admin; tenant_admin of that tenant; paths `logo/*` and `favicon/*` only; `x-upsert: true` replaces | super_admin | 2 MiB; `image/png`, `image/jpeg`, `image/svg+xml`, `image/webp`, `image/x-icon`, `image/vnd.microsoft.icon` |
| any other name | — | — | — | — | 404 `{"statusCode":"404","error":"Bucket not found","message":"Bucket not found"}` |

No bucket accepts a write from the anonymous principal (the public quote flow uploads through `/api/s3`, Phase 2).

#### 4.10.2 Keys and objects

R2 key `<bucket>/<path>` in `microns-storage`. Path normalisation (`keys.ts`): percent-decode each segment once; strip leading and trailing `/`; collapse `//`; refuse empty, `.` or `..` segments, backslash, control characters and keys over 1,024 bytes (400 `{"statusCode":"400","error":"InvalidKey","message":"Invalid key"}`). Object metadata: `httpMetadata.contentType` (the multipart part's type, or the request `Content-Type` for raw bodies), `cacheControl` `max-age=<cacheControl field>`; `customMetadata.owner` (uid or `service`). Every object response carries `X-Content-Type-Options: nosniff`; every object other than `application/pdf` also carries `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`. PDFs get no CSP, because Chrome's built-in PDF viewer does not render inside a sandboxed or `object-src 'none'` document (drawings are opened from signed URLs, `RfqFileDownload.tsx:150`; checked on the preview at OW7-8); a PDF cannot run script in the page's origin. Types other than images, PDF and XML are sent with `Content-Disposition: attachment`.

#### 4.10.3 Endpoints (storage-js 2.101.1, wire §4.2; every non-download success is JSON; errors `{"statusCode":"<n>","error":"<name>","message":"<text>"}`)

| Method and path | Rule |
|---|---|
| `GET /storage/v1/bucket` | Any principal: the registry as `[{id, name, owner: "", public, file_size_limit, allowed_mime_types, created_at, updated_at}]` (fixed rows; `tenant-<slug>` rows for existing tenants) |
| `GET /storage/v1/bucket/<id>` | Known → bucket object; else 404 |
| `POST /storage/v1/bucket` | Known id or `tenant-<existing slug>` → 200 `{"name":"<id>"}` and no state change; else 400 `{"statusCode":"400","error":"InvalidBucket","message":"Bucket is not configured"}` |
| `PUT /storage/v1/bucket/<id>` | Known → 200 `{"message":"Successfully updated"}`, no state change; else 404 |
| `DELETE /storage/v1/bucket/<id>`, `POST /storage/v1/bucket/<id>/empty` | 403 `{"statusCode":"403","error":"Unauthorized","message":"Not allowed"}` |
| `POST /storage/v1/object/list/<bucket>` | `{prefix, limit (≤ 1,000), offset, sortBy {column: name\|created_at\|updated_at, order}, search}`; folders as `{name, id: null, metadata: null, …}`; objects `{name, id, updated_at, created_at, last_accessed_at, metadata: {eTag, size, mimetype, cacheControl, lastModified, contentLength, httpStatusCode: 200}}`; `search` = substring of the name |
| `POST /storage/v1/object/sign/<bucket>/<path>` | `{expiresIn}` (1 s … 604,800 s) → `{"signedURL":"/object/sign/<bucket>/<path>?token=<t>"}`, relative and unencoded (wire §4.2); `t` = JWT HS256 with key HMAC-SHA256(`AUTH_JWT_SECRET`, `storage-url-v1`), payload `{url: "<bucket>/<path>", iat, exp}` |
| `GET /storage/v1/object/sign/<bucket>/<path>?token=…[&download=…]` | Token valid for that exact key → bytes; else 400 `{"statusCode":"400","error":"InvalidJWT","message":"invalid signature"}` / `"jwt expired"`; no auth header needed |
| `GET`/`HEAD /storage/v1/object/<bucket>/<path>`, `/object/authenticated/<bucket>/<path>` | Read rule of the bucket → bytes; missing object → 400 `{"statusCode":"404","error":"not_found","message":"Object not found"}` |
| `GET`/`HEAD /storage/v1/object/public/<bucket>/<path>` | Public buckets only → bytes with `Cache-Control` of the object; others → 400 not_found |
| `POST /storage/v1/object/<bucket>/<path>` | multipart (`cacheControl` field, file in the part with the empty name; parsing rules below) or raw body; `x-upsert: true` overwrites, else an existing key → 400 `{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}`; limits of the bucket (413 `{"statusCode":"413","error":"Payload too large","message":"The object exceeded the maximum allowed size"}`, 415 for a type outside the list) → 200 `{"Id":"<uuid>","Key":"<bucket>/<path>"}` |
| `DELETE /storage/v1/object/<bucket>` | `{prefixes:[…]}`, delete rule of the bucket → array of the deleted objects |
| `PUT` update, `move`, `copy`, `info`, `upload/sign`, `render/*`, `POST /object/sign/<bucket>` (bulk) | 400 `{"statusCode":"400","error":"NotSupported","message":"Operation not supported"}` |

A refused bearer (invalid, expired or revoked) answers 401 `{"statusCode":"401","error":"InvalidJWT","message":…}` with the message `invalid JWT`, `JWT expired` or `JWT session revoked`; an unavailable session check answers the storage 503 (DV7-39).

In-process (service principal) the same handler writes and reads `sitemaps/…` (F7-27). The site's in-process handler serves only `GET/HEAD /storage/v1/object/public/…` (`public-read.ts`).

Multipart uploads (BA7-29; `storage/compat/multipart.ts`, used by ops `upload.ts` only): the body is parsed by the data plane's own parser, not the platform's `formData()`, because storage-js 2.101.1 puts every `File`/`Blob` upload in a part named `""`. The file part is the part with the empty name, whether or not it has a filename; otherwise the first part with a filename. Its type is the part's `Content-Type`, lower-cased when it is printable ASCII; a part without one gets `application/octet-stream`; a `Content-Type` with a non-printable character → 415. `cacheControl` is read only from a field part (no filename) and only when it is at most 64 bytes; a longer field gives the default `max-age=3600`. A metadata part is accepted and not stored. The whole form is read up to the bucket limit + 64 KiB (an oversized form answers 413 before any parse error); then the file part must not exceed the bucket limit. Refused with 400 `InvalidRequest` "The multipart body could not be read": more than 32 parts (`MULTIPART_MAX_PARTS`), a part header block over 8 KiB (`MULTIPART_MAX_HEADER_BYTES`), a `Content-Transfer-Encoding` other than `7bit`, `8bit` or `binary`, folded or LF-only header lines, a missing close delimiter, and a delimiter followed by other bytes. The delimiter search is linear for any content. Part names and filenames are returned as sent (HTML form escapes are not decoded). Exports: `MultipartError`, `MultipartPart`, `MultipartOptions`, `MULTIPART_MAX_PARTS`, `MULTIPART_MAX_HEADER_BYTES`, `multipartBoundary`, `parseMultipart`, `partText`.

Request bodies (BA7-36; `storage/objects.ts` `readCappedBytes`): a body is held in memory once. Each chunk is copied into one ES2024 resizable `ArrayBuffer` as it arrives, and the buffer's length is the number of bytes read so far. A declared `Content-Length` over the limit is refused before any byte is read; otherwise the declared length is only the buffer's upper bound (`maxByteLength`) and is never allocated before the bytes arrive; without a declared length the upper bound is the limit. A body that carries more bytes than declared is refused like a body over the limit (413 for uploads, 400 "Request body is too large" for JSON bodies); a body that carries fewer bytes gives the bytes that arrived. Every body read this way is returned as a view into a resizable buffer, which workerd accepts (compatibility date 2026-09-01) in R2 `put`, `TextDecoder`, `Response`, `Blob` and `crypto.subtle.digest`; the T2 data profile is re-run when the ops compatibility date is raised. Additive: `readCappedBytes(request, cap, tooBig, allocate = growableBuffer)`, `GrowableBuffer`, `BodyBufferAllocator`, `growableBuffer`.

#### 4.10.4 Interfaces

```ts
// ===== workers/shared/src/storage/compat/*.ts (WP7-6) =====
export interface BucketRule { id: string; public: boolean; maxBytes: number; mimeTypes: readonly string[] | null; pathPrefixes: readonly string[] | null; tenantSlug: string | null }
export function resolveBucket(id: string, tenantSlugs: ReadonlySet<string>): BucketRule | null;            // buckets.ts
export function listBucketRows(tenantSlugs: ReadonlySet<string>): unknown[];                                // buckets.ts
export type StorageAction = 'read' | 'list' | 'upload' | 'overwrite' | 'delete';
export interface StorageDeps { rfqFileVisible(path: string): Promise<boolean>; tenantIdOfSlug(slug: string): Promise<string | null> }
export function storageAllowed(b: BucketRule, action: StorageAction, ctx: AuthContext, deps: StorageDeps, path?: string): Promise<boolean>;   // buckets.ts (path: DV7-34)
export interface FpathRfq { id: string; rfq_number: string | null }                                       // buckets.ts (BA7-34)
export function fpathMatches(path: string, rfq: FpathRfq, numberHolders: readonly FpathRfq[]): boolean;   // the FPATH clauses of §4.6.1 at read time
export function objectKey(bucket: string, rawPath: string): string;                                        // keys.ts; throws StorageError('InvalidKey')
export function signObjectToken(secret: string, key: string, expiresIn: number, nowSec: number): Promise<string>;               // signed-url.ts
export function verifyObjectToken(secret: string, token: string, key: string, nowSec: number): Promise<'ok' | 'invalid' | 'expired'>;
export function objectHeaders(obj: R2Object, key: string): Headers;                                        // headers.ts (§4.10.2 security headers)
export function servePublicObject(store: R2Bucket, bucket: string, rawPath: string, method: 'GET' | 'HEAD', tenantSlugs: ReadonlySet<string>): Promise<Response>;  // public-read.ts
export class StorageError extends Error { constructor(readonly status: number, readonly statusCode: string, readonly error: string, message: string) { super(message); } }
// ===== workers/ops/src/data-plane/storage/router.ts (WP7-6) =====
export function handleStorage(request: Request, path: string, o: { env: DataPlaneEnv; principal: DataPrincipal; auth: AuthContext | null; engine: DataEngine }): Promise<Response>;
// ===== workers/ops/src/data-plane/auth/router.ts (WP7-5) =====
export function handleAuth(request: Request, path: string, o: { env: DataPlaneEnv; ctx: ExecutionContext; driver: SqlDriver; sessions: SessionChecker; mailer: Mailer /* existing ops port, mail-out/resend.ts */; now(): Date; uuid(): string }): Promise<Response>;
// ===== workers/ops/src/data-plane/functions/router.ts (WP7-8a) =====
export function handleFunctions(request: Request, path: string, fc: FnContext): Promise<Response>;
```

### 4.11 Function router (`functions/router.ts`, `registry.ts`; WP7-8a/b; D7-11)

Path `/functions/v1/<name>[/<rest>]`. Principal from the access token (§4.5; the `apikey` header is ignored); a refused bearer (invalid, expired or revoked) is the anonymous principal, so the function's own role gate answers 401 with its own body, and an unavailable session check answers 503 `{"error":"Temporarily unavailable"}` (DV7-39). Handlers keep the request and response JSON of the live function, including its error bodies (`{error}` or `{detail}`). Role sets: STAFF = `admin`, `sales_rep`, `production_manager`, `accountant` (and `super_admin`, as policies); ADMIN_FN = the `ADMIN_ROLES` list of `supabase/functions/xometry-review/index.ts`. A missing role → 401 with the function's own "authentication required" body, a wrong role → 403 with its own body. Unknown names (F7-23) → 404 `{"code":"NOT_FOUND","message":"Requested function was not found"}`.

| # | Function (repo status) | Disposition | Target in ops | Roles | Contract notes |
|---|---|---|---|---|---|
| 1 | `admin-update-partner-password` (OBSOLETE, not deployed) | drop | 404 | — | constant only (`src/pages/PartnerManagement.tsx:61-62`) |
| 2 | `auto-translate-articles` (PORTED) | drop | 404 | — | cron only; `content-daily` fan-out |
| 3 | `auto-update-sitemap` (PORTED) | drop | 404 | — | cron only; `sitemap` step |
| 4 | `check-replies` (PORTED, not deployed) | drop | 404 | — | `cron/gmail-poller.ts` |
| 5 | `create-partner-auth-user` (NOT_PORTED) | port | `functions/partner-auth.ts` | STAFF | `POST {partnerId, password}` → 200 `{success: true, message: "Auth user created successfully"}`; 400 `{error: "Missing partnerId or password"}`; 401 `{error: "Authentication required"}`; 403 `{error: "Admin access required"}`; 404 `{error: "Partner not found"}`; 409 `{error: "Auth user already exists for this partner"}`; password policy of §4.9.4 (422 `{error}`); `callerSessionLive` then `createUserAsCaller` with `partner_seller` (a caller session that is not live → 401, nothing written; §4.9.5) |
| 6 | `extract-flat-pattern` (PARTIAL) | finish | `functions/cad.ts` | STAFF, partner | `{file_url, file_name, order_id, rfq_id}` → `FlatPatternResponse` of the live function; STL inline (`cad/inline/*`), STEP through `CadRouter` to the Container or the unfold backend (`/flat-pattern`); `file_url` host must be in `CAD_INPUT_HOSTS` |
| 7 | `fix-article-links` (PARTIAL) | finish | `functions/content.ts` | STAFF | `{translation_id}` → `content/fix-links.ts` for that article group → `{links_fixed, articles_updated}`; `{fix_all: true}` → full pass |
| 8 | `fix-broken-tables` (OBSOLETE) | drop | 404 | — | one-off |
| 9 | `generate-daily-article` (PARTIAL) | finish | `functions/content.ts` | STAFF | `POST {}` (or `{title_id}`) → runs `content/generate-en.ts` synchronously for the next queue job or unprocessed title → `{success: true, title, article_id}` or `{message: "No unprocessed titles found", scheduled_silo}`; an English slug already used by any English article → 502 `{"error":"An English article with this slug already exists (slug_conflict)"}`, checked before the model call and again through the insert's unique key; the run closes failed with `slug_conflict`, the claimed queue job is released through `mark_queue_job_failed`, the title stays unprocessed and the existing article is never taken over (BA7-33, DV7-40) |
| 10 | `generate-manufacturing-pdf` (PARTIAL) | finish | `functions/cad.ts` + `src/cad/pdf-builder.ts` (port of the edge function's pdf-lib layout) | STAFF, partner | `{file_url, file_name, part_info}` → `{pdf_base64, content_type, file_name, analysis: {…}}`; any failure is a non-2xx (the client falls back to its own PDF) |
| 11 | `generate-sitemap` (PARTIAL) | finish | `functions/content.ts` | STAFF | `GET ?type=complete` → builds `sitemap-complete.xml` with `content/sitemap-xml.ts`, writes R2 `sitemaps/sitemap-complete.xml`, upserts `gsc_monitored_urls` → `{storage: {uploaded: [{success: true, publicUrl: "${SITE_ORIGIN}/storage/v1/object/public/sitemaps/sitemap-complete.xml"}]}, stats: {urls, languages, articles}}` |
| 12–15 | `gsc-index-url`, `gsc-inspect-url`, `gsc-performance`, `gsc-sitemap-sync` (OBSOLETE, live-only copies) | drop | 404 | — | `/api/gsc` covers the actions; no caller in the repository |
| 16 | `hn-collector` (PARTIAL) | finish | `functions/collectors.ts` | STAFF | `GET` → enqueues one `hn-scan` (`queues/scrapes-p5.ts`) → `{success: true, queued: 1}` |
| 17 | `leads-api` (PARTIAL) | finish | `functions/leads.ts` | STAFF | every route of `supabase/functions/leads-api/index.ts` (list, get, `PATCH /leads/<id>`, delete, keywords, subreddits, `/stats?days_back=`), `/collect?source=all\|reddit\|hn` enqueues the scans → same JSON; responses of the deployed v7 source |
| 18 | `post-to-social-media` (NOT_PORTED) | port | `functions/social.ts` | STAFF | `{article_id, platforms, custom_text?}` → `{posted_to: [], errors: []}` as live; Gemini through AI Gateway (`content/gemini-chain.ts`); Facebook and LinkedIn tokens from ops secrets; a missing secret → that platform in `errors` |
| 19 | `process-article-queue` (PORTED) | drop | 404 | — | cron only |
| 20 | `process-followups` (PORTED, off) | drop | 404 | — | `marketing/followups.ts` |
| 21 | `process-warmup` (PORTED, off) | drop | 404 | — | `marketing/warmup.ts` |
| 22 | `reddit-collector` (PARTIAL) | finish | `functions/collectors.ts` | STAFF (F7-24) | `GET ?subreddit=<name>` → one synchronous scan of that subreddit with `collectors/reddit.ts` (30 s source timeout) → `{totalNewLeads}` or `{error}` |
| 23 | `send-campaign` (PORTED) | route | `functions/campaign.ts`: a one-route `Hono<OpsHono>` app whose middleware sets `c.var.call` to an `OpsCall` (`v: 1`, a new `requestId`, `endpoint` and `action` of the marketing send-campaign route, `functionUrl` = the request path, `principal` = `{class: 'ADMIN' if the user has role admin else 'STAFF', uid, email, roles}` from the function principal) and then calls `handleSendCampaign` of `routes/marketing-send.ts:180` unchanged (that file stays frozen, §7) | STAFF | `{campaign_id}` → the same answers as `/api/marketing?action=send-campaign`, including 202 `{queued, run_id}` (so `src/utils/campaignSend.ts` and its test are unchanged) |
| 24–27 | `send-confirmation-email`, `send-internal-rfq-notification-email`, `send-notification-email`, `send-rfq-confirmation-email` (OBSOLETE) | drop | 404 | — | `/api/emails` |
| 28 | `send-user-email` (NOT_PORTED) | port | `functions/send-user-email.ts` | STAFF | `{to, subject, content}` → Resend (`from` = `AUTH_MAIL_FROM`, `reply_to` = the caller's e-mail, HTML body) and an `user_emails` row (`folder 'sent'`, `user_id` = caller) → 200 `{success: true}`; validation 400 `{error}`; `to` is exactly one RFC 5322 mailbox (a plain address or a display name followed by `<address>`, at most 512 characters; the address at most 254) and is passed to Resend and stored as `recipient` in that form, else 400 `{"error":"Invalid recipient address"}`; `content` at most 1,900,000 UTF-8 bytes and the body at most 4 MiB, else 413 `{"error":"Request body too large"}` and nothing is sent (BA7-33, DV7-40) |
| 29 | `telegram-leads-bot` (NOT_PORTED) | port | `functions/telegram.ts` (F7-25) | Telegram secret header and chat id | lead commands and status callbacks of the live function; approval callbacks call the decision logic of `routes/agent.ts` in-process (no relay); `GET ?action=digest` → STAFF |
| 30 | `telegram-tenders-bot` (NOT_PORTED) | port | same handler | same | tender commands (`/tenders`, `/high_tenders`, `/tender_stats`, `/tender_digest`, `/tender_<id>`, `/interested_`, `/dismiss_`, `/bidding_`) |
| 31 | `tender-collector` (PORTED) | drop | 404 | — | `cron/run-schedule.ts` + `collectors/tenders.ts` |
| 32 | `translate-article` (PARTIAL) | finish | `functions/content.ts` | STAFF | `{article_id, target_languages: [l]}` (one language) → synchronous translation → `{success, details: {<l>: {success, error?}}, gemini_overloaded}` (`error: 'GEMINI_OVERLOADED'` kept); `{article_id}` alone → every missing language, 3 at a time, 240 s budget; languages not done are enqueued on `translations` → `{success: true, translations: <done>, total_languages: <n>, queued: <n queued>, indexing: {indexnow: <bool>}}` |
| 33 | `update-partner-password` (NOT_PORTED) | port | `functions/partner-auth.ts` | STAFF | `{partnerId, newPassword}` → 200 `{success: true, message}`; errors as #5; 404 `{error: "Auth user not found for this partner"}` when no user has the partner row's e-mail **or** that user is not partner-only (`isPartnerOnlyUser`, §4.9.5: roles a non-empty subset of `partner_seller`, `supplier` and no tenant role), so no staff, admin or customer account can be reset through a partner row; `callerSessionLive` then `setPartnerPasswordAsCaller` (revokes every session of the partner; the batch applies only while the caller's session is live and the target is still partner-only when it runs: a caller session that is not live → 401, a target that is no longer partner-only → the 404 above, nothing written either way; §4.9.5) |
| 34 | `xometry-review` (NOT_PORTED) | port | `functions/xometry-review.ts` | ADMIN_FN | `{action: 'pending'}` → offers; `{action: 'submit', code, price, leadtime, accept_review_row}`; `{action: 'skip', code}`; the claim `ready → submitting` is one `UPDATE xometry_offers SET status = 'submitting' … WHERE code = ? AND status IN (…) RETURNING …`; errors `{detail}` with the live statuses; secrets of §4.17 |

The live-only deployed functions without repository source (names in Appendix P) are dropped: no caller in the repository; Resend events reach `/api/marketing?action=webhook` (checked at OW7-17); they disappear with the project.

```ts
// ===== functions/registry.ts (WP7-8a) =====
export interface FnContext { env: DataPlaneEnv; ctx: ExecutionContext; principal: DataPrincipal; auth: AuthContext | null; engine: DataEngine }
export type FnHandler = (request: Request, rest: string, fc: FnContext) => Promise<Response>;
export const FUNCTIONS: Readonly<Record<string, FnHandler>>;          // the 17 routed names of the table above (17 dropped names answer 404)
```

### 4.12 Realtime stub (`workers/shared/src/data/realtime-stub.ts`, WP7-7; D7-13, F7-2)

`GET /realtime/v1/websocket` with `Upgrade: websocket` (any query) → `WebSocketPair`, 101. Frames are JSON arrays `[join_ref, ref, topic, event, payload]`: `phx_join` → `[join_ref, ref, topic, "phx_reply", {"status":"ok","response":{}}]` (the client reports `SUBSCRIBED`, wire §6.3); `heartbeat` on topic `phoenix` → `[null, ref, "phoenix", "phx_reply", {"status":"ok","response":{}}]`; `phx_leave` → ok reply, then nothing; `access_token` and unknown events → ignored; unparsable frames → close 1003. No `postgres_changes` event is ever sent. Without `Upgrade` → 426 `{"message":"Upgrade Required"}`. The socket is closed by the server after 2 h.

### 4.13 In-process data access per caller (D7-5, F7-3…F7-5)

```ts
// ===== workers/shared/src/data/inprocess.ts (WP7-7) =====
export const INTERNAL_DATA_ORIGIN: 'https://data.microns.internal';
export const LEGACY_DATA_ORIGINS: readonly string[];
export type InProcessHandler = (request: Request, o: { service: boolean }) => Promise<Response>;
export interface InterceptorOptions { handler: InProcessHandler; serviceKey(): string | undefined; force?: boolean }
export function isServiceRequest(headers: Headers, serviceKey: string | undefined): boolean;   // F7-5: key ≥ 32 chars, constant-time apikey match, no other bearer
export function installDataInterceptor(o: InterceptorOptions): void;      // idempotent; active only when navigator.userAgent === 'Cloudflare-Workers' or force
export function uninstallDataInterceptor(): void;                          // tests
export function createDataFetch(o: InterceptorOptions, fallback?: typeof fetch): typeof fetch;   // explicit seam, no global patch
export function isDataOrigin(url: string): boolean;
// ===== workers/ops/src/data-plane/inprocess.ts, workers/site/src/data/inprocess.ts, workers/mail/src/index.ts =====
export function installOpsData(): void;   // module scope in ops/src/index.ts; env read lazily through `import { env } from 'cloudflare:workers'` (aliased in ops T1)
export function createOpsDataFetch(env: DataPlaneEnv, fallback?: typeof fetch): typeof fetch;
export function installSiteData(env: SiteDataEnv): void;   // per request, first statement of the site fetch(); keeps the latest env
export function installMailData(env: MailEnv): void;       // per message, first statement of email()
// ===== workers/shared/src/data/service-only.ts (WP7-7) =====
export function createServiceOnlyHandler(o: { driver: SqlDriver }): InProcessHandler;
// /rest/v1 only, principal 'service' when o.service is true, else 401 PGRST301 "service key required";
// imports engine.ts and rest.ts only: never principal.ts, session-token.ts or jose (mail bundle stays dependency-free, G7-h)
```

The interceptor replaces `globalThis.fetch` with a wrapper: a URL whose origin is the in-process origin or a legacy origin is re-addressed to the same path and handed to the Worker's handler with `service = isServiceRequest(headers, serviceKey())` (F7-5); every other URL goes to the original `fetch`. Per Worker the handler serves:

| Worker | In-process handler |
|---|---|
| ops | the whole data-plane app (§2.1), the service principal allowed |
| site | `/rest/v1` with the engine on the site's `DB` for the service and anonymous principals and, when `AUTH_JWT_SECRET` is bound, for user bearers (local verification, §4.9.6); a user-bearer `/rest/v1` request without the secret, and every `/auth/v1/*` request, is forwarded unchanged (minus the service marking) to `env.OPS.fetch` on the public plane, so the site gate's remote `GET /auth/v1/user` and `userRest` keep working when the site secret is missing (F7-14); `GET/HEAD /storage/v1/object/public/*` from `STORAGE_FILES`; everything else 404 |
| mail | `createServiceOnlyHandler` (§ above): `/rest/v1` as the service principal only |

| Caller | Today | Phase 7 | Principal | Why this variant |
|---|---|---|---|---|
| ops `Db` port (`ports/index.ts:316`, `entrypoints/mail-ingest.ts:70`, `scrapers/route.ts:50`, the three Durable Objects) | `PostgrestDb` | `dbFromEnv(env)` → `D1Db` over `createEngine({driver: d1Driver(env.DB)})`; `PostgrestDb` when `DB` is not bound | service | One engine, no HTTP layer; T1 suites inject `MemoryDb` and stay unchanged; a contract test runs the same cases against `MemoryDb` and `D1Db` |
| ops MCP tools (`mcp/context.ts`) | supabase-js with `global.fetch` | the same client with `global.fetch = createOpsDataFetch(env)` | service (in-process key) | Explicit as D7-5 states; MCP tests use their own fetch seam |
| ops shimmed `api/*.js`, `api/_lib/*`, `lib/inventory/*` | supabase-js created at module scope from `process.env` | unchanged; `process.env.SUPABASE_URL` is the in-process origin and the service key is the in-process key (F7-4); the interceptor answers (`auth.getUser` of `api/_lib/admin-auth.js` reaches the in-process `/auth/v1/user`) | service; user for `getUser` | The files are frozen (G7-2); interception keeps them byte-identical |
| ops `restRequest` users (`routes/google-auth.ts`, `routes/marketing-webhook.ts`) and `ports/p5.ts` sitemap upload | `fetch` to `SUPABASE_URL` | unchanged code; interceptor | service | Their tests inject `fetchImpl` and stay as written |
| site gate lookups (`auth/db.ts` `serviceRest`/`userRest`), track (`api/marketing.js` via the shim) | `restRequest` / supabase-js | unchanged code; interceptor; user calls resolve the caller's access token (§4.5), locally or through ops | service / user | Gate tests use their fake upstream and stay as written |
| site JWT check (`auth/supabase-jwt.ts`) | remote `/auth/v1/user` | local mode (§4.9.6) when `AUTH_JWT_SECRET` and `DB` are bound; otherwise the unchanged remote path, answered by ops in-process | — | D7-9, F7-14 |
| site SEO handler (`seo/handler.ts`, `seo/supabase.ts`) | global `fetch` to `env.SUPABASE_URL` with the anon key | unchanged; interceptor | anon (F7-18) | The 51 offline cases pass `fetch` explicitly and stay byte-identical; the replay test (§5.6) proves the D1 answers |
| site sitemap (`sitemap.ts` → `api/sitemap.js`, hard-coded legacy origin) | REST and public Storage | unchanged; interceptor covers the legacy origin; objects from R2 | anon / public | `sitemap.ts`, `api/sitemap.js` and their tests unchanged (F7-27) |
| mail Worker (`workers/mail/src/db.ts`) | raw `fetch` with the service key | unchanged; interceptor with the service-only handler (`deps.fetch` stays the test seam) | service | Mail tests unchanged; no npm package enters the mail bundle |

```ts
// ===== workers/ops/src/db/d1.ts (WP7-7) =====
export class D1Db implements Db {                 // service principal; same contract as PostgrestDb (postgrest.ts:1-12)
  constructor(engine: DataEngine);                // Filter -> Condition; 'ilike' matched literally (escapeLike), a value with '*' answers no rows;
}                                                 // returning true -> '*', a string -> that select list; DataError -> DbError(status, code)
// ===== workers/ops/src/db/factory.ts (WP7-7) =====
export function dbFromEnv(env: { DB?: D1Database; SUPABASE_URL: string; SUPABASE_SERVICE_ROLE_KEY: string }, fetchImpl?: typeof fetch): Db;
// DB bound -> new D1Db(createEngine({ driver: d1Driver(env.DB) })); otherwise new PostgrestDb({ url, serviceRoleKey, fetch })
```

### 4.14 Site routing and CORS (WP7-7)

```ts
// ===== workers/site/src/data/route.ts =====
export function isDataPlanePath(pathname: string): boolean;   // the five prefixes of §4.1 only
export function isT2DataPath(url: URL, env: SiteDataEnv): boolean;   // '/__t2/' under the T2 runtime guard (T2_DATA_ADMIN = '1' and t2SeamsAllowed, §5.5); DV7-44
// router step 3b: if (isDataPlanePath(url.pathname) || isT2DataPath(url, env)) return await handleDataPlane(request, env, ctx);
// without the guard '/__t2/*' continues to SEO and the assets as before Phase 7
export function handleDataPlane(request: Request, env: SiteDataEnv, ctx: ExecutionContext): Promise<Response>;
// realtime → realtime stub; everything else → env.OPS.fetch(request)  (no body buffering, no /api gates, no forward flag)
// ===== workers/ops/src/data-plane/app.ts =====
export function handleDataPlane(request: Request, env: DataPlaneEnv, ctx: ExecutionContext, o?: { service: boolean }): Promise<Response>;
// ===== workers/shared/src/data/errors.ts (WP7-2) =====
export function surfaceUnavailable(pathname: string): Response;   // the 503 body of the surface the path belongs to (below)
```

Step 3b runs on every host the site serves (www, tenant subdomains, the preview host). Responses pass `finalise()` (preview `X-Robots-Tag` and HSTS as for every path; `finalise()` adds CORS only on `/api/*`), except 101 responses (§3.3 row 3).

Failure answers: the site's `handleDataPlane` catches everything itself (a throw of `env.OPS.fetch`, a binding failure, an exceeded limit) and never lets the router's outer catch answer 500 `text/plain`; the ops `handleDataPlane` has the same top-level catch. Both log one line (`data <surface> - - 503 <ms>`, G7-8) and answer `surfaceUnavailable(pathname)` with status 503: `/auth/v1` → `{"code":"unexpected_failure","error_code":"unexpected_failure","msg":"Temporary failure, please retry","message":"Temporary failure, please retry"}` (auth-js keeps the session on 502/503/504, wire §2.1); `/rest/v1` → `{"code":"PGRST000","details":null,"hint":null,"message":"Database temporarily unavailable"}`; `/storage/v1` → `{"statusCode":"503","error":"Unavailable","message":"Temporarily unavailable"}`; `/functions/v1` → `{"error":"Temporarily unavailable"}`; `/realtime/v1` → 503 with no body. Every surface also answers 503 (never 500) for its own unexpected errors. CORS lives in `data-plane/cors.ts`: when the `Origin` matches var `DATA_CORS_ORIGINS` (comma list; `*` matches one DNS label), the response gets `Access-Control-Allow-Origin: <origin>`, `Vary: Origin`, `Access-Control-Expose-Headers: content-range, x-supabase-api-version, x-total-count, link, content-profile`; `OPTIONS` with a matching origin → 204 with `Access-Control-Allow-Methods: GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS`, `Access-Control-Allow-Headers: authorization, apikey, x-client-info, content-type, prefer, accept, accept-profile, content-profile, x-supabase-api-version, x-upsert, cache-control, x-metadata, x-region, range`, `Access-Control-Max-Age: 600`; a non-matching origin gets no CORS headers (`OPTIONS` → 204 without them). A preflight is an `OPTIONS` request that carries both `Origin` and `Access-Control-Request-Method`; any other `OPTIONS` goes to the surface (PostgREST answers 405 `PGRST117`, §4.4.1) (DV7-39). CORS headers are also set on the 503 answers. Default value: `http://localhost:19001,http://localhost:8080,http://localhost:4173` (build-time prerender, Vite dev, Vite preview). No production origin needs CORS: every browser data and function call is same-origin (F7-32).

### 4.15 Frontend (WP7-10; D7-4, D7-13, F7-7)

#### 4.15.1 `src/integrations/supabase/data-url.ts`

```ts
export const PUBLIC_ANON_KEY = 'microns-public-anon-key';
export interface DataEnv { VITE_SUPABASE_URL?: string; VITE_SUPABASE_ANON_KEY?: string; VITE_DATA_SAME_ORIGIN?: string; VITE_DATA_PREVIEW_HOSTS?: string }
export interface Loc { protocol: string; hostname: string; origin: string }
export function isDataHost(hostname: string, previewHosts: readonly string[]): boolean;   // micronshub.eu, one-label *.micronshub.eu, listed preview hosts
export function resolveDataUrl(env: DataEnv, loc: Loc | undefined): string;               // same origin when VITE_DATA_SAME_ORIGIN === '1', loc https and isDataHost; else VITE_SUPABASE_URL; throws when neither
export function resolveAnonKey(env: DataEnv, sameOrigin: boolean): string;                // sameOrigin → VITE_SUPABASE_ANON_KEY || PUBLIC_ANON_KEY; else VITE_SUPABASE_ANON_KEY (throws when missing, as today)
export function dataBaseUrl(): string;   // resolveDataUrl(import.meta.env, typeof window === 'undefined' ? undefined : window.location), evaluated per call (F7-32)
```

`client.ts` keeps `createClient<Database>(url, key)` with no options (D7-2) and the `supabase` export, with `url = dataBaseUrl()`; the storage key follows the host (`sb-www-auth-token`, `sb-<tenant>-auth-token`, …), so every user signs in once (accepted, D7-4). `dataBaseUrl()` is lazy (no work at import), so the frontend test config, which aliases `client.ts` to a mock (`tests/frontend-api/vitest.config.mjs`), can import the pages unchanged.

Function and storage URLs built in pages (F7-32): the twelve direct calls of `frontend-calls.json` `direct_fetches` D01, D05–D15 plus the sitemap fallback URL use `dataBaseUrl()` in place of `import.meta.env.VITE_SUPABASE_URL` (§3.3 rows 14, 14b). The relative calls of `src/utils/partnerAuthUtils.ts:26, :59` are unchanged. After this change no non-comment line under `src/` other than `data-url.ts` reads `import.meta.env.VITE_SUPABASE_URL` (asserted by `tests/frontend-api/function-urls.test.ts`). The other direct-fetch entries: D02, D03 (relative partner calls) unchanged and served by the router; D04 (`PartnerManagement.tsx:61`, a constant for a dropped function) unchanged, answered 404; D16 (BlogList sitemap fallback) and D17 (TenderMonitorPage, an unused variable) use `dataBaseUrl()`; D18 (help text in `LeadMonitorPage.tsx:734`) and D20 (a comment) unchanged, they are not requests; D19 (`index.html` preconnect) removed by WP7-13 after C7.

#### 4.15.2 Pages

| File | Change |
|---|---|
| `src/pages/dashboard/EmailInbox.tsx` | Keeps its channel; adds a 30 s `setInterval` that refetches the current folder while `document.visibilityState === 'visible'`, cleared on unmount and on folder or user change |
| `src/pages/dashboard/LeadMonitorPage.tsx` | Line 83 becomes `const supabaseUrl = dataBaseUrl();`; the `reddit-collector` fetch (`:241`) sends `headers: await leadsApiHeaders()` like the three `leads-api` calls (F7-24); the three pinned `leads-api` call sites are untouched, so `tests/frontend-api/leads-api-callers.test.ts` matches as written |
| `SettingsPage.tsx`, `AutoBlogDashboard.tsx`, `BlogEditor.tsx`, `BlogList.tsx`, `TenderMonitorPage.tsx`, `SocialPostDialog.tsx` | `import.meta.env.VITE_SUPABASE_URL` → `dataBaseUrl()` at the lines of §3.3 row 14b; nothing else |

#### 4.15.3 Build workflows

`cf-preview.yml`: build env `VITE_DATA_SAME_ORIGIN: '1'`, `VITE_DATA_PREVIEW_HOSTS: ${{ vars.DATA_PREVIEW_HOSTS }}`. `cf-site-production.yml`: `VITE_DATA_SAME_ORIGIN: ${{ vars.DATA_CUTOVER == 'done' && '1' || '' }}`; a new guard fails the upload when `vars.SUPABASE_PAUSED == 'true'` and the `VITE_SUPABASE_URL` secret contains `.supabase.co` (a build after the pause must prerender from `https://www.micronshub.eu`, F7-17); the job summary prints the uploaded version id (the rollback target of §9.4 row 2). `.env.example` documents the two variables. Vercel's settings are not touched.

### 4.16 Cron (D7-12)

No new cron expression and no code change in `cron/schedule.ts` or `cron/run-schedule.ts`: the schedule table already covers the ten pg_cron jobs (jobs 23, 24, 29 → `reddit-t1…t3`; 25 → `hn`; 28 → `tenders`; 17, 15, 22, 21, 19 → `content-daily` with steps generate, translate, fix_links, sitemap), and the Xometry GitHub Action is replaced by `xometry`. They read and write D1 through `D1Db` and the interceptor. The per-job flags are seeded ON (§4.3.5) and are the kill-switches (`scripts/phase7/flags.mjs`, F7-16). The Phase 5 7-day parity windows, the step-by-step switch-over S1–S8 and its SQL are dropped (DV7-9). The pg_cron jobs are deactivated at the start of the final copy (F7-31, OW7-13) and stop for good with the Supabase pause; the Cloudflare jobs go on after the pause (OW7-17), so the two never run at the same time.

### 4.17 Configuration (WP7-12; names only, never values)

| Worker | Change |
|---|---|
| `microns-site` (top level and `env.production`, identical) | `d1_databases: [{binding: "DB", database_name: "microns-db", database_id: "<D1_ID_MICRONS_DB>"}]`; `r2_buckets` += `{binding: "STORAGE_FILES", bucket_name: "microns-storage", jurisdiction: "eu"}`; var `SUPABASE_URL` = `https://data.microns.internal`; `secrets.required` unchanged (values change: §9.3 OW7-3); optional secret `AUTH_JWT_SECRET` (F7-14) |
| `microns-ops` | `d1_databases` as above with `"migrations_dir": "migrations"`; `r2_buckets` += `STORAGE_FILES`; `ratelimits` += `AUTH_RATE_LIMIT_EMAIL` (`2005`, 5/60 s), `AUTH_RATE_LIMIT_IP` (`2006`, 30/60 s), `DATA_RATE_LIMIT_PUBLIC` (`2007`, 10/60 s; anonymous `create_public_rfq` only, keyed by IP, F7-12); vars `SUPABASE_URL` = `https://data.microns.internal`, `AUTH_MAIL_FROM` = `Microns Hub <info@micronshub.eu>`, `AUTH_REDIRECT_HOSTS` = `www.micronshub.eu` (the owner appends the preview host; tenant hosts are checked in D1, §4.9.3), `DATA_CORS_ORIGINS` (§4.14 default); `secrets.required` unchanged; optional secrets `AUTH_JWT_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `FACEBOOK_PAGE_ID`, `FACEBOOK_ACCESS_TOKEN`, `LINKEDIN_ORG_ID`, `LINKEDIN_ACCESS_TOKEN`, `XOMETRY_REVIEW_API_URL`, `XOMETRY_REVIEW_API_TOKEN`, `XOMETRY_PARTNER_AUTH_TOKEN`, `XOMETRY_PARTNER_COOKIE`, `XOMETRY_COUNTEROFFER_MUTATION`, `XOMETRY_COUNTEROFFER_OPERATION_NAME`; dependency `bcryptjs` 3.0.3 |
| `microns-mail` | `d1_databases` (`DB`); var `SUPABASE_URL` = `https://data.microns.internal`; `secrets.required` unchanged; the in-process key `SUPABASE_SERVICE_ROLE_KEY` must be ≥ 32 characters on every Worker (F7-5; OW7-3 generates 64 hex) |
| All | `.dev.vars.example`: `AUTH_JWT_SECRET=dummy-not-a-secret`; the T2-only vars never in a committed config (G7-9) |
| Env types | `DataPlaneEnv extends OpsEnv` (`workers/ops/src/data-plane/env.ts`), `SiteDataEnv extends Env` (`workers/site/src/data/env.ts`), `MailEnv` += `DB?`; no field is added to `OpsEnv` or the site `Env` (the pinned field-count test stays as written) |

Deploy order (unchanged rule): `microns-ops` first, then `microns-mail` and `microns-site`. Every new credential goes onto the P0-2 consumer checklist on the day it is created.

### 4.18 Data move (`scripts/phase7/`, WP7-9; D7-14)

Common rules (every tool): Node ≥ 22.18; `scripts/phase7/package.json` pins `pg` 8.23.1 exactly (its only dependency; lockfile committed); credentials come only from environment variables, never from arguments (a tool exits 2 when an argument contains `postgres://`, `postgresql://`, `password=`, `sslkey`, or a JWT- or key-shaped value of 32+ base64url characters, or when `--dsn`/`--key`/`--token` is given); output is counts, table names, checksum verdicts and timings only; every child process (`wrangler`) runs with `stdio: ['ignore', 'pipe', 'pipe']`, its output is parsed in memory and never echoed: a failure prints only the SQLite error class (`UNIQUE`, `FOREIGN KEY`, `CHECK`, `NOT NULL`, `TOO BIG`, `OTHER`), the table name and the file number; output directories are refused inside the git worktree, created with mode 0700, files 0600.

| Command (from `scripts/phase7`, after `npm ci`) | Contract |
|---|---|
| `node export.mjs --out <dir>` with `P7_SOURCE_DSN`, `P7_SOURCE_CA` | Connection: `pg` with TLS `rejectUnauthorized: true` and `ca` = the file `P7_SOURCE_CA` (the project's CA certificate, downloaded from the Supabase dashboard; never `rejectUnauthorized: false`); refuses a DSN on port 6543 (transaction pooler: session settings and one snapshot do not hold there); the session pooler (port 5432) or the direct host are accepted. **One snapshot for everything:** `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL TIME ZONE 'UTC'; SET LOCAL statement_timeout = '120s';` then every read below, then `COMMIT`. Pre-flight inside that transaction, refusing with counts only: (a) for every unique key that `additions.json` adds to a live table (today only `marketing_campaign_recipients (campaign_id, subscriber_id, sequence_number)`), the number of duplicate groups and of NULLs in its columns must be 0; (b) the catalog (tables, columns, types, nullability, defaults, PK/UNIQUE/FK/CHECK) must equal the committed `scripts/phase7/schema/live-structure.json` (stripped the same way as `snapshot.mjs`); a difference prints the table and column names and exits 3. Reads: per live table `SELECT to_jsonb(t) FROM <t> t ORDER BY <created_at, if the table has it> <pk columns, text ones with COLLATE "C">` → `<dir>/tables/<t>.jsonl` (rows in insertion order, so the SQLite rowid order of the import follows it, §4.4.2); `auth.users` (`id, email, encrypted_password, email_confirmed_at, confirmed_at, last_sign_in_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at`) → `<dir>/auth/users.jsonl`; `storage.objects` (bucket, name, size, mimetype, updated_at) → `<dir>/storage/manifest.json`; `<dir>/export-manifest.json` with per-table counts and checksums (rule below) |
| `node transform.mjs --in <dir>` | Decodes every row with the generated schema and `codec.ts` (loaded by Node type stripping); an exported key that has no column in the schema fails the transform (table and key name printed); canonicalises timestamps; rounds `numeric(p,s)` (§4.3.3); rewrites `https://cfjrtmtaitwzggzpkhxi.supabase.co/storage/v1/object/public/` → `${P7_PUBLIC_ORIGIN:-https://www.micronshub.eu}/storage/v1/object/public/` in text and JSON values (counts per table and column), counts any other remaining occurrence of the project host (reported, not changed). **One-off linking (F7-11 b):** a `customers` row with `user_id` NULL whose `lower(email)` equals the e-mail of an exported auth user that is not a `production_partners` e-mail gets that user's id (the one-time counterpart of the sign-up link for accounts that exist before the move); prints `customers linked <n>` (the owner reviews the count, Appendix P). Writes `<dir>/sql/0000_reset.sql` (`PRAGMA defer_foreign_keys = true;` then `DELETE FROM` every live table, every agent-layer table and every auth table in reverse FK order; `feature_flags`, `impressum_settings`, `_sequences` and `_p7_state` are never emptied) and `<dir>/sql/NNNN_<table>.sql` in FK order (`auth_users` first), each starting with `PRAGMA defer_foreign_keys = true;`, rows in the export order, one `INSERT` per row, every statement < 90 KB; a **text** value too long for one statement is inserted with its first part and completed by `UPDATE … SET c = c \|\| '<part>'` statements; a json or array value too long for one statement fails the transform with table, column and size (its `json_valid` CHECK would refuse a partial value); files ≤ 2 MB; `<dir>/expected.json` (counts and checksums of the transformed rows) |
| `node import.mjs --in <dir> --database microns-db --remote [--yes] [--after-cutover]` | Runs `npx wrangler d1 execute microns-db --remote --file <f> --yes` (wrangler of `workers/ops`) for `0000_reset.sql` then every table file in order; stops at the first failure (the full reload is re-run from the start); refuses when `_p7_state` holds `cutover_at` unless `--after-cutover` (logged); `--local --persist-to <p>` for tests and T2 |
| `node verify.mjs --in <dir> --database microns-db --remote` | Per table: `SELECT count(*)` and all rows (pages of 500 through `wrangler d1 execute --json`, output kept in memory), decoded with the same codecs, checksum as below; compares with `expected.json`; prints `table count ok\|MISMATCH`, and a `kept rows not in the export` line for kept rows outside the export (BA7-13). Then three counts of the RFQ file-key rule (`FPATH`, §4.6.1), each `ok` at 0 and `MISMATCH` otherwise (BA7-39): `rfqs sharing their rfq_number <n>`, `rfqs whose rfq_number is another RFQ's id <n>` and `rfq_files under a number or id that is not its RFQ's alone <n>` (rows stored under their RFQ's number while it is shared or another RFQ's id, and rows stored under their RFQ's id while another RFQ carries that id as its number). The counts follow `FPATH`, which uses a number as a key prefix only when it is not empty and holds no `/`: the shared count and the number branch of the file count leave out `''` and numbers holding `/`; the id count needs no such condition (such a number is never an RFQ's id). Exit 1 on any mismatch. Runbook rule: the three counts must be 0; otherwise the RFQs they report are renumbered with service writes before the site reads the database, and verify runs again (in which only the `rfqs` checksum then differs) |
| `node storage-copy.mjs --in <dir> --remote` with `P7_STORAGE_URL`, `P7_STORAGE_KEY` | For every object of the manifest: download through `GET <P7_STORAGE_URL>/storage/v1/object/authenticated/<bucket>/<name>` with the key, SHA-256, `npx wrangler r2 object put microns-storage/<bucket>/<name> --file … --content-type … --remote --jurisdiction eu`, read back and compare; prints `bucket objects bytes ok` per bucket (never object names). Key rule (BA7-16, BA7-32): the R2 key follows the storage surface's key rule (empty segments dropped; a `.` or `..` segment, a backslash, a control character, an empty name or a key over 1,024 bytes refused), and a name wrangler cannot send unchanged is refused too: a `?`, `#` or `%`, a key that ends in a space (wrangler puts the key into the request URL unencoded), and U+2028 or U+2029 (wrangler cuts the key there). Refused names and names that give the same key are counted and not copied, and the tool exits 1, so `run.mjs final` stops before the cutover marker. Spaces inside a name and non-ASCII characters other than U+2028 and U+2029 are copied (the R2 API is taken to decode a path escape once and keep `+`); with `--local`, a name with a space or a non-ASCII character fails its read-back, because local wrangler stores the percent-encoded path |
| `node flags.mjs off\|on --database microns-db --remote` | `UPDATE feature_flags SET enabled = 0\|1 WHERE key IN (<the six per-job flags>)`, through the H-flags revision rule in SQL (the next `_sequences` value), F7-16 |
| `node diff.mjs --a <dir> --b <dir>` | Compares two exports table by table by primary key: prints `table added <n> changed <n> removed <n>` (row hashes compared, never values); exit 0 when everything is 0, else 4 |
| `node purge-kv.mjs --binding SEO_CACHE --prefix seo:v1: --remote` | Reads the namespace id of the binding from `workers/site/wrangler.jsonc` (`env.production`), lists the keys with that prefix (`wrangler kv key list --namespace-id <id> --prefix … --remote`) and deletes them in bulk; prints the count |
| `node reset-schema.mjs --database microns-db --remote --yes` | Before C7 only (refuses when `_p7_state.cutover_at` exists): drops every table except SQLite and `_cf_*` system tables (`d1_migrations` included), re-applies `wrangler d1 migrations apply microns-db --remote`, then runs `flags.mjs off`; for a non-additive schema fix found during the preview days (F7-33) |
| `node run.mjs rehearsal\|final\|delta --out <dir> [--after-cutover] [--base <dir>]` | `rehearsal` and `final`: export → transform → import → verify → storage copy; `rehearsal` then runs `flags.mjs off`; `final` writes `_p7_state('cutover_at', <now>)` last; `--after-cutover` is passed through to `import.mjs` (a retried C7 after a rollback, §9.4 row 1). `delta --base <final dir>`: export only, then `diff.mjs --a <base> --b <out>` (the check before the pause, OW7-15). Prints only counts, checksum verdicts and timings |

Checksums: canonical line = `JSON.stringify` of the decoded row with keys in schema column order; the lines of a table are sorted by their primary-key values compared as UTF-8 byte strings (never by the order a database returned them, so the source collation `en_US.UTF-8` and SQLite's BINARY order give the same result), then hashed with SHA-256; tables without a PK (none today) sort by the whole line. The auth export never leaves `<dir>`; it holds password hashes and e-mail addresses (personal data) and is part of the owner's final private export (D7-15).

---

## 5. Tests and gate (D7-18; every command runs in this container from the repository root without a Cloudflare account, a production host or a Supabase write)

### 5.1 Tiers

| Tier | Phase 7 use |
|---|---|
| T1 | vitest 5.0.3 in Node per package. D1 = `workers/shared/test/helpers/sqlite-driver.ts` (a `SqlDriver` and a `D1Database` shape over `node:sqlite DatabaseSync`, migrations of `workers/ops/migrations/*.sql` applied per test file, booleans as 1/0, `batch()` in one `BEGIN … COMMIT` with rollback on error, D1 error messages reproduced for UNIQUE, FK, CHECK and NOT NULL so `sqlErrorShape` is tested on both drivers). R2 = the R2 view of `workers/shared/test/helpers/fake-s3.ts`. Rate limits, mailer, clock and uuid faked |
| T2 | `wrangler dev --local` with site, ops (and mail in profile `agents`) on **local D1 and local R2** for every profile (§5.5) |
| T3 | Preview with rehearsal data (OW7-7) and the C7 smoke test (owner, §9) |

### 5.2 Engine (WP7-2; `workers/shared/test/data/engine/**`)

Required cases (each a test that fails without the behaviour): every operator of §4.4.3 on every column kind it accepts (incl. `eq.undefined` on uuid → 22P02, `ilike` with `_` keeps the wildcard meaning, `%term%` over 50 bytes uses `instr`, a 51-byte GLOB → 400, Greek text `ilike` documents ASCII-only folding); `not.` forms; `or=` with the three live strings of FE §2.4 and an unparsable one; `in` with quoted values containing `,()` and 1,000 values (one bound parameter); `cs`/`not.cs` on `text[]` and on `json` with `{a,b}` and `["x"]`; `ov`; order with NULLS defaults and `COLLATE NOCASE`; limit/offset; count exact with `Content-Range` (`0-9/42`, `*/0`, `*/*`); HEAD; single 406 bodies (0 and 2 rows) byte-equal to §4.4.4; select grammar (star, columns, quoted, aliases of embeds, two-level nesting, to-one null, to-many `[]`, ambiguous → 300, unknown → `PGRST200`, refused forms → `PGRST100`); writes (object, array with `columns` and a missing key → NULL, `missing=default`, defaults in JS and in SQLite, upsert merge and ignore with returning, conflict alias of §4.3.6, partial unique index target, unknown column → `PGRST204` naming the column, PATCH/DELETE without filter → `21000`, representation and single after writes, statuses 201/204/200); every error code of §4.4.8 with its status; codecs round-trip every `ColumnKind` (timestamps with offsets, micro- and milliseconds, trailing zeros, dates, times, Postgres array literals, enums); `sqlErrorShape` on both drivers; D1 limits respected by every generated statement (≤ 100 parameters, < 100 KB, ≤ 127 function arguments) over the full schema.

Added by the review (each its own test): `canonicalTimestamp('2026-12-01')` = `2026-12-01T00:00:00+00:00`, `'2026-12-01T10:30'` and `'2026-12-01 10:30+02:00'` accepted, and the filter `due_date=gte.2026-12-01` on a timestamptz column; an insert into `rfqs.due_date` and a PATCH of `orders.start_date` with a date-only value (the `RfqManagement` and `OrderDetailsPage` shapes); `numeric(10,2)` `12.345` → `12.35`, `-12.345` → `-12.35`, `1.005` → `1.01`, `123456789.1` → 400 `22003`; like/ilike escapes: `email=ilike.a\_b@x.eu` matches only the literal `a_b@x.eu`, a 60-byte literal ilike with escaped `_` uses equality (no 400), `email.ilike.<60-byte address with _>` inside `or=()` uses the `length`/`substr` form, a 60-byte pattern with `%` in the middle → 400; `cs` with an object operand (`metadata=cs.{"url":"https://x"}`, nested object, scalar types, an array value) and the 400 cases; `not.cs.["_csv_only"]` and `not.ov.{a}` exclude NULL rows; `cs.{}` on `text[]` is true for non-NULL rows only; a 1,001-row table read without `limit` returns 1,000 rows with `Content-Range: 0-999/*`, `limit=5000` returns 1,000, `count=exact` reports 1,001; an insert with `select=*,material:materials(*)` returns the embedded object and respects the target's SELECT rule; a table of 70 columns read as one `json_object` chain; column guards (insert values, update unchanged, Phase B condition); the M1 keep rule in PATCH and upsert; mask in `RETURNING`.

### 5.3 Policy matrix (WP7-3; `workers/shared/test/data/policy/**`)

The oracle is a hand-written `policy-matrix.expected.json` (table × class × command → `all` | `none` | `own` | `foreign-denied` …) written from §4.6.2, **not** generated from `RULES`. For every browser table and every class (anon, customer, partner, staff, admin, super_admin, tenant_admin) and command (S, I, U, D), seeded rows that the class owns and rows it does not own are read, inserted, updated and deleted through `handleRest`; the result must match the oracle. Also: every server-exposure table answers 42501 to every browser class and every command; the service principal reaches everything; embedded rows follow the target's SELECT rule (an order embedding a foreign customer shows `null`); masks M1 and M2 apply in select, filter, order and `RETURNING`; M2 refuses a write carrying the marker; M1 keeps stored secrets (vectors in Appendix P §P-4, including a replay of the settings page's load-then-save upsert that leaves every protected value unchanged and the Apollo `!!value` check true); column guards: the `MyProjectsPage` duplicate (a `select('*')` rfqs row with `source 'web'` and `inbound_email_id null` spread into an insert) succeeds, `source 'email'` or a non-NULL `inbound_email_id` from a customer → 42501, `'manual'` from staff accepted and from a customer refused, an update that changes `source` → 42501 and the same value accepted; `rfq_files` insert with a `file_path` of another RFQ (by id prefix and by number prefix) refused for a customer and for anon, accepted for staff; a partner PATCH of its order changing `rfq_id`, `customer_id` or `total_amount` → 42501 and the same values accepted (the `OrderDetailsPage` edit shape); a customer PATCH of its own `customers.email` to another address → 42501, to its account address accepted; a customer insert of an `rfqs` row with an `rfq_number`, or a PATCH changing it → 42501; `app_settings.is_secret` 1 → 0 refused; a `customers` upsert that passes the insert rule but fails the update check on an existing row is refused (two guard statements); `ANONORD` and `ANONFILE` accept an RFQ created 29 minutes ago and refuse 31 minutes, a non-approved RFQ, a second order and the 51st file; the guard rolls the whole batch back (no partial insert); `customers` rows with the caller's e-mail but another or no `user_id` are invisible (F7-11).

Added by the build reviews (2026-12-08; every case runs in both variants, the minimal harness and the real `/rest/v1` surface, which read the same `COLUMN_GUARDS` and `UNIQUE_VALUE_RULES`): `KEY_CHANGES` holds 12 update-check cases, each asserting the update check's refusal message under its own key and under a new key; "a customer row handed to another account" is a separate column-guard case (`customers.user_id`, `permission denied for column user_id`); "an RFQ moved to another customer" and "an RFQ moved to another tenant" are a separate test (under its own id the update check refuses the move, under a new id the `rfqs.id` guard refuses it); "a PATCH that gives a row a new key and keeps it inside the caller's rules is accepted" uses a customer's own `customer_profiles` row and a tenant administrator's `tenant_pages` row; "an RFQ keeps its id" (customer, staff, admin and tenant administrator refused with 42501, including an id equal to another RFQ's uuid-shaped number and one update over two rows; a write-back with the same id and a merge upsert by id accepted; an insert with an id accepted; the service principal may change it); "an empty number counts as no number, as NULL" (staff insert and update of `''`, a merge upsert that changes a stored number to `''` and one that keeps `''` are accepted, on several RFQs); "RFQ numbers held by one RFQ" (a taken number from a tenant administrator's API write → 409 `23505`, nothing written); the `FPATH` cases for a shared number and for a number that is another RFQ's id take that number from copied data written by SQL; two `customers` insert candidates: `tadm_linked_self` (a row of the administered tenant linked to the acting account; allowed for tenant_admin, staff, admin, super_admin and service) and `tadm_linked_foreign` (linked to another account; the staff classes and service only).

### 5.4 Conformance with the real client (WP7-11; `workers/ops/test/compat/**`)

`@supabase/supabase-js` 2.101.1 (the root install, the same copy the browser bundles) with `global.fetch` = the ops data-plane app in-process (`handleDataPlane` over the T1 driver, fake R2, fake mailer), `auth: {persistSession: true, storage: <memory>}`:

| Group | Cases |
|---|---|
| PostgREST | `fixtures/call-shapes.json` holds the 343 live calls of `p7/frontend-calls.json`, selected by exactly `!c.dead_code && c.kind !== 'wrapper_definition'` (fields `id`, `file:line`, `kind`, `table`, `operation`, `select`, `filters` with operator and column, `modifiers`, `write`, `auth_role`, `result_shape`; no values). Kinds: `postgrest` 295, `auth` 25, `storage` 8, `functions` 5, `storage_admin` 4, `realtime` 3, `rpc` 2, `client_property` 1. A builder turns each entry into a real supabase-js chain with synthetic values per column kind, signs in as a seeded user of its `auth_role`, runs it and asserts: no error; the `result_shape` (array, object, null); `count` present when asked; writes visible afterwards. The 3 `realtime` entries subscribe through `createClient(…, {realtime: {transport: <in-memory WebSocket bound to the realtime stub>}})` and must reach `SUBSCRIBED`; the `client_property` entry (`supabase.supabaseKey`, `src/utils/partnerAuthUtils.ts:12`) asserts the resolved anon key. A fixture test asserts 343 entries, those per-kind counts, the 52 distinct PostgREST shapes and every live table. Negative pass: every staff-only call run as a customer returns no foreign rows and no write succeeds. **Server shapes:** `fixtures/server-call-shapes.json` lists every supabase-js and `restRequest` call of the server code run in the Workers (SS §B.3, §B.4: `api/*.js`, `api/_lib/*.js`, `lib/inventory/*.js`, `workers/ops/src/mcp/**`, the site gate, `routes/google-auth.ts`, `routes/marketing-webhook.ts`, `workers/mail/src/db.ts`), each run as the service principal (or the user, for `userRest`) through the in-process fetch; includes `insert(…).select('*, material:materials(*)').single()` (`lib/inventory/index.js:222-228`), the 3-embed nesting read (`:206`), `.contains('metadata', {url})` then insert (`api/marketing.js:146-161`: the second click finds the first), `count: 'exact', head: true` (MCP tools). A completeness test greps those directories for `.from('`, `.rpc('` and `restRequest(`/`serviceRest(`/`userRest(` and fails when an occurrence has no entry |
| RPC | `create_public_rfq` anon and signed in (customer branches of §4.7.1: signed-in with own row, signed-in without a row and a free e-mail → new linked row, signed-in whose e-mail belongs to an unlinked or another account's row → `customer_id` NULL; anon with an unlinked row → attached, anon with the e-mail of an account's row → `customer_id` NULL and the account's rows unchanged, anon new e-mail → new unlinked row, no e-mail → NULL), numbering `RFQ-`/`ORD-` per UTC day, parts naming, concurrent calls on one day get distinct numbers, the eleventh anonymous call within 60 s from one IP → 429 `PGRST429` with nothing written), `next_po_number`, `my_rfq_ids`; a service-only RPC as anon → 401. **Quote flow:** an anonymous quote with 20 files and a direct order (the `MultiStepQuoteForm` sequence: RPC, 20 `rfq_files` inserts, one `orders` insert) succeeds and all 22 rows exist |
| Auth | `signUp` (session, hook S1 rows, `user_already_exists`, weak password; S1 (b): sign-up with the e-mail of an unlinked customer row links nothing, the fake mailer receives one link mail, opening the link changes nothing, its button (`POST /auth/v1/verify`, `type=link`) links the row and answers 303 to `<origin>/reset-password#…&type=recovery` (DV7-31: the registrant's earlier access token gets 403 `session_not_found` on `/user`, its refresh token `refresh_token_not_found`, the registration password 400 `invalid_credentials`, and `PUT /user {password}` with the fragment session succeeds), a second press → the page "used" (410); S1 (d): sign-up with the e-mail of another account's row creates no row and links nothing), `signInWithPassword` (a lower-cost and a cost-10 `$2a$` hash generated at run time; rehash to cost 10; wrong password and unknown e-mail give the same error and both call the bcrypt compare once), auto-refresh when `expires_at` is near (fake clock), refresh reuse within 10 s returns the same child and after 10 s revokes the session, `getUser`, `updateUser({password})` incl. `same_password`; after `updateUser({password})` a second session's refresh → `refresh_token_not_found`, its access token on REST → 401, and an older recovery link → the page "used" (410); `updateUser({data})`, `setSession` with a valid and an expired access token, `signOut()` global then a REST call with the old token → 401 at once (same isolate: `invalidate`), `resetPasswordForEmail` from the preview host → link on the preview origin from the fake mailer → its button (`POST /auth/v1/verify`) → 303 fragment parsed by auth-js `detectSessionInUrl` logic → `PASSWORD_RECOVERY`; a used link → the page "used" (410); `redirect_to` on `files.micronshub.eu` or an inactive tenant slug → the mail's link redirects to `${SITE_ORIGIN}/`; rate limit → 429 with "rate limit" in the message; a D1 failure on `/token` → 503 and the session is kept (no `SIGNED_OUT`); the site route with a throwing `OPS` binding on `/auth/v1/token?grant_type=refresh_token` → 503 `unexpected_failure` and the session is kept |
| Storage | `listBuckets`, `createBucket` (known, tenant, unknown), tenant logo `upload` multipart with `upsert`, `getPublicUrl` + GET with the security headers, `list` with `search`, `createSignedUrl` + GET without auth, expired token, `download` with the role rules of §4.10.1 |
| Functions | `functions.invoke('send-campaign')` (202 `{queued, run_id}`), `invoke('xometry-review')` error with `{detail}` read from `error.context`, an unknown name → `FunctionsHttpError` 404, the relative `fetch('/functions/v1/create-partner-auth-user')` of `partnerAuthUtils.ts` through the site route (T2); `update-partner-password` called by a `sales_rep` for a partner row whose e-mail was changed to an admin's address → 404 and the admin's password unchanged |

### 5.5 T2 on local D1 (WP7-11; extension points §3.3 rows 9–10)

| Item | Rule |
|---|---|
| Configs | Every profile: `d1_databases` (`DB`, absolute `migrations_dir`) on site, ops (and mail), `r2_buckets` += `STORAGE_FILES`, `SUPABASE_URL` = the in-process origin, `T2_DATA_STUB_URL` = the stub server, `T2_DATA_ADMIN` = `1`; `wrangler d1 migrations apply microns-db --local --persist-to <tmp>/state` before the Workers start |
| Stub bridge | The T2-only `t2-bridge.ts` makes the interceptor first ask `POST <stub>/__stub/data-override` with method, path and query: a `stubRoute()` registration for a `/rest/v1`, `/auth/v1` or `/storage/v1` path answers as today and the call is recorded in `/__stub/calls` exactly as the stub recorded upstream calls before; without a registration the real engine answers. Earlier T2 tests that register canned answers therefore run unchanged |
| Seeds and reads | `/__stub/seed`, `/__stub/rows/<table>`, `/__stub/postgrest/reset` keep their request and response shapes and proxy to `<site>/__t2/data` (ops `t2-admin.ts`, service principal, only with `T2_DATA_ADMIN = 1`), which also offers `{op: 'mint', uid, email, roles}` (user, roles and a session; returns an access token) and `{op: 'fault', match, mode: 'status500'\|'throw'\|'hang', once}` |
| Tokens | Profiles `api`, `agents`, `jobs` set no `AUTH_JWT_SECRET`: the site gate keeps the remote check, answered through the bridge by the existing `/auth/v1/user` registrations. Profile `data` sets a random `AUTH_JWT_SECRET` per run and tests the production path |
| Profile `data` | `vitest.t2.data.config.ts`, files `workers/ops/test/t2-data/*.data.ts`, 15 cases: sign-in with an imported bcrypt hash; dashboard reads through `/rest/v1` on the site origin (staff sees the rows, a customer none); quote form RPC + anonymous file reference + direct order; an RFQ number is one RFQ's alone (staff giving a second RFQ a number another RFQ carries → 409 `23505` in D1, nothing written); tenant logo upload as the browser sends it (storage-js multipart, the file in the part with the empty name, upsert); tenant logo upload with a raw body and the public GET with the security headers; uploads without a declared length (a storage-js form and a raw body stored byte for byte); a signed URL of an `rfq-files` object without auth and a tampered token refused; partner creation through the relative `/functions/v1/create-partner-auth-user` and sign-in as that partner; a partner password reset through the relative `/functions/v1/update-partner-password` with a minted staff token (200, the old password refused, the new one accepted); Realtime stub join and heartbeat over the site (Node 22 `WebSocket`); `/sitemap-complete.xml` served from R2; an SEO page from D1 rows; a schedule tick with `agent.growth.hn` on runs against D1 with the HN stub; an e-mail through the mail Worker lands in `inbound_emails` |
| Script | `workers/ops/package.json` `test:integration:data` = `T2_PROFILE=data vitest run -c vitest.t2.data.config.ts`; `data` is in the harness's `ALL_PROFILES` (the CLI, global set-up and `startHarness` accept it) and `PROFILES` stays `['api','agents','jobs']`; `generateConfigs({localData})` defaults to false and `startHarness` always passes `localData: true`, so every T2 profile runs on local D1 (DV7-38). The four G7-b profiles run one after another, with no other `workerd` or `wrangler` process running (they are timing-sensitive under load) |
| Runtime guards (G7-9) | `export function t2SeamsAllowed(env: Readonly<Record<string, unknown>>, url: URL): boolean` in `workers/shared/src/data/t2-bridge.ts` (WP7-7), used by every seam: it returns false — and the seam logs `t2 seam refused` once per isolate and behaves as if the T2 var were absent — when any production-only binding is bound (`AI`, `QUOTES_INDEX`, `BROWSER` on ops; the harness removes them, `harness.mjs` header), or when the request URL host is not `127.0.0.1` or `localhost`. Seams: (1) `/__t2/data` (ops `t2-admin.ts`) also needs `T2_DATA_ADMIN = '1'`, otherwise 404; (2) the stub bridge uses `T2_DATA_STUB_URL` only when it parses as `http://127.0.0.1:<port>` or `http://localhost:<port>` (a Worker in production cannot reach either), otherwise it is ignored; (3) the `http://localhost`/`http://127.0.0.1` redirect of §4.9.3 is allowed only when (1)'s conditions hold. T1 tests (`workers/shared/test/data/t2-bridge.test.ts` for `t2SeamsAllowed` and the bridge, WP7-7; `workers/ops/test/data-plane/t2-guards.test.ts` for `/__t2/data`, WP7-11; the redirect case in the WP7-5 auth unit tests) prove each refusal; `check-bundle.mjs` keeps refusing the two var names in production configs |

### 5.6 SEO

The 51 offline parity cases (`workers/site/test/helpers/seo-harness.ts`, fixtures `test/fixtures/seo/**`) run unchanged and stay byte-identical. New `workers/site/test/seo-d1-replay.test.ts` (WP7-11): rows reconstructed from the bodies of `rest.json` (other NOT NULL columns filled with synthetic values) are inserted into the T1 driver; every recorded URL, re-addressed to the in-process origin, is answered by `handleRest` as anon and must equal the recorded body after `JSON.parse` with the recorded status; then every case of `cases.json` runs `createSeoHandler({ fetch: createDataFetch(<site in-process handler>) })` and must produce the HTML, status and headers of the fixture-backed run byte for byte.

### 5.7 Other suites

| Suite | Owner | Content |
|---|---|---|
| Auth unit | WP7-5 | token claims and base64url form; HS256 verification; issuer, audience, expiry; session cache (TTL, revocation seen after expiry of the entry, `invalidate` effective at once, `unavailable` not cached); bcrypt verify and rehash; the unknown-e-mail path calls the compare with the dummy hash; rate-limit keys (`pw:<email>:<ip>`, `mail:<email>`, `ip:<ip>`) and that one IP's failures never limit another IP for the same e-mail; recover answers before the mail is sent (`waitUntil` called; no token row written before the answer); redirect allow-list (www, active tenant label, inactive tenant label, reserved label `files`, extra host, foreign host, `http:`, a port, userinfo trick `https://www.micronshub.eu@evil`, path traversal, localhost only under the T2 guard); recovery link origin = the checked redirect's origin (preview host, www, tenant host) with the issuer fixed; password change and `setPassword` revoke sessions, refresh tokens and unused one-time tokens in one batch; `isPartnerOnlyUser`; link tokens (issue, 24 h expiry, consume, links only unlinked rows of that e-mail); error bodies byte-equal to §4.9.3; `X-Supabase-Api-Version` on every answer; 503 on driver failure for every endpoint |
| Storage unit | WP7-6 | key normalisation (encoded `..`, double slashes, control characters, 1,025-byte key); bucket rules × principal; the `rfq-files` read rule refuses a visible row whose path does not start with its RFQ's id or number; size and type limits; duplicate without upsert; signed-token tampering (other key, other bucket, expired); headers on every object answer (PDF without CSP, everything else with the sandbox CSP) |
| RPC and hooks | WP7-4 | every case of `supabase/tests/agent_layer/vectors/{rpc,flags-sync}.json` against D1; `complete_nesting_session`, `select_stock_for_session`, `get_stock_summary` on synthetic inventories against expected outputs derived from `live-functions.sql`; the article-queue functions; `create_order_from_quote` twice for one RFQ (second call `created = false`, nothing written) while a staff insert of a second order for the same RFQ with the same `from_rfq_number` still succeeds; every hook of §4.8 on insert, update and upsert, also through `D1Db`; H-flags: a `kv_synced_rev`-only update keeps `rev` and `updated_at`, a `description` edit keeps `rev` but resets `kv_seed_pending` and sets `updated_at`, a caller `rev` is ignored, insert forces `created_at`/`updated_at`, a `key` change and a delete (service included) → 403 `42501`; H-upd never touches `feature_flags` |
| Data-move tools | WP7-9 | `node --test scripts/phase7/test/*.test.mjs` on synthetic fixtures (no network): transform of every kind incl. quotes, NUL refusal, Unicode, offsets, date-only timestamps, numeric rounding, long **text** values split into appends and an over-long json value refused, an unknown exported key refused, URL rewrite counts, remaining-host counts, the one-off customer linking (partner e-mails excluded); FK order (auth first, children after parents, self-references); export order `created_at, pk`; reset file; chunk sizes; checksum equality export vs decoded import and a detected mismatch, and equal checksums for the same rows returned in two different orders, with mixed-case, hyphenated and slashed text keys; export pre-flight (duplicate group, NULL in a key column, catalog drift → exit 3); port 6543 and `rejectUnauthorized: false` refused; credentials in arguments refused; a fake `wrangler` that prints an e-mail address and a `$2b$10$` hash: neither reaches the tool's stdout or stderr (`safety.test.mjs`); `--out` inside the worktree refused; cutover marker refusal and `run.mjs final --after-cutover` pass-through; flags SQL; `diff.mjs` counts; `purge-kv.mjs` plan (list → bulk delete) with a fake wrangler; `reset-schema.mjs` plan and its refusal after cutover; storage plan; an end-to-end run with `--local --persist-to` (wrangler of `workers/ops`) into a fresh local D1 followed by `verify.mjs --local` |
| Frontend | WP7-10 | `data-url.test.ts` (every host class, flag on and off, missing values, `dataBaseUrl()` lazy); `function-urls.test.ts` (no non-comment line under `src/` other than `data-url.ts` reads `import.meta.env.VITE_SUPABASE_URL`; each of the six files of §3.3 row 14b imports `dataBaseUrl`; with a same-origin host stubbed, the SettingsPage sitemap call and a BlogEditor translate call go to `window.location.origin`); `email-inbox-poll.test.tsx` (visible/hidden, cleanup); `lead-monitor-reddit-auth.test.ts` (session headers on the reddit call; the three pinned `leads-api` calls unchanged) |
| In-process | WP7-7 | interceptor routes only the two origins, never active in Node without `force`; service only under F7-5 (31-character key refused, user bearer with the service `apikey` → user, wrong key → not service); legacy origin mapping; site in-process: user bearer without `AUTH_JWT_SECRET` and every `/auth/v1` request forwarded to a fake `OPS`; site route decisions for the five prefixes on www, tenant and preview hosts, `/api/*` and SEO paths unaffected, 101 pass-through; a throwing `OPS` binding → 503 with the surface body for each prefix; ops app top-level catch → 503; `OpsApi.fetch()` without a request still 404; `D1Db` contract parity with `MemoryDb` (incl. numeric scale); the mail service-only handler refuses a non-service request with 401 |

### 5.8 Gate G7 (run by the WP7-12 builder after wave 2; base = the commit before WP7-0)

| Row | Command | Pass |
|---|---|---|
| G7-a | `npm run cf:typecheck:all && npm --prefix workers/mail run typecheck && npm run cf:test:all && npm --prefix workers/mail test` | green; counts recorded |
| G7-b | `npm run cf:t2 && npm --prefix workers/ops run test:integration:agents && npm --prefix workers/ops run test:integration:jobs && npm --prefix workers/ops run test:integration:data` | green |
| G7-c | `npm --prefix workers/ops test -- test/compat` | 343 frontend call cases (§5.4 filter and per-kind counts), every server call shape, and every auth, storage and function case green |
| G7-d | `npm --prefix workers/site test -- test/seo test/seo-d1-replay.test.ts && node tests/middleware/smoke.mjs && npm --prefix scripts/seo-parity test` | 51 cases byte-identical; replay equal; smoke and parity tool green |
| G7-e | `FE="workers/site/node_modules/.bin/vitest run -c tests/frontend-api/vitest.config.mjs"; $FE && workers/site/node_modules/.bin/vitest run -c tests/edge-functions/vitest.config.mjs && npx tsc --noEmit -p tsconfig.app.json && VITE_SUPABASE_URL=https://example.invalid VITE_SUPABASE_ANON_KEY=x npx vite build && ! grep -rqE 'supabase\.co/(functions\|rest\|auth\|storage)' dist/` (as G36-c; the prerender reaches no real host) | green; frontend type errors not above 100 and none in `src/integrations/supabase/types.ts` (DV7-29); no Supabase data or function path in the client bundle; a canary build with a denylisted `VITE_*` value generated at run time keeps that value out of the bundle (BA7-25) |
| G7-f | `node scripts/phase7/schema/generate.mjs --check && node --input-type=module -e "await import('./workers/shared/src/data/codec.ts'); await import('./workers/shared/src/data/schema.generated.ts')" && node --test scripts/phase7/test/*.test.mjs scripts/dns-parity/test/*.test.mjs scripts/phase3/test/*.test.mjs scripts/phase6/test/*.test.mjs` | green; a plain Node 22 process loads the two type-stripped modules |
| G7-g | `T=$(mktemp -d); (cd workers/ops && npx wrangler d1 migrations apply microns-db --local --persist-to "$T" && npx wrangler d1 execute microns-db --local --persist-to "$T" --command "PRAGMA foreign_key_check" --json)` | migrations apply; no FK row reported |
| G7-h | `npm --prefix workers/site run build:dry && node workers/site/scripts/check-bundle.mjs && npm --prefix workers/ops run build:dry && npm --prefix workers/mail run build:dry` | within limits; one copy of `bcryptjs` and `@supabase/supabase-js` in ops; no npm package in mail (so no `jose`: the mail handler is service-only, §4.13); no T2-only var in a production config |
| G7-i | `grep -cE '\.supabase\.co([^m]\|$)' workers/*/.wrangler/dry/*.js` (matches `.supabase.co`, not the `supabase.com` documentation links inside the bundled supabase-js) | only the `LEGACY_DATA_ORIGINS` constant and the frozen `api/sitemap.js` string (a reviewed allow-list of occurrences); no `SUPABASE_URL` var with a Supabase host in any `wrangler.jsonc` |
| G7-j | `git diff --quiet $BASE -- vercel.json middleware.ts middleware api lib index.html vite.config.ts package-lock.json bun.lockb supabase` | exit 0 (G7-2) |
| G7-k | secret scan over `git diff $BASE` (G36-h patterns, split so the line never matches itself) | no output |
| G7-l | wording scan over added lines (G36-i patterns plus `Appendix P` content words, private finding IDs, `-no-jwt`, `as they are`, `open sign-up`, `anyone can`, `today allows`) | no output |
| G7-m | `git diff --name-only $BASE \| grep -v -E -f <scratch>/p7/g7-allow.txt` (allow-list written from §3.2) | no output |
| G7-n | earlier-test check: `git diff --name-only --diff-filter=MD $BASE -- 'workers/*/test/**' tests/` lists only the files of §3.3 rows 9–11 and §11.1 | exact |

### 5.9 Earlier tests that change on purpose

`workers/ops/test/config.test.ts:180` (`SUPABASE_URL` value, DV7-19); the T2 assertions of §3.3 row 10 that depended on the stub PostgREST's own semantics (each listed by WP7-11, DV7-20); `tests/e2e/agent-dashboard.spec.ts` (same-origin mocks, owner-run Playwright, DV7-24); any assertion that pins the exact `r2_buckets` list or adds a `d1_databases` stanza check in the site or ops config tests (listed by WP7-12, DV7-19). Nothing else may change.

---

## 6. Work packages (disjoint ownership; acceptance runnable here)

### WP7-0 Contracts (wave 0, ≈ 2 h)

Goal: every interface of §4 exists with exact signatures, so wave 1 builds in parallel. Owns (until handed over, §3.2): `workers/shared/src/data/types.ts`, `constants.ts`, stub files of every module in §3.2 (exported signatures, bodies `throw new Error('not implemented: WP7-n')`), `workers/ops/src/data-plane/env.ts`, `workers/site/src/data/env.ts`; `workers/ops/package.json` + `package-lock.json` (`bcryptjs` 3.0.3 exact, script `test:integration:data`); root `package.json` script `cf:p7:tools` = `node --test scripts/phase7/test/*.test.mjs`. Acceptance: `npm run cf:typecheck:all && npm --prefix workers/mail run typecheck` green; `npm run cf:test:all` unchanged counts.

### WP7-1 Schema and migrations (D7-6)

Goal: §4.3 artefacts from the snapshot, and the change-file mechanism of F7-33. Owns: `scripts/phase7/schema/**` (incl. `changes/`, `frozen.json` after OW7-5), `scripts/phase7/test/schema.test.mjs`, `workers/ops/migrations/*.sql`, `workers/shared/src/data/schema.generated.ts`, `src/integrations/supabase/types.ts` (generated). Depends: WP7-0. Delivers the generated metadata first (the other packages test against it). Acceptance: `node scripts/phase7/schema/generate.mjs --check`; `node --test scripts/phase7/test/schema.test.mjs` asserting: 72 live tables + 7 agent-layer tables + `impressum_settings` + 4 auth tables + 3 internal tables, 1 view; every live column with its §4.3.1 kind, and `precision`/`scale` for every `numeric(p,s)` column (50 of them in the snapshot, plus 13 plain `numeric` columns without); every live PK, unique, FK (6 to `auth_users`), CHECK and btree index translated (the 4 GIN indexes listed as dropped); no unique key on `orders` beyond the live ones; agent-layer columns and CHECK lists equal `supabase/migrations/20261005_agent_layer.sql` (parsed in the test); the flag seed rows and the six exact `value` texts of §4.3.5 (as literals in the test); `auth_one_time_tokens.token_type` allows `recovery` and `link`; no `failed_logins`/`locked_until` columns; snapshot rules of §4.3.7; a sample change file produces an additive `000N` migration and the cumulative `schema.generated.ts`, and a non-additive operation fails; `--check` fails when a frozen file changes; `schema.generated.ts` loads in a plain Node process (G7-f); G7-g; `npx tsc --noEmit -p tsconfig.app.json` with the regenerated `types.ts` not above 14 errors.

### WP7-2 Engine core (D7-3)

Goal: §4.2, §4.3.2–§4.3.4, §4.4, the enforcement mechanics of §4.6.4 incl. the column-guard phases and the M1 keep rule (calling WP7-3's compiler, guards and masks), the `MAX_ROWS` cap, writes with embedded `select`, hook and RPC invocation points (calling WP7-4), `surfaceUnavailable()`. Owns: the WP7-2 files of §3.2 and `workers/shared/test/{helpers/sqlite-driver.ts,helpers/data-fixtures.ts,data/engine/**}`. Depends: WP7-0; WP7-1 metadata for full-schema tests (a mini schema fixture before that). Hands `codec.ts` (with `time.ts`) to WP7-9 first. Acceptance: `npm --prefix workers/shared test -- test/data/engine` (§5.2 incl. the review cases) and `npm --prefix workers/shared run typecheck`; `node --input-type=module -e "await import('./workers/shared/src/data/codec.ts')"` exits 0.

### WP7-3 Policies (D7-7)

Goal: §4.5 context and classes, §4.6 rules (incl. `FPATH`), compiler, masks (M1 keep, M2 refuse), column guards. Owns: `workers/shared/src/data/policy/**`, `workers/shared/test/data/policy/**` (incl. `policy-matrix.expected.json`). Reads Appendix P §P-4. Depends: WP7-0. Acceptance: `npm --prefix workers/shared test -- test/data/policy` (§5.3 incl. the review cases; runs on WP7-2's engine once it lands, on a minimal harness before).

### WP7-4 RPC and hooks (D7-8)

Goal: §4.7 (incl. the customer branches of `create_public_rfq` and the guarded `create_order_from_quote`) and §4.8 (except S1; H-flags exactly as A1, H-upd without `feature_flags`). Owns: `workers/shared/src/data/rpc/**`, `workers/shared/src/data/hooks.ts`, `workers/shared/test/data/{rpc/**,hooks.test.ts}`. Depends: WP7-0; `codec.ts` of WP7-2 (`roundNumeric`). Acceptance: `npm --prefix workers/shared test -- test/data/rpc test/data/hooks.test.ts` incl. every vector case and the §5.7 RPC and hooks cases.

### WP7-5 Auth (D7-9)

Goal: §4.9 incl. hook S1 with the `link` token and mail, the redirect check with the D1 tenant lookup and the T2 guard, password-change and `setPassword` revocation with `invalidate`, the timing-equal password path and the `waitUntil` recover path, `session-token.ts`, the two `supabase-jwt.ts` extensions, `auth/admin.ts` with `isPartnerOnlyUser`. Owns: the WP7-5 files of §3.2, `workers/ops/test/data-plane/auth/**`, `workers/shared/test/auth/{session-token,supabase-jwt-local}.test.ts`, `workers/site/test/auth-local.test.ts`. Reads Appendix P §P-5. Depends: WP7-0. Acceptance: `npm --prefix workers/ops test -- test/data-plane/auth && npm --prefix workers/shared test -- test/auth && npm --prefix workers/site test -- test/auth-local.test.ts test/gates.test.ts test/gate-oauth.test.ts test/gate-tracking.test.ts test/agent-gate.test.ts` (the existing gate tests unchanged and green).

### WP7-6 Storage (D7-10)

Goal: §4.10 (incl. the `FPATH` read rule for `rfq-files` and the PDF header rule). Owns: `workers/shared/src/storage/compat/**`, `workers/ops/src/data-plane/storage/**`, `workers/ops/test/data-plane/storage/**`, `workers/shared/test/storage/compat/**`. Depends: WP7-0. Acceptance: `npm --prefix workers/ops test -- test/data-plane/storage && npm --prefix workers/shared test -- test/storage/compat`.

### WP7-7 Data plane, in-process access and wiring (D7-3, D7-5)

Goal: `handleDataPlane` (routing, CORS, principal, logging, the top-level 503 catch, one `SessionChecker` per isolate), `realtime-stub.ts`, `inprocess.ts` (F7-5 service rule), `service-only.ts` (mail), `t2-bridge.ts` with `t2SeamsAllowed`, `D1Db` and `dbFromEnv`, the site route with its own 503 catch and the site in-process forwarding of §4.13, the extension points §3.3 rows 3–8. Owns: the WP7-7 files of §3.2 and their tests. Depends: WP7-2…WP7-6 (stubs suffice to start). Acceptance: `npm --prefix workers/ops test -- test/data-plane/app.test.ts test/data-plane/cors.test.ts test/data-plane/inprocess.test.ts test/data-plane/d1-db.test.ts && npm --prefix workers/site test -- test/data-route.test.ts && npm --prefix workers/shared test -- test/data/inprocess.test.ts test/data/principal.test.ts test/data/realtime-stub.test.ts test/data/service-only.test.ts test/data/t2-bridge.test.ts && npm --prefix workers/mail test`; the full `npm run cf:test:all` stays green with unchanged earlier counts.

### WP7-8a Function router and content, leads, collectors, campaign, social handlers (D7-11)

Goal: §4.11 router, registry, auth gate and rows 7, 9, 11, 16, 17, 18, 22, 23 (the one-route Hono adapter around the frozen `handleSendCampaign`), 32 plus the 404 rows. Owns: `functions/{router,registry,auth-gate,content,leads,collectors,campaign,social}.ts` and their tests. Depends: WP7-0. Acceptance: `npm --prefix workers/ops test -- test/data-plane/functions` (own files): each routed function with a staff session (contract bodies of §4.11), without a session (401) and with a customer session (403); every dropped name → 404 body of F7-23; translate synchronous and budget paths with the Gemini stub; sitemap written to fake R2 and the public URL in the answer.

### WP7-8b Partner auth, user e-mail, Telegram, Xometry review, CAD handlers (D7-11)

Goal: §4.11 rows 5, 6, 10, 28, 29, 30, 33, 34 and `src/cad/pdf-builder.ts` (port of the edge function's pdf-lib layout; `pdf-lib` and `@pdf-lib/fontkit` already in the ops bundle). Owns: `functions/{partner-auth,send-user-email,telegram,xometry-review,cad}.ts`, `src/cad/pdf-builder.ts`, their tests. Reads Appendix P §P-6. Depends: WP7-0, WP7-5 `admin.ts`. Acceptance: `npm --prefix workers/ops test -- test/data-plane/functions` (own files): partner create and set password (then sign-in with the new password; the partner's earlier session refused), duplicate 409, create refused (409) when any account has the address; a `sales_rep` cannot reset an admin's or a customer's password through a partner row whose e-mail was changed to theirs (404, password unchanged); Telegram secret header and chat id enforced, lead and tender commands answered from D1, approval callback reaches the decision logic once; Xometry claim race (two submits, one wins); a manufacturing PDF for the STL and DXF samples of `workers/ops/test/fixtures` with `%PDF` and the live `analysis` keys.

### WP7-9 Data-move tools (D7-14)

Goal: §4.18 (incl. the snapshot transaction, TLS and port rules, pre-flight, the one-off linking, byte-order checksums, captured child output, `diff.mjs`, `purge-kv.mjs`, `reset-schema.mjs`, `run.mjs delta` and `--after-cutover`). Owns: the WP7-9 files of §3.2. Depends: WP7-0, WP7-1 (schema metadata), WP7-2 (`codec.ts`). Reads Appendix P §P-3. Acceptance: `node --test scripts/phase7/test/*.test.mjs` (§5.7 row 4); `node scripts/phase7/run.mjs --help` prints the commands; no test opens a network connection (run with `HTTPS_PROXY=http://127.0.0.1:9 NODE_USE_ENV_PROXY=1`, as G36 did).

### WP7-10 Frontend and build workflows (D7-4, D7-13)

Goal: §4.15 (client URL, `dataBaseUrl()` at the 13 page call sites, inbox poll, reddit headers, workflows). Owns: the WP7-10 files of §3.2. Depends: WP7-0. Acceptance: G7-e; the frontend tests of §5.7; `tests/frontend-api/leads-api-callers.test.ts` green unchanged; `git diff $BASE -- src/` touches only `client.ts`, `data-url.ts`, `EmailInbox.tsx`, `LeadMonitorPage.tsx`, `SettingsPage.tsx`, `AutoBlogDashboard.tsx`, `BlogEditor.tsx`, `BlogList.tsx`, `TenderMonitorPage.tsx`, `SocialPostDialog.tsx` (and `types.ts` from WP7-1), and in the last six only the lines of §3.3 row 14b plus one import; both workflow files still parse and keep every earlier step (reviewed diff limited to the env lines, the one new guard step and the version-id summary line).

### WP7-11 Conformance, SEO replay, T2 on D1 (D7-18)

Goal: §5.4 (frontend and server call shapes, quote flow with 20 files), §5.5 (incl. the `/__t2/data` runtime guard), §5.6. Owns: `workers/ops/test/compat/**` (incl. `fixtures/call-shapes.json`, `fixtures/server-call-shapes.json`), `workers/site/test/seo-d1-replay.test.ts`, the harness files of §3.3 row 9, `workers/ops/src/data-plane/t2-admin.ts`, `workers/ops/test/data-plane/t2-guards.test.ts`, `workers/ops/vitest.t2.data.config.ts`, `workers/ops/test/t2-data/**`, and the T2 assertion edits of §3.3 row 10 (with the list in its hand-over). Depends: WP7-1…WP7-8. Acceptance: G7-b, G7-c, G7-d.

### WP7-12 Configuration and gate (D7-6, D7-10, D7-12)

Goal: §4.17; the pinned-test updates of §5.9 that are configuration; bundle checks; gate G7. Owns: the three `wrangler.jsonc`, the three `.dev.vars.example`, `workers/ops/scripts/check-bundle.mjs` (and the site and mail bundle checks if they need the new bindings listed), `workers/ops/test/config.test.ts` and any site or mail config test named in §11.1, `workers/{ops,site,mail}/package.json` after wave 0 (scripts only), root `package.json` after wave 0 (scripts only). Depends: all. Acceptance: every G7 row green; the G7 report (counts, durations, the allow-list file) handed to the owner with the build PR.

### WP7-13 Retirement and documentation (after C7 + 24 h; separate commits)

Goal: no Supabase name left where it misleads, and the docs brought in line. Owns: `index.html` (remove the preconnect to the project host, its own commit, a documented shell difference), `docs/migration/PLAN.md` (§5.7 build record in the §5.2 format, §1 item 11 and the Phase 7 rows of §3), `docs/migration/MANUAL_STEPS.md` (Phase 7 section with OW7-n, superseded rows marked), `docs/migration/specs/README.md` (row for this spec), `docs/migration/RISKS.md` (R-64…R-70 status), `mcp-server/README.md` (the local MCP server's Supabase mode is retired; the remote MCP replaces it). Acceptance: `scripts/phase6/cleanup.sh` dry run still plans its actions; G7-k and G7-l over the docs diff; no public text describes the live configuration.

---

## 7. What must not change

| Item | Check |
|---|---|
| Vercel copy and Supabase sources (G7-2) | G7-j |
| `workers/site/src/{seo/**,sitemap.ts,redirects.ts,static.ts,preview.ts,api/**}`, `workers/site/test/fixtures/seo/**`, `workers/site/test/helpers/seo-harness.ts` | `git diff --quiet $BASE -- <paths>` |
| `workers/ops/src/cron/{schedule,run-schedule}.ts`, `workers/ops/src/ports/p5.ts`, `workers/ops/src/routes/**`, `workers/ops/src/db/postgrest.ts`, `workers/shared/src/auth/postgrest.ts`, `workers/shared/src/http/rpc.ts`, `workers/mail/src/db.ts` | same |
| `secrets.required` of all three Workers, the site's `OPS` service binding, the `Env` and `OpsEnv` field lists | existing config and env tests unchanged |
| Behaviour of `/api/*` (gates, catalogue, forward flag) | Phase 2 T1 and T2 suites unchanged and green |
| The 51 SEO parity cases | G7-d |

## 8. Frontend changes that reach Vercel production on merge

| Change | Effect on Vercel | Effect on the Cloudflare preview / production |
|---|---|---|
| `client.ts` + `data-url.ts` | none: `VITE_DATA_SAME_ORIGIN` is unset, so the URL and key are `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` as today | same-origin data plane (preview always; production from C7) |
| `EmailInbox.tsx` poll | one extra read every 30 s on a visible inbox page (Supabase, harmless) | the inbox refreshes without Realtime events |
| `LeadMonitorPage.tsx` reddit scan headers | the call carries the session headers; the answer is unchanged | the route requires staff (F7-24) |
| `dataBaseUrl()` in six dashboard files and `LeadMonitorPage.tsx:83` | none: on Vercel `VITE_DATA_SAME_ORIGIN` is unset, so `dataBaseUrl()` returns `VITE_SUPABASE_URL` exactly as the replaced expression did | the function calls (translate, sitemap, articles, social, leads) reach the same-origin router from the first preview build and from the C7 production build on (F7-32) |
| `types.ts` regenerated | type-only | type-only |

---

## 9. Owner checklist (rows for `docs/migration/MANUAL_STEPS.md`; Dimitris unless marked Both)

### 9.1 Earlier rows superseded or changed by Phase 7 (D7-17)

| Row | Status | Reason or new form |
|---|---|---|
| P0-6, Q16, OW6-5 | superseded | The Supabase Auth URL configuration is replaced by the ops var `AUTH_REDIRECT_HOSTS` (OW7-6) |
| Q23 | answered | D7-9 (Workers-native auth on D1), D7-13 (Realtime stub + polling) |
| Q6 | answered | Every deployed function, incl. the live-only ones, is dropped or ported (§4.11) and disappears with the project |
| P1-11 | changed | Auth flows are tested on the preview against the compat (OW7-8) |
| O-14 | changed | E2e users are created by sign-up on the preview (hook S1 gives each one `customer` row in `user_roles`); a staff role is set by replacing that row, never by adding a second one (`AuthContext` reads the role with `.maybeSingle()`, `src/contexts/AuthContext.tsx:111-123`): one `npx wrangler d1 execute microns-db --remote --command "UPDATE user_roles SET role = '<staff role>' WHERE user_id = '<id>'"` per user (values outside git) |
| O-15, OW3-9 | superseded | `tender-collector` is retired; the schedule table scans tenders |
| OW-1 (Supabase GitHub integration check), OW-6, OW4-1, OW-21 | superseded | The agent layer is created in D1 by `0001_schema.sql`; `types.ts` is generated (WP7-1); the retention purge is the Phase 5 digest's job |
| OW-17 | changed | The Telegram webhook moves to the ops route with a new secret token (OW7-17) |
| OW5-5 | changed | The article model goes into the D1 flag value of `agent.content_daily` (OW7-18) |
| OW5-14, OW6-13, OW6-17 | superseded | Function deletions happen with the project pause |
| P5 S1…S8 (SQL steps), OW5-15, OW5-16, OW5-17 (unschedule part) | superseded | No step-by-step switch-over and no 7-day parity window (D7-12); the pg_cron jobs stop with the pause; the per-job flags go on at OW7-17 |
| P5 S9 | kept, compressed | CAD Container check, then `CAD_BACKEND_DEFAULT = "container"`, then the VPS stop (OW7-21) |
| OW6-2 (DB6 access-model bundle), OW6-3 (DBO-1) | superseded | D7-17; §4.6 and §4.7 |
| OW6-4 | superseded | Supabase settings |
| OW6-6 | superseded | `leads-api` is served by ops (§4.11 row 17) |
| P6-1 (Supabase part), FU-15 (database-stored credential moves) | changed | Supabase credentials retire with the project; credential-bearing rows move as data and are masked or server-only (§4.6.3) |
| OW6-11 | changed, compressed | OW7-20 (Vercel paused after one good day), OW7-21 (VPS) |
| FU-13 | closed | Sitemaps served from R2 (F7-27) |

### 9.2 Order for the week

Prerequisites from the earlier phases that still apply (MANUAL_STEPS.md cross-phase blocks 0–5, minus §9.1): at once P0-1, OW0-1, P0-8, Q7/P0-9 (the DS lead time bounds the zone move), P0-4 (the parent NS TTL and the DS TTL bound C7, §10); then the Phase 2 resources and secrets (O-1…O-13, O-16…O-23), the Phase 4 deploy-relevant rows (OW-2…OW-8), the Phase 5 deploy-relevant rows (OW5-6…OW5-13), the Phase 3 rows OW3-1…OW3-8 and OW3-13 on the compressed timeline. Phase 4 rows that only switch on new agent features (OW-9 onwards: Email Routing, approvals, golden set, MCP) do not block the Supabase shutdown and may follow after the week.

### 9.3 Phase 7 rows (OW7-n, in working order)

Day 0 is the build day: Claude builds waves 0–3 and runs G7 (§3.4) while the owner does the rows that do not need the merged code (OW7-1…OW7-4, OW7-9 S1–S6). Only OW7-5 onwards waits for the merge.

| Owner ID | Step | When | Blocks | Reference |
|---|---|---|---|---|
| OW7-1 | Review F7-1…F7-33 and DV7-1…DV7-28; accept or change them (a change becomes a build amendment before the merge) | Day 0, first | OW7-5 | §1.2, §11.1 |
| OW7-2 | `npx wrangler d1 create microns-db --jurisdiction=eu`; send Claude the id (not a secret), Claude commits it in place of `<D1_ID_MICRONS_DB>` in the three `wrangler.jsonc`; `npx wrangler r2 bucket create microns-storage --jurisdiction eu`. Credential checklist: the database and the bucket | Day 0 | OW7-5 | §4.1 |
| OW7-3 | Secrets, names only here (credential checklist the same day): `AUTH_JWT_SECRET` = `openssl rand -base64 48` → ops `npx wrangler secret put AUTH_JWT_SECRET` (in `workers/ops`), site `npx wrangler versions secret put AUTH_JWT_SECRET` (site-secret procedure; `--env production` from S11); in-process service key = `openssl rand -hex 32` (64 characters; ≥ 32 required, F7-5) → `SUPABASE_SERVICE_ROLE_KEY` on ops and mail (`secret put`) and the site (`versions secret put`); `SUPABASE_ANON_KEY` = `microns-public-anon-key` on ops and site; `TELEGRAM_WEBHOOK_SECRET` = 64 hex on ops; optional on ops: `FACEBOOK_PAGE_ID`, `FACEBOOK_ACCESS_TOKEN`, `LINKEDIN_ORG_ID`, `LINKEDIN_ACCESS_TOKEN`, `XOMETRY_REVIEW_API_URL`, `XOMETRY_REVIEW_API_TOKEN`, `XOMETRY_PARTNER_AUTH_TOKEN`, `XOMETRY_PARTNER_COOKIE`, `XOMETRY_COUNTEROFFER_MUTATION`, `XOMETRY_COUNTEROFFER_OPERATION_NAME` (values from the providers: Supabase function secrets cannot be read back). Check: `npx wrangler secret list` shows the names | Day 0 | OW7-6 | §4.17 |
| OW7-4 | Repository variables: `DATA_PREVIEW_HOSTS` = the preview host(s); `DATA_CUTOVER` and `SUPABASE_PAUSED` not set yet. Send Claude the preview host for `AUTH_REDIRECT_HOSTS` (ops var) | Day 0 | OW7-6 | §4.15.3 |
| OW7-5 | Merge the Phase 7 build PR once G7 is green and the D1-id commit of OW7-2 is on `main` (Vercel's build changes nothing, §8); then `cd workers/ops && npx wrangler d1 migrations apply microns-db --remote`; then `node scripts/phase7/flags.mjs off --database microns-db --remote` (jobs held off, F7-16); record `npx wrangler d1 time-travel info microns-db --json` (bookmark, privately). From now on `0001`/`0002` are frozen (Claude commits `frozen.json`, F7-33) | Day 1, first | OW7-6 | §4.3.5 |
| OW7-6 | Deploy `microns-ops` (`cf-ops.yml`, `deploy: true`), then `microns-mail` (`cf-mail.yml`), then a preview of the site (`cf-preview.yml`) | Day 1 | OW7-7 | §4.17 |
| OW7-7 (Both) | Rehearsal copy from your machine. Prerequisites: Node ≥ 22.18; `npm --prefix workers/ops ci` (the wrangler the tools call); `npx wrangler login`, or `CLOUDFLARE_API_TOKEN` with D1 Edit, R2 Edit and Workers KV Storage Edit; the read-only connection string of the **session pooler (port 5432) or the direct host** (never port 6543); the project's CA certificate file (Supabase Dashboard → Database settings → SSL certificate); the storage service key. Read the project's "Max rows" (Dashboard → Project Settings → Data API) and send Claude the number (F7-29). Run, so no credential lands in shell history: `cd scripts/phase7 && npm ci && read -rs P7_SOURCE_DSN && read -rs P7_STORAGE_KEY && export P7_SOURCE_DSN P7_STORAGE_KEY P7_SOURCE_CA=<path to the CA file> P7_STORAGE_URL=https://cfjrtmtaitwzggzpkhxi.supabase.co && node run.mjs rehearsal --out ~/microns-p7/rehearsal-1` (outside the repository; the tools refuse credentials given as arguments); every table `ok`, the three RFQ file-key counts `0 ok` (otherwise the RFQs they report are renumbered with service writes before the site reads the database and verify runs again, §4.18; runbook D1-05), storage `ok`; send Claude the printed summary (counts only) | Day 1 | OW7-8 | §4.18 |
| OW7-8 (Both) | Preview acceptance on the preview host: sign in with your existing account and password; dashboard pages (RFQs, orders, customers, marketing, blog, leads, settings incl. one save of the integration settings, SEO console, tenants); customer and partner portals with test accounts (O-14); the public quote form as a visitor (with several files and a direct order); password reset requested on the preview (mail arrives, the link opens the preview); a tenant logo upload; one PDF drawing opened through a signed URL in Chrome; "generate sitemap"; one article translation. Claude fixes defects the same day: an additive schema fix ships as a change file (F7-33), a non-additive one before C7 with `node scripts/phase7/reset-schema.mjs --database microns-db --remote --yes`; repeat OW7-7 when a fix touched data or the schema | Day 2 | C7 | §5 |
| OW7-9 | Phase 3 zone steps S1–S10 (OW3-3): S1–S6 from Day 0, S7–S10 on Day 2 with the waits of §10; S11 readiness (OW3-4…OW3-6) incl. the production config without placeholders (`check-production.mjs config`), the routes without a Worker, the real Turnstile pair, and zone security settings that never challenge `/rest/v1`, `/auth/v1`, `/storage/v1`, `/functions/v1`, `/realtime/v1` (a browser data call cannot solve a challenge) | Day 0–3 | C7 | PLAN.md §6; OW3-3…OW3-6 |
| OW7-10 (Both) | Rehearsal copy 2 the day before C7 (same command, new `--out`); note its duration D: the announced C7 window is max(30 minutes, 2 × D + 20 minutes) | Day 3 | C7 | §4.18 |
| OW7-11 | C7 start (a quiet hour outside 06:00–09:30 UTC, when the content and tender jobs run): announce the window of OW7-10 to the active users; record a D1 Time Travel bookmark; Cloudflare dashboard → Queues: the backlog of `translations`, `scrapes`, `outbound-mail`, `cad-jobs` and `agent-events` is 0 (preview tests can leave messages that would write after the final copy; wait or purge until it is) | Day 4 | OW7-12 | §2.3 |
| OW7-12 | Production build before the freeze: repository variable `DATA_CUTOVER = done`; `cf-site-production.yml` `upload` (the prerender still reads Supabase, F7-17); parity on the version preview URL against the S11 baseline (OW3-6 f); `cd workers/site && npx wrangler versions secret list --env production` lists `AUTH_JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_ANON_KEY`; write down the uploaded version id (rollback target of §9.4 row 2) | C7 | OW7-13 | §4.15.3, F7-14 |
| OW7-13 (Both) | Freeze and final copy (F7-31). Supabase SQL editor: `SELECT cron.alter_job(jobid, active := false) FROM cron.job;` and `REVOKE EXECUTE ON FUNCTION public.create_public_rfq(jsonb) FROM PUBLIC, anon, authenticated;` (PUBLIC too: Postgres grants it by default); check `SELECT has_function_privilege('anon', 'public.create_public_rfq(jsonb)', 'execute'), has_function_privilege('authenticated', 'public.create_public_rfq(jsonb)', 'execute'), (SELECT count(*) FROM cron.job WHERE active);` returns `false, false, 0` (the quote form shows its error toast for the rest of the window). Then `node run.mjs final --out ~/microns-p7/final` with the variables of OW7-7 — this directory is your final private Supabase export (D7-15): keep it encrypted, never in git; every row `ok`. Then `node purge-kv.mjs --binding SEO_CACHE --prefix seo:v1: --remote` (no SEO answer cached from rehearsal data survives) | C7 | OW7-14 | §4.18 |
| OW7-14 | `cf-site-production.yml` `deploy` of the version of OW7-12; record flips S12–S14 (`www`, apex, wildcard proxied) with the DNS checks of OW3-7 | C7 | OW7-15 | PLAN.md §6 |
| OW7-15 (Both) | Smoke test on `https://www.micronshub.eu` within 15 minutes: sign in; one dashboard list; one staff `/api/*` call (the GSC or tender page); a signed-in customer download of an RFQ file (`/api/s3` presign); a small anonymous quote; one SEO page per sampled language; `/sitemap-complete.xml`; a password-reset mail to your address; one tenant subdomain page. Then the delta check: `node run.mjs delta --base ~/microns-p7/final --out ~/microns-p7/delta` prints 0 for every table (otherwise send Claude the counts; any replay is decided before the pause). Stop rule: anything not fixable in minutes → rollback of §9.4 row 1 | C7 | OW7-16 | §9.4, F7-31 |
| OW7-16 | Pause the Supabase project (Dashboard → Project settings → Pause project) and note the time. If the plan offers no pause: leave the freeze of OW7-13 in place (no job runs, no quote lands) and delete the project at OW7-22 instead. Then repository variable `SUPABASE_PAUSED = true`; repository secrets `VITE_SUPABASE_URL` = `https://www.micronshub.eu` and `VITE_SUPABASE_ANON_KEY` = `microns-public-anon-key`; then `cf-site-production.yml` `upload` and `deploy` (prerender from `www`, F7-17) and write down the new version id (the new rollback target of §9.4 row 2) | C7 | OW7-17 | D7-12, F7-17 |
| OW7-17 | Jobs on: `node scripts/phase7/flags.mjs on --database microns-db --remote`; repository variable `XOMETRY_SCAN_SCHEDULE = off` (the Python Action no longer reaches a database); Telegram `setWebhook` to `https://www.micronshub.eu/functions/v1/telegram-leads-bot` with `secret_token` = the value of OW7-3, then `getWebhookInfo`; Resend dashboard → Webhooks: the only endpoint is `https://www.micronshub.eu/api/marketing?action=webhook` (delete any other) | C7 | — | §4.16, F7-25 |
| OW7-18 | Data values in D1 through the dashboard flag edit (AG-4) or `wrangler d1 execute`: the `agent.content_daily` model (or accept the default), the `agent.ops_digest` recipient; P5 S9 CAD checks, then `CAD_BACKEND_DEFAULT = "container"` | C7 + hours | OW7-21 | OW5-5; P5 S9 |
| OW7-19 (Both) | About 24 h observation: Workers Logs (no data-plane 5xx other than counted 503s; no auth 5xx; D1 errors), one `agent_runs` row with an outcome per scheduled slot, GSC coverage, mail flow; sign the combined Phase 3 + Phase 7 gate in the PLAN.md gate log | Day 5 | OW7-20 | §10 |
| OW7-20 | Pause the Vercel project (do not delete it) and keep it paused until the end of the week | Day 5 | — | D7-16 |
| OW7-21 | After the CAD Container passed the S9 checks: stop the VPS (keep its disk until the end of the week) | Day 5–6 | — | D7-16 |
| OW7-22 | End of the week: delete the Xometry Action secrets (`XB_DB_DSN`, `XB_PARTNER_AUTH_TOKEN`, `XB_PARTNER_COOKIE`); take the Supabase consumers off the P0-2 checklist (they retire with the project); delete the paused Vercel project only after the DNS check of OW6-11; keep the Supabase project paused until the D1 Time Travel window makes it unnecessary (30 days recommended; if it could not be paused, delete it now that the final export is safe); delete the rehearsal directories | Day 7 | — | D7-15 |
| OW7-23 | Merge the WP7-13 commits (docs; the `index.html` preconnect in its own commit) | Day 6–7 | — | §6 |

### 9.4 Rollback (D7-15)

| Situation | Rollback | Time | Data |
|---|---|---|---|
| Before OW7-16 (Supabase running) | (1) Record flips back to DNS-only Vercel (PLAN.md §6.5); (2) lift the freeze in the Supabase SQL editor: `SELECT cron.alter_job(jobid, active := true) FROM cron.job;` and `GRANT EXECUTE ON FUNCTION public.create_public_rfq(jsonb) TO PUBLIC, anon, authenticated;`; (3) unset `DATA_CUTOVER`. A retried C7 on a later day repeats OW7-11…OW7-15 with `node run.mjs final --after-cutover --out <new dir>` | ≈ 10 min | Writes made on Cloudflare since OW7-13 are not copied back |
| After OW7-16, a defect in the compat | Fix forward; or `npx wrangler versions deploy <version id>` for a frontend regression, using only a version id written down at OW7-12 or OW7-16 (built with `DATA_CUTOVER = done`), never an earlier one (its bundle talks to the paused Supabase); or D1 Time Travel restore to a bookmark (`npx wrangler d1 time-travel restore microns-db --bookmark=<b>`) | minutes | Time Travel discards writes after the bookmark |
| After OW7-16, full return to Vercel | In this order: (1) `node scripts/phase7/flags.mjs off --database microns-db --remote`; (2) restore the Supabase project (Dashboard; Appendix P §P-7 first); (3) lift the freeze (row 1, step 2); (4) Telegram `setWebhook` back to the Supabase function URL with its earlier secret token; (5) delete the repository variable `XOMETRY_SCAN_SCHEDULE`; (6) unpause Vercel if OW7-20 ran; (7) record flips back (PLAN.md §6.5); (8) unset `DATA_CUTOVER` and `SUPABASE_PAUSED` and set the `VITE_*` repository secrets back to the Supabase values | ≈ 1 h | Writes on Cloudflare since OW7-13 are lost; the final export (OW7-13) is the reference |
| After the Supabase project is deleted | D1 Time Travel (30 days) and the final private export | — | — |

---

## 10. One-week schedule and the risk of each compression (D7-16)

| Day | Work | Compression | Risk and mitigation |
|---|---|---|---|
| 0 | Claude: waves 0–3 and G7 (≈ 2 h for wave 0, about a day for waves 1–2, a few hours for wave 3 and the gate). Owner, independent of the build: OW7-1…OW7-4, prerequisites (§9.2), Phase 3 S1–S5 and, if a DS record exists, its removal (S6) | Build and owner set-up run in parallel; phase gates 2, 4, 5 and 6 are signed together with Phase 7 (one gate run, G7) | Less separation between phases; mitigated by the local gate (G7) covering every earlier suite and by the preview acceptance. If G7 is not green by the end of Day 0, every later day moves by the delay, while the DNS waits keep running |
| 1 | OW7-5…OW7-7 (merge, migrations, deploys, rehearsal 1) | — | — |
| 2 | OW7-8; S7–S10 (NS switch, T) as soon as `dns-parity ds --expect absent` passes on every parent server | DS wait shortened to the measured DS TTL (from P0-4) instead of a fixed 3 days | A resolver with a cached DS fails DNSSEC validation for the zone; mitigated by waiting at least the DS TTL from P0-4 plus 1 h, checked with `scripts/dns-parity.mjs ds` |
| 3 | S11 readiness; OW7-10 | C (the `www` flip) at T + 1–2 days instead of T + 3 days | A resolver still holding the old NS would reach Vercel after the Supabase pause and see a broken site; mitigated: C7 not before T + the parent NS TTL from P0-4 + 1 h |
| 4 | C7 (OW7-11…OW7-18) | Phase 3 flip and data cutover in one window (F7-6); the Phase 5 step-by-step switch-over and its 7-day parity window dropped | Harder to tell which layer failed; mitigated by the OW7-15 smoke test before the pause and the stop rule. Jobs run on Cloudflare from day 4 without a parity window; mitigated: the jobs ran on Cloudflare code in T2 and the preview; each run writes an `agent_runs` row (OW7-19) |
| 4 | Supabase frozen at the final copy, paused right after the smoke test and the delta check | No read-only Supabase period (PLAN.md planned 30 days) | Rollback after the pause needs a restore (≈ 1 h); mitigated: the final export, Time Travel, and keeping the project paused (not deleted) for 30 days. Writes made on Vercel by signed-in users during the window would be missed; mitigated: the freeze stops jobs and quotes, the window is announced, and the delta check shows any other write before the pause |
| 5 | OW7-19…OW7-21 | 48 h observation → about 24 h | A weekly or low-traffic defect (Monday digest, partner flows) may surface after sign-off; mitigated: Time Travel and fix-forward; the owner checks the first Monday digest |
| 5 | Vercel paused after one good day | PLAN.md kept Vercel for 30 days after Phase 6 | No instant Vercel fallback after day 5; mitigated: paused, not deleted, until the end of the week (unpause takes minutes) |
| 5–6 | VPS stopped after the Container is confirmed | PLAN.md wanted 7 days of Container runs | A rare CAD file the Container fails on; mitigated: VPS disk kept until the end of the week; inline backend for STL/DXF unaffected |
| 6–7 | OW7-22, OW7-23 | — | — |

Sessions: every user signs in once after C7 (D7-4); 23 users, 3 active in the last 30 days.

---

## 11. Deviations, risks, follow-ups

### 11.1 Deviations from PLAN.md §5.7 and from earlier specs and tests (proposed corrections; written into `docs/migration/**` only with the owner's OK, PLAN.md:45)

| # | Planned | Built | Why |
|---|---|---|---|
| DV7-1 | P7-7: typed `/api/data/*` client, 77 frontend files rewritten | Supabase-compatible data plane; `src/` changes in 10 files (client and URL helper, inbox poll, lead monitor, six one-line URL changes) | D7-2, F7-32 |
| DV7-2 | P7-4: `RealtimeHub` Durable Object | Phoenix stub in the site + inbox polling | D7-13, F7-2 |
| DV7-3 | Flag `data.backend` and an `outbox` replay | No dual backend; rollback by the record flip and the project restore | F7-6, D7-15 |
| DV7-4 | Binding `DB` on site (SEO) and ops | `DB` on ops, site and mail | D7-6 |
| DV7-5 | P7-5: storage into `microns-private` / `microns-public` | New bucket `microns-storage` | F7-8 |
| DV7-6 | Exit gate: 14 days of normal logins and 14 days without Supabase traffic | About 24 h observation; Supabase paused at C7 | D7-16 |
| DV7-7 | Supabase read-only for 30 days, then decommissioned | Paused right after the smoke test at C7; deleted later by the owner | D7-12, D7-15 |
| DV7-8 | 6–10 weeks | One week, 15 work packages in parallel | D7-16 |
| DV7-9 | Phase 5 switch-over S1–S9 with 7-day parity | Flags seeded ON as kill-switches; S9 kept | D7-12 |
| DV7-10 | Phase 6 access-model bundle (P6-2) | Dropped; intent in §4.6 | D7-17 |
| DV7-11 | Phase 3 C at T + 3 d and 48 h observation | C7 at T + parent NS TTL; about 24 h | D7-16, §10 |
| DV7-12 | P7-2 "policy-parity suite generated from `pg_policies`" | Hand-written oracle of the intended model (§5.3) | D7-7: live policies are the start, not the target |
| DV7-13 | D7-5: SEO and sitemap reads with the service principal | Anonymous principal | F7-18 (least privilege, identical results) |
| DV7-14 | D7-4: runtime rule always active | Gated by `VITE_DATA_SAME_ORIGIN` | F7-7 (Vercel rollback and the pre-cutover build) |
| DV7-15 | D7-12: pause "right after the final data copy" | Freeze at the start of the final copy (pg_cron jobs deactivated, quote RPC revoked), pause after the 15-minute smoke test and the delta check; the Cloudflare jobs stay held off until the pause, so the two never write at the same time | F7-31: the smoke test needs Supabase alive for the rollback |
| DV7-16 | D7-3: `/realtime/v1/*` routed to ops | The Realtime stub is served by `microns-site` itself | F7-2 (no data touched; no second Worker invocation per socket) |
| DV7-17 | `on_conflict` must name a unique key | Alias `campaign_id,subscriber_id` → the new 3-column unique key | §4.3.6 (D7-6 fix) |
| DV7-18 | `cs` with an array literal on a JSON column fails | Accepted as a JSON array | §4.3.6 (D7-6 fix) |
| DV7-19 | Pinned `SUPABASE_URL` literal (`workers/ops/test/config.test.ts:180`); exact binding lists in config tests | New value / new bindings | F7-4, §4.17 |
| DV7-20 | T2 on the stub PostgREST | T2 on local D1 with the stub bridge; assertions that depended on the stub's own semantics changed and listed | D7-18 |
| DV7-21 | Telegram relay function forwarding approvals over HTTP with an HMAC | One ops route; approvals handled in-process | F7-25 |
| DV7-22 | `OpsApi.fetch` answers 404 for everything | Serves the data plane for its prefixes; 404 otherwise and without a request | F7-1 |
| DV7-23 | P7-5: buckets as configured in the project | Per-bucket rules of §4.10.1 | D7-10 |
| DV7-24 | `tests/e2e/agent-dashboard.spec.ts` mocks REST and auth on a separate host | Mocks the same-origin paths | D7-4 |
| DV7-25 | Partner functions use the Auth admin HTTP API | In-process `auth/admin.ts`; `/auth/v1/admin/*` → 403 | F7-19 |
| DV7-26 | P7-6: function callers unchanged | The single-subreddit scan requires a staff session; one frontend call site sends the session headers | F7-24 |
| DV7-27 | D7-9: sign-up reproduces the intended effect of the sign-up triggers (linking existing customer rows by e-mail) | An existing unlinked customer row is linked after its address confirmed a mailed link (`type=link`), or once at the data move for existing accounts; sign-up itself stays auto-confirmed | F7-11 (an address is trusted only after a mailed link was opened); FU7-1 built |
| DV7-28 | D7-4: only `client.ts` resolves the data URL at run time | `dataBaseUrl()` is also used by the 12 direct function calls and one storage URL in six dashboard files | F7-32 (otherwise a pre-pause bundle sends those calls to Supabase) |
| DV7-29 | WP7-1 acceptance and G7-e: frontend type errors "not above the 14 known ones (expected 0 after the regeneration of `types.ts`)" | Not above 100 (321 before the regeneration of `types.ts`) and none in `src/integrations/supabase/types.ts`; the list of those 100 errors is the G7-e comparison list | The regenerated types expose errors in application files outside every Phase 7 package (fixing them is follow-up work, G7-3); the regeneration removes 221 errors and adds none in `types.ts` |
| DV7-30 | §4.3.5: `0002_seed.sql` seeds the flag rows and `impressum_settings` | It also seeds the default `tenants` row (`00000000-0000-0000-0000-000000000001`, slug `micronshub`, name `Microns Hub`, `ON CONFLICT DO NOTHING`); `0000_reset.sql` keeps the `tenants` and `auth_users` rows that a kept table references, and the import upserts those two tables on the primary key (BA7-13) | The 13 `feature_flags` rows reference `tenants(id)`; D1 checks the deferred foreign key at commit, so `0002` without the tenant fails |
| DV7-31 | §4.9.3 `type=link` and DV7-27: opening the mailed link links the unlinked customer rows of the address and signs in with `type=signup`; the redirect stored at sign-up is `/customer/dashboard` | Opening the link gives the account to the holder of the mailbox. The batch that consumes the token also links the unlinked `customers` rows of the address, revokes every earlier session and refresh token of the account (and invalidates them in that isolate), voids every other unused one-time token, and replaces the password with an unusable value. The answer is a 303 to `<checked origin>/reset-password#…&type=recovery`, so the holder sets the password on the unchanged page; `amr` stays `otp`; the mail says that the opener chooses the password and that other sign-ins end; a second use gives `otp_expired`. The §5.4 Auth expectation follows this | Sign-up does not verify an address (D7-9), so the registrant and the holder of the mailbox can differ: whoever proves the mailbox keeps the account and the registrant's access ends (F7-11) |
| DV7-32 | Review proposal: a confirm page, so that mail scanners that fetch links in advance cannot consume a `link` token | Built on 30 December 2026 for `link` and `recovery` (first decision: not built): the GET shows a page and changes nothing, only its button uses the link up | Mail filters of companies open links, and their customers then read "already used". The portal link got the same page on 29 December 2026 (report `docs/reports/2026-12-29-browser-test-fixes.md`, F2). Links in older mails open the page too |
| DV7-33 | §4.6.2 `customers` insert for the customer class: `OWN(user_id) OR (r.user_id IS NULL AND lower(r.email) = lower(?email))`; §4.6.1 `FPATH`: the stored key starts with the RFQ's id or number | Insert: `(OWN(user_id) OR r.user_id IS NULL) AND lower(r.email) = lower(?email)`: a row a customer inserts always carries the account's own address, and a linked row without an address is refused. `FPATH` also requires the whole key to stay under its prefix (no `.` or `..` segment, no empty segment, no backslash; `instr()` only), and a number prefix counts only while no other RFQ carries the same `rfq_number` | Ownership stays by account id with the address as an extra condition (F7-11); a key that leaves its prefix, or a number shared by two RFQs, never reaches another RFQ's files (SEC-4) |
| DV7-34 | §4.10.4 `storageAllowed(b, action, ctx, deps)`; §4.10.1 and §4.10.3 "existing tenant" | `storageAllowed(b, action, ctx, deps, path?)`: the `rfq-files` read rule and the tenant upload prefixes `logo/` and `favicon/` need the normalised object path, and without it both are refused. A tenant bucket exists only for a tenant the caller may select under §4.6.2: an inactive tenant's `tenant-<slug>` is visible only to super_admin, the service principal and that tenant's own tenant_admin, and for everyone else behaves as a name that never existed (missing from the list, 404 on the bucket and on the public route, 400 `InvalidBucket` on create), so its logo is not served publicly until the tenant is reactivated. Public route: a name outside the caller's registry → 404 `Bucket not found`; a known bucket that is not public → 400 `not_found` | Fail closed; the bucket rule follows the tenant visibility rule of §4.6.2 |
| DV7-35 | WP7-8a as first built: `leads-api` `/collect` queues reddit tiers 1..min(N, 3), because the Phase 5 message carries tiers 1-3 only | The Phase 5 `RedditTierParams`, `isRedditTierParams` and `p5ScrapeParamsValid` (`workers/ops/src/collectors/common.ts`, `workers/ops/src/queues/messages.ts`, `workers/ops/src/queues/scrapes-p5.ts`) accept tiers 1-5 and `MAX_REDDIT_TIER = 5`: `/collect` with `?tier=N` (1-5; none = 5) queues tiers 1..N as live did; the scheduled jobs `reddit-t1…t3` are unchanged | Restores the live behaviour for the tier-4 and tier-5 subreddits; a change to three Phase 5 source files and two Phase 5 tests outside the §3.3 extension points: `workers/ops/test/p5/collectors/reddit.test.ts` (invalid tiers are 0 and 6; tier 4 and 5 parity cases added) and `workers/ops/test/p5/kernel/scrapes-p5.test.ts` (bad-params list uses tiers 6 and 0; tiers 1-5 accepted); WP7-8a's `leads.ts` cast and `leads.test.ts` follow the same widening |
| DV7-36 | §4.4.6: a singular write (`Accept: application/vnd.pgrst.object+json`) answers 406 `PGRST116` when it affects 0 or 2+ rows, as PostgREST does, which also rolls the write back | The 406 `PGRST116` answer is given after the batch committed, so the write is kept | Every live write + `.single()` caller targets a primary or unique key or sends one object (`catalogApi.ts`, `tenantApi.ts`, `lib/inventory/index.js`, `api/funded-startups.js`, `api/tender-scan.js`), so the case needs data that breaks an assumed uniqueness; matching the rollback would add a counting guard statement to every singular write |
| DV7-37 | Review proposal: attach an e-mailed RFQ to a linked customer row only when its account has proved the mailbox (a consumed link or recovery token for that address) | `create_email_rfq` attaches the RFQ to the row of the contact address when that row is unlinked or linked to an account whose own address equals the row's address (case-insensitive); otherwise no customer, and nothing is linked (§4.7.2, BA7-37) | The rule keeps an account's own mail with that account and never attaches mail to a row whose account has a different address; sign-up does not verify an address (D7-9), so the rule trusts the account's address; requiring a proven mailbox is follow-up FU7-9 |
| DV7-38 | §5.5: the harness's `PROFILES` gains `data` | `PROFILES` stays `['api','agents','jobs']`; `data` is in `ALL_PROFILES` (accepted by the CLI, the global set-up and `startHarness`); `generateConfigs({localData})` defaults to false and `startHarness` always passes `localData: true`, so every profile runs on local D1 | The pinned T1 tests `workers/ops/test/kernel/harness.test.ts` and `workers/ops/test/p5/kernel/harness-jobs.test.ts` assert `PROFILES` (and `SUPABASE_URL` = the stub in generated configs); changing them needs their owners |
| DV7-39 | §4.11, §4.10.3 and §4.14 leave open how a refused bearer and a preflight are answered | `/functions/v1`: a refused bearer (invalid, expired or revoked) is the anonymous principal, so the function's role gate answers 401 with its own body; an unavailable session check → 503 `{"error":"Temporarily unavailable"}`. `/storage/v1`: a refused bearer → 401 `{"statusCode":"401","error":"InvalidJWT","message":…}` (`invalid JWT`, `JWT expired`, `JWT session revoked`); unavailable → the storage 503. A CORS preflight is an `OPTIONS` with both `Origin` and `Access-Control-Request-Method` (204; allow lists only for `DATA_CORS_ORIGINS`); any other `OPTIONS` goes to the surface | Each surface answers in its own error shape, so the unchanged clients read it (functions-js reads the function's own body, storage-js the storage error); recorded as BA7-23 at the build, accepted here as deviations |
| DV7-40 | §4.11: handlers keep the live function's request and response JSON, error bodies included | `send-user-email`: `to` is exactly one RFC 5322 mailbox (plain address or display name with `<address>`; at most 512 characters, the address at most 254; a list, a second address, text after `>`, an unterminated quoted string or a control character → 400 `{"error":"Invalid recipient address"}`), passed to Resend and stored as `recipient` in that form; `content` at most 1,900,000 UTF-8 bytes and the body at most 4 MiB, else 413 `{"error":"Request body too large"}` and nothing is sent. `generate-daily-article`: an English slug already used by an English article → 502 `{"error":"An English article with this slug already exists (slug_conflict)"}`, the title stays unprocessed and the existing article is never taken over (BA7-33) | The sent row fits D1's 2,000,000-byte row limit; a recipient is one mailbox, as the dashboard sends it; a slug conflict is reported as a failure and the queue job is released |
| DV7-41 | §3.2/§3.3: no Phase 4 source file or earlier Phase 4 test changes | `workers/ops/src/db/repos/stock.ts` `openLowStockAlerts` reads the columns `low_stock_alerts` has: an alert is open while `alert_status` is `active` or `acknowledged` and `resolved_at` is NULL; `base_unit` comes from `materials` (BA7-30). Earlier tests changed: `workers/ops/test/post-order/seed-data.ts` (the seeded alert uses `alert_status` and `resolved_at`) and `workflow.test.ts` (acknowledged and resolved alert cases added, no assertion removed); new tests `workers/ops/test/post-order/low-stock-schema.test.ts` and `workers/ops/test/db/repo-columns.test.ts` | The post-order Workflow's reorder step reads open alerts through `D1Db`; on D1 the select must name the schema's columns for the run to close (T2 `agents` profile 46/46) |
| DV7-42 | §3.2: the Phase 2 site gate files stay unchanged | `workers/site/src/auth/db.ts` `rfqFileVisible` and `gate.ts`: for non-staff callers the `/api/s3` presign-download (S3-2) and delete (S3-3) gates require, besides a visible `rfq_files` row with `file_path` = key (read with the caller's token, `select=rfq_id,file_path`, at most 100 rows), that the key passes `fpathMatches(key, <row's RFQ>, holders)`. The RFQs are read with the service key: `rfqs id=in.(<rows' rfq_ids>)`, then by the key's first segment `rfq_number=ilike.<segment>` and `id=eq.<lower(segment)>` when the segment has the form of a uuid, else `rfq_number=eq.<segment>`. A refused lookup (4xx) → 403 `forbidden`; an unavailable one → 503 `auth_unavailable`; these decisions need `SUPABASE_SERVICE_ROLE_KEY` (missing → 500 for that request only). Server call shapes: S210 changed, S226–S229 added. Earlier tests changed: `workers/site/test/gate-support.ts` (the fake upstream returns `rfq_id` and answers the RFQ lookups) and `workers/site/test/gates.test.ts` (read-time file-path cases; two assertions follow the rule) (BA7-37) | The site gate applies the same file-path rule as the storage surface (§4.10.1), at read time |
| DV7-43 | §3.2: files outside the Phase 7 tree stay unchanged; `docs/migration/**` is written by WP7-13 after the gate | `scripts/phase6/cleanup-edits.mjs` gains 24 `KNOWN_MENTIONS` entries for the 12 `DROPPED_FUNCTIONS` lines of `functions/registry.ts` and the 12 matching lines of `test/data-plane/functions/router.test.ts` (one-time edit, owner WP7-12, BA7-27). `workers/site/test/articles-store.test.ts` compares the bucket calls of the concurrent two-store listing as a sorted multiset (the sequential `articles/` listing still makes exactly one public-bucket call). `docs/migration/{PLAN,MANUAL_STEPS,RISKS,COWORK_RUNBOOK}.md` and `docs/migration/specs/{PHASE7_SPEC,README}.md` were written by the spec owner ahead of the gate. G7-m lists each by exact path | The Phase 6 mention scan matches quoted function names and would block the cleanup on the 404 registry of F7-23; the listing order of two concurrent store calls is not fixed; the owner steps needed the runbook before the gate |
| DV7-44 | §3.3 row 3: step 3b is `if (isDataPlanePath(url.pathname)) …`; §3.3 row 12: the T2-only vars join `T2_ONLY_VARS` | Step 3b is `if (isDataPlanePath(url.pathname) \|\| isT2DataPath(url, env)) …`: `isDataPlanePath` matches only the five prefixes of §4.1 and `isT2DataPath` adds `/__t2/` under the T2 runtime guard, so without it `/__t2/*` continues to SEO and the assets as before Phase 7. `T2_DATA_ADMIN` and `T2_DATA_STUB_URL` are a separate exported list `P7_T2_ONLY_VARS` in `workers/ops/scripts/check-bundle.mjs` (and in the site and mail checks), checked as vars and required secrets; the ops and mail checks walk every `env.<name>` block | The earlier test `workers/ops/test/kernel/check-bundle.test.ts:59` pins `T2_ONLY_VARS` exactly (Phase 5 used `P5_T2_ONLY_VARS` the same way); the production router keeps its earlier behaviour for `/__t2/*` |
| DV7-45 | §4.4: exactly the shapes the inventories show, read as PostgREST reads them | Outside the `or=`/`in.()` list grammar of §4.4.3 these differ and fail closed with 400 `PGRST100`: (a) a top-level `is.` filter reads its whole value (`a=is.nullx`), where PostgREST reads `null`/`unknown`/`true`/`false` case-insensitively and ignores the rest; (b) `order=` terms are not trimmed (`order=a, b`, `order=a ,b`), where PostgREST skips spaces and tabs before each term and after a bare column name (not after a `.asc`/`.desc`/`.nulls…` suffix: `order=a.desc ,b` → 400 on both); (c) quoted column names, JSON paths and non-ASCII identifiers in `or=` terms; (d) an `or=` value that does not start with `(` (after spaces and tabs); (e) `select=`, `columns=` and `on_conflict=` are read whole (`select=id)x`), where PostgREST stops at the end of its grammar; (f) a query key without `=` (`?or`, `?title`), which PostgREST ignores | No live call shape sends any of these; aligning them is follow-up FU7-10 |
| DV7-46 | Runbook B.5 and B.2 (Day 0 IDs, D0-16): one preview Access audience; the legacy S3 bucket names and a legacy S3 host in `CAD_INPUT_HOSTS` | The top-level `ACCESS_AUD` holds the two preview audiences (workers.dev and Preview URLs applications); `env.production` holds both followed by `<ACCESS_AUD_API>` until Day 3. `LEGACY_S3_RFQ_BUCKET` = `legacy-rfq-retired` (it only satisfies the required-name check: `LEGACY_AWS_*` stay placeholders, so S3 refuses every legacy request); `LEGACY_S3_ARTICLES_BUCKET` = `odc-articles`; `CAD_INPUT_HOSTS` = the R2 host only. Earlier test changed: `workers/site/test/env-production.test.ts` (production audiences = the preview audiences plus the API audience, instead of exactly two) | Owner hand-off D0-16 (2026-12-10): legacy AWS is retired; an allowed CAD input host must never be a name someone else can register |

Acceptance (2026-12-07): the owner delegated the choice ("choose for me what is best"). Claude accepted DV7-1…DV7-35 and the build amendments of §11.4 on the owner's behalf (OW7-1); PLAN.md §5.7 records them. Where DV7-29…DV7-35 change an earlier row (DV7-27 by DV7-31) or a section of §1–§10, the newer text is current.

Acceptance (2026-12-08): DV7-36…DV7-45 and BA7-26…BA7-39 were recorded by the spec owner under the same delegation (OW7-1) after the adversarial verification of the build and its fix rounds; PLAN.md §5.7 records them with the gate. Where they change an earlier row (BA7-23 by DV7-44 for `/__t2/*`; BA7-24 by BA7-33 and DV7-40) or a section of §1–§10, the newer text is current.

### 11.2 Risks (RISKS.md R-64…R-70 and new)

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R7-1 (R-64) | An authorisation defect in the engine exposes or blocks rows | Medium / Critical | Default deny; hand-written oracle (§5.3) over every table × class × command; conformance with the real client; embedded rows filtered; server tables refuse browsers before any SQL; guard rollback |
| R7-2 (R-65) | Users cannot sign in after C7 | Low / High | Hashes imported and verified (23 of 23 have one); rehearsal sign-in with the owner's own account (OW7-8); reset mail tested; 503 never signs a user out |
| R7-3 (R-66) | D1 dialect or limit gap at runtime (LIKE length, parameters, statement size, collation, Unicode case) | Medium / Medium | §4.4.3 strategies; G7-7 rules tested over the full schema; documented approximations (F7-10) |
| R7-4 (R-69) | SEO output changes with the data source | Low / Critical | Unchanged handler; the 51 cases; the replay test; parity on the production version URL before deploy (OW7-12) |
| R7-5 | The prerender of a build after the pause reads a dead host and ships empty pages | Medium / High | Guard of §4.15.3 and OW7-16 updating `VITE_SUPABASE_URL` in the same step |
| R7-6 | Zone bot protection challenges data-plane requests | Medium / High | OW7-9 check; smoke test |
| R7-7 | Writes reach Supabase after the final copy and are missing in D1 | Low / Low | Freeze at the final copy (jobs deactivated, quote RPC revoked, F7-31); announced window sized from the measured rehearsal (OW7-10); the production upload happens before the freeze, so the window holds only the copy, the deploy, the flips and the smoke test; the delta check before the pause (`run.mjs delta`) counts any other write per table, and the owner decides the replay before pausing |
| R7-8 | Provider secrets for social posting and Xometry review are not at hand | Medium / Low | Routes answer with per-platform errors or 503 until set; no other feature depends on them |
| R7-9 (R-68) | Backups weaken | Low / High | Time Travel 30 days; the final private export; FU7-2 scheduled exports |
| R7-10 (R-70) | Vendor concentration | High / Medium | FU7-2 |
| R7-11 | Combined cutover hides the cause of a failure | Medium / Medium | Stop rule and rollback before the pause; logs per surface (`data <surface> …`) |
| R7-12 | Local-vs-production gaps (SQLite version, limits not enforced locally) | Medium / Medium | Features ≤ SQLite 3.44 (G7-7); size, parameter and function-argument checks in the engine itself; preview acceptance on real D1 |
| R7-13 | A revoked session keeps working in another isolate for up to 60 s | Medium / Low | `invalidate()` in the isolate that revoked; refresh tokens are checked in D1 and fail at once; access tokens live 3,600 s at most; stated in §4.9.6 |
| R7-14 | The read cap differs from the live "Max rows" setting | Low / Medium | The owner reads the live value at OW7-7; one constant (F7-29); SEO parity at OW7-12 |
| R7-15 | A schema fix is needed after the production database was migrated | Medium / Low | Frozen `0001`/`0002` and additive change files (F7-33); `reset-schema.mjs` before C7 |

### 11.3 Follow-ups not built (each needs an owner yes)

| # | Item |
|---|---|
| FU7-1 | Closed: built as the `link` confirmation of §4.9.3 (DV7-27) |
| FU7-2 | Scheduled D1 export and R2 copy to storage outside Cloudflare (R-70) |
| FU7-3 | Rename the `SUPABASE_*` env names and remove `PostgrestDb`, the remote JWT path and the stub PostgREST (after 30 days) |
| FU7-4 | `postgres_changes` events from the writers if Realtime is wanted again |
| FU7-5 | Unicode case folding for `ilike` (normalised search columns) |
| FU7-6 | Delete the paused Supabase project after the Time Travel window; delete `supabase/functions/**` and `supabase/config.toml` with `scripts/phase6/cleanup.sh` |
| FU7-7 | Turnstile on sign-up and recovery (needs a frontend change) |
| FU7-8 | Raise or remove the `MAX_ROWS` cap (F7-29) once the pages that read without a limit page through their data |
| FU7-9 | E-mail intake: attach an e-mailed RFQ to a linked customer row only when its account has proved the mailbox (a consumed `link` or recovery token for that address), else no customer, as the anonymous web path does (DV7-37) |
| FU7-10 | Optional: read the parameters of DV7-45 as PostgREST does (top-level `is.`, `order=` spacing, `select=`/`columns=`/`on_conflict=` end of input, bare keys), each with a parse test |

### 11.4 Build amendments (BA7-n; changes made during the build and its reviews beyond the text above; BA7-1…BA7-25 accepted on 2026-12-07 and BA7-26…BA7-39 on 2026-12-08, each with §11.1)

| # | Amendment | Where |
|---|---|---|
| BA7-1 | `D1_MAX_STATEMENT_BYTES` = 100,000, counted as the UTF-8 bytes of the SQL text ("< 100 KB" read as at most 100,000 bytes), used by the SQL builder's own assertion and the full-schema limit test | `constants.ts`, `sql/*` |
| BA7-2 | `FnContext` adds `driver`, `sessions`, `now()`, `uuid()`; the app fills them per request with the engine's driver, its one per-isolate `SessionChecker`, clock and uuid; partner functions build their auth core from them, so a password change also refuses the partner's old session in that isolate at once | `functions/registry.ts`, `data-plane/app.ts` |
| BA7-3 | `SessionChecker` and `SessionState` live in `data/types.ts`; `data/principal.ts` and `auth/session-token.ts` re-export them | `workers/shared/src/data/types.ts` |
| BA7-4 | `d1SessionChecker` takes an optional `nowMs` seam; a cached answer lives at most min(60 s, time left until the session's `not_after`); `unavailable` is never cached | `auth/session-token.ts` |
| BA7-5 | `t2SeamsAllowed(env: object, url: URL)` (the env interfaces have no index signature) | `data/t2-bridge.ts` |
| BA7-6 | `StorageError` has explicit readonly fields (erasable syntax); constructor order unchanged; it lives in `keys.ts` | `storage/compat/keys.ts` |
| BA7-7 | `handleAuth` takes `AuthRouterOptions` whose mailer is the ops `MailerPort`; `handleStorage` takes `StorageRouterOptions` | `auth/router.ts`, `storage/router.ts` |
| BA7-8 | `handleT2Admin(request, env)`, `handleRealtime(request, o?)`; the WP7-8b handler names of the registry | `t2-admin.ts`, `realtime-stub.ts`, `functions/registry.ts` |
| BA7-9 | `T2FaultMode` and `t2FaultFor(request, env)`: called first for every request, returns null unless `T2_DATA_ADMIN` is `1` and the T2 seams are allowed | `t2-admin.ts`, `app.ts` |
| BA7-10 | `createSiteDataHandler(env)`, the site's in-process handler, installed by `installSiteData` | `workers/site/src/data/inprocess.ts` |
| BA7-11 | Role sets `STAFF`, `STAFF_OR_PARTNER`, `ADMIN_FN` and `roleGate(fc, set, bodies)`: 401 without a user principal or context, 403 outside the set | `functions/auth-gate.ts` |
| BA7-12 | Schema metadata exports `UNIQUE_KEYS` (name, columns, primary, partial predicate). The `cad_jobs` key with NULLS NOT DISTINCT is a unique key plus a partial unique index for rows with a NULL `rfq_id`; an upsert on that key picks the target per row; a violation of the partial index is reported under the key's name; `on_conflict=idempotency_key` alone answers `42P10` | `schema.generated.ts`, `write/upsert.ts`, `sqlErrorShape` |
| BA7-13 | Reload contract: `0000_reset.sql` first clears every SET NULL reference from a kept table to a row outside the export, then keeps exactly the `tenants` and `auth_users` rows that a kept table references; both tables are imported as upserts on the primary key; `kept-checks.json` counts references that cannot be cleared, and the import refuses before the reset (changing nothing) when a kept row is outside the export | `scripts/phase7/lib/sqlgen.mjs`, `import.mjs`, `verify.mjs` |
| BA7-14 | Export: the pre-flight reuses the shared catalog queries; a DSN with port 6543 or with any TLS parameter (also percent-encoded) is refused, so the CA file always applies; verified TLS is asserted before `pg` loads; the auth export also reads `deleted_at`; an added unique key on a new nullable column without a default is not pre-checked (every imported row holds NULL there) | `scripts/phase7/lib/export-core.mjs`, `schema/lib/catalog.mjs` |
| BA7-15 | Transform: refuses a NULL in a NOT NULL column, two accounts whose addresses collide once trimmed and lower-cased, and a live table without a manifest entry; deleted accounts are never linked; production-partner addresses are compared trimmed and lower-cased; a row whose statements exceed one file continues in the next file of the same table (every file ≤ 2 MB); `source` columns that default to `web` are written as `web` | `scripts/phase7/lib/transform-core.mjs` |
| BA7-16 | Storage copy: the key is sent as `apikey` (and as a Bearer token only when it is JWT-shaped); redirects are refused; the manifest carries `cache_control`, passed to the upload; the R2 key follows the storage surface's key rule (empty segments dropped; a refused or colliding name is counted, not copied, and the run exits 1 before the cutover marker); the content type is the stored one when it is a valid header value, else its media type, else `application/octet-stream` | `scripts/phase7/storage-copy.mjs`, `lib/storage.mjs` |
| BA7-17 | Verify reads pages of at most 500 rows and about 8 MB; every wrangler-backed tool takes `--local [--persist-to] [--wrangler-config]`; `--persist-to` must lie outside every git worktree and is required for a local import or storage copy | `scripts/phase7/*.mjs` |
| BA7-18 | The kill-switch takes its revision in the engine's form: one above the larger of the counter and every stored `rev`, the counter row created when missing | `scripts/phase7/lib/flags-sql.mjs` |
| BA7-19 | Hooks: `TableHooks.afterUpdate` and `HookContext.schema` (the engine runs them on update and merge upsert); the `feature_flags` insert revision requires `rev = 0`; a counter catch-up statement keeps `_sequences` at or above every `rev` (engine batch, `feature_flags_sync_batch`, `feature_flags_mark_synced`); flag value equality is jsonb equality and stored values use jsonb key order; rows changed by one multi-row update share one new revision; `updateAfter` exported, `updateClause` and `hookedInsert` stable | `data/hooks.ts`, `rpc/feature-flags.ts` |
| BA7-20 | RPC: `complete_nesting_session` starts with a guard statement (status `cutting` and every stock item still holding the remaining area the call read; up to 3 attempts, then P0001) and uses the request time as `completed_at`; `create_email_rfq` links the inbound e-mail in its last statement, every statement guarded by the e-mail being unlinked; `runBatch`/`runOne` assert the D1 limits (an over-limit statement answers 400 `PGRST100`); RPC foreign-key failures name the key as the engine does | `data/rpc/*.ts` |
| BA7-21 | Engine writes: for every principal but service, a row that Phase A finds existing never takes the insert branch (ignore → no statement; merge → `INSERT … SELECT … WHERE EXISTS … ON CONFLICT DO UPDATE`); a merge upsert checks the update `using` rule in Phase A and answers 42501 before any column guard; payload-only checks (mask markers, `beforeInsert`, encoding) run before Phase A; a partial conflict target's predicate is evaluated in SQL on the written values; inserts into tables with an `afterInsert` hook are represented by a post-batch read; `json_array` is added to the G7-7 function list and `last_insert_rowid()` is not used; enum comparisons follow declaration order | `data/write/*.ts`, `sql/*` |
| BA7-22 | Auth: `AuthAdminError` codes (`user_already_exists`, `user_not_found`, `weak_password`, `validation_failed`); `signAccessToken` is the single signer of the claim set; `siteLocalAuth(env)` keeps one session checker per D1 binding per isolate; a session with `not_after` NULL is never active; a bound rate limiter that throws refuses with 503 `unexpected_failure` (only a missing binding allows the call); a failed `/verify` redirects to the first of `redirect_to`, the redirect stored with the token, `${SITE_ORIGIN}/` that passes the redirect check; partner accounts are created without user metadata | `data-plane/auth/*.ts`, `shared/src/auth/session-token.ts`, `site/src/auth/supabase-jwt.ts` |
| BA7-23 | Data plane wiring: on `/functions/v1` a refused bearer is the anonymous principal (the function's role gate answers 401) and an unavailable session check answers 503; on `/storage/v1` a refused bearer answers 401 `InvalidJWT`; a preflight is an `OPTIONS` with `Origin` and `Access-Control-Request-Method` (204, allow lists only for `DATA_CORS_ORIGINS`), any other `OPTIONS` goes to the surface; CORS headers also on 503 answers; the site routes `/__t2/*` to the data plane only under the T2 guard, and otherwise to SEO and the assets as before Phase 7 (DV7-44 replaces the 404 first recorded here); the site without `DB` answers in-process REST with 503 `PGRST000`; the Realtime 426 carries `Upgrade: websocket`; the T2 stub bridge asks `POST <stub>/__stub/data-override` first; `D1Db` passes `onConflict` through, runs RPCs as server calls and treats `ilike` as a literal match; `LEGACY_DATA_ORIGINS` appears once in each of the three bundles (G7-i allow-list) | `data-plane/*.ts`, `shared/src/data/*.ts`, `workers/site/src/data/*`, `ops/src/db/d1.ts` |
| BA7-24 | Ported functions: (a) `leads-api` writes activity into `lead_activity.details` `{old_value?, new_value?, performed_by}`, escapes `%`, `_` and `\` in search, and pages its statistics past 1,000 rows; (b) manual collector runs are one per UTC minute (`growth.hn:manual:<slot>`, `growth.reddit:t<N>:manual:<slot>`, trigger `dashboard`; a second click in that minute answers `queued 0`; the answer adds `run_id`); (c) `reddit-collector` without `?subreddit` answers 400, an unreachable source 502, `totalNewLeads` counts inserted rows; (d) `generate-daily-article` claims the next article-queue job, records its model call on a `content_daily:manual:<uuid>` run, answers 502 on failure, 404/409/400 for an unknown, processed or malformed title id; (e) `generate-sitemap` answers the XML as live, leaves out `contentPages`, adds `stats.monitoredUrlsSynced`, stores the R2 object as `application/xml` with `max-age=3600`; (f) `translate-article` submits IndexNow on every call with the English URL and every requested language that exists afterwards (Phase 5 language segments), `indexing` = `{indexnow: bool}`, 502 when no language succeeded; (g) `post-to-social-media` answers 502 with the joined platform errors when none succeeded, `errors` is always an array, its hashtag call is recorded on a `content_daily:social:<uuid>` run; (h) an unexpected handler failure answers 503 `{"error":"Temporarily unavailable"}`. Telegram: commands `/<name>_<argument>`, `/keywords`, one help text for leads and tenders, updates from other chats ignored with 200, a missing webhook secret refuses every update, a failed command answers "Temporarily unavailable. Nothing was changed; try again in a minute." CAD: STEP unfolding goes only to the CAD Container through the Phase 5 compat path (no unfold-service fallback; without a Container STEP answers 422 `unavailable` and the PDF is the basic drawing); `file_url` must be https on `CAD_INPUT_HOSTS` with at most 3 re-checked redirects | `data-plane/functions/*.ts`, `src/cad/pdf-builder.ts` |
| BA7-25 | Frontend and build: `dataBaseUrl()` builds its env object from four static `import.meta.env` reads (a bare `import.meta.env` would inline every `VITE_*` variable); `cf-site-production.yml` sets no `VITE_DATA_PREVIEW_HOSTS` (a production version is never served on a preview alias; §3.3 row 15 applies to `cf-preview.yml` only); G7-e adds a canary build that proves a denylisted `VITE_*` value never reaches the bundle | `src/integrations/supabase/data-url.ts`, `.github/workflows/cf-site-production.yml`, G7-e |
| BA7-26 | Session reads (§4.9.6): `d1SessionChecker` shares no pending read between calls; only settled `{state, expiresMs}` entries are shared; reads are numbered as they start (a read older than the latest `invalidate()` never caches, an older read never replaces a cached answer whose read started later); the TTL counts from the start of the read and a read that outlasts it caches nothing. In local mode `verifySupabaseJwt` runs each request's own verification and shares only settled results. The remote path keeps its shared pending verification (spec-owner decision of 2026-12-07: transitional, used only while `AUTH_JWT_SECRET` or `DB` is not bound). The test "concurrent checks of one session each run their own read; the settled answer is then shared" replaces the earlier sharing test | `workers/shared/src/auth/session-token.ts`, `workers/shared/src/auth/supabase-jwt.ts`, `workers/shared/test/auth/session-token.test.ts` |
| BA7-27 | Phase 6 mention scan (G7-f): `KNOWN_MENTIONS` gains 24 entries, one per line: the 12 `DROPPED_FUNCTIONS` lines of the function registry and their 12 mirrors in the router test, with the reason "Phase 7 404 registry of dropped functions (F7-23)"; an entry matches the exact trimmed line text in its one file, so an edit of those lines updates the list. One-time edit by WP7-12 (spec-owner decision of 2026-12-07), listed in G7-m (DV7-43) | `scripts/phase6/cleanup-edits.mjs` |
| BA7-28 | Conformance and T2 (WP7-11 hand-over): the server-shapes suite runs every server call shape and asserts the PostgREST error the shape gets against the schema where the call names a target the schema lacks (`EXPECTED_ERRORS`: 42P10, PGRST202, 42703; listed as follow-ups in PLAN.md §5.7); for ops-primary T2 runs the harness writes `<tmp>/ops/t2-entry.mjs`, which re-exports ops and sends `/__t2/data` to `handleDataPlane` (no production change). The §3.3 row 10 edits (DV7-20): `web.t2.ts` seeds the `auth_users` rows of the staff and admin ids (`feature_flags.updated_by` references them on D1); `post-order.t2.ts` dates the seeded order now (the dispatcher's 30-day window) and seeds the derived `stock_items` areas and remaining quantity; `p5-collectors.jobs.ts` uses uuid seed ids and compares `last_scanned_at` by instant; `p5-content.jobs.ts` maps non-hex id letters to `f`, asserts the sitemap object in R2 and through the site instead of the stub storage module, and lowers the article bound to 2+12+1+14 (the back-filled translation may land later on local D1); `p5-xometry.jobs.ts` waits for the token alert of the same tick before counting exactly one. `PROFILES` as DV7-38; the four G7-b profiles run one after another | `workers/ops/test/compat/**`, `workers/site/test/integration/harness.mjs`, `workers/ops/test/t2/{web,post-order}.t2.ts`, `workers/ops/test/t2-jobs/p5-{collectors,content,xometry}.jobs.ts`, `workers/ops/src/data-plane/t2-admin.ts` |
| BA7-29 | Multipart uploads (§4.10.3): the data plane's own parser instead of the platform's `formData()`, which refuses the part named `""` that storage-js uses for every upload; file-part, type and `cacheControl` rules, limits unchanged, new 400 refusals (more than 32 parts, a header block over 8 KiB, other transfer encodings, folded or LF-only header lines, no close delimiter, bytes after a delimiter), 415 for a non-printable part type; names returned as sent; only ops `upload.ts` imports it, so the site and mail bundles are unchanged | `workers/shared/src/storage/compat/multipart.ts`, `workers/ops/src/data-plane/storage/upload.ts`, `workers/shared/test/storage/compat/multipart.test.ts`, `workers/ops/test/data-plane/storage/upload.test.ts` |
| BA7-30 | Low-stock alerts (DV7-41): `openLowStockAlerts` selects `alert_status` and `resolved_at` (open = `alert_status` in `active`, `acknowledged` and `resolved_at` NULL) and takes `base_unit` from `materials`, so the post-order reorder step reads D1 and the run closes; the seed and the column tests follow the schema | `workers/ops/src/db/repos/stock.ts`, `workers/ops/test/post-order/{seed-data.ts,workflow.test.ts,low-stock-schema.test.ts}`, `workers/ops/test/db/repo-columns.test.ts` |
| BA7-31 | Lists and typed containment (§4.4.3): `or=` terms and `in.()` lists are read with PostgREST's list grammar (quoting only at the start of a value, `{…}` values read whole, `(` and an inner `"` ordinary, the parameter read up to the closing `)`, spaces and tabs skipped where PostgREST skips them, `is` values never unquoted, an empty `in` list false); `cs` compares typed members (NULL elements never match; JSON types agree, integer and real one type, null matches null). Behaviour changes: `%M8 (A2)%`-style search text in `or=()` answers 200 with the first term ending at the first `)`; `in.(a,())` is `['a','(']`; `or=(a.eq.(x)` reads `(x`; spaced `or=` lists are accepted; `in.( a)` is `['a']`, `in.( )` and `in.("")` are empty; `or=(a.is."null")` → 400. No deviation row for the text after the closing `)`: it is read as PostgREST reads it | `workers/shared/src/data/query/{ast,parse-filters}.ts`, `workers/shared/src/data/sql/build-read.ts`, `workers/shared/test/data/engine/{parse,operators,read}.test.ts` |
| BA7-32 | Storage copy keys (§4.18, refines BA7-16): a name holding `?`, `#` or `%`, a key that ends in a space, and U+2028 or U+2029 are refused as keys wrangler cannot send unchanged (counted as not a valid storage key, not copied, exit 1, so `run.mjs final` stops before the cutover marker); a `--local` copy of a name with a space or a non-ASCII character fails its read-back; stated assumption: the R2 API decodes a path escape once and keeps `+` | `scripts/phase7/lib/storage.mjs`, `scripts/phase7/README.md`, `scripts/phase7/test/storage-plan.test.mjs` |
| BA7-33 | Ported functions (adds to BA7-24): (d) `generate-daily-article` answers a slug conflict with 502 `slug_conflict` (checked before the model call and again through the insert's unique key; the run closes failed with `slug_conflict`, with no model call when the pre-check fires; the queue job is released through `mark_queue_job_failed`; no `article_generation_logs` row and no `mark_queue_job_completed`; the title stays unprocessed; reuse of an existing `(slug, language)` row stays limited to the Phase 5 `content-daily` Workflow step); `send-user-email` mailbox form and size limits (§4.11 row 28, DV7-40) | `workers/ops/src/data-plane/functions/{content,send-user-email}.ts`, `workers/ops/test/data-plane/functions/{content,content-engine,send-user-email}.test.ts` |
| BA7-34 | Update check after a key change and customer-account links (§4.6.3, §4.6.4, §4.10.1): the update-check guard covers each row by its key after the UPDATE and by its key as it was; the `customers.user_id` column guard (staff only may link to another account); a number counts as a file-key prefix only as the key's whole first segment and only while no other RFQ carries it or has it as its id; the `rfq-files` read rule applies the same clauses (`fpathMatches` with a required third argument `numberHolders`, `FpathRfq` exported, `rfqFileVisibleVia` reads the holders as the service principal); matrix candidates `tadm_linked_self` and `tadm_linked_foreign` | `workers/shared/src/data/write/update.ts`, `workers/shared/src/data/policy/{guards,rules}.ts`, `workers/shared/src/storage/compat/buckets.ts`, `workers/shared/test/data/policy/**`, `workers/shared/test/storage/compat/buckets.test.ts` |
| BA7-35 | Auth (§4.9.3, §4.9.6): redirect targets limited to `/reset-password` and `/` on every accepted host (recover, the `/verify` success re-check and error redirect, the sign-up link); `PUT /auth/v1/user` and logout read the caller's session in D1 and run behind a live-session guard statement (403 `session_not_found`, nothing written); the password grant creates the session only while the stored hash equals the verified one and the user is not deleted, and its cost < 10 rehash is also conditioned on `deleted_at IS NULL`; `/verify` creates the session from a token that is live when the batch runs, then consumes the token for that session's user, and every later statement depends on that session row | `workers/ops/src/data-plane/auth/{redirects,router,sessions,link}.ts`, `workers/ops/test/data-plane/auth/{live-session,password-grant,verify,recovery,redirects,sessions}.test.ts` |
| BA7-36 | Storage request bodies (§4.10.3): one copy per body in a resizable buffer that grows with the bytes read; a declared length is only the upper bound and is never allocated ahead; a declared length over the limit is refused before reading; more bytes than declared are refused like an over-limit body, fewer give what arrived; `cacheControl` is read only up to 64 bytes; every body is a view into a resizable buffer (workerd accepts it at the current compatibility date; re-run the T2 data profile when the date is raised); a test proves that no chunk is kept once it is copied | `workers/ops/src/data-plane/storage/{objects,upload}.ts`, `workers/ops/test/data-plane/storage/{read-body,objects}.test.ts` |
| BA7-37 | E-mail intake and read-time file-path rules: `create_email_rfq` attaches only to an unlinked row or one whose account has the row's address (§4.7.2, DV7-37); the `FPATH` id branch counts only while no other RFQ has that id as its number in any letter case (§4.6.1); `numberHolders` also holds every RFQ whose number equals the RFQ's id, and the number branch is still evaluated when the id prefix is refused; the site's presign-download and delete gates apply the rule at read time (DV7-42; server call shapes S210 changed, S226–S229 added) | `workers/shared/src/data/rpc/public-rfq.ts`, `workers/shared/src/data/policy/rules.ts`, `workers/shared/src/storage/compat/buckets.ts`, `workers/site/src/auth/{db,gate}.ts`, `workers/site/test/{gate-support.ts,gates.test.ts}`, `workers/ops/test/compat/fixtures/server-call-shapes.json`, `workers/shared/test/data/rpc/public-rfq.test.ts` |
| BA7-38 | Partner credential functions (§4.9.5, §4.11 rows 5 and 33): both read the staff caller's session in D1 after the role gate and run their batch behind the live-session guard (401, nothing written, when the session is not live); `update-partner-password` adds the partner-only guard statement (404, the whole batch aborted, revocation included); exports `CallerSession`, `callerSessionLive`, `createUserAsCaller`, `PartnerPasswordOutcome`, `setPartnerPasswordAsCaller`, and from `sessions.ts` `sessionLiveInD1` and `LiveSessionCall`; `isPartnerOnlyUser` evaluates one SQL condition; `setPasswordAsCaller`, added during the fix rounds, is removed again (no caller); a T2 data case resets a partner's password through the relative function URL | `workers/ops/src/data-plane/auth/{admin,sessions}.ts`, `workers/ops/src/data-plane/functions/partner-auth.ts`, `workers/ops/test/data-plane/auth/admin.test.ts`, `workers/ops/test/data-plane/functions/partner-auth.test.ts`, `workers/ops/test/t2-data/data-plane.data.ts` |
| BA7-39 | RFQ numbers held by one RFQ, RFQ ids kept (§4.3.6, §4.6.3, §4.6.4, §4.7.1, §4.18): the unique value rule on `rfqs.rfq_number` (409 `23505` `rfqs_rfq_number_key`, every non-service principal; `''` counts as no number) and its guard-statement mechanics (`UniqueValueRule`, `UNIQUE_VALUE_RULES`, `uniqueValueRulesFor`; `applicableValueRules`, `valueRuleRows`, `valueRuleGuard`, `valueOf`; `SqlFailureContext.uniqueGuard`); the `rfqs.id` column guard (no exempt class); daily numbering that skips taken numbers and ids (`freeRfqNumberCtes()`, `RFQ_SUFFIX_MAX_DIGITS` = 18; `dailyNumberSql` unchanged for PO numbers; the behavioural spec `memory-rpc.ts` and the `rpc.json` vectors unchanged); the two non-unique `rfq_number` indexes; the three file-key counts of `verify.mjs`; engine cases (a kept number is pinned against a concurrent renumbering; a row that fails the insert or update check answers 42501 before its number is judged) and the review cases of §5.3; a T2 data case. The minimal policy harness is stricter than the engine for a non-canonical form of the row's own id and for an upsert conflicting on `rfq_number` (both refuse or keep the id) | `workers/shared/src/data/policy/{guards,rules}.ts`, `workers/shared/src/data/write/{guard,insert,update,upsert}.ts`, `workers/shared/src/data/errors.ts`, `workers/shared/src/data/rpc/public-rfq.ts`, `scripts/phase7/schema/additions.json`, `workers/ops/migrations/0001_schema.sql`, `scripts/phase7/{verify.mjs,README.md}`, `scripts/phase7/test/{import-plan,schema}.test.mjs`, `workers/shared/test/data/engine/{value-rules,errors}.test.ts`, `workers/shared/test/data/policy/{columns,review}.test.ts`, `workers/shared/test/data/policy/harness/mini-engine.ts`, `workers/shared/test/data/rpc/public-rfq.test.ts` |

---

## 12. Traceability (PLAN task → work package → acceptance → gate)

| PLAN task | Work package | Acceptance | Gate rows |
|---|---|---|---|
| P7-1 schema port | WP7-1, WP7-4 | schema tests, vectors | G7-f, G7-g, G7-a |
| P7-2 authorisation | WP7-3, WP7-2 | policy matrix | G7-a, G7-c |
| P7-3 auth replacement | WP7-5 | auth suites, conformance auth group | G7-a, G7-c, G7-b (profile `data`) |
| P7-4 Realtime | WP7-7, WP7-10 | stub and poll tests | G7-a, G7-b, G7-e |
| P7-5 storage | WP7-6, WP7-9 | storage suites, storage copy plan | G7-a, G7-c, G7-f |
| P7-6 remaining edge functions | WP7-8a, WP7-8b | function suites | G7-a, G7-c |
| P7-7 frontend data layer | WP7-10, WP7-2, WP7-7, WP7-11 | conformance (343 calls) | G7-c, G7-e |
| P7-8 data migration and cutover | WP7-9, WP7-12, WP7-13; OW7-n | tool tests; C7 smoke | G7-f; OW7-15, OW7-19 |

---

## Appendix C — Critique log

First version (2026-12-06): design only, critique pass pending.

Second version (2026-12-06): an independent review in three lenses (security, compatibility with the unchanged clients, delivery in one week) raised 62 findings (16 security, 24 compatibility, 22 delivery; the compatibility and delivery lenses number their findings independently, so `P7R-01` exists in both). Every finding was checked against the evidence; all 62 were accepted and the public sections are corrected in place (new F7-28…F7-33, DV7-16 replaced, DV7-27, DV7-28, R7-13…R7-15, FU7-8; FU7-1 closed). Where a finding offered alternatives, the disposition names the one chosen. A last pass checked IDs, file ownership (every file of §3.2 has exactly one owner), dependencies (§3.1) and that every inventory item (343 frontend calls, 20 direct fetches, 34 edge functions, 36 live functions plus the agent-layer functions, 23 live triggers, 10 cron jobs, 5 bucket groups) has a row.

## Appendix D — Review dispositions

Security lens:

| ID | Disposition | Where |
|---|---|---|
| SEC-1 | fixed: the quote RPC never links or updates a customer row; a signed-in caller uses its own row or gets a new one, an anonymous caller is attached only to an unlinked row; `customers.email` guarded; sign-up links an existing unlinked row only after a mailed `link` token is opened; tests for the three paths | F7-11, §4.7.1, §4.6.3, §4.8 row 2, §4.9.3, §5.3, §5.4, DV7-27 |
| SEC-2 | fixed: M1 shows a marker for a stored secret and keeps the stored value when a write carries `null`, `''` or the marker (PATCH and upsert); replayed settings-page save in the matrix | §4.6.3, Appendix P §P-4, §5.3 |
| SEC-3 | fixed: public text states rules only; the live-only function names and the former DV7-16 moved to Appendix P; DV7-23 without a rule summary; defect wording removed from §4.3.6 and §4.8 row 3; G7-l scans for the extra phrases | §4.11, §11.1, §4.3.6, §4.8, G7-l |
| SEC-4 | fixed: `FPATH` (path starts with the RFQ's id or number) on every non-staff `rfq_files` insert and in the `rfq-files` read rule; `rfqs.rfq_number` guarded so a customer cannot borrow another RFQ's number (found in the consistency pass) | §4.6.1, §4.6.2, §4.6.3, §4.10.1, §5.3 |
| SEC-5 | fixed: `DATA_RATE_LIMIT_PUBLIC` counts only anonymous `create_public_rfq` calls; follow-up inserts bounded by `RECENT`/`ANONFILE`/`ANONORD`; conformance case with 20 files and a direct order | F7-12, §4.1, §4.7.1, §4.17, §5.4 |
| SEC-6 | fixed: column rules are value guards with the agent-layer semantics; `content_type` not guarded; duplicate flow tested | F7-28, §4.6.3, §4.6.4, §5.3 |
| SEC-7 | fixed: no account lockout; password grant limited per IP and per (e-mail, IP); dummy bcrypt compare on unknown e-mails; recovery work in `ctx.waitUntil` | F7-30, §4.9.3, §4.9.4, §5.7 |
| SEC-8 | fixed: a password change revokes the user's other sessions, their refresh tokens and unused one-time tokens in one batch; `setPassword` revokes all; `SessionChecker.invalidate`; 60 s cross-isolate window stated | §4.5, §4.9.3, §4.9.5, §4.9.6, R7-13, §5.4 |
| SEC-9 | fixed: `update-partner-password` acts only on a partner-only user (`isPartnerOnlyUser`), else 404; it revokes the partner's sessions; `create-partner-auth-user` never reuses an account | §4.9.5, §4.11 rows 5 and 33, §5.4, WP7-8b |
| SEC-10 | fixed: redirect hosts are `www`, an active tenant slug from D1 (reserved labels excluded) and exact extra hosts; no port, no userinfo; path rule not added (every page of an allowed host is the app) | §4.9.3, §4.1, §5.7 |
| SEC-11 | fixed: `t2SeamsAllowed()` refuses every T2 seam when a production-only binding is bound or the host is not loopback; the stub URL must be loopback | G7-9, §5.5, §4.9.3 |
| SEC-12 | fixed: `dataBaseUrl()` at the 13 page call sites (the pinned `leads-api-callers` test stays green by changing only `LeadMonitorPage.tsx:83`, so no DV for it); a production rebuild right after the pause; bundle grep in G7-e | F7-32, §4.15, §3.3 row 14b, OW7-16, G7-e, DV7-28 |
| SEC-13 | fixed: partner updates of `orders` keep `rfq_id`, `customer_id`, `tenant_id`, `total_amount`, `currency` unchanged | §4.6.2, §4.6.3, §5.3 |
| SEC-14 | fixed: service only with a key of ≥ 32 characters, a constant-time `apikey` match and no other bearer; a user bearer resolves to the user | F7-5, §4.5, §4.13, §5.7 |
| SEC-15 | fixed: upserts split new and existing rows in Phase A and run two guard statements (insert check, update check) | §4.4.6, §4.6.4, §5.3 |
| SEC-16 | fixed: `read -rs` in the runbook; the tools refuse credentials given as arguments | §4.18, OW7-7 |

Compatibility lens:

| ID | Disposition | Where |
|---|---|---|
| P7R-01 | fixed: as SEC-12 | F7-32 |
| P7R-02 | fixed: `canonicalTimestamp` accepts a date alone and a time without seconds; codec and conformance cases | §4.3.2, §5.2 |
| P7R-03 | fixed: as SEC-2 (marker plus keep rule, no 42501 on the bulk save) | §4.6.3 |
| P7R-04 | fixed: as SEC-6 | §4.6.3 |
| P7R-05 | fixed: as SEC-5; 429 `PGRST429` row added | §4.4.8 |
| P7R-06 | fixed: the site route and the ops app catch every failure and answer 503 in the surface's error shape | §4.14, §5.4, §5.7 |
| P7R-07 | fixed: the recovery link is built on the origin of the checked redirect; the issuer stays fixed | §4.9.3, §5.4 |
| P7R-08 | fixed: H-upd excludes `feature_flags`; H-flags spelled out as the trigger and `memory-rpc.ts`; 403 `42501` for immutable key and delete | §4.8 |
| P7R-09 | fixed: `ColumnMeta.precision/scale` (before the wave-0 freeze), `roundNumeric` on every write path, `22003` | §4.2, §4.3.1, §4.3.3, §4.4.8 |
| P7R-10 | fixed: embeds allowed in the select after a write (post-batch read with SELECT rules); server call shapes in the conformance suite | §4.4.6, §5.4 |
| P7R-11 | fixed: `cs` with an object operand on json columns (recursive containment); server shapes include the click-tracking path | §4.4.3, §5.4 |
| P7R-12 | fixed: escape-aware pattern parsing; literal matches use equality without a length cap; long `_`-only patterns use `length`/`substr` | §4.4.3, §5.2 |
| P7R-13 | fixed: no new unique key on `orders`; `create_order_from_quote` uses one guarded `INSERT … SELECT … WHERE NOT EXISTS` | §4.3.6, §4.7.2, §5.7 |
| P7R-14 | fixed: `MAX_ROWS = 1000` (Supabase default) as an engine constant; the owner reads the live value at OW7-7 | F7-29, §4.4.4, OW7-7, R7-14, FU7-8 |
| P7R-15 | fixed: `SessionChecker.invalidate()` called by logout, refresh-reuse revocation and password changes; the window elsewhere stated | §4.5, §4.9.6 |
| P7R-16 | fixed: `cs`/`ov` yield NULL for a NULL column, so `not.` forms exclude it | §4.4.3, §5.2 |
| P7R-17 | fixed: export and import in `created_at, pk` order; checksums independent of order | §4.18 |
| P7R-18 | fixed: G7-7 lists every construct the spec uses and the 127-argument limit; wide objects are `json_insert` chains | G7-7, §5.2 |
| P7R-19 | fixed: G7-i greps `\.supabase\.co([^m]\|$)` | G7-i |
| P7R-20 | fixed: as SEC-7 | F7-30 |
| P7R-21 | fixed: PDFs get no CSP (Chrome's viewer does not render in a sandboxed document); checked in Chrome at OW7-8 | §4.10.2, OW7-8 |
| P7R-22 | fixed: the mail handler is service-only and imports neither `principal.ts` nor `jose` | §4.13, G7-h |
| P7R-23 | fixed: DV7-16 records the Realtime placement | §11.1 |
| P7R-24 | fixed: (a) the RPC row no longer credits a repository migration (both repository-only migrations are dispositioned in §4.3.6); (b) the transform links unlinked customer rows of existing accounts once and prints the count | §4.7.1, §4.3.6, §4.18, F7-11 |

Delivery lens:

| ID | Disposition | Where |
|---|---|---|
| P7R-01 | fixed: as SEC-12, plus the post-pause production rebuild | OW7-16 |
| P7R-02 | fixed (variant): the production upload moves before the freeze; the freeze deactivates the pg_cron jobs and revokes the quote RPC (chosen over a role-level read-only setting, whose effect on pooled API connections is uncertain); `run.mjs delta` and `diff.mjs` before the pause; R7-7 corrected; window sized from OW7-10 | F7-31, §4.18, OW7-10…OW7-16, R7-7, DV7-15 |
| P7R-03 | fixed: one `REPEATABLE READ READ ONLY` transaction for every read; `pg` 8.23.1 pinned; port 6543 refused; TLS with the project CA, never unverified | §4.18, OW7-7 |
| P7R-04 | fixed: checksum lines sorted by PK in UTF-8 byte order before hashing; `COLLATE "C"` on text keys in the export | §4.18, §5.7 |
| P7R-05 | fixed: the six seed values written out and asserted as literals | §4.3.5, WP7-1 |
| P7R-06 | fixed: rollback rows 2 and 3 rewritten (version ids recorded at OW7-12/OW7-16; full return in eight ordered steps) | §9.4 |
| P7R-07 | fixed: as compatibility P7R-07 | §4.9.3 |
| P7R-08 | fixed: as SEC-5 | F7-12 |
| P7R-09 | fixed: `0001`/`0002` frozen after OW7-5; additive change files; `reset-schema.mjs` before C7 | F7-33, §4.3.5, §4.18, OW7-8 |
| P7R-10 | fixed: Day 0 for the build and the owner rows that do not need the merge; only OW7-5 onwards waits for the merge | §9.3, §10 |
| P7R-11 | fixed: the site forwards `/auth/v1` and user-bearer REST to ops when its secret is missing; OW7-12 lists the site secrets; OW7-15 adds a staff `/api/*` call and a customer presign | F7-14, §4.13, OW7-12, OW7-15 |
| P7R-12 | fixed: WP7-9 depends on WP7-2's `codec.ts`, delivered first; erasable syntax only; the timestamp functions live in `codec.ts` (no runtime import); G7-f imports it in plain Node | §3.1, §3.2, §4.3.3, G7-f |
| P7R-13 | fixed: the append path is for text columns only; over-long json or array values fail the transform | §4.18 |
| P7R-14 | fixed: child output captured and never echoed; `safety.test.mjs` with a fake wrangler | §4.18, §5.7 |
| P7R-15 | fixed: export pre-flight (duplicate groups and NULLs of added unique keys, catalog diff); unknown exported keys fail the transform | §4.18 |
| P7R-16 | fixed: the fixture filter is `!dead_code && kind !== 'wrapper_definition'` (343) with per-kind counts; realtime and client-property entries exercised | §5.4 |
| P7R-17 | fixed: O-14 replaces the role row with one `UPDATE` | §9.1 |
| P7R-18 | fixed: queues checked empty at OW7-11; `purge-kv.mjs` empties `SEO_CACHE` after the final copy | OW7-11, OW7-13, §4.18 |
| P7R-19 | fixed: `run.mjs final --after-cutover` passes the flag through; rollback row 1 names it | §4.18, §9.4 |
| P7R-20 | fixed: OW7-7 prerequisites; OW7-16 fallback when no pause is offered; OW7-17 Resend webhook check | OW7-7, OW7-16, OW7-17 |
| P7R-21 | fixed: `functions/campaign.ts` is a one-route Hono adapter around the frozen `handleSendCampaign` | §4.11 row 23, WP7-8a |
| P7R-22 | fixed: as compatibility P7R-22 | §4.13 |

Rejected: none.
