# Code map (15 Dec 2026, read-only survey by four readers; file:line refer to commit 148099e)

# routing

# Map: public routing, 404, redirects, sitemap and head in the site Worker

Repo root is `/home/user/on-demand-craft-greece`. I edited nothing.

## (1) Request path for a public page

**`workers/site/src/index.ts`**
- `fetch()` is at :127. It calls `installSiteData(env)` (:128), then `route()` (:81-124), then `finalise()` (:131).
- `route()` runs these steps in order:
  1. `matchRedirect(url)` at :86, from `redirects.ts`.
  2. `handleSitemap()` at :92, from `sitemap.ts`.
  3. `/api/*` at :102-103.
  4. The data plane at :108: `/rest/v1`, `/auth/v1`, `/storage/v1`, `/functions/v1`.
  5. `handleSeo(request, env, ctx)` at :113, from `seo/handler.ts`.
  6. Static: `serveFromAssets()` (:55-58), or `headFromAssets()` for HEAD (:66-79).
- **The root `middleware.ts` does not run on Workers.** It is the Vercel rollback copy. `seo/handler.ts` is a port of it that imports `middleware/{types,slugs,meta,inject,schema,legal,blog,renderers/*}` unchanged. Its Vercel matcher is at `middleware.ts:857-862`.
- In the Worker, Supabase URLs are never sent over the network.
  - The interceptor treats `https://cfjrtmtaitwzggzpkhxi.supabase.co` as a legacy origin (`workers/shared/src/data/constants.ts:11`).
  - `/rest/v1` is served from D1 (`DB`). Public storage objects come from R2 `STORAGE_FILES` (bucket `microns-storage`).
  - See `workers/site/src/data/inprocess.ts:1-20`.

**`workers/site/src/seo/handler.ts`**
- `handleSeo` is at :237. Signature: `createSeoHandler(opts).handleSeo(request, env, ctx): Promise<Response|null>`.
  1. `quoteRequestRedirectTarget` (:239-240) answers 301.
  2. `contentAliasRedirectTarget` (:243-244) answers 301.
  3. `parseRoute(pathname)` (:67-79) uses `LANG_PATH_RE` (:65), which is lower-case and lists all 14 languages. It strips one trailing slash, decodes each segment, then calls `resolvePageType`.
  4. A `null` route or type `other` goes to `softNotFound` (:247).
  5. Otherwise it fetches the shell with `fetchShell()` (:174-187) and runs the switch at :282-569.
  6. It renders with `rewriteHtml` and returns 200 (:571-585).

**Where the empty SPA shell (the 5,280-byte answer) comes from**
- Any `null` from `handleSeo` falls through to `env.ASSETS.fetch(request)` (`index.ts:57`, `:119`; `static.ts:87`).
- `workers/site/wrangler.jsonc:37-48` sets the assets to `html_handling: "none"`, `not_found_handling: "single-page-application"` and `run_worker_first: true`. So an unknown path gets `dist/index.html` with status 200.
- Source `index.html` is 4,547 bytes. The built `dist/` is not in the checkout, so I could not measure the 5,280-byte file. The test fixture `workers/site/test/fixtures/seo/shell.html` is 5,446 bytes.
- A non-language path never reaches the SEO handler's document logic. `languagePath()` (:83-91) returns `null`, so `softNotFound` returns `null` at :219.

**Flag `seo.strict_404`**
- `getFlag(env, key, fallback)` is at `workers/site/src/flags.ts:75`. It reads KV `FLAGS` (JSON `{"enabled":bool}`, cacheTtl 60).
- `strict404Enabled()` (`handler.ts:155-171`) races that read against `FLAG_READ_TIMEOUT_MS = 500` (:153). The fallback is the var `SEO_STRICT_404`, which is `"false"` at `wrangler.jsonc:100` and `:213`.
- `softNotFound(env, url, route, shell, degraded)` (:215-235) works like this:
  - It returns `null` for client routes (`isClientRoute`).
  - With the flag off, it logs `would_404` with an S-class from `soft404Class` (:118-127) and returns `null`, so the shell is served with 200. **This is the production behaviour today.**
  - With the flag on, it still returns `null` when the lookup was degraded or when `hasStaticFile` is true (`static.ts:77-81`).
  - Otherwise it returns `notFoundResponse(doc, lang)` (:197-206): status 404, `X-Robots-Tag: noindex`, and `rewriteNotFoundHtml` (`middleware/inject.ts:130-140`) with a robots noindex meta and no canonical or hreflang.
- The Vercel mirror is `middleware.ts:460-497`, driven by the env var only.
- The design notes are in `docs/rebuild/notes/p2-seo-tech.md:7-25` (owner action M-21 at :113).

**How the code decides that a page exists**
- `resolvePageType(lang, segs)` is at `middleware/slugs.ts:101-180`. It builds per-language `REVERSE` maps at :74-99, which accept the localized slug **and** the English slug in every language (:86-89).
- Rules by route type:
  - **Materials:** `isMaterialSlug` (:111-117).
  - **Services:** `rev.service` (:121-126). An unknown slug gives `null`.
  - **Blog:** any `blog`-type first segment means index (1 segment), category (3 segments with `BLOG_CATEGORIES`), or otherwise `blog-article` (:129-135).
  - **About, contact, our-work, industries:** treated as `content-page` (:140-145).
  - **`cookie-policy`, `terms`:** :149-151.
  - **`CONTENT_PAGE_SLUGS`:** :157-159 (`middleware/types.ts:31-35`).
  - **Multi-segment path whose first segment is a known type:** returns that type (:161-163). So `/en/about/x` and `/en/quote/success` render the **parent page with 200**.
  - **Any other single segment:** `content-page` with a database lookup (:175-177).
  - **Anything else:** `null`.
- After that, whether the page exists depends on the data:
  - an article row (`handler.ts:484`);
  - a content row (:463; the legacy fallbacks for industries, about, contact and our-work render even without a row);
  - a material (:473);
  - blog paging `outOfRange` (:361).
- The client-route exemptions are in `workers/site/src/seo/clientRoutes.ts`: `ROUTE_MAP_PATHS` (:12-31), `APP_ONLY_PATHS = ['/login']` (:36), and `isClientRoute` (:92-96).

## (2) Redirects and slug tables

**Step 1: `workers/site/src/redirects.ts` (before the SEO handler, status 308)**
- The `REDIRECTS` table is at :32-65.
  - RD-01 to RD-25 copy `vercel.json` byte for byte. RD-12 is a mojibake source kept on purpose.
  - RD-26 to RD-28 come from `src/components/SEORedirects.tsx`: `/csoffert`, `/enoffert`, `/pl/wykończenie-powierzchni`.
- `findRedirect` is at :78 and `matchRedirect(url): Response|null` at :85.
- Matching is exact and case-sensitive on the raw pathname and on the NFC-decoded pathname. There are no trailing-slash variants. The query string is kept.
- The client regex patterns (`SEORedirects.tsx:66`, `:73`) are not ported.

**Step 4: 301s inside `handleSeo`, mirrored in `middleware.ts:502-507`**
- `quoteRequestRedirectTarget(pathname)`: `middleware/slugs.ts:232-241`. `/{lang}/quote-request` goes to `/{lang}/<quote slug>`.
- `contentAliasRedirectTarget(pathname)`: `middleware/legal.ts:157-160`, which chains four functions:
  - `legalAliasRedirectTarget` (:57-67): `/de/impressum` and the `url_slug_impressum` value go to the legal-notice page.
  - `educationAliasRedirectTarget` (:93-102): `/de/bildung` and similar go to `/de/education`.
  - `rowLinkAliasRedirectTarget` (:142-151): the table in `middleware/data/rowLinkAliases.json`.
  - `renamedServiceRedirectTarget` (`slugs.ts:258-267`), using `RENAMED_SERVICE_SLUGS` (`slugs.ts:250-253`): `pl: obrobka-bluzy → sheet-metal`, `hu: frccsnyomas → injection-molding`.

**Slug tables per language**
- `SLUGS` in `middleware/slugs.ts:29-67`. `localizedPath(lang, type, extra)` is at :207-230 and `localizedContentSlug` at :190-205.
- Legal segments: `middleware/legal.ts:23-25` (only cs has overrides).
- Separate copies exist in `api/sitemap.js:52-67` and `workers/ops/src/content/sitemap-xml.ts:29-44`. There is also `src/i18n-url-slugs` (`URL_SLUGS`).

**Blog folder segment**
- `SLUGS[lang].blog` is `blogg` for sv and nb, `blogi` for fi, and `blog` for everyone else.
- Because the English `'blog'` is accepted in every language (`slugs.ts:89`), `/fi/blog/x` resolves to `blog-article(fi, x)`. The article lookup is by (fi, x), so it finds the row and answers **200**. The canonical is `/fi/blogi/x` (`localizedPath`, `handler.ts` blog-article arm, around :482-565). There is no redirect.
- React also routes `/:lang/blog`, `/blogg` and `/blogi` for every language (`src/App.tsx:186-196`).
- `/de/blogg/x` returns `null` and becomes a soft-404.
- The same English fallback applies to services: `/de/services/cnc-machining` gives 200 with a localized canonical.
- **Change here:** add a 301 to the canonical blog segment in `handleSeo` before `parseRoute`, as a sibling of `contentAliasRedirectTarget`.

## (3) Special paths as handled today

