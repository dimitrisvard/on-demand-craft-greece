# Step fix-pdf: the offer PDF in the customer's language (owner item 3, 14 Dec 2026)

Owner decision (verbatim): "fix 1 and 2 and 3 and keep the 21 days". For item 3 that means: translate the offer PDF
into the customer's language, keep "21 working days" (translated), translate the VAT notices faithfully, remove the
German closing from the English PDF, and point the terms link to `https://www.micronshub.eu/{lang}/terms`.

## The two offer PDFs

| PDF | Where | Who gets it |
|---|---|---|
| Quote Workflow offer | `workers/ops/src/pdf/quote-pdf.ts` (pdf-lib, Liberation Sans subsets) | attached to the quote cover e-mail of the quote Workflow |
| Dashboard offer | `src/utils/offerPdfHtml.ts` (moved out of `src/pages/RfqDetails.tsx` `generateRFQPDF`; html2canvas + jsPDF) | attached by `api/emails.js` action `rfq-pdf` when staff mark a request "sent" |

Both now print every static text from one catalogue in the customer's language. The dashboard screens around them
stay English (owner): only the document that goes to the customer is translated.

## What changed

- **Catalogue** `workers/shared/src/mail/quote-pdf-messages.ts` (next to the e-mail catalogue): 63 texts × 14
  languages (title, meta box, BILL TO / SUPPLIED BY, greeting, intro, table heads, "on request", notes, totals, VAT
  rows, pricing note, condition heads and values, both VAT notices, closing sentence, closing formula, signature
  title, footer notes, terms line, footer band heads, seller labels such as Tel./VAT ID and the role, country name,
  minimum-order surcharge). English fallback per key. Helpers `quotePdfText`, `quotePdfConditions`,
  `quotePdfTermsUrl`, `quotePdfLanguage`, `quotePdfRequestLanguage`.
  - Delivery: `DELIVERY_WORKING_DAYS = 21`, rendered as "21 working days", "21 Arbeitstage", "21 jours ouvrés",
    "21 pracovních dní" ... (the number is kept in every language).
  - VAT notices: faithful translations of the two English texts (intra-Community supply at 0 % conditional on a
    valid VAT number; Greek VAT at the applicable rate added, amount confirmed before invoicing), with the national
    legal term (innergemeinschaftliche Lieferung, livraison intracommunautaire, entrega intracomunitaria, cessione
    intracomunitaria, transmissão intracomunitária, intracommunautaire levering, wewnątrzwspólnotowa dostawa
    towarów, dodání zboží do jiného členského státu, Közösségen belüli termékértékesítés, unionsintern leverans,
    yhteisömyynti, levering til andet EU-land / innenfor EU). The English text does not cite Article 138/196 of
    Directive 2006/112/EC, so the translations do not either.
  - Closing: "Kind regards," in English (was the German "Mit freundlichen Grüßen,"), "Mit freundlichen Grüßen" in
    German, "Cordialement,", "Atentamente,", "Z poważaniem", "S pozdravem", "Tisztelettel:" ... in the others.
  - Terms: `https://www.micronshub.eu/{lang}/terms` (was `https://microns-hub.com/terms`).
- **Language source**: the customer e-mails' resolver (`requestLanguage` of `customer-messages.js`): Workflow PDF =
  intake language (e-mail requests) → `parts_details[].original_values.language` → country → English
  (`workers/ops/src/workflows/quote.ts` `renderStore`); dashboard PDF = stored request language → request country →
  customer country → English, the same inputs `rfqPdfEmailService.ts` sends for the e-mail it is attached to.
  Greek (`el`) and other non-site languages print English.
