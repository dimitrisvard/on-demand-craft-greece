# Phase 7 data-move tools

Tools that copy the Supabase data into the D1 database `microns-db` and the stored files into the R2 bucket
`microns-storage` (build spec [PHASE7_SPEC.md](../../docs/migration/specs/PHASE7_SPEC.md) §4.18, decision D7-14). The
schema generator in `schema/` is a separate tool of the same package (§4.3).

Every copy is a full, idempotent reload: export from the source in one read-only snapshot, transform with the
generated schema and the engine's own codecs, import into D1, verify by counts and checksums, copy the files. Nothing
is ever written to the source.

## Requirements

- Node 22.18 or later (the tools load `workers/shared/src/data/codec.ts` and `schema.generated.ts` with Node's type
  stripping, so the data move encodes and decodes exactly as the Workers do).
- `npm ci` in this directory (its only dependency is `pg` 8.23.1, pinned).
- `npm --prefix workers/ops ci`: the tools run the wrangler of `workers/ops` (its configuration and version).
- For `--remote`: `npx wrangler login`, or `CLOUDFLARE_API_TOKEN` with D1 Edit, R2 Edit and Workers KV Storage Edit.

## Rules every tool keeps

| Rule | Effect |
|---|---|
| Credentials come only from environment variables | An argument that contains `postgres://`, `postgresql://`, `password=` or `sslkey`, or a run of 32 or more letters, digits, `-` or `_` (the shape of a key or a token), is refused with exit 2 and is never echoed; so are the options `--dsn`, `--key` and `--token`. Keep directory names shorter than 32 characters per path segment. Type secrets at a hidden prompt (`read -rs P7_SOURCE_DSN && export P7_SOURCE_DSN`) so they stay out of shell history |
| Output is counts, table names, checksum verdicts and timings | No row value, e-mail address, object name, key name or hash is ever printed |
| Child output is never passed on | wrangler runs with `stdio: ['ignore', 'pipe', 'pipe']`; its output is parsed in memory. A failure prints only the SQLite error class (`UNIQUE`, `FOREIGN KEY`, `CHECK`, `NOT NULL`, `TOO BIG`, `OTHER`), the table and the file number. The child gets no source credential (`P7_SOURCE_DSN`, `P7_SOURCE_CA`, `P7_STORAGE_KEY`, `PGPASSWORD` are removed from its environment) and sends no metrics; its log files go to a private directory |
| Private output | `--out`, `--in`, `--a`, `--b`, `--base` and `--persist-to` must lie outside every git worktree; directories are created with mode 0700, files 0600. A `--local` import or storage copy needs `--persist-to` (without it wrangler would keep the imported rows or files under `workers/ops/.wrangler/state`, inside this repository) |
| The export directory holds personal data and credentials in clear | Keep it on an encrypted disk outside the repository; delete the rehearsal directories after the cutover; keep the final one as the private final export |

## Environment

| Variable | Used by | Meaning |
|---|---|---|
| `P7_SOURCE_DSN` | `export.mjs` | `postgresql://` URI of the session pooler (port 5432) or the direct host; port 6543 (transaction pooler) and any TLS parameter in the URI are refused |
| `P7_SOURCE_CA` | `export.mjs` | Path of the database's CA certificate (PEM). TLS is always verified against it (`rejectUnauthorized: true`); `NODE_TLS_REJECT_UNAUTHORIZED=0` is refused |
| `P7_STORAGE_URL` | `storage-copy.mjs` | `https://` origin of the source storage |
| `P7_STORAGE_KEY` | `storage-copy.mjs` | Key that may read every stored object; sent as `apikey` (and as a Bearer token when it is a JWT); redirects are never followed |
| `P7_PUBLIC_ORIGIN` | `transform.mjs` | Origin of rewritten public object URLs (default `https://www.micronshub.eu`) |
| `P7_WRANGLER_JS` | tests only | A fake wrangler script in place of the one of `workers/ops` |

## Commands (run from this directory)

