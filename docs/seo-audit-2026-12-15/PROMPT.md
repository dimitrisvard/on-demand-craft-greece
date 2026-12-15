# Microns Hub: SEO repair and upgrade, all pages and all articles. Work order for Claude Code (version 2, 15 December 2026)

Paste this whole file as the first message of a Claude Code session in `dimitrisvard/on-demand-craft-greece`. First unzip `seo-audit-data.zip` into `docs/seo-audit-2026-12-15/` and save this file there as `PROMPT.md`.

This order covers **every public page (532 main pages) and every article (199 English, 2,252 translations) in 14 languages**. There is no pilot and no stop for approval: work through the phases in order until every acceptance check passes. It is built from a crawl of all 3,769 addresses the site serves (15 Dec 2026), a read of this repository at commit `148099e` (14 Dec), and the owner's Search Console, Bing Webmaster and Cloudflare dashboards (15 Dec). It replaces "Phase 7: article repair" of `docs/rebuild/PLAN.md`.

---

## 0. Read first, then confirm the ground

1. Read `docs/rebuild/PROGRESS.md`, `PLAN.md`, `FACTS.md`, `OWNER-TASKS.md`, `docs/migration/ARCHITECTURE.md`, `docs/migration/SEO_PARITY.md`. Where they disagree with this file on *how* to change something, they win. Where they disagree on *what* is wrong on the live site, this file and the CSV files win.
2. **The live site may be behind `main`.** Example: `workers/ops/src/content/sitemap-xml.ts` already lists all 14 languages in `MATERIAL_SITEMAP_LANGUAGES`, yet the sitemap served on 15 Dec contained only the 14 English material pages. Before anything else: find out which commit each Worker (`microns-site`, `microns-ops`, `microns-mail`) is running, deploy current `main`, wait for the sitemap to regenerate, then build and run the audit script of Phase 9 once. Items already fixed by that deploy are closed; everything else in this order stands.
3. **Facts confirmed by the owner on 15 Dec 2026. Write them into `FACTS.md` as confirmed:**
   - Parts are made in Heraklion. "Direct manufacturer" wording stays, everywhere, one sentence.
   - A quote within 24 hours is a standing promise and may be stated.
   - Microns Hub holds **no** ISO, AS, IATF or other certificate. No copy may state or imply one.
4. Write what you found, and every place where the code differs from this file, into `docs/seo-audit-2026-12-15/PROGRESS.md` before changing anything. Start every later session by reading it.

## 1. Rules for every phase

1. **URLs.** Every public URL that answers 200 with real content keeps doing so. You may add URLs and the redirects listed here. Nothing else moves.
2. **Truth.** No invented facts, numbers, customers, people or photos. No certificate claims. Anything not confirmed in `FACTS.md` is worded so it does not depend on the claim.
3. **Article layout.** Do not restyle the article page (`src/pages/BlogPost.tsx` layout and typography). Allowed: metadata, structured data, link handling, markup cleaning, an author line, a "Sources" list, a featured image slot, the related-articles list, one call-to-action block.
4. **Data safety.** Before the first write to article data: export the whole `articles` table (all columns, all languages) to a dated object in R2 and commit its checksum. Every script that changes article rows has a `--dry-run` (diff sample and counts), writes the previous value of each changed field to an `article_revisions` table (create it through the schema generator, default-deny policy), runs in batches by language, and can be re-run without double-applying.
5. **Never round-trip article HTML through the dashboard editor.** `src/pages/dashboard/BlogEditor.tsx` uses ReactQuill, which strips tables (see the comment at line 545). All automated changes go straight to the data layer.
6. **Languages.** All 14: en de fr es it nl pl pt sv da fi nb hu cs. English is the master. Every visible string goes through i18n; missing keys fail the build.
7. **Deploy.** The owner's standing instruction: your work in this repo is merged and deployed without waiting for him. One branch and pull request per phase (`seo/p<N>-<slug>`), merge, deploy, run the live checks of Phase 9, record the output. Deploy code before the data scripts that depend on it.
8. **Tests.** `npm test`, `npm run cf:test:all`, `npm run cf:typecheck:all`, `npm run cf:parity`, `npm run cf:e2e`. When a phase changes output on purpose, update the baseline or oracle in the same pull request and say so. The frozen prompts and oracles (`prompts/LOCK.json`, `test/oracles/`) are changed by adding a new version, never by editing the old file.
9. **Outbound links.** One or two per article, only to entries of the verified pool (Phase 2.4). Never to a competitor or marketplace (Xometry, Protolabs, Hubs, Fictiv, Fractory, SendCutSend, Geomiq, Weerg and similar).
10. **Reporting.** At the end of each phase write to `PROGRESS.md`: what changed (files, row counts), how it was verified (commands, numbers before and after), what the owner must do by hand, what you could not verify.

## 2. The data files (`docs/seo-audit-2026-12-15/`)

Paths are site paths without the host, URL-decoded.

| File | Rows | What it is |
|---|---|---|
| `01_link_fixes.csv` | 922 | Every internal link that must change: source, anchor, problem, action, new address. |
| `02_articles_en.csv` | 199 | One row per English article: lengths, counts, standards named without a link, missing languages, issues. |
| `03_certification_claims.csv` | 16 | English sentences that claim or imply a certificate, with the translations to check. |
| `04_articles_translations.csv` | 2,252 | One row per translated article with its issues. |
| `05_missing_translations.csv` | 43 | English articles that lack one or more languages (336 versions). |
| `06_sitemap_and_duplicate_urls.csv` | 625 | Duplicate addresses to redirect, indexable pages missing from the sitemap, sitemap entries that redirect. |
| `07_main_pages.csv` | 534 | Every main page in 14 languages: title, description, H1, counts, schema, issues. |
| `08_outbound_link_pool.csv` | 296 | **The outbound link pool.** Every entry was checked on 15 Dec: 142 ISO pages against ISO's own open dataset (published, not withdrawn), 145 pages by a live request (HTTP 200, title read), 9 marked "confirm in a browser". Columns: `id, publisher, kind, title, url, url_fr, url_pattern_lang, verified, check, supports, named_as, assigned_to_articles, note`. |
| `09_article_outbound_links.csv` | 199 | **One or two pool links chosen for each English article**, with the reason, a confidence (42 high, 113 medium, 31 low, 13 none), three backups, and for the 13 without a match what kind of source to look for. |
| `10_standards_corrections.csv` | 88 | Standards the articles cite that are withdrawn, replaced or not found (63 articles), with the current standard to cite instead. |

## 3. Root causes in the code. Fix these first, or every repair comes back with the next daily article

