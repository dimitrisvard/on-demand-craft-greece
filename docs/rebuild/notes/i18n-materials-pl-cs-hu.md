# Step i18n-materials-pl-cs-hu: material pages in Polish, Czech and Hungarian

Date: 14 December 2026. Follows `i18n-materials-infra.md` (file format and rules) and `i18n-materials-it-pt-nl.md`.

## What was found
- Material pages existed in en, de, fr, es, it, nl, pt. For pl, cs and hu the routes did not resolve, the header/footer
  Materials link went to `/en/materials` with the "(in English)" note, and hreflang and the sitemap left them out.

## What was changed
- New complete language files, every key of `en.json` (labels, index, 13 materials):
  `middleware/data/materials-i18n/pl.json`, `cs.json`, `hu.json`.
- `node scripts/rebuild/materials-i18n.mjs --write` regenerated the three lists; they now hold
  `en, de, fr, es, it, nl, pl, pt, hu, cs`: `middleware/data/materialLanguages.ts`,
  `middleware/data/materials-i18n/index.ts`, `MATERIAL_SITEMAP_LANGUAGES` in `workers/ops/src/content/sitemap-xml.ts`.
  `MATERIAL_PAGES_LASTMOD` already had today's date (2026-12-14), left as it is.
- Effect, with no other code change: `/pl|cs|hu/materials` and `/…/materials/<slug>` are routed (Worker and React),
  hreflang on every material page lists ten languages plus x-default, the sitemap gains 14 pages x 3 languages = 42 URLs
  (140 material URLs in total), and the header/footer link of these three languages points to the localized index
  without the "(in English)" note.
- No new i18n keys in `src/locales`, so there is no fragment file. No test was changed.

## Translation choices
- Address follows the existing site copy: Polish informal "Ty" in the call to action (as `mh_cta_text` "Wyślij go"),
  impersonal elsewhere; Czech formal "vy"; Hungarian formal "Ön".
- `labels.serviceNames` equal the `mh_svc_*` values of each locale; "Get a quote" equals `mh_get_quote`,
  "Talk to an engineer" equals `mh_cta_engineer`.
- `shortName` is declined to fit the call to action: pl genitive after "z" ("Potrzebujesz części z miedzi Cu-ETP?"),
  cs genitive after "z" ("Potřebujete díl z mědi Cu-ETP?"), hu attributive before "alkatrész"
  ("Cu-ETP réz alkatrészre van szüksége?", "Ajánlatkérés Cu-ETP réz alkatrészre").
- Property terms: pl "Wytrzymałość na rozciąganie", "Granica plastyczności (umowna, Rp0,2)", "Wydłużenie przy zerwaniu",
  "Skrawalność", "spawalność", "anodowanie", "selektywne spiekanie laserowe", "formowanie wtryskowe";
  cs "Pevnost v tahu", "Mez kluzu (smluvní, Rp0,2)", "Tažnost", "Obrobitelnost", "svařitelnost", "eloxování",
  "selektivní laserové spékání", "vstřikování plastů"; hu "Szakítószilárdság", "Folyáshatár (egyezményes, Rp0,2)",
  "Szakadási nyúlás", "Forgácsolhatóság", "hegeszthetőség", "eloxálás", "szelektív lézerszinterezés", "fröccsöntés".
- Heat treatment: pl przesycany / sztucznie starzony / normalizowany / ulepszony cieplnie; cs rozpouštěcí žíhání /
  umělé stárnutí / normalizačně žíhaný / zušlechtěný; hu oldó hőkezelt (oldó izzított for stainless) / mesterségesen
  öregített / normalizált / nemesített. PEEK annealing: pl "wygrzewanie", cs/hu "temperování" / "temperálás".
- Hungarian `valueWords.to` is an en dash ("kb. 220 (lágyított) – 290 (félkemény) MPa"): a word would need suffixes
  on the number ("220-tól 290-ig"), which the placeholder format cannot express.
- Grades, tempers, standards, units and trade names are unchanged; numbers equal the English file (validator).
  Meta titles 50 to 60 characters and descriptions 130 to 155 in all three files (validator).

## Verified
- `node scripts/rebuild/materials-i18n.mjs`: all ten files complete; generated lists up to date.
- vitest: workers/site 1,992 pass, workers/ops 3,500 pass (19 skipped), workers/shared 2,381 pass; frontend helper tests
  299 pass; `npm run test:node` 29 pass; `npm run cf:typecheck:all` clean; `tsc -p tsconfig.app.json` 43 errors
  (baseline); `npx vite build` OK (own chunks `pl-*.js`, `cs-*.js`, `hu-*.js`); `validate-meta.mjs` 238/238.
- Rendered all 14 pages per language through the Worker renderer (`middleware/renderers/materials.ts`): routes resolve,
  11 hreflang links (10 languages + x-default), translated H1/H2s, decimal comma in values, no unfilled placeholder or
  `undefined`.

## Left / not done
- Four languages still without material pages: sv, da, fi, nb.
- Nothing deployed; not checked on production. The sitemap changes at the next ops deploy and run.
- As in the other languages, the yield row says "Rp0,2" also for S235/S355, where the basis is the upper yield strength.

## Owner decisions
1. These are engineering translations by the agent, not reviewed by a native-speaking engineer; a review by someone who
   knows Polish, Czech and Hungarian shop vocabulary is advisable before promotion.
2. Page names use the common search terms "Stal nierdzewna" (pl), "Nerezová ocel" (cs, family name "Korozivzdorné
   oceli", the norm term) and "Rozsdamentes acél" (hu). Titanium grade is written "Grade 5" in all three (as on
   mill certificates); say if "gatunek 5" / "třída 5" / "5-ös minőség" is preferred.