| Command | What it does |
|---|---|
| `node run.mjs rehearsal --out <dir>` | export → transform → import → verify → storage copy → `flags.mjs off` (the per-job flags stay held off) |
| `node run.mjs final --out <dir> [--after-cutover]` | export → transform → import → verify → storage copy → writes the cutover marker `_p7_state('cutover_at')` last. `--after-cutover` (a retried cutover after a rollback) is passed to the import |
| `node run.mjs delta --base <final dir> --out <dir>` | export only, then `diff.mjs` against the final copy: the check before the source is paused (exit 4 when anything differs) |
| `node export.mjs --out <dir>` | One `REPEATABLE READ READ ONLY` transaction (time zone UTC, statement timeout 120 s) for every read. Pre-flight first: the catalog must equal `schema/live-structure.json` and every unique key the schema adds to a live table must have no duplicate group and no NULL, else exit 3 before any row is read. Then every live table as `to_jsonb` rows ordered by `created_at` (when present) and the primary key (text keys `COLLATE "C"`), `auth.users` and the storage object list; `export-manifest.json` with counts and checksums |
| `node transform.mjs --in <dir>` | Checks the files against the manifest, encodes every row with the codecs (an exported key without a schema column, a value its type refuses, a NUL character or a NULL in a NOT NULL column fails with table and column), rewrites public object URLs of the source project to `P7_PUBLIC_ORIGIN` (counts per column; other occurrences of the project host are counted, not changed), links unlinked `customers` rows to an existing, not deleted account with the same address once (never a production-partner address; prints `customers linked <n>` for the owner to review), and writes `sql/0000_reset.sql`, `sql/NNNN_<table>.sql`, `kept-checks.json` and `expected.json`. Every live table needs an entry in `export-manifest.json` (the reset empties it); a missing one fails the transform with the table named |
| `node import.mjs --in <dir> --database microns-db --remote [--yes] [--after-cutover]` | Runs the reset file, then every table file in order, each through `wrangler d1 execute --file`; stops at the first failure (re-run from the start). Refuses when the database holds the cutover marker unless `--after-cutover`, and before the reset when a kept row outside the export exists (see "The reload"). A remote import needs `--yes` or the typed database name |
| `node verify.mjs --in <dir> --database microns-db --remote` | Per table `count(*)` and every row (pages of at most 500 rows and about 8 MB), decoded with the same codecs; prints `<table> <count> ok\|MISMATCH`, and `<table> kept rows not in the export <n> (referenced by <table.column>) MISMATCH` for kept rows outside the export; then three counts of the RFQ file-key rule (`rfqs sharing their rfq_number <n>`, `rfqs whose rfq_number is another RFQ's id <n>`, `rfq_files under a number or id that is not its RFQ's alone <n>`, each `ok` at 0, else `MISMATCH`: renumber those RFQs before the site reads this database; as in the file-path rule, an empty number or one holding `/` is no key prefix and is not counted); exit 1 on any mismatch |
| `node storage-copy.mjs --in <dir> --remote` | Downloads each object of the storage manifest, uploads it to `microns-storage/<bucket>/<path>` (`--remote --jurisdiction eu`), reads it back and compares SHA-256; prints `<bucket> objects <n> bytes <n> ok\|MISMATCH`. `<path>` is the object name with empty segments dropped (`a//b/` becomes `a/b`), the key the storage surface serves for that name. The content type is the stored one, parameters included; when it is not a valid header value its media type alone; else `application/octet-stream`. A name the surface refuses (a `.` or `..` segment, a backslash, a control character, an empty name, a key over 1,024 bytes), a name wrangler cannot send unchanged (a `?`, `#` or `%`, or a key that ends in a space: wrangler puts the key into the request URL unencoded; a U+2028 or U+2029: wrangler cuts the key there) and two names that give the same key are counted and not copied, and the tool exits 1, so `run.mjs final` stops before the cutover marker: rename or remove those objects in the source, export again and re-run. With `--local`, a name with a space or a non-ASCII character fails its read-back, because local wrangler stores the percent-encoded path |
| `node flags.mjs off\|on --database microns-db --remote` | Sets the six per-job flags (`agent.growth.{reddit,hn,tenders,xometry}`, `agent.content_daily`, `agent.ops_digest`); each changed row takes the next `_sequences('feature_flags_rev')` value, `kv_seed_pending = 0` and a new `updated_at`, so the KV mirror picks it up |
| `node diff.mjs --a <dir> --b <dir>` | Compares two exports by primary key with row hashes: `<table> added <n> changed <n> removed <n>` (auth users and stored files included); exit 0 when nothing differs, else 4 |
| `node purge-kv.mjs --binding SEO_CACHE --prefix seo:v1: --remote` | Reads the namespace id from `workers/site/wrangler.jsonc` (`env.production`), lists the keys with the prefix and deletes them in bulk (10,000 per call); prints the count |
| `node reset-schema.mjs --database microns-db --remote --yes` | Before the cutover only (refused once the marker exists): drops every table and view except SQLite's own and the `_cf_*` tables (`d1_migrations` included), applies the migrations again, then `flags.mjs off`. For a non-additive schema fix found before the cutover; afterwards a schema change is an additive change file (F7-33) |

