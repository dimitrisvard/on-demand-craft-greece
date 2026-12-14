# Step i18n-materials-infra: material pages in every language

Date: 14 December 2026. Before this step the 13 material pages and the materials index existed in English only.
Now they are built from language files, and English, German, French and Spanish are complete. The other ten
languages need one file each (see "For translators").

## For translators: file format and rules

### What to do
1. Copy `middleware/data/materials-i18n/en.json` to `middleware/data/materials-i18n/<lang>.json`
   (`it nl pl pt sv da fi nb hu cs`). Set `"lang"` to the language code.
2. Translate every string value. Keep every key, the order, and the number of entries in every list.
   `de.json`, `fr.json` and `es.json` are finished references.
3. Run `node scripts/rebuild/materials-i18n.mjs`. It lists every problem (missing key, list of another length,
   empty string, title or description length, changed number, untranslated sentence).
4. When it says `<lang>: complete`, run `node scripts/rebuild/materials-i18n.mjs --write`. This regenerates three
   small lists (below). Do not edit them by hand. If two branches conflict in those three files, take either side
   and run `--write` again.
5. Bump `MATERIAL_PAGES_LASTMOD` in `workers/ops/src/content/sitemap-xml.ts` to today's date.
6. Tests: `npm run test:node`, and `npx vitest run` in `workers/site` and `workers/ops`.

A language file is either absent or complete. There is no half-translated state: an incomplete file fails
`npm run test:node`. A language goes live (route, navigation link, hreflang, sitemap) only by being in the
generated list.

Touch only your own `<lang>.json` plus the three generated files. Numbers, units, standards and ratings are in
`middleware/data/materials.ts`; do not change that file for a translation.

### Structure of a language file
| Path | Content |
|---|---|
| `lang` | language code, same as the file name |
| `labels` | everything shared by all pages: table headers, section headings (H2), property names, rating / corrosion / price words, designation system names, family names and intros, service names, CTA texts |
| `labels.decimalSeparator` | `"."` or `","`. Applied to the property values of the data file (2.70 becomes 2,70) |
| `labels.valueWords` | the five words that occur inside values: about, annealed, half-hard, to, or more ("about 220 (annealed) to 290 (half-hard)") |
| `labels.ctaTitle`, `labels.quoteIn` | contain `{name}`, replaced by the material's `shortName`. `labels.ratingPrintability` contains `{rating}`. Keep the placeholders |
| `index` | the materials index: `metaTitle`, `metaDescription`, `h1`, `lead`, `readingTitle`, `readingText[2]`, `ctaTitle` |
| `materials.<slug>` | one block per material, 13 slugs (the slugs are never translated) |

One material block:
| Key | Content |
|---|---|
| `name` | H1 and display name ("Stainless steel 1.4301 (304)") |
| `shortName` | the grade inside a sentence ("Need a part in {name}?"), lower case where the language wants it |
| `metaTitle` | head title, 50 to 60 characters, must end with ` | Microns Hub` |
| `metaDescription` | 130 to 155 characters |
| `lead` | intro paragraph under the H1 |
| `condition` | delivery condition / temper the values refer to |
| `designations` | only the designations that contain words, keyed by system (`astm`, `grades`, ...). Pure codes stay in the data file |
| `basis` | for each property: where the value comes from ("min., EN 10088-3, bar, annealed", "typical, T6") |
| `processingNotes[]`, `tolerances` | machining or printing notes; tolerance paragraph |
| `finishes[]` | `name` and `note` of each finish |
| `priceNote`, `applications[]` (`name`, `text`), `designNotes[]`, `faq[]` (`q`, `a`) | as named |

### Translation rules
- Natural, technically correct language of a manufacturing engineer, not word for word. Formal address
  (German "Sie", French "vous", Spanish "usted"), as in the rest of the site.
- Never translate or reformat: material grades and tempers (EN AW-6082-T6, 1.4301, 316L, S355J2, +QT, T651, R430,
  POM-C, GF30), standards (ISO 2768-m, EN 10088-3, ASTM B348, EN ISO 1461), units, trade names (Delrin), the brand.
  The point in a material number stays a point (1.4301), also in languages with a decimal comma.
- Numbers in running text use the language's decimal separator (±0,05 mm). The validator compares the set of
  numbers of every string with English (comma and point are treated alike), so do not add, drop or round numbers
  and do not write a digit as a word or the other way round. Title and description are exempt.
