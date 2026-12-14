# Rebuild progress log

Read this first in every session. Newest entry on top.

## Session 4: 14 December 2026 (owner feedback on the look; all-languages pass started)

### Done (design, owner's requests)
- Links: no coloured underline. `.mh-link` is teal bold text; a plain underline shows on hover and keyboard focus only.
  Header and in-page navigation mark the current item with teal text / a graphite tab instead of an underline.
- Logo: 46 px high in the header (38 px on phones), 42 px in the footer, larger in the dashboard.
- Language menu: restyled to the tokens (square, graphite border, teal square on the current language); it now sits
  above the sticky header (it was drawn behind it) and opens upwards in the footer. Escape closes it.
- Less white: new page ground `--mh-paper #F4F6F5`, deeper desk `#E2E9E9`, darker rules and muted text, body weight 450,
  white kept for sheets, tables, header and panels. Dashboard ground `#E6ECEC` so the white panels stand out.
- Workshop photos are shown in colour (slightly desaturated) instead of greyscale. This departs from the mockups on
  the owner's request for more colour; one line in `src/design/design.css` (`.mh-photo`) reverts it.

### All languages end to end (merged 14 Dec; notes `docs/rebuild/notes/i18n-*.md`)
- Material pages in all 14 languages (`/{lang}/materials`, 13 materials each), text in
  `middleware/data/materials-i18n/<lang>.json`, validator `scripts/rebuild/materials-i18n.mjs`; hreflang and sitemap
  per language. Duplicate JSON-LD on the React material pages removed.
- Live crawl of every public page in 13 languages: leftovers translated (toasts, form errors, table cells, labels),
  one address per page; migration `0004_rebuild_i18n_rows.sql` (UPDATEs only: 686 content_pages, 730 articles,
  each guarded by the old value) fixes English cells in rows and links to old addresses.
- Customer and partner portals in 14 languages; customer e-mails (request confirmation, quote sent, contact
  auto-reply, password reset) in the customer's language, staff alerts in English.
- Admin dashboard: English only (owner, 14 Dec). `DashboardShellFrame` gives everything under it an i18next clone
  fixed to English.
- 297 more i18n keys merged. All suites green: site 2,133, ops 3,503, shared 2,477, frontend 308, node 35; build OK.

### Left from the language pass (owner decisions, in OWNER-TASKS.md)
- Two articles with an English body (fi flash-prevention-clamp-tonnage..., sv knit-line-strength-...) and three
  English article titles (hu, es, fi): translate or unpublish.
- Offer PDF is English only (VAT notices need approval; "21 working days" is not confirmed; German closing on the
  English PDF; terms URL points to microns-hub.com).
- Misspelled live service URLs: /pl/uslugi/obrobka-bluzy (should be blach), /hu/szolgaltatasok/frccsnyomas
  (missing ö); renaming needs 301s.
- Native-speaker review of the material page translations.

## Session 3: 13 December 2026 (Phase 2 SEO, Phase 4 templates, Phase 5 and 6 redesign, automatic deploys)

### Decided by the owner
- Positioning (M-07): **direct manufacturer**. All new copy and migration 0003 use it; a claim filter
  (`middleware/labels/claimFilter.ts`) hides "supplier network / partner" wording still left in database rows.

### Done (two work lanes, each step reviewed by a second agent; step notes in `docs/rebuild/notes/`)
- **Deploys:** `cf-deploy-main.yml` deploys on every push to main (ops first when its code changed, with D1
  migrations; then the site). `auto-merge-claude.yml` merges `claude/*` branches through a pull request and starts it.
  One-click R2 CORS workflow `cf-r2-cors.yml` (run by the owner on 13 Dec).
- **Phase 2 technical SEO** (`notes/p2-seo-tech.md`): real localized 404 behind `seo.strict_404` (dry run over all
  2,703 live sitemap URLs: none would 404); the Worker is the only source of canonical, hreflang, robots and JSON-LD,
  React only sets the same title (`middleware/titles.ts`); one Organization with the legal facts, Service with
  sub-processes, no SearchAction, BreadcrumbList everywhere, Article with real title, image and dates; sitemap
  lastmod from rows, image entries, `/quote-request` 301 to `/quote`; security headers (HSTS waits for `HSTS_VALUE`);
  `/llms.txt`, `/manifest.webmanifest`, icons; robots blocks portals and the data plane.
- **Phase 2 titles and descriptions** (`notes/p2-seo-meta.md`): `middleware/labels/page-meta.json`, 14 languages,
  checked by `scripts/rebuild/validate-meta.mjs` (238/238 pass); migration `0003_rebuild_meta_positioning.sql`
  (UPDATEs only: 987 content_pages, 1,563 service_pages) writes them and the direct-manufacturer copy.
- **Phase 2 blog** (`notes/p2-blog.md`): 18 per page with `?page=N`, five topic pages per language at
  `/{lang}/blog/category/<slug>` (70 new URLs), title search, typographic cards instead of "No Image", article
  breadcrumb and "Related articles" (BlogPost layout untouched, rule 2).
- **Phase 2 performance** (`notes/p2-perf.md`): only the active locale is loaded, dashboard and portals split from the
  public bundle (entry chunk about 130 KB gzip), no `opacity-0` content, quote popup is a small desktop card at most
  once per 7 days, `lighthouserc.json` budget.
- **Phase 4:** services index and six service pages, About, Contact (four-field form), Our work, Industries,
  Education, 13 English material pages under `/en/materials`, not-found, sign-in pages, legal pages with cookie
  policy and a `noindex` terms placeholder, quote success page. React and the Worker build each page from the same
  view model, so H1 and H2s match in every language.
- **Phase 5 (design part):** quote form restyled to the mockups; customer portal with plain status words, Accept only
  when a price exists, one navigation bar.
