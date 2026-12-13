# Step p4-services: services index and service page templates

Date: 13 December 2026. Scope: work order Phase 4 items 2 and 3, and Phase 2 item 3 (body parity) for
`/{lang}/services` and `/{lang}/services/<slug>`. Mockups: `Services.dc.html`, `ServiceCNC.dc.html`.

## What changed

### One view model for both React and the Worker
- `middleware/labels/servicePageLabels.ts` is now the single source for both templates:
  - `SERVICE_LINES`: the six processes (slug, name and summary i18n keys that the header already uses).
  - New per-language label fields for all 14 languages: overview, spec cell label, "Industries we serve",
    index H1 fallback and intro, "Our manufacturing processes", the selection table (title, intro, column
    headers and the six rows "best for" and "typical materials"), "How we choose the process with you" and its
    paragraph (direct-manufacturer wording, "no middlemen"), "On this page", "All services", plus sentence-case
    `faqTitle` and `relatedTitle`. The old `faq` and `relatedServices` values stay as they were because
    `middleware/renderers/contentPage.ts` (other lane) still uses them.
  - English headings changed to sentence case: "Tolerances and specifications", "How it works", "Lead times",
    "Common uses", "Working days".
  - `serviceDetailView(slug, row, labels, t)` and `servicesIndexView(row, labels, t)` return the H1, the hero
    sentence, the spec cells, the filtered section contents and the ordered list of H2 sections.
- `src/pages/ServicePage.tsx`, `src/pages/Services.tsx` (React) and `middleware/renderers/serviceDetail.ts`,
  `middleware/renderers/servicesIndex.ts` (Worker and Vercel middleware, they share the renderers) all render
  from these functions, so the H1 and the ordered H2s are the same in the visible page and the crawler HTML in
  every language, with or without a row. Renderer signatures are unchanged, so `middleware.ts` and
  `workers/site/src/seo/handler.ts` stay in step (seo-parity test green).

### Rule 8 filter for row text: `middleware/labels/claimFilter.ts`
The live `service_pages` rows (checked by GET on 13 Dec 2026, all 14 languages, 98 rows) still contain
lead times ("prototypes in 5 working days"), reply times ("within the same working day"), certification
claims (ISO 9001, ISO 13485, AS9100, IATF, EN 10204 certificates), competitor comparisons (Xometry, Protolabs,
Hubs), example prices, "instant price" and "producing partners / supplier network" wording. The last one
contradicts the confirmed positioning (direct manufacturer, FACTS F-01/F-03).
- Both React and the Worker pass row text through the same filter: sentences with such a claim are dropped
  from the lead paragraph, FAQ answers, material notes and tolerance notes; capability and application items
  that contain one are dropped whole; FAQ items with nothing left are dropped. The FAQPage JSON-LD uses the
  filtered list. Patterns cover the words of all 14 languages.
- Not shown at all: the row `tagline` (all taglines carry lead times; the hero sentence is the header's
  process summary `mh_svc_*_desc`), `lead_times` (M-09), `process_steps` (reply-time claims) and
  `differentiators` ("Why Microns Hub": price guarantee and producer-network claims).
- This is a stopgap. The rows need a content rewrite (owner action below).

### Service page `/{lang}/services/<slug>`
Breadcrumbs, hero (row H1, one sentence, orange "Get a quote" and outline "Talk to an engineer", the workshop
hero photo in greyscale), SpecBlock (only values present in the row: processes from the capability labels,
materials from the material rows, the first two tolerance rows), sticky InPageNav, then the sections that have
content: Overview (filtered lead paragraph), Capabilities (ruled grid), Materials (SpecTable), Tolerances and
specifications (SpecTable), Applications (ruled grid plus a link to the industries page), Frequently asked
questions, Related services (only the six real service slugs; unknown slugs in `cross_links` are dropped) and
the CTA band. No lead-time section. 3D printing shows no photo (no own photo yet, M-14; the old stock picture
is not used). Canonical and hreflang now use the Worker's localized paths (`middleware/slugs.ts`
`localizedPath`) instead of `/en/...` for every language and `/de/services/<localized slug>`.

### Services index `/{lang}/services`
Breadcrumbs, H1 (row H1, label fallback) and intro, the six processes as ruled rows with workshop photos and
two cells ("best for", "typical materials"), the selection table "Which process fits your part?" (process,
best for, typical materials; no quantities or lead times because the mockup marks those ranges
"[CONFIRM RANGES]"), "How we choose the process with you", the filtered FAQ of the index row, CTA band.
The selection table comes from the label module (the old home-page row table carries lead times and
claims, so it was not copied).