| # | Where | What it does today | Effect measured on the live site |
|---|---|---|---|
| R1 | `workers/ops/src/content/generate-en.ts`, `cleanHtmlContent()`, the replace at lines 261-265 (`const trimmed = content.trim()`) | Trims every text node between two tags, **after** the link-spacing step. `results, <a…>` becomes `results,<a…>` and `</strong> Text` becomes `</strong>Text`. | 1,008 articles with glued links (1,519 before a link, 205 after), 728 glued bold labels in 94 articles. This is the bug the "Fix Links" button was fighting. |
| R2 | `workers/ops/src/content/fix-links.ts`, `fixLinksInContent()` | (a) line 175: never adds a space when the character before the link is `. , ! ? ; :`; (b) line 215: saves a row only when a blog slug changed, so spacing fixes are thrown away; (c) line 128 builds `/${lang}/blog/…` for every language; (d) lines 66-95 add `target="_blank"` to internal links; (e) regex over the whole HTML with table placeholders. | `,<a` stays glued for ever; 679 links to `/fi/blog/`, `/sv/blog/`, `/nb/blog/` (the real folders are `blogi`, `blogg`); internal links open new tabs in 155 of 199 English articles. |
| R3 | `workers/ops/src/content/translate.ts` line 82 | `/en/blog/` becomes `/${lang}/blog/`: same wrong folder for fi, sv, nb. | Part of the 679. |
| R4 | `translate.ts` lines 326-327; `generate-en.ts` lines 206-208 | Meta title cut to 67 characters + "..." (after the brand was appended); description cut to 157 + "..."; English title/description/excerpt cut with `substring`. | 1,448 translated titles and 1,684 descriptions end in "..."; 103 English descriptions are exactly 160 characters. |
| R5 | `workers/ops/src/content/languages.ts` line 45, `SERVICE_SLUGS.fi` | `cnc-tyosto`, `levytyosto`; the route table `middleware/slugs.ts` line 60 has `cnc-työstö`, `levytyöstö`. Two tables for one fact. | 52 dead links and 55 links to a redirect in Finnish articles. |
| R6 | `workers/ops/src/content/prompts/generate_en.v1.md` | Orders, in every article: the sentence "For high-precision results, <quote link> from Microns Hub."; a "Benefits paragraph" comparing with marketplaces; a link to `/en/services` with the fixed anchor "our manufacturing services"; "Use exact ISO standards (e.g., ISO 2768, ISO 9001)" under the persona "lead engineer for Microns Hub"; "no extra spaces inside the link tag - spaces will be added automatically". No outside source, no author, minimum 2,500 words. | The same sales sentence in 198 of 199 English articles, the same paragraph in 196, the same anchor 144 times, 16 articles that claim ISO 9001 or AS9100, zero outside links in 2,451 articles. |
| R7 | `workers/ops/src/content/prompts/translate.v1.md` | Sends raw `<a href>` to the model and asks it to keep the URL. | 3 articles with an unclosed anchor that swallows the rest of the page; English slugs under other languages; no way to localise a link safely. |
| R8 | `src/pages/dashboard/BlogEditor.tsx` | ReactQuill drops `<table>` on re-render; a "table preservation effect" patches it. The Fix Links button reloads the article into the editor afterwards. | The owner's report: fixing links "messes with the tables". |
| R9 | Not in the repo | The four `agent:*` meta tags are injected by Cloudflare's Search for Agents. In the dashboard the instance is **Paused** (2,560 pages indexed on 13 Dec, 935 queued, public URL not enabled), so `/.well-known/search?q=…` answers 404 "Search is not available for this site" while every page advertises it. | Owner decision, see the manual file. No code change. |

## 4. Phase 1. Truth, safety and the generator (same day)

### 1.1 Backup
Rule 4. Record the object key and checksum.

### 1.2 Stop the daily generator from producing the defects
Add `prompts/generate_en.v2.md` (new LOCK entry, v1 stays) and switch `generate-en.ts` to it. Changes against v1:
- Remove the "Commercial Intent" quote sentence, the "Benefits Paragraph", and the "General Service Page Link" with its fixed anchor. The call to action is rendered by the template (Phase 5), not written into the text.
- Persona: "a manufacturing engineer writing for other engineers". No first-person claims about Microns Hub's certificates, machines, team size or years. Never "ISO 9001-certified", "AS9100-compliant" or similar about Microns Hub. Replace the example "ISO 2768, ISO 9001" with "ISO 2768:2026, ISO 286-1".
- Internal links: the model does not write `href`. It marks links as `<a data-link="article:SLUG">`, `<a data-link="page:services/cnc-machining">`, `<a data-link="material:aluminium-6061">` with natural anchor text (Phase 2.1). Three to five article links chosen from the candidate list you pass in, at most one service link, one material link where a listed material is discussed.
- Outbound links: the model receives the pool entries that match the title (id, title, what it supports) and may place **one or two** as `<a data-link="src:POOL_ID">` on the noun phrase the source supports. It may not invent a URL.
- Standards: cite only standards from a list you pass in (the pool); state the edition year only when it matters.
- Length: 1,500 to 2,500 words, set by the subject, not by a minimum. No section that every article has under the same heading ("Cost Analysis and Economic Considerations" is an H2 in 36 articles).
- Keep: metric units, euro, tables with `<thead>`, no H1 in content, Key takeaways, FAQ.
- Titles and descriptions: the model returns a `metaTitle` of at most 60 characters including " | Microns Hub" (or without the suffix when the phrase is 49 to 60 on its own) and a `metaDescription` of 130 to 155 characters ending with a full stop. Reject and retry when out of range; never cut (R4).
Until v2 is live and R1 to R5 are fixed, pause the daily generation and translation workflow (`workflows/content-daily.ts`) so no new defective rows are written, and say so in `PROGRESS.md`.

### 1.3 Remove certification claims
`03_certification_claims.csv` lists 16 English articles with the sentence. Rewrite each so it describes what is done without a certificate, or delete it. Then search all 2,451 articles in all languages for `ISO 9001`, `AS9100`, `ISO 13485`, `IATF 16949`, `ISO/TS 16949`, `EN 9100`, `NADCAP` and review every sentence where the name stands with a first-person word of that language or the brand (244 articles mention ISO 9001 in some form; most are neutral and stay). Check `service_pages`, `content_pages`, `middleware/labels/`, `middleware/data/` and the locale files too. Log every changed sentence, before and after, in `cert-changes.md`.

### 1.4 The 24-hour promise
Confirmed. Keep it in the template call-to-action and on the quote page. It is still removed from the article bodies with the sales sentence (Phase 7), because 198 identical sentences are the problem, not the promise.

**Phase 1 acceptance.** Backup recorded; generator v2 live or workflow paused; no first-person certificate claim in any language.

## 5. Phase 2. The link system: references, spacing, translation, outbound pool

This phase answers four of the owner's requirements at once: links must survive translation, the glued spacing must be fixed for good without touching tables, every article gets one or two outbound links, and those links come from a verified pool.

### 2.1 Links are stored as references, addresses are computed
**Principle: no person and no model ever writes or translates an `href`.** Article HTML stores what a link points to; code computes where that is in each language.