- **`/`:** not a language path, so the static step serves the shell with 200. The client redirects to `/en` or the saved language (`src/contexts/LanguageContext.tsx:136-154`). There is no server redirect.
- **`/{lang}/home`:** the single-segment fall-through gives `content-page('home')` (`slugs.ts:175`). `fetchContentPage(lang,'home')` finds the home row and renders it with **200** and canonical `/{lang}/home`, which duplicates the home page. This is from reading the code. It appears as a probe in `workers/site/test/seo-handler.test.ts:37`, but only parseRoute parity is checked there.
- **Trailing slash:** `/en/services/` renders the same as `/en/services` with 200 and a canonical without the slash. No redirect (`handler.ts:71`).
- **Upper-case language (`/EN`, `/En/about`):** no regex match, so the shell is served with 200.
- **Language-less `/blog`, `/services`, `/cookie-policy`, `/privacy-policy`, `/login`:** the shell with 200, unless a real file exists (directory index only when `DIRECTORY_INDEX_EMULATION`). React has routes for `/services`, `/privacy-policy`, `/login`, `/cookie-policy` and `/impressum` (`App.tsx:250-341`). `/blog` has no route and is redirected client-side by `LanguageContext`.
- **Change here** for all of the above: add a new branch in `route()` before step 4, or in `handleSeo` before `parseRoute`.

## (4) App routes and headers

- `/login`, `/customer/*` (`App.tsx:274-282`), `/partner/*` (:285-288), `/dashboard/*` (:297-336) and `/:lang/login` (:199, a client route) all get the static shell with 200.
- **No server-side `X-Robots-Tag` on these routes.** It is set only in two places:
  1. `finalise()` for preview hosts (`workers/site/src/preview.ts:149-150`, using `isPreviewHost` at :86-98);
  2. the strict-404 response (`handler.ts:204`).
- `robots.txt` disallows `/dashboard`, `/login`, `/customer`, `/partner` and others (`public/robots.txt`).
- **Change here:** `finalise()` in `preview.ts`, which is the single place every response passes through.

## (5) Sitemap

**Serving**
- `handleSitemap()` is at `workers/site/src/sitemap.ts:134-168` and `rewriteSitemapPath()` at :86-103.
- It runs `api/sitemap.js` unchanged through the Vercel shim:
  - `/sitemap.xml` → `handleMainIndex`: a `<sitemapindex>` pointing at `/sitemap-complete.xml` (`api/sitemap.js:376-388`).
  - `/sitemap-complete.xml` → `handleMain` (:233-311), which fetches `…/storage/v1/object/public/sitemaps/sitemap-complete.xml`. In the Worker that is R2 `microns-storage`, key `sitemaps/sitemap-complete.xml`.
  - If that object is missing or invalid, it builds a **legacy** urlset on the fly from REST (D1). That fallback has no images, no materials, no categories and no cookie or terms pages.
  - `/sitemap-index.xml` and `/sitemap-{lang}.xml` read the storage blobs `sitemap-index.xml` and `sitemap-<lang>.xml` (:314-353). The ops builder never writes those, so they may be stale or missing.
- Responses are edge-cached in `caches.default` for 1 hour, status 200 only.
- `robots.txt` advertises `/sitemap-complete.xml` (see `docs/rebuild/notes/sitemap-gsc.md`).

**Generation: `workers/ops/src/content/sitemap-xml.ts`**
- `buildSitemapXml(articles, {siteUrl, today, pageDates?, materialPages?}): SitemapBuild` is at :370-435. Output order:
  1. `STATIC_PAGES` (:53-71), 17 pages × 14 languages: home, services, the 6 service pages, industries, about, contact, our-work, quote, blog, education, legal-notice, privacy-policy.
  2. Material pages, via `materialEntries` (:339-365), `MATERIAL_PAGES` (:92-95), lastmod `MATERIAL_PAGES_LASTMOD` (:102).
  3. Blog category pages (:261-285).
  4. Articles, grouped by translation.
- **cookie-policy and terms are not listed.** Neither are `/quote-request` and `/login`.
- Images: `imageBlock` and `imageUrl` (:236-246) add one `<image:image>` per article with a featured image (amazonaws hosts are skipped by `isDeadImageHost`, :226) and per service page via `PAGE_IMAGES` (:139).
- Static lastmod comes from `pageDatesFromRows` (:153).
- Non-ASCII slugs are percent-encoded per segment by `encodeSitemapUrl` (:187-197, `encodeURIComponent(decodeURIComponent(seg))`), then XML-escaped by `escapeXml` (:177).

**Where it is stored and how it is regenerated**
- `workers/ops/src/workflows/sitemap.ts`, function `runSitemap` (:99-230).
- It is started daily by `content-daily` (`workflows/content-daily.ts:440-456`, `SITEMAP.create('sitemap-<date>')`) and gated by the flag `agent.content_daily`.
- It uploads through `p5.storage.upload('sitemap-complete.xml')` (:174). That goes to `{SUPABASE_URL}/storage/v1/object/sitemaps/…` with `SUPABASE_URL=https://data.microns.internal`, which ends up in R2 `microns-storage`.
- It also writes an R2 copy to `PRIVATE_FILES` at `sitemaps/sitemap-complete.xml` (:176).
- A regression guard sits at :158-167. In shadow mode the output goes to `phase5-shadow/…`.
- A manual trigger also exists: `generateSitemap` in `workers/ops/src/data-plane/functions/content.ts:467-500`, which writes `STORAGE_FILES` key `sitemaps/sitemap-complete.xml` (:80).

## (6) Head output in the Worker HTML

- `rewriteHtml(html, {meta, lang, canonicalPath, hreflangTags, jsonLdBlocks, bodyHtml, robots})` is at `middleware/inject.ts:31-77`. It replaces in place:
  - `<html lang>`, title, description (:35-40);
  - og:title, description, url, type and **og:image** (:42-51; `meta.image`, defaulting to `DEFAULT_IMAGE` in `middleware/types.ts:77`);
  - the twitter tags (:52-57).
- It then injects before `</head>` (:59-72):
  - the **canonical** (:60);
  - **hreflang** (built by `buildHreflangTags`, :11-18, or `contentPageHreflang` in `handler.ts:99-110`);
  - **robots** (default `index,follow,max-image-preview:large,max-snippet:-1`; the terms page uses `noindex,follow` from `middleware/renderers/legalPage.ts:117`);
  - `og:locale`;
  - one `<script type="application/ld+json">` per block (:69-71). The Organization block is always first (`handler.ts:572`).
- The SEO body goes in `<article id="seo-content">` (:80-124).
- **Supabase preconnect:** `index.html:34-35`, `<link rel="preconnect" href="https://cfjrtmtaitwzggzpkhxi.supabase.co" crossorigin>`.
- **Server-rendered `<nav aria-label="site">`:** `middleware/renderers/common.ts:25`, in `renderFooterLinks(lang)` (:11-26).

## (7) Tests and the SEO parity setup

**Site Worker tests** (`workers/site/test/`)
- `router.test.ts`, `redirects.test.ts` (compares against `vercel.json`)
- `seo-handler.test.ts` (parseRoute probes), `seo-soft404.test.ts`, `p2-seo-tech.test.ts` (404 classes, head uniqueness, headers, robots)
- `p2-blog.test.ts`, `p4-misc-pages.test.ts`, `p4-content-pages.test.ts`, `p4-materials.test.ts`, `p4-services.test.ts`
- `fix-slugs.test.ts`, `i18n-public-audit.test.ts`
- `sitemap.test.ts`, `seo-cache.test.ts`, `seo-d1-replay.test.ts`, `seo-parity.test.ts`, `rewrite-crosscheck.test.ts`
- Fixtures: `fixtures/seo/{cases.json,rest.json,shell.html,record.mjs}`

**Ops tests:** `workers/ops/test/p5/content/sitemap-xml.test.ts`, `sitemap-workflow.test.ts`, `sitemap-v20.ts`.

**Root tests:** `tests/middleware/smoke.mjs` (`cf:smoke`) and `tests/e2e/seo.spec.ts` (`cf:e2e`).

**Parity tool**
- `npm run cf:parity` runs `scripts/seo-parity.mjs`, an 8-line entry into `scripts/seo-parity/lib/cli.mjs`.
- Flags (:34-58) include `--generate-urls`, `--capture`, `--base`, `--candidate`, `--profile` (gate, full, sitemaps, redirects, variants, api), `--allow`, `--shell-file` and `--sitemap-file`.
- The allow list is `scripts/seo-parity.allow.json` (AL-001 and onward).
- The tool's own tests are in `scripts/seo-parity/test/*.test.mjs`. It is used in CI by `.github/workflows/cf-preview.yml` and `cf-site-production.yml`.
- The notes say the baselines need fresh captures (`p2-seo-tech.md:129`).
- `scripts/seo-audit` does not exist.

## Where to change things

| Change | Where |
|---|---|
| Real 404 | Set the KV flag, or change the `softNotFound` exemptions in `handler.ts:215-235` |
| Language-less, upper-case, trailing-slash or `/home` redirects | `route()` in `index.ts` before step 4, or `handleSeo` before `parseRoute` (:245) |
| Canonical blog and service segment 301s | Next to `contentAliasRedirectTarget` in `middleware/legal.ts:157` |
| Parent-document 200s for extra segments | `slugs.ts:161-163` |
| noindex on app routes | `preview.ts finalise()` |
| cookie-policy and terms in the sitemap | `STATIC_PAGES` in `sitemap-xml.ts:53-71` (and `STATIC_URL_COUNT`, which the guard uses) |
| Preconnect tag | `index.html:35` |
| Nav label | `common.ts:25` |


---

# content

