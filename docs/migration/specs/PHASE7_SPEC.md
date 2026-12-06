# Phase 7 build spec: Supabase replaced by a compatible data plane on Cloudflare (D1, R2, Workers)

Status: build specification (design only) · 2026-12-06 · first version, critique pass pending · nothing here is built, committed, deployed or applied.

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
| Live: duplicates of `marketing_campaign_recipients` on `(campaign_id, subscriber_id, sequence_number)` and on `(campaign_id, subscriber_id)` | 0 and 0; no NULL `sequence_number` (the unique key of §4.3.6 can be created on the imported data) |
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
| G7-7 | D1 dialect: generated SQL uses only `json_object`, `json_group_array`, `json_each`, `json_extract`, `json_valid`, `json_type`, `json_array_length`, `json`, `json_set`, `json_remove`, `instr`, `lower`, `length`, `substr`, `coalesce`, `strftime`, `CASE`, `EXISTS`, `IN`, `LIKE … ESCAPE`, `GLOB`, CTEs, `INSERT … ON CONFLICT … DO UPDATE/NOTHING`, `RETURNING`; no transaction statements; at most 100 bound parameters and 100 KB per statement; LIKE/GLOB patterns at most 50 bytes; no compound SELECT; every multi-statement write is one `batch()` | CF §1.1, §1.3, §1.8 |
| G7-8 | Logging: prefixes `[microns-site]`, `[microns-ops]`, `[microns-mail]`; one line per data-plane request `data <surface> <table or function> <method> <status> <ms>`; never a query string, filter value, body, token, cookie, password, e-mail address or storage path | P2 G-7 |
| G7-9 | The in-process interceptor (§4.13) is never active outside workerd unless a test installs it explicitly; the T2-only vars `T2_DATA_ADMIN` and `T2_DATA_STUB_URL` never appear in a production configuration (the bundle checks refuse them) | P4 §6.4 |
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
| D7-12 | The 10 pg_cron jobs run from the ops schedule table on D1; the Phase 5 per-job flags are kill-switches seeded ON; no 7-day parity windows; Supabase crons stop when the project is paused at cutover, right after the final copy, so the two never both run jobs | §4.16, §9 |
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
| F7-5 | The service principal exists only in-process: the interceptor grants it when the request's `apikey` header equals the Worker's in-process service key (constant-time compare). The public data plane never grants it, whatever the request carries | Least privilege; an outbound fetch of a URL a user supplied (scrapers) cannot become a service call, because it cannot set that header |
| F7-6 | One cutover window C7 combines the Phase 3 `www`/apex/wildcard flip with the data cutover; there is no dual-backend mode and no flag `data.backend` | Before the flip nothing in production uses the Workers, so they can run on D1 from their first deploy; a Worker on Supabase and a frontend on D1 (or the reverse) would split writes; rollback stays the Phase 3 record flip (D7-15) |
| F7-7 | The runtime URL rule of D7-4 is active only when the build variable `VITE_DATA_SAME_ORIGIN` is `1`: the preview workflow always sets it, the production workflow sets it once the repository variable `DATA_CUTOVER` is `done`, Vercel never sets it | Vercel and the pre-cutover production build keep talking to Supabase, so the Vercel rollback of D7-15 works and merging changes nothing on Vercel (G7-3) |
| F7-8 | New EU bucket `microns-storage` (binding `STORAGE_FILES` on ops and site), not a prefix in `microns-private` | Objects that may be served publicly are isolated from the private archive (raw e-mail, CAD inputs): a path-handling defect in the storage surface can never reach those objects |
| F7-9 | Canonical timestamp = the PostgREST JSON output with session time zone UTC: `YYYY-MM-DDTHH:MM:SS[.f]+00:00`, fraction of 1–6 digits without trailing zeros. It sorts correctly as text (§4.3.2) | Imported values need no conversion; responses equal what the app received; the 51 SEO cases and the replay test (§5.6) compare equal |
| F7-10 | `numeric` is stored as REAL and returned as a JSON number; text `ORDER BY` uses `COLLATE NOCASE` then the binary order; `ilike` folds ASCII only; `%term%` patterns use `instr()` (§4.4.3, §4.4.4) | D1 has no decimal type, no ICU and a 50-byte LIKE limit; values compare equal after `JSON.parse`; volumes are small |
| F7-11 | Ownership of customer rows is by `user_id` only. E-mail matching happens once, at sign-up (hook S1, D7-9) and in the quote RPC (`create_public_rfq`), never in a row predicate | Sign-up does not prove an e-mail address (D7-9 keeps it auto-confirmed), so row ownership rests on the account id; the linking at sign-up keeps existing customers' rows attached |
| F7-12 | The public quote flow's follow-up writes (file references, direct-order row) are accepted only for an RFQ created at most 30 minutes earlier, with the column constraints of §4.6 | The same rule as the Phase 2 upload gate (`workers/site/src/auth/gate.ts:395-437`); the quote form needs these writes (`src/components/quote-form/MultiStepQuoteForm.tsx:495, :510, :542`) |
| F7-13 | Hooks run in the engine (JavaScript and SQL inside the write statements), not as SQLite triggers | Imports write raw SQL and must not fire hooks (checksums stay exact); every API write path (REST, `Db`, RPC helpers) goes through the engine |
| F7-14 | `AUTH_JWT_SECRET` is an optional env field checked where it is used (missing → the auth surface answers 503), not in `secrets.required` | Convention DV-9 (a listed secret that does not exist blocks every deploy); the pinned `secrets.required` tests stay as written |
| F7-15 | Refresh token = `<id>.<mac>` with `id` 16 random bytes and `mac` = HMAC-SHA256(`AUTH_JWT_SECRET`, `rt:` + id), both base64url; D1 stores the id, the SHA-256 of the token, the parent id and the state | Stored hashed (D7-9); within the 10 s reuse grace the engine can return the same child token by recomputing its MAC, as GoTrue does, without storing it |
| F7-16 | The per-job flags are seeded ON in D1 (D7-12); `scripts/phase7/flags.mjs off|on` is the kill-switch the runbook uses to hold the jobs off during rehearsals and until the Supabase pause | Rehearsal imports must not run jobs with side effects (Telegram alerts, IndexNow, e-mail) next to the live pg_cron jobs |
| F7-17 | The production build made at C7 prerenders from Supabase (still live, data equal to the final copy); every later build prerenders from `https://www.micronshub.eu` | The prerender needs a data source the build machine can reach before `www` serves the Worker |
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

Until C7 nothing in production uses the Cloudflare Workers; the preview runs on D1 loaded by a rehearsal copy. At C7: final copy → production site version built with `VITE_DATA_SAME_ORIGIN=1` → DNS flips (Phase 3 S12–S14) → smoke test → Supabase paused → per-job flags on. Rollback before the pause is the Phase 3 record flip back to Vercel; after the pause it is restoring the project first (§9.4).

---

## 3. Layout and file ownership

### 3.1 Work packages (one builder each; files disjoint; details and acceptance in §6)

| WP | Name | Wave | Depends on |
|---|---|---|---|
| WP7-0 | Contracts (types, signatures, throwing stubs, package pins) | 0 | — |
| WP7-1 | Schema generator, snapshot, D1 migrations, generated metadata and frontend types | 1 | WP7-0 |
| WP7-2 | Engine core (parser, SQL builder, codecs, embedding, writes, count, single, errors, REST surface) | 1 | WP7-0 (WP7-1 output for the full-schema tests) |
| WP7-3 | Policies (auth context, rules, compiler, masks) and the policy matrix | 1 | WP7-0 |
| WP7-4 | RPC registry and table hooks | 1 | WP7-0 |
| WP7-5 | Auth (GoTrue subset, tokens, sessions, local verification) | 1 | WP7-0 |
| WP7-6 | Storage (bucket registry, R2 surface, signed URLs) | 1 | WP7-0 |
| WP7-7 | Data-plane app, in-process interceptor, `D1Db`, Worker wiring | 2 | WP7-2…WP7-6 |
| WP7-8a | Function router and content, leads, collectors, campaign, social handlers | 1 | WP7-0 |
| WP7-8b | Partner auth, user e-mail, Telegram, Xometry review, CAD and manufacturing PDF handlers | 1 | WP7-0, WP7-5 (admin API) |
| WP7-9 | Data-move tools | 1 | WP7-0, WP7-1 |
| WP7-10 | Frontend and build workflows | 1 | WP7-0 |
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
  + codec.ts  time.ts                [WP7-2]          no runtime imports, `import type` only (loaded by Node type stripping in scripts/phase7)
  + errors.ts                        [WP7-2]          PostgREST error bodies and status map
  + engine.ts  rest.ts               [WP7-2]          programmatic API and the /rest/v1 HTTP surface
  + query/{ast,parse-select,parse-filters,parse-request}.ts            [WP7-2]
  + sql/{build-read,build-write,embed,order,like,json-expr}.ts         [WP7-2]
  + write/{insert,update,delete,upsert,guard,defaults}.ts              [WP7-2]
  + policy/{classes,context,rules,compile,masks}.ts                    [WP7-3]
  + rpc/{registry,public-rfq,po-number,my-rfq-ids,article-queue,stock-summary,nesting,
         agent-runs,email-rfq,order-from-quote,stock-holds,retention,staff-for-email,feature-flags}.ts  [WP7-4]
  + hooks.ts                         [WP7-4]
  + principal.ts  inprocess.ts  realtime-stub.ts  t2-bridge.ts         [WP7-7]
workers/shared/src/storage/compat/
  + {buckets,keys,public-read,signed-url,headers}.ts                   [WP7-6]
workers/shared/src/auth/
  + session-token.ts                 [WP7-5]          verifyAccessToken(), SessionChecker
  ~ supabase-jwt.ts                  [WP7-5]          extension: optional `local` config (§3.3 row 1)
workers/shared/test/
  + helpers/{sqlite-driver,data-fixtures}.ts                           [WP7-2]
  + data/engine/**                   [WP7-2]   + data/policy/**   [WP7-3]   + data/rpc/**, data/hooks.test.ts [WP7-4]
  + data/{inprocess,principal,realtime-stub}.test.ts                   [WP7-7]
  + storage/compat/**                [WP7-6]   + auth/{session-token,supabase-jwt-local}.test.ts [WP7-5]

workers/ops/
  + migrations/0001_schema.sql  0002_seed.sql                          [WP7-1] generated
  + src/data-plane/{env,app,cors,principal,inprocess,log}.ts           [WP7-7]
  + src/data-plane/auth/{router,tokens,passwords,sessions,users,signup,recovery,admin,errors,rate-limit,mail}.ts [WP7-5]
  + src/data-plane/storage/{router,objects,list,upload,buckets}.ts     [WP7-6]
  + src/data-plane/functions/{router,registry,auth-gate,content,leads,collectors,campaign,social}.ts [WP7-8a]
  + src/data-plane/functions/{partner-auth,send-user-email,telegram,xometry-review,cad}.ts           [WP7-8b]
  + src/cad/pdf-builder.ts                                             [WP7-8b]
  + src/data-plane/t2-admin.ts                                         [WP7-11]
  + src/db/{d1,factory}.ts                                             [WP7-7]
  ~ src/index.ts  src/ports/index.ts  src/entrypoints/mail-ingest.ts  src/scrapers/route.ts
    src/do/{sender-limiter,rfq-thread,material-stock}.ts  src/mcp/context.ts                     [WP7-7] (§3.3)
  + test/data-plane/{app,cors,inprocess,d1-db}.test.ts                 [WP7-7]
  + test/data-plane/auth/**          [WP7-5]   + test/data-plane/storage/** [WP7-6]
  + test/data-plane/functions/**     [WP7-8a: router, content, leads, collectors, campaign, social; WP7-8b: the rest]
  + test/compat/**                   [WP7-11]  supabase-js conformance; fixtures/call-shapes.json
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
  + schema/{live-structure.json,additions.json,generate.mjs,snapshot.mjs,lib/*.mjs}             [WP7-1]
  + test/schema.test.mjs                                               [WP7-1]
  + {package.json,package-lock.json,run.mjs,export.mjs,transform.mjs,import.mjs,verify.mjs,
     storage-copy.mjs,flags.mjs,README.md}  lib/*.mjs  test/{transform,chunk,topo,checksum,
     import-plan,flags,safety,storage-plan}.test.mjs  test/fixtures/**                         [WP7-9]

src/integrations/supabase/
  ~ client.ts                        [WP7-10]  + data-url.ts [WP7-10]  ~ types.ts [WP7-1, generated]
src/pages/dashboard/
  ~ EmailInbox.tsx  LeadMonitorPage.tsx                                [WP7-10]
tests/frontend-api/
  + data-url.test.ts  email-inbox-poll.test.tsx  lead-monitor-reddit-auth.test.ts               [WP7-10]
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
| 14 | `src/pages/dashboard/EmailInbox.tsx`, `src/pages/dashboard/LeadMonitorPage.tsx` | 30 s visible-tab poll; session headers on the reddit-collector call | WP7-10 |
| 15 | `.github/workflows/cf-preview.yml`, `cf-site-production.yml` | `VITE_DATA_SAME_ORIGIN`, `VITE_DATA_PREVIEW_HOSTS` in the build env; the post-pause guard (§4.15.3) | WP7-10 |

### 3.4 Waves

| Wave | Work | Exit |
|---|---|---|
| 0 (≈ 2 h, WP7-0 alone) | `types.ts`, `constants.ts`, every module of §3.2 as a stub whose exported functions have the §4 signatures and throw `new Error('not implemented: WP7-n')`; `workers/ops/package.json` gains `bcryptjs` 3.0.3 (exact) and the script `test:integration:data`; root `package.json` gains `cf:p7:tools`; lockfile regenerated with `npm --prefix workers/ops install` | `npm run cf:typecheck:all` green with the stubs |
| 1 (parallel) | WP7-1…WP7-6, WP7-8a, WP7-8b, WP7-9, WP7-10 | each WP's own acceptance (§6) |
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
| Rate-limit bindings (ops) | `AUTH_RATE_LIMIT_EMAIL` namespace `2005` (5 per 60 s), `AUTH_RATE_LIMIT_IP` namespace `2006` (30 per 60 s), `DATA_RATE_LIMIT_PUBLIC` namespace `2007` (10 per 60 s, anonymous writes) |
| Internal tables | `_policy_guard`, `_sequences`, `_p7_state` |
| Build variables | `VITE_DATA_SAME_ORIGIN` (`1` or empty), `VITE_DATA_PREVIEW_HOSTS` (comma list) |
| Repository variables | `DATA_CUTOVER` (`done` from C7), `DATA_PREVIEW_HOSTS`, `SUPABASE_PAUSED` (`true` from the pause) |
| T2-only vars | `T2_DATA_ADMIN` (`1`), `T2_DATA_STUB_URL` (stub server URL) |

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
  enumValues?: readonly string[]; maxLength?: number }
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
export class DataError extends Error { constructor(readonly status: number, readonly body: PostgrestErrorBody) { super(body.message); } }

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
export interface RestOptions { engine: DataEngine; principal: DataPrincipal; maxBodyBytes?: number /* default 4 MiB */ }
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
| `numeric`, `numeric(p,s)` | real | `REAL` | — | double | number (F7-10) |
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

