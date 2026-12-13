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
