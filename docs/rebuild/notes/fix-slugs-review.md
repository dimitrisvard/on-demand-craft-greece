# Review: step fix-slugs (14 Dec 2026)

Independent review of commit 2172ef7 (owner decision 14 Dec 2026, item 2: the two misspelt service addresses).

## Verdict

The implementation is correct. No defects in what ships. The review added tests only. No production code or
migration changed.

## What was checked

- **Slug choice (rule 8, no invented facts).** Read-only GETs of the live pages confirm the H1s the notes quote:
  `/pl/uslugi/obrobka-bluzy` has "Usługi obróbki blach" and `/hu/szolgaltatasok/frccsnyomas` has
  "Műanyag fröccsöntési szolgáltatások". `obrobka-blach` ("obróbka blach") is the correct Polish term for sheet metal
  working. `froccsontes` ("fröccsöntés") is the correct Hungarian term for injection moulding, written in ASCII like
  the other Hungarian slugs. No other language changes (the test compares all 14 languages with the earlier
  addresses).
- **Coverage of the old slugs.** A repo-wide grep finds the old slugs only in the redirect table, the migration (as
  guards), the 0004 history (applied before 0006) and tests. Every slug table is updated in step: locales and the
  generated `src/i18n-url-slugs.ts` (the test:node check passes), `middleware/slugs.ts`, `vite.config.ts`,
  `api/sitemap.js`, the ops sitemap and languages tables, the old edge function sources, the oracles, the GSC seed
  script and `verify-ssr.sh`. No static sitemap in `public/`.
- **Live rows (read-only GET of all 2,451 articles, 126 content_pages and 98 service_pages, every column).** The only
  occurrences are the 6 content_pages cells the migration targets, plus exactly one `href="<old>"` in each of
  55 pl and 47 hu articles. There are none in other languages, none as absolute URLs, none in other attribute forms
  and none in service_pages. So the set-based `replace(... 'href="<old>"' ...)` covers everything.
- **Migration 0006.** It contains only UPDATEs, each guarded by the old value (`json_extract = old` /
  `instr(content, old) > 0` / `url = old AND NOT EXISTS new`). Applied with node:sqlite to 0001-0004 plus every live
  row loaded, it removes all 102 + 6 occurrences, and a second run changes nothing. `gsc_monitored_urls.url` is
  UNIQUE; the NOT EXISTS guard prevents a failure. Migration number 0005 is not in this branch (another step);
  `opsMigrations()` sorts by name, so the gap does no harm.
- **Redirects and canonicals.** The Worker (`handler.ts`) and `middleware.ts` both call `contentAliasRedirectTarget`
  first. Both answer 301 with the same `Location`, query string kept. The new address answers 200 with its own
  canonical and hreflang. The former alias `/pl/uslugi/obrobka-blach` is removed from `rowLinkAliases.json` (no
  loop). `/hu/szolgaltatasok/muanyag-froccsontes` now points straight to the new address (no chain).
- **React.** `TranslatedRouteMatcher` sends the old address to the new one with `<Navigate replace>`, keeping the
  query string and hash. It uses the same function as the Worker, so the two stay in step.
- **The `src/locales` rule.** The implementer changed one existing value in each of `src/locales/{pl,hu}`. This is
  needed: `src/i18n-url-slugs.ts` is generated from the locales and `tests/node/urlSlugs.test.ts` enforces it, and
  the React URL builder reads these keys. The same values are in `scripts/rebuild/i18n-fragments/fix-slugs.json`, and
  no other fragment carries these keys, so a later merge of fragments cannot reintroduce the old slugs. Accepted.

## Review fixes (tests only; no behaviour change)

- `workers/site/test/fix-slugs.test.ts`: new test. It runs migration 0006 on the real D1 schema (all ops migrations,
  node:sqlite stand-in) over pl/hu content_pages cells, articles in pl, hu and de, and monitored URLs. It checks that
  only the old links in the right language change, that the de article is untouched, and that a monitored URL whose
  new address is already listed causes no failure. It then runs 0006 again and checks that nothing changes.
- `tests/frontend-api/renamed-service-slugs.test.tsx`: new test. It renders `TranslatedRouteMatcher` in a
  MemoryRouter. The old pl and hu addresses end on the new ones, with query and hash kept. The new addresses stay
  where they are. The test fails if the React redirect is removed.
- `workers/ops/test/fix-slugs-sitemap.test.ts`: new test. The sitemap has the new addresses as `<loc>` and as
  hreflang alternates, and the old ones nowhere.

## Results

- workers/site: 2,143 tests passed. workers/ops: 3,504 passed, 19 skipped. workers/shared: 2,477 passed.
- Frontend: 310 passed. test:node: 35 passed. `cf:typecheck:all` is clean.
- Root tsc: 43 errors (the baseline). `vite build` OK.

## Left / for the owner

- Google Search Console: as in `fix-slugs.md`. After the deploy, resubmit `https://www.micronshub.eu/sitemap.xml`;
  if you like, request indexing for the two new addresses. Nothing else.
- `gsc_monitored_urls` cannot be read through the public REST, so the review could not check it. If a row for a new
  address already exists next to the old one, the migration leaves the old row in place: the step's rules allow only
  UPDATE/INSERT, so it cannot delete. That row would then monitor an address that answers 301. It is harmless, and
  can be deleted in the dashboard.
