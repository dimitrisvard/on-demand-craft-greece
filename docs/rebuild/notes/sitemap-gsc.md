# Sitemap and Google Search Console (audit, 13 Dec 2026)

## Symptom
Search Console shows `https://www.micronshub.eu/sitemap.xml` as "Couldn't fetch" / "Sitemap could not be read"
(type "Unknown", 0 URLs). Bing reads the sitemaps without errors. `sitemap-complete.xml` shows "Success, 2,703 URLs"
in Search Console and is read daily.

## What was checked
- URL Inspection, live test of `/sitemap.xml` as Googlebot: **200 OK**, `Content-Type: application/xml; charset=utf-8`,
  valid `<sitemapindex>` pointing to `/sitemap-complete.xml`. The server answers Googlebot correctly.
- URL Inspection, Google index for `/sitemap.xml`: "URL is unknown to Google", last crawl N/A. Google has never
  fetched this URL as a sitemap, so the report keeps its placeholder error.
- Live test of `/robots.txt`: 200 OK, `text/plain`, contains the `Sitemap:` line.
- Worker code (`workers/site/src/sitemap.ts`, `api/sitemap.js`, `preview.ts` finalise): `/sitemap.xml` and
  `/sitemap-complete.xml` take the same path (same handler, headers, cache); no bot-specific branch, no
  `X-Robots-Tag`, no redirect. The Cloudflare WAF rule added on 13 Dec only challenges SG/CN and excludes verified bots.

## Conclusion
No defect in the site. The error is Search Console's stored state for that one submitted URL; resubmitting the same
URL does not reset it (changing the document to a `<sitemapindex>` earlier did not help either).

## Fix
1. `public/robots.txt` advertises `/sitemap-complete.xml`, the URL Google already accepts.
2. In Search Console > Sitemaps, remove the `/sitemap.xml` entry (three-dot menu > Remove sitemap). Keep
   `/sitemap-complete.xml`.
3. `/sitemap.xml` keeps serving the index (Bing and old links), so nothing breaks.

If the urlset ever has to be split (over 50,000 URLs or 50 MB), publish the index under a new name such as
`/sitemap-index-v2.xml` and submit that, instead of reusing `/sitemap.xml`.
