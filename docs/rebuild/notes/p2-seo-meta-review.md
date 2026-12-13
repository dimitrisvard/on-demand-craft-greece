# p2-seo-meta-review: review and fixes for step p2-seo-meta

Branch `rebuild/p2-seo`, 13 Dec 2026. This is an adversarial review of commit 0ccf7ae: titles, meta descriptions and direct-manufacturer copy.

## Brief items checked

| Item | Finding |
|---|---|
| 1. Read the rows | Done. A fresh GET of `content_pages` (126 rows) and `service_pages` (98 rows) regenerates a 0003 that is byte-identical to the committed file. |
| 2. Validator + node test | Done. Code points are counted, and the primary term, the brand suffix, the ellipsis rule and complete sentences are all checked. The validator is in `npm run test:node`. |
| 3. Titles + descriptions | Done. 17 pages × 14 languages: 238/238 pass, and none of them makes a FACTS claim. The browser shows the same titles: `/en/`, `/de/`, `/hu/quote`, `/en/blog` and `/fr/services` were checked locally. |
| 4. Positioning in rows | **Partly done → fixed here.** The supplier-network, marketplace, certification and "one working day" wording was handled. But many lead-time and response-time promises stayed on rendered pages (FACTS F-04/F-05/F-13; M-09 is open). They were listed as "left" because they "need new translated copy". See Fixes. |
| 5. Migration | Done. The file is guarded, idempotent and has no DDL. Fallbacks in middleware were updated. |
| 6. PHASE7 snapshot | Done. `generate.mjs --check` is up to date, and `cf:p7:tools` passes 141/141. |
| Public URLs | Unchanged. The commit touches no route, `TranslatedRouteMatcher` or handler routing. |
| Images | No image changes. |
| i18n | No new `t()` keys in React. Copy for the database lives in `scripts/rebuild/meta-positioning/*.mjs`, with all 14 languages for every entry; a new test enforces this. `scripts/rebuild/i18n-fragments/p2-seo-meta-review.json` is `{}`. |
| Head tags / parity | The Worker is still the one source of head tags. React sets the same title through `middleware/titles.ts`. The H1/H2 renderers are untouched; both sides render the same rows, so removed elements disappear from both. |
| Accessibility / visual | Nothing visual changed in this step (data and title strings only), so no mockup comparison applies. |

## Fixes (commit "review fixes: p2-seo-meta")

### 1. Remaining lead-time and response-time promises
These are added to `scripts/rebuild/meta-positioning/edits.mjs`, using the same guarded operations. They apply to all 14 languages unless a language is named.

**Whole elements removed** (guarded by their title or label in each language):
- services index "Fastest lead time"
- CNC "5-day prototype lead time, published and held"
- sheet metal "3-day prototype lead time across the board"
- 3D printing "5-day lead time on all three technologies" and its "5-day production lead time" capability
- rapid prototyping "3-day sheet metal, 5-day everything else"
- the about "Standard lead time (prototype)" row and the "Realistic lead times" item ("If a date on a quote says 7 working days ...")
- the our-work "Lead time, prototype" and "Lead time, production" rows

**Sentences dropped** (by English position, with the sentence count checked in every language):
- services-index cross-link descriptions "Parts shipping in 5 working days." and "Added to any part for about 4 working days."
- CNC FAQ "... returns feedback within the same working day"
- 3D-printing FAQ "... returns feedback within the working day"
- injection-molding FAQ "... within 1–2 working days"
- the five "…, 5 days / 10 days / 3 days" lines in the rapid-prototyping FAQ
- rapid-prototyping FAQ "We support rapid iteration ... inside hours not days"
- rapid-prototyping process step "Sheet metal in 3 days, ..."
- vacuum casting "10 working days."
- "Typically 1–3 days of design iteration"
- the education rush track "3-day lead time"
- education nb/hu/cs: "typical processing time 1–2 working days" and "typical lead time 5 days"

**Cut before " — "**, checked present in all 14 languages:
- the industries tagline, which dropped "with the certifications ... and lead times each sector requires"
- three cross-link descriptions ("— added ... in about 4 working days", "— we pick ... in 3–5 working days")

