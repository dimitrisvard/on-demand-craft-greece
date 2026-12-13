# Step p4-materials: material pages (English only)

Date: 13 December 2026. Scope: work order Phase 4 item 4. Mockup: `Material.dc.html`.

## What changed

### Data and view model (shared by React and the Worker)
- `middleware/data/materialSlugs.ts`: the 13 slugs (the brief lists 13 grades), path helpers and
  `materialHrefForRowName()` for the service-page links. The router imports only this small file.
- `middleware/data/materials.ts`: typed reference data for EN AW-6061-T6, 6082-T6, 7075-T6, 1.4301 (304),
  1.4404 (316L), S235/S355, C45, Ti-6Al-4V grade 5, CuZn39Pb3 (CW614N), Cu-ETP (CW004A), POM, PEEK and PA12 (SLS).
  Each entry has designations (EN, Werkstoff, ASTM, UNS, ISO 1043 where they apply), a property table where every
  value names its basis (a minimum from a named standard such as EN 10088-3, EN 10025-2, EN 10083-2, ASTM B348,
  EN 12164 or EN 755-2, or a typical value for the stated condition), machinability or printability notes,
  tolerances phrased as general practice, finishes, a price level relative to 6061 (in words), processes (only ones
  the live service pages already list for that material), 3 applications, design notes and 3 FAQs. Also included
  per material: head title (50 to 60 characters) and description (130 to 155).
- `middleware/labels/materialLabels.ts`: English labels (a per-language table, en only for now),
  `materialsIndexView()` and `materialView(slug)`. These return the H1, the ordered sections (H2s), spec cells,
  the comparison with grades of the same family (left out when the family has only one grade), links to the other
  materials, crumbs and the canonical path.

### Routes
- `middleware/types.ts`: new page types `materials-index` and `material-detail`, plus `materialSlug`.
- `middleware/slugs.ts`: `/en/materials` and `/en/materials/<known slug>` resolve. An unknown slug, or a third
  segment, returns null. Other languages are unchanged: `/de/materials` still goes to the content-page arm, which
  finds no row, and `/de/materials/x` is null.
- `middleware/renderers/materials.ts` (`renderMaterialRoute`): crawler HTML, meta, canonical, hreflang (en and
  x-default only), JSON-LD (BreadcrumbList, plus FAQPage on detail pages and ItemList on the index). The same new
  case is in `middleware.ts` and `workers/site/src/seo/handler.ts`. There is no Supabase call, and an unknown slug
  falls back to `undefined` / `softNotFound`.
- React: `src/pages/MaterialsIndex.tsx` (the explorer: family section, then a table of grades with designation,
  density, tensile strength, maximum temperature and machinability, each linking to its page) and
  `src/pages/MaterialPage.tsx`: hero, spec block, sticky in-page nav, property and designation tables, processing
  and tolerances, finishes, applications, design notes, comparison, FAQ, other materials, CTA band. Unknown slug
  shows `NotFound`. The routes are explicit in `src/App.tsx` (`/en/materials`, `/en/materials/:slug`). There is no
  route for other languages.
- Sitemap: `workers/ops/src/content/sitemap-xml.ts` adds `ENGLISH_ONLY_PAGES` (the index and the 13 pages) after
  the 252 static entries, with hreflang en and x-default only. `englishOnly: false` gives the old v19 bytes.

### Navigation
- `src/design/nav.ts` `MATERIALS_NAV`. The header has a top-level "Materials" link (desktop menu and drawer), and
  the footer adds it as the first entry of the Resources column. The link always goes to `/en/materials`. From
  another language it carries `hrefLang="en"` and a visually hidden "(in English)".

### Service pages (item 4)
- The material names in the service pages' materials tables link to a material page (POM, PEEK, PA12 Nylon) or to a
  family section of the index (Aluminum, Stainless steel, Carbon/Mild steel, Titanium, Brass, Copper). This
  applies to English only and is the same in React (`ServicePage.tsx`) and the Worker (`serviceDetail.ts`). Rows
  that list several grades link to the family, not to a single grade. The index jumps to `#family` after the
  lazy load.

### i18n
- `scripts/rebuild/i18n-fragments/p4-materials.json`: `mh_nav_materials` and `mh_nav_in_english` in all 14
  languages. The page content is English and lives in the label and data modules (no reviewed translations, by
  design).

## Tests changed on purpose (behaviour change: sitemap has 14 more URLs)
- `workers/ops/test/p5/content/sitemap-xml.test.ts`: the oracle byte comparisons now pass `englishOnly: false`. A
  new test checks the default output: the v19 bytes plus the material entries, with no other language and two
  hreflang links.
- `workers/ops/test/p5/content/sitemap-workflow.test.ts` and `test/data-plane/functions/content.test.ts`: the
  expected XML and counts include the material entries (helper `withEnglishOnlyPages` in `helpers.ts`). The S4
  compare check now counts 266 lastmod-only entries (252 + 14).
- New: `workers/site/test/p4-materials.test.ts` (50 tests). It covers:
  - routing
  - middleware.ts and the Worker giving byte-equal documents for all 14 URLs, with no REST call
  - canonical, hreflang (en and x-default only), BreadcrumbList, and title and description lengths
  - unknown slugs and other languages giving no document
  - H1 and ordered H2s equal to the view model
  - data sanity (units, basis, positive numbers, 3 applications and 3 FAQs, processes valid, sitemap copy equals
    the router list)
  - physical sanity checks
  - rule-8 wording
  - service-page links

## Checks
| Check | Result |
|---|---|
| `cd workers/site && npx vitest run` | 39 files, 1,651 tests pass |
| `npm --prefix workers/site run typecheck` | clean |
| `cd workers/ops && npx vitest run` | 178 files pass (2 skipped), 3,497 tests |
| `npm run cf:typecheck:all` | clean |
| `npx tsc -p tsconfig.app.json --noEmit \| grep -c "error TS"` | 77 (baseline), none in touched files |
| `npx vite build` | OK |
| `npm run test:node` | 3/3 |
| frontend-api vitest | not run (nothing in `src/utils` or `src/lib` changed) |

Visual check (local Vite with Playwright) at 1440 and 390 px:
- `/en/materials`, `/en/materials/aluminium-6061` and `/en/materials/pa12-nylon` render. The visible H2 list
  equals the crawler HTML, and there are no page errors.
- `/en/materials/nope` shows the 404 page.
- `/de` shows "Materials (in English)" linking to `/en/materials`.
- `/de/materials` shows nothing, as before.

## Owner actions
1. Review the material data, especially the values marked "typical", and the price levels. The price levels
   compare material and machining cost against 6061 in words only.
2. The processes per material are taken from the live service-page rows. Confirm that they are right for your
   shop: for example 6061 sheet, POM injection moulding, PA12 SLS.
3. Decide whether material pages should get translations later. Today they are English only on purpose.

## Left for later
- The language switcher on `/en/materials` offers the other languages, and those lead to the 404 page. It should
  stay on English or hide the other languages for English-only pages. That needs a change in
  `LanguageSwitcher`/`SEOMeta`, which other pages share, so it was not done here.
- "Parts in this material" photo strip from the mockup: not built. No photo-to-material mapping is confirmed in
  `src/design/photos.ts`.
- The mockup's 39-material catalogue and finish pages are not built. The mockup marks that list as an example.
- `api/sitemap.js` (the Vercel fallback sitemap) does not list the material pages. Only the ops generator does,
  as briefed.
- Merge `p4-materials.json` into the locale files (lane merge step).