# Content engine map: workers/ops (read-only)

Root: `/home/user/on-demand-craft-greece/workers/ops`. All paths below are relative to it unless they start with `/` or with `middleware/`, `src/pages`, `supabase/` or `workers/site` (those are relative to the repo root).

## 1. English generation: generate-en.ts and generate-prompt.ts

`generate-en.ts` holds pure helpers only. It never calls the model and never saves anything. The orchestration is in `src/workflows/content-daily.ts`.

**From title to saved row (workflow path)**
- Title: `enqueue` calls rpc `enqueue_next_article` (content-daily.ts:267-271). `claim` calls rpc `get_next_queue_job` (:280-285). In shadow mode it takes the oldest `article_titles.processed=false` row instead (:288-296).
- `generateEnglish(p5, db, job, o)` at content-daily.ts:523-570:
  - reads `article_titles`, throws `NonRetryableError('title_missing'|'title_processed')`
  - `fetchSiloNeighbors(db, silo, id)` (generate-en.ts:63)
  - `rotationIndices(db)` (:90): serviceIndex = count mod 3, quoteIndex = count mod 5, over published EN articles
  - `renderGeneratePrompt()` (:97), which uses `generatePromptValues()` (generate-prompt.ts:325) and `renderTemplate()` (template.ts)
  - `p5.textLlm.anthropic({model: flag.model (default 'claude-sonnet-5', generate-en.ts:30), maxTokens 16384, timeoutMs 310000, gatewayTimeoutMs 300000})`
  - `parseMasterArticle(text, title)` (generate-en.ts:145)
  - `generateSlug(title)` (:277)
- Step config: `GENERATE_STEP` = 3 attempts, 5 min apart, 10 min timeout (content-daily.ts:84).
- `publishEnglish(db, g)` at content-daily.ts:573-605 inserts into `articles` with these columns: `title, slug, content, excerpt, language:'en', status:'published', meta_title, meta_description, translation_id` (a new UUID).
  - A 23505 on (slug, language) returns the existing row.
  - **Not written:** `featured_image`, `featured_image_alt`, `author_id`, and `faqSchema`. The FAQ schema is parsed, then dropped: there is no faq column in `migrations/0001_schema.sql:90-110`.
- After publish:
  - `publish-en-log` inserts `article_generation_logs.summary_data` (:350-364)
  - `publish-en-done` sets `article_titles.processed=true, processed_at` and calls rpc `mark_queue_job_completed` (:365-369)
  - `seo-purge-en` (:374)
- On failure: rpc `mark_queue_job_failed` and a Telegram alert (:323-333).
- Second caller: dashboard `/functions/v1/generate-daily-article`, in `src/data-plane/functions/content.ts:317-465` (parse at :404, `publishEnglish` at :418, same columns).

**Where meta title, description and excerpt are cut** (generate-en.ts:199-211)
- Code-fence stripping happens at :199-202. When the string contains `"content":` it falls back to `substring(0,160).split('
')[0]`.
- Return values: `excerpt.substring(0,160)`, `metaTitle.substring(0,80)`, `metaDescription.substring(0,160)`. These are hard cuts: no word boundary and no ellipsis.
- The meta title default is `${title} | Microns Hub` (:168, :179).
- The prompt asks for "Max 60 chars | Microns Hub" (generate_en.v1.md:74).
- **Change here:** :206-208.

**cleanHtmlContent** (generate-en.ts:232-274)
- Link spacing: :237-253, using `inTableCell` at :214.
- Empty td/th: :255-256.
- **Text-node trim: :258-265.** `beforeTrim.replace(/(>)([^<]+?)(<)/g, …)` replaces every text node with `content.trim()`. This deletes the spaces between a text node and inline tags (`<strong>`, `<em>`, `<code>`): `word <strong>x</strong> more` becomes `word<strong>x</strong>more`. Only `<a>` gets its spaces back, at :237-253, which runs earlier. The pre/code guard uses `beforeTrim.indexOf(match)`, the first occurrence rather than the match offset. That is kept on purpose to match the live code (comment at :258-259).
- Double-space collapse: :267-271.
- After cleaning, `parseMasterArticle` removes every `<h1>` (:194-196) and collapses `\s{3,}` (:197).
- **Change here:** :261-265, for example trim only leading/trailing whitespace that touches block tags.
- This breaks the oracle test `generate-en.test.ts:88-101` ("equals the live clean-up").

**Internal-link candidates passed to the prompt**
- Silo neighbours: at most 2 of the last 20 published EN articles whose title matches exactly one `article_titles` row of the same silo (generate-en.ts:63-87). Formatted as `- Title: "…" (Link: /en/blog/<slug>)` (generate-prompt.ts:309-314). With none, the text is "No related articles available yet…".
- One rotated service from `SERVICE_PAGES` (generate-prompt.ts:289-293): cnc-machining, sheet-metal, injection-molding.
- Hard-coded in the prompt: `/en/services` and `/en/quote` with one of `QUOTE_TEXTS` (:295-301), at generate_en.v1.md:26-32.
- No sitemap or full article list is given to the model.

**Prompt ID and LOCK.json**
- `GENERATE_PROMPT_ID = 'content_daily.generate_en@v1'` (generate-en.ts:29). It is sent as `meta.prompt` and is only telemetry.
- The hash check is `test/p5/content/prompts.test.ts`:
  - :59-63: `LOCK.json` keys must equal the `.md` files, and the file list must equal exactly `['generate_en.v1.md','translate.v1.md','translate_table.v1.md']`.
  - :65-72: sha256 of each file must equal `LOCK.json`, and the text must be **byte-equal to the template literal extracted from `supabase/functions/generate-daily-article/index.ts` and `supabase/functions/translate-article/index.ts`** (:48-54).
  - :75-90: the placeholder lists are pinned.
- `template.ts:354-362` throws on a missing or unused value.
- A new prompt means:
  1. add `generate_en.v2.md`
  2. add its hash to LOCK.json
  3. update prompts.test.ts:62 and the SOURCES/placeholders checks, because v2 has no live source
  4. change the import in generate-en.ts:25 and `GENERATE_PROMPT_ID`
  5. if placeholders change, update `generatePromptValues`

**Oracles** (`test/oracles/`, "TEST-ONLY ORACLE … never imported by src/")
- `generate-daily-article.v36.ts`, `translate-article.v81.ts`, `fix-article-links.v15.ts`, `generate-sitemap.v19.ts`, `fake-supabase.ts`.
- They are used by `test/p5/content/{generate-en,translate,fix-links,sitemap-xml,sitemap-workflow,gemini-chain}.test.ts`. Any behaviour change to the parser, cleanup, localizeLinks, fix-links transforms or SERVICE_SLUGS fails those equality tests. Example: fix-links.test.ts:48 asserts `SERVICE_SLUGS` equals the oracle's.

## 2. translate.ts

Entry point: `translateToLanguage(original, langName, langCode, deps)` at :267-431.
- `deps.call(prompt, 'main'|'table')`, `deps.now()`, `deps.sleep()`.

**Steps**
1. **Table placeholders** (:271-285). Tables are numbered from the last one: the last table becomes `<!--TABLE_0-->`, and `tableBlocks` is unshifted, so `tableBlocks[0]` is the first table with placeholder `TABLE_{n-1}`. The exact restore (:337-339) is correct. The tolerant fallbacks (:341-367) use the array index `i`, not the placeholder number, so with 2 or more tables a mangled placeholder restores the wrong table. The emergency rules (:369-406) can dump `tableBlocks[0]` into any leftover marker. This is an inherited live bug, pinned by the oracle.
2. **Main call** with `renderTranslatePrompt` (:107; `translate.v1.md`, 8 placeholders). The delimiter parse `===TITLE/SLUG/CONTENT/EXCERPT/META_TITLE/META_DESCRIPTION/END===` (:291-313) uses `extractBetween` (:251).
   - Content under 100 chars after the fallback throws `TranslationRejectedError` (:307-309); under 200 chars it throws (:320-322).
   - The length ratio below 0.5/0.6 only warns (:316-319).
   - **There is no check that `===END===` was reached.** A Gemini answer truncated at 8192 output tokens still saves.
3. **Meta cut** (:325-327): adds `| Microns Hub` if missing, then cuts title > 70 to `substring(0,67)+'...'` and description > 160 to `substring(0,157)+'...'`. Line :328 removes `/dashboard` anchors together with their text.
4. **localizeLinks(content, langCode)** at :74-84, using `SERVICE_SLUGS`:
   - `/en/quote`
   - `/en/services/{cnc-machining,sheet-metal,injection-molding}`
   - `/en/services`
   - **:82: `href="/en/blog/` becomes `href="/<lang>/blog/`.** The slug stays English, and so does the segment. `blog` is used for sv/nb/fi even though the site's `middleware/slugs.ts:55,59,61` uses `blogg`/`blogi`. slugs.ts:89 seems to accept `'blog'` as an alias; I did not check this further.
   - The quote repair is at :330-331.
5. **Tables**: cells are sent to `renderTablePrompt` (:121; `translate_table.v1.md`, separator `
---CELL---
`) in chunks of 80 (:203-249), with a 500 ms pause between chunks. This is skipped if the main call took more than 90 s (:409-411). Any failure keeps the English tables (`tablesTranslated:false`).
6. `repairBrokenTables` (:447).

