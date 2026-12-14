# Step i18n-emails: customer e-mails and documents in the customer's language

## What was found (before this step every customer e-mail was English only)

| E-mail a customer receives | Sent by | Live? | Language source now |
|---|---|---|---|
| Request confirmation after the quote form | `workers/ops/src/data-plane/rfq-notify.ts` (`customerMail`) | yes | `p_payload.language` (the form already sent the page language; the hook read it but only printed it in the staff alert) |
| Contact-form auto-reply | `api/emails.js` action `email` (and `contact`), run by the site Worker through `workers/site/src/api/emails.ts` | **yes** (api/emails.js is not rollback-only: the site Worker runs it for `/api/emails`) | new body field `language` from `ContactForm.tsx` |
| Quote sent from the dashboard (RfqDetails "mark as sent", client-made offer PDF attached) | `api/emails.js` action `rfq-pdf` | yes (staff action) | stored request language, else the request's country, else English |
| Legacy confirmation (`rfq` action; `email` action with `rfqNumber` + `companyName`) | `api/emails.js` | no caller in `src/` any more, but the gate still allows it | body field `language`, else English |
| Password reset | `workers/ops/src/data-plane/auth/mail.ts` (`recoveryMail`) | yes | `?lang=` in the redirect (page language at the time of the request), else `raw_user_meta_data.language` |
| "Confirm your address to see earlier requests" (sign-up with a known address) | `auth/mail.ts` (`linkMail`) | yes | `data.language` given at sign-up (stored in `raw_user_meta_data`) |
| Quote cover e-mail and two follow-ups of the quote Workflow | `workers/ops/src/workflows/quote.ts` (written by the model in the requested language) | behind flags | intake language, **now also the language stored with web requests**, else country, else English |

Not customer e-mails (stay English): the admin alert and Telegram message of rfq-notify, the staff alerts in
`api/emails.js`, `api/notifications.js` (partner and production status, staff), the post-order hand-off mail (to
production), the ops digest, the dashboard inbox `send-user-email` (staff-written text).

There is **no** customer e-mail today for: quote accepted, order created or confirmed, order status updates,
sign-up confirmation. The sign-up toast says "Please check your e-mail to verify your account", but sign-up is
auto-confirmed and no mail is sent (see "Owner decisions").

Reply-time promises found and removed from customer mails (rule 8, F-13): "You can expect a formal response from us
within the next 24 hours" (`rfq`) and "You'll receive our competitive offer within 24-48 hours" (`rfq-pdf`). The
`rfq-pdf` mail also wrongly said "Please find attached a copy of your quote request" while it carries the offer; it
now says the quotation is attached.

## Where the request's language is stored

`rfqs` has no language column and no JSON metadata column; `customers` and `customer_profiles` have no preference
column. No schema change was made. Chosen:

- **Requests:** the quote form now writes the page language into every part's `original_values.language` inside
  `parts_details` (an existing JSON column the RPC stores as sent). `languageOfParts()` reads it. Requests made before
  this step have none and fall back to the country, then English.
- **Accounts:** `raw_user_meta_data.language` (existing JSON column; sign-up now sends `data.language`).
- **Password reset:** the redirect `…/reset-password?lang=xx` (the redirect check keeps the query).

A real `rfqs.language` column would be cleaner; it needs the PHASE7_SPEC §4.3 schema flow (owner decision below).

## What was changed

- `workers/shared/src/mail/customer-messages.js` (+ `.d.ts`): the catalogue. Six groups (common, rfq_received,
  contact_reply, quote_sent, password_reset, account_link), 14 languages, English fallback per key; helpers
  `customerLanguage`, `customerText`, `greeting`, `languageOfParts`, `languageOfCountry`, `requestLanguage`. Plain
  JavaScript so that `api/emails.js` (plain JS on the Worker and on the Vercel rollback) imports the same file.
- `rfq-notify.ts`: confirmation in the page language (subject, greeting, parts lines "quantity"/"files", next steps).
  Admin alert unchanged (English).
- `auth/mail.ts`, `recovery.ts`, `signup.ts`: reset and link mails in the customer's language; `<html lang>` set.
- `api/emails.js`: customer parts of `contact`, `email`, `rfq`, `rfq-pdf` from the catalogue; staff alerts unchanged.
  `rfq-pdf` values are now HTML-escaped (that staff action is not escaped by the site gate).
