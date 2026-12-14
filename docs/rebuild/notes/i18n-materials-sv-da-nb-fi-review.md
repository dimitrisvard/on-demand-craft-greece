# Review: i18n-materials-sv-da-nb-fi

Date: 14 December 2026. Independent review of commit 2ddce5c (material pages in sv, da, nb, fi).

## What was checked
- **Completeness:** `node scripts/rebuild/materials-i18n.mjs` reports all 14 language files complete. A script
  compared every string of sv/da/nb/fi with English: the only identical strings are legitimate (`System`,
  `Aluminum Association`, `Aluminium 6061-T6` etc. in sv/da/nb, `POM (acetal)`, Danish `copolymer`/`homopolymer`).
  No English words left in running text, no TODO, no raw key, no unfilled placeholder.
- **Quality:** read in full: the labels and index of all four languages, the Finnish file (all 13 materials), and in
  depth Swedish (PEEK, PA12, copper), Danish (POM, C45, 7075) and Norwegian (316L, titanium, PA12, S235/S355).
  Terminology is correct and idiomatic: e.g. sv Sträckgräns/Brottgräns, lösegg, grader, elektrolytisk segkoppar;
  da Flydespænding, sejhærdet, Elforzinkning, Brunering; nb Flytegrense, groptæring, påsmøring på eggen,
  Glødeskall; fi Myötöraja, kertymäsärmä, muokkauslujittuminen, nuorrutettu, kiinnileikkautuminen,
  haponkestävä teräs. Service names, "Get a quote" and "Talk to an engineer" equal the `mh_*` keys of each locale.
  The other nine languages were not changed by this step; hu, pl, cs, pt pages were rendered as a regression check.
- **Rule 8:** no lead time, certification, stock promise or customer name added; numbers are checked by the
  validator; tolerances stay "general practice".
- **Parity and SEO:** rendered the index and 13 materials for sv, da, nb, fi, hu, pl, cs, pt through the Worker
  renderer: 15 hreflang links each (14 + x-default), canonical = the page itself, translated H1/title, no
  `undefined`/`NaN`/`{placeholder}`. All 224 distinct internal links in those pages resolve with
  `resolvePageType` (no dead link). The React pages use the same view model (`materialLabels.ts`), so H1/H2 stay
  equal. `MATERIAL_LANGUAGES`, the registry and `MATERIAL_SITEMAP_LANGUAGES` list all 14 languages.

## Fixes (commit "review fixes: i18n-materials-sv-da-nb-fi")
- `nb.json`: "fixtures" was "festeanordninger" (fastening devices) in four places but "fiksturer" elsewhere in the
  same file; now "fiksturer" throughout (aluminium family intro, 6061 and 6082 applications).
- `nb.json`: PA12 "Pulversengen" made consistent with "pulverbedfusjon" in the same page: "Pulverbedet".
- `fi.json`: CTA H2 "Tarvitsetko osan materiaalista {name}?" read stiffly (ablative + nominative apposition);
  now "Tarvitsetko osan, jonka materiaali on {name}?" and the link "Pyydä tarjous osasta, jonka materiaali on
  {name}". `shortName` stays in the nominative, which the relative clause needs. This H2 is shared by Worker and
  React through the view model.

## Tests (after fixes)
workers/site 2,108 pass; workers/ops 3,500 pass (19 skipped); workers/shared 2,381 pass; frontend-api 299 pass;
`npm run test:node` 29 pass; `npm run cf:typecheck:all` clean; `tsc -p tsconfig.app.json` 43 errors (baseline);
`npx vite build` OK; `validate-meta.mjs` 238/238; materials validator: all complete. No test changed.

## Left / owner
- As the implementer noted, the `OTHER` loops in `workers/site/test/p4-materials.test.ts` now run zero times;
  harmless, could be removed in a cleanup.
- Native-speaker review of the four languages is still advisable before promotion (owner decision 1 of the step
  note). Not checked on production; nothing deployed.
