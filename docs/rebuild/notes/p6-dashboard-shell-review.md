# p6-dashboard-shell-review: adversarial review and fixes

Reviewed commit 7d04880 (p6-dashboard-shell) against its brief, the work order (PLAN.md), FACTS.md and the Admin*
mockups.

## Findings

| # | Finding | Status |
|---|---|---|
| 1 | Brief items 1-5: one shell for every `/dashboard/*` route, one sidebar component, breadcrumbs, section tabs, palette (rfqs, orders, customers; 5 rows each, debounced, filter-safe input), menu per work order, growth tools behind `dashboard.growth_tools`, redirects with params/query/hash, deletions, role limits. Verified in code, unit tests and a mocked-auth browser run (admin, admin with flag, tenant admin, production partner). | OK |
| 2 | Menu gaps: Content > Pages and Settings > System health are not in the menu (no page exists). Honestly listed by the step. Inventory pages kept although item 4 lists them for deletion; the same brief merges Inventory with the Material catalog, so keeping them is the consistent reading. | OPEN (needs pages / owner reading) |
| 3 | Public URLs: no public route changed. Legacy admin paths are not `/{lang}` paths, so the Worker SEO handler and soft-404 logic never see them; `/orders/:id` etc. outrank `/:lang/:slug` (static segments). The LanguageContext / SEOMeta exemption lists still contain the old paths, so they are not language-prefixed before the redirect runs. | OK |
| 4 | Facts, images, positioning: no new business facts, no photos, no "supplier network"/"marketplace" text. | OK |
| 5 | i18n: 72 keys, valid JSON, all 14 languages per key. Identical-to-English values are real loanwords (SEO, Dashboard, Menu, Tenant, Orders in nl/sv, Account in it/nl). Every `t('dash_...')` key used in the new code exists in the fragment (dynamic `dash_role_*` covers all roles). | OK |
| 6 | Head tags / H1-H2 parity: dashboard is not crawled and has no Worker renderer; no head tags touched. | OK (n/a) |
| 7 | Drawer and palette did not return focus to their opener on close (focus ended on `<body>`); drawer opened with focus on Sign out. | FIXED (`DashboardShell.tsx`, `DashboardCommandPalette.tsx`) |
| 8 | Palette input had no visible focus indicator. | FIXED (focus-within 2px teal outline on the input row) |
| 9 | Nested `<main>` landmarks in pages now inside the shell's `<main>`: MaterialCatalogPage, XometryQueuePage, DesignSystemPage. | FIXED (changed to `<div>`) |
| 10 | Material catalog at 390 px: document 537 px wide (fixed 256 px dark category column inside the shell). | FIXED (column stacks below 1024 px; scrollWidth now 390) |
| 11 | Material catalog kept a second menu ("Main Menu" button, a Button inside a Link) and an icon-only back link with no accessible name; Manage materials had the same back link. Brief item 1 asks for one menu. | FIXED (removed; the shell sidebar and Materials tabs lead back) |
| 12 | RfqDetails kept `pt-20` from the public-header layout: 80 px empty band under the shell top bar. | FIXED |
| 13 | Drawer background was the pale ground (`.mh-dash` loads after the `bg-white` utility); mockup sidebar is white. | FIXED (`mh-dash-aside` on the drawer) |
| 14 | `useGrowthToolsFlag` accepted an enabled row of any tenant (staff can read all tenants' flag rows). | FIXED (filter `tenant_id = DEFAULT_TENANT_ID`) |
| 15 | Tenant admins saw Email Marketing before; now only with the flag and a staff role (the flag is read for staff only). More restrictive, not weaker; matches the brief's growth-tools group. | OPEN (accepted; owner can ask for tenant access) |
| 16 | Cookie banner overlays the dashboard and the drawer (App-wide component). | OPEN (outside this step; noted by the step) |
| 17 | Palette subtitles show raw database status values (e.g. "received") in English. | OPEN (status labels come with the Phase 6 state machines) |
| 18 | Shared `Sheet`/`Dialog` close buttons have the English sr-only label "Close" (shadcn component, used app-wide). | OPEN (pre-existing, shared UI) |
| 19 | Mockup elements not built: "New request" button, notification bell, counts in the sidebar, KPI tiles. They need data and flows of later phases; showing them now would mean invented numbers. | OPEN (later phases) |

Visual check: shell at 1440 and 390 (mocked auth through a throwaway Vite config with a module alias, REST answered
by Playwright; nothing committed) compared with `AdminOrders.dc.html` / `AdminHome.dc.html` rendered in the same
browser: sidebar width, groups, graphite active entry, top-bar search field and ruled due list match; the mockup's
sample data and the inner page redesigns are later phases.

## Checks (from /home/user/wt/design)

| Check | Result |
|---|---|
| `cd workers/site && npx vitest run` | 40 files, 1655 passed |
| `npx tsc -p tsconfig.app.json --noEmit \| grep -c "error TS"` | 48 (limit 77), identical list before and after the fixes; none in touched files except the pre-existing ones listed by the step |
| `npx vite build` | built |
| `vitest -c tests/frontend-api/vitest.config.mjs` | 18 files, 286 passed |
| `npm run test:node` | 3 passed |
| workers/ops, workers/shared | not touched |

No new i18n keys (so no `p6-dashboard-shell-review.json` fragment); no tests changed.

## Owner actions
- Unchanged from the step: insert the `dashboard.growth_tools` row (platform tenant) to show the growth tools; merge the
  i18n fragment.
- Decide whether tenant admins should see Email Marketing again (finding 15).

## Left
- Content > Pages and Settings > System health pages; inner page redesigns; cookie banner on the dashboard; status
  labels; ops intake card links still use `/rfq/<id>` (redirect keeps them working).