1. In `workers/shared` create one module (for example `links/`) used by the generator, the translator, the editor save path, the repair scripts and both renderers:
   - Reference forms on the anchor: `data-link="article:<translation_id>"`, `data-link="page:<route-key>"` (home, quote, services, services/cnc-machining, blog, blog/category/sheet-metal, industries, materials …), `data-link="material:<slug>"`, `data-link="src:<pool_id>"`.
   - `resolveLink(ref, lang)` returns the address: articles through `translation_id` to that language's slug with the right blog folder (`blogSegment()` exists in `languages.ts`); pages and materials through the one route table in `middleware/slugs.ts` (delete `SERVICE_SLUGS` and derive it, R5); `src:` through the pool, using the language variant when the pool has one (2.4).
   - `compileLinks(html, lang)` sets `href` on every `a[data-link]` from `resolveLink`. When an article has no version in that language, or a pool entry is disabled, the element becomes `<span data-link="…">text</span>`: the text stays, the reference stays, and the link comes back by itself the day the target exists. Never link to another language's article as a fallback.
   - Attributes written by `compileLinks`: internal links get `href` only (no `target`, no `rel`). Outbound links get `href`, `rel="noopener"`, `hreflang="<language of the source>"` when it differs from the page language, no `nofollow`, same tab.
2. `compileLinks` runs: when an English article is saved, when a translation is saved, when any article is published or its slug changes (recompile every article that references it), and nightly for all rows. It is idempotent. The stored `content` holds both `data-link` (the truth) and the compiled `href` (what renderers print), so `BlogPost.tsx` and the Worker renderer need no change beyond printing the HTML.
3. One-time migration of all 2,451 rows: parse every `<a href>`; map internal addresses back to references (blog slug of any language to its `translation_id`, service/quote/material/topic addresses through the route table; apply `01_link_fixes.csv` here: 866 replacements become correct references, 53 become unlinked spans because the target has no version in that language, 3 broken anchors are rebuilt by hand, the addresses are in the file). Any internal `href` that cannot be mapped is reported, not guessed.
4. Delete `addTargetBlankToInternalLinks` and the slug and spacing logic of `fix-links.ts`; the nightly pass becomes `compileLinks` plus the validator below. Add a new oracle version for the changed behaviour. The "Fix Links" button calls the same function and no longer reloads the HTML into Quill.

### 2.2 Translation that cannot break a link
Replace the link handling of `translate.ts` and `prompts/translate.v1.md` with a new prompt version and this procedure:
1. Before the model call, replace every anchor by a numbered token that hides all attributes: `<a data-link="article:abc" …>hemming edges</a>` becomes `<l1>hemming edges</l1>`. Keep a map `l1 → original opening tag`. Do the same for spans carrying `data-link`. Tables keep their existing placeholder handling.
2. The prompt says: translate the words inside `<lN>…</lN>`, keep every tag exactly once and unbroken, move it with the words it wraps so the sentence reads naturally in the target language, never add, remove, merge or nest tags, never output `href`.
3. After the call, validate: the set of tokens equals the source set, each opens and closes once, none is empty, none sits inside another, none is inside a heading unless the source was. On failure retry once with the error named; on a second failure keep that paragraph's translation with the link removed (plain text) and log it. Never save a row that fails.
4. Restore the opening tags from the map, then `compileLinks(html, lang)`, then `normalizeInlineSpacing` (2.3).
5. Outbound links need nothing else: the reference `src:<pool_id>` is language-neutral, so the French article gets the same source automatically, with the French version of the page when the pool has one, otherwise the same page marked `hreflang="en"`.
6. Anchor text guidance for the translator: the anchor is the natural phrase in the target language (the standard's number stays as it is, "ISO 2768:2026"); it is never the translated title of the target article and never the word "here".
7. Meta title and description: translated to the same limits as English (60 and 130 to 155); out-of-range answers are retried, never cut (R4).

### 2.3 Spacing around inline elements, fixed once and for all
1. **Remove the cause.** In `cleanHtmlContent()` delete the text-node trim (lines 258-265). If trimming is wanted, trim only the start of the first text node and the end of the last text node of a block element (`p, li, td, th, h2-h4, blockquote`), never text next to an inline element.
2. **One function, token based, no regex over the whole document.** `normalizeInlineSpacing(html)` in `workers/shared`: tokenise into tags and text (parse5, htmlparser2 or a small tokenizer; all run in Workers). It only ever changes whitespace at the edge of a text token that touches an inline element (`a, strong, b, em, i, span, code, mark`; not `sub`, `sup`, `br`). It never inserts or removes anything between two tags, so table structure cannot change. Rules:
   - Move leading and trailing whitespace from inside an inline element to outside it.
   - Before an opening inline tag: if the previous token is text ending in a letter, digit, or one of `, ; : . ! ? ) ] % ° » ” ’`, add one space. Do not add after `( [ / - – « „ “ ‘`, after a straight quote `"` or `'`, or at the start of a block.
   - After a closing inline tag: if the next token is text starting with a letter, digit or an opening bracket or quote, add one space. Do not add before `. , ; : ! ? ) ] % / - – » ” ’ …`. French keeps its own space before `; : ! ?` when the source had one.
   - Collapse runs of spaces to one. Leave `pre` and `code` blocks untouched.
   - Idempotent: running it twice gives the same bytes.
3. **Tests** (vitest, in `workers/shared`): the comma case (`results,<a>` gives `results, <a>`), the label case (`<strong>Label:</strong>Text`), brackets, quotes, slashes, units (`10<sup>3</sup>` unchanged), links inside `td` and `li`, nested `<strong><a>`, all 14 languages' punctuation, idempotence, and a property test over the real corpus: for every article, the sequence of tags before and after is identical and every `<table>…</table>` differs at most by whitespace inside text nodes.
4. **Where it runs:** end of generation, end of translation, editor save (server side), the nightly pass. Remove the regex spacing code from `generate-en.ts` and `fix-links.ts`.
5. **One-time repair** of all 2,451 stored rows with the same function (dry-run first; expected changes: about 1,008 articles for links, 94 for bold labels).
6. **Editor guard (R8).** On the server side of the article save, compare the number of `<table>`, `<tr>` and `<td>` elements with the stored row; if the save would remove any and the request does not carry an explicit "tables edited" flag, reject it with a clear message. In the editor, open articles that contain tables in source view by default. Replacing ReactQuill with an editor that supports tables is out of scope; note it as a follow-up.

### 2.4 The outbound link pool
1. Tables (schema generator, default-deny, read-only to the public):
   - `outbound_link_pool`: `id, publisher, kind, title, url, url_by_lang (json), supports, status (active | blocked_check | dead | disabled), last_checked_at, last_http_status, last_title, replacement_id, added_by, added_at, note`.
   - `article_outbound_links`: `translation_id, pool_id, position, supports_sentence, added_at` (one set per translation group: all 14 languages share it).
2. Seed the pool from `08_outbound_link_pool.csv` (296 entries). `url_fr` and `url_pattern_lang` fill `url_by_lang`: ISO catalogue pages exist in French at `/fr/standard/<id>.html`; EUR-Lex texts exist in every EU language at the pattern in the file (Norwegian uses English).
3. **Admission procedure for a new entry** (needed for the 13 articles with no match and whenever an article needs a better source): find the page with web search; open it; confirm it is the publisher's own page, is in the allowed kinds (standards body, EU or national law, industry association or institute, university or government reference, maker's data sheet or technical library, established trade publication), is not a competitor, and says what you will cite it for; record the title you read and the status; insert with `added_by`. Wikipedia, forums, AI-written pages and other manufacturers' sales pages are not admitted.
4. **Verification job** (weekly, Workers cron): request every active entry. 200 with a title that still matches: update `last_checked_at`. ISO entries: check against ISO Open Data (`https://www.iso.org/open-data.html`, the deliverables file): published and not withdrawn; when withdrawn, set `replacement_id` to the successor and flag the articles that cite it. 403 or 202 from publishers known to block scripts (iso.org, eur-lex.europa.eu, thefabricator.com, iec.ch): status `blocked_check`, keep the link, list in the monthly report for a browser check. Two consecutive 404 or 410: status `dead`; `compileLinks` then renders the anchors as plain text until a replacement is set. A report goes to the dashboard; nothing is deleted automatically.
5. **Validator** (runs on save and nightly): every external `href` in an article must belong to an active pool entry reached through `data-link="src:…"`; an article has at most two; none in the first paragraph, none in a heading, at most one per paragraph, the two never to the same page. A save that breaks this is rejected.
6. **Assignment for the existing 199 articles**: `09_article_outbound_links.csv`. Use `link_1` and, where present, `link_2`. For confidence **high** and **medium** (155 articles): open the source, find the sentence in the article it supports (the standard is usually already named in the text), and link that phrase. For **low** (31): read the article first; if the assigned entry does not support a real statement, choose one of the `backup_pool_ids` or admit a new entry. For **none** (13): admit a new entry of the kind named in `if_none_look_for`. Every article ends with at least one and at most two.
7. A source is linked only where its own text supports the sentence. A standard's catalogue page supports "specified in ISO NNNN" and its scope; it does not support a number from inside the paid text. If no support exists for a number, soften or remove the number rather than attach a link.
8. Rendering: the anchors in the text, plus a "Sources" list at the end of the article (publisher, title, address), generated from `article_outbound_links`, translated label through i18n.