**Model**: there is no model in translate.ts itself. The consumer injects `callGemini` (`src/content/gemini-chain.ts:293`):
- chain `gemini-2.5-flash-lite → 2.5-flash → 2.0-flash → 2.0-flash-lite → flash-latest`
- temperature 0.3, maxOutputTokens 8192, 90 s per call
- 500/503: retry the same model after 3 s and 6 s
- 429/404/other 5xx/timeout: next model
- all models failed: `GeminiOverloadedError`
- other failure: `GeminiCallError`
- The text is returned whatever the finish reason (:226).

**Saving and failures**: `src/queues/translations.ts` `handleTranslation` (:108-302).
- Run key `content_daily.translate:<tid>:<lang>:<for_date>`.
- Skip paths:
  - flag off or 'translate' not in steps: ack, 'skipped' (:155)
  - shadow: ack, 'skipped' (:156)
  - row exists: 'skipped' (:160)
  - master missing: ack, 'failed' (:169)
- Insert (:211-223): `title, slug, content, excerpt, language, status:'published', meta_title, meta_description, translation_id, featured_image, featured_image_alt` (the last two copied from the master).
- 23505 with no group row: Telegram alert, ack, run 'failed' `slug_conflict`. The backfill then holds the pair for 7 days (:224-231).
- IndexNow (:235).
- `translations-done` event: only for origin 'daily', and only when all 13 languages are present (:243-255).
- Errors:
  - overloaded: `retry({delaySeconds:120*attempts})`
  - other errors: `retry()`
  - 6th delivery: run 'failed', Telegram alert, `retry()` sends it to `translations-dlq` (:281-301)
- Second caller: dashboard `/functions/v1/translate-article`, `content.ts:524-700`. It translates 3 at a time with a 240 s budget and queues the rest with origin `'manual'` (:683).

## 3. fix-links.ts

- `buildSlugMapping(db)` (:189): paged reads giving englishSlug → {lang: slug}.
- `fixLinksInContent(content, lang, mapping)` (:251-337):
  - the same service/quote localisation as translate
  - blog links matching `/[a-z]{2}/blog/<slug>` are rewritten to `/<lang>/blog/<translatedSlug>` (:263-284). This only matches the `blog` segment and always writes `blog`, never `blogg`/`blogi`.
  - spaces are added around `<a>` outside tables (:286-333)
  - `addTargetBlankToInternalLinks` (:212) adds **`target="_blank"` to every internal blog/services/quote link**
- `fixLinksForLanguage(db, lang, mapping, {write, pageSize=200})` (:350-372): a row is written only when `linksFixed>0`. Changes that are only spacing or target are not written.

**Callers**
- Nightly: content-daily steps `fix-links-<lang>` for the 13 languages (content-daily.ts:428-438). `FIX_LINKS_STEP` = 6 tries, 10 min each (:86).
- HTTP: `POST /functions/v1/fix-article-links`.
  - Route path: browser → microns-site `workers/site/src/data/route.ts`, which forwards `/functions/v1/*` over the OPS service binding to `src/data-plane/app.ts:126-130`, then `registry.ts:52`, then `content.ts:295-315`.
  - Staff only. Body `{translation_id}` calls `fixGroup` (:132), which covers the whole group including EN and wraps it in `closeOpenTables`. Body `{fix_all:true}` calls `fixAll` (:157), all 13 languages.
  - The dashboard "Fix Links" button is `src/pages/dashboard/BlogEditor.tsx:488-530` (`handleFixLinks`, sends `{translation_id}`), at :1153.
- There is no separate cron for fix-links.

## 4. content-daily.ts workflow

**Steps** (header :5-25): `open-run` → `flag` → `enqueue` → `alert-no-titles` | `claim` → `generate-en` (`generate-en-usage`, `mark-failed`, `alert-generate-failed`) → `shadow-en` | `publish-en`, `publish-en-log`, `publish-en-done`, `seo-purge-en` → `fan-out` → `wait-translations` → `fix-links-<lang>` ×13 → `sitemap` → `seo-purge` → `report` → `close-run`.

**Schedule**
- There is no dedicated wrangler cron: wrangler.jsonc:191-193 has only `* * * * *` and `*/10 * * * *`.
- The table is `src/cron/schedule.ts:54`: `content-daily '0 7 * * *'` UTC, gated by flag `agent.content_daily` with `!sitemapOnly`. Catch-up is 60 min.
- It is started in `src/cron/run-schedule.ts:220-222` as instance `content-daily-<date>`.

**Pause**: flag `agent.content_daily` (`src/content/flag.ts:25`, `snapshotFlag` :41).
- Source of truth is the `public.feature_flags` table, mirrored to KV `FLAGS` every minute (`src/cron/flags-sync.ts`).
- `readFlag` (`src/agents/flags.ts:69`) has a 30 s cacheTtl and fails closed.
- Options:
  - `enabled:false` stops new runs, halts running ones at the next side-effecting step (`mustHalt`, flag.ts:59), and makes **queued translation messages ack as 'skipped'**. Those are lost until the backfill re-plans them.
  - To pause only generation, set `value.steps` to `["translate","fix_links","sitemap"]`. Exactly `["sitemap"]` switches to the sitemap-only job at 09:00.
  - `mode:'shadow'` writes only to R2.
- Other value fields: `model`, `backfill_per_language_per_day` (default 5, backfill.ts:21/134), `shadow_generate`.
- There is no `flag.ts` env var. The flag lives in KV.

**Dispatch, and where translations can be lost**
- `fan-out` (:386-410) builds 13 'daily' messages (`TARGET_LANGS`) plus `planBackfill` (cap per language), then `env.TRANSLATIONS.sendBatch` in batches of 100.
- Consumer `src/queues/translations.ts`, config wrangler.jsonc: `max_batch_size 1, max_retries 5, retry_delay 120, max_concurrency 3, dead_letter_queue translations-dlq`. That is 13 + up to 65 backfill messages through 3 slots.
- Loss points:
  1. Flag off or shadow while messages are queued: ack 'skipped' (translations.ts:155-156).
  2. `slug_conflict`: ack, no row, held 7 days (:228-231).
  3. 6 failed deliveries go to the DLQ (:284-292). Nothing replays the DLQ; only the next day's backfill re-queues.
  4. Concurrent duplicate ack within 30 min (:135-141).
  5. Gemini 8192-token truncation is saved as is.
  6. Tables stay English if the main call took more than 90 s.
  7. `wait-translations` waits up to 6 h (:74, :417-424). If any language fails, the event never fires, and fix-links and sitemap run only after the 6 h timeout. Translations finishing after fix-links keep English blog slugs until the next day.
  8. `translations-done` delivery errors are only logged (:251-253).
- Limits: `cpu_ms 300000` (wrangler.jsonc:56-57). There is no rate-limit binding for Gemini; it relies on the chain and the 120 s × attempts backoff.

## 5. SERVICE_SLUGS (languages.ts:36-50)

- Users: `translate.ts:75` (`localizeLinks`), `fix-links.ts:109` (`fixLinksInContent`), tests `fix-links.test.ts:48` (equality with the oracle), and the oracles.
- It is **not** shared with the site's `middleware/slugs.ts:29-66` (`SLUGS`). Differences:
  - fi site uses `cnc-työstö`/`levytyöstö`; the engine writes `cnc-tyosto`/`levytyosto`.
  - Blog segment: sv/nb/fi use `blogg`/`blogi` on the site.
- `RENAMED_SERVICE_SLUGS` (slugs.ts:250) covers pl and hu only.
- `blogSegment()` (languages.ts:141) is used only for IndexNow URLs.

## 6. Briefly

- **backfill.ts**:
  - `englishMasters` (:42): published EN articles with translation_id, oldest first
  - `presentLanguages` (:53)
  - `recentPairOutcomes` (:77): failed translate runs in the last 7 days; slug_conflict pairs are held, other failures go last
  - `planBackfill` (:99): pure, cap per language, excludes today's group
- **indexnow.ts**: `translationUrls` (:153) gives the EN URL plus `/<lang>/<blogSegment>/<slug>`. `submitIndexNow` (:160) POSTs `<base>/indexnow` and returns `'not_configured'` without `INDEXNOW_KEY`. It never throws.
- **seo-purge.ts**: KV `SEO_CACHE` keys `seo:v1:list:<lang>` and `seo:v1:translations:<tid>`. `purgeSeoKeys` (:199) is best effort.

## 7. Tests and how they run

- T1: `npm test`, which is `vitest run` with `vitest.config.ts`. Node environment, includes `test/**/*.test.ts`. `.md` files load as text through the `wranglerRules` plugin; `cloudflare:*` modules are stubbed from `test/helpers/`.
- Content tests in `test/p5/content/`:
  - `prompts.test.ts` (LOCK and hash)
  - `generate-en.test.ts`, `translate.test.ts`, `fix-links.test.ts`, `gemini-chain.test.ts` (against the oracles)
  - `content-daily.test.ts` (FakeStep: full day, no_titles, failed generation, 6 h timeout, flag off or mid-run, shadow, 23505)
  - `translations-consumer.test.ts`, `backfill.test.ts`
  - `sitemap-*.test.ts`
  - helpers: `fixtures.ts`, `helpers.ts`
- Also relevant: `test/data-plane/functions/content.test.ts` (the HTTP routes), `test/data-plane/functions/router.test.ts`, `test/p5/kernel/run-schedule.test.ts`, `test/p5/kernel/contracts.test.ts:78` (pins the `'0 7 * * *'` schedule entry).
- T2 (real workerd): `npm run test:integration:jobs`, which runs `vitest.t2.jobs.config.ts` over `test/t2-jobs/p5-content.jobs.ts`. It uses the `CONTENT_WAIT_TIMEOUT_S` var to shorten the wait.
- `eval/` holds RFQ samples only; there are no content evals.


