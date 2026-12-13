# p6-dashboard-shell: one dashboard shell, menu, palette, old-route redirects

Step of lane "design". Phase 6 items 1 and 2 and the visual layer of the shell only. Mockups:
AdminHome, AdminRequests, AdminRequest, AdminOrders, AdminOrder, AdminCustomers, AdminAnalytics, AdminSystem
(`docs/rebuild/mockups/screens/*.dc.html`). The inner pages keep their bodies; their redesign, state machines
and analytics SQL are later phases. No data is invented.

## What changed

### One shell (`src/components/dashboard/shell/`)
- `DashboardShell.tsx`: mounted once by `App.tsx` as a pathless layout route around every `/dashboard/*` route
  (lazy chunk, public visitors never load it). It stays mounted while pages change (inner `Suspense`).
  - White sidebar (248 px, hairline rule) from 1024 px; below that a left drawer (Radix Sheet: focus trap, Esc,
    close button) opened from the top bar.
  - Top bar: search field that opens the command palette (also Ctrl+K / Cmd+K), mobile search icon.
  - Breadcrumbs (design `Breadcrumbs`) when the trail has two or more items; detail pages can name themselves
    with `useDashboardCrumb()` (RfqDetails shows the RFQ number, OrderDetailsPage the PO number).
  - Section tabs above the page for Requests and quotes, Materials and pricing and Content and SEO (not on record
    pages, not for Settings, which has its own tabs).
  - Skip link, `aria-current` on the active entry and sub-page, 44 px targets, 2px teal focus (global rule),
    no entrance animation on content (the old `animate-fade-in` wrapper is gone), user block with sign out.
  - Styles in the new `src/design/dashboard.css` (status marks reuse `.mh-status`; `.mh-dash :where(h3.mh-h3,
    .mh-dash-h3)` gives the 18 px regular-width H3 of the dashboard).
- `PersistentDashboardLayout.tsx` is now a pass-through inside the shell (context), and draws the same shell if a
  page is ever mounted outside it. The duplicated desktop and mobile menus (681 lines) are gone, so there is one
  sidebar component (`SidebarNav`).
- `dashboardNav.ts`: the menu as data, `visibleNav()` per role, `findActive()` (most specific prefix, query-aware
  so `?tab=switches` marks Settings > Automation flags), `breadcrumbTrail()`, `isDetailPage()`,
  `legacyDashboardTarget()`.
- `DashboardCommandPalette.tsx` + `paletteSearch.ts` (cmdk): jumps to a menu page, or finds requests
  (`rfq_number`, company, title, contact e-mail), orders (`po_number`, `from_rfq_number`, title) and customers
  (company, e-mail, names) through the existing supabase client, 5 rows per table, 250 ms debounce, min. 2
  characters, input reduced to filter-safe characters, one failing table does not hide the others; customers are
  not searched for partners. A customer result opens `/dashboard/customers?q=...` (CustomersPage now reads `q`).
- `useGrowthToolsFlag.ts`: reads `feature_flags` row `dashboard.growth_tools` (staff read rule exists); missing
  row, error or non-staff = off.

### Menu (work order)
Work: Home; Requests and quotes (All requests, RFQ inbox, Approvals); Orders; Customers.
Supply: Suppliers; Materials and pricing (Material catalog, Manage materials, Inventory).
Growth: Content and SEO (Articles, Article queue and review, SEO); growth tools Lead Feed, Company Scanner,
Tender Monitor, Funded Startups, Email Marketing, Xometry Queue only when the flag is on.
Insight: Analytics; Settings (Account, Company and legal, Notifications, Integrations, Tenants, Automation flags).
Group names follow the AdminHome mockup.

Role rules are exactly the old sidebar's (none weakened): production partners see Home, Requests, Orders,
Analytics; tenant admins do not see Articles, Article queue, the agent pages (RFQ inbox, Approvals, Automation
flags) or the lead tools, but keep SEO, Email Marketing (with the flag), Tenants and Settings; agent pages need a
staff role. Page-level guards (ApprovalsPage, RfqInboxPage, SeoConsolePage) are unchanged.

### Routes and redirects (`App.tsx`, `LegacyDashboardRedirect.tsx`)
New canonical paths: `/dashboard/requests`, `/dashboard/requests/:id`, `/dashboard/orders`,
`/dashboard/orders/:id`, `/dashboard/suppliers`. Redirects (replace, params, query and hash kept):
`/orders`, `/orders/:id`, `/calendar`, `/rfq`, `/rfq/:id`, `/rfq-details/:id`, `/dashboard/rfq/:id` (the link
in the ops RFQ notification e-mail, which had no route before), `/rfq-management` (`?tab=orders` goes to Orders),
`/customers`, `/partners`, `/products` (to Materials and pricing), `/dashboard/quotes`, `/dashboard/email-inbox`
(to Requests), `/dashboard/notifications` (to Settings, Notifications tab). Internal links now use the new paths.
`RfqManagement` takes `section="requests" | "orders"`; its tab follows the URL.
SettingsPage and ApprovalsPage tabs follow `?tab=`.

### Deleted (work order item 4)
- `src/pages/dashboard/NotificationsPage.tsx` (placeholder), `src/pages/dashboard/EmailInbox.tsx` and
  `src/components/dashboard/email-inbox/*` (mail client; the RFQ inbox stays, as a tab of Requests),
  `src/pages/ProductsPage.tsx`, `src/pages/OrderCalendarPage.tsx` + `src/components/OrderCalendar.tsx`.
