# p5-portal-design: customer portal clean-up

Phase 5 item 8. The mockups PortalProjects.dc.html and PortalQuote.dc.html set the look. This step changes the visuals and makes only safe behaviour changes.

## What changed

### Navigation (brief 1)
- `src/components/customer-portal/CustomerPortalLayout.tsx` was rewritten so the portal has one sticky bar:
  - Logo, then Overview, Projects, Orders.
  - Finance appears only when `PORTAL_HAS_INVOICES` is true. It is false for now.
  - Orange "New quote" button and an account menu with initials and Sign out. Escape or an outside click closes the menu.
  - Below md, the links move to a second row of the same bar.
  - Skip link, `main#main` on the desk colour, and a small footer: legal notice, privacy policy, contact.
- `src/App.tsx`: the public site header is no longer drawn on `/customer` and `/customer/*`, so there is exactly one bar.

### Statuses (brief 2)
- `src/components/customer-portal/portalQuote.ts` holds pure functions and is the single mapping (`portalStatusOf`, `statusLabel`, `STATUS_TONE`).
- DB values map to plain words as follows:

  | DB value | Shown as |
  |---|---|
  | draft | Received |
  | received | Being reviewed |
  | sent with no price | Being reviewed |
  | sent with a price, offer expired | Expired |
  | sent with a price, offer valid | Quote ready |
  | approved | Accepted |
  | rejected | Declined |
  | anything else | Received |

- Statuses render as StatusMark (square + word) and are translated.

### Quote page (brief 3)
- `src/pages/customer/QuoteDetailPage.tsx` shows:
  - Breadcrumbs, H1 and status.
  - Offer date and "valid until" date, from the new RPC `my_quote_offer`.
  - A line saying the quote PDF was e-mailed, with the date.
  - The parts table: a table at md and up, a stacked list on mobile.
  - Subtotal, delivery, VAT line and total.
- "Accept and order" appears only when the status maps to Quote ready, which means total > 0 and not expired. It calls the existing server RPC `quote_accept` through `portalApi.acceptQuote`. The browser inserts nothing.
- "Decline" asks for confirmation, then calls the new RPC `quote_decline`.
- PDF: customers cannot read `quote_workflows` (staff only), and there is no gated download endpoint for `quotes/` R2 keys. The page therefore says the PDF was e-mailed instead of linking to it (see "What is left").
- Validity is 14 days from the quote row's `created_at`. This matches `VALIDITY_DAYS` in `workers/ops/src/pdf/quote-pdf.ts`.

### VAT line (brief 4)
`vatTreatment()` in portalQuote.ts decides the VAT line:
- Customer in Greece (GR, EL, GRC or the country name): VAT 24% with the amount.
- Other EU country with a VAT ID: "Reverse charge".
- Everyone else: "VAT calculated on the invoice". No rate is invented, because the settings define no other rates.

### Place an Order / My Finance (brief 5)
- The "Place an Order" button is gone from the dashboard. The only path to an order is Accept on a priced, valid quote.
- `/customer/order` redirects to `/customer/quote`.
- `/customer/checkout/:id` redirects to the quote page. The old page showed "Order placed" without creating anything.
- No invoices table exists, so Finance is hidden from the nav. `/customer/finance` still works (rule 1) and shows "There are no invoices in your account" plus the contact e-mail. The made-up figures are gone.

### Edit Specs guard (brief 6)
`workers/shared/src/data/policy/guards.ts` now guards `rfqs` as follows:
- `status`: a customer may insert only absent, null or `draft`, and may not change it on update.
- `total_amount` and `shipping_cost`: a customer may insert only absent, null or 0, and may not change them on update.
- `currency` may not change on update.
- `parts_details`:
  - Insert: no `unit_price`, `total_price`, `unitPrice`, `totalPrice` or `price` keys anywhere.
  - Update: allowed if the new parts carry no prices, or if they equal the stored value exactly. The exact-equal case is a harmless write-back.
- Staff are not bound by these guards.

Other parts of this change:
- Declining moved to the RPC `quote_decline`, because column guards cannot express a transition from `sent` to `rejected`.
- UI side: `PartConfigurationPage` shows a locked notice when the request is priced or past review, and saves parts with prices stripped. `MyProjectsPage` copies requests through a column whitelist with status `draft` and no prices.

New RPCs are in `workers/shared/src/data/rpc/portal-quote.ts` and registered in `registry.ts`:
- `quote_decline` (signed_in): the owner or staff may call it. It changes `sent` to `rejected`, and calling it again on `rejected` does nothing new. Any other status raises an error. Other customers get 42501.
- `my_quote_offer` (signed_in): the owner or staff may call it. It returns the latest sent, non-cancelled offer: version, offer date, valid_until, sent_at and pdf_emailed. Another customer gets 42501.

### Other pages
- `MyProjectsPage` was rewritten:
  - Quote-ready banner.
  - Filter chips with counts, and search.
  - Ruled rows with StatusMark, the net price with "excl. VAT" (or "Price after review"), and progress steps.
  - Copy as new request, and delete draft with a confirmation.
  - "Show more" loads 20 at a time.
  - Orders view via `?tab=orders`.
