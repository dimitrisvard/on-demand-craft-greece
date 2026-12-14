# Step i18n-materials-it-pt-nl: material pages in Italian, Portuguese and Dutch

Date: 14 December 2026. Follows `i18n-materials-infra.md` (file format and rules).

## What was found
- Material pages existed in en, de, fr, es. For it, pt and nl the routes did not resolve, the header/footer
  Materials link went to `/en/materials` with the "(in English)" note, and hreflang and the sitemap left them out.

## What was changed
- New complete language files, every key of `en.json` (labels, index, 13 materials):
  `middleware/data/materials-i18n/it.json`, `pt.json`, `nl.json`.
- `node scripts/rebuild/materials-i18n.mjs --write` regenerated the three lists; they now hold
  `en, de, fr, es, it, nl, pt`: `middleware/data/materialLanguages.ts`, `middleware/data/materials-i18n/index.ts`,
  `MATERIAL_SITEMAP_LANGUAGES` in `workers/ops/src/content/sitemap-xml.ts`.
  `MATERIAL_PAGES_LASTMOD` already had today's date (2026-12-14), so it was left as it is.
- Effect, with no other code change: `/it|pt|nl/materials` and `/…/materials/<slug>` are routed (Worker and React),
  hreflang on every material page lists the seven languages plus x-default, the sitemap gains
  14 pages x 3 languages = 42 URLs (98 material URLs in total), and the header/footer link of these three languages
  points to the localized index without the "(in English)" note.
- No new i18n keys in `src/locales`, so there is no fragment file for this step. No test was changed.

## Translation choices
- Address follows the existing site copy of each language: Italian informal "tu" only in the call to action
  (as `mh_cta_title` / `mh_cta_text`), otherwise impersonal; Portuguese is European Portuguese, formal
  ("Maquinação", "quinagem", "aparas", "veio", "moldação por injeção"); Dutch formal "u".
- `labels.serviceNames` equal the `mh_svc_*` values of each locale.
- Property terms: it "Resistenza a trazione", "Carico di snervamento (Rp 0,2 %)", "Allungamento a rottura",
  "Lavorabilità", "saldabilità", "anodizzazione", "sinterizzazione laser selettiva", "stampaggio a iniezione";
  pt "Resistência à tração", "Tensão de cedência (Rp 0,2 %)", "Alongamento após rotura", "Maquinabilidade",
  "soldabilidade", "anodização", "sinterização seletiva a laser"; nl "Treksterkte", "Rekgrens (Rp 0,2 %)",
  "Rek bij breuk", "Verspaanbaarheid", "lasbaarheid", "anodiseren", "selectief lasersinteren", "spuitgieten".
- Heat treatment: it solubilizzato / invecchiato artificialmente / normalizzato / bonificato; pt solubilizado /
  envelhecido artificialmente / normalizado / temperado e revenido; nl oplosgegloeid / kunstmatig verouderd /
  normaalgegloeid / veredeld. Annealing of PEEK is "temperen" in Dutch (the plastics term).
- Grades, tempers, standards, units and trade names are unchanged; numbers equal the English file (validator).
- Meta titles are 50 to 60 characters and descriptions 130 to 155 in all three files (validator).

## Verified
- `node scripts/rebuild/materials-i18n.mjs`: de, en, es, fr, it, nl, pt complete.
- `npm run test:node` 29 pass; vitest: workers/site 1,905 pass, workers/ops 3,500 pass (19 skipped),
  workers/shared 2,381 pass; frontend helper tests 299 pass; `npm run cf:typecheck:all` clean;
  `npx tsc -p tsconfig.app.json --noEmit` 43 errors (the baseline); `npx vite build` OK (one chunk per language
  file); `node scripts/rebuild/validate-meta.mjs` 238/238.
- Rendered by hand through the Worker renderer: `/nl/materials/copper-cu-etp`, `/it/materials/structural-steel-s235-s355`,
  `/pt/materials/pa12-nylon` (title, canonical, seven hreflang links plus x-default, translated tables and H2s,
  decimal comma in values).

## Left / not done
- Seven languages still without material pages: pl, sv, da, fi, nb, hu, cs.
- Nothing deployed; not checked on production. The sitemap changes at the next ops deploy and run.
- The yield-strength row label says "Rp 0,2 %" for all materials, also where the basis is the upper yield strength
  (S235/S355) as in the English source ("0.2 % proof").

## Owner decisions
1. These are engineering translations by the agent, not reviewed by a native-speaking engineer; a review by
   someone who knows Italian, Portuguese and Dutch shop vocabulary is advisable before promotion.
2. Dutch uses "Roestvast staal" in page names and "rvs" in the short call-to-action name, and "Titanium"
   (not "titaan"). Portuguese is European; say if Brazilian wording ("usinagem") is wanted instead.