### New design components (`src/design/components`, exported from `src/design/index.ts`)
SpecBlock, InPageNav (anchor links, `aria-current="location"`, IntersectionObserver, horizontal scroll on
small screens), SpecTable (+ `SpecTable.css`, which undoes the global `!important` table styles of
`src/styles/blog-content.css` inside `.mh-spec` only), LeadTimeTable (renders nothing while
`SITE_FACTS.leadTime` is null), Breadcrumbs, CapabilityGrid. `src/design/servicePhotos.ts` maps the service
hero crops. All are on `/dashboard/design`.

### Removed (unreferenced after this change)
`src/components/services/{Differentiators,FAQAccordion,LeadTimeTable,MaterialsTable,ProcessSteps}.tsx` and
`src/components/CTASection.tsx`.

### i18n
New React-only keys with 14 translations in `scripts/rebuild/i18n-fragments/p4-services.json`:
`mh_breadcrumb` and the five photo descriptions `mh_svc_photo_*`. Until the fragment is merged into
`src/locales/*/translation.json`, React shows the English default for these (alt text and the breadcrumb
landmark name only). Everything the Worker renders lives in the label module with real translations, or uses
existing keys (`mh_svc_*`, `mh_cta_*`, `mh_get_quote`, `mh_details`, `home`, `seo_services_title`).

## Checks
- `cd workers/site && npx vitest run`: 37 files, 1,581 tests pass (new `test/p4-services.test.ts`, 6 tests:
  claim filter, H1 and ordered H2s of the crawler HTML equal the view model in all 14 languages for every
  service with and without a row, translations present, index table and FAQ). No existing test changed;
  seo-parity stays green because both handlers share the renderers.
- `npm --prefix workers/site run typecheck`: clean. (workers/ops and workers/shared not touched.)
- `npx tsc -p tsconfig.app.json --noEmit | grep -c "error TS"`: 77 (baseline 77), none in touched files.
- `npx vite build`: OK.
- `npm run test:node`: 3/3. `npm run cf:smoke`: all smoke tests passed.
- Frontend helper tests not run: nothing in `src/utils` or `src/lib` changed.
- Visual: local Vite with a throwaway mock REST server fed with the live rows (not committed); screenshots of
  `/en/services`, `/en/services/cnc-machining`, `/en/services/3d-printing` at 1440 and `/de/services/sheet-metal`,
  `/en/services` at 390, plus `/dashboard/design`. In-page nav sticks to the top, the current link is marked,
  the target heading lands below the nav.

## Intentional behaviour changes (crawler HTML)
- Service pages: H2 list is now Overview, Capabilities, Materials, Tolerances and specifications, Applications,
  Frequently asked questions, Related services, Have a drawing ready? (translated). "How it works", "Lead
  times" and "Why Microns Hub" are gone; breadcrumbs come before the H1; spec cells as `<dl>`; capability and
  application items are `<h3>`. The no-row fallback now has the same structure (H1 from `mh_svc_*`, the
  summary, related services, CTA) instead of the English capability list.
- Services index: H2 list is now Our manufacturing processes, Which process fits your part?, How we choose
  the process with you, Frequently asked questions (when the filtered FAQ is not empty), Have a drawing ready?
  Process names are the header names, not the row H1s ("Why Microns Hub" removed). ItemList JSON-LD unchanged.
- `cf:parity` baselines (live captures) will differ on these routes on purpose.

## Owner actions
1. **Rewrite the `service_pages` rows** (all 14 languages, 7 slugs): remove "partner / network / producing
   partners" wording, lead times, reply times, certification claims, competitor comparisons and example
   prices, or confirm them in FACTS.md. Until then the filter hides those sentences, which shortens the
   pages (for example the index lead paragraph and two of six index FAQ items are hidden completely).
2. Row `title` and `meta_description` still promise lead times (for example "3-5 Day Lead Time") and are used
   in the page head by React and the Worker. Rewrite them with the rows (head text is not filtered).
3. M-09 lead-time table: when confirmed, set `SITE_FACTS.leadTime`; `LeadTimeTable` then renders.
4. M-14: an own 3D printing photo for the hero and the index row.
5. Confirm the selection-table guidance (best for / typical materials) or adjust it.
6. Several capability rows state a work envelope (1,000 x 500 x 350 mm, turning 450 mm); the mockup marks
   "largest part" as unconfirmed. Confirm or remove in the rows.

## Left for later
- Latest articles of the matching silo: not built, there is no silo field or query on `articles`.
- Finishes section on the service page: the rows have no finishes field; needs data (material pages, 4.4).
- Applications link to the industries page, not to anchors: the industries page has no anchors yet.
- Merge `scripts/rebuild/i18n-fragments/p4-services.json` into the locale files (lane merge step).
- The home copy still says "from one European supplier" (`mh_home_lead`): check against the
  direct-manufacturer positioning (home lane).

## Review (adversarial review step, 13 December 2026)

