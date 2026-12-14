# Review of step i18n-materials-infra

Date: 14 December 2026. Reviewed commit 072e8d3 (material pages per language; English, German, French, Spanish).

## Scope of this step, for the owner
Material pages now exist in 4 of 14 languages: en, de, fr, es. The other ten (it, nl, pl, pt, sv, da, fi, nb, hu,
cs) have no material text file yet; that is the planned follow-up work, one file per language. Until then those
languages behave as before: the Materials link in header and footer goes to the English pages with the translated
"(in English)" note (the note exists in all 14 languages, checked), and `/pl/materials` shows the translated
not-found page with `noindex`. Nothing half-translated is reachable.

## What was checked
1. Language completeness (de, fr, es)
   - Validator: all three files complete (keys, list lengths, placeholders, numbers equal to English, meta title
     50 to 60, meta description 130 to 155). No string equal to the English one, no placeholder, no TODO.
   - Read side by side with English: all labels and the index in the three languages; in full for 6061, 6082, 7075,
     304 (de, fr, es), titanium and PA12 (de), C45 (fr), copper and POM (es); notes, conditions, designations and
     FAQ answers of 316L, S235/S355, PEEK and brass sampled. About 60 % of the text was read line by line.
   - Terminology is that of the trade (Aufbauschneide, Kaltverfestigung, Spannungsrisskorrosion, Abnahmeprüfzeugnis
     3.1; arête rapportée, écrouissage, trempe à cœur, mis en solution, trempé et revenu; filo recrecido, cajeras,
     soldadura fuerte). Service names equal the navigation names of each language.
   - The ten languages without a file: header and footer link, note text and not-found page checked in the browser
     for pl; `mh_nav_materials` and `mh_nav_in_english` present in all 14 locale files.
2. Parity and SEO
   - Browser (built app, Chromium): `/de/materials`, `/fr/materials/peek`, `/es/materials/brass-cuzn39pb3` show the
     same H1 and the same ordered H2s as the Worker HTML; title is the Worker title; `<html lang>` follows the URL.
   - Worker HTML: one canonical (the page itself), hreflang en, de, fr, es and x-default (English), translated
     BreadcrumbList, ItemList and FAQPage. No unfilled `{placeholder}` in any of the 56 documents.
   - Links: every non-material link of the 42 German, French and Spanish documents (quote, contact, six services,
     footer links; 42 distinct URLs) answers 200 without `noindex` on the live site. Material links stay inside
     the language. Unknown slug: translated not-found page.
   - Language switcher: de to fr and fr to en keep the material page, en to es keeps the index, es to pl goes to
     the Polish home page (no 404).
   - Sitemap: 14 pages x 4 languages, each with the same hreflang set as the page.
3. Tests: full list green (numbers below).
4. Rule 8: the translations state what the English source states; no lead time, certification held, stock or
   reply-time promise was added. "Certified supply chain" and "inspection certificate 3.1" are requirements a
   customer may have, as in English.

## Findings and fixes
1. **Duplicate structured data on every material page (fixed).** `MaterialPage.tsx` and `MaterialsIndex.tsx` added
   BreadcrumbList, FAQPage and ItemList JSON-LD through React, on top of the same blocks in the Worker document.
   Measured on the live English page `/en/materials/peek`: the rendered page carries BreadcrumbList twice and
   FAQPage twice. Search engines report a duplicated FAQPage as an error. The fault predates this step (English
   pages, Phase 4.4), but this step would have spread it from 14 to 56 URLs. The React pages no longer render
   JSON-LD; the Worker stays the only source, as on every other page. A test in
   `scripts/rebuild/materials-i18n.test.mjs` keeps it that way. Goes live with the next deploy.
2. **German, titanium applications (fixed).** "Radträger, Lenker" next to bicycle parts reads as handlebars; the
   English means suspension links. Now "Fahrwerkslenker".
3. **Spanish, snap-fits (fixed, 3 places: POM and PA12).** "uniones a presión" reads as a press fit and stood next
   to "ajustes con apriete" (press fits) in the same sentence. Now "uniones de clip".

No routing, hreflang, sitemap or fallback error was found.

## Tests
- `workers/site` 1818 passed, `workers/ops` 3500 passed (19 skipped, as before), `workers/shared` 2381 passed.
- `npm run cf:typecheck:all` clean; `tsc -p tsconfig.app.json` 43 errors (the allowed baseline, none in material
  files); `vite build` succeeds, one text chunk per language.
- frontend-api 299 passed; `npm run test:node` 29 passed (one test added, see finding 1); `validate-meta` 238/238.
- ops and shared were run on the implementer's commit; the review changed nothing they import.

## Left
- Ten language files (it, nl, pl, pt, sv, da, fi, nb, hu, cs), as planned.
- Service pages in German, French and Spanish do not yet link their material rows to the new pages (row names
  come from the database per language and are matched by English patterns only).
- The Worker's crawler footer has no Materials link; the pages are reached through the sitemap, hreflang and the
  English service pages. Same as before this step.
- English source, C45: the designation row names EN ISO 683-1 (formerly EN 10083-2) while the property basis still
  cites EN 10083-2. Consistent across languages; a wording decision for the English source.
- Not reviewed line by line: about 40 % of the German, French and Spanish text (parts of 316L, S235/S355, PEEK,
  brass; French and Spanish titanium and PA12; German C45, copper, POM).

## Owner decisions
1. A native-speaking engineer should still read the German, French and Spanish pages before they are promoted;
   this review found two wording faults in roughly 60 % of the text.
2. "Edelstahl" (page names) against "Nichtrostende Stähle" (family heading) in German: both are correct; say if
   one term should be used throughout.
