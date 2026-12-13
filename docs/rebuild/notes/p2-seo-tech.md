# Phase 2, technical SEO (Worker side and head tags)

Step `p2-seo-tech`, 13 December 2026. Branch `rebuild/p2-seo`.

## What changed

### 1. Real 404s (flag `seo.strict_404`, still OFF by default)
- `workers/site/src/seo/handler.ts`: with the flag on, every `/{lang}` path the handler has no document for and the
  React router has no page for now answers **404** with the shell plus a localized not-found body
  (`middleware/renderers/notFound.ts`, copy in `middleware/labels/notFoundLabels.ts`, 14 languages): H1, one line
  of text, links to services, quote form, blog and home page. Head: `<meta name="robots" content="noindex">`,
  header `X-Robots-Tag: noindex`, no canonical, no hreflang, no JSON-LD. The old exemptions stay: client routes
  (`/en/login`, `/en/quote/success`, `/de/impressum` ...), real files, and misses caused by a failed data lookup.
- `middleware.ts` (Vercel rollback) mirrors it behind the env var `SEO_STRICT_404=true` (off by default).
- React: `src/pages/NotFound.tsx` rebuilt on the design system with the same copy (same H1 as the crawler HTML).
  A missing article (`BlogPost.tsx`) now shows NotFound instead of redirecting to the blog index; a missing
  service row (`ServicePage.tsx`) shows NotFound instead of "Service not found".
- **URLs that would answer 404 once the flag is on** (checked on 13 Dec 2026 by running the Worker handler with
  the flag on against the live read-only REST data, for all 2,703 URLs of the live `sitemap-complete.xml` plus
  probes): **none of the sitemap URLs**. The 14 `/{lang}/quote-request` URLs answer 301 (item 4). Probes that
  answer 404 (and render NotFound in React already today): `/en/careers`, `/en/terms`, `/en/search`,
  `/en/cookie-policy` (the real page is `/cookie-policy` without language), `/en/impressum` (the real pages are
  `/impressum` and `/de/impressum` etc.), `/en/services/surface-finish` (real slug: `surface-finishes`),
  `/en/blog/page/2` (no blog paging route yet). Any other unknown `/{lang}/...` URL, unknown service slug or
  missing article answers 404 as well. Non-language paths (`/EN/...`, `/xx/...`, `/`) are not affected.

### 2. One source of head tags: the Worker
- `src/components/SEOMeta.tsx` now sets only `document.title` (Helmet `<title>`). No canonical, hreflang, robots,
  description, Open Graph or JSON-LD from React any more. Removed the English canonical and hreflang of
  `ServicePage.tsx`, the JSON-LD of `ServicePage.tsx`, `Services.tsx` and `BlogPost.tsx`; `src/lib/schema.ts`
  (React JSON-LD builders, now unused) is deleted.
- Titles: `middleware/titles.ts` is used by the Worker (`middleware/meta.ts`) and by React (home, services index,
  service page, content pages, blog index, article, quote, not-found), so the client title on navigation equals
  the Worker title. The home fallback title no longer says "Welcome to MicronsHub" (it uses the home H1).
- `index.html`: removed the shell's own Organization JSON-LD (it carried the unconfirmed "4-9 day delivery"),
  replaced the "leading on-demand manufacturing platform ... connects you with" descriptions with neutral
  direct-manufacturer text, linked the web manifest and `theme-color`.
- Result, tested on every Worker document of the fixture set with the real `index.html`: exactly one canonical,
  one robots meta, 15 unique hreflang links (14 + x-default; articles list only their real translations plus
  x-default), one Organization, one BreadcrumbList.

### 3. Structured data (`middleware/schema.ts`)
- One Organization node per page (`@id https://www.micronshub.eu/#organization`), added by the handler on every
  Worker page: name, legalName MICRONS HUB DV Ε.Ε., logo, full PostalAddress (Industrial Area, Street B 4, 71601
  Heraklion, Crete, GR), vatID, GEMI identifier, telephone, email, ContactPoint, areaServed Europe. No sameAs (no
  confirmed profiles), no lead time (F-08 removed), no certifications. Facts live in `middleware/company.ts`.
