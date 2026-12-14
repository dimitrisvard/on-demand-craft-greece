# i18n-public-audit: review (14 Dec 2026)

Independent review of the step. The implementer's crawl data was re-analysed with a separate script, six
languages (hu, fi, pl, cs, pt and English as reference) were crawled again with Playwright at 1440 px (25 page
types each, every non-GET request blocked), the raw Worker HTML of 21 page types was fetched for all 14 languages,
and the public rows (`content_pages`, `service_pages`, `articles`) were re-read. The nb crawl did not finish in
time; nb was checked through the implementer's crawl data and the Worker HTML only.

## What holds

- Worker HTML, all 13 languages, 21 page types: `lang` attribute, one canonical, 15 hreflang links, translated
  title and description, no English sentence in `<article id="seo-content">`. H1 and H2 of the Worker HTML are
  all present in the React page (compared per language from the crawl).
- Every address the migration writes into a row (98 different ones) answers 200 with a self-canonical, except
  `/cs/prumysl` and `/cs/nase-prace`, whose canonical the same migration corrects.
- The sitemap lists `/cs/prumysl`, `/cs/nase-prace` and `/{lang}/education` (cs: `/cs/vzdelavani`), the
  addresses the step now links to.
- `content_pages` / `service_pages`: no English text left in a non-English row.
- The texts in the fragment read as natural translations; exceptions are listed below.

## Found and fixed

| # | Finding | Fix |
|---|---|---|
| 1 | **Half of the English blog excerpts and meta descriptions were missed.** The generator called a text English only when it had two words from a short list; "Expert guide on controlling wall thickness uniformity to prevent warpage…" has one. After migration 0004 about 400 excerpts / descriptions on blog cards and in `<meta name="description">` would still have been English. | `looksEnglish(text, lang)` in `scripts/rebuild/build-i18n-rows-migration.mjs` now also counts English function words that are not words of the row's language, and the usual words of these blurbs. Migration regenerated from the same snapshot: **730** article updates instead of 330 (all 330 earlier statements unchanged). Checked on a copy of the rows in SQLite: 1,416 statements, each changes exactly one row, a second run changes nothing, and no English excerpt, description or title is left except in the two articles whose whole text is English. |
| 2 | Two article titles still English on translated articles (es "Plating and Painting Cast Surfaces…", hu "Expanded Metal vs. Perforated Sheet…"). | Translated by hand (`TITLE_FIXES` in the generator), written by migration 0004, guarded by the old title. |
| 3 | **Meaning error in 10 languages:** the note for brass CuZn39Pb3 ("free-cutting") was translated as free-cutting *steel* (cs "automatová ocel", da/nb/sv "automatstål", de "Automatenstahl", fi, hu, nl, pl) and as "automatico" in it. | `mh_q_note_free_cutting` corrected (de "Automatenmessing", pl "mosiądz automatowy" …). A test keeps the word steel out of it. |
| 4 | Password reset: after "Send reset link" a toast said "Password reset email sent / Please check your email…" in English in every language; server errors (rate limit, same password) were shown as the raw English server message. Same English toasts for sign-up and profile update in `AuthContext`. | Toasts go through `i18n.t` (`mh_auth_check_inbox`, new `mh_auth_toast_*`); `ResetPassword.tsx` shows the page-language text (`mh_auth_err_rate`, `mh_auth_err_send`, `mh_auth_err_change`, new `mh_auth_err_same_password`). |
| 5 | Quote page: the tab title changed after load from the Worker title ("Árajánlatkérés egyedi gyártású alkatrészekre") to the old key `seo_quote_title` ("Szerezzen gyártási árajánlatot", da "Få dit produktionsbud", pt "Obtenha Seu Orçamento de Manufatura"), because the main site also has a tenant record. | `Quote.tsx`: the Worker title for the main site; another tenant gets the page heading with its name. |
| 6 | Worker crawler footer and breadcrumbs (every page, every language) took their labels from old machine-translated keys: "Industrias que servimos", "Branże, którym służymy", "Legfrissebb frissítések" for the blog link, "Få dit produktionsbud", Brazilian "Entre em Contato". | Values corrected in the review fragment to the words of the visible navigation: `seo_quote_title`, `seo_industries_title`, `blog_title`, `seo_about_title`, `seo_contact_title`, `seo_services_title` (pt). No code change. |
| 7 | Fallback lead of the About page when its row is missing (`about_hero_subtitle`): unreadable in it, nl, cs, pl ("ABBIAMO SVOLTO IL NOSTRO COMPITO…") and "revolutionize manufacturing in Greece" in all. Not visible today. | One confirmed sentence in 14 languages (direct manufacturer, Heraklion, the four processes). `our_work_title`, `our_work_intro`: Brazilian wording in pt corrected. |
| 8 | Town name not consistent: footer es "Heraclión", hu "Iráklio", while the legal pages say "Heraklion" (es) and "Héraklion" (hu). | `mh_footer_place` es, hu aligned with the legal pages. |
| 9 | Cookie banner link named differently from the page it opens in fr, hu, cs. | `cookie_policy_link`, `mh_cookie_banner_more` use the title of the cookie page. |
| 10 | Smaller wording: it "Parte 1" (the form says "pezzo" everywhere else), it "acetalica", hu "Repülőgépipar" for aerospace. | "Pezzo", "resina acetalica", "Repülőgép- és űripar". |