- `quote.ts`: the cover e-mail language also uses the language stored with web requests.
- Frontend: `MultiStepQuoteForm.tsx` (stores `language` per part), `ContactForm.tsx` (sends `language`),
  `AuthContext.tsx` (sign-up `data.language`, reset redirect `?lang=`), `rfqPdfEmailService.ts` (sends the stored
  language and the country).
- No new UI strings, so no i18n fragment file for this step.

Tests:
- New `workers/shared/test/mail/customer-messages.test.ts`: every language has every key with the same placeholders,
  every group renders in every language with no English words left (brand, units and filled values excluded),
  unknown languages fall back to English, language/country/parts resolution.
- `workers/ops/test/data-plane/rfq-notify.test.ts`: **changed on purpose**: the existing test sends `language: 'de'`
  and expected the English confirmation; it now expects German, plus a test over all 14 languages and the fallback.
- `workers/ops/test/data-plane/auth/recovery.test.ts`, `signup.test.ts`: new language tests.
- `workers/site/test/emails-local.test.ts`: German contact auto-reply, English fallback, rfq-pdf by stored language
  and by country.
- `tests/frontend-api/reset-password.test.tsx`: **changed on purpose**: the redirect now carries `?lang=`.

## Offer PDFs (inventory only: not a contained change)

1. **Quote Workflow PDF** `workers/ops/src/pdf/quote-pdf.ts` (pdf-lib, Liberation Sans, so all 14 languages render):
   English only. Static labels: OFFER, "Quotation for manufactured parts", OFFER NO., DATE, INQUIRY DATE, VALID UNTIL,
   BILL TO, SUPPLIED BY, Attn, Tel, "Dear …", the intro sentence, table heads (#, PART, DESCRIPTION, FILES, QTY,
   UNIT PRICE, TOTAL), "on request", "Note (n)", Subtotal, Shipping Cost, VAT rows, TOTAL (EUR, net), pricing note,
   condition heads (DELIVERY TIME, INCOTERMS, PAYMENT TERMS, OFFER VALIDITY), condition values ("21 working days",
   "14 days net", "14 days"), the two VAT notices (legal wording), closing sentence, footer notes and "Terms:", plus
   the minimum-order surcharge line. Not translated here: the VAT notices are legal text the owner should approve per
   language, and the PDF bytes are pinned by determinism tests. Bugs seen: the English PDF closes with the German
   "Mit freundlichen Grüßen,"; `DEFAULT_CONDITIONS.delivery_time = '21 working days'` is a lead-time claim not in
   FACTS.md (rule 8); `TERMS_URL` points to `microns-hub.com/terms`, not micronshub.eu.
2. **Dashboard PDF** `src/pages/RfqDetails.tsx` `generateRFQPDF` (html2canvas + jsPDF, attached by the `rfq-pdf`
   mail): the same template and labels, English only, built in the browser. Translating it means passing the request
   language into that ~350-line function; left for a dashboard step.

## What is left

- Part names stored by the RPC ("Part 1 RFQ-…-1") and the process/material labels the form stores
  (`processLabel: 'CNC Milling'`, material labels) are English data and appear in the confirmation's part lines.
- Translating both offer PDFs (see above).
- The quote Workflow's `quoteLanguage` country table also maps Greek (`el`), which is not a site language; the model
  writes Greek then, while catalogue mails fall back to English.
- The Supabase rollback: Supabase's redirect allow-list may not accept `/reset-password?lang=xx`; on rollback the
  reset link would then go to the Site URL. Add `https://www.micronshub.eu/reset-password*` there if rollback is used.

## Owner decisions

1. Should requests get a real `language` column (schema flow PHASE7_SPEC §4.3) instead of
   `parts_details[].original_values.language`?
2. Do you want customer e-mails for "quote accepted", "order created" and order status changes? None exist today.
3. Sign-up: the toast promises a verification e-mail that is never sent (accounts are auto-confirmed). Change the
   toast, or send a welcome/verification e-mail?
4. Offer PDF: approve translated VAT notices per language, confirm or remove "21 working days", and fix the German
   closing and the terms URL.
5. The contact auto-reply prints the phone number +30 697 007 7401 (it did before this step too): keep it?