Every wrangler-backed command also takes `--local [--persist-to <dir>] [--wrangler-config <file>]` instead of
`--remote` (tests and T2); `storage-copy.mjs` and `purge-kv.mjs` take `--local [--persist-to <dir>]`, `purge-kv.mjs`
also `--site-config <file>`. Each tool prints its usage with `--help`.

Exit codes: 0 ok; 1 a step failed or a check found a mismatch; 2 usage error or a refused argument, setting or
directory; 3 export pre-flight refused; 4 `diff.mjs` found a difference.

## The reload

- `0000_reset.sql` deletes the rows of every live, agent-layer and auth table, children first. `feature_flags`,
  `impressum_settings`, `_sequences` and `_p7_state` are never emptied, so the flag state and the cutover marker
  survive a reload. Rows of other tables that a kept table references (the default tenant, an account named in a flag
  row's `updated_by`) are kept, and those tables are imported as upserts on the primary key, so the reload stays exact.
- A kept row that the export does not contain would survive every reload. A reference that the database clears when
  its row goes (`feature_flags.updated_by`, for example an account created on the preview that edited a flag) is
  cleared at the start of the reset when it names an account outside the export, as a deletion in the source would
  clear it; the account then goes with the other rows. A reference that cannot be cleared (`feature_flags.tenant_id`)
  is counted before the reset (`kept-checks.json`): when it names a tenant outside the export, the import refuses
  before anything changes and prints `import: tenants kept rows not in the export <n> (referenced by
  feature_flags.tenant_id)`. Remove that flag row in D1, or add the tenant in the source and export again.
- Table files follow the foreign keys (`auth_users` first, parents before children), keep the export order (so the
  SQLite row order matches the source's insertion order), and start with `PRAGMA defer_foreign_keys = true;`. A
  reference to a later row of the same table is completed by an `UPDATE` after the table's rows.
- Every statement stays below 90,000 bytes and every file at or below 2 MB. A text value too long for one statement is
  inserted with its first part and completed by `UPDATE … SET c = c || '<part>'`; a JSON or array value too long for
  one statement fails the transform (its `json_valid` check would refuse a partial value). The statements of one row
  stay in one file whenever they fit one; a row larger than a file starts a new file and its appends continue in the
  next files of the same table (after any failure the reload is re-run from the start).

## Checksums

The canonical line of a row is `JSON.stringify` of the decoded row with keys in schema column order. The lines of a
table are sorted by their primary-key values compared as UTF-8 byte strings (never by the order a database returned
them, so the source collation and SQLite's binary order give the same result), then hashed with SHA-256. The export,
the transform and the read-back compute it the same way.

## Tests

`npm run cf:p7:tools` from the repository root (or `node --test scripts/phase7/test/*.test.mjs`) runs every tool test
on synthetic data: a fake `pg` client, a fake wrangler, and `node:sqlite` with the migrations of `workers/ops`. No test
opens a network connection (`HTTPS_PROXY=http://127.0.0.1:9 NODE_USE_ENV_PROXY=1` proves it). One end-to-end test runs
`reset-schema.mjs`, `import.mjs` and `verify.mjs --local` through the wrangler of `workers/ops` into a fresh local D1
(skipped when wrangler is not installed).
