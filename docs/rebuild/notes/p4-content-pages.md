# p4-content-pages — DB-driven content pages

## What changed
- **Shared view model** `middleware/labels/contentPageLabels.ts` (new). `contentPageView(slug, row, lang, t)` turns a `content_pages` row, or no row at all, into an ordered list of sections. React (`ContentPageLayout`) and the Worker (`renderContentView`) both render from it, so the H1 and the ordered H2s match in all 14 languages. This module also holds:
  - the company facts (FACTS) and the OpenStreetMap link
  - 25 Worker-side labels in 14 languages
  - the industry anchors
  - the workshop stand-in photos (stock and unrelated image URLs are swapped at render time)
  - `contentHeadMeta` (filtered title and description, used by both middleware.ts and handler.ts)
- **Rule 8 claim filter** (`middleware/labels/claimFilter.ts`) gained patterns for: one/next/same working day, office hours, percentages, "not a production facility / no production machines", supplier applications, marketplace words (all languages), CoC/AS9102 and "within a week". Ordinal sentence splitting is fixed. Sections whose heading makes a claim are dropped. FAQ answers that are shorter than 20 characters after cleaning are dropped.
- **React**:
  - `SectionRenderer`, `ContentHero`, `FaqAccordion` (native details, so the content stays in the DOM when closed) and `ContentSkeleton` (static, no pulse) were rewritten on the design system.
  - New `ContentPageLayout`. About, Contact, OurWork, Industries, Education, LegalNotice and PrivacyPolicy now use it.
  - `PortfolioGallery` was deleted (no longer used).
- **About**: a "Where your parts are made" section (direct manufacturer, Heraklion). "Who runs the company" appears only when `structured_data.organization.founder` exists. A legal-entity block (legal name, VAT, GEMI, address, phone, e-mail) with an OpenStreetMap link (no iframe, no Google). Certificates: nothing is rendered, because no documents exist.
- **Contact**:
  - The form has four fields: name, e-mail, message, and an optional file. It keeps the honeypot and posts to `/api/emails` through `fetchWithTurnstile` (gate validation and rate limits are unchanged).
  - The endpoint accepts no attachments, so the file's name and size are added as a note in the message, and the success panel asks the person to reply to the confirmation e-mail with the file attached.
  - The side panel has "Need a price?" (quote button) and Direct contact from FACTS with the OSM link.
  - No reply-time promise. Row sections are not shown. The FAQ is filtered.
- **Our work**: case cards show the fields present in the data (process, material, quantity, and tolerance when it is not numeric-only), plus a note that the cases are anonymised. Figures, descriptions and table sections are hidden while `CASE_FIGURES_CONFIRMED = false`. A workshop-photo gallery is added.
- **Industries**: a ruled anchor nav with stable ids (aerospace, automotive, medical, robotics, electronics, energy, consumer-goods, industrial-equipment, research, marine). Each industry has a "Quote a part for this industry" link.
- **Education**: the leading audience paragraphs are shown as a ruled list in the design system.
- **Worker**: `renderers/contentPage.ts`, `industries.ts` and `simplePage.ts` (all non-quote types) render from the view model.

## Crawler HTML changes made on purpose
- Breadcrumb nav before the H1; new H2 sequence (equal to React).
- The internal_links nav was removed. FAQ items are rendered as `<details>`.
- Head title and description are claim-filtered. The JSON-LD FAQ is built from the filtered view.

## Tests
- New: `workers/site/test/p4-content-pages.test.ts` (11 tests). It checks:
  - H1/H2 parity for every recorded row and for the fallback pages in 14 languages
  - no stock images
  - the claim-filter cases
  - the legal block and the OSM link
  - the contact page carries no promises
  - our-work hides figures
  - the head meta
  - label completeness
- Changed on purpose: `tests/frontend-api/components.test.tsx` no longer types into `#subject`, because that field was removed.

## Checks run
| Check | Result |
|---|---|
| cd workers/site && npx vitest run | 38 files, 1597 tests passed |
| frontend-api vitest | 17 files, 261 tests passed |
| npx tsc -p tsconfig.app.json (error count) | 77 (baseline), none in touched files |
| npx vite build | built OK |
| npm run test:node | 3 passed |
| Playwright with mock REST of the live rows, 1440 and 390 wide | about, contact, our-work, industries, education, de/kontakt: H2s equal the view, no page errors |

## i18n
New React keys: `scripts/rebuild/i18n-fragments/p4-content-pages.json` (13 keys × 14 languages). These still need to be merged into the locale files. Worker labels are in `contentPageLabels.ts`.

## Owner actions
1. Rewrite the `content_pages` rows for about, contact, our-work, industries and education in all 14 languages. The filter cannot catch claims written without numbers, such as:
   - "11 industries" and "largest markets"
   - "we absorb cost changes"
   - education discounts and sponsorship
   - NET30/60
   - "free DFM review" (also in the CTA body)
   - "ISO 2768-f" tolerances
   - FAQ text about office hours
   The about page's "Company Facts" table duplicates the legal block.
2. Confirm whether the case studies are real and whether their figures can be published. If yes, set `CASE_FIGURES_CONFIRMED`.
3. `api/emails.js`: the customer confirmation e-mail promises a reply "within 24 hours". This is unconfirmed; remove it or confirm it.
4. Certificates: decide whether there are documents to publish. Until then nothing is shown.
5. Lead-time table (M-09) is still open.

## Left
- A real attachment upload for the contact form (R2 `contact/` prefix behind the same Turnstile and rate-limit gate).
- Merge the i18n fragment into `src/locales/*/translation.json`.
- Home page industry links should point to the new `/industries#<anchor>` ids (home lane).
- The Education/legal fallback H1 (used only when no row exists) is English only.
- Breadcrumbs in `renderContentFromRow` use the canonical English slug path.

## Review
Reviewed in `p4-content-pages-review` (see docs/rebuild/notes/p4-content-pages-review.md).

**Fixed:**
- Unconfirmed tolerance promises, NET30/60 terms, discounts and sponsorship, "free DFM review", and market/volume figures were still visible on the content pages. A content-page-only filter now removes them.
- The duplicate "Company Facts" table on the about page is gone. It had a wrong legal form.
- The breadcrumb and schema URLs used the English slug on localized pages. They now use the localized slug.
- The OSM link opened a new tab without saying so. It no longer does.
- The contact confirmation e-mail promised a reply "within 24 hours". The promise is removed.

**Open:** the legal notice and privacy policy still describe a broker or supplier network, which contradicts the direct-manufacturer fact (owner action). Claims without keywords remain in the rows (owner rewrite). Contact file upload is still to do.