**Phase 2 acceptance.** 0 internal `href` without `data-link`; 0 dead, redirecting or non-canonical internal links on the live site; 0 internal links with `target`; spacing property test green over the whole corpus; a French, a Finnish and a Hungarian article each show the same outbound sources as their English master with correct local internal links; pool seeded, validator and weekly job running.

## 6. Phase 3. Real 404, redirects, sitemap, head

### 3.1 Real 404 and redirects (Worker)
Today every unknown path returns status 200 with a 5,280-byte empty shell titled "Microns Hub | Precision Manufacturing On-Demand in Greece", without canonical or robots.
1. Unknown public paths return **404** with a rendered not-found page (header, footer, links to home, services, blog, quote; translated when the first path segment is a known language, English otherwise) and `<meta name="robots" content="noindex">`. Clear the would-404 list first; anything on it that should exist gets a redirect or a page.
2. `/` redirects **301 to `/en`** (x-default is English across the site).
3. `/{lang}/home` redirects 301 to `/{lang}` (14 addresses, all indexable and self-canonical today).
4. The duplicate blog folders redirect 301, path and query preserved: `/fi/blog` and `/fi/blog/*` to `/fi/blogi…`, `/sv/blog…` and `/nb/blog…` to `/…/blogg…`. 397 such addresses answer 200 today (`06_sitemap_and_duplicate_urls.csv`, finding "duplicate address").
5. Add 301s for the dead service addresses that old articles used (the links themselves are corrected in Phase 2): `/fi/palvelut/cnc-tyosto` to `/fi/palvelut/cnc-työstö`, `/da/tjenester/sproejtestoebning` to `/da/tjenester/sprojtestobning`, `/nb/tjenester/sproyetestoping` to `/nb/tjenester/sproytestoping`, `/sv/tjanster/sprutgjutning` to `/sv/tjanster/formsprutning`, `/sv/tjanster/platarbe` to `/sv/tjanster/platbearbetning`, `/en/injection-molding` to `/en/services/injection-molding`. `/fi/palvelut/levytyosto` already redirects; keep it.
6. App routes (`/login`, `/{lang}/login`, `/customer/*`, `/partner/*`, dashboard paths) keep serving the app with status 200 but must send `X-Robots-Tag: noindex`.
7. `/quote-request` without a language redirects to `/en/quote` (the language versions already do).
8. `http://micronshub.eu/*` reaches `https://www.micronshub.eu/*` in two redirects. The cause is two Cloudflare redirect rules (`microns_http_to_https`, then `microns_apex_to_www`), not Worker code: it is on the manual list.
9. Uppercase language codes (`/EN`, `/DE/...`) redirect to lowercase. A trailing slash (`/en/`, `/en/services/cnc-machining/`) redirects to the address without it (today it answers 200 with the right canonical; a redirect is cleaner).
10. Finnish duplicate article: `/fi/blogi/tinapinnoite-vs-hopeapinnoite-juotettavuus-sahkolittimille` and `/fi/blogi/tinapinnoite-vs-hopeapinnoite-juotettavuus-sahkoisissa-liittimissa` are two translations of the same English article with the same title. Find which one the other languages' hreflang points to, keep it, 301 the other, unpublish the duplicate row.

### 3.2 Sitemap
Generate `sitemap-complete.xml` from the same route table the Worker serves, so the two cannot drift.
- Add the 198 indexable pages that are missing: 182 material pages (`/{lang}/materials` and 13 detail pages in 13 languages; only English is listed today), 14 `/{lang}/cookie-policy`, `/pl/uslugi/obrobka-blach`, `/hu/szolgaltatasok/froccsontes`.
- Remove the two entries that redirect: `/pl/uslugi/obrobka-bluzy`, `/hu/szolgaltatasok/frccsnyomas`.
- No noindex page (`/{lang}/terms`), no paginated `?page=` address, no redirecting address.
- Keep hreflang alternates and real `lastmod`. Add `image:image` entries for every page that has content images (70 today).
- The Finnish service slugs contain `ö`; write them percent-encoded in the sitemap exactly as the canonical tag prints them.
- A test asserts: every sitemap URL answers 200, is self-canonical and indexable; every indexable 200 page reachable by links is in the sitemap.

### 3.3 Head clean-up
- The four `agent:*` meta tags are not in this repository: Cloudflare's Search for Agents injects them (R9). Do nothing in code; the owner decides in the dashboard whether to resume the feature or switch it off.
- Remove `<link rel="preconnect" href="https://cfjrtmtaitwzggzpkhxi.supabase.co">` if no public page still calls that host.
- The cookie banner or old pages link `/cookie-policy` without a language (Search Console counts 557 internal links to it) and `/privacy-policy`, `/blog`, `/services` answer with the empty shell: redirect each language-less main path to its `/en/…` page and correct the links.

