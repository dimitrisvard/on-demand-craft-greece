# p5-quote-design: quote flow redesign

Step of lane "design". Mockups: Quote1/Quote2/Quote3/MobileQuote.dc.html.
Phase 1 behaviour kept: per-file upload with progress/retry/failed state
(`uploadRfqFile`), anonymous submit, `create_public_rfq` payload (incl.
`delivery_speed`), success routing, consent, Turnstile hooks, 3D preview camera
fit (`cameraFit.ts`). Their code was moved or copied, not changed.

## What changed

Flow is now three steps: **Parts**, **Delivery and contact**, **Check and send**
(the mockup's fourth "Sent" state is the existing success page/upload panel).

- `src/pages/Quote.tsx` rewritten: light `mh` page, H1 "Get a quote for your parts",
  lead, help phone, form, FAQ (`FaqList`). Removed the stock hero photo and the
  unconfirmed "24 hours" / "1-3 weeks" FAQ answers (F-07).
- `middleware/labels/quoteLabels.ts` (new): page copy shared by React and Worker
  (H1, H2 "Upload your parts", FAQ). `middleware/renderers/simplePage.ts` quote
  branch and `middleware/meta.ts` description use it; JSON-LD BreadcrumbList +
  FAQPage. Test: `workers/site/test/p5-quote.test.ts` (H1/H2/FAQ parity in 14
  languages, no lead-time strings).
- `steps/StepPartDetails.tsx` rewritten: big drop zone first; every file becomes a
  part row with 3D preview (`PartPreview.tsx`, logic moved unchanged from the old
  step), detected size, process, material, grade, sheet thickness (sheet processes),
  finish, quantity, tolerance (default ISO 2768-m, plus "As on the drawing"),
  bending, notes, optional roughness/documentation, attached files, "Attach a
  drawing (PDF)". Duplicate / remove / collapse per part. Process suggested from
  file type (DXF/DWG -> laser cutting, STL/3MF/OBJ -> 3D printing).
- `quoteOptions.ts` (new): process/material/grade/finish tables filtered by
  process. 3D printing offers only "Plastic for 3D printing" (PA 12, resin, not
  sure) and "Not sure, recommend one"; metal printing is behind
  `METAL_3D_PRINTING = false` until the owner confirms it. "Not sure" exists for
  process, material and grade. Human labels for every stored value.
- `constants/materialOptions.ts`: added families `3dp-plastic`, `3dp-metal`,
  `not-sure`, grades DC01, DX51D, CuZn37, "not sure" subtypes, tolerance
  `drawing` (shared with `PartConfigurationPage.tsx`, additive only).
- `steps/StepContactDelivery.tsx` (new, replaces StepCompanyInfo +
  StepDeliveryOptions): required only e-mail, first/last name, country; company,
  phone, VAT ID, address optional; speed radios with neutral hints (no days);
  optional dates, notes, reference. Country names localised with Intl.DisplayNames.
- `steps/StepReviewSubmit.tsx` rewritten: human labels, sheet thickness, bending,
  tolerance, files; price "After engineer review"; VAT "VAT depends on your
  country and VAT ID" (no flat 24%); consent checkbox; edit links per section.
- `QuoteSummary.tsx` (new): sticky summary on the right (parts, pieces, files,
  speed, price/VAT note, no date); sticky bottom sheet with expand toggle below lg.
- `MultiStepQuoteForm.tsx` rewritten around the unchanged payload/upload code:
  stepper with aria-current, "Next" scrolls to the form top (reduced-motion aware)
  and focuses the step heading; per-step Yup schemas (`validation.ts`) with
  field-level errors next to fields (`fields.tsx`, aria-describedby,
  aria-invalid) and focus on the first invalid field; draft autosave (no files,
  no consent, no captcha) in localStorage `mh_quote_draft_v1` (portal:
  `mh_quote_draft_portal_v1`), restore notice + "Start over", draft cleared once
  the RFQ is created. Missing files from a restored draft are listed.
- `UploadProgressPanel.tsx`: restyled to mh tokens; heading focused on mount; retry
  buttons name the file for screen readers. Logic unchanged.
- Accepted types: STEP, STP, IGES, IGS, STL, OBJ, 3MF, X_T, X_B, SLDPRT, DXF, DWG,
  PDF, PNG, JPG, TIFF, ZIP. Server allow-list (`workers/site/src/auth/constraints.ts`
  UPLOAD_EXTENSIONS) already contains all of them, so no server change. Preview only
  for STEP/STL/OBJ; others show "No 3D preview, an engineer opens the file".
- Server: `workers/shared/src/data/rpc/public-rfq.ts` `withCompanyFallback()` —
  when the public payload has no company, `company_name` becomes "First Last" or
  the e-mail; phone was already optional. Email intake untouched. Tests updated in
  `workers/shared/test/data/rpc/public-rfq.test.ts` (behaviour changed on purpose:
  empty company is now accepted for the public form).
- Fixed 5 pre-existing TS errors in the prefill code (tsc 77 -> 58).
- i18n: 202 new keys with 14 languages in
  `scripts/rebuild/i18n-fragments/p5-quote-design.json`.

## Checks (all from /home/user/wt/design)

| Check | Result |
|---|---|
| `cd workers/site && npx vitest run` | 40 files, 1655 passed |
| `cd workers/shared && npx vitest run` | 60 files, 2368 passed |
| `cd workers/ops && npx vitest run` | 178 files passed (2 skipped), 3497 passed / 19 skipped |
| `npm run cf:typecheck:all` | exit 0 |
| `npx tsc -p tsconfig.app.json --noEmit \| grep -c "error TS"` | 58 (baseline 77), none in touched files |
| `npx vite build` | built |
| frontend-api vitest | 18 files, 277 passed (new quote-options.test.ts 16) |
| `npm run test:node` | 3 passed |
| Playwright 1440 + 390 | empty Next focuses drop zone button; invalid part focuses its first field; Next scrolls to form top and focuses heading; missing consent focuses checkbox; draft saved and restored; no horizontal overflow; 3D printing offers only plastic + not sure; review shows "2 mm" thickness and VAT note |

Screenshots were taken locally (not committed): empty, parts, part errors, parts
filled, contact, contact errors, review, consent error, restored draft at 1440 and 390.

## Owner actions

1. Confirm whether metal 3D printing is offered; if yes set `METAL_3D_PRINTING = true`
   in `src/components/quote-form/quoteOptions.ts`.
2. Lead-time table (M-09, F-04..F-08): the speed options show no days until decided.
3. Reply time (F-13) still on `QuoteSuccess.tsx` / confirmation mail: confirm or remove.
4. Accept that a request without company stores the person's name (or e-mail) as
   company in the customer row.

## Left / follow-ups

- Merge `scripts/rebuild/i18n-fragments/p5-quote-design.json` into
  `src/locales/*/translation.json` (Worker shows English until then).
- Files still upload right after the RFQ is created (as in Phase 1); true upload
  on select needs a draft-request RPC.
- `QuoteSuccess.tsx` (Quote3 mockup) not restyled in this step.
- Supabase rollback path: the Postgres `create_public_rfq` function still requires
  `company_name`; `workers/ops/test/helpers/memory-rpc.ts` too. The client sends a
  company only when one was typed, so a rollback to Supabase needs the same
  fallback there.
- `QuoteDetailPage.tsx` / `OrderDetailsPage.tsx` (portal) still show a flat 24% VAT.
- Outside this step (relayed user request): automatic deploy on push (deploy
  workflows still need manual approval), remaining SEO report items, R2 checks and
  open FACTS items F-02..F-16 belong to other steps / the final task list.

## Review (p5-quote-design-review)

Adversarial review of commit bf0ab01. Details in `docs/rebuild/notes/p5-quote-design-review.md`.

Fixed:
- Portal form (`/customer/quote`, `skipCompanyStep`): step 2 validated the hidden contact fields; a profile without a
  last name blocked the customer with an error they could not see. The contact schema now checks only the delivery
  when the contact is skipped (`buildSchemas(t, { skipContact })`), with a test.
- Focus after a failed "Continue" went to the first error in schema order (country before e-mail); it now goes to
  the first invalid field in page order.
- Country list (required field) had EU only, so a visitor from Norway (a site language) could not send a request.
  Norway, Iceland and Liechtenstein added. Switzerland and the UK are an owner decision.
- Privacy policy link opens a new tab: screen readers are now told so (new key `mh_q_opens_new_tab`, 14 languages in
  `scripts/rebuild/i18n-fragments/p5-quote-design-review.json`).

Checked and fine: routes unchanged (`/quote`, `/:lang/quote`, success, portal); upload/payload/consent/camera-fit
logic unchanged; server allow-list covers every accepted extension; H1/H2 parity Worker vs React (React shows
"Upload your parts" then "Questions about quotes", as the Worker); 202 fragment keys complete in 14 languages; no
lead time, reply time or unconfirmed claim; no photos; 3D printing offers plastics + "not sure" only; review shows
human labels, sheet thickness and the VAT note; bottom sheet works at 390; no horizontal overflow at 1440/390.