- No new facts (docs/rebuild/FACTS.md): no lead times, certifications, stock or availability promises ("on
  request", "in stock"), no customer names. Tolerances stay "general practice", not a promise of this shop.
  Positioning is direct manufacturer.
- `labels.serviceNames` must equal the service names of the site navigation in that language (`mh_svc_*` in
  `src/locales/<lang>/translation.json`), for example German "Blechbearbeitung", "Spritzguss".
- Terminology per field:
  - `labels.property`: the standard terms of the language for density, tensile strength (Rm), 0.2 % proof /
    yield strength (Rp0.2), elongation at break, modulus of elasticity, hardness, thermal and electrical
    conductivity. German: Dichte, Zugfestigkeit, Streckgrenze (0,2-%-Dehngrenze), Bruchdehnung, Elastizitätsmodul.
  - `labels.rating` / `corrosion` / `price`: these stand alone in a table cell after "Machinability",
    "Corrosion resistance", "Relative price"; choose the grammatical gender that fits those headers.
  - `labels.designationSystem`: ASTM, UNS, AISI, ISO 1043-1, EN 10025-2 and "Aluminum Association" stay as they
    are. "Werkstoff number" is the German material number (Werkstoffnummer, W.-Nr.).
  - `condition`, `basis`: heat-treatment terms of the language's metallurgy (German lösungsgeglüht,
    warmausgelagert, normalgeglüht, vergütet; French mis en solution, hypertrempé, trempé et revenu; Spanish
    solubilizado, normalizado, templado y revenido). "typical" and "min." are the two kinds of basis; keep them
    short and consistent across all materials.
  - `finishes`: the trade names of the processes (German Eloxieren, Harteloxieren, Glasperlstrahlen,
    Pulverbeschichtung, Brünieren, Feuerverzinken; French anodisation, microbillage, thermolaquage, galvanisation à
    chaud). "As machined" is the untreated machined surface.
  - `processingNotes`, `designNotes`: shop-floor vocabulary (chips, built-up edge, work hardening, chatter,
    heat-affected zone, galling, pitting, stress corrosion cracking).
  - `faq.q`: a question a buyer or designer would type; `faq.a` answers it in the first sentence.
  - `metaTitle`: material name first, then one or two words ("properties", "machining"). `metaDescription`: the
    main keywords of the page (grade, standard, what data, which processes), no call to action needed.

### The three generated files (`--write`)
- `middleware/data/materialLanguages.ts`: `MATERIAL_LANGUAGES`, read by the router, the header and the footer.
- `middleware/data/materials-i18n/index.ts`: the registry the Worker renderer imports.
- `workers/ops/src/content/sitemap-xml.ts`: the line `MATERIAL_SITEMAP_LANGUAGES` (the ops Worker keeps a copy).

## What was found
- All material text, numbers and labels were in two TypeScript modules in English
  (`middleware/data/materials.ts`, `middleware/labels/materialLabels.ts`). Values mixed numbers and words
  ("about 220 (annealed) to 290 (half-hard)"), ratings were English words used as data.
- Routes, renderer, hreflang, sitemap (`ENGLISH_ONLY_PAGES`) and the navigation link were hard-wired to `/en`.
- The sitemap regression guard counted the material URLs as if they were static pages. With 14 URLs that was
  harmless; with 14 languages (196 URLs) a real drop of about 200 articles would have passed unnoticed.

## What was changed
- **URLs:** `/{lang}/materials` and `/{lang}/materials/<slug>`. The segment `materials` and the English material
  slugs are the same in every language. Chosen on purpose: a translated segment would need new entries in the
  slug tables of three code bases (middleware, React slug translator, ops sitemap) and redirects later; the fixed
  segment is stable and cannot collide with a content-page slug.
- **Data split:** `middleware/data/materials.ts` now holds only language-neutral data (slug, family, pure-code
  designations, property id / value / unit, rating ids, price level id, processes). Words inside values are
  placeholders (`{about} 150`). Everything else is in `middleware/data/materials-i18n/<lang>.json`
  (`types.ts` describes the shape). No number changed; the English pages render the same text as before.
- **View model** (`middleware/labels/materialLabels.ts`): `materialsIndexView(lang, text)` and
  `materialView(slug, lang, text)` take the language and its text, return translated H1, H2s, table cells, crumbs,
  canonical path and the hreflang alternates. `localizeValue` applies the value words and the decimal separator.