**Phase 3 acceptance.** Ten made-up paths return 404; every redirect above returns 301 to the stated target; the sitemap test passes (every sitemap URL is 200, self-canonical and indexable; every indexable 200 page reachable by links is in the sitemap).

## 7. Phase 4. Titles, descriptions and markup of all 2,451 articles

### 4.1 Remove the truncation (R4)
Delete the cuts in `translate.ts` lines 326-327 and `generate-en.ts` lines 206-208. The generator and the translator must return values inside the limits (validated, retried when out of range); the head prints what the database holds. Then rewrite the stored values that were cut.

### 4.2 Title rule (stored `meta_title`, printed as `<title>` and `og:title`)
- 60 characters or fewer including the suffix, never an ellipsis, no ALL CAPS, sentence or title case as natural in the language.
- Shape: `<topic phrase with the main search term first> | Microns Hub`. If the topic phrase alone is 49 to 60 characters, print it without the suffix. If it is longer than 60, rewrite it shorter; never cut.
- English: 134 titles are over 60; 133 fit by dropping the suffix. Do that by rule. One needs a rewrite (find it with `title_without_brand_len > 60` in `02_articles_en.csv`). 17 English titles have no suffix and are fine if 60 or under.
- Translations: 1,448 are cut with "..." and 592 more are over 60 (`04_articles_translations.csv`, issues `TITLE_CUT_WITH_ELLIPSIS`, `TITLE_OVER_60`). Write a new title for each from the article's own H1 in its own language, by the rule above. Do not translate the English title word for word: use the term a buyer in that language would type (the service pages in `07_main_pages.csv` show the established term per language, for example "CNC-Bearbeitung", "usinage CNC", "obróbka CNC", "lavorazione CNC").
- The title must differ from the H1 only by being shorter; it must not promise something the article lacks.
- Uniqueness: no two pages in one language share a title (one Finnish pair does today; it disappears with the redirect of Phase 3).

### 4.3 Description rule (`meta_description`)
- One or two full sentences, 130 to 155 characters, ending with a full stop, no ellipsis, no cut word. States what the reader learns, with the main term and one concrete detail (a number, a standard, a material). No "Learn more", no brand unless natural.
- English: 88 are cut at 160 without end punctuation, 103 are exactly 160. Rewrite those 103.
- Translations: 1,684 end in "..." and 28 are under 110 characters. Rewrite them in the language of the page.
- `excerpt` (shown on blog index and topic pages) follows the same rule; several are cut mid-sentence.

### 4.4 Markup cleaning (stored `content`)
Apply to every article, by script, with a dry-run diff reviewed on 20 random articles per language:
- Remove `<br>` used as spacers between block elements (908 articles carry rows of them; 62 English). Paragraph spacing belongs to CSS.
- Remove empty `<p></p>` (20 articles) and inline `style` attributes (43).
- Wrap every body in the same `<div class="blog-post">` (113 lack it; 62 English), or better, stop depending on the wrapper in the template.
- Exactly one H1 per page: the template prints it. Remove any `<h1>` inside `content` (`/en/blog/5-axis-vs-3-axis-cnc-milling-when-the-extra-cost-pays-for-itself` prints its H1 twice).
- Heading order: H2 for sections, H3 under them, no jumps.
- Tables keep `<thead>`; add `scope="col"`.
- One Spanish article still contains Markdown asterisks: convert.
- Four articles contain English paragraphs inside a translation (`ENGLISH_PARAGRAPHS` in file 04): translate those paragraphs.

**Phase 4 acceptance.** 0 titles over 60, 0 titles or descriptions containing "..." or "…", 100% descriptions 130 to 160 characters ending in sentence punctuation, 0 pages with H1 count other than 1, 0 `<br>` between blocks.

## 8. Phase 5. Technical SEO in the templates (Worker and React, all page types)

### 5.1 Same links for crawlers and visitors
The server-rendered `nav aria-label="site"` has seven links. React's header and footer have about 25 (six services, materials, industries, education, blog, about, our work, contact, four legal pages). Print the same header and footer link set in the Worker HTML, in the page's language, from one shared definition.

### 5.2 Images in the HTML crawlers receive
504 of 532 main pages have no `<img>` in the Worker HTML; React adds them later. For every image React shows in `<main>`, the Worker HTML must contain the same `<img>` with `src`, `srcset`, `width`, `height`, `loading` and a translated `alt`.
- Alt text missing after render: all 10 images on `/{lang}/industries`, 9 of 15 on `/{lang}/our-work` (28 pages in file 07 carry `IMAGES_WITHOUT_ALT`). Write alt text that says what the photo shows (part, process, material), in 14 languages, through i18n.
- `/{lang}/services/3d-printing` has no photo while the other five service pages have one. Do not add a stock or generated photo. Leave the slot and put it on the manual list.
- The first image in view is `loading="eager"` with `fetchpriority="high"`; the rest lazy. Always set width and height (articles on mobile have layout shift 0.16).

