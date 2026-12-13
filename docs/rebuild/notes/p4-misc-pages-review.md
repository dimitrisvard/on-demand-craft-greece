# Review of p4-misc-pages

Adversarial review of commit 038d8ac (notes: docs/rebuild/notes/p4-misc-pages.md).

## What was checked
- Brief items 1 to 5: all done, or listed honestly as not done (no magic link: the ops auth router has no OTP or
  magic-link grant; checked in workers/ops/src/data-plane/auth/router.ts).
- URLs: App.tsx routes, TranslatedRouteMatcher, urlSlugTranslator, Worker handler and clientRoutes. /{lang}/impressum
  and the url_slug_impressum aliases get a 301 (Worker and middleware.ts, the same in every language). /cs legal pages
  now render. /cookie-policy and /impressum without a language still work.
- Facts: no lead times, certifications or reply-time claims. F-13 is gone from the page and from the rfq-notify e-mail.
  No positioning as a supplier network or marketplace. No images were added. Cookie names match the storage the code
  actually uses (supabase-js default sb-<ref>-auth-token). The Google cookie lifetimes are Google's documented defaults.
- Head tags: SEOMeta changes the one robots tag in place; React never touches canonical or hreflang. H1 and H2 parity
  for cookie-policy and terms is tested in every language; the live /de/legal-notice crawler headings match the
  React sections.
- i18n: every key in the p4 fragment exists in all 14 languages. Every t() key in the touched pages was checked
  against the locales plus all fragments.
- Visual: Playwright at 1440 and 390 on login, register, reset, quote success, not-found, cookie policy, terms and
  the cs legal notice, compared with Login.dc.html and NotFound.dc.html. No horizontal scroll.

## Fixes (commit "review fixes: p4-misc-pages")
- `/impressum` (no language) goes to `/en/impressum` on the client. reverseTranslateUrlSlug returned English slugs
  unchanged, so that address showed the 404 page. 'impressum' now maps to legal-notice in every language. The Worker
  copy in clientRoutes.ts was changed the same way, and there is a new test in tests/frontend-api/legal-urls.test.tsx.
- Quote success: "What happens next?" (`quote_success_what_next`) had no translation in 12 languages. The Finnish
  button read "Tehdä lisäkyselyjä" and the English buttons were in title case. There are new keys
  `mh_quote_success_submit_another` and `mh_quote_success_return_home`, plus `quote_form_mobile` (no translation
  outside English, used in the quote review step). All are in
  scripts/rebuild/i18n-fragments/p4-misc-pages-review.json, in 14 languages.
- Cookie tables: cookie names broke in the middle of words at desktop width (break-all). They now stay on one line
  from the sm breakpoint up and wrap only on phones.

## Checks
- workers/site vitest: 39 files, 1646 tests passed.
- tsc app: 77 errors (baseline 77), none in the files touched.
- vite build: succeeded.
- frontend-api vitest: 18 files, 265 tests passed.
- npm run test:node: 19 passed.
- cf:typecheck:all: clean (ops itself was not touched in this review).

## Open
- `terms_url: 'https://microns-hub.com/terms'` in RfqDetails.tsx, OrderDetailsPage.tsx and dashboard/OrdersPage.tsx
  (offer/order documents) points at a domain that is not the site. This was already there before the step. Point it
  at https://www.micronshub.eu/en/terms once the owner publishes the terms (M-16).
- On phones the cookie tables are still narrow: three columns at 390px. They are readable and the region scrolls.
  A stacked layout would be a design change.
- The rest of the open items are as in p4-misc-pages.md: M-16 terms text, cookie-policy not yet in the ops sitemap,
  privacy row still naming Vercel/Supabase, no updated date in the crawler HTML for the row-backed legal pages.
- Automatic deploy on push (the user's question) is outside this step: it is for the orchestrator or CI lane.