- Service: provider by `@id`, areaServed Europe, serviceType, `hasOfferCatalog` from the row's `capabilities`
  (label and detail). The fake `InStock` Offer is gone. The i18n fallback (no row) has no catalog, because the
  fallback capability strings carry unconfirmed tolerance claims.
- WebSite: no SearchAction (there is no `/search`).
- Article: headline = article title (not the meta title), author Organization (Person only when a name is passed;
  the articles table has only `author_id`, see "left"), image only when the article has a real featured image,
  dateModified = `updated_at`. BreadcrumbList on articles and the home page too (every page now has one).
- FAQPage only where the same Q&A is visible: home, services, service pages, content pages; not on the legal
  pages (their crawler body no longer prints a FAQ either). About/Contact `mainEntity` points at the Organization
  instead of copying `structured_data.organization` from the row (that could form a second, unconfirmed one).
- Crawler footer legal line comes from `middleware/company.ts` (comma separated, no middle dots).
- Content-page renderer uses the localized canonical path in its breadcrumb and WebPage url.

### 4. Sitemap (`workers/ops/src/content/sitemap-xml.ts`, callers in `workflows/sitemap.ts` and `data-plane/functions/content.ts`)
- `/quote-request` dropped (238 static URLs instead of 252). The Worker (and `middleware.ts`) answer
  `/{lang}/quote-request` with **301** to `/{lang}/<localized quote slug>`, query string kept.
- Static lastmod = date of the page's own `content_pages` / `service_pages` row `updated_at` (read with
  `pageDatesFromRows`); the blog index takes its newest article; pages without a row (quote) have no lastmod.
  Never the build date any more.
- `<image:image>` for articles with a featured image and for the five service pages with a workshop photo.
- The v19 oracle tests now check "v19 plus exactly these differences" (`test/p5/content/sitemap-v20.ts`).
- `api/sitemap.js` (Vercel fallback) also drops `/quote-request`.

### 5. Headers (`workers/site/src/preview.ts`, `finalise`)
- Every answer: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Content-Security-Policy: frame-ancestors 'self'`, `Permissions-Policy: camera=(), microphone=(),
  geolocation=(), interest-cohort=()`. Set only when the handler did not set its own (storage objects keep their
  sandbox CSP). Tenant subdomains and custom domains get the same headers; `'self'` is per origin, so nothing they
  embed of their own breaks.
- HSTS: unchanged, only when the var `HSTS_VALUE` is set and only on the `SITE_ORIGIN` host. It is unset.

### 6. `/llms.txt`, `/manifest.webmanifest`
- `public/llms.txt`, generated from `middleware/llms.ts` (a test fails when they drift): direct-manufacturer
  description, home/services/quote/blog/contact URL per language, legal contact. Served as `text/plain`.
- `public/manifest.webmanifest`: name, theme `#23282B`, background `#FFFFFF`, icons `public/icons/icon-192.png`
  and `icon-512.png` (the logo mark cut from the existing `public/logo2.png`). Served as
  `application/manifest+json`, linked from `index.html`. Both are real files now, so they no longer soft-404.

### 7. robots.txt
- Old rules kept; added `Disallow: /customer`, `/partner`, `/rest/`, `/auth/`, `/storage/`, `/functions/`, plus
  `Allow: /storage/v1/object/public/` so public article and service images stay crawlable (the longer rule wins).

## Tests changed on purpose
- `test/fixtures/seo/cases.json`: the `/en/quote-request` document case removed (it is a 301 now; covered in
  `test/p2-seo-tech.test.ts`).
- `test/seo-soft404.test.ts`: flag-on answers carry the not-found body and noindex instead of the bare shell;
  `/en/quote-request` removed from the parent-document list.
- ops `sitemap-xml.test.ts`, `sitemap-workflow.test.ts`: v19 plus the deliberate differences; 238 static URLs;
  static lastmod from rows; compare-sitemap now reports "identical" for the next day's build.
- New: `workers/site/test/p2-seo-tech.test.ts` (22 tests: 404 classes, middleware mirror, redirect, head-tag
  uniqueness, schema, headers, llms.txt, manifest, robots).

