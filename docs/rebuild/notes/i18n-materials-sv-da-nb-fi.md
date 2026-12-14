# Step i18n-materials-sv-da-nb-fi: material pages in Swedish, Danish, Norwegian and Finnish

Date: 14 December 2026. Follows `i18n-materials-infra.md` (file format and rules), `i18n-materials-it-pt-nl.md` and
`i18n-materials-pl-cs-hu.md`. With this step the material pages exist in all 14 site languages.

## What was found
- Material pages existed in en, de, fr, es, it, nl, pl, pt, hu, cs. For sv, da, fi and nb the routes did not resolve,
  the header/footer Materials link went to `/en/materials` with the "(in English)" note, and hreflang and the sitemap
  left them out.

## What was changed
- New complete language files, every key of `en.json` (labels, index, 13 materials):
  `middleware/data/materials-i18n/sv.json`, `da.json`, `nb.json`, `fi.json`.
- `node scripts/rebuild/materials-i18n.mjs --write` regenerated the three lists; they now hold all 14 languages:
  `middleware/data/materialLanguages.ts`, `middleware/data/materials-i18n/index.ts`, `MATERIAL_SITEMAP_LANGUAGES` in
  `workers/ops/src/content/sitemap-xml.ts`. `MATERIAL_PAGES_LASTMOD` already had today's date (2026-12-14).
- Effect, with no other code change: `/sv|da|fi|nb/materials` and `/…/materials/<slug>` are routed (Worker and React),
  hreflang on every material page lists 14 languages plus x-default, the sitemap gains 14 pages x 4 languages = 56 URLs
  (196 material URLs in total), and the header/footer link of these four languages points to the localized index
  without the "(in English)" note and without `hreflang="en"`.
- No new i18n keys in `src/locales`, so there is no fragment file. No code or test was changed.

## Translation choices
- Address follows the existing site copy (`mh_cta_text`): informal "du" in sv, da, nb; singular imperative in fi
  ("Lähetä piirustuksesi").
- `labels.serviceNames` equal the `mh_svc_*` values of each locale (sv "Plåtbearbetning", "Formsprutning"; da
  "Pladebearbejdning", "Sprøjtestøbning"; nb "Platebearbeiding", "Sprøytestøping"; fi "Ohutlevytyöt", "Ruiskuvalu").
  "Get a quote" / "Talk to an engineer" equal `mh_get_quote` / `mh_cta_engineer`.
- Part is "detalj" (sv), "emne" (da, as on the da service pages), "del" (nb), "osa" (fi).
- Property terms: sv Brottgräns (draghållfasthet), Sträckgräns (Rp0,2), Brottförlängning, Bearbetbarhet, svetsbarhet,
  anodisering / hårdanodisering, selektiv lasersintring; da Trækstyrke, Flydespænding (Rp0,2), Brudforlængelse,
  Bearbejdelighed, svejsbarhed, anodisering, selektiv lasersintring; nb Strekkfasthet, Flytegrense (Rp0,2),
  Bruddforlengelse, Maskinerbarhet (matches "CNC-maskinering" on the site), sveisbarhet, anodisering; fi Murtolujuus,
  Myötöraja (Rp0,2), Murtovenymä, Kimmokerroin, Koneistettavuus, hitsattavuus, anodisointi / kova-anodisointi,
  selektiivinen lasersintraus.
- Heat treatment: aluminium T6 sv upplösningsbehandlad och varmåldrad, da opløsningsglødet og kunstigt ældet,
  nb løsningsbehandlet og kunstig eldet, fi liuotushehkutettu ja keinovanhennettu; stainless +AT sv släckbehandlat,
  da/nb opløsnings-/løsningsglødet, fi liuotushehkutettu; C45 +QT sv/da/nb seghärdat / sejhærdet / seigherdet,
  fi nuorrutettu.
- 316L is introduced as "syrefast" (da, nb) and "haponkestävä teräs" (fi), the everyday names in those countries;
  page names keep "Rustfrit/Rustfritt stål", "Ruostumaton teräs" + grade.
- Finnish `valueWords.to` is an en dash, as in Hungarian: a word would need case endings on the number.
  The Finnish CTA uses "materiaalista {name}" so `shortName` can stay in the nominative ("Tarvitsetko osan materiaalista
  kupari Cu-ETP?" reads as "a part of the material copper Cu-ETP").
- Meta descriptions are complete sentences ("Här finns …", "Her finder du …", "Sivulla on …"), 130 to 155 characters;
  titles 50 to 60 (validator).
- Grades, tempers, standards, units and trade names unchanged; numbers equal the English file (validator).

## Verified
- `node scripts/rebuild/materials-i18n.mjs`: all 14 files complete; generated lists up to date.
- vitest: workers/site 2,108 pass, workers/ops 3,500 pass (19 skipped), workers/shared 2,381 pass; frontend helper tests
  299 pass; `npm run test:node` 29 pass; `npm run cf:typecheck:all` clean; `tsc -p tsconfig.app.json` 43 errors
  (baseline); `npx vite build` OK; `validate-meta.mjs` 238/238.
- Rendered all 14 pages per language through the Worker renderer: routes resolve, 15 hreflang links (14 + x-default),
  translated H1, decimal comma in values (2,70), no unfilled placeholder or `undefined`.
- React (local production build with dummy Supabase env, Playwright): `/sv/materials`, `/da/materials/stainless-steel-316l`,
  `/fi/materials/peek`, `/nb/materials/steel-c45` show the translated H1/H2s and title, and the Materials nav link
  points to `/{lang}/materials` with no hreflang.

## Left / not done
- `workers/site/test/p4-materials.test.ts` has assertions for "languages without material pages" (`OTHER`). That list is
  now empty, so those loops run zero times; the unknown-slug checks for en/de still run. Left unchanged (no behaviour
  change); a later cleanup could drop or rewrite them.
- Links from the service pages' materials tables to the material pages are still English only (see infra note).
- Nothing deployed; not checked on production. The sitemap changes at the next ops deploy and run.

## Owner decisions
1. These are engineering translations by the agent, not reviewed by native-speaking engineers; a review by someone who
   knows Swedish, Danish, Norwegian and Finnish shop vocabulary is advisable before promotion.
2. Norwegian "Maskinerbarhet" was chosen to match the site's "CNC-maskinering"; "bearbeidbarhet" is the more formal
   alternative. Swedish uses "Bearbetbarhet" (not "skärbarhet"). Say if either should change.
3. Titanium is written "grade 5" in all four languages (as on mill certificates).