- **Worker PDF** (`quote-pdf.ts`): new input `language`; `pdfLines(pricing, language)` names the surcharge line in
  the language; header seller lines, SUPPLIED BY and the footer band are translated (company name, street, bank,
  IBAN, SWIFT/BIC and GEMI are not). `layout.ts`: `createDocument({ footer })` takes the footer columns (default
  unchanged English for the production traveller). Header columns widen when a translated label word would not fit
  (MENGE, MNOŽSTVÍ, EINZELPREIS, YKSIKKÖHINTA ...); DESCRIPTION gives the room back. English widths are unchanged.
  `DEFAULT_CONDITIONS` stays English for the cover e-mail prompt (the model writes in the customer's language).
  `TERMS_URL` and `DEFAULT_FOOTER_NOTES` exports were removed (no other user).
- **Since 28 December 2026** the offer PDF is made on the server (`workers/ops/src/pdf/quote-pdf.ts`, data from `src/utils/offerPdf.ts`); `offerPdfHtml.ts`, html2canvas and jsPDF are gone.
- **Dashboard PDF**: template moved to `src/utils/offerPdfHtml.ts` (testable), every text from the catalogue, every
  value HTML-escaped (customer names, part names, descriptions and notes went into `innerHTML` unescaped before). It
  now also prints the footer notes and the terms line (the old template built them but never printed them).
- `src/pages/OrderDetailsPage.tsx` (order PDF, dashboard, English): terms link `microns-hub.com/terms` →
  `https://www.micronshub.eu/en/terms`.

## Fonts

The Worker PDF embeds Liberation Sans Regular/Bold 2.1.5 (already in `workers/ops/src/pdf/assets`); it covers Latin
Extended-A, so Sofia Sans was not needed. A test checks with fontkit that both fonts have a glyph for every character
of the 14 catalogues plus ł ś ź ż ć ń ą ę, ř ě ů š č ž ď ť ň, ő ű, å ø æ, ä ö (and capitals), and a generated PDF with
Polish, Czech, Hungarian, Nordic and Finnish words gives the same text back through its ToUnicode maps. The dashboard
PDF is a browser screenshot (html2canvas), so the browser's fonts draw it.

## English PDF bytes

No pinned hash exists in the tests (determinism is "same input, same bytes"). Compared with the previous version
(`npm run pdf:samples` before and after, text extracted with pdftotext), the English PDF differs only in:
- the closing line: "Mit freundlichen Grüßen," → "Kind regards,";
- the terms line: "Terms: https://microns-hub.com/terms" → "Terms: https://www.micronshub.eu/en/terms";
- when neither a contact name nor a company is known: "We look forward to working with Sir/Madam ..." → "... with
  you ...".
Everything else (labels, widths, layout) is the same.

## Tests

- New `workers/shared/test/mail/quote-pdf-messages.test.ts`: 14 languages, every key with the English placeholders
  and its own wording (allowed equal: Incoterms; fr DATE/DESCRIPTION; pl VAT), 21 in every delivery text, terms URL
  per language, the e-mails' language resolution, fallback to English.
- New `workers/ops/test/pdf/quote-pdf-i18n.test.ts`: each language renders with both VAT notices, text extracted
  from the PDF (new helper `test/helpers/pdf-text.ts`): title, "21" in the delivery line, terms link, greeting and
  closing in the language, no cut ("…") or missing glyph, no English static label or English word left (brand,
  address, units, Incoterms aside), deterministic per language; English has "Kind regards," and no German; unknown
  and regional language codes; glyph coverage.
- `workers/ops/test/quote/workflow.test.ts`: two new tests (country DE gives the German offer; the stored request
  language `fr` wins over the country). No existing test changed.
- New `tests/frontend-api/offer-pdf-html.test.ts`: the dashboard offer HTML in 14 languages, English closing and
  terms, escaping, language choice, stored footer notes.

All required suites pass: site 2,133; ops 3,555 (20 skipped); shared 2,521; frontend 326; node 35;
`cf:typecheck:all` clean; root tsc 43 errors (baseline, none in changed files); `vite build` OK.

## What is left

- **VAT for customers outside the EU** (Norway, Switzerland, UK ...): pricing has only two modes
  (`intra_community_notice`, `to_be_confirmed` for Greece), so a Norwegian customer gets the intra-Community notice
  (now in Norwegian). An export notice (zero-rated export outside the EU) needs an owner-approved English text and a
  third VAT mode in `workers/ops/src/pricing/calc.ts`.
- The dashboard PDF always prints the intra-Community notice, also for customers in Greece (as before); the Workflow
  PDF prints the Greek VAT notice for them.
- Native-speaker review of the catalogue (legal VAT wording in particular) is advisable before the PDFs go to many
  customers.
- Customer data stays as stored: part names ("Part 1 RFQ-…"), and the process/material lines of descriptions are
  English data from the quote form.
- `scripts/generate_offer_pdf.py` (and the `microns-quote-pdf` skill template) still carry "Mit freundlichen Grüßen"
  and English only; they are manual tools, not used by the site.
- The order PDF of `OrderDetailsPage.tsx` stays English (dashboard document); only its terms link was corrected.