---

# data

# Data layer and deploy of data changes: technical map (read-only; no files changed)

## (1) D1 schema (`workers/ops/migrations/0001_schema.sql`, generated, 1861 lines)

**`articles`** is at lines 90-114. Columns:
- `id` TEXT PK (uuid default), `title` NN, `slug` NN, `content` NN, `excerpt`
- `language` NN default 'en', `featured_image`, `status` NN default 'draft', `meta_title`, `meta_description`
- `author_id` (FK to **`auth_users`(id)**, line 113), `created_at`, `updated_at` (canonical-ts defaults), `featured_image_alt`
- `translation_id` TEXT (uuid default, line 105), `posted_to_facebook` / `posted_to_linkedin` (0/1 CHECK), `facebook_post_id`, `linkedin_post_id`, `social_posted_at`
- `UNIQUE(slug, language)` (`articles_slug_language_key`)
- Indexes at 1702-1705: `idx_articles_slug_lang`, `_social_status`, `_status`, `_translation_id`

**Missing from `articles`:** `faq_schema` and `published_at` do not exist. The only `*_published_at` column is `funded_startups.article_published_at` (line 247). There are no SQLite triggers. Instead, `updated_at` is set by the engine hook H-upd (`workers/shared/src/data/hooks.ts:394` `updatedAtTables`). Raw migration SQL does not fire it, so your SQL must set `updated_at` itself.

**No `authors` table.** Authors are `auth_users` rows (line 74).

**`content_pages`** is at lines 204-225:
- `id`, `slug` NN, `language` NN, `localized_slug`, `title` NN, `meta_description` NN, `h1` NN, `tagline`, `lead_paragraph` NN
- JSON TEXT with `json_valid` CHECK: `sections`, `faq`, `cross_links`, `internal_links`, `structured_data` ('{}')
- `schema_type`, `status` default 'published', `created_at` / `updated_at` NN
- `UNIQUE(slug, language)`

**`service_pages`** is at lines 825-852:
- `id`, `slug`, `language`, `localized_slug`, `title`, `meta_description`, `h1`, `tagline` NN, `lead_paragraph`
- JSON columns: `capabilities`, `applications`, `materials`, `tolerances`, `process_steps`, `lead_times`, `faq`, `differentiators`, `cross_links`, `internal_links`, `schema_offer` (nullable JSON)
- `status` CHECK in ('draft', 'published', 'archived'), timestamps, `UNIQUE(slug, language)`
- Indexes at lines 1766-1767

## (2) Schema generator and the access policy

**`scripts/phase7/schema/generate.mjs`** is deterministic and never reads a database.
- Inputs: `live-structure.json`, `additions.json` (keys: tables, columns, indexes, conflict_aliases, views, dropped_indexes, seed, rpc_types), and `changes/000N_<name>.json`.
- Outputs (lines 95-108): `0001_schema.sql`, `0002_seed.sql`, `000N_<name>.sql` per change file, `workers/shared/src/data/schema.generated.ts` (`SCHEMA`, version `'0002_seed+72d425aff426'`), and `src/integrations/supabase/types.ts`.
- Modes: write, `--check`, `--freeze`.
- **Do not exist yet:** `scripts/phase7/schema/changes/` and `frozen.json`.

**New table:** add a change file `changes/000N_<name>.json` with `{"description", "operations":[{"op":"create_table","table":{<additions.json table shape>}}]}`. Only additive ops are allowed: `create_table`, `add_column`, `create_index`, `insert_rows` (header at lines 16-23).
- Numbering is checked in `readChanges` (lines 71-93): it starts at 0003, has no gaps, and skips numbers taken by data migrations. The next schema change would be **0007** (or 0008 if a 0007 data migration lands first).

**Default-deny policy:** `workers/shared/src/data/policy/rules.ts`.
- Header lines 1-9: a table that is not listed, or has `exposure:'server'`, is service-principal only and gets 42501.
- `browser()` at line 153, `SERVER` at line 157, `PUBLISHED_ONLY = browser({select:{anon:PUB}})` at line 187, `export const RULES` at line 208.
- `articles` (lines 225-230): select is `anon: status='published'` or `staff: true`; insert, update and delete are staff only. `content_pages` and `service_pages` use `PUBLISHED_ONLY` (lines 231-232).
- Classes are in `policy/classes.ts`. The service principal holds every class.
- Column guards are in `policy/guards.ts:164` `COLUMN_GUARDS`. There is none on articles.
- Masks are in `policy/masks.ts` (only `app_settings.value` and `marketing_sender_accounts.provider_config`).

**A new table must also be added to:**
- `RULES`, because `workers/shared/test/data/policy/rules.test.ts:47-48` requires `Object.keys(RULES)` to equal `Object.keys(SCHEMA.tables)`.
- `workers/shared/test/data/policy/policy-matrix.expected.json`, because `matrix.test.ts:139` checks the oracle tables.

**Data-only migrations: register `0007_*.sql` like this.**
1. Add `"0007_<name>.sql": "<description>"` to `scripts/phase7/schema/data-migrations.json`.
2. The file may not contain `CREATE`, `ALTER`, `DROP` or `PRAGMA` (`DDL_LINE_RE`, line 46; `dataMigrationProblems`, line 150).
3. If it is not listed, `unexpectedMigrations` (line 141) fails `--check`.

Tests that enforce this:
- `scripts/phase7/test/schema.test.mjs:1034` runs `generate.mjs --check` against the repo. Line 1210 tests the data-migration mechanism.
- `scripts/phase7/test/reset-schema.test.mjs:69-71` asserts that `d1_migrations` holds every `\d{4}_*.sql` in order.
- `scripts/phase7/test/fixtures/helpers.mjs:239-246` applies every migration to node:sqlite.
- `workers/shared/test/helpers/sqlite-driver.ts:25-31,183` (`opsMigrations`, `db.exec`) applies every migration to an empty schema. All ops/site/shared tests use it, so your UPDATEs must run cleanly on empty tables.
- `workers/ops/test/config.test.ts:473-479` only checks 0001 and 0002.
- Your builder's own test (pattern in item 5). Builders 0003, 0004 and 0006 have no test in `test:node`.

## (3) Applying migrations on deploy

`cf-deploy-main.yml` runs on push to main.
- Job `changes` (lines 42-79): `migrate=true` when files under `^workers/ops/migrations/` changed. `ops=true` for `workers/ops|shared`, `api/`, `lib/` or `package-lock.json`.
- It calls `cf-ops.yml` with `deploy:true` and `migrate` (lines 81-88). The site deploys afterwards (`cf-site-production.yml`, action release).

`cf-ops.yml` steps, in order:
1. typecheck, `npm test` in `workers/ops` (lines 106-112)
2. `build:dry` (line 114)
3. Line 118, `if: inputs.deploy && inputs.migrate`, in `workers/ops`:
   ```
   npx wrangler d1 migrations list microns-db --remote | tee "$RUNNER_TEMP/migrations.txt"
   npx wrangler d1 migrations apply microns-db --remote
   ```
4. `wrangler deploy` (line 128)