### 5.3 One preview image per page
All 2,771 pages use `/lovable-uploads/a27a8329-…png` (the logo) as `og:image` and `twitter:image`.
- Main pages: the page's own hero photo cropped to 1200x630 (files exist under `/images/workshop/`). Home: a composed image with logo and one photo.
- Articles and topic pages: generate a 1200x630 card per article at build or publish time (title in the page language, topic label, logo, the topic's workshop photo as background). Store in R2 under a stable path, reference it in `og:image`, `twitter:image` and in the Article structured data `image`.
- Print `og:image:alt`.

### 5.4 Structured data
- **Organization** (every page): add `sameAs` with the profile URLs the owner confirms (manual list). Keep one `description` sentence that matches the About page wording. Add `foundingDate` and `founder` only from `FACTS.md`.
- **Article** (2,451 pages): add `image` (5.3), `wordCount`, `author` as a `Person` with `name`, `jobTitle`, `url` (author page) once the owner has supplied the author data, `reviewedBy` likewise, `citation` (the pool sources of Phase 2.4), `dateModified` = the real last content change (1,216 articles print `dateModified` equal to `datePublished`; after this work every edited article gets today's date, the others keep theirs). Use `TechArticle` for the type.
- **Service** pages: add `image`, `areaServed` as a list of the 14 countries rather than "Europe" if `FACTS.md` confirms delivery there, and link `hasOfferCatalog` items to the new sub-pages.
- **Material pages**: add `TechArticle` (headline, description, author, dateModified, about) next to the existing BreadcrumbList and FAQPage.
- **FAQPage**: keep where questions are visible on the page; the text in the markup must equal the visible text.
- **WebSite** on home: fine. Do not add a SearchAction unless a real search results URL exists.
- Validate every type with Schema.org validator output in tests (parse, required fields present).

### 5.5 Article template additions (allowed changes only)
- Author line under the H1: "By <name>, <role>" linking to an author page, and "Reviewed by <name>" when present. Render nothing until real author data exists; never a made-up name.
- Visible "Last updated <date>" when `dateModified` differs from `datePublished`.
- Featured image slot above the first paragraph (from `featured_image`; the old AWS links are dead, so only render when the file exists in R2).
- A "Sources" section after the FAQ, before related articles: numbered list, generated from `article_outbound_links` (Phase 2.4): publisher, title, address.
- One call-to-action block rendered by the template after the body (replaces the sales sentences removed from the text in Phase 7): heading, one sentence, button to the quote page of that language. Translated through i18n, identical on all articles, visually separate from the article text. The 24-hour quote promise is confirmed and is stated here, once.
- Related articles: keep 6, chosen by shared topic and shared terms rather than by date.

### 5.6 Topic pages and blog index
- 41 of 70 topic pages have titles over 60 characters and 12 have descriptions under 120 (file 07). Write titles of the shape `<Topic> articles and guides | Microns Hub` within 60, and descriptions by rule 2.3.
- Each topic page links its service page (sheet metal does; add CNC, molding, surface finishes, and for casting and materials the materials hub) and the material pages that topic covers.
- Paginated pages (`?page=N`): self-canonical and indexable is correct; add `rel="prev"`/`rel="next"` link tags and hreflang to the same page number in other languages where that page exists.

### 5.7 Small items
- `/{lang}/cookie-policy` is indexable but was not in the sitemap (now added). `/{lang}/terms` is noindex: leave, and ask the owner in the manual list whether to index it.
- Soft hyphens (U+00AD) inside headings on 7 pages: `/da/tjenester/sprojtestobning`, `/da/tjenester/overfladebehandling`, `/fi/palvelut/ruiskupuristus`, `/fi/palvelut/pinnan-viimeistely`, `/nb/tjenester/sproytestoping`, `/nb/tjenester/platarbeid`, `/nb/tjenester/overflatebehandling`. Remove the character from the data and use CSS `hyphens:auto` with the right `lang`.
- Security headers are fine. Add `Content-Security-Policy` beyond `frame-ancestors` only if you can do it without breaking the app; otherwise note it.

**Phase 5 acceptance.** For 20 sampled pages per type the Worker HTML and the rendered DOM have the same set of internal links, the same images with alt, one H1, one canonical; every page has a unique `og:image` that answers 200 with type image; structured data parses with no missing required field.

## 9. Phase 6. Main pages, page by page

Work from `07_main_pages.csv` (534 rows). The English page of each type is the reference; apply the change in all 14 languages, written natively, not machine-literal. Content lives in `content_pages`, `service_pages`, i18n files and React components: find the source for each before editing.

### 6.1 Language deviations to correct
| Address | Problem | Fix |
|---|---|---|
| `/hu/rolunk` | H1 "Európai gyártás — mérnök által vezérelt, 14 nyelven" is old copy | H1 = Hungarian for "About Microns Hub" as in the other languages |
| `/hu/kapcsolat` | H1 "Kapcsolat — Microns Hub" | "Kapcsolat" plus the same subtitle the other languages use |
| `/hu/munkaink` | H1 claims "case studies from 11 industries" | Hungarian for the new English H1 (6.2); remove the count |
| `/hu/education` | H1 with em dash and old wording | align with the English H1 |
| `/hu/iparagak` | 15 H2 where others have 14 | remove the stale section |
| `/{lang}/about` in it, nl, pl, pt, sv, da, fi, nb, cs | H1 is only "About us" in that language ("Chi siamo", "O nas", "Om oss", "Meistä"…) | "About Microns Hub" in that language, as en, de, fr, es have |
| `/{lang}/our-work` in de, fr, es, it, nl, pl, pt, sv, da, fi, nb, cs | one-word H1 ("Referenzen", "Projekty", "Lavori") | translate the new English H1 (6.2) |
| `/fi`, `/fi/yhteys` | 334 and 150 words against 472 and 224 in English | check for sections or FAQ answers that were not translated |
| `/{lang}/education` in es, it, nl, pl, pt, da, fi, nb | 7 H2 where English has 6 | compare section by section; remove or add so all match |
| `/{lang}/services/cnc-machining` outside English (13 pages) and sheet metal | 11 links where English has 18: the material links exist only in English | add the same material links in every language |
| `/nb/tjenester/3d-printing`, `/nb/tjenester/cnc-bearbeiding` | 7 H2 where others have 8 | add the missing section |
| `/da/tjenester/hurtig-prototypering` | 17 H3 where others have 19 | add the two missing items |
| `/en/education`, `/es/education` | description is 304 and 339 characters (the first paragraph) | write a description by rule 4.3 |

### 6.2 Page-type changes (English wording given; localise for all 14)
**Home `/{lang}`.** Keep title and H1. Add a "Materials we work with" block linking the 13 material pages. Make the eight industry links go to their own anchors (`/en/industries#aerospace` and so on) instead of eight links to the same address. Six workshop photos in the Worker HTML with alt text.

**Services hub `/{lang}/services`.** H1 "European On-Demand Manufacturing Services" and title "Manufacturing Services for Custom Parts" say different things. Use "Manufacturing services for custom parts" in both. Add links to the materials hub, the five blog topics and the new sub-pages.

**Six service pages.** Today all six share the H2 set "Overview, Capabilities, Materials, Tolerances and specifications, Applications, Frequently asked questions, Related services". Replace with headings that carry the term, per page:
| Page | New H2 set (English) |
|---|---|
| CNC machining | What our CNC machining service covers · CNC milling and turning capabilities · Materials for CNC machining · CNC machining tolerances and surface finish · Typical CNC machined parts · CNC machining questions · Related services |
| Sheet metal | What our sheet metal service covers · Laser cutting, bending and welding capabilities · Sheet metal materials and thicknesses · Sheet metal tolerances · Typical sheet metal parts · Sheet metal questions · Related services |
| 3D printing | What our 3D printing service covers · FDM, SLA and SLS capabilities · 3D printing materials · 3D printing tolerances and wall thickness · Typical 3D printed parts · 3D printing questions · Related services |
| Injection molding | What our injection molding service covers · Tooling and molding capabilities · Injection molding materials · Injection molding tolerances · Typical molded parts · Injection molding questions · Related services |
| Surface finishes | What our finishing service covers · Anodizing, coating and plating capabilities · Which finish for which material · Coating thickness and tolerances · Typical finished parts · Surface finish questions · Related services |
| Rapid prototyping | What our prototyping service covers · Prototyping processes compared · Tolerances by process · Typical prototypes · Rapid prototyping questions · Related services |
In each language build the heading from the term already used in that page's title.
Also on each service page:
- At least 25 internal links in `<main>`: every material page that applies, the matching blog topic page, four to six of the strongest articles of that topic (choose by relevance to the page's sections; vary anchor text; never the same anchor twice), industries, the sub-pages, quote.
- Link the standards the page already names to the matching pool entry (`08_outbound_link_pool.csv`, as `data-link="src:…"`; main pages may carry more than two outbound links): ISO 2768 (now ISO 2768:2026, say so), ISO 286 for fits, ISO 9013 on sheet metal, ISO 20457:2026 on molding, ASTM A967 edition -25 and AMS 2700 and the anodizing standards on surface finishes, ISO/ASTM 52900 on 3D printing.
- Every number (work envelope, thickness, tolerance) must be in `FACTS.md` as confirmed; anything unconfirmed goes on the manual list and is worded without the number until confirmed.
- Rapid prototyping is the thinnest (about 900 words): add a comparison table of the processes (best for, typical materials, minimum quantity) from confirmed facts.

**New sub-pages** (new URLs are allowed): CNC milling, CNC turning, laser cutting, sheet metal bending, welding, anodizing, powder coating. English under `/en/services/<parent>/<slug>`, other languages under the localised parent with an ASCII localised slug. 600 to 900 words each: what it is, what we can make (confirmed facts only), design rules with numbers and a linked standard, materials (linked), tolerances, three to five related articles, FAQ of four real questions, quote button. Service and BreadcrumbList structured data, hreflang across all 14, in the sitemap, linked from the parent page, the services hub and the related articles. Build English first, get it reviewed in the pull request description, then the 13 languages.

**Materials hub and 13 material pages (x14).** Strong template; add: links on the standards named (EN 573-3, EN 10088, ASTM B221, B209, F136 and so on, see the per-page list in the audit report) to the publisher or to the catalogue entry; ISO 2768 wording updated to the 2026 edition; a link to the comparison article of that material where one exists (for example 6061 to "Aluminum 6061-T6 vs. 7075-T6", 304 and 316L to "Stainless Steel 304 vs. 316L", titanium grade 5 to "Titanium Grade 5 vs. Grade 2", POM to "Acetron GP vs. Delrin" and "POM-C vs. Nylon 6/6", PEEK to "Peek vs. Ultem", brass to "Brass C360", copper to "Copper C110 vs. C101"); the reverse link from those articles to the material page; `TechArticle` data.

**Industries.** Alt text on the 10 photos. Each industry block links two or three matching articles and the materials it names. Link ISO 12944, ISO 3834-2, IEC 60297 and ASTM A967 where they are named. The ten identical buttons "Quote a part for this industry" carry the industry in the link (`/en/quote?industry=aerospace`) only if the form reads it; otherwise vary the button text.

**About.** Owner photo and three workshop photos in the HTML with alt text (files from the owner, see the manual file). `Person` data for the owner linked from Organization `founder`. The wording "direct manufacturer… we make your parts ourselves in Heraklion" is confirmed by the owner; use the same sentence in `llms.txt`, the Organization description and the home page.

**Our work.** New H1: "Custom parts we have made". Alt text on all 15 images. The page says photos are "not always the exact part described": for each of the ten cases either attach the real photo and numbers the owner confirms, or retitle the section "Example projects" and remove outcome claims. Decision on the manual list; implement whichever is answered, default to "Example projects".

**Contact, Quote, Legal, Privacy.** No content change. Contact: add opening hours to the page and to Organization if confirmed.

**Phase 6 acceptance.** File 07 regenerated from the live site shows no `H1_STALE_OLD_COPY`, `SOFT_HYPHEN_IN_HEADING`, `IMAGES_WITHOUT_ALT`, `DESC_OVER_160`, `FEWER_LINKS_THAN_EN`, `H2_COUNT_DIFFERS`; every service page has 25 or more internal links in `<main>` in every language; all new sub-pages return 200 in 14 languages with reciprocal hreflang.

## 10. Phase 7. Article repair: all 199 English articles

Every English article has the same faults (`02_articles_en.csv`): the sales sentence (198), the sales paragraph (196), no outside source (199), no image (199), the company as author (199), the same three body links with "our manufacturing services" as anchor 144 times, and about two links to other articles (15 have none). 134 already name standards, 245 different ones, without a link; 63 cite a standard that is withdrawn, replaced or does not exist (`10_standards_corrections.csv`).

Work topic by topic (CNC machining strategy 61, Materials and surface engineering 41, Tooling and injection molding 40, Sheet metal and fabrication 38, Die casting and metal casting 19), in batches of 20. After each batch run the validators, deploy, and append the batch to `article-repair-log.md` (address, sources linked with the sentence each supports, internal links added, words removed, figures added, anything you could not source). Do not wait for approval between batches. The owner reviews the log as it grows; apply his corrections to the remaining batches.

### 7.1 Per-article procedure (English), previous `content` saved to `article_revisions`
1. **Read the whole article.** List the factual claims a specialist would want a source for. Mark claims that look wrong or too precise to be true.
2. **Remove the sales text** that prompt v1 ordered: the paragraph "For high-precision results, <link> from Microns Hub." (variants of the link text: "Get a quote in 24 hours", "Get your custom quote delivered in 24 hours", "Request a free quote and get pricing in 24 hours", "Submit your project for a 24-hour quote", "Receive a detailed quote within 24 hours"); the paragraph starting "When ordering from Microns Hub, you benefit from direct manufacturer relationships…" or "When working with Microns Hub…" and any sentence comparing with "marketplace platforms"; sentences of the form "Our … services…/Through our manufacturing services…" that say nothing technical (keep a real technical point, drop the pitch). The template call-to-action replaces them.
3. **Fix the fixed links.** Remove the `/en/services` links anchored "our manufacturing services" or "manufacturing services". Keep at most one service link, where the process is first discussed, with a descriptive anchor.
4. **Internal links** (as references, Phase 2.1): three to five to other articles where this article mentions their subject (first mention only; the anchor is the natural phrase, never the full title, never the same anchor twice on a page); one to a material page when one of the 13 materials is discussed (aluminium 6061, 6082, 7075; stainless 304, 316L; S235/S355; C45; titanium grade 5; brass CuZn39Pb3; copper Cu-ETP; POM; PEEK; PA12); one to the topic page. No more than one link per 150 words. Add the reverse link where it is natural.
5. **Standards.** Apply `10_standards_corrections.csv`. ISO 2768-1 and -2 (the 1989 parts) are withdrawn: ISO 2768:2026 replaces part 1 and ISO 22081:2021 replaces part 2. Name the 2026 edition; keep the class letters f, m, c, v only after reading the ISO page for the new edition, and do not describe changes you have not read. ISO 4287 becomes ISO 21920-2:2021, ISO 4288 becomes ISO 21920-3:2021, ISO 20457 is the 2026 edition, ISO/TS 16949 is IATF 16949. Where a cited standard does not exist or does not cover the claim (for example ISO 8486 in the perforated-sheet article is a standard for abrasive grain sizes), correct the text.
6. **Outbound links:** one or two, from the pool, by Phase 2.4 items 6 and 7.
7. **Tighten** only where needed: filler openings, repeated summaries, generic sections. Keep the technical tables. Do not shorten for its own sake and do not add words without information.
8. **Figures.** One or two per article: an own photo from the owner's folder when one matches (`docs/rebuild/IMAGES.md`, `/images/workshop/`), or a diagram you draw as inline SVG that explains the geometry or comparison in the article, labelled "Illustration", with translated title and caption, width and height. No stock photos, no generated photos, nothing presented as a Microns Hub part unless it is one.
9. **Title, description, excerpt** by the Phase 4 rules, rewritten after the content change.
10. **Author.** Set `author_id` to the real author when the owner has supplied one (manual file); until then the company stays as author and nothing is invented. Set the modified date.
11. **Self-check before saving:** no certificate claim; no sales boilerplate; every outbound link is a pool reference, opened, and supports its sentence; no `href` written by hand; `normalizeInlineSpacing` and the validators pass; one H1; word count within 15% of before unless you removed real duplication.

### 7.2 Two articles on one query
`/en/blog/ejector-pin-marks-negotiating-safe-zones-on-cosmetic-surfaces` (molding) and `/en/blog/ejector-pin-marks-designing-safe-zones-on-cosmetic-cast-surfaces` (casting): put the process in the first words of each title, state the difference in each first paragraph, link each to the other.

**Phase 7 acceptance.** 199 of 199: no sales boilerplate, one or two pool sources, three or more links to other articles, one or two figures, corrected standards, all Phase 4 checks passing.

## 11. Phase 8. Translations: all 13 languages for all 199 articles

1. **Fix the engine first.** 38 of the 43 incomplete articles are the September and October 2026 ones, which exist only in en, de, fr, es, it, nl (some pt): pl, sv, da, fi, nb, hu, cs stopped. `TARGET_LANGS` in `languages.ts` still lists all 13, so the loss is at run time (time budget, rate limit, a rejected translation or the queue). Find it in `workflows/content-daily.ts` and the translations queue consumer, fix it, and add an alert when an article is older than three days without all 13 versions.
2. **Each repaired English article is re-translated** with the new procedure (Phase 2.2): changed paragraphs, captions, alt text, title, description, excerpt. Prefer translating changed paragraphs over the whole article where the alignment is certain; otherwise translate the whole article and keep the slug. The sales sentences and paragraphs disappear from the translations because they are gone from the master; verify by searching each language for the quote-page link inside a one-sentence paragraph.
3. **Create the 336 missing versions** (`05_missing_translations.csv`) from the repaired English articles.
4. **The Finnish duplicate** (Phase 3 item 10 of the redirects) is removed before retranslation.
5. Terminology: each language's established terms from the service pages (`07_main_pages.csv` shows them); standard numbers, alloy names and units unchanged; decimal comma and spacing as the language writes them.
6. Four translations contain English paragraphs and one Spanish article contains Markdown asterisks (`04_articles_translations.csv`): they are replaced by the retranslation.

**Acceptance.** 199 x 14 = 2,786 article pages, reciprocal hreflang with 15 entries each, the same outbound sources in every language, no English paragraphs, no "..." in any title or description, every internal link local to its language or plain text.

## 12. Phase 9. Keep it fixed: an audit script in the repo

Build `scripts/seo-audit/` (TypeScript, runs against a base URL; fast checks in CI on preview, the full crawl nightly and after each deploy). It fetches the sitemap, follows internal links to closure, and writes the same file layout as `docs/seo-audit-2026-12-15/` so runs can be compared.

| Check | 15 Dec 2026 | Target |
|---|---|---|
| Unknown path returns 404 | no (200, same 5,280-byte shell) | yes |
| Indexable 200 pages missing from the sitemap | 198 | 0 |
| Sitemap entries that redirect or are noindex | 2 | 0 |
| Duplicate addresses answering 200 (`/home`, wrong blog folder) | 411 | 0 |
| Dead internal links | 182 | 0 |
| Internal links to a redirect / to a non-canonical address | 58 / 679 | 0 / 0 |
| Malformed anchors | 3 | 0 |
| Internal anchors without `data-link`, or with `target` | all / 155 English articles | 0 / 0 |
| Glued spacing around inline elements | 1,008 articles (links), 94 (bold) | 0 |
| Pages with a canonical count other than 1, or not self-canonical | 0 | 0 |
| hreflang not reciprocal | 13 (the Finnish duplicate) | 0 |
| Titles over 60 or with an ellipsis | 2,174 articles, 41 topic pages | 0 |
| Descriptions with an ellipsis, cut, over 160 or under 120 | 1,700+ | 0 |
| Pages with H1 count other than 1 | 1 | 0 |
| Distinct `og:image` across pages | 1 | one per page |
| Main pages with no image in Worker HTML | 504 of 532 | only pages without images by design |
| Images without alt | 19 per language on two pages | 0 |
| Articles with one or two pool sources | 0 of 2,451 | all |
| External links outside the pool | 0 | 0 |
| Pool entries dead or unchecked for 8 days | n/a | 0 |
| Articles with sales boilerplate | 198 English and their translations | 0 |
| First-person certification claims | 16 English articles and their translations | 0 |
| Articles present in all 14 languages | 156 of 199 | 199 |

Numbers from the owner's consoles on 15 Dec, to compare in January (the script cannot read them; the manual file covers it): Google indexed 511 pages and did not index 2,470 (1,107 crawled but not indexed, 1,030 discovered but not indexed, 244 redirects, 38 duplicates without canonical, 15 not found); 2 clicks and 297 impressions in 28 days, average position 58; 6 external links. Bing: 550 clicks and 24,300 impressions in three months; its recommendations name identical titles, identical descriptions and short descriptions on many pages (the empty shell pages, the duplicate addresses and the cut descriptions explain all three); 4 referring domains.

## 13. Order

1. Section 0: deploy current `main`, write the confirmed facts, first audit run.
2. Phase 1: backup, generator prompt v2 (or pause the workflow), certification claims.
3. Phase 2: link references, translation procedure, spacing function and one-time repair, outbound pool, the 922 link fixes through the migration. Deploy. This closes the owner's "Fix Links" problem for good.
4. Phase 3: real 404, redirects, sitemap. Deploy.
5. Phase 9 script wired into CI, so every later phase is measured.
6. Phase 4: titles, descriptions, markup for all 2,451 articles. Deploy.
7. Phase 5: templates (links and images in Worker HTML, preview images, structured data, article additions). Deploy.
8. Phase 7 and Phase 8 together, batch by batch: 20 English articles repaired, their 13 translations, deploy, log, next batch, until all 199 are done; then the 336 missing versions.
9. Phase 6: main pages and the seven sub-pages in 14 languages, in parallel with step 8 where sessions allow.
10. Final full audit run; write the before and after table into `PROGRESS.md`.

If anything here conflicts with what the code or the database shows, write the conflict into `PROGRESS.md`, take the option that keeps URLs stable and data recoverable, and continue with the next item.
