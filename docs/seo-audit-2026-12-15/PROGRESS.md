# SEO repair and upgrade: progress log

Work order: `PROMPT.md` in this folder (version 2, 15 Dec 2026). Data: the ten CSV files here. Code map of the
subsystems the order touches (four read-only readers, commit 148099e): `code-map.md`.
Read this file first in every session. Newest entry on top.

---

## Session 1, 15 December 2026: section 0 (ground truth before any change)

### Deployed versions (GitHub Actions, "Deploy to Cloudflare on push to main")
- `microns-site`: commit `148099e` (current `main`), deployed 14 Dec 22:52 UTC, run 49413382997.
- `microns-ops`: commit `1ec9016`, run 49409092797. The only commits after it (`95e5402`, `148099e`) touch
  site files only, so ops runs current `main` code.
- `microns-mail`: manual workflow `cf-mail.yml`; not part of this order.
- Conclusion: the live site is **not** behind `main`. No catch-up deploy was needed.

### Items of the order already closed on the live site (checked 15 Dec ~11:00 UTC)
- Sitemap (`/sitemap-complete.xml`, 2,955 URLs): material pages are listed in all 14 languages (14 x 14 = 196),
  `/pl/uslugi/obrobka-blach` and `/hu/szolgaltatasok/froccsontes` are listed, the two misspelled old addresses are
  gone. The crawl of the order was taken before the 14 Dec 22:52 deploy finished regenerating the sitemap.
- Still open from 3.2: `/{lang}/cookie-policy` is not in the sitemap (0 of 14).

### Live behaviour confirmed (still open)
- Unknown paths (`/nonexistent-xyz`, `/en/nonexistent-xyz`, `/EN`, `/en/injection-molding`,
  `/fi/palvelut/cnc-tyosto`, `/cookie-policy`, `/blog`, `/services`, `/quote-request`, `/login`, `/`) answer 200 with
  the 5,280-byte SPA shell.
- `/fi/blog`, `/sv/blog` answer 200 (duplicates of `/fi/blogi`, `/sv/blogg`); `/en/home` answers 200 (27.5 KB).
- `/en/` answers 200 with the page (canonical without slash).

### Article data (public REST read, 15 Dec 10:53 UTC)
- 2,451 published rows: en 199, de/fr/es/it 194, nl 191, pt 174, fi 160, sv/cs/hu 159, da/nb/pl 158.
  Snapshot sha256 `74efb603c477b1a4c5fcb9635b71133cd359fa764189f533853ca002cc352a51` (66 MB JSON, all columns,
  published rows only; drafts are not readable through the public API). The full-table backup to R2 (rule 4) is
  made by the deploy pipeline before the first data migration (see Phase 1).
- One translation group has two Finnish rows (`translation_id 9cd6d04f-…`): the duplicate of 3.1 item 10.
- 2,416 rows contain a table. 755 rows have a `featured_image`; 66 rows have an `author_id`, 2,385 have none.
- Links in bodies: 11,727 anchors, all relative internal addresses; 0 external links; 0 `data-link`.
  4,582 anchors carry `target` (4,087 `target` only, 495 `rel`+`target`).
- 17 links of the form `/{lang}/tolerance-stacking-…` (no blog folder) and 3 links to `/{lang}/` with nothing after.
- Glued spacing measured with the new function (Phase 2.3): 1,143 rows would change; 1,070 rows have a word or
  punctuation glued before `<a`, 53 after `</a>`, 93 after `</strong>`.
- Certificate wording (Phase 1.3 scan, all languages): 375 rows mention a certificate standard; 295 blocks in 221
  article versions (28 translation groups) say "we/our/Microns Hub" next to a certificate word. That is wider than
  the 16 English sentences of `03_certification_claims.csv`, because translations and "certified ..." wording without
  a standard number are included.

