# p2-blog: blog index, category pages, article breadcrumb and related articles

Phase 2 item 8, plus the blog index redesign (mockup `docs/rebuild/mockups/screens/Blog.dc.html`) and the allowed
BlogPost additions. Branch `rebuild/p2-seo`.

## What changed

### Shared logic (Worker, middleware.ts and React use the same code)
- `middleware/blog.ts` (new) holds:
  - 18 articles per page;
  - `parseBlogPage(?page=N)`: `page=1`, `page=01`, `abc` and `0` show page 1, and the canonical drops `?page`;
  - page count, page slice and page numbers with gaps;
  - URL builders: `/{lang}/{blog}?page=N`, `/{lang}/{blog}/category/<slug>?page=N`, and the article URL;
  - the list query, the same for Worker and React: `status=eq.published&select=title,slug,excerpt,created_at,featured_image,translation_id&order=created_at.desc&limit=1000`, plus an English index (translation_id to English slug) for the other languages;
  - `loadBlogData`: a timeout of 2.5 s. A failed read gives `ok:false`, which never becomes a 404;
  - `usableImage()`: rejects every amazonaws host (the dead `odc-articles` S3 bucket) and anything that is not https;
  - `relatedArticles()`: up to 6 same-category neighbours, alternating newer and older;
  - `sentencesUpTo()`, used for descriptions.
- **Categories.** The public `articles` table has no silo column; the silo is on the staff-only `article_titles`. A category is therefore derived from the **English slug of the translation group**: about 25 manual overrides first, then keyword scores, with `cnc-machining` as the default. Every language of one article lands in the same category. Over the 199 published EN articles (recorded 13 Dec 2026) the split is cnc 39, casting 41, sheet metal 38, injection molding 40, materials and surfaces 41.
- **Category slugs.** The slugs are `cnc-machining`, `casting`, `sheet-metal`, `injection-molding` and `materials-and-surfaces`. They stay English in all 14 languages, because there is no translated slug for them in `middleware/slugs.ts` or in the `url_slug_*` keys. Examples: `/sv/blogg/category/casting`, `/fi/blogi/category/cnc-machining`. `resolvePageType` returns `blog-category`. An unknown category still falls through to an article lookup, which gives a 404.
- **Service links.** cnc-machining, sheet-metal and injection-molding link to their service pages. materials-and-surfaces links to surface-finishes. Casting links to the services index, because there is no casting service page.
- **Copy (label modules, shared by Worker and React):**
  - `middleware/labels/blogLabels.ts`: UI copy for 14 languages. It has the H1 "Guides for people who design and buy parts", a one-line lead, the topic, pagination and related labels, and the category title.
  - `middleware/labels/blogCategoryLabels.ts`: one name, one introduction and one service link text per category, × 14 languages.
  - Every introduction is 151-248 words (a test enforces 150-250). It is an engineering description of the process family, with no business claims: no lead times, tolerance promises, certifications or customer names.
- `middleware/schema.ts`: `collectionPageSchema` (CollectionPage with an ItemList), plus `articleSection` on Article. `middleware/titles.ts`: `pagedTitle()` adds " (Page N)" before " | Microns Hub".

### Worker (`workers/site/src/seo/handler.ts`) and `middleware.ts` (kept in step, covered by the parity test)
- **`/{lang}/{blog}?page=N`:**
  - self canonical, including `?page=N` for N>1;
  - `rel=prev` / `rel=next`;
  - hreflang (14 plus x-default) on page 1 only, because each language has its own page count;
  - "(Page N)" in the title;
  - the 18 article links of that page;
  - CollectionPage and BreadcrumbList JSON-LD.
  - A page past the end of a list that was read is not found: a soft null with `seo.strict_404` off, a 404 with it on.
- **`/{lang}/{blog}/category/<slug>`:** H1 is the category name, followed by the introduction, the service link, the topic nav, the H2 "Articles in this topic", the paginated list (18), pagination and the CTA H2. Canonical, hreflang, BreadcrumbList (Home > Blog > Category) and CollectionPage are included.
- **Article:**
  - breadcrumb Home > Blog > Category > Article, in the body and in BreadcrumbList;
  - a "Topic: <category>" link;
  - an H2 "Related articles" with 3-6 same-category links before the footer;
  - `articleSection`;
  - a dead (amazonaws) featured image is used for neither `og:image`, the schema image nor the hero `<img>`.
- **New Supabase reads:** `fetchBlogList` (cache kind `list`, key = lang) and `fetchEnglishIndex` (new cache kind `enidx`). They replace the old `limit=10` list read.