| Function (`time.ts`) | Contract |
|---|---|
| `canonicalTimestamp(input: string \| Date): string` | Accepts ISO 8601 with `T` or space, `Z`, `±HH:MM`, `±HHMM`, `±HH` or no offset (no offset = UTC, as the live session time zone), 0–6 fraction digits (more digits rounded half-up to 6); converts to UTC; throws `CodecError('22P02')` for anything else (including `Date.prototype.toString()` output) |
| `nowCanonical(d = new Date()): string` | millisecond precision, trimmed (`…:08.9+00:00`, `…:10+00:00`) |
| `canonicalDate(input)`, `canonicalTime(input)` | `YYYY-MM-DD` (a timestamp input is truncated to its UTC date) / `HH:MM:SS[.f]` |

Filter values on timestamptz, date and time columns are canonicalised before they are bound, so text comparison is correct.

#### 4.3.3 Codecs (`codec.ts`; no runtime imports, `import type` only, so `scripts/phase7` loads it with Node type stripping)

| Function | Contract |
|---|---|
| `encodeValue(col: ColumnMeta, v: unknown): SqlValue` | JSON value → stored form. uuid: canonicalise the Postgres input forms (upper case, braces, no hyphens); invalid → `22P02` `invalid input syntax for type uuid: "<v>"`. bool: `true/false` or the Postgres text forms (`t f true false yes no on off 1 0`, case-insensitive) → 1/0. int/bigint: integer numbers or integer strings. real: finite numbers or numeric strings. json: any JSON value → `JSON.stringify`. arrays: a JSON array, or a Postgres array literal `{a,"b c"}` → JSON array; elements encoded by element kind. enum: one of the labels, else `22P02` `invalid input value for enum <type>: "<v>"`. `null` → NULL |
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
| `workers/ops/migrations/0002_seed.sql` | `_sequences ('feature_flags_rev', 13)`; the 13 `feature_flags` rows of `20261005_agent_layer.sql:1004-1017` with revision 1…13, except that the six per-job flags `agent.growth.reddit`, `agent.growth.hn`, `agent.growth.tenders`, `agent.growth.xometry`, `agent.content_daily`, `agent.ops_digest` are seeded `enabled = 1`, `kv_seed_pending = 0`, with the `value` that `scripts/phase5/flag-values.sql` sets at the step that enables each of them (D7-12; `agent.ops_digest.value.recipient` stays `null` until OW7-18); the impressum seed row of `20260311_create_impressum_settings.sql` translated |
| `workers/shared/src/data/schema.generated.ts` | `export const SCHEMA: SchemaMeta` (types imported as `import type` only, so Node type stripping loads it) |
| `src/integrations/supabase/types.ts` | `Database` type in the layout `supabase gen types typescript` produces (public `Tables`/`Views`/`Functions`/`Enums`; enums as unions; arrays and JSON as `Json`), for every exposed table, view and allow-listed RPC; regenerated as UTF-8 |

The generator is deterministic (`generate.mjs --check` exits 1 when a committed artefact differs) and never reads a database. `snapshot.mjs --dsn-env P7_SOURCE_DSN --out scripts/phase7/schema/live-structure.json` (owner or Claude, read-only session) refreshes the snapshot: tables, columns, types, defaults, PK, UNIQUE, FK, CHECK, indexes, enums, sequences without `last_value`, the view definition; it drops row counts, sizes, policies, grants, function bodies and comments. The committed snapshot is derived from `p7/live-schema.json` (2026-12-06) by the same stripping.

#### 4.3.6 Fixes for known breakages (generated or engine-level)

| Fix | Where |
|---|---|
| `impressum_settings` exists (table of the repo migration; one seed row) | `0001`, `0002` |
| Unique index `marketing_campaign_recipients_campaign_subscriber_seq_key` on `(campaign_id, subscriber_id, sequence_number)`; `conflictAliases['campaign_id,subscriber_id'] = ['campaign_id','subscriber_id','sequence_number']` for that table, used only when every row in the payload carries `sequence_number` | `0001`; `schema.generated.ts`; engine on_conflict resolution (§4.4.6). Live data has no duplicate on the triple (verify 2026-12-06); follow-up rows (sequence ≥ 2) stay insertable |
| `increment_keyword_match_count` is not registered: the Worker collector already dropped the call (`workers/ops/src/collectors/reddit.ts:34`) and the edge function is retired | §4.7 |
| `cs` on a `json` column accepts a Postgres array literal `{a,b}` as the JSON array `["a","b"]` (array-of-scalars containment) | engine (§4.4.3) |
| `create_public_rfq` resolves the signed-in user's e-mail from `auth_users` by id (no ambiguous column reference) | §4.7 |
| Unique index `orders_rfq_from_number_key` on `orders (rfq_id, from_rfq_number) WHERE from_rfq_number IS NOT NULL` (idempotency key of `create_order_from_quote`) | `0001`; §4.7.2 |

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

| Operator | SQL (typed by column kind) |
|---|---|
| `eq`, `neq`, `gt`, `gte`, `lt`, `lte` | `c = ?`, `c <> ?`, … with the value encoded by `encodeValue` (timestamps canonicalised; booleans 1/0; uuid canonical). A value that does not encode → 400 `22P02` (e.g. `eq.undefined` on a uuid column) |
| `like` | `*` → `%` first. Pattern without `%`/`_` → `c = ?` (binary). `%term%` with no other wildcard → `instr(c, ?) > 0`. Otherwise `c GLOB ?` after translating `%`→`*`, `_`→`?` and bracket-escaping GLOB metacharacters (case-sensitive, as Postgres `like`); a GLOB pattern over 50 bytes → 400 `PGRST100` "pattern too long" |
| `ilike` | `*` → `%`. No wildcard → `lower(c) = lower(?)`. `%term%` → `instr(lower(c), lower(?)) > 0`. Otherwise `lower(c) LIKE lower(?) ESCAPE '\'` (≤ 50 bytes, else 400). ASCII case folding only (F7-10) |
| `is` | `null` → `c IS NULL`; `true`/`false` → `c = 1`/`c = 0`; other → 400 |
| `in` | `in.(a,"b,c",…)` (quotes and backslash escapes as postgrest-js writes them, wire §3.3) → `c IN (SELECT value FROM json_each(?))` with one JSON-array parameter of encoded values; `in.()` → false |
| `cs` | array columns and json columns: `{a,b}` (array literal) or a JSON array → every element present: `NOT EXISTS (SELECT 1 FROM json_each(?) v WHERE v.value NOT IN (SELECT value FROM json_each(c)))`; a JSON object value → 400 |
| `ov` | array columns: `EXISTS (SELECT 1 FROM json_each(c) e WHERE e.value IN (SELECT value FROM json_each(?)))` (Db port, `replies/match.ts:89`) |
| `not.<op>` | `NOT (…)` of the above; for `not.is.null` → `c IS NOT NULL` |

Values are bound, never interpolated. User text inside `or=(…)` that contains `,`, `(` or `)` changes the grammar exactly as on PostgREST (FE §2.4); an unparsable result → 400 `PGRST100`.

#### 4.4.4 Modifiers and result shapes

| Item | Rule |
|---|---|
| `order=c[.asc\|.desc][.nullsfirst\|.nullslast],…` | Postgres defaults: ASC → NULLS LAST, DESC → NULLS FIRST, emitted as `(c IS NULL) <dir>, c <dir>`; text columns `COLLATE NOCASE` then binary (F7-10); unknown column → 400 `42703` |
| `limit=n`, `offset=n` | non-negative integers; else 400 |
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
| Insert | one `INSERT … RETURNING <pk>` statement per row inside one batch, followed by hook statements and the guard (§4.6.4) |
| Upsert (`resolution` set) | conflict target = `on_conflict` columns resolved to the PK or a unique key (directly or through `conflictAliases`), else 400 `42P10` "there is no unique or exclusion constraint matching the ON CONFLICT specification"; no `on_conflict` → the PK. `merge-duplicates` → `ON CONFLICT(<key>) DO UPDATE SET <every provided non-key column> = excluded.<col>` (plus `updated_at`, hooks) `WHERE <UPDATE using predicate on the existing row>`; `ignore-duplicates` → `ON CONFLICT(<key>) DO NOTHING` (skipped rows are not returned). For a partial unique index the matching `WHERE` is appended to the conflict target |
| PATCH | body one object (array → 400 `PGRST102`); no filter → 400 `{"code":"21000","message":"UPDATE requires a WHERE clause"}`; `UPDATE … SET … WHERE <filters> AND <using> RETURNING …` |
| DELETE | no filter → 400 `21000` "DELETE requires a WHERE clause" |
| `select=` after a write | plain columns and `*` only (an embed → 400 `PGRST100`) |
| Status | POST 201; PATCH/DELETE 204 with no body, 200 with `return=representation`; with `single` the object (406 `PGRST116` when the write returned ≠ 1 row; the write is kept, as PostgREST does without `tx=rollback`) |
| Write-denied columns | §4.6.3; → 403/401 `42501` `permission denied for column <col>` |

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
| `PGRST000` | 503 | the database could not be asked (D1 unavailable or overloaded after one retry of an idempotent read) |
| `21000` | 400 | unfiltered UPDATE/DELETE |
| `22P02` | 400 | value does not encode for its column type |
| `23502` | 400 | NOT NULL |
| `23503` | 409 | FK (`insert or update on table "<t>" violates foreign key constraint "<fk>"` / `update or delete on table "<t>" violates foreign key constraint "<fk>" on table "<child>"`) |
| `23505` | 409 | unique (`duplicate key value violates unique constraint "<name>"`) |
| `23514` | 400 | CHECK (`new row for relation "<t>" violates check constraint "<name>"`) |
| `42501` | 401 anon / 403 user | server-only table; denied column; failed WITH CHECK (`new row violates row-level security policy for table "<t>"`); denied RPC |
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
export interface SessionChecker { check(sessionId: string, uid: string): Promise<SessionState> }   // cached, §4.9.6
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

Resolution order: (1) in-process only: `apikey` equals the in-process service key → `service`; (2) no `Authorization`, or a bearer equal to the `apikey` value, or a bearer that is not three base64url segments, or a JWT whose payload `role` is not `authenticated` → `anon`; (3) a JWT with `role: 'authenticated'` → verify HS256 with `AUTH_JWT_SECRET` (missing secret → 503), `iss` = issuer, `aud` = `authenticated`, `exp` > now (no leeway), `sub` and `session_id` UUIDs, then `sessions.check` → `active` = `user`; bad signature/claims → 401 `PGRST301` `invalid JWT`; expired → 401 `PGRST301` `JWT expired`; revoked → 401 `PGRST301` `JWT session revoked`; check unavailable → 503 `PGRST000`.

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
  writeDeny?: readonly string[];                                                          // columns only the service principal writes
}
export const RULES: Readonly<Record<string, TableRules>>;                                 // every table and view of SCHEMA
export type Compiled = { kind: 'all' } | { kind: 'none' } | { kind: 'sql'; sql: string; params: SqlValue[] };
export function compileRule(table: string, command: 'select' | 'insert' | 'update_using' | 'update_check' | 'delete', ctx: AuthContext, rowAlias: string): Compiled;
export interface MaskSpec { expr(r: string): string; marker: string | null }             // marker: a write containing it is refused
export const MASKS: Readonly<Record<string, Readonly<Record<string, MaskSpec>>>>;         // table -> column -> mask (Appendix P §P-4)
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
| `ANONFILE` | `RECENT(rfq_id) AND (SELECT count(*) FROM rfq_files f WHERE f.rfq_id = r.rfq_id) <= 50` |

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
| `customers` | — | S U `OWN(user_id)` (check same); I `OWN(user_id) OR (r.user_id IS NULL AND lower(r.email) = lower(?email))` | — | SIUD | — | — | SIUD `TADM(tenant_id)` |
| `gsc_inspection_cache`, `gsc_latest_submissions` (view) | — | — | — | S | — | — | — |
| `gsc_monitored_urls` | — | — | — | SIUD | — | — | — |
| `impressum_settings` | S | — | — | I U | — | — | — |
| `marketing_analytics`, `marketing_campaign_recipients`, `marketing_campaigns`, `marketing_events`, `marketing_settings`, `marketing_subscribers`, `marketing_templates` | — | — | — | SIUD | — | — | — |
| `marketing_sender_accounts` | — | — | — | SIUD; mask M2 | — | — | — |
| `material_documents`, `materials`, `partner_ratings`, `quote_files` | — | — | — | SIUD | — | — | — |
| `order_items` | — | S I `MYORD(order_id)` | S `PORD(order_id)` | SIUD | — | — | — |
| `orders` | I `ANONORD` | S `CUST(customer_id)`; I `CUST(customer_id) OR (r.customer_id IS NULL AND MYRFQ(rfq_id))` | S `PORD(id)`; U using `PORD(id)`, check `PART(partner_id)` | SIUD | — | — | SIUD `TADM(tenant_id)` |
| `production_partners` | — | — | S `PART(id)` | SIUD | — | — | SIUD `TADM(tenant_id)` |
| `products` | — | — | — | SIUD | — | — | SIUD `TADM(tenant_id)` |
| `quote_fields_registry` | S | — | — | — | — | — | — |
| `rfq_files` | I `ANONFILE` | S D `MYRFQ(rfq_id)`; I `MYRFQ(rfq_id) OR ANONFILE` | S `PRFQ(rfq_id)` | SIUD | — | — | — |
| `rfq_items` | — | S `MYRFQ(rfq_id)` | — | SIUD | — | — | — |
| `rfqs` | — | S U `CUST(customer_id)` (check same); I `CUST(customer_id)`; D `CUST(customer_id) AND r.status = 'draft'` | S `PRFQ(id)` | SIUD | — | — | SIUD `TADM(tenant_id)` |
| `tenant_capabilities`, `tenant_quote_fields` | S | — | — | — | — | IUD | IUD `TADM(tenant_id)` |
| `tenant_pages` | S `r.is_published = 1` | — | — | — | — | SIUD | SIUD `TADM(tenant_id)` |
| `tenants` | S `r.is_active = 1` | — | — | — | — | SIUD | S U `TADM(id)` |
| `user_emails` | — | SIUD `OWN(user_id)` | — | — | — | — | — |
| `user_roles` | — | S `OWN(user_id)` | — | S | — | — | — |
| `user_tenant_roles` | — | S `OWN(user_id)` | — | — | — | SIUD | — |

Server exposure (service principal only; every browser request → 42501): `article_generation_queue`, `customer_contacts`, `funded_startups`, `funding_feeds`, `funding_scan_logs`, `gsc_config`, `gsc_index_log`, `gsc_indexing_log`, `inventory_settings`, `lead_activity`, `lead_notifications`, `logs`, `low_stock_alerts`, `nesting_session_jobs`, `nesting_session_sheets`, `nesting_sessions`, `rfq_part_files`, `rfq_parts`, `scan_logs`, `stock_items`, `stock_transactions`, `tender_connectors`, `tender_scan_logs`, `tenders`, `xometry_offers`, the auth tables (`auth_*`) and the internal tables (`_*`). These are used by server code only (`/api/*` handlers, Workflows, the MCP tools; SS §B), all of which run as the service principal.

Rules for the matrix: (1) `customer` rules apply to every signed-in user (also staff); (2) a browser table with no rule for any class the principal holds answers `[]` to S and affects 0 rows on U/D (row-level semantics), and 42501 on I; (3) `update` without an explicit check uses the `using` predicate as check; (4) a staff rule marked "check" constrains the new row only.

