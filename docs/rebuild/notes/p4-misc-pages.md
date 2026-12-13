# p4-misc-pages: not-found, sign-in, legal pages, terms, quote success

## What changed

### Not-found page
- `src/pages/NotFound.tsx` (already rebuilt by p2-seo-tech with the shared `notFoundLabels`) now sets
  `<meta name="robots" content="noindex">` through `SEOMeta noindex`. React still never touches canonical or hreflang.
- `src/components/SEOMeta.tsx`: new `noindex` prop. It changes the existing robots meta (or creates one) and puts
  it back when the page unmounts. The Worker 404 body already uses the same H1 (`notFoundLabels`).

### Login, register, password reset
- `src/pages/Login.tsx` follows Login.dc.html: a short form card plus a side note ("New here? You do not need an
  account", with a quote button). Register is still `?tab=register` and keeps every field and the same
  `supabase.auth.signUp` and profile/customer upserts. Optional company details sit in a `<details>`.
  Errors show inline with `role=alert`. The page sets `noindex, nofollow`.
- `src/pages/ResetPassword.tsx`: the logic is unchanged; only the view uses the design system. All strings go
  through t(), and the test ids are kept.
- **No e-mail link (magic link) sign-in.** `workers/ops/src/data-plane/auth/router.ts` has only password and
  refresh grants, signup, logout, recover and verify (recovery/link), with no OTP or magic-link endpoint. So the
  option is not shown (see the comment at the top of Login.tsx). The mockup's "invite colleagues" bullet is left
  out because the product does not have that feature.

### Legal pages
- New `middleware/legal.ts` is the one place for legal URLs, shared by React, the Worker and Vercel:
  `legalPath(lang, page)`, `legalSegment`, `legalPageForSegment`, `legalAliasRedirectTarget`.
  The canonical segments match the D1 rows: `legal-notice`, `privacy-policy`, `cookie-policy`, `terms`, except
  Czech, which uses `pravni-informace` and `zasady-ochrany-osobnich-udaju`.
- **Bug fixed:** `/cs/pravni-informace` and `/cs/zasady-ochrany-osobnich-udaju` (the URLs in the sitemap and in
  canonical tags) showed the React 404 page. React now maps them to the right page (`urlSlugTranslator.ts`,
  Worker `clientRoutes.ts`).
- Old localized aliases such as `/{lang}/impressum`, `/fr/mentions-legales` and the other
  `url_slug_impressum` values now get a 301 to the canonical legal-notice URL. This is done in the Worker and in
  middleware.ts (parity is tested in every language) and keeps the query string. Footer links now point straight to
  the canonical URLs.
- New `/{lang}/cookie-policy` and `/{lang}/terms` routes, in React and in the Worker. The Worker renders crawler
  HTML from `middleware/renderers/legalPage.ts` with the same H1 and H2s as React. Cookie policy: index, canonical,
  15 hreflang links. Terms: `noindex,follow`, no hreflang.
- The old `/cookie-policy` and `/impressum` paths still work: they redirect on the client to the language-prefixed
  URL.
- `src/design/components/LegalDocument.tsx` (new; exports LegalDocument, LegalSection, LegalTable): a 68ch prose
  column, breadcrumb, H1, the "last updated" date, ruled sections, and hairline tables that scroll sideways on
  narrow screens. The tables override the global `!important` table rules in `src/styles/blog-content.css`.
- Legal notice and privacy policy pages use the shared `LegalContentPage` (row sections plus `updated_at` from the
  row). Their related links now sit under "Related pages" in React and in the crawler HTML (it used to say
  "Related Services").
- Cookie policy: the text is new and written in all 14 languages (`middleware/labels/legalLabels.ts`). It lists
  the browser storage the code actually uses (preferred-language, cookie_consent_choice,
  mh_quote_popup_last_shown, the sign-in token) and the Google cookies `_ga`, `_ga_G6T5PMFLRH` and `_gcl_au`. It has
  a "Change cookie settings" button that opens the banner again.
- Terms (`src/pages/TermsPage.tsx`): a placeholder that says the terms are being prepared, with the contact
  details (legal name, e-mail, phone). It is noindex. The footer links it; the quote consent line does not.
- Footer Legal column: added Cookie policy and Terms and conditions. Long words (German) now hyphenate, which fixes
  a horizontal scroll at 390px.

### Consent
- The quote consent line now links the words "privacy policy" (new key `mh_consent_privacy_link`) to the localized
  privacy page. The start of the sentence still uses its existing key, whose English text is already "I agree to be
  contacted about this request and accept the".
- Cookie banner: the policy link uses `legalPath(currentLanguage, 'cookie-policy')`. New exported
  `openCookieSettings()`. The banner sends a Google consent update when the visitor accepts or declines.
- **Found and fixed:** `index.html` loaded Google Analytics and Google Ads before any consent was given. It now sets
  the Consent Mode v2 defaults first: everything denied unless the stored choice is `accepted`.

### Quote success page and e-mail (F-13)
- `src/pages/QuoteSuccess.tsx` uses the design system: "Request received", the file list with status marks,
  3 neutral steps, and the account prompt. It is noindex. The "we reply within one working day" claim and the
  engineer claims are gone.
- `workers/ops/src/data-plane/rfq-notify.ts`: the customer e-mail steps are now neutral ("We review your request…",
  "We reply with a quote, or with questions…", "You accept the quote and we start production."). The ops test
  checks this and fails if "working day", "24 hours" or "engineer" comes back.

### i18n
- `scripts/rebuild/i18n-fragments/p4-misc-pages.json`: 72 new keys, each in all 14 languages (auth pages, consent
  link, quote success, banner label). The English values are the same as the code defaults. Text rendered by the
  Worker lives in `middleware/labels/legalLabels.ts`.

## Tests changed on purpose
- `workers/site/test/fixtures/seo/cases.json`: removed the case "impressum de (client route, no row)", because
  `/de/impressum` now returns a 301.
- `workers/site/test/seo-soft404.test.ts`: took `/de/impressum` and `/fr/mentions-legales` out of the client-route
  list (they redirect now).
- `workers/site/test/p2-seo-tech.test.ts`: SEOMeta may now write robots, but only `noindex`, and only behind the
  `noindex` prop (default false). The test checks exactly that.
- New: `workers/site/test/p4-misc-pages.test.ts`, `tests/frontend-api/legal-urls.test.tsx`, and new assertions in
  `workers/ops/test/data-plane/rfq-notify.test.ts`.

## Checks (all run from /home/user/wt/seo)
- `cd workers/site && npx vitest run`: 39 files, 1646 tests passed.
- `cd workers/ops && npx vitest run`: 178 files passed (2 skipped), 3498 tests passed (19 skipped).
- `npm run cf:typecheck:all`: clean.
- `npx tsc -p tsconfig.app.json --noEmit | grep -c "error TS"`: 77, the same as the baseline. No new errors in
  touched files; the only one is the old TS2352 in useContentPage.ts.
- `npx vite build`: succeeded.
- `vitest run -c tests/frontend-api/vitest.config.mjs`: 18 files, 265 tests passed.
- `npm run test:node`: 19 passed.
- Playwright on the local dev server at 1440 and 390 wide: cookie policy (en, fr), terms (de), login, register,
  reset, quote success, not-found, and /cs/pravni-informace. Each page showed the expected robots value and
  headings.

## Owner actions
- **M-16:** supply the Terms and Conditions text. When it is in, remove the noindex in TermsPage.tsx and
  legalPage.ts, add hreflang, and decide whether the consent line should link it.
- Review the cookie policy text, especially the Google cookie lifetimes (Google's documented defaults: 2 years and
  90 days). If you want Google tags not to load at all before consent, rather than run in restricted mode, say so.
- The privacy policy row (D1 content_pages) still names Vercel and Supabase as processors. It should name
  Cloudflare (hosting, D1/R2) and the e-mail provider. The row text is yours to approve.
- Deploy: ops (e-mail copy) and site can go out in either order. After the site deploy, resubmit the sitemap in
  Search Console.

## Left / not done
- No magic-link sign-in, because the auth backend does not support it (it would need an OTP endpoint in
  workers/ops auth).
- `cookie-policy` (and later `terms`) is not in the ops sitemap yet. The sitemap is built in workers/ops and should
  be added in the SEO/sitemap lane.
- Bare `/impressum` (no language) still shows the old Impressum page for a moment before the client redirect.
  Crawlers get the Worker response.
- The crawler HTML for the legal-notice and privacy-policy rows does not show the "updated" date (the Worker select
  was not changed).
- The old keys `quote_success_step_reply` and `quote_success_message`, which carry the F-13 wording, are still in
  the locale files but the page no longer uses them. Remove them when the fragments are merged into the locales.
- The user asked about automatic deployment on push. That is outside this step and is for the orchestrator. Today
  pushes auto-merge, but deploys are manual workflows (cf-ops.yml and cf-site-production.yml, with production
  approval).

## Review
Reviewed and fixed in "review fixes: p4-misc-pages"; details in docs/rebuild/notes/p4-misc-pages-review.md.
Fixed: /impressum without a language showed the 404 page on the client; quote-success strings were untranslated or
badly translated (new keys in p4-misc-pages-review.json); cookie names wrapped mid-word at desktop width. Open: the
old terms_url domain in offer/order documents (it was already there before the step).