- **Phase 6 (shell part):** one dashboard shell, the work-order menu, command palette, old admin routes redirected,
  growth tools behind `dashboard.growth_tools`, dead modules removed.
- 525 new i18n keys merged into all 14 locale files.

### Verified (after merging both lanes)
- workers vitest: site 1,726, ops 3,499 (19 skipped), shared 2,381: all pass. Frontend helper tests 299, test:node 19: pass.
- `npm run cf:typecheck:all` clean; root tsc 43 errors, all in files untouched by the rebuild (baseline was 77).
- `npx vite build` OK. `node scripts/rebuild/check-i18n.mjs`: remaining English gaps are in old, unused components.

### Merge decisions
- robots.txt keeps `Sitemap: …/sitemap-complete.xml` from PR #6.
- Legal pages keep the SEO lane's renderer (no FAQ, "Related pages" heading); the parity test applies the same rule.
- The quote page meta description comes from the validated table (`page-meta.json`).

### Not verified / left
- SEO parity baselines (`cf:parity`) need re-capturing against the deployed site (titles, JSON-LD and shell changed on purpose).
- Still to build: see the end of `OWNER-TASKS.md`.

## Session 2: 11 December 2026 (Phase 3 design system and shell, Phase 4 home page)

### Done
- Mockups added from the owner's "Microns Hub redesign mockups" artifact: 27 screens in `docs/rebuild/mockups/screens/`, with an index at `docs/rebuild/mockups/Microns Hub - Redesign Mockups.html`.
- Design tokens: Tailwind `mh` colours and new values for the shadcn CSS variables (white sheet, graphite primary, teal focus ring, 4 px control radius). Navy is retired from the brand colours. Global `:focus-visible` outline and a reduced-motion rule added.
- Fonts: Sofia Sans and Sofia Sans Condensed, self-hosted through `@fontsource-variable` (latin and latin-ext). Google Fonts (Inter) removed from `index.html`.
- `src/design/`: `design.css` and these components: MhButton, SectionHeading, DimensionLine, StatusMark, TitleBlock, TechnicalDrawing (inline SVG of a real bracket, with a single-view version below 600 px), HeroSheet, CapabilityList, ProcessSteps, PartGallery (greyscale workshop photos), FaqList (native `<details>`, so the content stays in the DOM), CtaBand, RuledLinks, SiteHeader (utility bar, menus, drawer below 1024 px, persistent "Get a quote" button), SiteFooter (five columns plus legal identifiers).
- The old `Navbar.tsx` and `Footer.tsx` are deleted. The public header no longer shows on `/dashboard/*`. The old fixed-header padding is removed from public pages. In BlogPost only the spacing changed; the visible gap stays the same and the layout and typography are untouched (rule 2).
- New home page (`src/pages/HomePage.tsx`) following the mockup: hero sheet, six processes, six real part photos, four steps, industries, guides (latest three articles), FAQ, CTA band. Tenant sites still get their own landing page.
- Home copy lives in `middleware/labels/homeLabels.ts` and is used by both React and the Worker renderer (`middleware/renderers/homepage.ts`). The H1, H2s and FAQ in the crawler HTML now match the visible page (work order 2.3, home page only).
- Cookie banner restyled to the tokens. It is no longer modal and no longer steals focus.
- 97 new `mh_*` strings translated into all 14 languages.

### Facts policy (rule 8)
- `src/design/facts.ts` holds lead time, tolerance, response time and testimonials, all `null` or empty until the owner confirms them in `FACTS.md`. Title-block cells, the lead-time dimension line and the testimonials section render nothing while a value is missing. The mockup's yellow-bracketed values are not shipped.

### Deviations from the mockups (and why)
- No "Materials" menu yet: no material pages exist (Phase 4.4), and a menu entry must not lead to an empty page.
- The industries list shows the 8 industries that already have translated labels.
- Services index, service page, About, Contact, Our work, Education and Blog index still use their old bodies inside the new shell. They are next in Phase 4.

### Verified
- `npm run cf:typecheck:all`: clean.
- workers vitest: shared 2,367, site 1,575 (including seo-parity between `middleware.ts` and the Worker handler), ops 3,496 (19 skipped). All pass.
- Frontend helper tests: 261 pass.
- `npx vite build`: OK.
- `check:i18n`: missing English keys down from 69 to 47. All 47 remaining are in old components, not in this work.
- Screenshots of `/en` at 1440 and 390 and `/de` at 1440, compared against the mockup.

### Not verified locally
- Pages that need database rows (service pages, articles) render without data here. Check them on production after the deploy.
- The SEO parity baselines (`cf:parity`) need captures; the home H1 and H2s change on purpose with this release.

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

## Session 5 (14 Dec 2026): owner fixes 1–3

- Articles: migration `0005_rebuild_article_translations.sql` translates the English-only fi/sv/de articles and the
  English hu/es/fi titles, excerpts and descriptions (generator `scripts/rebuild/build-article-translations-migration.mjs`).
- Slugs: `/pl/uslugi/obrobka-blach`, `/hu/szolgaltatasok/froccsontes`; old addresses 301 (`RENAMED_SERVICE_SLUGS` in
  `middleware/slugs.ts`), migration `0006_rebuild_fix_service_slugs.sql`.
- Offer PDF in 14 languages (`workers/shared/src/mail/quote-pdf-messages.ts`), "21 working days" kept, English closing,
  terms link to `/{lang}/terms`; the cover e-mail now uses the same language (`coverLanguage` in `workflows/quote.ts`, test added).
- Verified: cf:test:all (2521 / 2143 / 3560), cf:typecheck, tsc 43 (baseline), test:node 43, validate-meta 238/238, vite build.
