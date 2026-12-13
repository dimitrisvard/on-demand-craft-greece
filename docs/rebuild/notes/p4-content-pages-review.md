# p4-content-pages — review

Adversarial review of commit c15b9bc ("p4-content-pages"), with the fixes in "review fixes: p4-content-pages".

## What changed
- **More claims filtered on content pages** (`middleware/labels/contentPageLabels.ts`): `CONTENT_CLAIM_RES` and `stripContentClaims` apply to the marketing content pages only (about, contact, our work, industries, education). The shared `claimFilter` used by the service pages is unchanged. Sentences, FAQ items, list items, table rows and section titles are now dropped when they contain any of these:
  - tolerances given as promises (ISO 2768 classes, ± values)
  - NET30/60 or 30/60 payment terms
  - discounts, special prices or sponsorship (all 14 languages)
  - a "free DFM review"
  - market or volume figures ("11 industries", "more than 20 countries", "largest markets", "highest-volume")
  
  The same filter now applies to the head title and description. Because both renderers read the same view, H1/H2 parity holds. Effect on the recorded rows:
  - Education loses the "Educational Pricing & Terms" table.
  - The ISO 2768 / ± sentences are removed from the industry paragraphs.
  - Payment-term and discount sentences are removed from the FAQ answers.
- **About**: the row's "Company Facts" table is no longer shown. It repeated the confirmed legal block and called the Ε.Ε. a "Sole Proprietorship". The legal block built from FACTS is now the only source for these details.
- **Breadcrumb / JSON-LD path** (`middleware/renderers/contentPage.ts`): `renderContentFromRow` now builds the path from `localizedContentSlug` (for example `/de/branchen`). Before, it used the English slug (`/de/industries`). This fixes the BreadcrumbList item and the ContentPage schema URL.
- **OpenStreetMap link** (`SectionRenderer.tsx`): it no longer opens in a new tab. Before, it opened one without telling the user.
- **Contact confirmation e-mail** (`api/emails.js`): the customer confirmation said "within 24 hours" (unconfirmed, FACTS F-13). It now says "we answer by e-mail" and asks the customer to reply with the file attached. That is the follow-up the contact form's file field already tells people to use. The submission path, validation, Turnstile and rate limits are unchanged.
- **Tests**: 4 new tests in `workers/site/test/p4-content-pages.test.ts`:
  - the new patterns, positive and negative
  - all recorded marketing rows, head included, are free of these claims
  - the about page has exactly one company block
  - the breadcrumb JSON-LD uses the localized URL

## Checks
| Check | Result |
|---|---|
| cd workers/site && npx vitest run | 38 files, 1601 tests passed |
| frontend-api vitest | 17 files, 261 passed |
| tsc -p tsconfig.app.json error count | 77 (baseline), none in touched files |
| npx vite build | OK |
| npm run test:node | 3 passed |
| Playwright with the recorded rows mocked, 1440 and 390 wide: /en/about, contact, our-work, industries, education | visible H1/H2 equal the view model (and the Worker), no page errors; screenshots compared with About/Contact/OurWork/Industries mockups |

## Owner actions
1. **Legal notice and privacy policy contradict the confirmed positioning.** These pages are shown exactly as written, by design. The legal notice says: "intermediation service ... produced by qualified third-party manufacturing partners ... The operator itself does not operate industrial machinery and does not produce parts directly", and "manufacturing brokerage services". The privacy policy §5 talks about "Manufacturing partners in our supplier network". Both the legal form ("Sole Proprietorship (Greek: Ε.Ε.)") and these sentences need the owner or an accountant to rewrite them.
2. Statements in the about/education rows that the filter cannot catch, because they contain no number or keyword:
   - "Realistic lead times: we commit to lead times we can hit"
   - "If our cost changes, we absorb it"
   - "European data residency, stored in EU data centers" (the privacy policy itself describes transfers to the US)
   - "Most customer projects are covered by NDAs"
   - "share 2–3 sanitized case studies"
   - "every process ... and lead time shown is a standard offering"
   - "Every quote is owned by a mechanical engineer" (a team claim)
   
   Confirm each one, or rewrite the rows.
3. The RFQ confirmation e-mail in `api/emails.js` still says "a formal response from us within the next 24 hours". This belongs to the quote lane and was left for it.
4. The earlier items from p4-content-pages.md still stand: case figures (`CASE_FIGURES_CONFIRMED`), certificates, and lead-time table M-09.

## Left
- Industries: each anchor shows the row's paragraphs. These already name typical parts and materials. A separate "documents" field per industry is not possible without inventing facts or new row data.
- Real file upload on the contact form (R2 `contact/` prefix behind the same gate). Until then the file follows by e-mail reply.
- In the local screenshots the display headings render in a fallback font because the Sofia Sans Condensed webfont did not load. This affects the whole design system, not this step.
- The blog index still passes raw `content_pages` sections to `SectionRenderer` without the claim filter. This belongs to the blog lane.