Checked the step against the brief, the routes, rule 8, i18n, parity, accessibility and the mockups, with the
live `service_pages` rows (98 rows, read by GET) run through the view model in all 14 languages.

### Fixed (commit "review fixes: p4-services")
1. **Lead-time and "instant quote" claims still shipped in the head.** Row `title` and `meta_description`
   ("CNC Machining Services | 3-5 Day Lead Time, EU Delivery", "Instant quote, 3–9 day EU delivery") went
   unfiltered into `<title>`, the meta description and the Service JSON-LD, in React and in the Worker.
   New `cleanTitle()` (claimFilter) drops title segments with a claim; new `serviceHeadMeta()`
   (servicePageLabels) is used by `middleware/meta.ts` (Worker and Vercel), `src/pages/ServicePage.tsx`
   and `src/pages/Services.tsx`, so both heads agree. Description falls back to the visible hero sentence /
   index intro when nothing is left. The Service JSON-LD description uses the same filtered text.
2. **Filter holes that leaked lead times in sv, da, nb and cs** (title, meta and body): genitive and compound
   forms "3–5 dagars", "5 dages", "5-dagers", "3denní" were not caught. Added the forms. Abbreviations
   before a number ("Ca. 4 Tage Aufpreis", "approx. 5 days") split a sentence and left "Ca." behind; the
   sentence splitter now keeps them together. Competitor comparisons ("than ... North American
   competitors") are now dropped too.
3. **ItemList JSON-LD of the index differed between React and the Worker** (React used row titles with
   lead-time text and non-localized `/de/services/<english slug>` URLs). Both now list the six processes
   with their visible names and the localized URLs.
4. **Finnish service URLs 404 on direct load** (`/fi/palvelut/cnc-työstö`, `/fi/palvelut/levytyöstö`):
   the browser path is percent-encoded and `TranslatedRouteMatcher` translated it back without decoding.
   Old bug, but the new canonical and hreflang point there, so it matters now. The path is decoded first.
   All 98 hreflang targets of the seven templates were loaded locally: all render their H1, none 404.
5. **InPageNav** re-subscribed its IntersectionObserver on every render (callers build a new items array);
   now keyed on the section ids. Its focus outline was clipped by the horizontal scroll container; it is
   now drawn inside the link (2px #007C7C still visible).
6. Tests added in `workers/site/test/p4-services.test.ts` (5 tests: new filter forms, abbreviation, competitor,
   title segments, head meta equal between `serviceHeadMeta` and `getMeta`). No existing test changed.

### Verified, no change needed
- Every brief item is done or listed under "Left for later" (silo articles: `articles` has no silo/category
  column, checked by GET; finishes: no field; industry anchors: none yet).
- Routes in `src/App.tsx`, `TranslatedRouteMatcher` and the Worker handler unchanged; renderer signatures
  unchanged, seo-parity green.
- H1 and ordered H2s come from one view model in React and the Worker; the visible page at
  `/en/services/cnc-machining` shows the same H2 list as the crawler test.
- i18n fragment: valid JSON, 6 keys, all 14 languages, no English left. Label module: all 14 languages
  present; the few identical values are correct words (sv "Process", es/pt/sv "Material", fr "Applications").
- Only own workshop photos; 3D printing shows a placeholder (M-14). No "supplier network" or marketplace
  wording in the new copy ("same supplier" in row text means one manufacturer, left as is).
- Visual: screenshots at 1440 and 390 of the CNC page and the index next to the mockups (local Vite with a
  throwaway mock REST server fed with the live rows, not committed). Layout, spec block, in-page nav, tables
  and ruled grids follow the mockups within the design rules (ruled lists instead of boxed cards).

### Open
- Row text still carries unconfirmed but non-time claims the filter cannot judge: work envelopes
  (1,000 × 500 × 350 mm, 4 m press brake, 20 mm laser), "Free DFM review", "10,000+ pieces, no minimum order",
  "40-60 % cheaper at quantity 500", best tolerance "H8". Owner action 1 and 6 above (row rewrite) covers them.
- The static meta description of `index.html` stays next to the Helmet one in the browser (two
  `meta[name=description]`): Phase 2 "one head source", other lane.
- Sofia Sans Condensed does not load in the local Vite dev server (all pages, not this step); built site not
  affected as far as can be seen from the bundle.
- Index row cell "Typical materials" for surface finishes lists finishes; a better label needs a new key in 14
  languages (taste, left).

### Checks after the fixes
- `cd workers/site && npx vitest run`: 37 files, 1,586 tests pass (5 new).
- `npm --prefix workers/site run typecheck`: clean.
- `npx tsc -p tsconfig.app.json --noEmit | grep -c "error TS"`: 77 (baseline), none in touched files.
- `npx vite build`: OK. `npm run test:node`: 3/3 pass.
- Frontend helper tests not run: nothing in `src/utils` or `src/lib` changed.