## Checks run
- `cd workers/site && npx vitest run`: 37 files, 1,595 tests pass.
- `cd workers/ops && npx vitest run`: 178 files pass (2 skipped), 3,497 tests (19 skipped).
- `cd workers/shared && npx vitest run`: 60 files, 2,367 tests pass.
- `npm run cf:typecheck:all`: clean.
- `npx tsc -p tsconfig.app.json --noEmit | grep -c "error TS"`: 77 (baseline 77), none in touched files.
- `npx vite build`: OK (`dist/llms.txt`, `dist/manifest.webmanifest`, `dist/icons/` present).
- Frontend helper tests (`tests/frontend-api`): 17 files, 261 tests pass.
- `npm run test:node`: pass.
- Screenshots of the new not-found page (`/en/...` 1440, `/de/...` 390, missing article): title and H1 match the
  Worker copy.
- Live dry run: the handler with the flag on against live read-only REST for all 2,703 sitemap URLs (see item 1).

## Owner actions
- **M-21**: turn on real 404s when ready: KV `FLAGS` key `seo.strict_404` = `{"enabled": true}` (or var
  `SEO_STRICT_404="true"`). Safe per the dry run above; watch Workers Logs for `would_404` lines until then.
- HSTS: set `HSTS_VALUE` (e.g. `max-age=31536000`) only after confirming every subdomain is served over HTTPS.
  Add `includeSubDomains` only then; `preload` is a separate, hard-to-undo decision.
- Deploy order: `microns-ops` (sitemap builder) and `microns-site` (Worker) can go in any order; the next
  sitemap run after the ops deploy drops `/quote-request` and switches lastmod to row dates.
- In Search Console: resubmit `/sitemap.xml` after the first new run; expect the 14 `/quote-request` URLs to
  show as "Page with redirect".
- Confirm public profiles (LinkedIn, etc.) if any should go into Organization `sameAs`.

## Left / not done
- Article author as Person: the articles row has only `author_id`; the Worker cannot read a name without a
  public author field (e.g. `author_name` on articles or a public profiles view). `articleSchema` already accepts
  `authorName`.
- Blog paging (`/{lang}/blog/page/N`) does not exist; listed as a 404 probe. Belongs to the blog-paging item.
- `src/lib/service-pages.ts` still exports the now unused `useHreflangAlternates` (harmless).
- The SEO parity baselines (`cf:parity`) need fresh captures: titles, JSON-LD and the shell changed on purpose.
- Home copy still says "from one European supplier" (`mh_home_lead`); with the direct-manufacturer decision
  this should be reworded in the templates/copy step (not changed here: shared i18n key of the other lane).
- No new i18n keys in this step (`scripts/rebuild/i18n-fragments/p2-seo-tech.json` is `{}`); the not-found copy
  is a per-language table shared by Worker and React.

## Review (step `p2-seo-tech-review`, 13 December 2026)

Adversarial review of this step; details and check results in `docs/rebuild/notes/p2-seo-tech-review.md`.

Fixed:
- `middleware.ts` (Vercel mirror) answered **404 for every article and for education / legal notice / privacy
  policy when Supabase could not be asked** (no anon key, HTTP error, timeout) once `SEO_STRICT_404` is on. A
  failed lookup now stays a soft answer, as on the Worker (`io.state.degraded`). Test added.
- Not-found page did not follow the mockup (`NotFound.dc.html`): now H1 "This page does not exist", the two
  buttons (home page, quote) and an H2 "Pages people look for" with services, CNC machining, industries, blog and
  contact; no search field (there is no search route). Copy in `middleware/labels/notFoundLabels.ts` (14
  languages), links shared by the Worker body and React (`notFoundLinks`), so H1 and H2 match. Test added.
- The Worker's quote page meta description promised a quote "within 24 hours" and the about fallback called
  Microns Hub a "platform" with "state-of-the-art facilities" (unconfirmed, rule 8). Both now come from
  `middleware/labels/metaLabels.ts` (14 languages, neutral direct-manufacturer copy). Test added.
- `public/llms.txt` claimed "an engineer reviews each request" (staffing claim, unconfirmed): reworded.
- Language switch on an article went to `/{lang}/blog/<old-language slug>` and, with the redirect removed, ended
  on the not-found page: `BlogPost.tsx` now follows the article's translation in the new language when it
  exists (replace navigation), otherwise shows not-found.
