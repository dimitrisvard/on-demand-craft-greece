# Review: i18n-materials-it-pt-nl

Date: 14 December 2026. Independent review of commit 327fb00 (it, pt, nl material files). An earlier review attempt
was interrupted and left commit b1b6578 (WIP); its edits were checked and kept, and are listed below as part of this review.

## Scope checked
- `middleware/data/materials-i18n/it.json`, `pt.json`, `nl.json`: every string read in full (index, labels, 13 materials)
  against `en.json`, for meaning, technical terms, register and leftover English.
- The other seven languages (pl, sv, da, fi, nb, hu, cs) have no material file. This step did not change them: their
  material routes give no localized page (the renderer returns null), and the header/footer Materials link goes to
  `/en/materials` with the "(in English)" note, as before. Not a defect of this step; it is the remaining work.
- Generated lists (`materialLanguages.ts`, `materials-i18n/index.ts`, `MATERIAL_SITEMAP_LANGUAGES`): seven languages,
  in step with each other.

## Findings and fixes

### Translation (fixed)
From the interrupted pass (b1b6578), checked and kept:
- it: ranges written as "entro ±0,01 a ±0,02 mm", "di 5 a 25 µm", "circa 10 a 15 %" are not Italian; now
  "tra ±0,01 e ±0,02 mm", "5-25 µm", "circa il 10-15 %" (seven places). `valueWords.to` "a" -> "fino a", so the
  copper value reads "circa 220 (ricotto) fino a 290 (semiduro)".
- nl: "gespuitgiet" is not a Dutch participle -> "spuitgegoten" (three places); "gegalvaniseerd" for plating means
  zinc coating in Dutch -> "galvanisch worden bekleed"; adjective agreement "ronde, vierkante en platte staf",
  "Veredelde staf".
This pass:
- nl Cu-ETP meta description still said "galvaniseren" (zinc coating) for "plating" -> "metaallagen" (155 characters).
- nl 6061 design note "bemaat ze als maat na het anodiseren" (doubled, unclear) -> "bemaat ze voor de toestand na het anodiseren".
- nl 7075 lead: broken parallel construction ("niet te smeltlassen en bescherming ... is nodig") ->
  "Laat zich zeer goed verspanen, maar is niet smeltlasbaar en heeft bescherming tegen corrosie nodig."
- it 6061 design note "a anodizzazione avvenuta" -> "ad anodizzazione avvenuta".
- pt 6061 design note "cote-os já após anodização" -> "cote-os para o estado após a anodização".

Checked and found correct: property names (it Carico di snervamento / Allungamento a rottura; pt Tensão de cedência /
Alongamento após rotura; nl Rekgrens / Rek bij breuk), heat-treatment terms, EU Portuguese vocabulary (maquinação,
quinagem, veio, aparas), service names equal to `mh_svc_*` in all three languages, placeholders `{name}`/`{rating}` kept,
decimal comma, grades/standards untouched. No English sentences, no TODO, no raw keys.

### Facts (rule 8)
No new facts. Tolerances stay "general practice"; no lead times, certifications, stock promises or customer names were
added in translation. The CTA keeps the English meaning ("price and delivery date", no reply time).

### Parity and SEO
- Worker renderer and React pages both build from the shared views in `middleware/labels/materialLabels.ts`
  (`materialView`, `materialsIndexView`), so H1/H2 are the same text per language by construction.
- Rendered all 14 it/pt/nl pages through the Worker renderer: one canonical path each, 7 hreflang links + x-default,
  14 distinct H1s per language, titles 52-60 characters, no `undefined` or unreplaced placeholder.
- Every internal link in these pages (services, quote, contact, about, industries, blog) checked: all resolve on
  production with 200 (read-only GET). Material links point to `/it|pt|nl/materials/...`, which this branch routes.
- A browser check of the built React app (vite preview + Playwright) was not possible here: the bundle stops at
  "Missing Supabase environment variables" without a `.env` in the worktree. React parity rests on the shared view
  functions and the existing tests (`workers/site/test/p4-materials.test.ts`).
- Sitemap: 14 pages x 7 languages = 98 material URLs (tests cover the count).

## Tests
All green, no test changed: workers/site 1,905; workers/ops 3,500 (19 skipped; one run had a timing failure in
`content.test.ts > translate-article` (240 s budget), unrelated to materials, passed on two isolated reruns and a full
rerun); workers/shared 2,381; frontend helper tests 299; `npm run test:node` 29; `cf:typecheck:all` clean;
`tsc -p tsconfig.app.json` 43 errors (baseline); `vite build` OK; `validate-meta` 238/238; `materials-i18n.mjs`
all seven files complete.

## Left / owner decisions
- Same as the implementer's note: native-speaker review advisable before promotion; Dutch "Titanium"/"rvs" and
  European Portuguese are choices the owner may want to confirm.
- Seven languages still have no material pages (pl, sv, da, fi, nb, hu, cs).
