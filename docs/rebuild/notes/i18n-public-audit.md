# i18n-public-audit (14 Dec 2026)

Goal: nothing English, no raw key and no wrong-language text on the public site in the 13 non-English languages.

## How it was checked

1. Live crawl with Playwright (Chromium) of https://www.micronshub.eu in every language, 1440 px wide: home, services
   index, six service pages, industries, about, contact (empty submit), our work, education, quote form (every step
   up to the review, selects opened, validation errors, drop zone; never submitted), quote success, blog index,
   category, page 2, search, one article (chrome only), login, register, reset password, four legal pages,
   an unknown address, cookie banner, quote popup, language switcher. Every non-GET request was blocked in the
   crawler, so nothing was written to production. Texts, aria-labels, titles, placeholders and alt texts were
   compared with the English run and read.
2. Raw Worker HTML (curl, no JavaScript) of 406 addresses: `<title>`, meta description, `<article id="seo-content">`.
3. Static search of the public code and of `middleware/labels/*`, `middleware/renderers/*`.
4. Read-only reads of `/rest/v1/content_pages`, `service_pages`, `articles` (the reads the site makes itself).

390 px: the mobile drawer (all groups opened, language list) was read in all 13 languages and is fully
translated. The full 390 px page crawl finished for de and the quote form for de, fr, es, it; the only texts that
exist at 390 px and not at 1440 px are the drawer button label and "Hide your request" in the quote form, both
translated in every language (checked in the locale files). The remaining 390 px page crawls were stopped for
time, because the page texts are the same strings as at 1440 px.

## What was found and changed

### Code (React and Worker)

| Where | Problem | Fix |
|---|---|---|
| Cookie banner (every visitor) | Broken machine translation in nl, sv, da ("Wij Gebruiken koekjes om uw ervarende te peden…"), wrong pronoun in fr, it, pl, fi ("with *their* consent"), link named "Koekjesrichtlijn", "Diretriz de biscoitos", "Kakriktlinje", buttons as infinitives (it, pl, da, fi) | New texts for `cookie_consent_message`, `cookie_accept`, `cookie_decline`, `cookie_policy_link` in all languages; the link is now one phrase (`mh_cookie_banner_more`) instead of a split sentence that cannot be translated |
| Home, "Who we make parts for" | Industry names wrong: "geneesmiddel", "medicamento", "lék" (= a drug), "auto", "samochód", "Flyg-", "Ilmailu-", "Aerospace" (pl, cs), lower case | `industry_aerospace`, `_automotive`, `_medical`, `_electronics`, `_energy` corrected in all languages |
| Contact form | nb, hu English labels; "Message" translated as "News" in fr, es, it, nl, pl, pt, da, fi, cs and "Nybörjare" (sv) | `contact_form_name`, `_email`, `_message`, `_submit` corrected |
| `/contact/success` | Whole page English in every language, and it promised a reply "within 24 hours" (not a confirmed fact) | Page uses translated keys; the promise is removed |
| Quote form, material grades | English notes in brackets ("cold-rolled sheet", "acrylic", "glass-filled" …) | 10 `mh_q_note_*` keys; designations stay untranslated |
| Quote form, review step | Country shown in English ("Germany") | `Intl.DisplayNames` in the page language |
| Quote form | "Part 1" was "Papel 1" (pt), "Partie 1" (fr), "Deel 1" (nl) | `quote_form_part` corrected |
| Quote sent toast | nb, hu English, sv/da broken ("Med succes overført tilbud om tilbud!") | `quote_success_title` corrected |
| Article page | "min read" and an English date | `mh_blog_min_read`, date via `toLocaleDateString(language)` (no restyling) |
| Footer and contact page | "Heraklion, Crete, Greece" | `mh_footer_place`, `mh_place_region`, `mh_place_country`; the street line stays as registered |
| Cookie policy, it | Title and H1 "Cookie policy" | "Informativa sui cookie" (`middleware/labels/legalLabels.ts`, so React and Worker agree) |
| Toast region | aria-label "Notification(s)" | `mh_toast_label`, `mh_toast_region` |
| `/quote-request` (old page) | Showed raw keys | Redirects to the quote form |
| Contact form privacy link | Pointed at a translated address that does not exist | Uses the one legal address |
| Education link in the footer | `/de/bildung`, `/it/istruzione` … opened an English Worker shell (English title and description) | One address per language (`/{lang}/education`, cs `/cs/vzdelavani`); the translated address answers 301 |
| Links inside database rows | About 90 different dead addresses (`/da/ydelser/...`, `/de/referenzen`, `/hu/adatvedelmi-tajekoztato` …) opened "page not found" with an English description | 100 aliases in `middleware/data/rowLinkAliases.json` answer 301 to the live page (Worker and middleware.ts in step); the rows themselves are corrected by migration 0004 |
| `/cs/prumysl`, `/cs/nase-prace` | Canonical pointed at `/cs/odvetvi`, `/cs/projekty`, addresses the site does not link to | Migration 0004 sets the Czech `localized_slug`; the old addresses answer 301 |
| Fallback keys used when a row is missing (not visible today) | nb, hu, cs English; broken service names ("Injektionsmögel", "Vstřikovací plíseň" = mould fungus, "Spray castings") | `service_*_title`, `service_*_hero_title`, `service_cnc-machining_hero_subtitle`, `about_hero_title`, `contact_hero_title`, `industries_hero_title`, `industries_hero_desc`, `seo_our_work_title` corrected |

