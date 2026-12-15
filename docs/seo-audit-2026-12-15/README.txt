Microns Hub SEO audit data, crawl of 15 December 2026 (version 2)
Unzip into docs/seo-audit-2026-12-15/ in the repository on-demand-craft-greece.
Paths are site paths without the host (https://www.micronshub.eu), URL-decoded. Files are UTF-8 with BOM (open directly in Excel).

01_link_fixes.csv                   922 internal links to change: source page, anchor, problem, action, new address
02_articles_en.csv                  199 English articles: lengths, counts, standards named without a link, missing languages, issues
03_certification_claims.csv         16 English sentences that state or imply a certificate Microns Hub does not hold
04_articles_translations.csv        2,252 translated articles with their issues
05_missing_translations.csv         43 English articles that lack one or more languages (336 versions)
06_sitemap_and_duplicate_urls.csv   duplicate addresses to redirect, indexable pages missing from the sitemap, sitemap entries that redirect
07_main_pages.csv                   every main page in 14 languages: title, description, H1, counts, schema, issues
08_outbound_link_pool.csv           296 verified outside sources (the pool). Column "verified" says how each was checked on 15 Dec 2026:
                                      ISO Open Data ...      checked against ISO's official open dataset: published, not withdrawn
                                      HTTP 200 ...           live request answered 200 and the page title was read
                                      anything else          publisher blocks scripts; confirm once in a browser
                                    url_fr / url_pattern_lang give the language versions where the publisher has them
09_article_outbound_links.csv       one or two pool links chosen for each English article, with reason, confidence (high/medium/low/none),
                                    three backups, and what to look for where no entry fits
10_standards_corrections.csv        88 citations in 63 articles of standards that are withdrawn, replaced or not found, with the current standard