- Dead code found on the way: `src/pages/RFQPage.tsx` (only redirected), `src/pages/dashboard/OrdersPage.tsx` and
  `QuotesPage.tsx` (lazy-imported, never routed), `src/components/quote-form/PartFilesView.tsx` (only QuotesPage).
- `src/pages/Dashboard.tsx`: placeholder modules with "Acme Corp" rows removed; it renders `DashboardOverview`.
- The Inventory pages are kept (the work order merges them with the Material catalog under one entry with tabs).
- Calendar replacement: `DueThisWeekList` on the Orders page (open orders whose stored `delivery_date` is in the
  next 7 days, plus overdue ones; status mark + date; orders without a date are not listed).
- Partner portal: its "Calendar" link (to the deleted page) is removed; partners see due dates in My Orders.
- Small fixes: duplicate `Dialog` import in `RfqDetails.tsx` (it crashed the page in Vite dev), the icon-only
  back link without a name in `RfqManagement`, "Back to Dashboard" buttons and the inventory "← Dashboard" link are
  not drawn inside the shell.

### i18n
72 new `dash_*` keys with 14 languages in `scripts/rebuild/i18n-fragments/p6-dashboard-shell.json`
(menu, groups, breadcrumbs, palette, due list, roles). `translation.json` not touched.

## Checks (from /home/user/wt/design)

| Check | Result |
|---|---|
| `cd workers/site && npx vitest run` | 40 files, 1655 passed |
| `npx tsc -p tsconfig.app.json --noEmit \| grep -c "error TS"` | 48 (baseline 58 on this branch, limit 77); no error in new files; the remaining ones in touched files (`RfqManagement.tsx:494`, `OrderDetailsPage.tsx`) are pre-existing |
| `npx vite build` | built |
| frontend-api vitest | 18 files, 286 passed. New `dashboard-shell.test.ts` (17 tests: menu per role, flag, active entry, breadcrumbs, every redirect, palette search, due list). `email-inbox-poll.test.tsx` deleted with the page (on purpose). `function-urls.test.ts` now mounts SettingsPage in a MemoryRouter (the page reads `?tab=`; behaviour change on purpose) |
| `npm run test:node` | 3 passed |
| workers/ops, workers/shared | not touched |

Screenshots (throwaway harness: Vite with a temporary alias that mocks `AuthContext` as a signed-in admin, REST
answered by Playwright with two fixture orders and one fixture request; harness files deleted, nothing committed):
home, orders (due list), request detail (breadcrumb with RFQ number), inventory (Materials tabs), settings, the
`/rfq-management?tab=orders` redirect, the palette and the mobile drawer, at 1440 and 390, in
`/tmp/claude-0/s/977560584155/scratchpad/p6/`.

## Owner actions
- To show the growth tools, add the flag row (D1, `feature_flags`):
  `INSERT INTO feature_flags (key, enabled, value, description) VALUES ('dashboard.growth_tools', 1, '{}', 'Show the growth tools in the dashboard menu');`
  (or set `enabled` on an existing row). Until then the pages still open by URL but are not in the menu.
- Merge `scripts/rebuild/i18n-fragments/p6-dashboard-shell.json` into the locales (lane merge step).

## Left for later
- Menu entries without a page are not shown: Content > Pages (no page editor exists) and Settings > System health
  (AdminSystem mockup; needs the Phase 6 health checks). Add them when the pages exist.
- Inner pages (home metrics, requests board, request and order pages, customers, analytics) are not redesigned
  yet; the mockups' "New request" button and notification bell need those flows. The cookie banner still shows
  over the dashboard (App-wide component).
- `workers/ops` cards still link `/rfq/<id>`; the redirect keeps them working; switch them to
  `/dashboard/requests/<id>` with the next ops change.
- Material catalog keeps its own category sidebar inside the shell.

## Review (p6-dashboard-shell-review)

Adversarial review of this step; details in `docs/rebuild/notes/p6-dashboard-shell-review.md`.

- FIXED: drawer and command palette did not return focus to the control that opened them (focus fell to
  `<body>` after Esc); the drawer opened with focus on the Sign out button. Focus now starts on the current menu entry
  and goes back to the opener on close.
- FIXED: the palette input had no visible focus indicator (`outline-none`); the input row now shows the 2px teal outline.
- FIXED: nested `<main>` landmarks inside the shell (MaterialCatalogPage, XometryQueuePage, DesignSystemPage).
- FIXED: Material catalog at 390 px overflowed (page 537 px wide; its dark category sidebar was a fixed 256 px column);
  it now stacks above the list below 1024 px. Its leftover "Main Menu" button (a second menu, Link around a Button) and
  the nameless icon-only back links (catalog and Manage materials) are removed; the shell sidebar and tabs lead back.
- FIXED: RfqDetails kept `pt-20` from the public-header era (80 px empty band under the shell top bar).
- FIXED: drawer background was the pale ground instead of the white sidebar of the mockup.
- FIXED: growth-tools flag read any tenant's `feature_flags` row; it now reads the platform row only.
- OPEN (accepted): Content > Pages and Settings > System health have no page yet (listed above); tenant admins no
  longer see Email Marketing unless they are also staff and the flag is on (more restrictive, not weaker); the cookie
  banner overlays the dashboard; palette subtitles show raw status values from the database.
