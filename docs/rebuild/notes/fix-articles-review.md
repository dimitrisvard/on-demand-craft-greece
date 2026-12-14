# fix-articles: review (14 Dec 2026)

Independent review of commit 5936fe0 (migration `0005_rebuild_article_translations.sql`, owner item 1).

## Checked and found correct

- Guards: every UPDATE is guarded by id, language and the old value. The guards were compared again with a
  read-only GET of `/rest/v1/articles` (19 rows, 0 differences). Live already has the 0004 values (the es and hu
  titles are translated), so the statements apply as they are.
- SQL: runs in SQLite (`node:sqlite`, `articles` from 0001). Each statement changes one row, a second run changes
  nothing. The same is true after running the article statements of 0004 first: 0004 and 0005 never write the same
  field of the same row.
- Owner list: the fi and sv articles are translated in full. The es title and the hu title were already
  translated by 0004; the es meta title was still English and is translated here. The German copy of the knit-line
  article was English too and is translated as well (rightly added).
- Translation read against the English original, block by block, for fi, sv and de: meaning is correct, the
  terminology is the usual trade wording (fi purse / sulkuvoima / jakotaso, sv svetslinje / ingjutningspunkt /
  eftertryck / nålventil, de Bindenaht / Anschnitt / Nachdruck / Kaskadenregelung / Nadelverschlussdüse). No
  English text is left. Numbers, units and links are the same as the source. Nothing was added that the source
  does not say (rule 8). The single short fields (excerpts, meta descriptions in de es fr it nb nl pt) read
  naturally and keep the source figures.
- No Worker or React change in this step, so there is nothing to keep in parity. Slugs are unchanged, so
  canonicals and redirects are not affected.

## Fixed (commit "review fixes: fix-articles")

| # | Finding | Fix |
|---|---|---|
| 1 | Words stuck together in the rendered text. The source HTML has no space before some links or after `</strong>` ("Fallprüfungen sein.<a>Die Farbabstimmung", "sääntö:</strong>Perussulkuvoima", "Ergebnisse<a>erhalten"). The translation kept this, so the page showed "sein.Die", "Ergebnisseerhalten". 9 places in fi, sv and de. | Spaces added (text only, the tags stay the same). New check in `rowProblems` ("missing space"), and the test shows that it catches this. |
| 2 | The quote sentence was not correct grammar: sv "För högprecisionsresultat,Få en detaljerad offert…" (comma, capital letter in the middle of the sentence, no space), fi "Korkean tarkkuuden tuloksia varten,pyydä…", de "Für hochpräzise Ergebnisse erhalten Sie…" (word order works, but there was no space). | sv "Behöver du hög precision? Få en detaljerad offert inom 24 timmar från Microns Hub.", fi "Tarvitsetko korkeaa tarkkuutta? Pyydä maksuton tarjous ja saat hinnan 24 tunnissa Microns Hubilta.", de "Sie benötigen hohe Präzision? Erhalten Sie innerhalb von 24 Stunden ein detailliertes Angebot von Microns Hub." Same link, same 24-hour promise. |
| 3 | The euro sign came before the number in sv and de ("€500-2 000", "€2.000-8.000"). That is English style. | sv "500-2 000 euro", de "500-2.000 €" (7 places in each language). fi already wrote "0,02-0,15 €". |
| 4 | hu `expanded-metal-vs-perforated-sheet…` (owner list): the title is translated, but the meta title "Expandált Fém vs. Perforált Lemez: Erősségi Útmutató" (shown in search results) was word-for-word English Title Case, "Erősségi" is not a real word, and it did not match the title ("lemez"). | "Expandált vagy perforált lemez védőrácsokhoz \| Microns Hub" (58 characters). Guarded by the old value, which was read with GET. |

The migration now has 32 updates on 19 rows. The header of the generator now says "meta titles".

## Tests

workers/site 45 files / 2,133 tests, workers/ops 178 / 3,503 (19 skipped), workers/shared 62 / 2,477,
`cf:typecheck:all` clean, `tsc -p tsconfig.app.json` 43 errors (the allowed number), `vite build` OK,
frontend-api 22 / 308, `test:node` 43 pass, `cf:p7:tools` 141 pass. One test was extended on purpose (the
missing-space check). No other test was changed.

## Left open (as in fix-articles.md)

- The clamp-force figure "2-8 t/cm²" is copied from the English source in all languages. It is probably about ten
  times too high. The owner needs to decide on it; it was not changed, because the rule is to add no facts.
- The same quote sentence with a missing space and wrong capital letter ("För högprecisionsresultat,<a>Få …",
  "Für hochpräzise Ergebnisse,<a>Holen Sie sich …") is in about 50 other sv, fi and de articles. Words stuck to
  links (`.<a`) are probably in many other articles too. A site-wide fix would need its own migration.
- Partly English bodies in other articles: see the list in fix-articles.md.