#### 4.6.3 Columns

| Table | Column rule | Principals |
|---|---|---|
| `rfqs` | write-denied: `source`, `inbound_email_id` | every non-service principal (agent-layer columns, P4 `agent_columns_guard`) |
| `rfq_files` | write-denied: `source`, `r2_key`, `sha256`, `content_type` | every non-service principal |
| `app_settings` | mask M1 | every non-service principal (Appendix P §P-4) |
| `marketing_sender_accounts` | mask M2 with a write marker | every non-service principal (Appendix P §P-4) |

A masked column is replaced by its mask expression wherever the column appears (select list, embedded select, filter, order), so a filter cannot test the hidden value. A write whose value for a masked column contains the mask's marker is refused (42501), so a value read through the mask can never overwrite the stored one.

#### 4.6.4 Enforcement (engine, F7-22)

| Command | Execution |
|---|---|
| S (top level and every embed) | `WHERE <filters> AND (<OR of the class predicates>)`; masks substituted; server exposure → 42501 before any SQL |
| I | No class rule → 42501. A rule that compiles to `all` → plain insert. Otherwise the batch is `[INSERT … RETURNING pk]×n, <hook statements>, INSERT INTO _policy_guard(ok) SELECT NOT EXISTS (SELECT 1 FROM <t> r WHERE <pk of the new rows> AND NOT (<check>)), DELETE FROM _policy_guard`; for upserts the guard locates the rows by the conflict key |
| U | Phase A: `SELECT <pk> FROM <t> r WHERE <filters> AND <using>`; Phase B batch: `UPDATE <t> SET … WHERE <pk> IN (<phase A list>) AND <filters> AND <using> RETURNING …`, then the guard over the same pk list when the check is not `all` |
| D | `DELETE FROM <t> WHERE <filters> AND <using> RETURNING <pk or select>` |
| RPC | §4.7 roles; RPC bodies run with the service driver and enforce their own rules |

`policy_check` failures answer 42501 `new row violates row-level security policy for table "<t>"` (401 for anon, 403 for users).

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
export class RpcError extends Error { constructor(readonly code: string, message: string, readonly status = 400, readonly details: string | null = null) { super(message); } }
```

#### 4.7.1 Allow-list for `/rest/v1/rpc` (every other registered function is service-only)

| Function | Callers | Result | Semantics (D1) |
|---|---|---|---|
| `create_public_rfq(p_payload json)` | anon, signed-in (anon calls also count against `DATA_RATE_LIMIT_PUBLIC`, §4.17) | rows `[{id, rfq_number, customer_id}]` | Live body (`p7/live-functions.sql:239-376`) with the 20261009 fix: `company_name` required (`P0001 company_name is required`); payload ≤ 256 KB, `parts` an array of ≤ 50 objects. Customer: (1) signed-in → oldest `customers` row with `user_id = uid`; (2) else oldest row with `lower(email) = lower(<auth_users.email of uid, else payload.contact_email>)`, setting `user_id = uid` when it is NULL and a user is signed in; (3) else a new row (`user_id` uid or NULL, `email`, `first_name`, `last_name`, `contact_name` = trimmed join or NULL, `company_name`, `phone`, `mobile`, `vat_tax_id` ← `vat_id`, `address`, `city`, `zip_code`, `country`, `status 'active'`); no e-mail → `customer_id` NULL. Number: `RFQ` or `ORD` (`is_order`), `-DDMMYYYY-` (UTC), `n` = 1 + the largest `n` of today's numbers with that prefix. Parts: each part object without `rfq_id`/`product_name`, plus `rfq_id` (new id, text) and `product_name` `Part <i> <number>-<i>` (i from 1, array order). RFQ row: `title` `<number> - <company>`, contact fields as given, `status` `approved` (order) or `draft`, `currency 'EUR'`, `due_date` = canonical(`due_date`) or now + 7 days, `version 1`, `description`, `parts_details`, `rfq_number`. One batch: self-heal UPDATE, customer `INSERT … SELECT … WHERE NOT EXISTS (…) ON CONFLICT DO NOTHING`, then `WITH num AS (…), cust AS (…) INSERT INTO rfqs … RETURNING id, rfq_number, customer_id` (number, title and parts computed inside the statement, so numbering is serialised by D1's single writer) |
| `next_po_number()` | signed-in | scalar text | `PO-<DDMMYYYY UTC>-<1 + largest n of today>`; no reservation (as live); `create_order_from_quote` computes its own number inside its INSERT |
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
| `agent_run_begin`, `agent_run_claim_approval`, `create_email_rfq`, `create_order_from_quote`, `stock_hold`, `stock_commit`, `stock_release`, `agent_retention_purge`, `agent_staff_for_email`, `feature_flags_kv_key`, `feature_flags_kv_value`, `feature_flags_sync_batch`, `feature_flags_mark_synced`, `feature_flags_seed_from_kv` (agent layer) | port | Behavioural spec: `workers/ops/test/helpers/memory-rpc.ts` and every case of `supabase/tests/agent_layer/vectors/rpc.json` and `flags-sync.json` (the vectors of the agent-layer RPC parity runner, 95/95 at the Phase 4 close; all must pass against D1); D1 forms per SS §C.1: single guarded `UPDATE … RETURNING` for claims, `INSERT … ON CONFLICT DO NOTHING` then SELECT for `agent_run_begin`, a guard `UPDATE inbound_emails SET rfq_id = ? WHERE id = ? AND rfq_id IS NULL` as the first batch statement of `create_email_rfq` (numbering as `create_public_rfq`), the unique index `orders(rfq_id, from_rfq_number)` + `ON CONFLICT DO NOTHING` and an in-statement PO number for `create_order_from_quote`, validation in TS and one batch per call for the stock functions (the `MaterialStock` Durable Object already serialises per material), `meta.changes` counts for the retention purge, revision from `_sequences` in the same batch for the flag functions |
| `feature_flags_before_write`, `feature_flags_no_truncate` (agent layer triggers) | hook H-flags | §4.8 |
| `agent_columns_guard` (agent layer trigger) | policy | write-denied columns §4.6.3 |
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
| 2 | `on_auth_user_created_customer` (`auth.users`) | port | S1, intended outcome: no customer row when the e-mail matches a `production_partners.email` (case-insensitive); else link every `customers` row with `user_id IS NULL AND lower(email) = lower(<email>)` to the user; else insert one row (`user_id`, `email`, `first_name`, `last_name`, `contact_name` = trimmed join or NULL, `company_name` = metadata `company_name` if non-empty, else the name, else the e-mail, `status 'active'`). Statements are guarded (`WHERE NOT EXISTS`, `ON CONFLICT DO NOTHING`), so they never fail the sign-up |
| 3 | `on_auth_user_created_handle_customer` (`auth.users`) | drop | Its only remaining effect (a second `lead` row for partner e-mails or a case variant) is not intended; S1 covers the rest |
| 4–19 | `update_article_titles_updated_at`, `trg_cat_mat_updated`, `trg_company_leads_updated_at`, `content_pages_touch_updated_at`, `update_funded_startups_updated_at`, `update_marketing_analytics_updated_at`, `update_marketing_campaigns_updated_at`, `update_marketing_sender_accounts_updated_at`, `update_marketing_subscribers_updated_at`, `update_marketing_templates_updated_at`, `trg_mat_cat_updated`, `trg_service_pages_touch`, `update_silo_categories_updated_at`, `trigger_update_tenant_page_updated_at`, `trigger_update_tenant_updated_at`, `tenders_updated_at_trigger` | port | H-upd: every UPDATE (and the update branch of an upsert) of a table whose `hasUpdatedAt` is true sets `updated_at = <request now>`, for all tables with the column (D7-8), including the 17 without a live trigger |
| 20 | `trigger_populate_contact_name` (`customers`, INSERT and UPDATE) | port | H-contact: `contact_name` of the resulting row = `first_name \|\| ' ' \|\| last_name` when it is NULL and both names are not NULL (insert: in TS; update: a `CASE` over the patched or current values) |
| 21 | `on_marketing_event_insert` (`marketing_events`) | port | H-mkt (`afterInsert`): `opened`/`clicked` → `UPDATE marketing_analytics SET opens|clicks = opens|clicks + 1 WHERE campaign_id = ? AND NOT EXISTS (SELECT 1 FROM marketing_events WHERE campaign_id = ? AND subscriber_id = ? AND event_type = ? AND id <> ?)`; `bounced` → `bounces + 1` |
| 22 | `trg_stock_remaining` (`stock_items`, INSERT and UPDATE) | port | H-stock: `total_area_mm2 = width_mm * height_mm` (insert, or update when NULL); on insert `remaining_area_mm2` ← total and `remaining_quantity` ← `quantity` when NULL; remaining ≤ 0 → `status 'depleted'` and clamped to 0; `updated_at` = now |
| 23 | `trg_sync_scan_fields` (`tender_connectors`, UPDATE) | port | H-tender: a patch that sets `last_scan_at` also sets `last_scanned_at`, `last_scan_count` also sets `scan_count` |
| A1 | `feature_flags_before_write`, `feature_flags_no_truncate` (agent layer) | port | H-flags: insert → `rev` = next `_sequences('feature_flags_rev')` in the same batch; update of `enabled` or `value` → new `rev`, `kv_seed_pending = 0`; `key`, `tenant_id` immutable (`P0001`); DELETE refused for every principal (`P0001`) |
| A2 | `agent_columns_guard` | policy | §4.6.3 |

The 11 Supabase Storage platform triggers are not ported (platform code).

### 4.9 Auth (GoTrue subset in ops, WP7-5; D7-9)

#### 4.9.1 Tables (in `additions.json`, generated into `0001_schema.sql`)

| Table | Columns | Keys |
|---|---|---|
| `auth_users` | `id` uuid PK, `email` text NOT NULL (stored lower-case, trimmed), `encrypted_password` text NOT NULL, `email_confirmed_at`, `confirmed_at`, `last_sign_in_at`, `created_at`, `updated_at` timestamptz, `raw_app_meta_data` json NOT NULL default `{"provider":"email","providers":["email"]}`, `raw_user_meta_data` json NOT NULL default `{}`, `failed_logins` int NOT NULL default 0, `locked_until` timestamptz, `deleted_at` timestamptz | UNIQUE `auth_users_email_key (email)` |
| `auth_sessions` | `id` uuid PK, `user_id` FK → `auth_users` ON DELETE CASCADE, `created_at`, `refreshed_at`, `not_after` timestamptz, `revoked_at` timestamptz, `aal` text default `aal1`, `amr` text (`password` or `recovery`) | index `(user_id)` |
| `auth_refresh_tokens` | `id` text PK (the token id of F7-15), `token_sha256` text NOT NULL, `session_id` FK → `auth_sessions` CASCADE, `user_id` uuid NOT NULL, `parent_id` text, `revoked_at` timestamptz, `created_at` timestamptz | UNIQUE `(token_sha256)`, index `(session_id)`, index `(parent_id)` |
| `auth_one_time_tokens` | `id` uuid PK, `user_id` FK CASCADE, `token_type` text CHECK `IN ('recovery')`, `token_sha256` text NOT NULL, `redirect_to` text, `created_at`, `expires_at`, `used_at` timestamptz | UNIQUE `(token_sha256)`, index `(user_id, created_at)` |

FKs of `customers.user_id` (SET NULL), `customer_profiles.user_id`, `user_emails.user_id`, `user_roles.user_id` (CASCADE), `articles.author_id`, `gsc_indexing_log.submitted_by` point at `auth_users(id)`.

#### 4.9.2 Tokens

| Item | Contract |
|---|---|
| Access token | JWT, header `{"alg":"HS256","typ":"JWT"}` (no `kid`), signed with `AUTH_JWT_SECRET` (jose 6.2.12 from `workers/shared`); claims `iss` (`${SITE_ORIGIN}/auth/v1`), `sub`, `aud: "authenticated"`, `exp` (= `iat` + 3,600), `iat`, `email`, `phone: ""`, `app_metadata`, `user_metadata`, `role: "authenticated"`, `aal: "aal1"`, `amr: [{method, timestamp}]`, `session_id`, `is_anonymous: false`; base64url without padding (wire §1.5) |
| Refresh token | F7-15; one-time: a successful refresh revokes the presented token and issues a child; presenting a revoked token within 10 s of its revocation, while its child is still unrevoked, returns a new access token and the **same** child (recomputed); outside the 10 s window the whole session is revoked and the answer is 400 `refresh_token_already_used` |
| Session | `not_after` = created + 30 days (no inactivity limit); `refreshed_at` updated on refresh |
| Session JSON | `{access_token, token_type: "bearer", expires_in: 3600, expires_at, refresh_token, user}` |
| User JSON | wire §2.2: `id`, `aud`, `role`, `email`, `email_confirmed_at`, `phone: ""`, `confirmed_at`, `last_sign_in_at`, `app_metadata`, `user_metadata`, `identities: [one synthesised email identity]`, `created_at`, `updated_at`, `is_anonymous: false` |

#### 4.9.3 Endpoints (every JSON response carries `X-Supabase-Api-Version: 2024-01-01`; every error body is `{"code":<c>,"error_code":<c>,"msg":<m>,"message":<m>}`; a temporary failure is 503 `unexpected_failure` "Temporary failure, please retry", never 500)

| Method and path | Request | Success | Errors (status, code, message verbatim) |
|---|---|---|---|
| `POST /auth/v1/token?grant_type=password` | `{email, password, gotrue_meta_security?}` | 200 Session; `last_sign_in_at`; a hash with cost < 10 is replaced by a cost-10 hash in the same request | 400 `invalid_credentials` "Invalid login credentials" (unknown e-mail, wrong password, locked account: identical answer); 400 `validation_failed` "missing email or phone" (empty fields); 429 `over_request_rate_limit` "Request rate limit reached"; 503 |
| `POST /auth/v1/token?grant_type=refresh_token` | `{refresh_token}` | 200 Session (with `user`) | 400 `refresh_token_not_found` "Invalid Refresh Token: Refresh Token Not Found" (unknown, malformed, expired session, revoked session); 400 `refresh_token_already_used` "Invalid Refresh Token: Already Used"; 503 |
| `POST /auth/v1/token?grant_type=<other>` | — | — | 400 `unsupported_grant_type` "unsupported_grant_type" |
| `POST /auth/v1/signup` | `{email, password, data?, gotrue_meta_security?, code_challenge?, code_challenge_method?}` | 200 Session (auto-confirmed: `email_confirmed_at` = `confirmed_at` = now); `data` stored as `raw_user_meta_data` (≤ 16 KB JSON object); hook S1 in the same batch | 422 `user_already_exists` "User already registered"; 422 `weak_password` "Password should be at least 6 characters." with `weak_password: {reasons: ["length"]}`; 422 `validation_failed` "Password cannot be longer than 72 characters"; 400 `validation_failed` "Unable to validate email address: invalid format"; 429; 503 |
| `POST /auth/v1/logout?scope=global\|local\|others` | Bearer access token, no body | 204 no body; `global`: every session of the user revoked; `local`: this session; `others`: all but this one | 401 `bad_jwt` (the client ignores 401/403/404) |
| `POST /auth/v1/recover?redirect_to=<url>` | `{email, …}` | 200 `{}` always (also for an unknown e-mail); for a known user and when no recovery token was issued in the last 60 s: one token (32 random bytes, base64url; SHA-256 stored; expires in 1 h) and one e-mail through the existing Resend mailer of ops (`from` = var `AUTH_MAIL_FROM`), link `${SITE_ORIGIN}/auth/v1/verify?token=<t>&type=recovery&redirect_to=<checked redirect>` | 429 `over_email_send_rate_limit` "email rate limit exceeded"; 503 |
| `GET /auth/v1/verify?token=&type=recovery&redirect_to=` | — | 303 `Location: <redirect>#access_token=…&expires_at=…&expires_in=3600&refresh_token=…&token_type=bearer&type=recovery`; the token is consumed by `UPDATE … SET used_at = ? WHERE token_sha256 = ? AND used_at IS NULL AND expires_at > ? RETURNING user_id`; a new session with `amr` `recovery` | 303 `Location: <redirect>#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired` (unknown, used, expired); `type` other than `recovery` → the same error redirect |
| `GET /auth/v1/user` | Bearer access token | 200 User | 401 `bad_jwt` "invalid JWT: unable to parse or verify signature, token is malformed" / "… token has invalid claims: token is expired"; 403 `session_not_found` "Session from session_id claim in JWT does not exist"; 503 |
| `PUT /auth/v1/user` | `{password}` or `{data}` (+ `code_challenge*`) | 200 User; password: new cost-10 hash, `updated_at`; data: merged into `raw_user_meta_data` | 422 `same_password` "New password should be different from the old password."; 422 `weak_password` / `validation_failed` as sign-up; 401; 403 `session_not_found`; 503 |
| `* /auth/v1/admin/*` | — | — | 403 `not_admin` "User not allowed" (F7-19) |
| `GET /auth/v1/health` | — | 200 `{"name":"GoTrue","description":"microns compat"}` | — |
| any other path or method | — | — | 404 `not_found` "Not found" |

