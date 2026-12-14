# fix-articles (14 Dec 2026)

Owner decision of 14 Dec 2026, item 1: translate the English articles instead of unpublishing them.

## What changed

Migration `workers/ops/migrations/0005_rebuild_article_translations.sql` (data only, listed in
`scripts/phase7/schema/data-migrations.json`): 31 UPDATEs on 18 `articles` rows. Each one is guarded by the row id,
the language and the old value, so it can run twice and leaves alone a field edited since the snapshot. It is
applied by the next deploy. No schema change, no INSERT or DELETE, 0001-0004 untouched.

Built by `scripts/rebuild/build-article-translations-migration.mjs` from `scripts/rebuild/article-translations/`:
`fields.json` (new values), one HTML file per translated body, and `old-values.json` (the live values of 14 Dec,
read with GET from `/rest/v1/articles`, used as guards). `--snapshot` reads the rows again; `--check` says whether
the committed SQL matches the files.

### 1. Articles whose text was English, translated in full

Body, title, meta title (45-60 characters), meta description (130-155, full sentence) and excerpt (110-160, full
sentence), translated from the English original (same `translation_id`):

| Row | Language | Address (slug unchanged) |
|---|---|---|
| 0cc0be77 | fi | /fi/blog/flash-prevention-clamp-tonnage-calculation-for-your-part-size |
| 79fecb3e | sv | /sv/blog/knit-line-strength-designa-runt-svaga-punkter-i-delar-med-flera-portar |
| 31cedda7 | de | /de/blog/knit-line-strength-design-around-weak-points-in-multi-gate-parts |

The German article was not in the owner list: it is the same English text as the Swedish one (52 of 54 paragraphs
English, English title) and was missed by the audit, so it is handled the same way.

- The HTML is kept tag for tag (same tags, attributes, tables, `href` values). The rows already linked to the
  translated pages of their language (fi/sv/de service pages, quote form, blog articles); no link points to /en/.
  All link targets answer 200 / are published rows.
- Numbers and units are the source values. Number format follows the language (decimal comma, space or dot as
  thousands separator, `0,02-0,15 €` in Finnish); the test compares the numbers with separators removed.
- Terms: fi purse / sulkuvoima / jakotaso / projisoitu pinta-ala; sv svetslinje / ingjutningspunkt / eftertryck /
  nålventil (the words the other Swedish articles use); de Bindenaht / Anschnitt / Nachdruck / Kaskadenregelung /
  Nadelverschlussdüse. The quote link text keeps the "24 hours" wording used by every other article of the language.
- Earlier partial translations in these rows were corrected where wrong (fi "Hankala" for abrasive is now "Hiova",
  "Ruuvin kapasiteetti" is now "Annoskapasiteetti"; sv "grindplacering" is now placering av ingjutningspunkter).

### 2. Single English fields on translated articles

- es `pretratamiento-superficies-fundicion-porosas-plating-pintura`: meta title was English (the title itself was
  translated by migration 0004). The Hungarian title of the owner list (`expanded-metal-vs-perforated-sheet...`)
  was already translated by 0004; its other fields are Hungarian, nothing left to do. The Finnish title is the
  article of section 1.
- Excerpt of `nylon-12-vs-peek...` still English in de, es, fr, it, pt.
- Meta description of the IML article (`in-mold-labeling...`, `etiquetado-en-molde...`, `marquage-dans-le-moule...`)
  still English in de, es, fr, it, nb, pt.
- Excerpt of the shell-mould casting article still English in es, pt.
- nl `cnc-bewerkingskosten-7-ontwerpwijzigingen...`: English meta description, and an excerpt that contained
  generator leftovers ("META TITLE: ... ===END===").

Found by comparing every non-English row with its English original (same `translation_id`); the 0004 heuristic
missed them.

## Tests

- New `scripts/rebuild/build-article-translations-migration.test.mjs` (in `npm run test:node`): the committed SQL is
  what the generator writes; it runs in SQLite (`node:sqlite`, `articles` table from 0001), changes exactly one row per
  statement and nothing on a second run; an edited field is skipped; statements under the D1 100 KB limit; new values
  not English (`looksEnglish` of the 0004 generator, per field and per paragraph / cell / heading of the bodies),
  within the length limits, full sentences, same HTML tag sequence and numbers as the old body, no /en/ link; and
  that the checks catch each of these faults.
- Run: workers/site 45 files / 2,133 tests, workers/ops 178 files / 3,503 (19 skipped), workers/shared 62 / 2,477,
  `cf:typecheck:all` clean, `tsc -p tsconfig.app.json` 43 errors (allowed number), `vite build` OK, frontend-api
  22 files / 308, `test:node` 43 pass, `cf:p7:tools` 141 pass (`generate.mjs --check` up to date).
  No existing test changed.

## What is left

1. Partly English article bodies (found in the same scan, paragraphs that read as English / all paragraphs):
   de regrind-verhaeltnisse-material-eigenschaften-verschlechterung 13/75; es
   rectificado-de-restos-limpieza-esquinas-herramientas-desbaste 30/60; fi
   alileikkaukset-ruiskuvalussa-sivutoiminnot-ja-nostimet 3/57, ohutseinavalmistus-alle-1-mm-korkeavirtaavat-muovit
   30/76, itseliimautuvat-valilevyt-piirilevyjen-kiinnitys 14/63; it
   progettazione-fori-cored-diametri-minimi-rapporti-profondita-larghezza 26/52; nb
   poleringsstandarder-spi-finisher-a1-til-d3-og-kostnadspavirkning 57/129; pt
   fundicao-a-vacuo-vs-moldagem-por-injecao-estrategia-ponte-50-pecas 1/74,
   projeto-rosca-moldagem-por-injecao-machos-desrosqueaveis-vs-colapsaveis 45/90,
   usinagem-de-resto-limpando-cantos-deixados-por-ferramentas-de-desbaste-grandes 30/60,
   fresamento-trochoidal-estrategias-de-engajamento-constante-para-ranhuras 24/58; sv
   design-av-platbeslag-optimering-av-lastvagar-med-fea 42/88. Same treatment possible in a next migration
   (the generator takes more rows in `fields.json`).
2. Titles that mix English trade terms with the language (e.g. nl "Flash Prevention: Clamp Tonnage Berekening…",
   nb "Knit Line Strength: Design rundt…", de "Post-Cast Machining Datums: …"). Product and process names such as
   "In-Mold Labeling (IML)" or "POM-C vs. Nylon 6/6" were left as they are.
3. Slugs of the translated articles stay English (fi, sv, de); changing them needs 301s and was not asked.
4. Content check for the owner: the source article gives clamp force as "2-8 tons per cm²" of projected area.
   Usual practice is about 0.2-0.8 t/cm² (2-5 t/in²); the figure was translated as written (rule: no invented
   facts). Worth correcting in all 14 languages.
5. Native-speaker read of the three translated bodies, as for the material pages.