All new and corrected keys are in `scripts/rebuild/i18n-fragments/i18n-public-audit.json` (52 keys, 14 languages each).
Until the lead merges the fragment, new keys show their English default and corrected keys keep the old value.

Label tables (`middleware/labels/*`, `page-meta.json`): complete in 14 languages, no English copies. The new test
`workers/site/test/i18n-label-tables.test.ts` keeps it that way (every table has 14 languages, every English leaf
exists, no string longer than 3 words equals the English one unless whitelisted).

### Database rows

Rows present (published), per language:

| Table | Slugs | cs da de es fi fr hu it nb nl pl pt sv |
|---|---|---|
| content_pages | home, services, about, contact, industries, our-work, education, legal-notice, privacy-policy | all 9 present in all 13 |
| service_pages | index + 6 services | all 7 present in all 13 |

No row is missing and no title, H1, tagline, lead, section heading or FAQ of a non-English row is English
(only loanwords such as "form-and-fit", "general-purpose"). legal-notice and privacy-policy have no FAQ in any
language, by design. What was wrong inside the rows:

| Language | Dead links in rows | Other | English article excerpt / meta description |
|---|---|---|---|
| cs | 47 | 2 localized slugs | 7 |
| da | 66 | | 6 |
| de | 33 | | 84 |
| es | 62 | "Oil & Gas" table cell | 155 |
| fi | 61 | | 36 |
| fr | 60 | "Oil & Gas" table cell | 124 |
| hu | 47 | postal address "Crete, Greece" in 4 places | 32 |
| it | 53 | | 68 |
| nb | 45 | | 25 |
| nl | 62 | | 4 |
| pl | 42 | | 15 |
| pt | 58 | | 122 |
| sv | 42 | | 52 |

`workers/ops/migrations/0004_rebuild_i18n_rows.sql` fixes these: 2 slug updates, 684 guarded `json_set` updates
(678 links, 6 texts) and 730 article updates (330 before the review; the check for English text was widened
and two English titles were translated, see `i18n-public-audit-review.md`). Article excerpts and meta descriptions are not newly written: they
are the opening sentences of the article's own translated text, cut at a sentence end (240 / 155 characters).
Every statement only applies while the old value is still there, so it is safe to run twice. Generator:
`scripts/rebuild/build-i18n-rows-migration.mjs` (`--live` reads the site, `--rows <dir>` reads a snapshot).
The migration is listed in `scripts/phase7/schema/data-migrations.json`.

## Tests changed on purpose

- `workers/site/test/seo-soft404.test.ts`: `/de/bildung` is no longer a client route (it answers 301), the list
  uses `/de/education`.
- `workers/site/test/fixtures/seo/cases.json` and `rest.json`: the Czech industries case is `/cs/prumysl` with
  `localized_slug = prumysl` (the state after migration 0004); `/cs/odvetvi` now answers 301.
- New: `workers/site/test/i18n-label-tables.test.ts`, `workers/site/test/i18n-public-audit.test.ts`.

## Left, with the reason