- `CustomerDashboard` was rewritten: greeting, the five latest requests, and help. The "network of certified manufacturers" copy is gone (direct manufacturer, rule 8).
- `CustomerQuotePage` keeps the existing quote form and drops the `isOrder` path.
- `portal.css` scopes the table styles against the global `blog-content.css` `!important` table rules.

### i18n
- 141 new keys, every one in all 14 languages, in `scripts/rebuild/i18n-fragments/p5-portal-design.json`.
- The plural keys `mh_portal_parts_count_*` and `mh_portal_pieces_*` include `_few` and `_many` for cs and pl.
- No collisions with other fragments or with the en locale.

### Tests
- New:
  - `workers/shared/test/data/rpc/portal-quote.test.ts` (13 tests): guards, `quote_decline`, `my_quote_offer`.
  - `tests/frontend-api/portal-quote.test.ts` (9 tests): status mapping, accept and edit rules, VAT, totals.
- Updated on purpose because the behaviour changed:
  - `workers/shared/test/data/policy/columns.test.ts`: the pinned rfqs guard lists.
  - `workers/shared/test/data/rpc/public-rfq.test.ts`: the RPC allow-list.
  - `workers/ops/test/compat/chain.ts`: payload hints for F202, F206 and F207 now use unpriced parts.
  - `workers/ops/test/compat/call-shapes.test.ts`: F208 and F212 (the browser setting `rfqs.status`) are now expected to be refused with 42501, and a new test checks the status stays unchanged.

## Checks run (all from /home/user/wt/design)

| Check | Result |
|---|---|
| `cd workers/site && npx vitest run` | 40 files, 1655 passed |
| `cd workers/shared && npx vitest run` | 61 files, 2381 passed |
| `cd workers/ops && npx vitest run` | 3497 passed, 19 skipped |
| `npm run cf:typecheck:all` | exit 0 |
| `npx tsc -p tsconfig.app.json --noEmit \| grep -c "error TS"` | 43 (HEAD baseline 48, limit 77); no errors in touched files (2 pre-existing errors in PartConfigurationPage fixed) |
| `npx vite build` | success |
| frontend-api vitest | 19 files, 295 passed |
| `npm run test:node` | 3 passed |

The screenshots came from a scratch Playwright harness that mocks the Supabase endpoint. The harness was not committed. It covered:
- Dashboard, projects, orders, quote ready, quote under review, accepted, expired, part locked and finance.
- Widths 1440 and 390.
- Results: one header on every page, no horizontal overflow, and `/customer/order` redirects.

## Owner actions
1. **Greek VAT 24% on the portal.** The portal shows 24% for Greek customers, but the quote PDF still says "to be confirmed". Confirm 24% is correct to show before invoicing.
2. **Expired quotes on the server.** `quote_accept` does not check expiry; only the UI hides Accept after 14 days. Decide whether the server should refuse expired quotes.
3. **PDF download in the portal.** Decide whether customers should download the quote PDF from the portal. That needs a gated presign endpoint for `quotes/` keys. Today the PDF is only e-mailed.
4. **Invoices.** Finance stays hidden until there is an invoice store. Decide where invoices live (R2 + D1 table).
5. **VAT outside the EU.** Decide the VAT wording for Switzerland, the UK and other non-EU customers. They currently see "VAT calculated on the invoice".
6. **Terms text (M-16)** for the accept step. No terms link is shown until the text is confirmed.

## What is left
- Portal PDF download endpoint (see owner action 3).
- The Supabase rollback path lacks `quote_decline`, `my_quote_offer` and the new guards. There, `my_quote_offer` fails safely (the page hides the dates) but Decline would show an error.
- `MultiStepQuoteForm` still contains the old `isOrder` order-insert code. It cannot be reached now. Remove it, and the `CUSTOMER_ORDER_INSERT` policy, in a later step.
- `PartConfigurationPage` form body is not yet restyled to the design system. It got only the lock and price stripping.
- Merge `p5-portal-design.json` into `src/locales/*/translation.json`. This is done in the merge step, not here.
- No "order confirmation" e-mail exists after accept.
- No language switcher in the portal header.

## Relayed user requests handled outside this step
The owner also asked for automatic deploys after a push, all SEO-report fixes, and a detailed list of remaining tasks (R2, the open FACTS items). None of those belong to this portal step:
- Auto-deploy: the deploy workflows still need a manual approval.
- SEO-report items, R2 checks and FACTS F-02 to F-16: these go to the final task list.

## Review
An adversarial review was done; full notes are in docs/rebuild/notes/p5-portal-design-review.md.

Fixed:
- The portal H1 rendered at 64px because `.mh-h1` overrode the size utility. It now uses `!text-[clamp(32px,…,44px)]`.
- A declined quote with a price showed "Price: after engineer review". It now shows the price.

Open:
- The PDF download endpoint.
- The server-side expiry check.
- The leftover server order path: `is_order` in `create_public_rfq`, and `ANONORD` / `CUSTOMER_ORDER_INSERT`.
- My Projects reads offers for only the first 20 quotes.
- The PartConfigurationPage form body.

All checks are green.