- **Worker renderer** (`middleware/renderers/materials.ts`, used by `middleware.ts` and
  `workers/site/src/seo/handler.ts`): renders the language of the URL; links (quote, contact, services, other
  materials, footer) go to that language; BreadcrumbList, ItemList and FAQPage JSON-LD are in that language;
  canonical is the page itself; hreflang lists `materialLanguages()` plus `x-default` (English).
- **Routing:** `middleware/slugs.ts` resolves the material routes for `materialLanguages()` only;
  `localizedPath(lang, 'materials-index' | 'material-detail')` returns the language's path, or the English one
  for a language without material pages. Other languages behave exactly as before (`/pl/materials` falls
  through to the content-page arm and finds nothing; `/pl/materials/x` is no route).
- **React:** routes `/:lang/materials` and `/:lang/materials/:slug` (`src/App.tsx`). The pages load one language
  file as its own chunk (`src/lib/materialsText.ts`, `import.meta.glob`), so no visitor downloads other
  languages. A language without material pages, or an unknown slug, shows the 404 page. `TranslatedRouteMatcher`
  needed no change (the explicit routes win).
- **Header and footer:** the Materials link goes to `/{lang}/materials` when the language has material pages and
  drops the "(in English)" note and `hreflang="en"`; otherwise it still goes to `/en/materials` with the note.
  Only the link target and the condition changed in `SiteHeader.tsx` / `SiteFooter.tsx`, no styling.
- **Language switcher** (`LanguageContext`): on a material page, switching to a language with material pages
  keeps the page (`/de/materials/peek` to `/fr/materials/peek`); switching to one without goes to its home page.
- **Sitemap** (`workers/ops/src/content/sitemap-xml.ts`): `ENGLISH_ONLY_PAGES` is replaced by `MATERIAL_PAGES` x
  `MATERIAL_SITEMAP_LANGUAGES` (`materialEntries`), each entry with hreflang among those languages plus
  x-default. Now 14 pages x 4 languages = 56 URLs (was 14). `SitemapBuild.materialUrls` is new, and the regression
  guard in `workers/ops/src/workflows/sitemap.ts` leaves the material URLs out, like the blog category pages.
- **Translations:** `en.json` (source, extracted from the old modules), `de.json`, `fr.json`, `es.json`: all 13
  materials and the index, written for this step, validated (meta lengths, numbers equal to English).
- **Validator:** `scripts/rebuild/materials-i18n.mjs` (+ `materials-i18n.test.mjs`, part of `npm run test:node`).
- No new i18n keys in `src/locales` (so no fragment file); `mh_nav_materials` and `mh_nav_in_english` exist.

## Tests changed on purpose
- `workers/site/test/p4-materials.test.ts`: rewritten for all material languages (routing, both handlers
  byte-equal for 56 URLs, canonical, hreflang list, translated breadcrumb, H1/H2 parity per language, FAQ JSON-LD,
  no unfilled placeholder, data against the English file, generated lists agree, other languages unchanged).
- `workers/ops/test/p5/content/sitemap-xml.test.ts`, `sitemap-workflow.test.ts`, `helpers.ts`,
  `test/data-plane/functions/content.test.ts`: `englishOnly` became `materialPages`, counts use
  `MATERIAL_URL_COUNT`; new assertions for one URL per language and page, the hreflang set and `materialEntries`
  with an explicit language list. The regression-guard expectations no longer include the material URLs
  (behaviour change described above).

## Left / not done
- Ten languages: it, nl, pl, pt, sv, da, fi, nb, hu, cs (one JSON file each, then `--write`). Until then their
  Materials link goes to the English pages with the "(in English)" note.
- Links from the service pages' materials tables to the material pages are still English only: the row names come
  from the database in each language and are matched by English patterns (`materialHrefForRowName`).
- `api/sitemap.js` (Vercel fallback sitemap) still lists no material pages, as before.
- Not verified on production: nothing was deployed. The sitemap gains 42 URLs at the next ops deploy and run.

## Owner decisions
1. The German, French and Spanish material texts are engineering translations by the agent, not reviewed by a
   native-speaking engineer. A review by someone who knows the shop vocabulary is advisable before promotion.
2. German uses "Edelstahl" in page names (common search term) and "Nichtrostende Stähle" as the family name
   (correct norm term). Say if one term should be used throughout.