### React
- **`src/pages/BlogIndex.tsx`, rewritten on the design system** with the shared `src/components/blog/BlogListingLayout.tsx`:
  - a one-line hero (H1, lead, title search box);
  - topic links;
  - the newest article as a large card (H2), on page 1 only;
  - a ruled list of 18 rows per page;
  - pagination with prev/next and numbered links;
  - the CTA band.
  
  The H1 and H2s equal the Worker's: H1, [newest title], "All articles", "Have a drawing ready?". The old page loaded every article into an image-card grid with "No Image" placeholders, about 37,000 px tall. It now measures about 3,900 px at 1440 wide. The content_pages `blog` row (hero, sections and FAQ, which carried "Hundreds of technical articles" and "Translation quality is reviewed by native-speaking engineers") is no longer rendered.
- **`src/pages/BlogCategory.tsx` (new)**, with routes `/:lang/blog|blogg|blogi/category/:category` in `src/App.tsx`. An unknown category shows NotFound.
- **`src/design/components/BlogListing.tsx` (new, exported from `src/design/index.ts`)** provides MhBreadcrumbs, BlogTopicNav, BlogFeatured, BlogArticleRows, BlogPagination, BlogSearch and matchTitles. Images are the article's own only when `usableImage()`; otherwise a typographic tile on the desk colour (title + silo on the large card, silo on the row tile) with a teal edge. "No Image" and broken images never appear.
- **`src/hooks/useBlogData.ts` (new)** runs the same queries as the Worker (supabase-js), then `loadBlogData`.
- **`src/pages/BlogPost.tsx`.** Layout and typography are unchanged. Added:
  - a breadcrumb above "Back to Blog", in the existing text-sm muted style;
  - a "Topic:" link to the category;
  - a "Written by" line, only when the row has `author_name`. There is none today; see the owner actions;
  - a "Related articles" list at the end, in the existing `prose` styles;
  - the hero image only when `usableImage()`.
- **New i18n keys** (7) are in `scripts/rebuild/i18n-fragments/p2-blog.json` with all 14 languages: `mh_breadcrumb`, `mh_blog_search_label`, `mh_blog_search_placeholder`, `mh_blog_search_results`, `mh_blog_search_none`, `mh_blog_search_clear`, `mh_blog_loading`.

### Sitemap (`workers/ops/src/content/sitemap-xml.ts`)
- After the static pages come the five category pages for every language that has at least one published article (category-major order). lastmod is the newest article of that language. hreflang links the languages that have articles, plus x-default (en).
- Featured images on any amazonaws host are no longer listed as `<image:image>`.
- **Regression guard** (`workflows/sitemap.ts`): category URLs are left out of the count it compares (static + articles), so unpublishing articles is still detected. The alert text now says "page and article URLs".

## Tests changed on purpose
- **`workers/site/test/fixtures/seo/rest.json`:** the two old `limit=10` list URLs are removed. Recorded from the live public REST API on 13 Dec 2026: the full lists for en, sv, de and fi, plus the EN index.
- **`cases.json`:** 8 new parity cases (index pages 1, 2 and 12, ?page=1, ?page=99 → null, and categories for en, sv, de page 2 and fi).
- **`p2-seo-tech.test.ts`:**
  - the article breadcrumb has 4 levels;
  - blog listing pages after page 1 have no hreflang.
- **`seo-cache.test.ts`:**
  - the article and blog reads now also put `list:<lang>` and `enidx:en`;
  - the stalled-KV advance is 4 reads;
  - the kinds list gains `enidx`.
- **`seo-d1-replay.test.ts`:** 53 REST URLs (was 50).
- **ops `sitemap-xml.test.ts`, `sitemap-workflow.test.ts` and `content.test.ts`:** URL counts include 5 category URLs per language with articles. The v20 oracle adapter (`sitemap-v20.ts`) adds the category entries and drops amazonaws images. The byte-equality of everything else is unchanged.
- **New tests:**
  - `workers/site/test/p2-blog.test.ts` (24 tests): page parsing, pagination, usableImage, classification, related articles, copy word counts and banned claims, routing in 14 languages, sitemap slug parity, Worker HTML for index pages 1, 2 and last plus ?page=1, out of range with the flag off and on, a failed list read, sv, the category pages, the article breadcrumb, related articles and the dead image;
  - ops: category entries and the amazonaws image skip.

## Checks run (from /home/user/wt/seo)
1. `cd workers/site && npx vitest run`: 1639 passed. `npx tsc --noEmit -p .` in workers/site: clean.
2. `cd workers/ops && npx vitest run`: 3498 passed, 19 skipped. `npm run cf:typecheck:all`: exit 0, 0 errors.
3. `npx tsc -p tsconfig.app.json --noEmit | grep -c "error TS"`: 77 (baseline 77). None of them is in a file I touched.
4. `npx vite build`: succeeded. BlogIndex, BlogCategory and BlogPost are separate small chunks.
5. frontend-api vitest: not run, because src/utils and src/lib were not touched.
6. `npm run test:node`: 13/13 passed.
7. **Visual check:** Playwright against the vite dev server, with the recorded REST fixtures served through request interception (a throwaway script outside the repo), at 1440 and 390 wide.
   - /en/blog: articles start in the first screen at 1440; at 390 the newest article starts at about 660 px.
   - /en/blog?page=2, /en/blog/category/sheet-metal and one article were also checked.
   - The DOM H1/H2 equal the Worker H1/H2.
   - Searching "anodizing" gives 2 rows.
   - No "No Image", no `<img>` from amazonaws.

