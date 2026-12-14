# Review: i18n-materials-pl-cs-hu

Date: 14 December 2026. I reviewed commit `eb3858a` (pl, cs and hu material files and the regenerated language lists)
on my own, then fixed what I found in the commit "review fixes: i18n-materials-pl-cs-hu".

## What was checked
- **Completeness.** `node scripts/rebuild/materials-i18n.mjs` reports pl, cs and hu as complete: every key is
  there, lists have the same lengths as English, numbers match English, and title and description lengths are in
  range. I read all three files in full, key by key against `en.json`: labels, index and all 13 materials.
  I found no English sentence left, no raw key, no TODO, no unfilled `{name}` / `{rating}` and no `undefined`.
  `labels.serviceNames`, `quote` and `engineer` match `mh_svc_*`, `mh_get_quote` and `mh_cta_engineer` in each
  locale. The step changes nothing visible for the other ten non-English languages. de/fr/es/it/nl/pt files are
  unchanged. For sv/da/fi/nb the header/footer link still goes to `/en/materials` with the "(in English)" note,
  as intended.
- **Terminology.** The terms are correct and established. pl: wytrzymałość na rozciąganie, granica plastyczności,
  skrawalność, przesycany / sztucznie starzony, ulepszony cieplnie, formowanie wtryskowe, selektywne spiekanie
  laserowe. cs: pevnost v tahu, mez kluzu, tažnost, obrobitelnost, rozpouštěcí žíhání, zušlechtěný, vstřikování
  plastů, selektivní laserové spékání. hu: szakítószilárdság, folyáshatár, forgácsolhatóság, oldó hőkezelt,
  nemesített, eloxálás, fröccsöntés, szelektív lézerszinterezés. The declension of `shortName` works in every call
  to action.
- **Parity and SEO.** The Worker renderer and the React page build from the same view model
  (`middleware/labels/materialLabels.ts`) and the same JSON, so H1 and H2 are identical by construction. I bundled
  the Worker renderer and rendered all 42 pl/cs/hu pages. Each page has one H1, a canonical under its own language
  prefix, and 11 hreflang links (10 languages + x-default). Titles are 50 to 60 characters, with no placeholders.
  The sitemap language list matches `MATERIAL_LANGUAGES`. Every internal link on these pages points to a route the
  router knows. The non-material targets I sampled (service pages) answer 200 on production.
- **Facts (rule 8).** Translation added no lead times, certifications, customer names or reply-time promises.
  Tolerances stay "general practice".

## What was fixed
1. hu `aluminium-6082.processingNotes[2]`: "köracél-, négyzet- és laposrúdként" said "round **steel** bar" on an
   aluminium page. It also said "raktáron van" ("in stock"), which reads like a stock promise. It is now
   "kör-, négyzet- és laposrúdként széles körben kapható".
2. cs `aluminium-6082.processingNotes[2]`: "běžně skladem" ("in stock") is now "se běžně dodává" (commonly
   supplied), so it cannot be read as a promise about this shop's stock.
3. cs `titanium-grade-5.designNotes[1]`: "eloxované závity" is now "anodicky oxidované závity". "Elox" is the
   aluminium process; the titanium finish on the same page is "Anodická oxidace titanu".
4. cs `pom-acetal.applications[1].text`: "Lisované díly" (which can also be read as pressed or stamped) is now
   "Vstřikované díly" (injection-moulded), matching the English "moulded" and the site's service name.
5. pl `pa12-nylon.faq[0].a`: "formowanego PA12" is now "formowanego wtryskowo PA12". The comparison is with
   injection-moulded PA12, as the question says.

No code, test or generated list changed. There is no new i18n key, so there is no fragment.

## Tests (after fixes)
- vitest: workers/site 1,992 pass; workers/ops 3,500 pass (19 skipped); workers/shared 2,381 pass.
- Frontend helper tests: 299 pass. `npm run test:node`: 29 pass. `npm run cf:typecheck:all`: clean.
- `tsc -p tsconfig.app.json`: 43 errors, the baseline. `npx vite build`: OK. `validate-meta.mjs`: 238/238.

## Left / for the owner
- These translations have not been reviewed by a native-speaking engineer. The implementer's note already says so.
- Already there before this step, outside its scope: two service slugs are misspelled.
  - pl sheet-metal `/pl/uslugi/obrobka-bluzy`: "bluza" means sweatshirt; it should be "blach".
  - hu injection-moulding `/hu/szolgaltatasok/frccsnyomas`: the "ö" is missing.
  Both are live URLs that answer 200, so renaming them needs 301 redirects. That is an owner decision.
- Same as in the de/fr/es/it/nl/pt files: "widely stocked" is translated as "in stock" ("en stock", "a magazzino",
  "op voorraad"). It describes the market, not this shop, but it could be softened in the same way.