New keys of the review are in `scripts/rebuild/i18n-fragments/i18n-public-audit-review.json` (14 keys, 14 languages);
corrections of the step's own keys were made in `i18n-public-audit.json`.

## Tests

- `workers/site/test/i18n-public-audit.test.ts`, changed on purpose: the check "nothing English is written into
  an article" now passes the row language and accepts title updates. Added: both fragments have 14 languages,
  a text and the placeholders of the English text for every key; the brass note; the wider English check with
  Dutch, Danish, Italian and Finnish sentences that must not be flagged; the title translation.
- `tests/frontend-api/reset-password.test.tsx`, changed on purpose: a failed reset request no longer shows the
  raw English server message ("…after 40 seconds"); the test expects the "too many attempts" text instead.
- Full list from the work order, run after the fixes: workers/site 45 files / 1,748 tests, workers/ops 178 files /
  3,499 tests, workers/shared 61 files / 2,381 tests, `cf:typecheck:all` clean, `tsc -p tsconfig.app.json` 43
  errors (the allowed number), `vite build` done, frontend-api 20 files / 299 tests, `test:node` 19 pass,
  `validate-meta` 238/238.
- Not done: a trial merge of the fragments into `src/locales` to run the suites against the merged texts (the
  locale files are off limits in this step). No test file names one of the old values that the fragments change.

## Rule 8 (no invented facts)

Nothing invented was found in the fragments, labels or the migration. The contact-success page no longer
promises 24 hours. The new article excerpts are the opening sentences of the articles themselves, so they repeat
what the article says (for example "45 000 € per year" in a conveyor-rail article); that is article content, not
a company claim, but the owner may want the articles read for such figures at some point.

## Left for the owner

1. **Order of the release:** merge both fragments, deploy, and apply migration 0004 in the same go. Until 0004
   runs, `/cs/odvetvi` and `/cs/projekty` answer 301 to pages whose canonical still names the old address.
2. The legal identity line in the footer ("MICRONS HUB DV Ε.Ε., VAT EL803129638, GEMI …, Industrial Area,
   Street B 4, 71601 Heraklion, Greece") is English in every language, and the Worker line adds "Crete" while the
   React line does not. Left as registered; a decision is needed on whether to show "VAT" and the country in the
   page language.
3. `/{lang}/login`, `/{lang}/reset-password` and unknown addresses: the crawler HTML is the English shell
   (`lang="en"`, English title and description). Visitors see the translated page.
4. Two articles are English in fi and sv (whole text); they need a translation or to be unpublished.
5. da and nb "Finish" as a label in the case studies of the Our work rows: a loanword in use in both languages,
   left as it is.
6. `/impressum` without a language prefix still opens an old English-only page with two missing keys
   (`impressum_phone`, `impressum_email`); it is not linked from anywhere.
7. 390 px: not crawled page by page in the review either. The strings are the same keys as at 1440 px.