## Owner actions
1. **Author line.** `articles` has only `author_id`, and there is no public author name. The "Written by" line is wired in (Worker `authorName`, React `author_name`) but renders nothing until an author name field exists and is filled. It needs your decision: which name, and whether it is a real person (rule 8).
2. **Article images (R2).** All article featured images are either null or on `odc-articles.s3.eu-north-1.amazonaws.com`, which is suspended and answers 403. So every card is typographic now. To show real images, migrate the files to R2 (ARTICLES_STORE r2) and update `articles.featured_image` to the new URLs. The site picks them up automatically, because `usableImage` accepts any https URL that is not on amazonaws.
3. **Check the category assignment.** It is heuristic (`EN_OVERRIDES` and keyword rules in `middleware/blog.ts`). If you want the staff-side silo (`article_titles.silo`) to be the source, expose it on the public `articles` row; then the classifier can be replaced by a column read.
4. **After deploy:** resubmit the sitemap in Search Console. The category pages are new URLs (5 × 14 languages).
5. Lead times are still M-09. No lead-time copy was added here.

## Left / notes
- **Deploy order.** The Worker and React ship together. The Worker's new cache kind `enidx` and the new list key shape are new keys, and the old `list` entries expire through the shape fingerprint.
- Search covers titles only, client side, over the whole listing (all pages). While searching, pagination and the featured card are hidden.
- The mockup's "Education" band and its author/date/read-time line (yellow, unconfirmed) were not built. Dates are not shown on cards.
- `/{lang}/{blog}?page=N` with a non-canonical value (`page=1`, `page=01`, junk) shows page 1, with the canonical set to the plain address. There is no redirect.

## Review (p2-blog-review, 13 Dec 2026)

An adversarial review of the step above. Details are in `docs/rebuild/notes/p2-blog-review.md`.

**Fixed** (commit "review fixes: p2-blog"):
- Pagination did not scroll to the top. The shared `ScrollToTop` only reacts to the path, and `?page=N` keeps the path, so clicking "Next page" at the bottom of the list left the reader at the bottom of the new page. `BlogListingLayout` now scrolls to the top whenever the page number changes (not on the first render).
- The featured card's typographic tile repeated the article title right beside the H2 (one above the other at 390). Now:
  - the tile shows the topic name only;
  - below `sm`, with no usable image, the tile is hidden, so the newest article starts at about 660 px on a phone.
- On a phone the topic navigation scrolls sideways (`overflow-x:auto`), and that clipped the 2px focus outline. The list now has 4px of inner padding below `sm`.
- The search box was missing the magnifier icon that the mockup shows. It is now a decorative `lucide` icon (`aria-hidden`), and the label is unchanged.
- In BlogPost, the "Topic:" category link was told apart from the muted text around it by colour only (WCAG 1.4.1). It is now underlined.
- The article's category in the Worker and `middleware.ts` now comes from the article's own row in the language list first. This is the same value React uses. The classifier is used only when the list has no row. Before, the Worker classified the slug from `fetchTranslationSlugs`, which can include unpublished English rows, while React used the published-only index. The two could then show different breadcrumbs and related lists.

**Checked and in order:**
- Every item of the brief is done, or listed as not done in the notes above.
- Old URLs still work. The routes in `App.tsx` and the `resolvePageType` order are unchanged for articles. `/blog/category` alone, and an unknown `/blog/category/x`, still go to the article lookup or a 404.
- No invented facts:
  - the category introductions are engineering descriptions only;
  - no "supplier network" or "marketplace" wording;
  - no images other than an article's own non-amazonaws image.
- The `p2-blog.json` fragment is valid JSON, and all 7 keys have all 14 languages with no untranslated English.
- `SEOMeta` sets only the title.
- The DOM H1/H2 match the Worker on the index, page 2, category (en, sv) and an article.
- Pagination, search, keyboard order and reduced motion behave as intended.

**Open** (not fixed, with the reason):
- The topic order differs from the mockup:
  - the mockup has CNC, sheet metal, molding, casting, materials;
  - the code follows `BLOG_CATEGORIES`, which is in the content engine's silo order and is also used for the sitemap order.
  
  This is cosmetic. Changing it would reorder the sitemap and its byte-compared oracle.
- On a phone the topic chips scroll sideways, where the mockup wraps them onto 5 lines. This was kept on purpose, so that articles start in the first screen.
- The breadcrumb separator is "/" where the mockup uses a chevron. This is cosmetic.
- If an article is missing from its language list (more than 1000 articles, or a failed list read), React shows no category crumb, while the Worker still shows one from the classifier. The H1 and H2 are not affected.
