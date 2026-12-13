# p5-quote-design-review

Review and fixes for step p5-quote-design (commit bf0ab01), lane "design".

## What changed

- `src/components/quote-form/validation.ts`, `MultiStepQuoteForm.tsx`: `buildSchemas(t, { skipContact })`. In the
  portal the contact fields are not shown, so step 2 validates only the delivery speed (before: a profile without a
  last name made "Continue" fail with an invisible error).
- `MultiStepQuoteForm.tsx` `showErrors`: focus moves to the first invalid field in page order (was schema order:
  the country got focus before the e-mail).
- `src/components/quote-form/countries.ts`: Norway, Iceland, Liechtenstein added (country is required; Norway is a
  site language). Stored value stays the English name.
- `steps/StepReviewSubmit.tsx`: sr-only "(opens in a new tab)" on the privacy policy link.
- `scripts/rebuild/i18n-fragments/p5-quote-design-review.json`: `mh_q_opens_new_tab` in 14 languages.
- `tests/frontend-api/quote-options.test.ts`: portal validation test.

## Checks

| Check | Result |
|---|---|
| `cd workers/site && npx vitest run` | 40 files, 1655 passed |
| frontend-api vitest | 18 files, 278 passed |
| `npx tsc -p tsconfig.app.json --noEmit \| grep -c "error TS"` | 58 (baseline 77), none in quote files |
| `npx vite build` | built |
| `npm run test:node` | 3 passed |
| Playwright 1440/390 (local, not committed) | parts, filled parts, contact, review; mockups Quote1/Quote2/Quote3/MobileQuote rendered for comparison; empty contact "Continue" now focuses e-mail; bottom sheet opens/closes at 390; no overflow; no page errors |

workers/shared and workers/ops not touched in this review.

## Owner actions

1. Countries outside the EEA (Switzerland, UK, others): add to the quote form only if you deliver there.
2. The draft (including name, e-mail, phone, address) stays in the visitor's browser (localStorage) for up to 30
   days. Consider one line in the privacy policy about it.
3. Earlier items stand: metal 3D printing (`METAL_3D_PRINTING`), lead-time table M-09, reply time F-13, company
   fallback to the person's name.

## Left

- Merge both fragments (`p5-quote-design.json`, `p5-quote-design-review.json`) into `src/locales/*/translation.json`.
- `QuoteSuccess.tsx` (Quote3 mockup) not restyled; upload still starts after the RFQ is created (no draft-request RPC).
- Visual differences to the mockup that are accepted: the stepper sits above the form instead of in a slim page
  header (site header stays, rule 1), mobile shows the full form instead of the mockup's compact row.
- Supabase rollback path still requires `company_name` (see p5-quote-design notes).