`redirect_to` check (recover and verify): an absolute `https:` URL whose host is `www.micronshub.eu`, a single-label subdomain of `micronshub.eu`, or a host listed in the ops var `AUTH_REDIRECT_HOSTS` (comma list; the owner adds the preview host); `http://localhost:<port>` only when `T2_DATA_ADMIN` is `1`. Anything else (or none) → `${SITE_ORIGIN}/` (the app forwards a recovery event to `/reset-password`, `src/contexts/AuthContext.tsx:80-84`).

#### 4.9.4 Passwords and limits

| Item | Rule |
|---|---|
| Verification | `bcryptjs` 3.0.3 `compare` (accepts `$2a$` and `$2b$`; about 75 ms CPU at cost 10, CF §2.2); hashing only inside handlers (never at module scope, CF §2.2 gotcha) |
| New hashes | bcrypt cost 10 (`$2b$10$`); rehash on a successful login when the stored cost is below 10 |
| Policy | 6 to 72 bytes (bcrypt input limit); no other rule (GoTrue default) |
| Rate limits | `AUTH_RATE_LIMIT_EMAIL.limit({key: 'email:' + lower(email)})` and `AUTH_RATE_LIMIT_IP.limit({key: 'ip:' + CF-Connecting-IP})` on password grant, sign-up and recover; refresh is not limited; a missing binding (tests, T2) allows the call and logs once |
| Lockout | 10 failed password checks → `locked_until = now + 15 min` (one guarded `UPDATE … RETURNING`); a locked account answers `invalid_credentials` without a hash check; success resets `failed_logins` |

#### 4.9.5 Admin core (`auth/admin.ts`, used in-process by the partner functions)

```ts
export interface AuthCore { db: SqlDriver; now(): Date; uuid(): string }
export function findUserByEmail(core: AuthCore, email: string): Promise<{ id: string; email: string } | null>;
export function createUser(core: AuthCore, o: { email: string; password: string; role: 'partner_seller' }): Promise<{ id: string }>;   // confirmed, no customer row, user_roles partner_seller
export function setPassword(core: AuthCore, userId: string, password: string): Promise<void>;                                          // cost 10; sessions kept
```

#### 4.9.6 Local verification in the Workers (`session-token.ts`, `supabase-jwt.ts` extension)

```ts
// ===== workers/shared/src/auth/session-token.ts (WP7-5) =====
export interface AccessClaims { sub: string; email: string | null; sessionId: string; exp: number; iat: number }
export type AccessCheck = { ok: true; claims: AccessClaims } | { ok: false; reason: 'malformed' | 'signature' | 'claims' | 'expired' };
export function verifyAccessToken(token: string, o: { secret: string; issuer: string; nowSec: number }): Promise<AccessCheck>;
export function d1SessionChecker(db: D1Database | SqlDriver, o?: { ttlMs?: number /* 60,000 */; maxEntries?: number /* 1,000 */ }): SessionChecker;
// active = auth_sessions row with revoked_at IS NULL and not_after > now, joined to auth_users with deleted_at IS NULL;
// cached per isolate for min(ttl, exp); 'unavailable' is never cached
// ===== workers/shared/src/auth/supabase-jwt.ts (extension point §3.3 row 1) =====
export interface LocalAuthConfig { jwtSecret: string; issuer: string; sessions: SessionChecker; rolesOf(uid: string): Promise<string[] | 'unavailable'> }
// SupabaseAuthConfig gains `local?: LocalAuthConfig`; JwtResult and VerifiedUser are unchanged
```

With `local`, `verifySupabaseJwt` keeps its pre-check, then `verifyAccessToken`, then the session check (revoked → 401 `unauthorized`, unavailable → 503 `auth_unavailable`), then `rolesOf` (direct `SELECT role FROM user_roles WHERE user_id = ?`); results cached as today. The site adapter builds `local` when `AUTH_JWT_SECRET` and `DB` are bound; T1 gate tests (which bind neither) keep the remote path.

### 4.10 Storage (WP7-6; D7-10)

#### 4.10.1 Bucket registry (`storage/compat/buckets.ts`) and rules

| Bucket | Public GET | Read (download, sign, list) | Upload | Delete | Limits |
|---|---|---|---|---|---|
| `rfq-files` | no | staff; a customer or partner may download or sign an object whose path equals a `rfq_files.file_path` they may select (§4.6.2) | staff | staff | 50 MiB; any type |
| `quote-files` | no | staff | staff | staff | 50 MiB |
| `documents` | no | staff | staff | staff | 10 MiB |
| `sitemaps` | yes | list: staff | service only | service only | 10 MiB; `application/xml`, `text/xml` |
| `tenant-<slug>` (a slug of an existing tenant) | yes | list: super_admin; tenant_admin of that tenant | super_admin; tenant_admin of that tenant; paths `logo/*` and `favicon/*` only; `x-upsert: true` replaces | super_admin | 2 MiB; `image/png`, `image/jpeg`, `image/svg+xml`, `image/webp`, `image/x-icon`, `image/vnd.microsoft.icon` |
| any other name | — | — | — | — | 404 `{"statusCode":"404","error":"Bucket not found","message":"Bucket not found"}` |

No bucket accepts a write from the anonymous principal (the public quote flow uploads through `/api/s3`, Phase 2).

#### 4.10.2 Keys and objects

