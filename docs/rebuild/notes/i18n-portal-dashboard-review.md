# Review: i18n-portal-dashboard

## Checked
- Fragment `scripts/rebuild/i18n-fragments/i18n-portal-dashboard.json` (231 keys): every key has all 14 languages,
  no empty value, no TODO, the same `{{placeholders}}` as English in every language. The values that equal English
  are real words in that language (Status, Finance (cs), Reference (da), Volume (fr/it/nl/pt), Period (sv),
  Transparent (de/fr), Total (es/pt), Wireframe (it), Solid (sv)).
- Read in full: de, hu, fi, pl, cs, pt, nb. Spot-checked da, es, fr, it, nl, sv (statuses, processes, finance words,
  part marking, surface roughness, 3D modes, error texts). Translation quality is good; manufacturing terms are the
  usual ones (Blechbearbeitung, quinagem, bukking, ohýbání, ohutlevytyö, gięcie).
- Rule 8: no lead times, certifications, reply-time promises or customer names in any language.
- Parity and SEO: the portals and the dashboard are `noindex`, blocked in robots.txt and have no crawler renderer in
  the Worker, so there is no H1/H2 parity, canonical, hreflang or sitemap entry to keep. No new URLs or links.
- Language choice: the saved choice wins; on a browser with none, the guess mark (sessionStorage) lets the portal
  take the language of the newest request once; the switcher in the portal sets the language without changing the
  URL (non-prefixed routes are left alone by `switchLanguage`). Works as described.
- `node scripts/rebuild/check-i18n-hardcoded.mjs`: clean (29 files, 456 keys with all 14 languages).

## Fixed (commit "review fixes: i18n-portal-dashboard")
- pl `mh_pc_rough_fine` / `mh_pc_rough_very_fine`: "Dokładna" (accurate) is wrong for surface roughness; now
  "Gładka, Ra 1,6 µm" / "Bardzo gładka, Ra 0,8 µm".
- hu `mh_pp_nav_jobs` / `mh_pp_browse_jobs`: "Munkabörze" is not a Hungarian term; now "Elérhető munkák" /
  "Az elérhető munkák megtekintése" (matches "elérhető munkák" already used in the load error).
- hu `mh_pp_status_shipped`: "Elküldve" (sent, as for a message) is now "Feladva" (dispatched).
- fi `mh_pp_fin_type_payout`: "Maksu" (any payment) is now "Tilitys" (payout to the partner).
- es `mh_pp_proc_sheet`: "Chapa" alone is now "Chapa metálica".
- `processText()` (`src/components/partner-portal/partnerLabels.ts`): the stored quote-form value `not-sure` was shown
  raw ("not-sure") in the part card of the partner order page; it now shows the existing translated
  `mh_q_not_sure`. Test case added in `tests/frontend-api/portal-language.test.ts` (new behaviour on purpose).

## Tests (all green after the fixes)
workers/site 1748, workers/ops 3499 (19 skipped), workers/shared 2381, frontend-api 308, `npm run test:node` 25,
`cf:typecheck:all` clean, `tsc -p tsconfig.app.json` 43 errors (limit 43), `vite build` ok, validate-meta 238/238.

## Left / owner to decide
- The dashboard revenue chart labels its axis with ISO dates (`2026-12-14`, `2026-W3`, `2026-12`): neutral, not
  translated. Fine for staff; change only if the inner admin pages are translated later.
- Stored process values outside the current quote form (die casting, vacuum casting, surface treatments, from old
  requests) still show as stored text in the part card.
- Inner admin pages remain English (inventory in `i18n-portal-dashboard.md`); decision is the owner's.
