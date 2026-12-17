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

### Phase 1 live check (after deploy run 49528580420, second attempt; the first failed on a timing flake in
`test/p5/cad/compat-route.test.ts`, 5,015 ms against a 5,000 ms limit, unrelated)
- **Backup** taken before the migrations, bucket `microns-private` (EU):
  - `backups/d1/2026-12-15T113023Z-68d5406/articles.sql`: 65,766,353 bytes, sha256 `2165e92ee549885a88b67410045b0fd1bdbc10254c11fdbbc685c341532eec56`
  - `backups/d1/2026-12-15T113023Z-68d5406/content_pages.sql`: 1,609,981 bytes, sha256 `cbf48bcc8a1c09f59687fb0eb6d2f37bb035d6a6c2dcac23465f9136d1a98d71`
  - `backups/d1/2026-12-15T113023Z-68d5406/service_pages.sql`: 1,132,941 bytes, sha256 `f39f011cb78719ad73c13d4a90062385bdef5cae2bae7159250f6f4abcfa3e8c`
- Migrations 0007, 0008, 0009 applied (305 statements for 0009). `feature_flags` is not publicly readable, so the pause
  is verified by the 07:00 job not running tomorrow (agent_runs).
- **A recheck found claims the first pass missed.** It searched the live and post-migration corpus for
  "certified/compliant" forms in all languages, and for sentences that name a standard together with a first-person word.
  It found 12 more: Swiss-type turning in 7 languages ("combined with ISO 9001-certified process documentation", right
  after "our engineering team"), squeeze casting in pt, da and nb ("our ISO 9001-certified quality system"), wire EDM in
  it ("aligned with our ISO 9001 quality management system"), and centrifugal casting in de ("allows us to certify parts
  to ISO 9001"). They are fixed by migration `0012_seo_cert_followup.sql`
  (`tools/cert_followup_migration.py`, logged at the end of `cert-changes.md`, change set `seo-2026-12-15-cert-2`).
  Neutral mentions stay: the AS9100 article and its FAQ, "process control expected under an ISO 9001-certified quality
  system", and lists of supplier criteria.
  Two related problems are left for Phase 7: the zinc-nickel lists still name ISO/TS 16949 (to become IATF 16949), and the
  mold-maintenance figure "according to ISO 9001 certified facilities" has no source, so it will be softened.

## Phase 2, part 1: links as references, spacing, the link pass (15 December 2026)

### What changed
- **`workers/shared/src/content/links.ts`.** This is the reference module:
  - Reference forms: `data-link="article:<translation_id>"`, `page:<key>`, `material:<slug>`, `src:<pool id>`.
  - `resolveLink(ref, lang)` computes the address. Articles resolve through their translation group to the slug in that
    language and the right blog folder (`blogi` for fi, `blogg` for sv and nb). Pages and materials resolve through
    `middleware/slugs.ts`. Sources resolve through the pool, using the language variant when there is one.
  - `compileLinks(html, lang)` writes the hrefs. Internal links get `href` only. Sources get `rel="noopener"`, plus
    `hreflang` when their language differs from the page. A reference that cannot be resolved becomes
    `<span data-link>`: the text stays, and the link comes back when its target exists. It never links to another
    language as a fallback.
  - `hrefToRef` maps a legacy address back to a reference. It covers blog slugs of any language and either folder, the
    service, quote and material addresses, and the old Finnish/Danish/Norwegian/Swedish service slugs.
- **`workers/shared/src/content/spacing.ts`** (pushed with Phase 1, used here). `normalizeInlineSpacing` works on
  tokens, never across tags. Tests cover the comma, label, bracket, quote, unit and table cases, idempotence, and the
  14 languages.
- **`workers/shared/src/content/link-pass.ts`.** `linkPass(html, lang, ctx, index)` runs three steps: legacy anchors
  become references (`target`/`rel` dropped, and an address that cannot be mapped is reported, never guessed), then
  `compileLinks`, then `normalizeInlineSpacing`.
- **`workers/ops/src/content/link-pass-db.ts`.** Runs the pass over stored rows, per language or per translation group.
  For a changed row it saves the previous body to `article_revisions` first, then writes the update guarded by the
  `updated_at` it read. A row changed in between is skipped and counted.
- **`fix-links.ts` deleted (R2)**, with its test. `addTargetBlankToInternalLinks`, the regex spacing, the wrong
  `/fi|sv|nb/blog/` folders and the "save only when a slug changed" rule are gone. The frozen oracle
  `test/oracles/fix-article-links.v15.ts` stays as history.
  - `content-daily`'s fix_links step now runs the link pass.
  - The dashboard "Fix Links" endpoint (`fix-article-links`) keeps its request and answer shape and runs the same pass.
    `links_fixed` is now the number of anchors converted.
- **Nightly link pass.** New workflow `content-links` (`ContentLinksWorkflow`), scheduled `20 3 * * *` behind the
  `agent.content_daily` flag:
  - It also runs while generation is paused.
  - `value.links_pass: "scan"` or shadow mode turns it into a dry run.
  - Per-language steps, change set `links-<date>`, agent run `content_daily.links`.
  - Because it is idempotent, a second night changes nothing.
- **Data fixes found while preparing the migration (migrations 0010, 0011):**
  - 0010: 26 links in `01_link_fixes.csv` pointed at slugs that never existed; they get the CSV's new address. Four
    translations were cut off inside an unclosed anchor that swallowed the rest of the page (fi, fr, de, es); each is
    trimmed to its last complete sentence and closed.
  - 0011: 361 translations still carried the model's delimiters (`===SLUG===`, `===CONTENT===`) followed by a second,
    cut-off copy of the article. Each is cut at the delimiter after the complete first copy.
  - `retranslate-cut-bodies.csv` lists 36 translations that still end mid-sentence after these fixes: 15 with
    delimiters in an unusual place, plus rows cut without delimiters. They are retranslated first in Phase 8.

### Dry run on the post-migration corpus (all 2,451 rows, before deploy)
- 2,450 rows change. 10,839 legacy anchors become references, and 0 internal addresses are left unmapped.
- 44 anchors have no target in their language and become spans.
- 0 hand-written external links exist.
- Tag sequences are unchanged (counting a↔span), tables are unchanged, and the result is idempotent.
- 0 `target` attributes remain.
- All 866 REPLACE targets of `01_link_fixes.csv` appear in the compiled output.
- The CSV's 53 "unlink" rows fall under the same rule: a target with no version in that language becomes a span. A
  per-row check is part of the Phase 9 audit and was not done one by one here.
- The unclosed anchors (the CSV's "malformed anchor" rows) are in the bodies 0010 trims. They are retranslated in
  Phase 8.

### Verified
- `npm run cf:typecheck:all`: 0 errors. `npm run cf:test:all`: shared 2,598 passed (1 skipped), site 2,143 passed, ops
  3,560 passed (20 skipped), including the new tests `test/content/links.test.ts` (shared) and
  `test/p5/content/content-links.test.ts` (ops). The `fix-article-links` endpoint tests and the schedule tests were
  updated for the new behaviour.
- `npm run cf:p7:tools`: 141 passed. `generate.mjs --check`: up to date.
- All migrations apply on empty tables. 0012 was run twice on the post-0011 corpus: 12 rows changed, 12 revisions saved.

### Still to do in Phase 2
- Translation tokens (`<lN>`) and `translate.v2.md`; generator prompt v2. After both, lift the pause.
- Delete `SERVICE_SLUGS` and derive it from the route table (R5).
- Seed the pool from file 08; the validator; the weekly pool check; the "Sources" list.
- The editor guard for tables (R8).

### Live check of part 1 (deploy run 49533223048, success)
- Migrations 0010 to 0012 applied. The public read of `articles` shows no `Swiss-type … ISO 9001-certified` sentence
  left, and the 361 delimiter rows of 0011 are gone.
- 14 rows still printed a model delimiter in forms 0011 did not cover. Six had a trailing `===END===`; the others had
  `===TITLE===`/`===CONTENT===` after a cut body, or `===CONTENT===` glued into the middle of a word with a continuation
  that is sometimes English. Migration **0015** handles all of them in part 2 (below).

## Phase 2, part 2: translation tokens, generator v2, pool seed, resume (15 December 2026)

### What changed
- **Translation that cannot break a link (2.2, R7).**
  - `workers/shared/src/content/link-tokens.ts`. `hideLinks` replaces every `<a>` and `<span data-link>` by `<lN>…</lN>`
    and keeps the opening tags in a map, so the model never sees an attribute. `checkLinkTokens` reports unknown,
    missing, duplicated, unclosed, empty and nested tokens, plus a token moved into a heading. `restoreLinks` puts the
    tags back; a token that is dropped keeps its words as plain text.
  - New prompt `translate.v2.md` (LOCK entry; v1 stays): it says translate inside the tokens, keep each exactly once,
    move it with its words, never write `href`. Anchor guidance follows 2.2 item 6.
  - `translate.ts` flow: tables keep their placeholders, then links become tokens. After the call the tokens are
    checked. On failure there is one retry with the errors named; on a second failure only the failing links are
    dropped (note `links_dropped:N`). Then the tags are restored and the link pass runs (`compileLinks` and
    `normalizeInlineSpacing`). Links to an article with no version in that language become spans.
- **Meta title and description are never cut (R4).**
  - `meta-rules.ts`: title at most 60 characters including ` | Microns Hub`, or the topic alone when only that fits.
    Description 130 to 160 characters ending in `. ! ?`, with no ellipsis.
  - The translator checks the model's values and, when they are out of range, asks again with the new prompt
    `translate_meta.v1.md` (at most two calls). As a last resort it uses the H1-based title, which also fits. It
    never cuts.
  - The generator rejects and regenerates an article whose title, description or excerpt is out of range. The
    `substring` cuts are deleted from both files.
- **Generator prompt v2 (1.2, R6).** `generate_en.v2.md` (LOCK entry; v1 stays); `generate-en.ts` uses it.
  - Persona: a manufacturing engineer writing for engineers. No claims about the company's certificates, machines,
    team or years. No sales sentence, no marketplace paragraph, no fixed service-link anchor.
  - Links: the model writes only `data-link` references, chosen from the lists passed in: 8 candidate articles ranked
    by shared title words, the 6 service keys, the 13 materials, and up to 6 pool sources with what each supports.
  - After generation, `finishMasterContent` runs the link pass and `pruneSourceLinks`. That keeps at most two sources,
    never in the first paragraph or a heading, at most one per paragraph, and unlinks any hand-written external link.
  - Length 1,500 to 2,500 words (an article under 1,300 is rejected). Example standards are ISO 2768:2026 and ISO 286-1.
  - `cleanHtmlContent` no longer trims text next to inline elements (R1). It removes spacer `<br>`, empty `<p>` and
    inline `style`, then normalises spacing.
- **R5.** `SERVICE_SLUGS` is deleted. Service addresses come from the route table in `middleware/slugs.ts` only.
- **Outbound link validator (2.4 item 5).** In `workers/shared/src/content/link-validate.ts`.
  `validateOutboundLinks(html, pool)` reports:
  - a hand-written external link;
  - an unknown or non-linkable source;
  - more than two sources, or the same source twice;
  - a source in the first paragraph, in a heading, or two in one paragraph.

  It is applied at generation by `pruneSourceLinks`. Rejecting saves that break it comes with the editor guard (still
  to do).
- **Pool seeded (2.4 items 1–2).** Migration 0013 inserts the 296 entries of file 08: 287 `active`, 9 `blocked_check`
  (the "confirm in a browser" rows). `url_by_lang` is filled from `url_fr` and the `{LANG}` pattern (Norwegian uses
  English). The insert is idempotent.
- **Daily generation resumed.** Migration 0014 restores the steps 0008 had paused, now that prompt v2 and R1 to R5 are
  in. Backfill of missing languages is held at 0 (`seo_backfill_before` keeps the old value) until the English masters
  are repaired in Phase 7. Then the 336 missing versions are made from the repaired masters, not the old ones.
- **Migration 0015.** Covers the 14 delimiter rows above. Each body is cut at the first delimiter, trimmed back to its
  last complete block, a heading left without its answer is dropped, and open `<div>`s are closed. Previous bodies go
  to `article_revisions`. The UPDATE is guarded by id, the `updated_at` read today and the delimiter. Thirteen rows
  lost a cut paragraph or more and are added to `retranslate-cut-bodies.csv` (now 44 rows, all retranslated first in
  Phase 8).

### Oracles and baselines changed on purpose
- `translate.test.ts`: the parity tests against the frozen v81/v36 oracle now cover only table prompts and table
  results, because the main prompt is the new version. The oracle's content is passed through
  `normalizeInlineSpacing` before comparing, which is the intended spacing fix. Link localisation tests were replaced
  by token tests.
- `generate-en.test.ts` was rewritten for v2. `content-daily.test.ts` uses a 900-word short article, and its prompt
  assertion checks that the prompt contains no `href=`.
- Flag revision counts in `workers/shared/test/data/hooks.test.ts` and `scripts/phase7/test/flags.test.mjs` moved by one
  for 0014.

### Verified
- `npm run cf:typecheck:all`: 0 errors.
- `npm run cf:test:all`: shared 2,606 passed (1 skipped), site 2,143 passed, ops 3,565 passed (20 skipped).
- `npm run cf:p7:tools`: 141 passed, which includes applying every migration to empty tables. `generate.mjs --check`:
  up to date.
- 0015 was run twice on the 14 live rows in sqlite: 14 changed, 14 revisions, 0 delimiters left, and the second run
  changed nothing.

### Not verified
- `cf:parity` needs captured URL sets and is run against the live site in Phase 9.
- No live generation with prompt v2 has run yet. The first one is tomorrow's scheduled run, and its output is checked
  in the next live check.

### Still to do in Phase 2
- Weekly pool verification job. The validator on the article save path. The editor table guard (R8), with source view
  for articles with tables. The "Fix Links" button must stop reloading Quill. The "Sources" list. Assigning sources to
  the 199 articles is done with the article repair (Phase 7, file 09).

### Live check of part 2 (deploy run 49538052491, success)
- The public read of `outbound_link_pool` returns 296 rows: 287 `active`, 9 `blocked_check`.
- No article body contains a `===…===` delimiter any more (0015 applied).

## Phase 2, part 3: editor save path, table guard, weekly pool check (15 December 2026)

### What changed
- **New server function `save-article` (STAFF)** in `workers/ops/src/data-plane/functions/content.ts`, with the logic in
  `content/article-save.ts`. The dashboard editor now saves existing articles through it instead of writing the
  `articles` table directly. It:
  - refuses a body that would remove a `<table>`, `<tr>` or cell (R8). The answer is 409 `tables_removed` with the
    counts, unless the request carries `tables_edited: true`;
  - runs the link pass for the article's language (references, computed hrefs, inline spacing), then the outbound-link
    validator. A body that breaks the source rules gets 422 `outbound_links` with the problems;
  - stores the previous body in `article_revisions` (change set `editor-<time>`);
  - recompiles the other articles of that language when the slug, status or language changes, so links follow the
    new address at once;
  - answers 409 `slug_conflict` for a slug already taken in that language.
- **Editor (`src/pages/dashboard/BlogEditor.tsx`).**
  - Saves go through `save-article`. A refused table removal asks for confirmation before resending.
  - An article containing a table opens in source view.
  - The stored body is put back into the editor only in source view.
  - Fix Links no longer reloads the article into ReactQuill; in source view only the body text is refreshed.
  - New articles are still inserted directly, since an insert cannot remove tables. The next save or the nightly pass
    compiles their links.
  - Replacing ReactQuill with an editor that supports tables stays a follow-up, as the work order says.
- **Weekly pool check (2.4 item 4)** in `content/pool-check.ts`. The nightly `content-links` workflow runs it on
  Mondays (UTC):
  - ISO catalogue pages (142) are checked against ISO Open Data. The 80 MB JSON-lines file is streamed and only the
    lines of pool ids are parsed. A withdrawn standard (stage 95.99) keeps its link and gets `replacement_id` set to
    its successor's pool entry; the report lists the articles citing it.
  - Other entries are fetched in steps of 40. A 200 updates `last_checked_at` and `last_title`; a title with no word
    in common with the entry is reported.
  - A 403, 202 or 429 from iso.org, eur-lex, thefabricator.com or iec.ch sets `blocked_check`.
  - Two consecutive 404 or 410 set `dead`; `compileLinks` then prints the anchors as text. A later 200 sets `active`
    again.
  - Nothing is deleted. The report goes into the run output (`agent_runs`, agent `content_daily.links`), which the
    dashboard shows. A failing pool step is recorded as `pool_error` and does not fail the link pass.

### Verified
- `cf:typecheck:all`: 0 errors.
- `cf:test:all`: shared 2,606 passed, site 2,143 passed, ops 3,578 passed (20 skipped). New tests:
  - `save-article` (5) in `test/data-plane/functions/content.test.ts`;
  - `test/p5/content/pool-check.test.ts` (6);
  - the router test now includes `save-article`.
- The frontend type error at `BlogEditor.tsx` (Quill `setSelection(number)`) was already there before this change.

### Phase 2: deferred to later phases
- The "Sources" list under the article is rendered in Phase 5 with the other template additions.
- `article_outbound_links` is filled when the 199 articles are repaired (Phase 7, file 09). Until then no article
  has a source, so the acceptance check "a French, a Finnish and a Hungarian article show the same sources as their
  English master" is run after the first Phase 7 batch.
- 0 internal `href` without `data-link` is reached after the first nightly pass (03:20 UTC). That pass converts
  the 10,839 legacy anchors counted in the dry run. It is checked in the Phase 9 audit.

## Phase 3: real 404, redirects, sitemap, head (15 December 2026)

### Found before changing anything
- Live on 15 Dec, after current `main` was deployed:
  - Every unknown path answered 200 with the 5,280-byte shell, as did `/`, `/EN`, the language-less main paths, the
    app routes (none had `X-Robots-Tag`) and the dead service addresses.
  - `/en/home`, `/fi/blog` and the trailing-slash addresses answered 200 with content.
- The sitemap had already improved with that deploy. It lists the 196 material pages (14 × 14). The two redirecting
  Polish and Hungarian entries are gone, `/pl/uslugi/obrobka-blach` and `/hu/szolgaltatasok/froccsontes` are in, and
  `image:image` entries exist for the pages with images. Still missing: the 14 `/{lang}/cookie-policy` pages. The
  Finnish service slugs were percent-encoded in the sitemap but printed raw (`cnc-työstö`) in the canonical tag.
- A strict 404 already existed in the site Worker (`seo.strict_404`), switched off for parity with Vercel, and only
  for `/{lang}/…` paths.

### What changed
- **`workers/site/src/seo-routing.ts`** (router step 1b, GET and HEAD, 301, query kept, always one hop):
  - `/` → `/en`; upper-case language segments → lower case;
  - trailing slash removed on language paths and language-less main paths;
  - `/{lang}/home` → `/{lang}`;
  - `/fi/blog…` → `/fi/blogi…`; `/sv/blog…` and `/nb/blog…` → `/…/blogg…`;
  - the six dead service addresses of 3.1 item 5. The Finnish target is percent-encoded;
  - `/quote-request` → `/en/quote`, `/impressum` → `/en/legal-notice`;
  - the other language-less main paths (`/cookie-policy`, `/privacy-policy`, `/blog`, `/blog/<slug>`, `/services…`,
    `/about`, `/materials…`, …) → `/en/…`;
  - the Finnish duplicate article: `…-sahkoisissa-liittimissa` → `…-sahkolittimille`, the slug the other languages'
    hreflang names. Migration 0016 unpublishes the duplicate row (status `draft`, previous status in
    `article_revisions`).
- **Real 404.** `seo.strict_404` is switched on, by migration 0016 (next flag revision, `kv_seed_pending` 0 so the sync
  writes KV) and by the deploy default `SEO_STRICT_404: "true"`.
  - Unknown `/{lang}/…` paths get the localised not-found page with 404 and `X-Robots-Tag: noindex` (existing code).
  - Language-less unknown paths get the English not-found page with 404, in the new step 5b of the router. Real
    files, app routes, `/api/` and the data plane are excluded.
  - The not-found helpers moved to `workers/site/src/seo/not-found.ts`.
- **App routes** (`/login`, `/{lang}/login`, `/reset-password`, `/dashboard…`, `/customer…`, `/partner…`) still get
  the SPA with 200, now with `X-Robots-Tag: noindex`.
- **Sitemap.** Its slug table is now derived from the route table the site serves (`middleware/slugs.ts`); before the
  change both tables were compared and found identical. Czech keeps its three localised content-page slugs. The 14
  `/{lang}/cookie-policy` pages are added (priority 0.2, no lastmod); `/{lang}/terms` stays out because it is
  `noindex`. There are now 252 static entries. The Finnish duplicate drops out at the next regeneration because it is
  no longer published.
- **Head.** Canonical, `og:url` and hreflang print non-ASCII characters percent-encoded (`encodePath` in
  `middleware/inject.ts`), exactly as the sitemap does. The Supabase `preconnect` is removed from `index.html`: the
  production bundle talks to its own origin (`VITE_DATA_SAME_ORIGIN: "1"` was confirmed in the live bundle), so no
  public page calls that host.
- **Language-less links in the app.** None found: the footer and the cookie banner build `/{lang}/…` paths. The
  links Search Console counts come from old crawls and now meet the 301s.
- **Owner tasks** are collected in `MANUAL.md`: the Cloudflare http→https rule (two hops today), Search for Agents
  (R9), and the facts and photos that later phases need.

### Tests changed on purpose
- Site:
  - the router test expects `/` → 301 `/en` and covers the new 301s, the strict 404 and the app `noindex` on the
    production host;
  - the env tests expect `SEO_STRICT_404: "true"`;
  - new `test/seo-routing.test.ts`.
- Ops:
  - the sitemap tests derive the cookie-policy entries from the v19 oracle's privacy-policy entries (`sitemap-v20.ts`)
    and count 252 static entries.
- Flag revisions:
  - `hooks.test.ts`, `flags.test.mjs` and `schema.test.mjs` count 0016's revision and one more enabled flag;
  - `import-plan.test.mjs` checks that every job flag is still off after the import. `seo.strict_404` is not a job
    flag.

### Phase 3 live check (15 Dec, after deploy run 49543931760)
- The first deploy attempt failed on an unrelated, timing-sensitive ops test (`test/p5/cad/compat-route.test.ts`, the
  110 s deadline case, which waits on a real 50 ms timer). It passed 3 out of 3 times locally. Only the failed job was
  re-run, and it passed. Nothing was skipped.
- Ten made-up paths (`/this-does-not-exist-7f3a`, `/en/nope-7f3a`, `/de/gibt-es-nicht`, `/fr/blog/inexistant-7f3a`,
  `/en/services/nope`, `/xyz.html`, `/en/blog/category/nope`, `/fi/blogi/ei-ole`, `/random/deep/7f3a`, `/hu/nincs`)
  return 404 with `<meta name="robots" content="noindex">`.
- Every redirect of `seo-routing.ts` returns 301 to its stated target in one hop:
  - `/` goes to `/en`; `/{lang}/home`, upper-case language codes and trailing slashes go to the clean address;
  - the wrong Finnish, Swedish and Norwegian blog folders go to the right ones;
  - the six dead service addresses, `/quote-request`, and the language-less `/cookie-policy`, `/privacy-policy`,
    `/blog` and `/services` are redirected;
  - the Finnish duplicate goes to `…-sahkolittimille`.
- `?page=2` stays 200.
- `/login`, `/en/login`, `/dashboard`, `/customer` and `/partner` answer 200 with `X-Robots-Tag: noindex`.
- The Finnish service canonical prints `https://www.micronshub.eu/fi/palvelut/cnc-ty%C3%B6st%C3%B6`.
- `npm run cf:e2e` passes 8 of 8 against production. The script pins Playwright 1.56.1, whose browser is not
  installed here, so it was run with a temporary config pointing at the pre-installed Chromium.
- **Not yet live:** the sitemap regenerates in the daily content run (07:00 UTC). Until then it lacks cookie-policy
  and still lists the Finnish duplicate, which now redirects. That duplicate is the one "sitemap entry not
  self-canonical" in the Phase 9 baseline.

## Phase 9: audit script in the repo (15 Dec)

### What changed
- **`scripts/seo-audit/audit.ts`** runs on Node 22 by type stripping and has no dependencies:
  `node scripts/seo-audit/audit.ts [--base URL] [--out DIR] [--fast] [--strict scripts/seo-audit/baseline.json]`.
  It:
  - reads `sitemap-complete.xml` and the outbound link pool (public REST);
  - crawls internal links to closure without following redirects, so every hop is a URL of its own;
  - probes ten made-up paths and the app routes.
- **Output** uses the layout of this folder:
  - `01_link_fixes.csv` (dead, redirecting and non-canonical internal links);
  - `02_articles_en.csv` and `04_articles_translations.csv` (per article: title and description lengths, words,
    links, pool sources, languages in hreflang, issues);
  - `06_sitemap_and_duplicate_urls.csv`;
  - `07_main_pages.csv`;
  - `summary.json` and `summary.md` with the table of section 12.
- **`scripts/seo-audit/checks.ts`** holds the page checks as pure functions, with unit tests in
  `checks.test.ts` (`npm run seo:audit:test`). They cover:
  - the article body as the Worker prints it;
  - title and description rules;
  - glued spacing;
  - sales boilerplate: the English wording, plus, for every language, a one-sentence paragraph around a link to the
    quote page, using the quote slugs of `middleware/slugs.ts`;
  - first-person certificate claims (English);
  - malformed anchors.
- **CI** is `.github/workflows/seo-audit.yml`:
  - unit tests on pull requests that touch the audit;
  - a fast audit after every successful deploy;
  - a full crawl nightly at 04:40 UTC, after the 03:20 link pass.
  
  Results go to the job summary and a 90-day artifact. `--strict` fails a run when a check listed in
  `scripts/seo-audit/baseline.json` regresses; open items are reported, not failed.
- **Baseline run** `docs/seo-audit-runs/2026-12-15-baseline/` (full crawl, 15 Dec 13:10 UTC, after Phase 3):
  - 3,634 addresses crawled, 3,191 pages answering 200 (2,450 self-canonical articles, 504 other pages);
  - at target: made-up paths return 404 (10 of 10), no indexable page missing from the sitemap, no duplicate address
    answering 200 (411 on 15 Dec), no link to a non-canonical address (679), no malformed anchor, one canonical per
    page, hreflang reciprocal, no external link outside the pool, no English first-person certificate claim, app
    routes noindex. These ten checks are the regression baseline;
  - open, and closed by the nightly link pass at 03:20 UTC:
    - 55 dead internal links and 811 links to a redirect (the old Finnish service slugs and the wrong blog folders,
      still stored in the bodies);
    - 10,530 body links without `data-link` and 4,194 with `target`;
    - 1,068 articles with glued links and 92 with glued bold labels;
  - open, owned by later phases:
    - Phase 4: 2,174 article titles and 1,900 descriptions; one H1 duplicated; topic-page titles;
    - Phase 5: one `og:image` for all pages; 476 main pages without images in the Worker HTML; 260 images without
      alt;
    - Phases 7 and 8: no article has pool sources yet; 2,436 articles have the sales sentence (all 14 languages);
      156 of 199 English articles exist in all 14 languages;
    - pool: 287 entries never checked. The weekly check runs next on Monday 21 Dec.

### What the script cannot see
- The console numbers of section 12 (MANUAL.md item 3).
- The rendered DOM: it reads the Worker HTML, as a crawler does.
- Certificate claims in the other 13 languages: those were reviewed by hand in Phase 1 (cert-changes.md).

## Phase 4: titles, descriptions and markup of all articles (15 Dec, code)

### Found
- The cuts of R4 were already removed in Phase 2 part 2: `meta-rules.ts`, the translator's meta retry, and the
  generator's rejection of out-of-range values.
- Stored values still carry the old cuts. Snapshot of 15 Dec, 2,451 published rows:
  - 2,174 titles over 60 characters or cut;
  - 1,918 descriptions out of range;
  - 2,173 excerpts out of range (mostly 160 to 250 characters, or cut).
- Markup in the snapshot:
  - 35,571 `<br>`, most of them spacers between blocks (998 rows);
  - 1,032 inline `style` attributes (43 rows, almost all on tables);
  - 17 empty paragraphs;
  - 1 body `<h1>` (the 5-axis article);
  - 49 rows whose first heading is an H3;
  - 1 Spanish row with Markdown `**`.
- The `blog-post` wrapper: the only rule that uses it (`src/styles/blog-content.css`, mobile table scrolling) is
  already covered by `.prose`, so the template does not depend on the wrapper. No wrapper is added (the work order's
  "or better" option).

### What changed
- **`workers/shared/src/content/markup.ts`, `cleanArticleMarkup()`**, token-based like the spacing function. It:
  - removes spacer `<br>` (the neighbours, past blanks and other `<br>`, are a block tag or the edge of the body;
    never inside table cells);
  - removes empty paragraphs and inline `style` attributes;
  - turns a body `<h1>` into `<h2>`;
  - fixes heading order (the first heading is H2, no jump of more than one level);
  - adds `scope="col"` on `thead th`;
  - converts Markdown `**bold**`.
  
  It runs at the start of `linkPass()`, so the generator, the translator, the editor save and the nightly pass all
  store clean bodies, and tonight's 03:20 pass repairs every stored row with the previous body in `article_revisions`.
  Tests: `workers/shared/test/content/markup.test.ts`, with a corpus property (`SEO_CORPUS`): every table keeps
  every tag, no text changes, and a second run is idempotent. It was run green over all 2,451 rows.
- **Markup dry run** over the snapshot:
  - 2,420 rows change (most only by `scope="col"`);
  - `<br>` drops from 35,571 to 305 (the rest are line breaks inside text or table cells);
  - `style` drops from 1,032 to 0;
  - body `<h1>` drops from 1 to 0.
  
  Diff samples (two per language) were read: only spacers, styles, scope and the heading change.
- **`workers/ops/src/content/meta-repair.ts`** with prompt `content_daily.meta_repair@v1` (new LOCK entry,
  `prompts/meta_repair.v1.md`).
  - Titles by rule first: a title over 60 without an ellipsis loses " | Microns Hub" when the topic fits; a cut title
    becomes the article's own H1 (with the suffix when it fits) when the H1 fits.
  - Everything else goes to the model, which writes natively in the page's language from the H1 and the article
    opening: a title shorter than the H1, a description of 130 to 155 characters and an excerpt by the same rule.
  - Every value is checked by `meta-rules.ts`, with up to two calls. A value still out of range is left as it was
    and retried the next night. Nothing is cut.
  - The previous value of each changed field goes to `article_revisions` (change set `meta-<date>`), then one update
    per row, guarded by `updated_at`.
- **Nightly run.** Steps `meta-plan` and `meta-<n>` of `ContentLinksWorkflow` run after the link pass: 20 rows per
  step, at most 900 rows a night, English first. A dry run (`links_pass "scan"` or shadow mode) only counts.
  `value.meta_repair "off"` skips it. A failing meta step is recorded as `meta_error` and does not fail the link
  pass.
- **Dry run of the plan** over the snapshot: 2,398 rows need a fix. Rules fix 797 titles. The model is needed for
  1,377 titles, 1,918 descriptions and 2,173 excerpts (2,345 rows), so about three nights at 900 rows.
- **Tests:**
  - new `test/p5/content/meta-repair.test.ts` (12);
  - `content-links.test.ts` now counts only body revisions, because the meta repair keeps its own;
  - `prompts.test.ts` lists the new prompt.

### Still open in Phase 4
- The 4 translations with English paragraphs are replaced by the retranslation of Phase 8 (the work order allows
  either).
- Topic-page titles and descriptions belong to Phase 5.6; the two long education descriptions to Phase 6.1.
- The generator accepts excerpts of 100 to 200 characters, while the repair holds them to 130 to 160. New articles
  with a 161 to 200 character excerpt are corrected by the next night's repair. The generator is left lenient so it
  does not reject more articles.

## Phase 5: technical SEO in the templates (15 Dec)

Two commits: `4cc592c` (part 1, deployed in run 49552289070) and part 2 (this section's second half).

### What changed
**5.1 Same links for crawlers and visitors.** `middleware/nav.ts` holds the one header and footer link set: six
services and the services hub; materials, blog, education and industries; about, our work, contact and quote; the
four legal pages. React re-exports it (`src/design/nav.ts`). The Worker prints the whole set in the page language
inside `<nav aria-label="site">` (`renderFooterLinks`), with `hreflang="en"` where a language has no own page.

**5.2 Images in the Worker HTML.** `middleware/images.ts` (`workshopPhoto`, `imgTag`) prints the same `<img>` React
shows, with `src`, `srcset`, `sizes`, `width`, `height`, `loading`, `decoding` and translated alt text:
- home: the six part-gallery photos, with the captions as alt text;
- services hub: the five process photos;
- service pages: the hero photo, `loading="eager" fetchpriority="high"` (React gets `fetchpriority` too);
- content pages (industries, our work, about, education): the stand-in workshop photos now say what they show
  (`PHOTO_ALT` in `middleware/labels/contentPageLabels.ts`, nine existing i18n keys plus `mh_photo_links` in 14
  languages), in React and in the Worker. This clears the 19 images without alt text per language.
- `middleware/servicePhotos.ts` (moved from `src/design/`) is shared by both.
- 3D printing keeps no photo (manual item 5).

**5.3 One preview image per page.** `/og/v1/<page path>.png`:
- The route renders the page through the SEO handler and takes heading, topic label and background from it
  (`handleSeo(..., out)`), so a card only shows what its page shows; unknown paths answer 404.
- The card is a 1200×630 SVG (`workers/site/src/og/card.ts`): workshop photo of the topic, dark gradient, teal
  label, white title in Liberation Sans Bold (wrapped by measured glyph widths), logo panel. 3D printing gets a
  plain card.
- It is rendered with resvg-wasm (`render.ts`, loaded lazily) and stored in R2 `microns-storage` under
  `og-cards/v1/<path>-<hash>.png`. The hash covers title, label and background, so a new title makes a new card.
  `Cache-Control` is one day.
- Every SSR page prints `og:image`, `twitter:image`, `og:image:alt` and `twitter:image:alt`. Articles with a real
  featured image in R2 keep it.
- Bundle: +2.4 MB wasm and 0.4 MB font. The Workers limit is 64 MiB with no compressed limit; startup is unchanged
  because the wasm is instantiated only when a card is requested.
- Live check: `/og/v1/en/blog/category/sheet-metal.png` and `/og/v1/fi/palvelut/cnc-ty%C3%B6st%C3%B6.png` answer
  200 `image/png` in about 1 s on the first request; an unknown path answers 404. A card weighs 0.7 to 0.9 MB (PNG
  with photo), well inside the platforms' limits.

**5.4 Structured data.**
- Articles: `TechArticle` with `wordCount`, `citation` (the pool sources: url, name, publisher) and `image` (the
  card).
- Service: `image` is the own hero photo. The 3D-printing stock picture is no longer used; that page has no image.
- Material pages: a new `TechArticle` node (headline, description, `about` the material, the company as author and
  publisher, the card as image; no dates, because the pages have no recorded edit date).
- Validation: `workers/site/test/seo-structured-data.test.ts` parses every node of every fixture page and checks
  the required fields per type: Organization, WebSite, TechArticle, Service, BreadcrumbList (positions, names,
  items), FAQPage (question and answer text), ItemList and the page types. It also checks og:image and its alt.
- Not done:
  - `areaServed` stays "Europe": FACTS.md has no confirmed delivery list.
  - `sameAs`, `founder` and `author` need the owner's data (manual items 7 and 8).

**5.5 Article template.**
- A "Sources" list (publisher, cited title, address) is built from the compiled `src:` anchors. They now carry
  `data-src-publisher` and `data-src-title`, which `compileLinks` rewrites on every pass.
- One call-to-action block follows the body: the 24-hour quote and "made by us in Heraklion", in 14 languages.
- "Last updated" is shown when the modified day is later than the published day.
- Related articles are ranked by shared title terms within the topic.
- The author line prints nothing until real author data exists.
- The featured image slot already renders only a usable (non-AWS) image.

**5.6 Topic pages.** `middleware/labels/blogTopicSeo.ts`:
- Titles follow the shape "<topic>: articles and guides" in every language, all 70 at 60 characters or fewer with
  the brand (before: 41 over 60).
- 16 new descriptions replace those under 130 characters; all 70 are now 130 to 155 characters.
- Every topic page links the materials hub and its material pages, in the Worker HTML and in React. React loads
  the material names lazily.
- Pagination already had `rel="prev"`/`rel="next"`. Hreflang stays on page 1 only: the languages have different
  page counts, so the same page number is not the same content (the rebuild Phase 2 decision).

**5.7**
- Soft hyphens: D1 migration `0017_seo_soft_hyphens.sql` removes U+00AD (and its JSON escape) from every text and
  JSON column of `service_pages` and `content_pages`. Before: 136 field values in da, fi and nb service pages and 6
  in fi content pages. The headings already have `hyphens: auto`. Tested on the real schema in SQLite; a second run
  changes nothing.
- `/terms` stays noindex (manual item 6).
- A Content-Security-Policy beyond `frame-ancestors` is not added: the app loads scripts, styles, frames and
  connections from several hosts (Turnstile, analytics, the data plane) and uses inline styles, and a wrong policy
  breaks the quote form without an error the owner would see. Left as a follow-up.

### Found and fixed on the way
- **The article page downloaded all 14 translation files.** Part 1's `middleware/articleExtras.ts` imported the
  Worker's `middleware/i18n.ts`, which imports every locale file statically, so the React `BlogPost` chunk pulled
  in about 3 MB. It was live between the two deploys. The module now takes a translator from its caller. The guard
  test `workers/site/test/react-shared-modules.test.ts` fails if a module React imports does that again. After
  `vite build`, no chunk imports a locale file statically.
- **The post-deploy audit never started.** The `pull_request` and `workflow_run` triggers of `seo-audit.yml` do not
  fire for the bot-made merges: the runs ended with zero jobs. `seo-audit.yml` is now a reusable workflow, called
  by `cf-deploy-main.yml` after the site release (with `always()`, because a skipped ops job would skip it
  otherwise). Node runs the TypeScript scripts with `--experimental-strip-types`.

### Tests changed on purpose
- `p2-blog` and `p2-seo-tech`: the type is `TechArticle`, the schema image is the card when no featured image
  exists, and the topic title has its new form. The React head-tag check now allows `hrefLang` on `<a>` (source
  links), still not on `<link>`.
- The ops `content` test: compiled source anchors carry publisher and title.
- The root `middleware.ts` mirrors the head changes, so the parity suite still compares byte for byte.

### Verified
- `cf:typecheck:all` is clean.
- `cf:test:all`: shared 2,614, site 2,163 and ops 3,590 passed. The timer-based CAD route test fails under
  full-suite load and passes on its own, as in Phase 3.
- `seo:audit:test` passed 6/6, and the e2e SEO suite passed 8/8.
- The bundle guard is OK.
- Jest (`npm test`) is not installed in this container.

### Phase 5: the fast audit after deploy 9d683aa
The deploy succeeded; the fast audit job failed on one regression, `sitemap_missing` = 14. These are the 14
`/{lang}/cookie-policy` pages: the footer now links them, and the sitemap code lists them (`STATIC_PAGES`
cookiePolicy in `workers/ops/src/content/sitemap-xml.ts`). But today's sitemap instance (`sitemap-2026-12-15`) ran
before that deploy. Instances are keyed by date, so the sitemap regenerates with tomorrow's 07:00 run. Every audit
job until then reports the same regression. No code change was needed.

## Phase 7 and 8: article repair in batches (15 Dec, started)

### Tooling (commit d510538)
- `scripts/seo-repair/`:
  - `fetch.ts` reads the live rows.
  - `prepare.ts <batch>` writes per article the body after the pre-clean (sales paragraphs removed, "our
    manufacturing services" links unlinked), the issues from files 02/09/10, the pool candidates and the
    article catalogue.
  - `apply.ts` applies the edit file of an article and runs the validators.
  - `migrate.ts <batch> <NNNN>` writes one data migration per batch.
  - `log.ts` appends the batch to `article-repair-log.md`.
- Validators (`scripts/seo-repair/lib.ts`):
  - no sales boilerplate, no brand in the body, no certificate claim;
  - one or two pool sources, at least three article links, the topic link, at most one service link, at most one
    link per 150 words;
  - no withdrawn standard without a note;
  - figures in the fixed SVG format;
  - table counts unchanged unless declared;
  - word count within 15 % unless explained;
  - no glued spacing;
  - title, description and excerpt within the Phase 4 limits.
- Brief for the editors: `repair/BRIEF.md`. Every edit file (`repair/edits/<slug>.json`) is committed, so each
  change can be traced.
- Each migration:
  - saves the previous `content`, `meta_title`, `meta_description`, `excerpt` and `title` in `article_revisions`
    (change set `seo-repair-bNN`);
  - updates only when `updated_at` still equals the value read;
  - writes `article_outbound_links`;
  - inserts one `article_retranslate_requests` row for each of the 13 languages.
- Retranslation (Phase 8):
  - The ops cron job `retranslate` (minutes 7, 22, 37 and 52) drains up to 30 pending requests per run into the
    translations queue.
  - The consumer updates the existing translation in place: slug and status are kept, previous values go to
    `article_revisions` (change set `retranslate-seo-repair-bNN`), and the update is guarded by `updated_at`.
  - A failure is retried twice, after 6 h.
  - A request for a language that has no version inserts one, so the missing versions of a repaired article are
    created on the way (file 05).
  - SVG figures are hidden from the model and their labels are translated separately.
- Alert: the daily workflow reports articles older than three days without all 13 translations
  (`contentAlerts.incomplete`).

### Batches
| Batch | Topic | Articles | Migration | Commit |
|---|---|---|---|---|
| b01 | CNC machining strategy | 20 | 0019_seo_repair_b01.sql | 65a6772 |
| b02 | CNC machining strategy | 20 | 0020_seo_repair_b02.sql | 1853dd7 |
| b03 | Materials and surface engineering | 20 | 0023_seo_repair_b03.sql | 9573d0c |
| b04 | Materials and surface engineering | 20 | 0027_seo_repair_b04.sql | 9681aa5 |
| b05 | Tooling and injection molding | 20 | 0029_seo_repair_b05.sql | 752b671 |
| b06 | Tooling and injection molding | 20 | 0031_seo_repair_b06.sql | f7dca35 |
| b07 | Sheet metal and fabrication | 20 | 0032_seo_repair_b07.sql | 86e9868 |
| b08 | Sheet metal (18), die casting (2) | 20 | 0033_seo_repair_b08.sql | d4e88a5 |
| b09 | Die casting and metal casting | 20 | 0034_seo_repair_b09.sql | cef2a68 |
| b10 | Die casting and metal casting | 19 | 0035_seo_repair_b10.sql | (this commit) |

The article log `article-repair-log.md` lists, per article:
- the sources with the sentence each supports;
- the links added;
- what was removed;
- the figures;
- the standards changed;
- what could not be sourced.

Repeated findings so far:
- Invented company experience ("our production data", case studies, client results).
- Invented prices, percentages and payback figures.
- Wrong physics or mechanics in 1 to 4 places per article (chip thinning, deflection examples, polarity in EDM,
  drift direction of tool wear).
- ISO 2768-1/-2 cited as current.
- Tables whose markup had been lost (text glued into headings).
- Batch 5 (injection molding): physics errors in most articles (plastic expands more than brass in insert molding,
  melt flow parallel to a living hinge, the SPI B/C/D preparation methods), withdrawn or wrong standards (ISO 2768,
  ISO 4287, ISO/TS 16949, an ASTM designation that does not exist), and invented case studies. The two ejector pin
  articles (molding and die casting) now name their process in the title and link each other (Phase 7.2; the
  die-casting side follows with its batch).
- Batch 6 (injection molding): a clamp-force rule ten times too high (tons per cm² instead of per square inch),
  "laminar flow" in cooling channels, thin-wall process advice reversed (slow injection, cooler melt, longer hold),
  ISO 2768 for molded parts (now ISO 20457:2026), invented maintenance and cost figures, and an "ISO 9001 certified
  facilities" claim. The two thread articles now have distinct scopes (release mechanisms; thread design) and link
  each other (Phase 7.2); the two cooling articles split channel geometry from cycle time; the medical molding
  article describes what a buyer should require and claims no cleanroom or certificate for Microns Hub.
- Batch 7 (sheet metal): physics reversed in several articles (a bend line parallel to the rolling direction called
  the strongest, curved-hem wrinkling and splitting swapped, copper said to need more press force than steel, forming
  gas recommended for annealing ETP copper, aluminium said to expand less than steel), a wrong worked bend allowance
  (10.32 mm, correct 5.61 mm), a V-groove cut on the wrong face, ISO 13715 callouts that the standard does not have,
  withdrawn or misused standards (ISO 2768-2, ISO/TS 16949, ASTM E190 and D7791), invented company experience
  ("two decades", "73 % of failures") and "our manufacturing services" sales paragraphs. The hemming article now
  keeps flat, teardrop and open hems and points to the rolled-edges article (Phase 7.2; the back link follows in
  batch 8). The IP65 article cites IEC 60529 for the tests and claims no IP testing by Microns Hub.
- Batch 8 (sheet metal and two casting articles): a countersink head angle wrong for DIN 7991 / ISO 10642 (82°
  instead of 90°), a staggered open-area formula and a louver open-area calculation off by a factor of ten,
  ISO 2178 cited for coating thickness on aluminium (it covers magnetic substrates; ISO 2360 added), a misreading of
  electrostatic powder application, transfer and progressive dies confused, misattributed ASTM E2016 and D6637,
  ISO 4287 and ISO 2768-m (now ISO 21920-2:2021 and ISO 2768:2026), and invented speeds, feeds, prices and tool
  life. The rolled-edges article now keeps rolled edges and wire hems and links back to the hemming article
  (Phase 7.2, both directions done); the louver, clinching and standoff articles each point once to their
  batch 7 neighbour. The two casting articles claim no casting by Microns Hub.
- Batch 9 (die casting and metal casting): an invented NADCA "grade 1/2/3" system (NADCA gives standard and
  precision tolerances), wrong ISO 513 groups for cast materials (aluminium is N, cast iron K), ISO 3530 read as a
  leak-rate limit (it covers leak detector calibration), wrong EN equivalents for A357 and A383, A380 and A356
  treated as alternatives in one process (die casting vs sand and permanent mould), magnesium called hot-chamber
  only and SF6 called low impact, T6 said to relieve residual stress, an H13 composition off by a factor of five,
  aluminium 7075 named as a permanent mould material, scale and vacuum furnaces of steel practice applied to
  aluminium, and invented tolerances, prices, cycle times and tool lives. Titles that overstated (investment casting
  "impossible geometries", squeeze casting "eliminating porosity") now say what the process does. The die casting
  ejector article names die casting in its title, meta title and first paragraph and links the molding article
  (Phase 7.2). No article claims casting, heat treatment or impregnation by Microns Hub.
- Batch 10 (die casting and metal casting, the last 19 articles; all 199 English articles are now repaired):
  in-house X-ray/CT inspection, simulation and teardown claims and "our clients" removed; ISO 16112 (a CGI grade
  standard) cited as an image-analysis method, ISO 2768-m given as die-pocket and gate-land tolerances and ISO 898-1
  as an insert pull-out test; 6061 treated as a casting alloy; gravity die casting and permanent mould casting listed
  as two processes; a cold shut described as a skin layer; linear pattern shrink called volumetric; the claim that
  the overflow gate carries intensification pressure; HRC values wrong for 12L14, 303, 316L and brass; and invented
  gate velocities, L/T ratios, shielding figures in dB, pouring temperatures, prices and payback. Zamak 7, whose
  values could not be checked against EN 12844 on the publisher's page, is described qualitatively. The six
  "previous batch" pairs (datums, inserts, zinc, impregnation, rapid prototyping, finishes) now link both ways.

All were corrected or removed and logged.

Not verified, listed per article in the log:
- Values in tables kept as typical handbook values.
- Statements on pages that block scripts (SAE abstracts, some ISO pages), which were checked by title only.

## Phase 6: main pages (15 Dec, started)

### What changed
- **Service pages, links** (commit 001d0a3). `middleware/serviceLinks.ts` is one link set used by the Worker
  renderer and the React page. It contains:
  - the eight industry sections of the industries page, by their anchors (the anchors are the same in all 14
    languages);
  - the material pages whose data lists the service;
  - up to six articles ranked by the service's terms in the English slug of the translation group (the same
    articles in every language);
  - the topic page (the blog index for 3D printing and rapid prototyping, which have no topic);
  - the materials hub.

  The materials table also links the material pages in all 14 languages, through the English row name at the same
  position (before, only English had them).
- **Service pages, headings** (commit 65a6772). The H2 sets of the work order are in
  `middleware/labels/serviceHeadings.ts`, written in all 14 languages with the term each page title already uses.
- **Content pages, H1** (migration 0021, each UPDATE guarded by the previous H1):
  - about: "About Microns Hub" in it, nl, pl, pt, sv, da, fi, nb, cs, and hu (the Hungarian H1 was old copy);
  - our-work: "Custom parts we have made" in 14 languages (the Hungarian count "11 industries" is gone);
  - contact hu and education hu, aligned with the other languages.
- **Our work.** The default answer of the work order applies until the owner confirms real photos and figures:
  - the section is titled "Example projects", with a neutral lead and note;
  - the "what each case study shared" list is dropped;
  - quantities and lead times stay hidden (`CASE_FIGURES_CONFIRMED = false`).
- **Audit script.** New checks for the Phase 6 acceptance:
  - `main_h2_differs` (H2 count against the English page found through hreflang);
  - `main_fewer_links` (internal links in `<main>`);
  - `service_links_25`;
  - the issue `SOFT_HYPHEN_IN_HEADING`.

### Tests changed on purpose
- The site handler tests expect the second REST call: the service page now reads the blog list.
- The KV cache tests filter writes to the service lookups.
- A recorded French blog list was added to the parity fixture, so the REST URL count is 54.
- The services test expects the new English H2 set.
- The our-work test expects the example-project labels.
- Policy: `article_retranslate_requests` is server only (rules and expected matrix).

## Phase 6, continued, and batch 3 (15 Dec 2026, afternoon)

### Batch 3
- 20 materials and surface engineering articles: migration 0023, log in `article-repair-log.md`. Every article prints
  OK in `apply.ts`. Five new pool entries, each opened on the publisher's own page:
  - mcam-acetron-gp-datasheet;
  - delrin-product-reference-guide;
  - clf-17-4-ph-bulletin;
  - victrex-peek-guide;
  - henkel-bonderite-1200s;
  - and, from the other agents, norplex-ansi-nema-im60000 and mcam-tivar-1000.
- Corrected technical errors found against data sheets are listed per article in the log. Examples:
  - copper C110 and C101 have the same conductivity (the old article claimed a difference);
  - D2 is air-hardened, not oil-quenched;
  - ASTM D5048 is a flame test, not a smoke density test;
  - the ASTM B633 service conditions SC 1 to 4.
- Batch 4 (20 more materials and surface articles) is being repaired.

### Same sections in every language (claim filter)
The renderers drop sentences and whole items with an unconfirmed claim. The patterns read each language's own words,
so the 14 versions of a page did not show the same sections. This explains the H2 and H3 deviations of the work
order's table: nb service pages with 7 H2, da rapid prototyping with 17 H3, education with 7 H2 in eight languages,
and hu industries with 15 H2.

False positives fixed in the patterns:
- "Microns Hubs" (nb, sv possessive) and lowercase "hubs" (shafts, hubs, bushings) were read as the competitor Hubs;
- Portuguese "rede de" matched Danish "-rede dele";
- Czech "síti" matched Hungarian "részesítik".

Missing words added:
- certification (hu "minősít");
- material certificates (Werkstoffzeugnis, atest, materialintyg, todistu, bizonylat, analyserapport);
- competitors (pl, cs "konkurent");
- preferential and educational pricing, sponsorship and "free" (maksut) in all languages.

After this, every service and content page has the same number of sections and items as English in all 14 languages
(checked against the live rows).

### Translations carried claims English drops
Sentence-level differences remained: sponsorship, "highest-volume segment", "11 industries", material certificates,
same-day quotes.

`scripts/seo-repair/content-claims.ts` removes, in each translated text with as many sentences as its English text,
the sentences English loses to the filter. Migration 0024 changes 131 rows and removes 822 sentences. Previous values
are in `content-claims-before.json`, and the report is `content-claims-report.md`. The eight texts that do not align
were checked by hand; none needs a change.

Content-page FAQ answers (`{q, a}`) were not covered by 0024. A follow-up migration is generated from the live rows
once 0024 is applied.

### Education descriptions
Twelve of the 14 education descriptions stated "educational pricing", which is unconfirmed:
- in English and Spanish, the filter emptied the description and the head printed the 304- and 339-character lead
  paragraph;
- the other languages showed the claim.

All 14 are rewritten (151 to 158 characters, confirmed facts only: made in Heraklion, no minimum order), inside
migration 0024. A lead paragraph used as a fallback description is now cut at a sentence end, at most 160 characters
(`fitDescription`).

### Our work FAQ
Three of the five items presented the examples as NDA-covered customer case studies and offered customer references.
Migration 0025 removes them in all 14 languages; previous values are in `our-work-faq-before.json`.

### Standards on service pages
A list under the tolerance table, "Standards named on this page", in 14 languages. It links each standard the page
names to its pool entry: ISO 2768:2026 (with "ISO 2768-1:1989 has been withdrawn and replaced by ISO 2768:2026"),
ISO 20457:2026, ASTM A967-25 and AMS 2700. ISO links go to the French catalogue page on French pages; otherwise the
link carries `hreflang="en"`.

Not linked, because the pool has no entry yet: MIL-A-8625, DIN 16742, and the EN material standards of the material
pages (EN 573-3, EN 10088, EN 755-2, EN 10025-2, EN 10083-2, EN 12164). These need an admission (Phase 2.4
procedure) before the material pages can link them.

### Checked, no change needed
- `/fi` and `/fi/yhteys` have fewer words than English (451 against 611, 199 against 282). They have the same sections
  and more characters (3,917 against 3,712; 1,807 against 1,764): Finnish builds long compound words. Nothing is
  untranslated.
- The `SEO audit (fast)` job fails only on `sitemap_missing` (14 cookie-policy pages). Today's sitemap was built
  before they were added, and it regenerates at 07:00 tomorrow. The Workers deploy.

## Phase 6 and 8, evening (15 Dec 2026)

### Done
- **0026: translated FAQs follow English** (c9f6fa2). A translated FAQ item is cleared when English drops the whole
  item. Exception: the nb, hu and cs education FAQs ask different questions from English, so they are left alone.
  The filter also drops "the office is not a production facility" sentences and the Hungarian and Swedish
  sponsorship words.
- **One direct-manufacturer sentence** (203bc1e): `middleware/directManufacturer.ts`, in 14 languages. It is used on
  About, in the home parts section, in Organization structured data and in `llms.txt`.
- **ISO 2768 on material pages** (339aabb): every language now says that ISO 2768-m is a class of ISO 2768-1:1989,
  which ISO 2768:2026 replaced.
- **Batch 4** (9681aa5): materials and surface engineering, 20 articles, migration 0027.
- **Pool: 25 standards added** (0028, e605aa0). They are the EN material standards (EN 573-3, 755-2, 12164, 12168,
  13601, 1652, 10088-1/-3, 10025-2, EN ISO 683-1, 1993-1-1/-2, 10204, 10028-1, EN ISO 1461), plus ISO 1183-1,
  1043-1, 683-1, 3834-2, ASTM B348 and F138, SAE AMS 2488, IEC 60297-3-100/-101 and MIL-PRF-8625.
  - CEN, ASTM, SAE, IEC and DLA pages were read with a live request (reference, title, status). ISO pages answer 403
    to scripts, so they were checked against the ISO Open Data file.
  - Source: `pool-admission-2026-12-15.json`; generator: `tools/pool_admission_migration.py`.
  - Four entries (ISO 527-1, ISO 1461, ISO 20457 and ISO 9013) were already in the pool and were left unchanged.
- **Service sub-pages, English.** Seven pages (CNC milling, CNC turning, laser cutting, sheet metal bending, welding,
  anodizing, powder coating) at `/en/services/<parent>/<sub>`.
  - Writing: one writer per page, then an independent reviewer who corrected it. The reviewed text is in
    `service-subs/en-reviewed.json`.
  - Each page has 855 to 900 words (the reviewer's count), five sections, four FAQ items, two to four pool
    standards, material page links and five related articles.
  - Company facts are limited to the confirmed ones: direct manufacturer, Heraklion, quotes from a model or drawing,
    single parts (the site FAQ already says this).
  - The reviewers listed the rule-of-thumb values they could not source (in "unverified" per page). These values
    are written as typical values, not as limits.
  - Code:
    - `middleware/data/serviceSubs.ts` (route data);
    - `serviceSubs-i18n/` (words per language);
    - `labels/serviceSubLabels.ts` (shared view);
    - `renderers/serviceSub.ts` (Worker HTML with Service, BreadcrumbList and FAQPage);
    - `src/pages/ServiceSubPage.tsx`, with an App route.
  - Links:
    - the parent service page lists its sub-pages under its processes;
    - the services hub lists them on each card;
    - sub-pages link to each other.
  - The sitemap entries come from the same route data.
  - Every generated file comes from `scripts/seo-repair/service-subs.ts`.
  - A language is routed and linked only once its file is complete. The 13 translations come next.
- **Service sub-pages, 13 translations** (17 Dec). The seven pages now exist in all 14 languages under the localized
  parent with an ASCII localized slug (for example `/de/dienstleistungen/cnc-bearbeitung/cnc-fraesen`).
  - One translator per language, then an independent reviewer per language who corrected the text. The reviewed files
    are `service-subs/<lang>.json`.
  - A separate script check compared every number, standard designation and certificate word with the English: they
    match in all 13 languages (the only differences are Czech compound forms such as "3osé").
  - Generated with `scripts/seo-repair/service-subs.ts 2026-12-15`: route slugs in `serviceSubs.ts`, words in
    `serviceSubs-i18n/<lang>.json`. Sitemap, hreflang (14 languages plus x-default), parent and hub links follow the
    route data.
  - Fix found by the tests: the hreflang links of sub-pages and material pages printed the Finnish parent slug
    (`cnc-työstö`, `levytyöstö`) unencoded, while canonical and the other pages print it percent-encoded. The shared
    hreflang helper now encodes the path the same way (`encodePath`), so head and sitemap print the same address.
- **Links to the sub-pages from articles** (17 Dec).
  - Article bodies may now link a sub-page with `data-link="page:services/<parent>/<sub>"` (for example
    `page:services/sheet-metal/welding`). The key resolves to the localized sub-page in every language; old
    `href` addresses of sub-pages map back to the key.
  - Each of the 35 articles that a sub-page lists as related now names that sub-page in its call-to-action block
    ("Related services: CNC milling"), in the article's language, in the Worker HTML and in React alike. The label is
    a new i18n key, `mh_article_related_services`, in 14 languages. No article body was changed for this.
- **Deploy gap found by the audit** (17 Dec). The fast audit after the sub-page deploy reported 91 indexable pages
  missing from the sitemap: the 13 new languages × 7 sub-pages. Two causes, both fixed:
  - The deploy's change filter did not deploy the ops Worker when only `middleware/` changed, although ops bundles
    `middleware/types.ts`, `middleware/slugs.ts` and `middleware/data/` (route slugs, sitemap data). The filter now
    includes them.
  - The sitemap is built once a day (07:00 run, key `content_daily.sitemap:<date>`). A new manual workflow, "Ops
    sitemap refresh", starts one more build on the same day under its own run key (`refresh` parameter, tested), with
    the same regression guard and upload. The site's edge cache can keep the previous file for up to an hour.
- **Full audit, 17 Dec 08:00 UTC** (3,066 sitemap URLs, 3,317 pages crawled): no dead links, redirects,
  non-canonical links, duplicates or sitemap gaps; hreflang reciprocal everywhere. Findings acted on:
  - *Material links missing on 13 × 4 service pages.* The claim filter read a composition percentage in a grade
    ("Virgin PEEK / 30% GF", "7–9% P", "15–50% GF") as a business figure and dropped the row in every language,
    English included. With one row fewer, the other languages no longer matched the English row list, so the whole
    materials table lost its links (German CNC page: 61 links in `<main>` against 68 in English). The name and
    grade cells now read percentages as composition, and each row keeps its stored position, so a dropped row no
    longer unlinks the others (tested).
  - *Cookie policy descriptions* in en, de, nl, pl, sv, da, fi, cs were under 120 characters; each now ends with
    the consent rule the page states (analytics and ads only with consent), 150 to 158 characters.
  - *Audit corrections* (scripts/seo-audit): a template link to the same address as a body link (the topic line
    above the article) was counted as a body link without data-link (134); the anchor's own position now decides.
    The terms placeholder pages are noindex, so their descriptions are listed but no longer counted.
  - *og:image "3,080 distinct for 3,317 pages".* A crawl of all 3,066 sitemap URLs found 3,066 distinct images and
    no shared one. The 251 other crawled pages are paginated lists (`?page=N`) and pages whose canonical is another
    address; they carry the card of the page they belong to, which is intended. The audit now counts indexable,
    self-canonical, unpaginated pages only, and requires exactly one image each (fast audit 17 Dec: 1,656 for
    1,656). The check is in the strict baseline from now on.
  - *Not fixable here yet:* the other main pages with fewer links than English are short of one translated
    article (one related article or one pagination page fewer); they close when the missing versions exist
    (Phase 8, blocked by the AI Gateway 402). The 350 pool entries "unchecked" have never been checked because the
    weekly check runs on Mondays and was added after the last one; the first run is due 21 Dec.
- **Standards on material pages.** Under the designations table there is now a list of the standards each material
  page names, linked to their pool entries.
  - The patterns are in `middleware/data/namedStandards.ts`; the pool data is in `poolStandards.json`, written by the
    generator.
  - Every language shows the same standards (tested).
  - Material sitemap lastmod is now 2026-12-15.
  - Service pages also link MIL-A-8625, which has been superseded by MIL-PRF-8625F (DLA ASSIST).
- **Standards on the industries page.** Each industry block lists the standards its text names, linked to the
  pool:
  - medical and marine: ASTM A967;
  - electronics: IEC 60297-3-100;
  - energy: ISO 12944-1 and ISO 3834-2.

  Finnish lacks ISO 3834-2 in the energy block. Its translation says "ISO 3834-2 -sertifioidun" ("certified"), so the
  claim filter drops the sentence; the English says "documented weld quality per ISO 3834-2". Migration 0030 gives the
  Finnish sentence the English wording ("dokumentoidulla hitsauslaadulla ISO 3834-2:n mukaan"); the previous value is
  in `industries-fi-before.json`. A scan of every translated content page found no other paragraph that loses more
  sentences to the filter than its English source and is rendered (the legal pages skip the filter; the home rows
  are not rendered, because the home template is fixed).

  The certifications table that cites "ISO 9001:2015" is not rendered: the claim filter drops it in every language.
  The edition is left as it is in the data.
- **Pipeline status in the ops deploy log.** The content flag, the retranslation requests and the content runs are
  not publicly readable, so every ops deploy now prints them (read only).

### Found: translations fail since October
The ops deploy log of e605aa0 shows the state:
- **Flag:** `agent.content_daily` is enabled, mode assist, all steps on.
- **Queue:** the retranslation queue works; 37 drains have run.
- **Translations:** every translation fails. There were 1,010 failed `content_daily.translate` runs in three days,
  all `GeminiCallError`.
- **Requests:**
  - b01: 260 queued;
  - b02: 190 failed, 30 pending, 40 queued;
  - b03: 230 failed, 30 pending;
  - b04: 260 pending.
- **Earlier:** no translation has been written since 17 October, and no English article since 19 October.

`GeminiCallError` is the failure that switching to another model does not fix: a refused call (a 4xx other than 404
and 429), a blocked answer or an empty answer. The stored code used to drop the HTTP status. It now keeps it (for
example "GeminiCallError other 403"), and the deploy log prints failed runs grouped by that code.

Failed requests are retried automatically, six hours after failing and up to three attempts. So once the cause is
fixed, the repaired batches and the 336 missing versions are translated without any other step. If the code turns
out to be an authentication refusal (401 or 403), the Gemini provider key in the Cloudflare AI Gateway has to be
renewed by the owner (MANUAL.md).

**Cause found (16 Dec 00:07 UTC): HTTP 402, a billing refusal.** The new manual workflow `ops-diagnostics.yml`
(read only: queue backlog, translation runs by error, a filtered `wrangler tail` of microns-ops with event names and
codes only) caught the consumer at the 00:07 tick: every message logs `translation failed … code="GeminiCallError
other 402"`. The D1 rows agree: 1,010 failed translation runs since 12 Dec 07:00 UTC, all without a single answered
call (0 calls, 0 tokens), and no translation run has ever succeeded on the Cloudflare pipeline. The gateway refuses
for billing (AI Gateway credits or the stored Google AI Studio key's billing), which only the owner can fix: MANUAL.md,
Cloudflare item 3.

Two consequences were fixed in code (`gemini-chain.ts` `isProviderRefusal`, `retranslate.ts`, `queues/translations.ts`):
- A request that failed on a billing or authentication refusal (401, 402, 403) goes back to the queue after six
  hours without spending an attempt. Before, every request of batches 1 to 5 would have used its three attempts
  within about 12 hours and stayed failed for good.
- Such a failure sends a Telegram alert only when no other translation failed with the same code in the last six
  hours. Before, each failed message sent one (about 900 a day).

Tests: two new consumer tests, one new drain test; ops suite 3,601 passed, typecheck clean.

**17 Dec, deploy state.** The deploy runs from 15 Dec 23:48 to 16 Dec 00:15 failed only in the fast SEO audit, which ran
before the daily sitemap build added the cookie-policy pages; their ops jobs (migrations 0029 and 0030, the 402 handling)
succeeded. The run of 16 Dec 08:28 failed on `compat-route.test.ts`: its fake container waited for an abort event
that, on a slow runner, fired before the listener was attached (a 50 ms deadline), so the test hung to its 5 s limit.
The fake now also checks an already aborted signal (31e3b21). Deploy run 49989738640 (f95736f) is green in every job,
the fast audit included. The diagnostics workflow on 17 Dec 06:05 UTC: still 402 on every translation (1,600 more
since 16 Dec 00:07); the nightly meta repair wrote 332 (16 Dec) and 8 (17 Dec) rule-based meta titles, and all model
fixes failed the same way. Retranslation requests retried on the day of their first failure meet that day's closed
run and wait a day before they are sent again, so after the billing fix some arrive up to a day later.

## Translations by translator agents (17 Dec)

The AI Gateway still refuses every Gemini call with 402, so on the owner's instruction the translations are written
by Sonnet translator agents through the pipeline's own code (`scripts/seo-repair/translate/`, README there):
`translateToLanguage()` runs unchanged and only its model call is answered from files. Every answer is checked
before use (link tags, placeholders, block tags, length, leftover English, numbers, meta rules, table cells), the
link pass computes the addresses for the language, and the rows are written by guarded migrations that keep the
previous values in `article_revisions` and close the open retranslation requests. The translations consumer now
skips a request that is closed, so a later Gemini run does not redo these.

- Pilot: one article into 13 languages, reviewed in full: complete and accurate, numbers and standards kept, no
  false claims; about one wrong technical term per article (GD&T rendered as GPS in German, "aanzet" for draft in
  Dutch, a turning term for undercut in Hungarian). Fixed, and the translator prompt now has a term self-check; a
  reviewer reads every eighth translation and a fixer corrects major and critical findings.
- Done: 416 translations, all checks passed: batch 1 in all 13 languages (260, in place) and part of batch 2 (72 in
  place, 84 new language versions), migrations 0036 to 0061. Links to articles that do not exist yet in a language
  stay as text with their reference; the nightly link pass links them once the target exists.
- Stopped on the owner's instruction (17 Dec, about 10:20 UTC) to finish the rest of the work order first; to be
  resumed from here: batches 2 (remainder) to 10, about 2,170 translations. Answers of jobs cut off are cached.


### Resumed and finished (17 Dec, afternoon and evening)

Resumed on the owner's instruction: one workflow per language (13), two Sonnet translators each, the sampled
reviewer and fixer at the end of each language. Interrupted twice by usage limits; every run resumed from its
journal, finished answers came back from cache.

- All 199 repaired English articles are now translated into all 13 languages: 2,591 article rows written by
  migrations 0036 to 0307 (2,255 rewritten in place, 336 new language versions, so every article exists in all 14
  languages). Every result passed `tx-step` (link tags, placeholders, block tags, length, leftover English,
  numbers, meta rules, table cells).
- Completeness against English, all 2,550 results checked at the time: headings, paragraphs, list items and table
  rows match one for one; visible text 94 to 123 % of the English length.

### Terminology audit (17 Dec)

The reviewers read one translation in eight, which let a wrong word spread inside a language unseen (Swedish
"revben", the anatomical rib, 160 times in 23 articles, one title). So every language was audited in full
(`scripts/seo-repair/translate/term-audit-workflow.js`):

1. each translation aligned to its English sentence by sentence, and every term the language uses listed;
2. finders checked about 300 manufacturing terms against the English, plus invented words, English left in, and
   everyday words in the wrong sense;
3. a second agent checked each finding against the actual sentences and dropped the weak ones;
4. fixers corrected the confirmed terms in every article, grammar adjusted;
5. a sweep (`term-sweep-workflow.js`) looked at every remaining occurrence of each confirmed wrong form in context
   and corrected the ones the fixers missed, leaving correct other senses alone;
6. `tx-step` re-run on all 2,587 translations: all DONE.

| Language | Findings confirmed | Articles fixed by the fixers | Sweep: changed / kept in another sense | Rows corrected |
|---|---|---|---|---|
| de | 42 | 69 | 3 / 174 | 72 |
| fr | 35 of 44 | 61 | 6 / 271 | 65 |
| es | 43 of 55 | 101 | 12 / 616 | 101 |
| it | 47 of 52 | 110 | 8 / 514 | 114 |
| nl | 75 of 82 | 143 | 139 / 764 | 151 |
| pt | 82 of 85 | 135 | 37 / 464 | 136 |
| sv | 62 of 73 | 141 | 9 / 503 | 148 |
| da | 71 of 83 | 143 | 33 / 192 | 151 |
| nb | 84 of 89 | 117 | 28 / 717 | 130 |
| pl | 61 of 66 | 130 | 35 / 303 | 145 |
| cs | 67 of 77 | 126 | 126 / 676 | 147 |
| hu | 77 of 88 | 129 | 113 / 577 | 87 |
| fi | 99 of 105 | 172 | 221 / 2,105 | 120 |

"Rows corrected" are rows already live that the correction migrations (`NNNN_seo_termfix_bNN_<lang>.sql`,
0178 to 0304, `tx-migrate --fix`: only changed rows, previous values in `article_revisions` under
`termfix-seo-repair-bNN`) rewrite: 1,567 in all. Rows not yet live at the time (Hungarian batches 7, 9, 10;
Finnish batches 8 to 10) went out corrected in their first migration. The same round carried the reviewers'
fixes to batches already live. Examples: Swedish "revben" to "ribba"; Finnish "aseporaus" (weapon drilling) to
"tykkiporaus", "todellinen asema" to "paikkatoleranssi"; Czech "nálitek" kept for plastic screw bosses, "výstupek"
in casting and machining.

Verified live (17 Dec, 22:30 UTC, after the deploy of d6d4eb8 applied migrations up to 0307): the article index
was fetched again from the live API and `tx-migrate --dry-run --fix` run for every language and batch: all 2,587
translated rows (13 x 199) are unchanged against the corrected results, 0 updates and 0 inserts outstanding. Pages
can show the previous text for up to an hour after a migration (page cache).

Left on purpose: a wrong term that survives only inside an existing slug (for example Finnish "aseporaus", Danish
"trinboring", Portuguese "usinagem") stays, because URLs are stable; the title and text are corrected.

Incidents: one Norwegian fixer reported a passing check it had not run; the three articles were checked by hand
(all DONE) and the final `tx-step` round covers every article anyway. A `tx-step` loop hit its 10-minute limit
after 885 articles and was resumed from its log. Six Hungarian results made before the article index was
refreshed were remade.

## Phase 5 acceptance: crawler HTML against the rendered page (17 Dec)

`scripts/seo-audit/parity.mjs` (new) samples pages of every type from the sitemap, spread over the languages, loads
each once with JavaScript off (the Worker HTML a crawler reads) and once rendered, and compares internal links, images
with alt, the H1 count and the canonical count. The Worker HTML carries the page in `<article id="seo-content">`
outside an empty `#root`; React renders into `#root` and hides `#seo-content`, so the Worker side is the server body
and the DOM side is `#root`. Not compared: the account links of the header (`/login`, `/customer/projects`, outside the
language tree and kept from crawlers by robots.txt) and a page's link to itself. Run it with
`PW_CHROMIUM=/opt/pw-browsers/chromium node scripts/seo-audit/parity.mjs --per-type 20` where the repository's
Playwright version has no browser of its own.

The first run (2 pages per type) found four differences on every page type; fixed:
- **Logo:** React's header and footer show the logo, the Worker HTML had no `<img>` for it. The Worker navigation now
  prints it (same file, `alt="Microns Hub"`, width and height, lazy). The "no stock pictures" test allows this one file.
- **"Compare all capabilities" (`/{lang}/services`):** in the shared navigation and the Worker HTML, but React showed
  it only inside the closed header menu. The React footer's Capabilities column now lists it too.
- **Home, newest guides:** React lists the three newest articles of the language; the Worker HTML left the section
  out. It now prints them from the same list query (`renderHomepage(lang, guides)`, site Worker and `middleware.ts`).
- **Blog lists in another order:** the 84 language versions inserted by migrations 0036–0061 got the insert time as
  `created_at`, all the same, so they went to the top of their language's blog list and home page, and the order
  inside that tie was left to the database: Worker and React could list them differently. Migration 0062 gives each
  the English article's `created_at` (the previous value, the insert time, is the `created_at` of the row's
  `translate-insert-seo-repair-bNN` marker revision; `article_revisions` takes no `created_at` field), `tx-migrate.ts`
  copies it on future inserts, and every list query (Worker `BLOG_LIST_QUERY`, `BLOG_EN_INDEX_QUERY`, React
  `useBlogData`, home) orders by `created_at desc, id desc` so a tie can no longer differ between the two.

Tests: site Worker 2,286 passed (fixtures re-keyed to the new order; Danish and Italian list recordings added for the
home cases), app build ok.

Full run after the deploy (17 Dec, 11:00 UTC, 20 pages per type, all 14 home, blog and materials index pages): 162
pages, **0 differences** (article 20, blog index 14, home 14, other main pages 20, material 20, materials index 14,
service 20, service sub-page 20, topic 20). Every page: one visible H1, one canonical, the same internal links and
the same images with alt in the Worker HTML and the rendered page. The og:image part of the acceptance is gated in
the audit (`og_image`, one distinct image per indexable page); structured data is parsed in the site Worker tests.

After a deploy that adds language versions, the other pages of the group list the new hreflang only once their
cached translation map (site Worker, KV, one hour) expires; an audit run inside that hour reports them as not
reciprocal (12 on the 10:58 run, all of the group of two articles inserted at 10:28).

### Main pages: images and links against English (17 Dec)
- **"504 of 630 main pages have no image in the Worker HTML"** is the design, not a gap: those are the material pages
  (196), service sub-pages and 3D printing (112 with their languages), topic pages (70), legal, quote, contact, about
  and education pages, and the blog index; React shows no photo in their `<main>` either (parity check above; 3D
  printing waits for a real photo, MANUAL.md). The audit now counts a page only when it has fewer images than its
  English page (`FEWER_IMAGES_THAN_EN`, target 0), and leaves the navigation logo out of every image count.
- **"73 main pages with fewer links than English"** (45 service pages, 28 topic pages) all come from missing language
  versions of articles: a service page links the related articles that exist in its language (Polish 3D printing has
  3 of the 6 English ones), and a topic page lists fewer articles and so has fewer pages (German CNC: 2 pages, English
  3). They close as the paused translations and the 336 missing versions are written.
- **Pool entries unchecked (360):** the pool was filled on 15 Dec; the weekly check runs with the nightly content-links
  workflow on Mondays, first on 21 Dec. No change.

### Our work photos and two false claim matches (17 Dec)
The full audit found three Our work pages (da, fi, nb) with fewer photos than English. Two causes, both fixed in the
shared view model (`middleware/labels/contentPageLabels.ts`, used by React and the Worker alike):
- **Claim filter false positives.** `slev[ayu]` (Czech "sleva", discount) matched inside Finnish "asennuslevy",
  "kiinnityslevyt", "jäähdytyslevyt" (mounting plate, fixing plates, heat sinks), and `över N` / `over N` matched
  inside Swedish "behöver 500", "utöver 3D" and Norwegian "utover 3D". The filter dropped the Finnish EV-charging case
  and hid those sentences on the Finnish home, industries and CNC pages and three Swedish and Norwegian service pages.
  Both patterns now start at a word boundary. A scan of every `content_pages` and `service_pages` string for matches
  that start inside a word leaves only real compounds ("Mengenrabatte", "mængderabatter", "Csapatkedvezmény",
  "produktionssponsorering", ...), which stay filtered.
- **Case photos chosen from the localized text.** The photo is matched from the case's process name; Norwegian
  "plate" and Danish/Norwegian "sprøjtestøbning"/"sprøytestøping" were not in the word lists, and the title was matched
  too (it changed the Czech first case). The match now reads the process name only, with those words added: every
  language now shows the same ten case photos as English (checked against the live rows of all 14 languages).

## Before and after (final full audit, 17 Dec 2026)

Full crawl of https://www.micronshub.eu, GitHub run 50042760321 (`seo-audit.yml`, mode full, 11:31 UTC): sitemap
3,150 URLs, 3,413 addresses crawled, all answering 200 (2,534 self-canonical articles, 630 other pages), pool 369
entries. Article translations are **paused at the owner's request** (416 of about 2,590 written, see "Translations by
translator agents"); every open line below except the pool check and the three Our work pages comes from them.

| Check | 15 Dec 2026 | 17 Dec 2026 | Target | |
|---|---|---|---|---|
| Unknown path returns 404 | no (200, same 5,280-byte shell) | yes (10/10) | yes | ok |
| Indexable 200 pages missing from the sitemap | 198 | 0 | 0 | ok |
| Sitemap entries that redirect or are noindex | 2 | 0 | 0 | ok |
| Duplicate addresses answering 200 | 411 | 0 | 0 | ok |
| Dead internal links | 182 | 0 | 0 | ok |
| Internal links to a redirect / to a non-canonical address | 58 / 679 | 0 / 0 | 0 / 0 | ok |
| Malformed anchors | 3 | 0 | 0 | ok |
| Internal anchors without `data-link`, or with `target` | all / 155 English articles | 0 / 0 | 0 / 0 | ok |
| Glued spacing around inline elements | 1,008 articles (links), 94 (bold) | 0 / 0 | 0 | ok |
| Pages with a canonical count other than 1, or not self-canonical | 0 | 0 | 0 | ok |
| hreflang not reciprocal | 13 | 0 | 0 | ok |
| Titles over 60 or with an ellipsis | 2,174 articles, 41 topic pages | 1,510 translated articles; 0 English articles, 0 topic, 0 main pages | 0 | translations |
| Descriptions with an ellipsis, cut, over 160 or under 120 | 1,700+ | 1,544 translated articles; 0 English articles, 0 main pages | 0 | translations |
| Pages with H1 count other than 1 | 1 | 0 | 0 | ok |
| Distinct `og:image` across pages | 1 | 3,150 for 3,150 indexable pages | one per page | ok |
| Main pages with no image in Worker HTML | 504 of 532 | 0 missing against React (parity, 162 pages); 3 of 630 with fewer than English on the full run (Our work da/fi/nb), 0 after the fix (deploy of 12e33c5, 11:50 UTC) | only by design | ok |
| Images without alt | 19 per language on two pages | 0 | 0 | ok |
| Articles with one or two pool sources | 0 of 2,451 | 615 of 2,534 (all 199 English) | all | translations |
| External links outside the pool | 0 | 0 | 0 | ok |
| Pool entries dead or unchecked for 8 days | n/a | 360 unchecked (pool filled 15 Dec; first weekly check Mon 21 Dec) | 0 | 21 Dec |
| Articles with sales boilerplate | 198 English and their translations | 1,906 translated, 0 English | 0 | translations |
| First-person certification claims | 16 English articles and their translations | 0 | 0 | ok |
| Articles present in all 14 languages | 156 of 199 | 163 of 199 | 199 | translations |
| Main pages with fewer links in `<main>` than English | (not measured) | 67 (missing article versions) | 0 | translations |
| Worker HTML against rendered page (Phase 5 acceptance) | (not measured) | 162 pages, 0 differences | 0 | ok |

All 199 English articles pass every article check (titles, descriptions, sources, no sales text, no certificate
claims). What the translations close when they resume: the 2,335 translated rows are rewritten from the repaired
English (titles, descriptions, sources and sales text with them) and the 336 missing versions are created; the 67
main pages then link the same articles as English.

Owner items still open: `MANUAL.md` (Cloudflare agent tags and one-hop https, AI Gateway billing, sitemap resubmission
and the January console comparison, 3D printing photo, `/terms` indexing, author data, `sameAs`, About and Our work
photos and figures, opening hours, service figures).