### Where the code differs from the order (decisions taken)
1. **Branches and pull requests.** Pushing a `claude/**` branch opens a pull request and merges it into `main`
   automatically (`.github/workflows/auto-merge-claude.yml`), which starts the deploy. The session's branch is
   `claude/friendly-lamport-aeg8xj`; one push per phase plays the role of "one branch and pull request per phase"
   (the order's `seo/p<N>-<slug>` names are not used, because only `claude/**` branches are merged by the pipeline).
2. **Data changes are D1 data migrations** (`workers/ops/migrations/00NN_*.sql`, listed in
   `scripts/phase7/schema/data-migrations.json`), applied by `cf-ops.yml` before the ops deploy, as sessions 3-5 did.
   Every UPDATE is guarded by the row id and its `updated_at` of the snapshot, so a row edited since is skipped and a
   second run changes nothing. The previous value is copied into `article_revisions` by the same migration
   (INSERT ... SELECT before the UPDATE). Statements stay under D1's 100 KB limit.
3. **New tables** (`article_revisions`, `outbound_link_pool`, `article_outbound_links`) go through the schema
   generator (`scripts/phase7/schema/changes/0007_*.json`) and the default-deny policy table
   (`workers/shared/src/data/policy/rules.ts`): revisions are server-only, the pool and the assignments are readable
   by everyone and writable by staff.
4. **Pause of the daily pipeline** (1.2): a data migration sets `agent.content_daily` to steps `["sitemap"]` (the
   sitemap job keeps running, generation and translation stop), bumps `rev` so the every-minute KV mirror picks it up,
   and copies the previous row to the key `seo.saved.agent.content_daily` so it can be restored exactly.
5. **No sanitizer** on article HTML (React prints it raw, the Worker injects it verbatim). `data-link` attributes
   therefore reach the page unchanged; nothing strips them.
6. **Author**: `articles.author_id` is a foreign key to `auth_users`; there is no author table and no `author_name`
   column although `BlogPost.tsx` reads `article.author_name`. Author data from the owner is still missing
   (OWNER-TASKS B9/B18), so no author is rendered (5.5).
7. **FAQ schema** returned by the generator is dropped (no column). Nothing changes here.
8. **`npm test`** (jest) is the old frontend suite; the meaningful suites are `cf:test:all`, `cf:typecheck:all`,
   `test:node`, `cf:p7:tools`. `cf:parity` and `cf:e2e` need a capture of a running deployment.
9. **R9** (`agent:*` meta tags) is not in the repository. Owner decision; listed in `MANUAL.md`.
10. Locale files still contain certificate strings (`about_quality1_title` "ISO 9001:2015 Certified" and others in
    several languages) and the old `content_pages` home row says "5 Certifications Accessed". None of these keys is
    used by a current component, and row text passes through `middleware/labels/claimFilter.ts` (which drops any
    sentence with a certificate word) before rendering. Verified on the live pages by the audit script (Phase 9).

## Phase 1: truth, safety, generator pause (15 December 2026)

### What changed
- **Backup (rule 4).** `.github/workflows/cf-ops.yml` gets a step that runs before every D1 migration: `wrangler d1 export` of
  `articles`, `content_pages` and `service_pages` to `microns-private/backups/d1/<UTC stamp>-<sha>/<table>.sql` (EU
  jurisdiction). The object key, size and sha256 are written to the job summary. This push carries migrations, so the
  first backup runs before them. The key and checksum are copied below once the run has finished. Independent of that:
  the public REST snapshot of all 2,451 published rows taken before any change has sha256
  `74efb603c477b1a4c5fcb9635b71133cd359fa764189f533853ca002cc352a51`.
- **New tables (schema change 0007, generator).** `article_revisions` (server only; one row per article, field and change
  set, so a re-run cannot write twice), `outbound_link_pool` and `article_outbound_links` (public read, staff write).
  Policy rules, the policy oracle (`policy-matrix.expected.json`, two browser tables plus `article_revisions` as a server
  table), the policy harness (it now loads every schema migration, not only 0001) and the schema count tests were updated.
- **Generator paused (1.2).** Migration `0008_seo_pause_content_daily.sql` sets `agent.content_daily` `value.steps` to
  `["sitemap"]`. The sitemap job keeps running at 09:00 UTC, the 07:00 generate and translate job stops, and queued
  translations are acknowledged as skipped. The previous steps are kept in `value.seo_paused_steps`. The revision comes
  from the flag counter, so the KV mirror picks it up. Two test files that count flag revisions were shifted by one
  (`workers/shared/test/data/hooks.test.ts` now uses `SEED_REV`; `scripts/phase7/test/flags.test.mjs`).
  The pause is lifted in Phase 2, when prompt v2 and the R1 to R5 fixes are live.
- **Certificate claims (1.3), articles.** 270 distinct candidate blocks (every sentence where ISO 9001, AS9100, ISO
  13485, IATF 16949, ISO/TS 16949, EN 9100 or NADCAP stands near a first-person word or the brand, in 14 languages)
  were reviewed. An editor pass decided each block and an adversarial check followed: 100 kept as neutral, 170 rewritten.
  The check corrected 3; after removing duplicates, 165 blocks in 139 rows remain.
  Migration `0009_seo_cert_claims.sql` uses `replace()` per block, guarded by `instr()`, and saves the previous content to
  `article_revisions` (change set `seo-2026-12-15-cert`). It was tested on empty tables, on the snapshot, and run twice
  (idempotent). Every block, before and after, is in `cert-changes.md`. The generator is
  `docs/seo-audit-2026-12-15/tools/cert_migration.py`.
- **Certificate claims, page sources.** All 534 main pages were fetched live: none prints a first-person certificate
  claim. The only hits are the neutral title of the article about the AS9100 standard, in topic listings.
  The raw `content_pages` rows still hold claims that `claimFilter` removes when the page is rendered (for example the
  home "Certifications" counter and the industries table). They are rewritten with the Phase 6 page work.
  The locale files held claims only in keys no code reads. These keys were deleted from all 14 locales:
  `about_quality1_title/desc`, `service_cnc-machining_faq_quality_question/answer`,
  `service_{cnc-machining,3d-printing}_advantages_reliable_point1`, `service_{cnc-machining,3d-printing}_network_3` and
  `hero_subtitle`. Also deleted: the never-imported `src/components/home/HeroSection.tsx`, which was the only reader of
  `hero_subtitle`, and two stray backup copies (`src/locales/de/translation - Αντιγραφή.txt`,
  `src/locales/en/translation_backup_de.json`) that repeated the claims.
- **Facts.** `docs/rebuild/FACTS.md` F-17 (Heraklion, direct manufacturer), F-18 (24-hour quote) and F-19 (no
  certificate) are confirmed. F-02 and F-09 are marked for removal.

### Verified
- `npm run cf:typecheck:all`: 0 errors. `npm run cf:test:all`: shared 2,585 passed (1 skipped), site 2,143 passed,
  ops 3,560 passed (20 skipped). `npm run cf:p7:tools`: 141 passed. `node scripts/phase7/schema/generate.mjs --check`: up to date.
  `vite build`: built.
- Not run: root `npm test` (jest is not installed in this repository and CI does not run it); `cf:parity` (needs a
  capture argument and is not part of CI); `cf:e2e` (runs against the preview in CI).
- Live check after deploy: `agent.content_daily` steps, and a sample of the 139 rows through `/rest/v1/articles` (see
  below).

### Not yet done in Phase 1
- Generator prompt v2 comes with Phase 2, because it depends on the `data-link` reference format. The generator stays
  paused until then.