Secrets used: only `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (repository level). Wrangler is 4.145.0.

**Neither workflow runs** `cf:p7:tools`, `test:node`, the shared/site tests, or `generate.mjs --check`. `cf-preview.yml` runs only the site's `npm test`.

**D1 statement-size limit:** CI has no check. The 100,000-byte limit is enforced only by:
- `D1_MAX_STATEMENT_BYTES` in `workers/shared/src/data/constants.ts:71` (engine builder)
- `sqlite-driver.ts:20,89` (prepared statements only; not migrations, which go through `exec`)
- `scripts/phase7/lib/sqlgen.mjs:11` (`STATEMENT_MAX_BYTES = 90_000`, `FILE_MAX_BYTES = 2_000_000`)
- The per-builder test (`build-article-translations-migration.test.mjs:79-81`)

Migration files contain no BEGIN/COMMIT (D1 runs the file as one batch).

**R2 bindings** (`wrangler.jsonc`):
- ops (lines 123-127): `PRIVATE_FILES` = `microns-private` and `STORAGE_FILES` = `microns-storage`, both `jurisdiction: eu`
- site (lines 71-73 and 198-199): same buckets
- mail (line 38): `PRIVATE_FILES`
- D1 is `microns-db`, id `bfed8eda-35bd-4c8a-8e37-aeba9a4c94de`. `migrations_dir: "migrations"` is set only on ops (line 113).

**Exporting `articles` to R2 before migrations: yes, it looks feasible.** The same `CLOUDFLARE_API_TOKEN` is documented in `p7-data-copy.yml:15` as "microns-ci (D1 Edit, Workers R2 Storage Edit, Workers KV Edit)". `cf-r2-cors.yml:44` already runs `wrangler r2 ... --jurisdiction eu`, and `scripts/phase7/storage-copy.mjs:9` uses `wrangler r2 object put microns-storage/... --remote --jurisdiction eu`.

Change here: insert a step in `cf-ops.yml` between line 114 and line 118, under the same `if`:
```
npx wrangler d1 export microns-db --remote --table articles --output "$RUNNER_TEMP/articles.sql"
npx wrangler r2 object put "microns-private/backups/d1/articles-$GITHUB_SHA.sql" --file "$RUNNER_TEMP/articles.sql" --remote --jurisdiction eu
```
- Use `microns-private`, not `microns-storage`, which is served publicly under `/storage/v1/object/public`.
- Caveat: `d1 export` blocks the database while it runs.
- D1 Time Travel is an alternative; nothing in the repo uses it.
- No existing workflow uses `d1 export`.

## (4) REST read and write paths

**Routing:**
- `workers/site/src/data/route.ts` forwards `/rest/v1`, `/auth/v1`, `/storage/v1` and `/functions/v1` to microns-ops through the `OPS` service binding.
- Server code inside the site (SEO handler) uses an in-process engine (`workers/site/src/data/inprocess.ts`).
- Ops detects data paths at `workers/ops/src/index.ts:129`. Both use `handleRest(request, path, o)` in `workers/shared/src/data/rest.ts:96`, with the engine in `data/engine.ts` and writes in `data/write/*.ts`.

**Public columns:** policy is row-level only. Anonymous users see **every column** of `articles` where status = 'published' (content, author_id, social ids included), and every column of published `content_pages` / `service_pages`. No column guard or mask applies to these tables.
- The SEO reader asks for `ARTICLE_SELECT` (`workers/site/src/seo/supabase.ts:71`): `title, slug, meta_title, meta_description, excerpt, featured_image, featured_image_alt, language, created_at, updated_at, translation_id, content`.
- The other reader queries are at lines 221, 247, 275, 303, 323, 384 and 436.

**Save in `BlogEditor.tsx`:** `handleSave` (lines 593-730) calls supabase-js directly. There is no RPC.
- Update: `.from('articles').update({...formData, content, status, author_id, updated_at}).eq('id', id)` (lines 678-682). This is `PATCH /rest/v1/articles?id=eq.<id>` with the staff user's bearer.
- English articles also run `.update({featured_image, featured_image_alt}).eq('translation_id', …).neq('id', id)` (lines 685-694).
- New articles: `.insert([articleData]).select().single()` (line 702).
- The only client-side validation is that title and content are not empty (line 594).

**Where a server-side guard could go:**
- (a) **Best fit:** `HOOKS.articles` in `workers/shared/src/data/hooks.ts:383`.
  - Use `beforeInsert(row)`, and `updateSet(patch)`, which is called on every UPDATE and upsert. Throwing `RpcError` becomes a pg error (`write/defaults.ts:52` `callHook`).
  - It applies to **all principals, including the service principal**, so it also covers fix-links, content-daily and translate-article.
  - You must update `workers/shared/test/data/hooks.test.ts:41`, which pins `Object.keys(HOOKS)`.
- (b) `COLUMN_GUARDS.articles` in `policy/guards.ts:164`. This covers non-service principals only, so the dashboard but not the functions.
- (c) `write/update.ts` / `write/guard.ts`, the generic update path.

**Fix Links button:**
- UI: `BlogEditor.tsx:1146-1161` → `handleFixLinks` (line 488) → `POST ${dataBaseUrl()}/functions/v1/fix-article-links` with `{translation_id}`.
- Registry: `workers/ops/src/data-plane/functions/registry.ts:52`.
- Handler: `createContentFunctions().fixArticleLinks` (`workers/ops/src/data-plane/functions/content.ts:296`). It does `roleGate(fc,'STAFF')`, checks for a UUID, then:
  - calls `fixGroup(db, tid)` (line 132): `buildSlugMapping`, then `fixLinksInContent(closeOpenTables(...))`, then `db.update('articles', {content}, id)`
  - or calls `fixAll` (line 157), which runs `fixLinksForLanguage` per `TARGET_LANGS`
- Link logic: `workers/ops/src/content/fix-links.ts`. `slugMappingOf` at line 25, `buildSlugMapping` at 44, `fixLinksInContent` at 106 (regex rewrites of `/en/quote` and `/en/services/*`, plus a blog-link pattern), `fixLinksForLanguage` at 205 (writes at 219).
- `db` is `callDb(fc)` = `new D1Db(fc.engine)`, the **service principal** (`functions/auth-gate.ts:68`). Policy guards therefore never apply here; only hooks do.
- The content-daily workflow (`workers/ops/src/workflows/content-daily.ts`) also inserts articles through the service principal.

## (5) `scripts/rebuild/build-article-translations-migration.mjs` (187 lines): reusable pattern

**Inputs** in `scripts/rebuild/article-translations/`:
- `fields.json`: new values per row id
- `*.html`: bodies. `loadPlan` (line 37) joins lines with `/>\s*
\s*</g → '><'`.
- `old-values.json`: the snapshot

**`buildStatements(plan, old)`** (lines 53-66) writes one UPDATE per changed field:
```
UPDATE articles SET <k> = <sql(v)>, updated_at = <NOW> WHERE id = <id> AND language = <lang> AND <k> = <old> | <k> IS NULL;
```
- It throws if `language` or `slug` differ from the snapshot.
- `sql()` quoting is `build-i18n-rows-migration.mjs:29`. `looksEnglish` is at line 175.
- `NOW` is the canonical timestamp expression (line 27).

**Other entry points:**
- `buildMigration()` (line 68) adds the header comment.
- `rowProblems` / `planProblems` (lines 124-163) check: length `LIMITS` (meta_title 45-60, meta_description 130-155, excerpt 110-160), complete sentences, English text, identical tag sequence, identical number tokens, no `/en/` links, and no word glued to an inline tag.
- `--snapshot` (line 167) GETs public `/rest/v1/articles?id=in.(…)` with the anon key, so it only sees published rows. `--check` compares against the committed file.

**Test** (`build-article-translations-migration.test.mjs`, 111 lines):
- The committed SQL equals the generator output.
- The file is listed in `data-migrations.json`, and has no DDL / BEGIN / DELETE / INSERT.
- It loads `CREATE TABLE "articles"` from 0001 with the FK removed, seeds from `old-values`, runs `db.exec`, and asserts `total_changes` equals the statement count; a second run changes nothing.
- An edited field is skipped.
- Every UPDATE line is under 100,000 bytes.
- `planProblems` returns `[]`, plus negative cases.

To reuse it, copy the builder and test, then add the test to the `test:node` list in the root `package.json`.

## (6) Root `package.json` scripts

| Script | What it runs |
|---|---|
| `test` | `jest --config jest.config.ts` (testMatch `**/tests/unit/**/*.test.ts`) |
| `cf:test:all` | `vitest run` in `workers/shared`, `workers/site`, `workers/ops` (in that order) |
| `cf:typecheck:all` | `tsc` for shared (two tsconfigs), site and ops |
| `cf:parity` | `node scripts/seo-parity.mjs`: SEO parity diff (live vs live, snapshot vs live, `--base`/`--candidate`); needs `npm ci --prefix scripts/seo-parity` |
| `cf:e2e` | installs `@playwright/test@1.56.1`, then `playwright test tests/e2e/seo.spec.ts` against `BASE_URL` (default `https://www.micronshub.eu`) |
| `test:node` | `node --test` on `tests/node/{cameraFit,urlSlugs,quotePopupRules}.test.ts` and `scripts/rebuild/{validate-meta,materials-i18n,check-i18n-hardcoded,build-article-translations-migration}.test.mjs` |
| `cf:p7:tools` | `node --test scripts/phase7/test/*.test.mjs`, including `schema.test.mjs` (generate `--check`) and `reset-schema.test.mjs` (migration enumeration) |

Key files:
- /home/user/on-demand-craft-greece/workers/ops/migrations/0001_schema.sql
- /home/user/on-demand-craft-greece/scripts/phase7/schema/generate.mjs
- /home/user/on-demand-craft-greece/scripts/phase7/schema/data-migrations.json
- /home/user/on-demand-craft-greece/workers/shared/src/data/policy/rules.ts
- /home/user/on-demand-craft-greece/workers/shared/src/data/hooks.ts
- /home/user/on-demand-craft-greece/.github/workflows/cf-ops.yml
- /home/user/on-demand-craft-greece/.github/workflows/cf-deploy-main.yml
- /home/user/on-demand-craft-greece/src/pages/dashboard/BlogEditor.tsx
- /home/user/on-demand-craft-greece/workers/ops/src/data-plane/functions/content.ts
- /home/user/on-demand-craft-greece/workers/ops/src/content/fix-links.ts
- /home/user/on-demand-craft-greece/scripts/rebuild/build-article-translations-migration.mjs
- /home/user/on-demand-craft-greece/scripts/rebuild/build-article-translations-migration.test.mjs

---

# render

# Map: how articles and main pages are rendered, crawler HTML vs React

Repo root: /home/user/on-demand-craft-greece. I only read files and changed nothing.

There are two server implementations, and both call the same `middleware/renderers/*`:
- `workers/site/src/seo/handler.ts`, the Cloudflare Worker that serves the site.
- The root `middleware.ts` (862 lines), the legacy Vercel edge version.
- `workers/site/test/seo-parity.test.ts` checks that the two produce the same document.

The Worker puts the crawler body outside `#root`, as `<article id="seo-content">`, in `middleware/inject.ts:79-122` (`injectSeoBody`). A MutationObserver hides that block once React mounts. Head tags are written by `rewriteHtml` (`inject.ts:31`); og:image is replaced at `inject.ts:50-51`.

## 1. src/pages/BlogPost.tsx (246 lines)

**Data**
- The article comes from `supabase.from('articles').select('*')` (`:91-97`). The client is `src/integrations/supabase/client.ts`, which talks to the same-origin data plane backed by D1.
- The list used for category and related articles comes from `useBlogData(blogLang(lang))` (`:45-46`). It is the same categorised list the Worker uses.