- **Fragment not merged**: the corrected texts are not live until `i18n-public-audit.json` is merged into
  `src/locales/*/translation.json` (the lead's step).
- **Migration 0004 not applied** (no production writes in this step). Apply it together with the deploy: until
  then `/cs/prumysl` keeps a canonical that now redirects.
- **Articles with English text**: fi `flash-prevention-clamp-tonnage-calculation-for-your-part-size` and
  sv `knit-line-strength-designa-runt-svaga-punkter-i-delar-med-flera-portar` have an English body, and the fi one an English
  title. (The English titles of hu `expanded-metal-vs-perforated-sheet…` and es "Plating and Painting Cast
  Surfaces…" are translated by migration 0004 since the review.) Article bodies were out of scope; they need a translation or to be unpublished.
- **`/{lang}/login`, `/reset-password`, unknown addresses**: the Worker sends the English shell (lang="en",
  English title and description) and React then shows the translated page. Visitors see the right language;
  crawlers see English. A fix means a Worker document for these routes or `seo.strict_404`, which is a routing
  decision, not a text one.
- **Legal identifier line** in the footer ("MICRONS HUB DV Ε.Ε., VAT …, Industrial Area, Street B 4, 71601
  Heraklion, Greece") and the street address are left as registered.
- **Placeholder** `name@company.com` and brand or product names (PETG, Clear Resin, MIL-A-8625) are left.
- **Old keys that are no longer rendered** (`hero_title`, `hero_subtitle`, `about_hero_subtitle`,
  `service_*_hero_subtitle` other than CNC, `seo_*_description`, `about_quality*`, `cta_subtitle`,
  `contact_hours_*`) still hold machine translations or English in nb and hu. They are not shown anywhere and
  several carry claims that are not confirmed (24 h, ISO), so they were not translated. They can be deleted.
- **fr home row** still mentions "3 à 9 jours ouvrés" inside the database row; the page does not render it
  (the home page is built from translation keys), but the row should be cleaned with the other lead-time claims.
- **390 px**: full page crawl only for de (see "How it was checked"); the other languages were checked through
  the drawer and the locale files, not page by page.

## For the owner to decide

1. Translate or unpublish the two English articles (fi, sv).
2. Whether `/{lang}/login` and unknown addresses should get a translated Worker document (crawler-only issue).
3. Whether the registered address should be shown translated in the legal identifier line (now: as registered).
4. Delete the unused old translation keys listed above, so they cannot come back on a page.

## Per language: what was wrong, what remains

Common to all 13: contact success page, grade notes and country in the quote form, "min read" and date on
articles, footer place, toast label, education link, dead row links (all fixed here; visible after merge, deploy
and migration).

| Language | Additionally wrong | Remains |
|---|---|---|
| cs | industry names ("lék", "automobil", "Aerospace"), "Zprávy" as message label, canonical of industries / our work, `about_hero_title` English | nothing known |
| da | cookie banner unreadable, cookie buttons, industry names, "Nyheder" as message label, quote toast | nothing known |
| de | "Unsere Arbeitsmappe" (Worker footer link), 41 English article descriptions | nothing known |
| es | cookie link "Guía de cookies", industry names ("medicamento"), "Noticias", "Oil & Gas" | nothing known |
| fi | cookie banner pronoun and buttons, industry names ("lääke", "Ilmailu-"), "Uutiset" | 1 English article (body and title) |
| fr | cookie banner pronoun, "Ligne directrice des cookies", "Nouvelles", "Partie", "Oil & Gas" | nothing known |
| hu | contact form and quote toast English, address "Crete, Greece" in rows | nothing known |
| it | "Cookie policy" title, cookie buttons and pronoun, "Notizia", industry names ("medicinale") | nothing known |
| nb | contact form and quote toast English | nothing known |
| nl | cookie banner unreadable, "Koekjesrichtlijn", "Nieuws", "geneesmiddel", "auto", "Deel" | nothing known |
| pl | cookie buttons and pronoun, "Wytyczne cookie", "Aktualności", "samochód", "Aerospace" | nothing known |
| pt | "Diretriz de biscoitos", "Notícias", "Papel 1", "medicamento" | nothing known |
| sv | cookie banner unreadable, "Kakriktlinje", "Nybörjare", "Flyg-", "bil", quote toast | 1 English article (body) |