**Rewritten without a time** (`texts-review.mjs`, 14 languages each):
- CNC → 3D-printing cross-link
- sheet metal → rapid-prototyping cross-link
- 3D-printing application 1
- sheet-metal step 5 title ("QC and EU delivery")
- rapid-prototyping step 2 and capabilities 2, 3, 4 and 7
- injection-molding steps 1, 3 and 5
- education activation step and robotics card

### 2. Doubled apostrophes in fr and it rows (pre-existing, visible)
- The live French and Italian service pages show "d''un", "jusqu''à" and so on: 270 occurrences, an artefact of an earlier import that escaped twice.
- 0003 now ends with 65 `UPDATE ... SET col = replace(col, '''''', '''') ... AND instr(col, '''''') > 0` statements.
- They are idempotent and run after the guarded edits, which matched the snapshot text.

### 3. Test
- `validate-meta.test.mjs` has a new test: every positioning text has all 14 languages, and the English text contains no day, week or hour figure and no "working day".

### Results
- 0003 now holds 224 title/description updates, 2261 copy updates and 65 apostrophe repairs.
- The builder and migration header report these counts.

## Checks run

| Check | Result |
|---|---|
| `cd workers/site && npx vitest run` | 37 files, 1596 passed |
| `cd workers/ops && npx vitest run` | 178 files passed, 2 skipped, 3497 tests. In one earlier run the timing test `p5/cad/compat-route` (110 s deadline) failed under load. It passed 18/18 on its own and on the full re-run, and it is unrelated to this step. |
| `cd workers/shared && npx vitest run` | 60 files, 2367 passed. 0003 applies to fresh test databases. |
| `npm run cf:typecheck:all` | exit 0 |
| `npx tsc -p tsconfig.app.json --noEmit \| grep -c "error TS"` | 77 (baseline 77) |
| `npx vite build` | built |
| `npm run test:node` | 13/13 |
| `npm run cf:p7:tools` | 141/141 |
| `node scripts/phase7/schema/generate.mjs --check` | up to date |
| `node scripts/rebuild/validate-meta.mjs` | 238/238 |
| Local migration (node:sqlite, 0001 + REST snapshot) | All 1610 JSON columns are valid, 0 doubled apostrophes remain, and a re-run changes 0 rows. The English scan finds no lead or response time left outside the our-work case studies and generic industry statements. |
| `wrangler d1 migrations apply microns-db --local --persist-to <scratch>` | 0001, 0002 and 0003 applied, so wrangler parses the file. |

## Owner actions
These are unchanged from `p2-seo-meta.md`:
- Review the legal-notice and privacy wording.
- Fix the privacy processors list (Vercel/Supabase → Cloudflare).
- Confirm the capability claims.
- Decide M-09.

New:
- When M-09 is decided, the lead-time copy removed here can return as one consistent table.
- Removed elements are listed in the builder's `--review` output.

## What is left (OPEN)
- **our-work case-study cards** ("Delivered in 6 working days", quantities, FAI). These are case-study numbers, which are not confirmed. They need real projects from the owner, or removal of the section.
- **Competitor comparisons.** Examples: "Tighter than most marketplace defaults", "matches major marketplace competitors", "not billed as a line item like most marketplace competitors", "Most marketplace competitors restrict you ...". They do not position Microns Hub as a marketplace, but they are unverified comparative claims. Owner decision: keep or drop.
- **Process routing to partners**: waterjet/plasma, Type III anodizing, and the blog "manufacturing partners and reviewers". These do not contradict direct manufacture, but the owner should confirm them.
- **Material certificates "with every order / at no extra charge"**, CoC and PPAP statements across the service pages: to be confirmed by the owner.
- **Bundle size.** `middleware/labels/page-meta.json` (all 14 languages) ships in the main client bundle through `middleware/titles.ts`: about 70 KB raw, small once gzipped. Splitting it per language is an optimisation for later.
- **The home row body** and **blog rows in other languages** still hold old text. Neither is rendered (see `p2-seo-meta.md`).
