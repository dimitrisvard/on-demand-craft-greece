# p5-portal-design review

I reviewed and fixed step p5-portal-design (commit 5c2e066). The brief is in docs/rebuild/notes/p5-portal-design.md.

## What I checked
- Brief items 1 to 7, item by item, against the code.
- Routes: src/App.tsx `/customer/*`, the redirects for `/customer/order` and `/customer/checkout/:id`, and the ConditionalNavbar and Footer.
- The guards in workers/shared/src/data/policy/guards.ts, and every place the browser writes `rfqs` (customer portal, partner pages, quote form).
- The new RPCs `quote_decline` and `my_quote_offer`, compared with `quote_accept`.
- The i18n fragment. A script checked:
  - the JSON is valid;
  - every key has all 14 languages;
  - the `{{placeholders}}` are the same in every language;
  - every `t()` key in the portal files is defined;
  - which values are the same as English. All of them are real cognates: Total, Status, Subtotal, Contact, "VAT" in Polish, "Tolerance" in Czech and Danish, and the formula line.
- Facts and positioning: no lead times, ISO or certification claims, "supplier network", "marketplace" or markups. The contact details come from `design/facts`.
- Accessibility in a browser:
  - Tab through the bar: every stop shows a 2px #007C7C outline.
  - The skip link works.
  - Status is shown as a square plus a word.
  - Progress steps have sr-only "done" text.
- Screenshots in a scratch Playwright harness that mocks the Supabase endpoint (not committed):
  - Pages: projects, dashboard, quote ready, being reviewed, accepted, declined and finance.
  - Widths 1440 and 390.
  - I compared them with the PortalProjects and PortalQuote mockups rendered in the same browser.
  - Every page has 1 header, 1 H1 and no horizontal overflow.

## Fixed
1. **Portal H1 was 64px instead of the intended 32 to 44px.** The unlayered `.mh-h1` in design.css overrode the Tailwind `text-[clamp(...)]` utility on every portal page (dashboard, projects, quote, finance, quote form). It now uses `!text-[clamp(...)]`, the same pattern as src/pages/Quote.tsx. The size now matches the mockups.
2. **A declined quote that had a price showed "Price: after engineer review".** The projects list showed the same quote's price, so the quote page was misleading. The quote page now shows the price table whenever a price exists on a quoted request: quote ready, expired, accepted or declined.

## Open (not fixed, with reason)
- **Quote PDF in the portal (brief 3).** It is not shown. Customers cannot read `quote_workflows`, and there is no gated presign endpoint for `quotes/` R2 keys. Building one is a new security-relevant endpoint and needs the owner's decision (owner action 3 in the step notes). The page says the PDF was e-mailed and gives the date.
- **Expiry is checked only in the UI.** `quote_accept` still accepts a priced `sent` quote after its 14 days. Whether the server should refuse expired quotes is owner action 2.
- **Leftover order path on the server.**
  - `create_public_rfq` still honours `is_order` and creates an "approved" RFQ with no price.
  - The policies `ANONORD` and `CUSTOMER_ORDER_INSERT` still allow a zero-amount order row from the browser.
  - The portal UI no longer reaches either of them.
  - Removing them changes the public quote flow's policy and the compat call shapes, so it belongs in the planned clean-up step together with the dead `isOrder` code in MultiStepQuoteForm. The step notes already list that step.
- **Expired status on long lists.** My Projects reads offers only for the first 20 priced quotes. A priced quote beyond 20 that has expired shows "Quote ready" in the list. The quote page itself is always correct, and the server decides on accept.
- **PartConfigurationPage.** The form body and its toasts are still the old style, in English only. The brief allowed this: only the lock and the price stripping were required.

## Checks (from /home/user/wt/design, after the fixes)
| Check | Result |
|---|---|
| `cd workers/site && npx vitest run` | 40 files, 1655 passed |
| `cd workers/shared && npx vitest run` (unchanged by the review) | 61 files, 2381 passed |
| `npx tsc -p tsconfig.app.json --noEmit \| grep -c "error TS"` | 43 (limit 77), none in portal files |
| `npx vite build` | success |
| frontend-api vitest | 19 files, 295 passed |
| `npm run test:node` | 3 passed |

No new i18n keys were added, so there is no p5-portal-design-review fragment.

## Owner actions
These are unchanged from the step notes: Greek VAT 24% wording, server-side expiry, PDF download in the portal, invoice store, non-EU VAT wording, and terms text (M-16).
