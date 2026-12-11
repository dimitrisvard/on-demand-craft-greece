# Rebuild progress log

Read this first in every session. Newest entry on top.

## Session 1: 11 December 2026 (Phase 0 partial, Phase 1, workshop photos)

### Done

Phase 1, stop losing quote requests:

- 1.1 Uploads: `uploadRfqFile` (`src/utils/awsS3Storage.ts`) uploads with progress, throws a typed
  `UploadError` instead of swallowing it, and retries through a new same-origin fallback
  `PUT /api/upload/<token>` (`workers/site/src/api/direct-upload.ts`; HMAC-signed token returned with every
  RFQ presign as `fallbackUrl`) when the direct R2 PUT is blocked by CORS. After submit the form shows
  `UploadProgressPanel` (per-file bar, retry, clear failed state, "continue without the failed files").
  Missing files are visible to the admin: `SubmittedDetailsCard` compares the declared file names
  (stored in `parts_details[].original_values.files`) with the stored `rfq_files`.
  Extra accepted formats: `.igs .iges .3mf .x_t .x_b .sldprt .dwg .tif .tiff .zip` (and server allow-list).
- 1.2 Notifications on the server: `microns-ops` sends, after a successful `create_public_rfq`, an admin
  alert (to `RFQ_NOTIFY_TO`, default info@micronshub.eu, reply-to the customer), a customer confirmation
  (request number, parts, files, next steps) and a Telegram message when configured
  (`workers/ops/src/data-plane/rfq-notify.ts`, hooked in `app.ts` with `waitUntil`, idempotency keys per
  request). The browser no longer calls `/api/emails` for requests and never waits on Turnstile.
- 1.3 Login wall removed: anonymous visitors submit directly and land on the rebuilt
  `/{lang}/quote/success` (number, files stored or missing, next steps, "create an account to track").
  The `rfq_pending_quote` localStorage workaround is gone. Step 1 requires only company, country, first
  name, last name and e-mail.
- 1.4 Consent links point to `/{lang}/privacy-policy`; footer fixed (surface finishes slug, rapid
  prototyping added, careers and terms removed until pages exist, privacy link, dead social icons removed).
- 1.5 `quote_accept` and `order_create_from_rfq` RPCs (`workers/shared/src/data/rpc/quote-accept.ts`):
  acceptance only for a sent quote with a total above zero, owner or staff only, idempotent; staff order
  creation idempotent unless `p_allow_additional`, refused for declined requests; delivery date from the
  speed (urgent 7, express 14, standard 21 days). Browser-side order inserts and the PO fallback removed
  from `QuoteDetailPage.tsx` and `RfqDetails.tsx`; Accept is shown only when a price exists.
- 1.6 `delivery_speed`, `max_delivery_date`, `latest_offer_date`, `terms_accepted` and the internal
  reference are now stored by `create_public_rfq`.
- 1.7 `SubmittedDetailsCard` on the admin request page: submitted company, VAT, contact, phone, address
  next to the customer record, differences highlighted, "Update customer record".
- 1.8 3D preview: parts centred on their bounding box, controls target set, camera and near/far fitted to
  the size (`src/lib/cameraFit.ts`, tested with 10 mm and 2,000 mm boxes), OBJ loader, fallback card,
  320 px tall on desktop, expand button.
- 1.9 LaserKritis header links go to `/en/quote` and `/en/login`; `not_found_*` keys added.
- 1.10 Nav and every Worker breadcrumb use the `home` key ("Home", translated).
- Console logging of form values removed from the quote form and helpers.
- All new strings are translated in the 14 locales.

Images: the 148 own workshop photos have WebP copies and a typed manifest; five of six service heroes
now show real parts instead of stock pictures. See `IMAGES.md`.

Phase 0: `PLAN.md`, `FACTS.md`, `IMAGES.md`, this log, `scripts/rebuild/check-i18n.mjs`
(`npm run check:i18n`), `npm run test:node`, and removal of 137 files unreachable from `src/main.tsx`
(separate commit; includes `src/pages/Contact.tsx`, which held a hard-coded Google Maps API key).

### Verified

- `workers/shared` vitest: 60 files, 2,367 tests pass (new: quote-accept, request payload fields).
- `workers/site` vitest: 36 files, 1,575 tests pass (new: direct upload; presign parity test now
  expects the extra `fallbackUrl` key, on purpose).
- `workers/ops` vitest: 178 files pass, 2 skipped, 3,496 tests (new: rfq-notify, app hook).
- Frontend helper tests (`workers/site/node_modules/.bin/vitest run -c tests/frontend-api/vitest.config.mjs`):
  17 files, 261 tests pass. Two tests that pinned the old browser-side Turnstile mail were replaced on purpose.
- `npm run check:i18n` reports 48 keys used without an English entry (all pre-existing, they render their
  inline default); not yet a build gate.
- `npm run cf:typecheck:all` clean. `npx vite build` succeeds. `npm run test:node` 3/3.

### Not verified locally

- A real browser run against `cf:dev` (no Playwright quote-flow test yet), real Resend delivery, real
  R2 CORS behaviour. Check on production with `RUNBOOK-P1.md`.
- `cf:parity` and `cf:e2e` need captures of a running deployment; the breadcrumb label changed from
  "Welcome to MicronsHub" to "Home" on purpose, so the live baseline differs there.

### Deferred (deliberate, to keep this deploy free of D1 schema changes)

- Server-side Turnstile check in `create_public_rfq`: not added yet, because a wrong site key would block
  every request. The existing per-IP rate limit stays. Next step: `/api` wrapper that verifies the token.
- Columns `files_missing`, `notified_at`, `notify_error`: not added; missing files are derived, notification
  failures go to logs and Telegram. Add with the Phase 6 schema work.
- Customer e-mails are English only. Quote sent / accepted / order created notifications: not yet.
- Column guards on `parts_details` prices for customer "Edit Specs": not yet (Phase 5/6 part-edit RPC).
- Admin "System health" upload check, Playwright visual snapshots, render-parity test, dead-link check.
- Upload as soon as a file is chosen (needs a draft-request RPC; see PLAN.md correction 5).

### Open questions for the owner

- **Phase 3 is blocked**: `docs/rebuild/mockups/Microns Hub - Redesign Mockups.html` is not in the repository.
- M-07 positioning (manufacturer vs. supplier network), M-09 lead-time table, M-16 terms text, FACTS.md.
- The Google Maps key that was in `src/pages/Contact.tsx` is in git history: rotate or restrict it.
