# Review of step fix-pdf (offer PDF in the customer's language)

Independent review of commit 06569d4 ("fix-pdf: offer PDF in the customer's language (owner item 3)").

## What was checked

- **Owner decisions** (14 Dec 2026, "fix 1 and 2 and 3 and keep the 21 days"): `DELIVERY_WORKING_DAYS = 21` drives
  the delivery value in both PDFs and in all 14 languages (tests assert the number 21 in the printed delivery line);
  the English PDF closes with "Kind regards," (the German closing is gone from every language except German); the
  terms line is `https://www.micronshub.eu/{lang}/terms` in both PDFs; the order PDF terms link points to `/en/terms`.
- **VAT notices**: read in all 13 translations against the two English texts. Each one says what the English says
  (intra-Community supply at 0 % on condition of a valid VAT number before invoicing, net prices, contact; Greek VAT
  at the applicable rate added, amount confirmed before invoicing) and uses the national legal term
  (innergemeinschaftliche Lieferung, livraison intracommunautaire, entrega intracomunitaria, cessione
  intracomunitaria, transmissão intracomunitária, intracommunautaire levering, wewnątrzwspólnotowa dostawa towarów,
  dodání zboží do jiného členského státu, Közösségen belüli termékértékesítés, unionsintern leverans, yhteisömyynti,
  levering til andet EU-land / innenfor EU). No article numbers or rates were added that the English text does not
  have (rule 8). An export (outside the EU) notice does not exist in English, so none was invented; see "Left".
- **Language source**: the Workflow PDF uses `requestLanguage` of `customer-messages.js` (intake language, parts
  language, country, English); the dashboard PDF uses the same resolver with the same inputs that
  `rfqPdfEmailService.ts` sends for the e-mail it is attached to. Greek and unknown languages print English.
- **Fonts**: Liberation Sans Regular/Bold cover Latin Extended-A; the test checks every catalogue character plus the
  Polish, Czech, Hungarian, Nordic and Finnish letters in both fonts and round-trips them through a generated PDF.
- **Escaping**: the dashboard HTML escapes all values and catalogue texts before `innerHTML`.
- **English output**: unchanged except the closing, the terms URL, and "working with you" when neither a name nor a
  company is known (the implementer's note lists these). English column widths are unchanged (`widenForLabels`
  only widens columns whose label word does not fit).
- No SEO / redirect / Worker-vs-React parity surface is touched by this step; no D1 migration in this step.

## Fixes made (commit "review fixes: fix-pdf")

- Finnish `inquiry_date`: "TARJOUSPYYNTÖ" means "request for quotation", not its date -> "TARJOUSPYYNNÖN PVM".
- Hungarian `attn`: "Figyelmébe:" is not used on its own in an address block -> "Címzett: {name}".
- Portuguese `payment_value`: "14 dias líquidos" is a calque of "14 days net" -> "pagamento a 14 dias".

No test changed: the tests read the texts from the catalogue.

## Left (not changed here)

- **Cover e-mail vs PDF language** in the quote Workflow: the cover e-mail language comes from `quoteLanguage`
  (intake or parts language, else a 7-country table, else English), the PDF from `requestLanguage` (the e-mail
  resolver with all 14 countries). For an e-mail request with no detected language from, say, Sweden, the cover
  e-mail is English and the PDF Swedish. Aligning `quoteLanguage` with `requestLanguage` is a small follow-up.
- Customers outside the EU (Norway, Switzerland, UK) still get the intra-Community notice; an export notice needs an
  owner-approved English text and a third VAT mode (as the implementer notes).
- The dashboard PDF always prints the intra-Community notice, also for Greek customers (as before), and computes
  "valid until" from the inquiry date where the Workflow PDF uses the offer date (pre-existing).
- Native-speaker review of the legal VAT wording is still advisable.

## Test run (after the review fixes)

site 2,133 passed; ops 3,554 passed, 1 failed in the full run (`test/data-plane/storage/read-body.test.ts`, a
garbage-collection timing test unrelated to this step; it passes on its own, run twice) and 20 skipped; shared
passed; `cf:typecheck:all` clean; root `tsc -p tsconfig.app.json` 43 errors (baseline); `vite build` OK; frontend-api
passed; `test:node` 35 passed.