**Content HTML**
- Printed raw at `:224-227`: `<div className="prose prose-lg prose-blue max-w-none" dangerouslySetInnerHTML={{ __html: article.content }} />`.
- **There is no sanitizer.** No DOMPurify in package.json, and nothing in `src/` or `middleware/`.
- The Worker also injects it verbatim (`blogArticle.ts:75-76`).
- `workers/shared/src/content/html-tokens.ts` is a lossless tokenizer used for batch article repairs (`spacing.ts`). It is not used at render time.

**Breadcrumbs (`:160-174`)**
- Home > Blog > category (if any) > title.
- Labels come from `blogCopy(listLang)` and `blogCategoryCopy` (`middleware/labels/blogLabels.ts`, `blogCategoryLabels.ts`).
- Paths come from `localizedPath`, `blogIndexPath` and `blogCategoryPath` (`middleware/blog.ts:239-247`).

**Related articles**
- Built at `:150` with `relatedArticles(blogList.rows, listRow)`, defined at `middleware/blog.ts:257`.
- It takes same-category neighbours of the article in newest-first list order, alternating after and before it, up to `RELATED_MAX = 6` (`blog.ts:20`).
- Rendered at `:229-238` under the `copy.related` heading.

**Author line**
- Already present at `:196-198` (`copy.writtenBy` + `article.author_name`).
- **It never renders: `articles` has no `author_name` column.** The schema at `workers/ops/migrations/0001_schema.sql:90-114` has only `author_id`, a foreign key to `auth_users`.

**Featured image**
- Already present at `:211-222`. It goes through `usableImage()` (`blog.ts:181`), which drops amazonaws and non-https URLs.

**Where to add things without restyling** (inside `max-w-3xl`, reusing existing classes)
- Author or reviewer line: the meta row `div` at `:186-199`, same `text-sm text-mh-muted` span pattern.
- Sources list: between the prose `div` (`:227`) and the related section (`:229`), as a `<section className="mt-14 rounded-[10px] border border-mh-rule bg-mh-paper p-5 sm:p-8">`, copying the related block styles.
- CTA block: after the related section, before `</div>` at `:239`. The existing styled `CtaBand` component is used by HomePage, Services, ServicePage, MaterialPage and MaterialsIndex; use its copy from `homeCopy().cta`, as the Worker's `renderBlogCta` does.
- New strings: add fields to the `BlogCopy` interface (`blogLabels.ts:~8-28`; it already has `writtenBy`, `topic`, `related`) and to `BLOG_COPY: Record<Lang, BlogCopy>` (`:37`) for all 14 languages.

## 2. Worker renderers for articles, blog index and topic pages

**Article: route `case 'blog-article'` at `workers/site/src/seo/handler.ts:482-567`**

The fetch is `fetchArticleMeta` (`workers/site/src/seo/supabase.ts:209`) with:
- `ARTICLE_SELECT` (`supabase.ts:71`): `title,slug,meta_title,meta_description,excerpt,featured_image,featured_image_alt,language,created_at,updated_at,translation_id,content`.
- `ArticleMeta` interface at `:25-39`.
- Neither has an author field.

The body is `renderArticleFromRow(input: RenderArticleInput): string` (`middleware/renderers/blogArticle.ts:30`). Crawlers receive, in order:
- `<article><header><h1>` plus a byline (`<p>` with `<time datetime>`), and a topic line linking to the category.
- `renderBreadcrumbs` (`common.ts:46`): `<nav aria-label="breadcrumb">`.
- `<figure><img>` hero, only when `usableImage` passes.
- `<div>` + raw `content`.
- `<section><h2>Related</h2><ul>`.
- `<footer>` with a back-to-blog link and the modified `<time>`.
- `renderFooterLinks(lang)`.

The input interface already takes `authorName` (`:20`), but the handler call at `handler.ts:551-562` does not pass it, so there is no author line in practice.

**Article JSON-LD**
- `articleSchema(params)` at `middleware/schema.ts:221-240`; the handler calls it at `handler.ts:538-542`.
- Fields: `headline` (the article title, not meta_title), `description` (meta_description, else excerpt), `inLanguage`, `datePublished` = created_at, `dateModified` = `updated_at || created_at`, `author`, `publisher` = ORG_REF, `mainEntityOfPage`, `articleSection` = category name.
- `author` is a Person when `authorName` is given, else ORG_REF. The handler never passes `authorName`, so the Organization is always the author.
- `image` only if real: not DEFAULT_IMAGE and not `/logo\d*.png`. The handler passes `realImage`.
- No `wordCount`, `keywords`, `citation`, `isBasedOn`, or `image` as an ImageObject.
- Breadcrumb schema at `handler.ts:543-548`. The Organization node is prepended at `:570`.

**og:image**
- `const image = realImage || DEFAULT_IMAGE;` (`handler.ts:490`), then `meta = {..., ogType:'article', image}` (`:550`).
- `DEFAULT_IMAGE` = `https://www.micronshub.eu/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png` (`middleware/types.ts:77`). This is the logo; SiteHeader and SiteFooter use the same file (`SiteHeader.tsx:14`, `SiteFooter.tsx:12`).
- Every other page uses DEFAULT_IMAGE too: `middleware/meta.ts:38-122`, `handler.ts:294,369,439`, `renderers/materials.ts:75,171`, `renderers/legalPage.ts:111`.
- To change: per-page images go at those call sites; a new default image goes at `types.ts:77`.

**Titles (`middleware/titles.ts`)**
- `articleDocumentTitle(article)` returns `meta_title || title`, with no brand suffix (`:49-51`). It is used by React (`BlogPost.tsx:155`); the handler inlines the same expression at `:486`.
- Other helpers: `withBrand` (`:11`), `staticPageTitle(type, lang)` (`:29`), `contentFallbackTitle` (`:34`), `serviceFallbackTitle` (`:39`), `rowTitle` (`:44`), `pagedTitle(title, page, pageWord)` (`:57`).
- Fallback text comes from `middleware/labels/page-meta.json` via `pageMetaLabels.ts`.

**Blog index and topic pages: `handler.ts:349-381`**
- `renderBlogIndex(lang, data, page)` (`renderers/blogIndex.ts:78`).
- `renderBlogCategory(lang, category, data, page)` (`renderers/blogCategory.ts:36`).
- Helpers in `blogIndex.ts`: `renderTopicNav` (`:29`), `renderArticleList` (`:40`), `renderPagination` (`:46`), `renderBlogCta` (`:61`, home CTA copy), `paginationHeadLinks` (`:71`).
- Category meta uses `blogCategoryTitle` and `blogCategoryDescription` (`blogCategory.ts:24`), with DEFAULT_IMAGE.
- JSON-LD is `collectionPageSchema` (`schema.ts:247`), returned in `rendered.jsonLd`.
- React counterparts: `src/pages/BlogIndex.tsx`, `src/pages/BlogCategory.tsx`, `src/design/components/BlogListing.tsx`.

**Keep in sync:** any field added to the article must also go into root `middleware.ts:805-830` (its `articleSchema` and `renderArticleFromRow` calls), or the parity test breaks.

## 3. Header and footer link sets

**React** (`src/design/nav.ts`, plain TypeScript with no React imports)
- `SERVICES_NAV` (6 entries, including 3d-printing; `:3`), `RESOURCES_NAV` (blog, education; `:12`), `COMPANY_NAV` (about, our-work, contact; `:17`), `MATERIALS_NAV` (`:26`).
- SiteHeader (`src/design/components/SiteHeader.tsx:11, 136-178`) uses services, resources, company and materials, plus the persistent quote button.
- SiteFooter (`SiteFooter.tsx:8, 60-66`) has four columns:
  - Capabilities: the 6 services.
  - Resources: Materials, Blog, Education, Industries.
  - Company: About, Our work, Contact.
  - Legal: legal-notice, privacy-policy.

**Worker**
- `renderFooterLinks(lang)` (`middleware/renderers/common.ts:10-25`) outputs `<nav aria-label="site">` with 7 links: services-index, industries, about, our-work, blog-index, contact, quote. It uses different keys (`seo_*_title`, `blog_title`) and appends a `legalLine()` paragraph.
- Compared with React it lacks Materials, Education, the individual service pages, legal-notice and privacy-policy.
- There is no Worker header nav.
- `middleware/renderers/homepage.ts:10-17` keeps its own copy of the services nav (`SERVICE_NAV`) with the same keys as `src/design/nav.ts`.

**Where a shared definition could live**
- Move `nav.ts` to `middleware/labels/nav.ts` (or `middleware/nav.ts`) with language-neutral paths, and resolve them through `localizedPath` and `materialsIndexPath`.
- `src/design/nav.ts` would re-export it; React already imports `../../middleware/*`.
- Then rewrite `renderFooterLinks` to emit the same four columns, and delete the copy in `homepage.ts`.
- Middleware never imports from `src/` except the locale JSON in `middleware/i18n.ts`, so placing the definition in `middleware/` matches the existing direction.

## 4. Images on main pages: React vs Worker HTML

**The "same view model" mechanism (Phase 4, `docs/rebuild/PROGRESS.md:65-68`)**
- Pure functions in `middleware/labels/*` take an optional DB row plus a `Translate = (key, fallback) => string`.
- React passes `(k, d) => t(k, d)`; the Worker passes `(k, d) => t(lang, k, d)`.
- The functions:
  - `serviceDetailView(slug, row, labels, t)` (`servicePageLabels.ts:790`) and `servicesIndexView` (`:869`). Comment at `:749`.
  - `contentPageView(slug, row, lang, t, opts)` (`contentPageLabels.ts:694`), for about, contact, our-work, industries, education, legal-notice and privacy-policy.
  - `homeCopy(t)` (`homeLabels.ts`).
  - `quotePageCopy` (`quoteLabels.ts`).
  - The material view (`materialLabels.ts`).
