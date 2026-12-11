# Rebuild plan (condensed work order, corrected after reading the code)

Source: the owner's work order of 11 December 2026 ("Microns Hub rebuild: quote flow, SEO, public
redesign, dashboard, content engine"). The site runs on Cloudflare (Workers `microns-site`,
`microns-ops`, D1, R2) since 11 December 2026; Vercel and Supabase stay only as rollback.

| Phase | Scope | State |
|---|---|---|
| 0 | Safety net: docs, i18n check, dead-code removal, image inventory | partly done (see PROGRESS.md) |
| 1 | Stop losing quote requests | done except the items listed under "Deferred" in PROGRESS.md |
| 2 | Technical SEO (real 404s, one head source, parity, titles, schema, sitemap, blog paging, headers, performance, popup, robots) | not started |
| 3 | Design system and site shell | **done (session 2)**: tokens, fonts, `src/design/` components, new header and footer, demo at `/dashboard/design`. Mockups in `docs/rebuild/mockups/` |
| 4 | Public templates and copy | **home page done (session 2)**; other templates still to do; still waiting on owner decisions M-07, M-09, M-16 |
| 5 | Quote flow v2 | not started |
| 6 | Dashboard v2 | not started |
| 7 | Content engine v2 | not started |
| 8 | Later, after measuring | not started |

## Corrections after reading the code

1. Pushing to any `claude/**` branch is merged into `main` by `.github/workflows/auto-merge-claude.yml`.
   "One pull request per phase" therefore means one reviewed push per phase; a push is a merge.
2. Deploys are the manual workflows `cf-ops.yml` and `cf-site-production.yml` (environment
   `production`, owner approval). `microns-ops` must be deployed before `microns-site` when an RPC is
   added, because the site calls the RPC through the same origin.
3. Root `npm test` (jest) does not run: jest and ts-jest are not installed. Worker tests use vitest
   (`npm run cf:test:all`). New browser-side unit tests run with `npm run test:node` (Node's test runner).
4. `npm run cf:parity` needs captures of a live or local deployment (`--capture` / `--candidate`); it is
   not a pure unit test.
5. The upload gate requires the request to exist before a file can be stored (`rfq/<rfq id>/...`), so
   "upload as soon as the file is chosen" needs a draft-request RPC (Phase 5). Phase 1 uploads right
   after the request is created, with per-file progress, retry and a same-origin fallback.