R2 key `<bucket>/<path>` in `microns-storage`. Path normalisation (`keys.ts`): percent-decode each segment once; strip leading and trailing `/`; collapse `//`; refuse empty, `.` or `..` segments, backslash, control characters and keys over 1,024 bytes (400 `{"statusCode":"400","error":"InvalidKey","message":"Invalid key"}`). Object metadata: `httpMetadata.contentType` (the multipart part's type, or the request `Content-Type` for raw bodies), `cacheControl` `max-age=<cacheControl field>`; `customMetadata.owner` (uid or `service`). Every object response carries `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`; types other than images, PDF and XML are sent with `Content-Disposition: attachment`.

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
| `POST /storage/v1/object/<bucket>/<path>` | multipart (`cacheControl` field, file in the part with the empty name) or raw body; `x-upsert: true` overwrites, else an existing key → 400 `{"statusCode":"409","error":"Duplicate","message":"The resource already exists"}`; limits of the bucket (413 `{"statusCode":"413","error":"Payload too large","message":"The object exceeded the maximum allowed size"}`, 415 for a type outside the list) → 200 `{"Id":"<uuid>","Key":"<bucket>/<path>"}` |
| `DELETE /storage/v1/object/<bucket>` | `{prefixes:[…]}`, delete rule of the bucket → array of the deleted objects |
| `PUT` update, `move`, `copy`, `info`, `upload/sign`, `render/*`, `POST /object/sign/<bucket>` (bulk) | 400 `{"statusCode":"400","error":"NotSupported","message":"Operation not supported"}` |

In-process (service principal) the same handler writes and reads `sitemaps/…` (F7-27). The site's in-process handler serves only `GET/HEAD /storage/v1/object/public/…` (`public-read.ts`).

#### 4.10.4 Interfaces

```ts
// ===== workers/shared/src/storage/compat/*.ts (WP7-6) =====
export interface BucketRule { id: string; public: boolean; maxBytes: number; mimeTypes: readonly string[] | null; pathPrefixes: readonly string[] | null; tenantSlug: string | null }
export function resolveBucket(id: string, tenantSlugs: ReadonlySet<string>): BucketRule | null;            // buckets.ts
export function listBucketRows(tenantSlugs: ReadonlySet<string>): unknown[];                                // buckets.ts
export type StorageAction = 'read' | 'list' | 'upload' | 'overwrite' | 'delete';
export interface StorageDeps { rfqFileVisible(path: string): Promise<boolean>; tenantIdOfSlug(slug: string): Promise<string | null> }
export function storageAllowed(b: BucketRule, action: StorageAction, ctx: AuthContext, deps: StorageDeps): Promise<boolean>;   // buckets.ts
export function objectKey(bucket: string, rawPath: string): string;                                        // keys.ts; throws StorageError('InvalidKey')
export function signObjectToken(secret: string, key: string, expiresIn: number, nowSec: number): Promise<string>;               // signed-url.ts
export function verifyObjectToken(secret: string, token: string, key: string, nowSec: number): Promise<'ok' | 'invalid' | 'expired'>;
export function objectHeaders(obj: R2Object, key: string): Headers;                                        // headers.ts (§4.10.2 security headers)
export function servePublicObject(store: R2Bucket, bucket: string, rawPath: string, method: 'GET' | 'HEAD', tenantSlugs: ReadonlySet<string>): Promise<Response>;  // public-read.ts
export class StorageError extends Error { constructor(readonly status: number, readonly statusCode: string, readonly error: string, message: string) { super(message); } }
// ===== workers/ops/src/data-plane/storage/router.ts (WP7-6) =====
export function handleStorage(request: Request, path: string, o: { env: DataPlaneEnv; principal: DataPrincipal; auth: AuthContext | null; engine: DataEngine }): Promise<Response>;
// ===== workers/ops/src/data-plane/auth/router.ts (WP7-5) =====
export function handleAuth(request: Request, path: string, o: { env: DataPlaneEnv; ctx: ExecutionContext; driver: SqlDriver; mailer: Mailer /* existing ops port, mail-out/resend.ts */; now(): Date; uuid(): string }): Promise<Response>;
// ===== workers/ops/src/data-plane/functions/router.ts (WP7-8a) =====
export function handleFunctions(request: Request, path: string, fc: FnContext): Promise<Response>;
```

### 4.11 Function router (`functions/router.ts`, `registry.ts`; WP7-8a/b; D7-11)

Path `/functions/v1/<name>[/<rest>]`. Principal from the access token (§4.5; the `apikey` header is ignored). Handlers keep the request and response JSON of the live function, including its error bodies (`{error}` or `{detail}`). Role sets: STAFF = `admin`, `sales_rep`, `production_manager`, `accountant` (and `super_admin`, as policies); ADMIN_FN = the `ADMIN_ROLES` list of `supabase/functions/xometry-review/index.ts`. A missing role → 401 with the function's own "authentication required" body, a wrong role → 403 with its own body. Unknown names (F7-23) → 404 `{"code":"NOT_FOUND","message":"Requested function was not found"}`.

| # | Function (repo status) | Disposition | Target in ops | Roles | Contract notes |
|---|---|---|---|---|---|
| 1 | `admin-update-partner-password` (OBSOLETE, not deployed) | drop | 404 | — | constant only (`src/pages/PartnerManagement.tsx:61-62`) |
| 2 | `auto-translate-articles` (PORTED) | drop | 404 | — | cron only; `content-daily` fan-out |
| 3 | `auto-update-sitemap` (PORTED) | drop | 404 | — | cron only; `sitemap` step |
| 4 | `check-replies` (PORTED, not deployed) | drop | 404 | — | `cron/gmail-poller.ts` |
| 5 | `create-partner-auth-user` (NOT_PORTED) | port | `functions/partner-auth.ts` | STAFF | `POST {partnerId, password}` → 200 `{success: true, message: "Auth user created successfully"}`; 400 `{error: "Missing partnerId or password"}`; 401 `{error: "Authentication required"}`; 403 `{error: "Admin access required"}`; 404 `{error: "Partner not found"}`; 409 `{error: "Auth user already exists for this partner"}`; password policy of §4.9.4 (422 `{error}`); `createUser` with `partner_seller` |
| 6 | `extract-flat-pattern` (PARTIAL) | finish | `functions/cad.ts` | STAFF, partner | `{file_url, file_name, order_id, rfq_id}` → `FlatPatternResponse` of the live function; STL inline (`cad/inline/*`), STEP through `CadRouter` to the Container or the unfold backend (`/flat-pattern`); `file_url` host must be in `CAD_INPUT_HOSTS` |
| 7 | `fix-article-links` (PARTIAL) | finish | `functions/content.ts` | STAFF | `{translation_id}` → `content/fix-links.ts` for that article group → `{links_fixed, articles_updated}`; `{fix_all: true}` → full pass |
| 8 | `fix-broken-tables` (OBSOLETE) | drop | 404 | — | one-off |
| 9 | `generate-daily-article` (PARTIAL) | finish | `functions/content.ts` | STAFF | `POST {}` (or `{title_id}`) → runs `content/generate-en.ts` synchronously for the next queue job or unprocessed title → `{success: true, title, article_id}` or `{message: "No unprocessed titles found", scheduled_silo}` |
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
| 23 | `send-campaign` (PORTED) | route | `functions/campaign.ts` → the `startCampaignSend` logic of `routes/marketing-send.ts` | STAFF | `{campaign_id}` → the same answers as `/api/marketing?action=send-campaign` (so `src/utils/campaignSend.ts` and its test are unchanged) |
| 24–27 | `send-confirmation-email`, `send-internal-rfq-notification-email`, `send-notification-email`, `send-rfq-confirmation-email` (OBSOLETE) | drop | 404 | — | `/api/emails` |
| 28 | `send-user-email` (NOT_PORTED) | port | `functions/send-user-email.ts` | STAFF | `{to, subject, content}` → Resend (`from` = `AUTH_MAIL_FROM`, `reply_to` = the caller's e-mail, HTML body) and an `user_emails` row (`folder 'sent'`, `user_id` = caller) → 200 `{success: true}`; validation 400 `{error}` |
| 29 | `telegram-leads-bot` (NOT_PORTED) | port | `functions/telegram.ts` (F7-25) | Telegram secret header and chat id | lead commands and status callbacks of the live function; approval callbacks call the decision logic of `routes/agent.ts` in-process (no relay); `GET ?action=digest` → STAFF |
| 30 | `telegram-tenders-bot` (NOT_PORTED) | port | same handler | same | tender commands (`/tenders`, `/high_tenders`, `/tender_stats`, `/tender_digest`, `/tender_<id>`, `/interested_`, `/dismiss_`, `/bidding_`) |
| 31 | `tender-collector` (PORTED) | drop | 404 | — | `cron/run-schedule.ts` + `collectors/tenders.ts` |
| 32 | `translate-article` (PARTIAL) | finish | `functions/content.ts` | STAFF | `{article_id, target_languages: [l]}` (one language) → synchronous translation → `{success, details: {<l>: {success, error?}}, gemini_overloaded}` (`error: 'GEMINI_OVERLOADED'` kept); `{article_id}` alone → every missing language, 3 at a time, 240 s budget; languages not done are enqueued on `translations` → `{success: true, translations: <done>, total_languages: <n>, queued: <n queued>, indexing: {indexnow: <bool>}}` |
| 33 | `update-partner-password` (NOT_PORTED) | port | `functions/partner-auth.ts` | STAFF | `{partnerId, newPassword}` → 200 `{success: true, message}`; errors as #5 (404 when the partner has no auth user: `{error: "Auth user not found for this partner"}`); `setPassword` |
| 34 | `xometry-review` (NOT_PORTED) | port | `functions/xometry-review.ts` | ADMIN_FN | `{action: 'pending'}` → offers; `{action: 'submit', code, price, leadtime, accept_review_row}`; `{action: 'skip', code}`; the claim `ready → submitting` is one `UPDATE xometry_offers SET status = 'submitting' … WHERE code = ? AND status IN (…) RETURNING …`; errors `{detail}` with the live statuses; secrets of §4.17 |

Live-only deployed functions without repository source (`resend-email`, `resend-webhook`, `enqueue-translations`, `process-translation-queue`, `diag-gemini-models`, `debug-test`, `simple-test`, `test-email-function`, `send-rfq-confirmation-email-v2`, `send-internal-rfq-notification-email-v2`, `send-rfq-confirmation-email-no-jwt`, `send-internal-rfq-notification-email-no-jwt`): dropped (no caller in the repository; Resend events already reach `/api/marketing?action=webhook`); they disappear with the project.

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
export function installDataInterceptor(o: InterceptorOptions): void;      // idempotent; active only when navigator.userAgent === 'Cloudflare-Workers' or force
export function uninstallDataInterceptor(): void;                          // tests
export function createDataFetch(o: InterceptorOptions, fallback?: typeof fetch): typeof fetch;   // explicit seam, no global patch
export function isDataOrigin(url: string): boolean;
// ===== workers/ops/src/data-plane/inprocess.ts, workers/site/src/data/inprocess.ts, workers/mail/src/index.ts =====
export function installOpsData(): void;   // module scope in ops/src/index.ts; env read lazily through `import { env } from 'cloudflare:workers'` (aliased in ops T1)
export function createOpsDataFetch(env: DataPlaneEnv, fallback?: typeof fetch): typeof fetch;
export function installSiteData(env: SiteDataEnv): void;   // per request, first statement of the site fetch(); keeps the latest env
export function installMailData(env: MailEnv): void;       // per message, first statement of email()
```

The interceptor replaces `globalThis.fetch` with a wrapper: a URL whose origin is the in-process origin or a legacy origin is re-addressed to the same path and handed to the Worker's handler with `service = (apikey header === serviceKey())`; every other URL goes to the original `fetch`. Per Worker the handler serves: ops — the whole data-plane app (§2.1, with the service principal allowed); site — `/rest/v1` (engine with the site's `DB`) and `GET/HEAD /storage/v1/object/public/*` (`STORAGE_FILES`), everything else 404; mail — `/rest/v1` only.

| Caller | Today | Phase 7 | Principal | Why this variant |
|---|---|---|---|---|
| ops `Db` port (`ports/index.ts:316`, `entrypoints/mail-ingest.ts:70`, `scrapers/route.ts:50`, the three Durable Objects) | `PostgrestDb` | `dbFromEnv(env)` → `D1Db` over `createEngine({driver: d1Driver(env.DB)})`; `PostgrestDb` when `DB` is not bound | service | One engine, no HTTP layer; T1 suites inject `MemoryDb` and stay unchanged; a contract test runs the same cases against `MemoryDb` and `D1Db` |
| ops MCP tools (`mcp/context.ts`) | supabase-js with `global.fetch` | the same client with `global.fetch = createOpsDataFetch(env)` | service (in-process key) | Explicit as D7-5 states; MCP tests use their own fetch seam |
| ops shimmed `api/*.js`, `api/_lib/*`, `lib/inventory/*` | supabase-js created at module scope from `process.env` | unchanged; `process.env.SUPABASE_URL` is the in-process origin and the service key is the in-process key (F7-4); the interceptor answers (`auth.getUser` of `api/_lib/admin-auth.js` reaches the in-process `/auth/v1/user`) | service; user for `getUser` | The files are frozen (G7-2); interception keeps them byte-identical |
| ops `restRequest` users (`routes/google-auth.ts`, `routes/marketing-webhook.ts`) and `ports/p5.ts` sitemap upload | `fetch` to `SUPABASE_URL` | unchanged code; interceptor | service | Their tests inject `fetchImpl` and stay as written |
| site gate lookups (`auth/db.ts` `serviceRest`/`userRest`), track (`api/marketing.js` via the shim) | `restRequest` / supabase-js | unchanged code; interceptor; user calls resolve the caller's access token (§4.5) | service / user | Gate tests use their fake upstream and stay as written |
| site JWT check (`auth/supabase-jwt.ts`) | remote `/auth/v1/user` | local mode (§4.9.6) when `AUTH_JWT_SECRET` and `DB` are bound | — | D7-9 |
| site SEO handler (`seo/handler.ts`, `seo/supabase.ts`) | global `fetch` to `env.SUPABASE_URL` with the anon key | unchanged; interceptor | anon (F7-18) | The 51 offline cases pass `fetch` explicitly and stay byte-identical; the replay test (§5.6) proves the D1 answers |
| site sitemap (`sitemap.ts` → `api/sitemap.js`, hard-coded legacy origin) | REST and public Storage | unchanged; interceptor covers the legacy origin; objects from R2 | anon / public | `sitemap.ts`, `api/sitemap.js` and their tests unchanged (F7-27) |
| mail Worker (`workers/mail/src/db.ts`) | raw `fetch` with the service key | unchanged; interceptor (`deps.fetch` stays the test seam) | service | Mail tests unchanged |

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
export function isDataPlanePath(pathname: string): boolean;   // the five prefixes of §4.1 (+ '/__t2/' when T2_DATA_ADMIN is '1')
export function handleDataPlane(request: Request, env: SiteDataEnv, ctx: ExecutionContext): Promise<Response>;
// realtime → realtime stub; everything else → env.OPS.fetch(request)  (no body buffering, no /api gates, no forward flag)
// ===== workers/ops/src/data-plane/app.ts =====
export function handleDataPlane(request: Request, env: DataPlaneEnv, ctx: ExecutionContext, o?: { service: boolean }): Promise<Response>;
```

Step 3b runs on every host the site serves (www, tenant subdomains, the preview host). Responses pass `finalise()` (preview `X-Robots-Tag` and HSTS as for every path; `finalise()` adds CORS only on `/api/*`), except 101 responses (§3.3 row 3). CORS lives in `data-plane/cors.ts`: when the `Origin` matches var `DATA_CORS_ORIGINS` (comma list; `*` matches one DNS label), the response gets `Access-Control-Allow-Origin: <origin>`, `Vary: Origin`, `Access-Control-Expose-Headers: content-range, x-supabase-api-version, x-total-count, link, content-profile`; `OPTIONS` with a matching origin → 204 with `Access-Control-Allow-Methods: GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS`, `Access-Control-Allow-Headers: authorization, apikey, x-client-info, content-type, prefer, accept, accept-profile, content-profile, x-supabase-api-version, x-upsert, cache-control, x-metadata, x-region, range`, `Access-Control-Max-Age: 600`; a non-matching origin gets no CORS headers (`OPTIONS` → 204 without them). Default value: `http://localhost:19001,http://localhost:8080,http://localhost:4173,https://*.micronshub.eu` (prerender, Vite dev, Vite preview, cross-host dashboard calls from tenant subdomains that use `VITE_SUPABASE_URL` directly).

### 4.15 Frontend (WP7-10; D7-4, D7-13, F7-7)

#### 4.15.1 `src/integrations/supabase/data-url.ts`

```ts
export const PUBLIC_ANON_KEY = 'microns-public-anon-key';
export interface DataEnv { VITE_SUPABASE_URL?: string; VITE_SUPABASE_ANON_KEY?: string; VITE_DATA_SAME_ORIGIN?: string; VITE_DATA_PREVIEW_HOSTS?: string }
export interface Loc { protocol: string; hostname: string; origin: string }
export function isDataHost(hostname: string, previewHosts: readonly string[]): boolean;   // micronshub.eu, one-label *.micronshub.eu, listed preview hosts
export function resolveDataUrl(env: DataEnv, loc: Loc | undefined): string;               // same origin when VITE_DATA_SAME_ORIGIN === '1', loc https and isDataHost; else VITE_SUPABASE_URL; throws when neither
export function resolveAnonKey(env: DataEnv, sameOrigin: boolean): string;                // sameOrigin → VITE_SUPABASE_ANON_KEY || PUBLIC_ANON_KEY; else VITE_SUPABASE_ANON_KEY (throws when missing, as today)
```

`client.ts` keeps `createClient<Database>(url, key)` with no options (D7-2) and the `supabase` export; the storage key follows the host (`sb-www-auth-token`, `sb-<tenant>-auth-token`, …), so every user signs in once (accepted, D7-4).

#### 4.15.2 Pages

| File | Change |
|---|---|
| `src/pages/dashboard/EmailInbox.tsx` | Keeps its channel; adds a 30 s `setInterval` that refetches the current folder while `document.visibilityState === 'visible'`, cleared on unmount and on folder or user change |
| `src/pages/dashboard/LeadMonitorPage.tsx` | The `reddit-collector` fetch (`:241`) sends `headers: await leadsApiHeaders()` like the three `leads-api` calls (F7-24); the three pinned `leads-api` call sites are untouched |

#### 4.15.3 Build workflows

`cf-preview.yml`: build env `VITE_DATA_SAME_ORIGIN: '1'`, `VITE_DATA_PREVIEW_HOSTS: ${{ vars.DATA_PREVIEW_HOSTS }}`. `cf-site-production.yml`: `VITE_DATA_SAME_ORIGIN: ${{ vars.DATA_CUTOVER == 'done' && '1' || '' }}`; a new guard fails the upload when `vars.SUPABASE_PAUSED == 'true'` and the `VITE_SUPABASE_URL` secret contains `.supabase.co` (a build after the pause must prerender from `https://www.micronshub.eu`, F7-17). `.env.example` documents the two variables. Vercel's settings are not touched.

### 4.16 Cron (D7-12)

No new cron expression and no code change in `cron/schedule.ts` or `cron/run-schedule.ts`: the schedule table already covers the ten pg_cron jobs (jobs 23, 24, 29 → `reddit-t1…t3`; 25 → `hn`; 28 → `tenders`; 17, 15, 22, 21, 19 → `content-daily` with steps generate, translate, fix_links, sitemap), and the Xometry GitHub Action is replaced by `xometry`. They read and write D1 through `D1Db` and the interceptor. The per-job flags are seeded ON (§4.3.5) and are the kill-switches (`scripts/phase7/flags.mjs`, F7-16). The Phase 5 7-day parity windows, the step-by-step switch-over S1–S8 and its SQL are dropped (DV7-9). The pg_cron jobs stop with the Supabase pause.

### 4.17 Configuration (WP7-12; names only, never values)

| Worker | Change |
|---|---|
| `microns-site` (top level and `env.production`, identical) | `d1_databases: [{binding: "DB", database_name: "microns-db", database_id: "<D1_ID_MICRONS_DB>"}]`; `r2_buckets` += `{binding: "STORAGE_FILES", bucket_name: "microns-storage", jurisdiction: "eu"}`; var `SUPABASE_URL` = `https://data.microns.internal`; `secrets.required` unchanged (values change: §9.3 OW7-3); optional secret `AUTH_JWT_SECRET` (F7-14) |
| `microns-ops` | `d1_databases` as above with `"migrations_dir": "migrations"`; `r2_buckets` += `STORAGE_FILES`; `ratelimits` += `AUTH_RATE_LIMIT_EMAIL` (`2005`, 5/60 s), `AUTH_RATE_LIMIT_IP` (`2006`, 30/60 s), `DATA_RATE_LIMIT_PUBLIC` (`2007`, 10/60 s; anonymous RPC and anonymous inserts, keyed by IP); vars `SUPABASE_URL` = `https://data.microns.internal`, `AUTH_MAIL_FROM` = `Microns Hub <info@micronshub.eu>`, `AUTH_REDIRECT_HOSTS` = `www.micronshub.eu` (the owner appends the preview host), `DATA_CORS_ORIGINS` (§4.14 default); `secrets.required` unchanged; optional secrets `AUTH_JWT_SECRET`, `TELEGRAM_WEBHOOK_SECRET`, `FACEBOOK_PAGE_ID`, `FACEBOOK_ACCESS_TOKEN`, `LINKEDIN_ORG_ID`, `LINKEDIN_ACCESS_TOKEN`, `XOMETRY_REVIEW_API_URL`, `XOMETRY_REVIEW_API_TOKEN`, `XOMETRY_PARTNER_AUTH_TOKEN`, `XOMETRY_PARTNER_COOKIE`, `XOMETRY_COUNTEROFFER_MUTATION`, `XOMETRY_COUNTEROFFER_OPERATION_NAME`; dependency `bcryptjs` 3.0.3 |
| `microns-mail` | `d1_databases` (`DB`); var `SUPABASE_URL` = `https://data.microns.internal`; `secrets.required` unchanged |
| All | `.dev.vars.example`: `AUTH_JWT_SECRET=dummy-not-a-secret`; the T2-only vars never in a committed config (G7-9) |
| Env types | `DataPlaneEnv extends OpsEnv` (`workers/ops/src/data-plane/env.ts`), `SiteDataEnv extends Env` (`workers/site/src/data/env.ts`), `MailEnv` += `DB?`; no field is added to `OpsEnv` or the site `Env` (the pinned field-count test stays as written) |

Deploy order (unchanged rule): `microns-ops` first, then `microns-mail` and `microns-site`. Every new credential goes onto the P0-2 consumer checklist on the day it is created.

### 4.18 Data move (`scripts/phase7/`, WP7-9; D7-14)

| Command (from `scripts/phase7`, after `npm ci`) | Contract |
|---|---|
| `node export.mjs --out <dir>` with `P7_SOURCE_DSN` | Opens one session with `SET default_transaction_read_only = on; SET TIME ZONE 'UTC'`; per live table `SELECT to_jsonb(t) FROM <t> t ORDER BY <pk>` → `<dir>/tables/<t>.jsonl`; `auth.users` (`id, email, encrypted_password, email_confirmed_at, confirmed_at, last_sign_in_at, raw_user_meta_data, raw_app_meta_data, created_at, updated_at`) → `<dir>/auth/users.jsonl`; `storage.objects` (bucket, name, size, mimetype, updated_at) → `<dir>/storage/manifest.json`; `<dir>/export-manifest.json` with per-table counts and SHA-256 of the canonical rows. Refuses an `--out` inside the git worktree; creates `<dir>` with mode 0700 and files with 0600 |
| `node transform.mjs --in <dir>` | Decodes every row with the generated schema and `codec.ts` (loaded by Node type stripping), canonicalises timestamps, rewrites `https://cfjrtmtaitwzggzpkhxi.supabase.co/storage/v1/object/public/` → `${P7_PUBLIC_ORIGIN:-https://www.micronshub.eu}/storage/v1/object/public/` in text and JSON values (counts per table and column), counts any other remaining occurrence of the project host (reported, not changed); writes `<dir>/sql/0000_reset.sql` (`PRAGMA defer_foreign_keys = true;` then `DELETE FROM` every live table, every agent-layer table and every auth table in reverse FK order; `feature_flags`, `impressum_settings`, `_sequences` and `_p7_state` are never emptied) and `<dir>/sql/NNNN_<table>.sql` in FK order (`auth_users` first), each starting with `PRAGMA defer_foreign_keys = true;`, one `INSERT` per row, every statement < 90 KB; a value too long for one statement is inserted with its first part and completed by `UPDATE … SET c = c || '<part>'` statements; files ≤ 2 MB; `<dir>/expected.json` (counts, checksums) |
| `node import.mjs --in <dir> --database microns-db --remote [--yes]` | Runs `npx wrangler d1 execute microns-db --remote --file <f> --yes` (wrangler of `workers/ops`) for `0000_reset.sql` then every table file in order; stops at the first failure (the full reload is re-run from the start); refuses when `_p7_state` holds `cutover_at` unless `--after-cutover`; `--local --persist-to <p>` for tests and T2 |
| `node verify.mjs --in <dir> --database microns-db --remote` | Per table: `SELECT count(*)` and the rows in PK order (pages of 500 through `wrangler d1 execute --json`), decoded with the same codecs, SHA-256 of the canonical lines; compares with `expected.json`; prints `table count ok|MISMATCH`; exit 1 on any mismatch |
| `node storage-copy.mjs --in <dir> --remote` with `P7_STORAGE_URL`, `P7_STORAGE_KEY` | For every object of the manifest: download through `GET <P7_STORAGE_URL>/storage/v1/object/authenticated/<bucket>/<name>` with the key, SHA-256, `npx wrangler r2 object put microns-storage/<bucket>/<name> --file … --content-type … --remote --jurisdiction eu`, read back and compare; prints `bucket objects bytes ok` |
| `node flags.mjs off\|on --database microns-db --remote` | `UPDATE feature_flags SET enabled = 0\|1 WHERE key IN (<the six per-job flags>)`, through the H-flags revision rule in SQL (the next `_sequences` value), F7-16 |
| `node run.mjs rehearsal\|final --out <dir>` | export → transform → import → verify → storage copy; `rehearsal` then runs `flags.mjs off`; `final` writes `_p7_state('cutover_at', <now>)` last; prints only counts, checksum verdicts and timings |

Checksums: canonical line = `JSON.stringify` of the decoded row with keys in schema column order; for tables without a PK (none today) the full row order. The auth export never leaves `<dir>`; it holds password hashes and e-mail addresses (personal data) and is part of the owner's final private export (D7-15).

---

## 5. Tests and gate (D7-18; every command runs in this container from the repository root without a Cloudflare account, a production host or a Supabase write)

### 5.1 Tiers

| Tier | Phase 7 use |
|---|---|
| T1 | vitest 5.0.3 in Node per package. D1 = `workers/shared/test/helpers/sqlite-driver.ts` (a `SqlDriver` and a `D1Database` shape over `node:sqlite DatabaseSync`, migrations of `workers/ops/migrations/*.sql` applied per test file, booleans as 1/0, `batch()` in one `BEGIN … COMMIT` with rollback on error, D1 error messages reproduced for UNIQUE, FK, CHECK and NOT NULL so `sqlErrorShape` is tested on both drivers). R2 = the R2 view of `workers/shared/test/helpers/fake-s3.ts`. Rate limits, mailer, clock and uuid faked |
| T2 | `wrangler dev --local` with site, ops (and mail in profile `agents`) on **local D1 and local R2** for every profile (§5.5) |
| T3 | Preview with rehearsal data (OW7-7) and the C7 smoke test (owner, §9) |

### 5.2 Engine (WP7-2; `workers/shared/test/data/engine/**`)

Required cases (each a test that fails without the behaviour): every operator of §4.4.3 on every column kind it accepts (incl. `eq.undefined` on uuid → 22P02, `ilike` with `_` keeps the wildcard meaning, `%term%` over 50 bytes uses `instr`, a 51-byte GLOB → 400, Greek text `ilike` documents ASCII-only folding); `not.` forms; `or=` with the three live strings of FE §2.4 and an unparsable one; `in` with quoted values containing `,()` and 1,000 values (one bound parameter); `cs`/`not.cs` on `text[]` and on `json` with `{a,b}` and `["x"]`; `ov`; order with NULLS defaults and `COLLATE NOCASE`; limit/offset; count exact with `Content-Range` (`0-9/42`, `*/0`, `*/*`); HEAD; single 406 bodies (0 and 2 rows) byte-equal to §4.4.4; select grammar (star, columns, quoted, aliases of embeds, two-level nesting, to-one null, to-many `[]`, ambiguous → 300, unknown → `PGRST200`, refused forms → `PGRST100`); writes (object, array with `columns` and a missing key → NULL, `missing=default`, defaults in JS and in SQLite, upsert merge and ignore with returning, conflict alias of §4.3.6, partial unique index target, unknown column → `PGRST204` naming the column, PATCH/DELETE without filter → `21000`, representation and single after writes, statuses 201/204/200); every error code of §4.4.8 with its status; codecs round-trip every `ColumnKind` (timestamps with offsets, micro- and milliseconds, trailing zeros, dates, times, Postgres array literals, enums); `sqlErrorShape` on both drivers; D1 limits respected by every generated statement (≤ 100 parameters, < 100 KB) over the full schema.

### 5.3 Policy matrix (WP7-3; `workers/shared/test/data/policy/**`)

The oracle is a hand-written `policy-matrix.expected.json` (table × class × command → `all` | `none` | `own` | `foreign-denied` …) written from §4.6.2, **not** generated from `RULES`. For every browser table and every class (anon, customer, partner, staff, admin, super_admin, tenant_admin) and command (S, I, U, D), seeded rows that the class owns and rows it does not own are read, inserted, updated and deleted through `handleRest`; the result must match the oracle. Also: every server-exposure table answers 42501 to every browser class and every command; the service principal reaches everything; embedded rows follow the target's SELECT rule (an order embedding a foreign customer shows `null`); masks M1 and M2 apply in select, filter and order and a write carrying the marker is refused (vectors in Appendix P §P-4); write-denied agent columns refused; `ANONORD` and `ANONFILE` accept an RFQ created 29 minutes ago and refuse 31 minutes, a non-approved RFQ, a second order and the 51st file; the guard rolls the whole batch back (no partial insert); `customers` rows linked by e-mail but not by `user_id` are invisible (F7-11).

### 5.4 Conformance with the real client (WP7-11; `workers/ops/test/compat/**`)

`@supabase/supabase-js` 2.101.1 (the root install, the same copy the browser bundles) with `global.fetch` = the ops data-plane app in-process (`handleDataPlane` over the T1 driver, fake R2, fake mailer), `auth: {persistSession: true, storage: <memory>}`:

| Group | Cases |
|---|---|
| PostgREST | `fixtures/call-shapes.json` holds the 343 live calls of `p7/frontend-calls.json` (`calls[]` without `dead_code`; fields `id`, `file:line`, `table`, `operation`, `select`, `filters` with operator and column, `modifiers`, `write`, `auth_role`, `result_shape`; no values). A builder turns each entry into a real supabase-js chain with synthetic values per column kind, signs in as a seeded user of its `auth_role`, runs it and asserts: no error; the `result_shape` (array, object, null); `count` present when asked; writes visible afterwards. A fixture test asserts 343 entries, the 52 distinct shapes and every live table. Negative pass: every staff-only call run as a customer returns no foreign rows and no write succeeds |
| RPC | `create_public_rfq` anon and signed in (customer resolution branches, numbering `RFQ-`/`ORD-` per UTC day, parts naming, concurrent calls on one day get distinct numbers), `next_po_number`, `my_rfq_ids`; a service-only RPC as anon → 401 |
| Auth | `signUp` (session, hook S1 rows, `user_already_exists`, weak password), `signInWithPassword` (a lower-cost and a cost-10 `$2a$` hash generated at run time; rehash to cost 10; wrong password and unknown e-mail give the same error; lockout), auto-refresh when `expires_at` is near (fake clock), refresh reuse within 10 s returns the same child and after 10 s revokes the session, `getUser`, `updateUser({password})` incl. `same_password`, `updateUser({data})`, `setSession` with a valid and an expired access token, `signOut()` global then a REST call with the old token → 401, `resetPasswordForEmail` → link from the fake mailer → `GET /auth/v1/verify` → 303 fragment parsed by auth-js `detectSessionInUrl` logic → `PASSWORD_RECOVERY`; a used link → `otp_expired` fragment; rate limit → 429 with "rate limit" in the message; a D1 failure on `/token` → 503 and the session is kept (no `SIGNED_OUT`) |
| Storage | `listBuckets`, `createBucket` (known, tenant, unknown), tenant logo `upload` multipart with `upsert`, `getPublicUrl` + GET with the security headers, `list` with `search`, `createSignedUrl` + GET without auth, expired token, `download` with the role rules of §4.10.1 |
| Functions | `functions.invoke('send-campaign')`, `invoke('xometry-review')` error with `{detail}` read from `error.context`, an unknown name → `FunctionsHttpError` 404, the relative `fetch('/functions/v1/create-partner-auth-user')` of `partnerAuthUtils.ts` through the site route (T2) |

### 5.5 T2 on local D1 (WP7-11; extension points §3.3 rows 9–10)

| Item | Rule |
|---|---|
| Configs | Every profile: `d1_databases` (`DB`, absolute `migrations_dir`) on site, ops (and mail), `r2_buckets` += `STORAGE_FILES`, `SUPABASE_URL` = the in-process origin, `T2_DATA_STUB_URL` = the stub server, `T2_DATA_ADMIN` = `1`; `wrangler d1 migrations apply microns-db --local --persist-to <tmp>/state` before the Workers start |
| Stub bridge | The T2-only `t2-bridge.ts` makes the interceptor first ask `POST <stub>/__stub/data-override` with method, path and query: a `stubRoute()` registration for a `/rest/v1`, `/auth/v1` or `/storage/v1` path answers as today and the call is recorded in `/__stub/calls` exactly as the stub recorded upstream calls before; without a registration the real engine answers. Earlier T2 tests that register canned answers therefore run unchanged |
| Seeds and reads | `/__stub/seed`, `/__stub/rows/<table>`, `/__stub/postgrest/reset` keep their request and response shapes and proxy to `<site>/__t2/data` (ops `t2-admin.ts`, service principal, only with `T2_DATA_ADMIN = 1`), which also offers `{op: 'mint', uid, email, roles}` (user, roles and a session; returns an access token) and `{op: 'fault', match, mode: 'status500'\|'throw'\|'hang', once}` |
| Tokens | Profiles `api`, `agents`, `jobs` set no `AUTH_JWT_SECRET`: the site gate keeps the remote check, answered through the bridge by the existing `/auth/v1/user` registrations. Profile `data` sets a random `AUTH_JWT_SECRET` per run and tests the production path |
| Profile `data` | `vitest.t2.data.config.ts`, files `workers/ops/test/t2-data/*.data.ts`: sign-in with an imported bcrypt hash; dashboard reads through `/rest/v1` on the site origin; quote form RPC + anonymous file reference + direct order; tenant logo upload and public GET; signed URL; partner creation through `/functions/v1/create-partner-auth-user` and sign-in as that partner; Realtime stub join and heartbeat over the site (Node 22 `WebSocket`); `/sitemap-complete.xml` served from R2; an SEO page from D1 rows; a schedule tick with `agent.growth.hn` on runs against D1 with the HN stub; an e-mail through the mail Worker lands in `inbound_emails` |
| Script | `workers/ops/package.json` `test:integration:data` = `T2_PROFILE=data vitest run -c vitest.t2.data.config.ts`; `PROFILES` gains `data` |

### 5.6 SEO

The 51 offline parity cases (`workers/site/test/helpers/seo-harness.ts`, fixtures `test/fixtures/seo/**`) run unchanged and stay byte-identical. New `workers/site/test/seo-d1-replay.test.ts` (WP7-11): rows reconstructed from the bodies of `rest.json` (other NOT NULL columns filled with synthetic values) are inserted into the T1 driver; every recorded URL, re-addressed to the in-process origin, is answered by `handleRest` as anon and must equal the recorded body after `JSON.parse` with the recorded status; then every case of `cases.json` runs `createSeoHandler({ fetch: createDataFetch(<site in-process handler>) })` and must produce the HTML, status and headers of the fixture-backed run byte for byte.

### 5.7 Other suites

| Suite | Owner | Content |
|---|---|---|
| Auth unit | WP7-5 | token claims and base64url form; HS256 verification; issuer, audience, expiry; session cache (TTL, revocation seen after expiry of the entry, `unavailable` not cached); bcrypt verify and rehash; lockout counter; redirect allow-list (www, tenant label, extra host, foreign host, `http:`, userinfo trick `https://www.micronshub.eu@evil`, path traversal); error bodies byte-equal to §4.9.3; `X-Supabase-Api-Version` on every answer; 503 on driver failure for every endpoint |
| Storage unit | WP7-6 | key normalisation (encoded `..`, double slashes, control characters, 1,025-byte key); bucket rules × principal; size and type limits; duplicate without upsert; signed-token tampering (other key, other bucket, expired); headers on every object answer |
| RPC and hooks | WP7-4 | every case of `supabase/tests/agent_layer/vectors/{rpc,flags-sync}.json` against D1; `complete_nesting_session`, `select_stock_for_session`, `get_stock_summary` on synthetic inventories against expected outputs derived from `live-functions.sql`; the article-queue functions; every hook of §4.8 on insert, update and upsert, also through `D1Db` |
| Data-move tools | WP7-9 | `node --test scripts/phase7/test/*.test.mjs` on synthetic fixtures (no network): transform of every kind incl. quotes, NUL refusal, Unicode, offsets, long values split into appends, URL rewrite counts, remaining-host counts; FK order (auth first, children after parents, self-references); reset file; chunk sizes; checksum equality export vs decoded import and a detected mismatch; `--out` inside the worktree refused; cutover marker refusal; flags SQL; storage plan; an end-to-end run with `--local --persist-to` (wrangler of `workers/ops`) into a fresh local D1 followed by `verify.mjs --local` |
| Frontend | WP7-10 | `data-url.test.ts` (every host class, flag on and off, missing values); `email-inbox-poll.test.tsx` (visible/hidden, cleanup); `lead-monitor-reddit-auth.test.ts` (session headers on the reddit call; the three pinned `leads-api` calls unchanged) |
| In-process | WP7-7 | interceptor routes only the two origins, never active in Node without `force`, service only with the exact key, legacy origin mapping; site route decisions for the five prefixes on www, tenant and preview hosts, `/api/*` and SEO paths unaffected, 101 pass-through; `OpsApi.fetch()` without a request still 404; `D1Db` contract parity with `MemoryDb` |

### 5.8 Gate G7 (run by the WP7-12 builder after wave 2; base = the commit before WP7-0)

| Row | Command | Pass |
|---|---|---|
| G7-a | `npm run cf:typecheck:all && npm --prefix workers/mail run typecheck && npm run cf:test:all && npm --prefix workers/mail test` | green; counts recorded |
| G7-b | `npm run cf:t2 && npm --prefix workers/ops run test:integration:agents && npm --prefix workers/ops run test:integration:jobs && npm --prefix workers/ops run test:integration:data` | green |
| G7-c | `npm --prefix workers/ops test -- test/compat` | 343 call cases and every auth, storage and function case green |
| G7-d | `npm --prefix workers/site test -- test/seo test/seo-d1-replay.test.ts && node tests/middleware/smoke.mjs && npm --prefix scripts/seo-parity test` | 51 cases byte-identical; replay equal; smoke and parity tool green |
| G7-e | `FE="workers/site/node_modules/.bin/vitest run -c tests/frontend-api/vitest.config.mjs"; $FE && workers/site/node_modules/.bin/vitest run -c tests/edge-functions/vitest.config.mjs && npx tsc --noEmit -p tsconfig.app.json && VITE_SUPABASE_URL=https://example.invalid VITE_SUPABASE_ANON_KEY=x npx vite build` (as G36-c; the prerender reaches no real host) | green; frontend type errors not above the 14 known ones (expected 0 after the regeneration of `types.ts`) |
| G7-f | `node scripts/phase7/schema/generate.mjs --check && node --test scripts/phase7/test/*.test.mjs scripts/dns-parity/test/*.test.mjs scripts/phase3/test/*.test.mjs scripts/phase6/test/*.test.mjs` | green |
| G7-g | `T=$(mktemp -d); (cd workers/ops && npx wrangler d1 migrations apply microns-db --local --persist-to "$T" && npx wrangler d1 execute microns-db --local --persist-to "$T" --command "PRAGMA foreign_key_check" --json)` | migrations apply; no FK row reported |
| G7-h | `npm --prefix workers/site run build:dry && node workers/site/scripts/check-bundle.mjs && npm --prefix workers/ops run build:dry && npm --prefix workers/mail run build:dry` | within limits; one copy of `bcryptjs` and `@supabase/supabase-js` in ops; no npm package in mail; no T2-only var in a production config |
| G7-i | `grep -c "supabase.co" workers/*/.wrangler/dry/*.js` | only the `LEGACY_DATA_ORIGINS` constant and the frozen `api/sitemap.js` string (a reviewed allow-list of occurrences); no `SUPABASE_URL` var with a Supabase host in any `wrangler.jsonc` |
| G7-j | `git diff --quiet $BASE -- vercel.json middleware.ts middleware api lib index.html vite.config.ts package-lock.json bun.lockb supabase` | exit 0 (G7-2) |
| G7-k | secret scan over `git diff $BASE` (G36-h patterns, split so the line never matches itself) | no output |
| G7-l | wording scan over added lines (G36-i patterns plus `Appendix P` content words and private finding IDs) | no output |
| G7-m | `git diff --name-only $BASE \| grep -v -E -f <scratch>/p7/g7-allow.txt` (allow-list written from §3.2) | no output |
| G7-n | earlier-test check: `git diff --name-only --diff-filter=MD $BASE -- 'workers/*/test/**' tests/` lists only the files of §3.3 rows 9–11 and §11.1 | exact |

### 5.9 Earlier tests that change on purpose

`workers/ops/test/config.test.ts:180` (`SUPABASE_URL` value, DV7-19); the T2 assertions of §3.3 row 10 that depended on the stub PostgREST's own semantics (each listed by WP7-11, DV7-20); `tests/e2e/agent-dashboard.spec.ts` (same-origin mocks, owner-run Playwright, DV7-24); any assertion that pins the exact `r2_buckets` list or adds a `d1_databases` stanza check in the site or ops config tests (listed by WP7-12, DV7-19). Nothing else may change.

---

## 6. Work packages (disjoint ownership; acceptance runnable here)

### WP7-0 Contracts (wave 0, ≈ 2 h)

Goal: every interface of §4 exists with exact signatures, so wave 1 builds in parallel. Owns (until handed over, §3.2): `workers/shared/src/data/types.ts`, `constants.ts`, stub files of every module in §3.2 (exported signatures, bodies `throw new Error('not implemented: WP7-n')`), `workers/ops/src/data-plane/env.ts`, `workers/site/src/data/env.ts`; `workers/ops/package.json` + `package-lock.json` (`bcryptjs` 3.0.3 exact, script `test:integration:data`); root `package.json` script `cf:p7:tools` = `node --test scripts/phase7/test/*.test.mjs`. Acceptance: `npm run cf:typecheck:all && npm --prefix workers/mail run typecheck` green; `npm run cf:test:all` unchanged counts.

### WP7-1 Schema and migrations (D7-6)

Goal: §4.3 artefacts from the snapshot. Owns: `scripts/phase7/schema/**`, `scripts/phase7/test/schema.test.mjs`, `workers/ops/migrations/0001_schema.sql`, `0002_seed.sql`, `workers/shared/src/data/schema.generated.ts`, `src/integrations/supabase/types.ts` (generated). Depends: WP7-0. Delivers the generated metadata first (the other packages test against it). Acceptance: `node scripts/phase7/schema/generate.mjs --check`; `node --test scripts/phase7/test/schema.test.mjs` asserting: 72 live tables + 7 agent-layer tables + `impressum_settings` + 4 auth tables + 3 internal tables, 1 view; every live column with its §4.3.1 kind; every live PK, unique, FK (6 to `auth_users`), CHECK and btree index translated (the 4 GIN indexes listed as dropped); agent-layer columns and CHECK lists equal `supabase/migrations/20261005_agent_layer.sql` (parsed in the test); the flag seed rows and values of §4.3.5; snapshot rules of §4.3.7; G7-g; `npx tsc --noEmit -p tsconfig.app.json` with the regenerated `types.ts` not above 14 errors.

### WP7-2 Engine core (D7-3)

Goal: §4.2, §4.3.2–§4.3.4, §4.4, the enforcement mechanics of §4.6.4 (calling WP7-3's compiler), hook and RPC invocation points (calling WP7-4). Owns: the WP7-2 files of §3.2 and `workers/shared/test/{helpers/sqlite-driver.ts,helpers/data-fixtures.ts,data/engine/**}`. Depends: WP7-0; WP7-1 metadata for full-schema tests (a mini schema fixture before that). Acceptance: `npm --prefix workers/shared test -- test/data/engine` (§5.2) and `npm --prefix workers/shared run typecheck`.

### WP7-3 Policies (D7-7)

Goal: §4.5 context and classes, §4.6 rules, compiler, masks. Owns: `workers/shared/src/data/policy/**`, `workers/shared/test/data/policy/**` (incl. `policy-matrix.expected.json`). Reads Appendix P §P-4. Depends: WP7-0. Acceptance: `npm --prefix workers/shared test -- test/data/policy` (§5.3; runs on WP7-2's engine once it lands, on a minimal harness before).

### WP7-4 RPC and hooks (D7-8)

Goal: §4.7 and §4.8 (except S1). Owns: `workers/shared/src/data/rpc/**`, `workers/shared/src/data/hooks.ts`, `workers/shared/test/data/{rpc/**,hooks.test.ts}`. Depends: WP7-0. Acceptance: `npm --prefix workers/shared test -- test/data/rpc test/data/hooks.test.ts` incl. every vector case.

### WP7-5 Auth (D7-9)

Goal: §4.9 incl. hook S1, `session-token.ts`, the two `supabase-jwt.ts` extensions, `auth/admin.ts`. Owns: the WP7-5 files of §3.2, `workers/ops/test/data-plane/auth/**`, `workers/shared/test/auth/{session-token,supabase-jwt-local}.test.ts`, `workers/site/test/auth-local.test.ts`. Reads Appendix P §P-5. Depends: WP7-0. Acceptance: `npm --prefix workers/ops test -- test/data-plane/auth && npm --prefix workers/shared test -- test/auth && npm --prefix workers/site test -- test/auth-local.test.ts test/gates.test.ts test/gate-oauth.test.ts test/gate-tracking.test.ts test/agent-gate.test.ts` (the existing gate tests unchanged and green).

### WP7-6 Storage (D7-10)

Goal: §4.10. Owns: `workers/shared/src/storage/compat/**`, `workers/ops/src/data-plane/storage/**`, `workers/ops/test/data-plane/storage/**`, `workers/shared/test/storage/compat/**`. Depends: WP7-0. Acceptance: `npm --prefix workers/ops test -- test/data-plane/storage && npm --prefix workers/shared test -- test/storage/compat`.

### WP7-7 Data plane, in-process access and wiring (D7-3, D7-5)

Goal: `handleDataPlane` (routing, CORS, principal, logging), `realtime-stub.ts`, `inprocess.ts`, `t2-bridge.ts`, `D1Db` and `dbFromEnv`, the site route, the extension points §3.3 rows 3–8. Owns: the WP7-7 files of §3.2 and their tests. Depends: WP7-2…WP7-6 (stubs suffice to start). Acceptance: `npm --prefix workers/ops test -- test/data-plane/app.test.ts test/data-plane/cors.test.ts test/data-plane/inprocess.test.ts test/data-plane/d1-db.test.ts && npm --prefix workers/site test -- test/data-route.test.ts && npm --prefix workers/shared test -- test/data/inprocess.test.ts test/data/principal.test.ts test/data/realtime-stub.test.ts && npm --prefix workers/mail test`; the full `npm run cf:test:all` stays green with unchanged earlier counts.

### WP7-8a Function router and content, leads, collectors, campaign, social handlers (D7-11)

Goal: §4.11 router, registry, auth gate and rows 7, 9, 11, 16, 17, 18, 22, 23, 32 plus the 404 rows. Owns: `functions/{router,registry,auth-gate,content,leads,collectors,campaign,social}.ts` and their tests. Depends: WP7-0. Acceptance: `npm --prefix workers/ops test -- test/data-plane/functions` (own files): each routed function with a staff session (contract bodies of §4.11), without a session (401) and with a customer session (403); every dropped name → 404 body of F7-23; translate synchronous and budget paths with the Gemini stub; sitemap written to fake R2 and the public URL in the answer.

### WP7-8b Partner auth, user e-mail, Telegram, Xometry review, CAD handlers (D7-11)

Goal: §4.11 rows 5, 6, 10, 28, 29, 30, 33, 34 and `src/cad/pdf-builder.ts` (port of the edge function's pdf-lib layout; `pdf-lib` and `@pdf-lib/fontkit` already in the ops bundle). Owns: `functions/{partner-auth,send-user-email,telegram,xometry-review,cad}.ts`, `src/cad/pdf-builder.ts`, their tests. Reads Appendix P §P-6. Depends: WP7-0, WP7-5 `admin.ts`. Acceptance: `npm --prefix workers/ops test -- test/data-plane/functions` (own files): partner create and set password (then sign-in with the new password), duplicate 409; Telegram secret header and chat id enforced, lead and tender commands answered from D1, approval callback reaches the decision logic once; Xometry claim race (two submits, one wins); a manufacturing PDF for the STL and DXF samples of `workers/ops/test/fixtures` with `%PDF` and the live `analysis` keys.

### WP7-9 Data-move tools (D7-14)

Goal: §4.18. Owns: the WP7-9 files of §3.2. Depends: WP7-0, WP7-1 (schema metadata). Reads Appendix P §P-3. Acceptance: `node --test scripts/phase7/test/*.test.mjs` (§5.7 row 4); `node scripts/phase7/run.mjs --help` prints the commands; no test opens a network connection (run with `HTTPS_PROXY=http://127.0.0.1:9 NODE_USE_ENV_PROXY=1`, as G36 did).

### WP7-10 Frontend and build workflows (D7-4, D7-13)

Goal: §4.15. Owns: the WP7-10 files of §3.2. Depends: WP7-0. Acceptance: G7-e; the frontend tests of §5.7; `git diff $BASE -- src/` touches only `client.ts`, `data-url.ts`, `EmailInbox.tsx`, `LeadMonitorPage.tsx` (and `types.ts` from WP7-1); both workflow files still parse and keep every earlier step (reviewed diff limited to the env lines and the one new guard step).

### WP7-11 Conformance, SEO replay, T2 on D1 (D7-18)

Goal: §5.4, §5.5, §5.6. Owns: `workers/ops/test/compat/**`, `workers/site/test/seo-d1-replay.test.ts`, the harness files of §3.3 row 9, `workers/ops/src/data-plane/t2-admin.ts`, `workers/ops/vitest.t2.data.config.ts`, `workers/ops/test/t2-data/**`, and the T2 assertion edits of §3.3 row 10 (with the list in its hand-over). Depends: WP7-1…WP7-8. Acceptance: G7-b, G7-c, G7-d.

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
| `types.ts` regenerated | type-only | type-only |

---

## 9. Owner checklist (rows for `docs/migration/MANUAL_STEPS.md`; Dimitris unless marked Both)

### 9.1 Earlier rows superseded or changed by Phase 7 (D7-17)

| Row | Status | Reason or new form |
|---|---|---|
| P0-6, Q16, OW6-5 | superseded | The Supabase Auth URL configuration is replaced by the ops var `AUTH_REDIRECT_HOSTS` (OW7-6) |
| Q23 | answered | D7-9 (Workers-native auth on D1), D7-13 (Realtime stub + polling) |
| Q6 | answered | Every deployed function, incl. the 16 live-only ones, is dropped or ported (§4.11) and disappears with the project |
| P1-11 | changed | Auth flows are tested on the preview against the compat (OW7-8) |
| O-14 | changed | E2e users are created by sign-up on the preview; staff role rows through `wrangler d1 execute … --remote` (`INSERT INTO user_roles …`, values outside git) |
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

| Owner ID | Step | When | Blocks | Reference |
|---|---|---|---|---|
| OW7-1 | Review F7-1…F7-27 and DV7-1…DV7-26; accept or change them; then merge the Phase 7 build PR once G7 is green (Vercel's build changes nothing, §8) | Day 1, first | every OW7 row | §1.2, §11.1 |
| OW7-2 | `npx wrangler d1 create microns-db --jurisdiction=eu`; send Claude the id (not a secret), Claude commits it in place of `<D1_ID_MICRONS_DB>` in the three `wrangler.jsonc`; `npx wrangler r2 bucket create microns-storage --jurisdiction eu`. Credential checklist: the database and the bucket | Day 1 | OW7-5 | §4.1 |
| OW7-3 | Secrets, names only here (credential checklist the same day): `AUTH_JWT_SECRET` = `openssl rand -base64 48` → ops `npx wrangler secret put AUTH_JWT_SECRET` (in `workers/ops`), site `npx wrangler versions secret put AUTH_JWT_SECRET` (site-secret procedure; `--env production` from S11); in-process service key = `openssl rand -hex 32` → `SUPABASE_SERVICE_ROLE_KEY` on ops and mail (`secret put`) and the site (`versions secret put`); `SUPABASE_ANON_KEY` = `microns-public-anon-key` on ops and site; `TELEGRAM_WEBHOOK_SECRET` = 64 hex on ops; optional on ops: `FACEBOOK_PAGE_ID`, `FACEBOOK_ACCESS_TOKEN`, `LINKEDIN_ORG_ID`, `LINKEDIN_ACCESS_TOKEN`, `XOMETRY_REVIEW_API_URL`, `XOMETRY_REVIEW_API_TOKEN`, `XOMETRY_PARTNER_AUTH_TOKEN`, `XOMETRY_PARTNER_COOKIE`, `XOMETRY_COUNTEROFFER_MUTATION`, `XOMETRY_COUNTEROFFER_OPERATION_NAME` (values from the providers: Supabase function secrets cannot be read back). Check: `npx wrangler secret list` shows the names | Day 1 | OW7-6 | §4.17 |
| OW7-4 | Repository variables: `DATA_PREVIEW_HOSTS` = the preview host(s); `DATA_CUTOVER` and `SUPABASE_PAUSED` not set yet. Send Claude the preview host for `AUTH_REDIRECT_HOSTS` (ops var) | Day 1 | OW7-6 | §4.15.3 |
| OW7-5 | `cd workers/ops && npx wrangler d1 migrations apply microns-db --remote`; then `node scripts/phase7/flags.mjs off --database microns-db --remote` (jobs held off, F7-16); record `npx wrangler d1 time-travel info microns-db --json` (bookmark, privately) | Day 1 | OW7-6 | §4.3.5 |
| OW7-6 | Deploy `microns-ops` (`cf-ops.yml`, `deploy: true`), then `microns-mail` (`cf-mail.yml`), then a preview of the site (`cf-preview.yml`) | Day 1 | OW7-7 | §4.17 |
| OW7-7 (Both) | Rehearsal copy from your machine: `cd scripts/phase7 && npm ci && P7_SOURCE_DSN=<read-only connection string> P7_STORAGE_URL=https://cfjrtmtaitwzggzpkhxi.supabase.co P7_STORAGE_KEY=<key> node run.mjs rehearsal --out ~/microns-p7/rehearsal-1` (outside the repository); every table `ok`, storage `ok`; send Claude the printed summary (counts only) | Day 1–2 | OW7-8 | §4.18 |
| OW7-8 (Both) | Preview acceptance on the preview host: sign in with your existing account and password; dashboard pages (RFQs, orders, customers, marketing, blog, leads, settings, SEO console, tenants); customer and partner portals with test accounts; the public quote form as a visitor (with a file and a direct order); password reset to your own address (mail arrives, link opens the preview); a tenant logo upload; "generate sitemap"; one article translation. Claude fixes defects the same day; repeat OW7-7 when a fix touched data | Day 2 | C7 | §5 |
| OW7-9 | Phase 3 zone steps S1–S10 (OW3-3) from Day 1 with the waits of §10; S11 readiness (OW3-4…OW3-6) incl. the production config without placeholders (`check-production.mjs config`), the routes without a Worker, the real Turnstile pair, and zone security settings that never challenge `/rest/v1`, `/auth/v1`, `/storage/v1`, `/functions/v1`, `/realtime/v1` (a browser data call cannot solve a challenge) | Day 1–3 | C7 | PLAN.md §6; OW3-3…OW3-6 |
| OW7-10 (Both) | Rehearsal copy 2 the day before C7 (same command, new `--out`); note its duration (it sizes the C7 window) | Day 3 | C7 | §4.18 |
| OW7-11 | C7 start (a quiet hour outside 06:00–09:30 UTC, when the content and tender jobs run): announce a 30-minute maintenance to the active users; record a D1 Time Travel bookmark | Day 4 | OW7-12 | §2.3 |
| OW7-12 (Both) | Final copy: `node run.mjs final --out ~/microns-p7/final` — this directory is your final private Supabase export (D7-15): keep it encrypted, never in git; every row `ok` | C7 | OW7-13 | §4.18 |
| OW7-13 | Repository variable `DATA_CUTOVER = done`; `cf-site-production.yml` `upload` (the prerender still reads Supabase, F7-17), parity on the version preview URL against the S11 baseline (OW3-6 f), `deploy` | C7 | OW7-14 | §4.15.3 |
| OW7-14 | Record flips S12–S14 (`www`, apex, wildcard proxied) with the DNS checks of OW3-7 | C7 | OW7-15 | PLAN.md §6 |
| OW7-15 (Both) | Smoke test on `https://www.micronshub.eu` within 15 minutes: sign in; one dashboard list; a small anonymous quote; one SEO page per sampled language; `/sitemap-complete.xml`; a password-reset mail to your address; one tenant subdomain page. Stop rule: anything not fixable in minutes → rollback of §9.4 row 1 | C7 | OW7-16 | §9.4 |
| OW7-16 | Pause the Supabase project (Dashboard → Project settings → Pause project); note the time; repository variable `SUPABASE_PAUSED = true`; repository secrets `VITE_SUPABASE_URL` = `https://www.micronshub.eu` and `VITE_SUPABASE_ANON_KEY` = `microns-public-anon-key` | C7 | OW7-17 | D7-12, F7-17 |
| OW7-17 | Jobs on: `node scripts/phase7/flags.mjs on --database microns-db --remote`; repository variable `XOMETRY_SCAN_SCHEDULE = off` (the Python Action no longer reaches a database); Telegram `setWebhook` to `https://www.micronshub.eu/functions/v1/telegram-leads-bot` with `secret_token` = the value of OW7-3, then `getWebhookInfo` | C7 | — | §4.16, F7-25 |
| OW7-18 | Data values in D1 through the dashboard flag edit (AG-4) or `wrangler d1 execute`: the `agent.content_daily` model (or accept the default), the `agent.ops_digest` recipient; P5 S9 CAD checks, then `CAD_BACKEND_DEFAULT = "container"` | C7 + hours | OW7-21 | OW5-5; P5 S9 |
| OW7-19 (Both) | About 24 h observation: Workers Logs (no data-plane 5xx other than counted 503s; no auth 5xx; D1 errors), one `agent_runs` row with an outcome per scheduled slot, GSC coverage, mail flow; sign the combined Phase 3 + Phase 7 gate in the PLAN.md gate log | Day 5 | OW7-20 | §10 |
| OW7-20 | Pause the Vercel project (do not delete it) and keep it paused until the end of the week | Day 5 | — | D7-16 |
| OW7-21 | After the CAD Container passed the S9 checks: stop the VPS (keep its disk until the end of the week) | Day 5–6 | — | D7-16 |
| OW7-22 | End of the week: delete the Xometry Action secrets (`XB_DB_DSN`, `XB_PARTNER_AUTH_TOKEN`, `XB_PARTNER_COOKIE`); take the Supabase consumers off the P0-2 checklist (they retire with the project); delete the paused Vercel project only after the DNS check of OW6-11; keep the Supabase project paused until the D1 Time Travel window makes it unnecessary (30 days recommended) | Day 7 | — | D7-15 |
| OW7-23 | Merge the WP7-13 commits (docs; the `index.html` preconnect in its own commit) | Day 6–7 | — | §6 |

### 9.4 Rollback (D7-15)

| Situation | Rollback | Time | Data |
|---|---|---|---|
| Before OW7-16 (Supabase still running) | Record flips back to DNS-only Vercel (PLAN.md §6.5); `DATA_CUTOVER` unset | ≈ 10 min | Writes made on Cloudflare since OW7-12 are not copied back |
| After OW7-16, a defect in the compat | Fix forward; or `wrangler versions deploy <previous site version>` for a frontend regression; or D1 Time Travel restore to a bookmark (`npx wrangler d1 time-travel restore microns-db --bookmark=<b>`) | minutes | Time Travel discards writes after the bookmark |
| After OW7-16, full return to Vercel | Restore the Supabase project (Dashboard), then the record flips | ≈ 1 h | Writes on Cloudflare since OW7-12 are lost; the final export (OW7-12) is the reference |
| After the Supabase project is deleted | D1 Time Travel (30 days) and the final private export | — | — |

---

## 10. One-week schedule and the risk of each compression (D7-16)

| Day | Work | Compression | Risk and mitigation |
|---|---|---|---|
| 1 | OW7-1…OW7-7; prerequisites (§9.2); Phase 3 S1–S5 and, if a DS record exists, its removal (S6) | Phase gates 2, 4, 5 and 6 are signed together with Phase 7 (one gate run, G7) | Less separation between phases; mitigated by the local gate (G7) covering every earlier suite and by the preview acceptance |
| 2 | OW7-8; S7–S10 (NS switch, T) as soon as `dns-parity ds --expect absent` passes on every parent server | DS wait shortened to the measured DS TTL (from P0-4) instead of a fixed 3 days | A resolver with a cached DS fails DNSSEC validation for the zone; mitigated by waiting at least the DS TTL from P0-4 plus 1 h, checked with `scripts/dns-parity.mjs ds` |
| 3 | S11 readiness; OW7-10 | C (the `www` flip) at T + 1–2 days instead of T + 3 days | A resolver still holding the old NS would reach Vercel after the Supabase pause and see a broken site; mitigated: C7 not before T + the parent NS TTL from P0-4 + 1 h |
| 4 | C7 (OW7-11…OW7-18) | Phase 3 flip and data cutover in one window (F7-6); the Phase 5 step-by-step switch-over and its 7-day parity window dropped | Harder to tell which layer failed; mitigated by the OW7-15 smoke test before the pause and the stop rule. Jobs run on Cloudflare from day 4 without a parity window; mitigated: the jobs ran on Cloudflare code in T2 and the preview; each run writes an `agent_runs` row (OW7-19) |
| 4 | Supabase paused right after the smoke test | No read-only Supabase period (PLAN.md planned 30 days) | Rollback after the pause needs a restore (≈ 1 h); mitigated: the final export, Time Travel, and keeping the project paused (not deleted) for 30 days |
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
| DV7-1 | P7-7: typed `/api/data/*` client, 77 frontend files rewritten | Supabase-compatible data plane; `src/` changes in 4 files | D7-2 |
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
| DV7-15 | D7-12: pause "right after the final data copy" | Pause after the 15-minute smoke test; jobs held off until the pause, so the two never run jobs at the same time | The smoke test needs Supabase alive for the rollback |
| DV7-16 | P7-2: every former row rule carried over | Ownership of customer rows by `user_id`; e-mail matching only at sign-up and in the quote RPC | F7-11 |
| DV7-17 | `on_conflict` must name a unique key | Alias `campaign_id,subscriber_id` → the new 3-column unique key | §4.3.6 (D7-6 fix) |
| DV7-18 | `cs` with an array literal on a JSON column fails | Accepted as a JSON array | §4.3.6 (D7-6 fix) |
| DV7-19 | Pinned `SUPABASE_URL` literal (`workers/ops/test/config.test.ts:180`); exact binding lists in config tests | New value / new bindings | F7-4, §4.17 |
| DV7-20 | T2 on the stub PostgREST | T2 on local D1 with the stub bridge; assertions that depended on the stub's own semantics changed and listed | D7-18 |
| DV7-21 | Telegram relay function forwarding approvals over HTTP with an HMAC | One ops route; approvals handled in-process | F7-25 |
| DV7-22 | `OpsApi.fetch` answers 404 for everything | Serves the data plane for its prefixes; 404 otherwise and without a request | F7-1 |
| DV7-23 | P7-5: buckets moved as they are | Per-bucket rules of §4.10.1 (public read only for `sitemaps` and `tenant-*`; no anonymous writes) | D7-10 |
| DV7-24 | `tests/e2e/agent-dashboard.spec.ts` mocks REST and auth on a separate host | Mocks the same-origin paths | D7-4 |
| DV7-25 | Partner functions use the Auth admin HTTP API | In-process `auth/admin.ts`; `/auth/v1/admin/*` → 403 | F7-19 |
| DV7-26 | P7-6: function callers unchanged | The single-subreddit scan requires a staff session; one frontend call site sends the session headers | F7-24 |

### 11.2 Risks (RISKS.md R-64…R-70 and new)

| # | Risk | Likelihood / impact | Mitigation |
|---|---|---|---|
| R7-1 (R-64) | An authorisation defect in the engine exposes or blocks rows | Medium / Critical | Default deny; hand-written oracle (§5.3) over every table × class × command; conformance with the real client; embedded rows filtered; server tables refuse browsers before any SQL; guard rollback |
| R7-2 (R-65) | Users cannot sign in after C7 | Low / High | Hashes imported and verified (23 of 23 have one); rehearsal sign-in with the owner's own account (OW7-8); reset mail tested; 503 never signs a user out |
| R7-3 (R-66) | D1 dialect or limit gap at runtime (LIKE length, parameters, statement size, collation, Unicode case) | Medium / Medium | §4.4.3 strategies; G7-7 rules tested over the full schema; documented approximations (F7-10) |
| R7-4 (R-69) | SEO output changes with the data source | Low / Critical | Unchanged handler; the 51 cases; the replay test; parity on the production version URL before deploy (OW7-13) |
| R7-5 | The prerender of a build after the pause reads a dead host and ships empty pages | Medium / High | Guard of §4.15.3 and OW7-16 updating `VITE_SUPABASE_URL` in the same step |
| R7-6 | Zone bot protection challenges data-plane requests | Medium / High | OW7-9 check; smoke test |
| R7-7 | Writes during the maintenance window are lost | Low / Low | Announcement; volumes (2 RFQs to date); the final export keeps them for manual replay |
| R7-8 | Provider secrets for social posting and Xometry review are not at hand | Medium / Low | Routes answer with per-platform errors or 503 until set; no other feature depends on them |
| R7-9 (R-68) | Backups weaken | Low / High | Time Travel 30 days; the final private export; FU7-2 scheduled exports |
| R7-10 (R-70) | Vendor concentration | High / Medium | FU7-2 |
| R7-11 | Combined cutover hides the cause of a failure | Medium / Medium | Stop rule and rollback before the pause; logs per surface (`data <surface> …`) |
| R7-12 | Local-vs-production gaps (SQLite version, limits not enforced locally) | Medium / Medium | Features ≤ SQLite 3.44 (G7-7); size checks in the engine itself; preview acceptance on real D1 |

### 11.3 Follow-ups not built (each needs an owner yes)

| # | Item |
|---|---|
| FU7-1 | Confirm the e-mail address with a one-time link before sign-up links existing customer rows to the new account |
| FU7-2 | Scheduled D1 export and R2 copy to storage outside Cloudflare (R-70) |
| FU7-3 | Rename the `SUPABASE_*` env names and remove `PostgrestDb`, the remote JWT path and the stub PostgREST (after 30 days) |
| FU7-4 | `postgres_changes` events from the writers if Realtime is wanted again |
| FU7-5 | Unicode case folding for `ilike` (normalised search columns) |
| FU7-6 | Delete the paused Supabase project after the Time Travel window; delete `supabase/functions/**` and `supabase/config.toml` with `scripts/phase6/cleanup.sh` |
| FU7-7 | Turnstile on sign-up and recovery (needs a frontend change) |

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

First version (2026-12-06). The critique pass records its findings here; the public sections are corrected in place.
