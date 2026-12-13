# Review of `p2-seo-tech` (technical SEO, Worker side and head tags)

Step `p2-seo-tech-review`, 13 December 2026, branch `rebuild/p2-seo`. Reviewed commit 9b5c05e against the brief
(items 1 to 7 plus the "Welcome to MicronsHub" home label).

## Brief coverage (checked)

| Item | State |
|---|---|
| 1 Real 404s behind `seo.strict_404` (off), localized body, noindex, tests per class, missing article not a redirect, list of URLs that would 404, mirror in `middleware.ts` | Done. Mirror had a safety bug (fixed, below). |
| 2 Worker as the one head-tag source, React only sets `document.title` from shared helpers, one canonical + 15 hreflang | Done (`SEOMeta.tsx` reduced, `src/lib/schema.ts` deleted, `middleware/titles.ts` shared, test over every Worker fixture document). |
| 3 Structured data: one Organization with confirmed facts, no SearchAction, Service catalog without fake offer, BreadcrumbList everywhere, Article fixes, FAQPage only where visible, F-08 removed | Done. Person author still open (no author name column, listed by the step). |
| 4 Sitemap without `/quote-request`, 301 with query, lastmod from rows, images | Done (`content_pages` / `service_pages` both have `status` and `updated_at`, checked in `workers/ops/migrations/0001_schema.sql`). |
| 5 Security headers, HSTS behind `HSTS_VALUE` (unset) | Done (`workers/site/src/preview.ts`); handler CSP of storage objects kept. |
| 6 `/llms.txt`, `/manifest.webmanifest` with content types, linked | Done; one unconfirmed sentence in llms.txt reworded. |
| 7 robots.txt disallows | Done; `Allow: /storage/v1/object/public/` keeps images crawlable. |
| Home label | `home` key is "Home" in every language; home fallback title uses the home H1. |

## What this review changed

1. `middleware.ts`: failed Supabase lookups (no anon key, HTTP error, exception, content-page timeout) are
   remembered per lookup key (`failedLookups`); with `SEO_STRICT_404=true` a miss caused by one stays soft
   instead of 404. Before, an outage or a missing env key would have answered 404 for every article and for
   `/{lang}/education`, `/legal-notice`, `/privacy-policy` on the Vercel rollback. The content-page timeout timer
   is cleared after the race so a later timer cannot mark a successful lookup as failed.
2. Not-found page rebuilt to the mockup (`docs/rebuild/mockups/screens/NotFound.dc.html`) on the design system:
   H1, lead, graphite "Go to the home page" button and outline "Get a quote", right column H2 "Pages people look
   for" with a ruled list (services, CNC machining, industries, engineering guides, contact). Left out from the
   mockup: the search field and "Search the site" (no search route), "Materials" (no public materials page).
   Worker body (`middleware/renderers/notFound.ts`) renders the same H1, H2 and hrefs (`notFoundLinks`), so the
   crawler HTML and the visible page match in all 14 languages. Screenshots checked at 1440 (`/en/...`) and 390
   (`/de/...`) next to the mockup rendered in the same browser.
3. Meta descriptions: quote page (always from i18n, there is no row) and about fallback now from
   `middleware/labels/metaLabels.ts` in 14 languages. The old keys `seo_quote_description` ("within 24 hours")
   and `seo_about_description` ("platform", "state-of-the-art facilities") are no longer read by the Worker.
4. `middleware/llms.ts` / `public/llms.txt`: "an engineer reviews each request" replaced by "each request is
   quoted individually".
5. `src/pages/BlogPost.tsx`: when the slug is not found in the current language, look up the article's
   translation (`translation_id`) and replace-navigate to it; only then show not-found. No layout change.

Tests added (all in `workers/site/test/p2-seo-tech.test.ts`): soft answer on failed lookups in the mirror; H2,
single H2 and all seven links of the not-found body in every language; quote/about descriptions free of
"24" and "platform" in every language.

No new i18n keys: `scripts/rebuild/i18n-fragments/p2-seo-tech-review.json` is `{}` (all new copy is in the
per-language label modules the Worker and React share).

## Checks run (from /home/user/wt/seo)

- `cd workers/site && npx vitest run`: 37 files, 1,596 tests pass.
- `npx tsc -p tsconfig.app.json --noEmit | grep -c "error TS"`: 77 (baseline 77), none in touched files.
- `npm run cf:typecheck:all`: exit 0.
- `npx vite build`: OK.
- `npm run test:node`: pass (0 failures).
- workers/ops, workers/shared and `src/utils` / `src/lib` not touched by this review: their suites not re-run
  (green in the step's own run).

## Findings left open

- Client-side navigation keeps the landing page's canonical, hreflang and description in the DOM (React no
  longer touches them, by design of item 2). Crawlers load every URL fresh, so the served HTML is right; only a
  user's DOM after SPA navigation carries the first page's tags. Fixing it would need React to mirror the Worker
  tags again (the opposite of item 2); left as is.
- `/impressum` (root, not a Worker route) lost the canonical the old `SEOMeta` added. Low value page; the Worker
  renders `/{lang}/impressum`-style legal notice pages with full tags.
- With `seo.strict_404` on, `/{lang}/blog/<slug of another language>` answers 404 to crawlers although React
  then forwards the visitor to the translation. Such URLs only arise from the language switcher; a Worker 301
  to the translation would be nicer (later blog step).
- i18n strings still carrying unconfirmed claims in `src/locales/*/translation.json` (other lane): 
  `seo_quote_description`, `seo_about_description` (now unused by the Worker), `seo_services_description`
  ("precision and quality" is fine), the home `mh_home_lead` "from one European supplier" (listed by the step).
- 3D printing still uses a stock picture in the i18n-fallback Service JSON-LD (`middleware/services.ts`), known
  manual item M-14.
- Site footer at 390 px: "Datenschutzerklärung" overflows its column (`SiteFooter`, design lane).
- Article author as Person: needs a public author name (listed by the step).

## Owner actions

- Unchanged from the step: M-21 (turn on `seo.strict_404` when ready), `HSTS_VALUE` after confirming every
  subdomain is HTTPS, resubmit the sitemap after the first new run, confirm public profiles for `sameAs`.
- If the Vercel rollback is ever used with `SEO_STRICT_404=true`, make sure `SUPABASE_ANON_KEY` is set there
  (without it pages stay soft now instead of 404, but they also get no crawler body).