- Worker consumers: `renderers/serviceDetail.ts:44` (`renderView`), `servicesIndex.ts`, `contentPage.ts:163` (`renderContentView`), `simplePage.ts:40`, `industries.ts:15`, `homepage.ts:24`, `materials.ts`.

**Image types**
- `PhotoRef {src,width,height}` (`contentPageLabels.ts:537`).
- `STAND_IN_PHOTOS` (`:542`), `photoFor(url, pos)` (`:558`), `processPhoto` (`:571`), `WORKSHOP_GALLERY` (`:577`).

| Page | React image | Worker image |
|---|---|---|
| Content pages (about, our-work, industries, contact, education) | `SectionRenderer.tsx:51-54, 117, 159, 178, 228`, alt="" except gallery | `contentPage.ts:84-85` (`img()` with width/height and lazy loading), used at `:97, 122, 129, 145` |
| Service detail and services index | `serviceHeroPhoto(slug)` from `src/design/servicePhotos.ts:16` (srcSet 800/1600), alt from `SERVICE_PHOTO_ALT` (`:26`); `ServicePage.tsx:43,133`, `Services.tsx:45-52` | **None.** `serviceDetail.ts` and `servicesIndex.ts` have no `<img>` |
| Home | `PartGallery` (`src/design/components/PartGallery.tsx`) with `WORKSHOP_PHOTOS` (`src/design/photos.ts:24`), six photos with captions (`HomePage.tsx:85-91`) | **None.** `homepage.ts:56-60` outputs only the parts H2 and intro text, no images or captions |

- `middleware/services.ts:19` `SERVICES[id].image` (e.g. `/images/workshop/cnc-machining-hero-1600.webp`) is used only in the Service JSON-LD (`schema.ts:98`), not in the body.

**Change here**
- Move `HEROES`, `serviceHeroPhoto` and `SERVICE_PHOTO_ALT` from `src/design/servicePhotos.ts` into `middleware/labels/` (or have `serviceDetailView` return a `hero: PhotoRef`), and render `<figure><img>` in `serviceDetail.ts` `renderView` and `servicesIndex.ts`.
- Expose the home gallery list (photo name plus caption key) from `homeLabels.ts` so `homepage.ts` and `HomePage.tsx` share it.
- `photos.ts` is plain TypeScript and could also move.

## 5. i18n

**Locale files**
- `src/locales/<lang>/translation.json` for 14 languages: en, de, fr, es, it, nl, pl, pt, sv, da, fi, nb, hu, cs.
- Flat key to string. English has about 1,570 keys.
- Stray non-locale files exist in `src/locales/de/` (`translate_json.py`, a `*.txt`).

**Worker lookup**
- `middleware/i18n.ts` statically imports all 14 JSON files.
- `t(lang, key, fallback)` (`:30`): the language's value, then English, then the fallback, then the key.
- `tArray` (`:38`).

**Missing-key check: `scripts/rebuild/check-i18n.mjs` (52 lines)**
- Walks `src/**/*.ts(x)` only, skipping `locales/`.
- Regex `\bt\(\s*['"]([a-zA-Z0-9_]+)['"]` (`:23`), literal flat keys only.
- Fails if a key is missing in English; other languages are only reported unless `--strict` is passed.
- It does **not** scan `middleware/`, and middleware's `t(lang, 'key')` would not match the regex anyway. Nor does it catch keys passed through `Translate` in the view models (e.g. `(k,d)=>t(k,d)`, or `t(s.key, s.label)` with non-literal keys).
- Also present: `scripts/rebuild/check-i18n-hardcoded.mjs` (portal and dashboard heuristic) and `scripts/rebuild/i18n-fragments/*.json` (staged key batches).

**Worker-side labels: `middleware/labels/*`**
- Per-language TypeScript tables that bypass translation.json:
  - `BLOG_COPY` (`blogLabels.ts:37`), `BLOG_CATEGORY_COPY` (`blogCategoryLabels.ts:8`).
  - `SERVICE_PAGE_LABELS` (`servicePageLabels.ts:129`), `CONTENT_PAGE_LABELS` (`contentPageLabels.ts:151`).
  - `LEGAL_COPY` (`legalLabels.ts:71`), `NOT_FOUND_COPY` (`notFoundLabels.ts:21`).
- `page-meta.json` (titles and descriptions) is read by `pageMetaLabels.ts` and validated by `scripts/rebuild/validate-meta.mjs`.
- `homeLabels.ts` and `quoteLabels.ts` instead use i18n keys with English defaults.
- `claimFilter.ts` filters claims out of row text.
- Coverage test: `workers/site/test/i18n-label-tables.test.ts`, "middleware/labels: all 14 languages, no English copies".

## 6. Data sources

**Service pages**
- D1 table `service_pages` (`workers/ops/migrations/0001_schema.sql:825-850`).
- Columns: slug, language, localized_slug, title, meta_description, h1, tagline, lead_paragraph; JSON columns capabilities, applications, materials, tolerances, process_steps, lead_times, faq, differentiators, cross_links, internal_links, schema_offer; status, created_at, updated_at.
- Fetched by `supabase.ts` (`SERVICE_PAGE_SELECT` `:78`, fetch `:323`, list `:355`) through the in-process REST engine over D1 (`workers/site/src/data/inprocess.ts`).
- React fetches via `useServicePage` (`@/lib/service-pages`).
- Row text goes through `claimFilter.ts`.
- Meta rows were rewritten by migration `0003_rebuild_meta_positioning.sql`; slugs by `0006`.

**Content pages**
- Table `content_pages` (`0001_schema.sql:204`).
- `CONTENT_PAGE_SELECT` (`supabase.ts:85`): slug, language, localized_slug, title, meta_description, h1, tagline, lead_paragraph, sections, faq, cross_links, internal_links, schema_type, structured_data.
- Rows written by `0004_rebuild_i18n_rows.sql`.

**Material pages**
- Static, no DB.
- `middleware/data/materials.ts` holds the numbers and ids.
- `middleware/data/materials-i18n/<lang>.json` holds the words.
- `materialSlugs.ts` (`MATERIAL_SLUGS`, `materialsIndexPath`, `materialPath`, `materialHrefForRowName`), `materialLanguages.ts`.
- `rowLinkAliases.json`.
- Rendered by `renderers/materials.ts` (`renderMaterialRoute`).

**Topic (category) pages**
- Category names and intros: static `BLOG_CATEGORY_COPY`.
- Article lists: the `articles` table via `BLOG_LIST_QUERY` (`blog.ts:120`).
- Categories are classified from the English slug (`classifyArticleSlug` `:90`, `categorise` `:138`).
- `CATEGORY_SERVICE` (`:26`) maps each category to its service page.

**Articles**
- Table `articles` (`0001_schema.sql:90`).
- Translations are linked by `translation_id`; migration `0005_rebuild_article_translations.sql`.

## 7. Renderer tests (`workers/site/test/`)

- `p2-blog.test.ts`: pure helpers; copy tables; routing; "blog index (Worker HTML)" (`:197`); "category pages (Worker HTML)" (`:261`); "article page (Worker HTML)" (`:304`), covering the breadcrumb, related articles, the dead featured image not used as og/schema image, and a de article using the English category.
- `p2-seo-tech.test.ts`: real 404s; one source of head tags; "structured data" (`:253`; the `articleSchema` tests at `:286-291` include `authorName`); response headers; site files.
- `p4-content-pages.test.ts`: "content pages: crawler HTML follows the shared view model" (`:35`); rule 8; labels.
- `p4-services.test.ts`: claim filter; service page and services index follow the shared view model (`:60`, `:102`).
- `p4-materials.test.ts`: crawler HTML of both handlers (`:88`); H1/H2 equal to the view model (`:143`).
- `p4-misc-pages.test.ts`: legal documents.
- `seo-parity.test.ts`: `middleware.ts` vs `handleSeo`.
- `seo-handler.test.ts`, `seo-soft404.test.ts`, `seo-cache.test.ts`, `seo-d1-replay.test.ts`.
- `i18n-label-tables.test.ts`, `i18n-public-audit.test.ts`.

No test covers images in the Worker HTML of services or home, or the author or sources in the article body.

## Change-here summary

1. **Author line.** The column is missing. Add `author_name` to `articles` in a new migration under `workers/ops/migrations/`, then:
   - add it to `ARTICLE_SELECT` (`supabase.ts:71`) and `ArticleMeta`;
   - pass `authorName` at `handler.ts:538` and `:551`, and the same in `middleware.ts:805/818`.

   React already handles it.
2. **Sources and CTA in the Worker article.** In `blogArticle.ts` between `${body}` and `${relatedHtml}` (`:87-90`); reuse `renderBlogCta` (`blogIndex.ts:61`).
3. **og:image.** At `handler.ts:490` for articles; `meta.ts` and the handler `DEFAULT_IMAGE` sites for other pages.
4. **Shared nav.** Move `src/design/nav.ts` into `middleware/`; rewrite `common.ts:10` `renderFooterLinks`.
5. **Images.** Services and home have images in React only (`servicePhotos.ts`, `photos.ts`); add them to `serviceDetail.ts`, `servicesIndex.ts` and `homepage.ts` through the view models.
6. **i18n checker.** Extend `check-i18n.mjs` to walk `middleware/` and match `t(lang, '…')`.