# Step i18n-portal-dashboard: signed-in areas in 14 languages

## Found
- The customer portal (Phase 5) already used `t()` for most text, but the part configuration page, the partner
  portal (four pages, nav), the shared part card, the 3D viewer, the dashboard home page (`DashboardOverview`) and
  the close button of every dialog and sheet (`src/components/ui/dialog.tsx`, `sheet.tsx`: "Close") were English.
- Error toasts in the customer portal showed the raw server or database message in English (for example
  "This quote has no price yet." from `quote_accept`).
- Language in the portal: the portal has no `/{lang}` prefix. `src/i18n.ts` and `LanguageContext` take the saved
  choice (`localStorage['preferred-language']`), which every `/{lang}` page writes. So a customer who came from `/de`
  (or signed in at `/de/login`) gets German in the portal. On a browser with no saved choice (new device, link from
  an e-mail) the portal fell back to English.
- Money and dates: the portal helpers (`formatMoney`, `formatDay` in `portalQuote.ts`) already follow the page
  language; the partner pages and the dashboard home used fixed formats (`de-DE` money in the partner portal, `en-US` money and English "x minutes ago" on the dashboard home).
- `/customer/checkout/:id` is a redirect to the quote page (no text). There is no "redirects notice" component:
  `LegacyDashboardRedirect` redirects without showing anything.
- The "create an account" box on the quote success page (`QuoteSuccess.tsx`) was already translated.
- Portals are `noindex` and blocked in robots; the Worker renders no crawler HTML for them, so there is no body
  parity to keep for these pages.

## Changed
- All visible strings in `src/components/customer-portal/*`, `src/pages/customer/*`, `src/components/partner-portal/*`,
  `src/pages/partner/*`, `src/components/dashboard/shell/*`, `DashboardOverview.tsx`, `Dashboard.tsx`,
  `PartSpecsCard`, `PartThumbnail3D`, `ThreeDViewerModal` go through `t('key', 'English default')`. Status words,
  process names and order statuses of the partner portal are in `src/components/partner-portal/partnerLabels.ts`.
- Money and dates in the partner portal and dashboard home use `formatMoney` / `formatDay` / `Intl.RelativeTimeFormat`
  with the page language.
- New `CloseLabel` (`src/components/ui/close-label.tsx`): the screen-reader name of the dialog and sheet close button
  is translated (text only, no style change).
- `portalErrorText()` in `portalQuote.ts`: the known server refusals become a translated sentence, anything else a
  general translated "Please try again. If it keeps failing, write to us." The raw English message is no longer shown.
- Portal language: the existing `LanguageSwitcher` is in the portal bar (from 1024 px) and the portal footer
  (always). On a browser with no saved choice, English is marked as a guess (sessionStorage) and the portal takes the
  language saved with the customer's newest request (`rfqs.language`) once; a choice in the switcher or any `/{lang}`
  page replaces the guess. The partner portal shows the site header, which already has the switcher.
- 231 keys in `scripts/rebuild/i18n-fragments/i18n-portal-dashboard.json`, all 14 languages (the other keys used
  there come from earlier fragments and the locale files).
- Check script `scripts/rebuild/check-i18n-hardcoded.mjs` (`npm run check:i18n:signed-in`, also run by
  `npm run test:node` through `check-i18n-hardcoded.test.mjs`): fails on JSX text, visible string props
  (title, placeholder, aria-label, alt, label ...), toast/menu data strings and sentence-like literals in the portal
  and shell folders, and on keys used there that miss a language, are an English copy in most languages or have
  other `{{placeholders}}`. Allow-list: brand names, file formats, units; `// i18n-ignore` for stored values.
  `--inventory <paths>` counts per file without failing.
- Tests: `tests/frontend-api/portal-language.test.ts` (language choice, request language, money/date formats,
  partner words, error toasts) and `tests/frontend-api/portal-german.test.tsx` (partner finance page and part card
  rendered with the German catalogue show no English).

## Left (inner admin pages, not translated in this step)
The admin pages behind `/dashboard/*` (everything except the shell and the home page) still have hard-coded English.
Exact count by `node scripts/rebuild/check-i18n-hardcoded.mjs --inventory <file>` over every file those routes
import (the files under `components/ui`, the shell, the portals and the translation tables in `middleware/labels`
excluded): **3,711 strings in 79 files**.

| Area | Strings |
| --- | --- |
| Orders, requests, customers, partners, approvals | 1,046 |
| Content, SEO, tenants, settings | 1,158 |
| Growth tools and analytics (behind `dashboard.growth_tools`) | 1,046 |
| Materials and inventory | 458 |
| Other (`ErrorBoundary`) | 3 |

| File | Strings |
| --- | --- |
| src/pages/RfqDetails.tsx | 272 |
| src/components/tenants/TenantPagesTab.tsx | 234 |
| src/pages/OrderDetailsPage.tsx | 159 |
| src/pages/dashboard/BlogEditor.tsx | 155 |
| src/pages/RfqManagement.tsx | 130 |
| src/pages/dashboard/BlogList.tsx | 124 |
| src/pages/dashboard/AutoBlogDashboard.tsx | 116 |
| src/pages/dashboard/TenderMonitorPage.tsx | 112 |
| src/pages/dashboard/DesignSystemPage.tsx | 111 |
| src/pages/dashboard/FundedStartupsPage.tsx | 109 |
| src/pages/PartnerManagement.tsx | 105 |
| src/pages/dashboard/CompanyScannerPage.tsx | 92 |
| src/pages/dashboard/tenants/TenantEditPage.tsx | 86 |
| src/pages/dashboard/SettingsPage.tsx | 85 |
| src/pages/dashboard/SeoConsolePage.tsx | 78 |
| src/pages/catalog/MaterialAdminPage.tsx | 78 |
| src/components/dashboard/marketing/CampaignWizard.tsx | 76 |
| src/pages/dashboard/LeadMonitorPage.tsx | 73 |
| src/components/dashboard/marketing/ApolloEnrichment.tsx | 60 |
| src/components/dashboard/ImpressumSettingsForm.tsx | 58 |
| src/pages/dashboard/CustomersPage.tsx | 55 |
| src/pages/inventory/StockReceive.tsx | 54 |
| src/components/dashboard/marketing/SenderAccountsManager.tsx | 54 |
| src/pages/inventory/NestingSessionManager.tsx | 52 |
| src/pages/catalog/MaterialCatalogPage.tsx | 47 |
| src/components/inventory/SessionCompletionModal.tsx | 43 |
| src/pages/dashboard/marketing/CampaignDetailsPage.tsx | 40 |
| src/components/dashboard/SocialPostDialog.tsx | 39 |
| src/pages/dashboard/XometryQueuePage.tsx | 37 |
| src/pages/dashboard/AnalyticsPage.tsx | 37 |
| src/components/dashboard/marketing/EmailScraperView.tsx | 35 |
| src/pages/dashboard/RfqInboxPage.tsx | 34 |
| src/components/dashboard/marketing/FollowUpImportDialog.tsx | 33 |
| src/components/leads/LeadCard.tsx | 31 |
| src/pages/inventory/InventorySettingsPage.tsx | 30 |
| src/components/sheetmetal/TechnicalDrawingViewer.tsx | 30 |
| src/components/leads/LeadFilters.tsx | 30 |
| src/components/dashboard/marketing/EmailMarketingSettings.tsx | 30 |
| src/components/dashboard/marketing/CampaignImportDialog.tsx | 29 |
| src/components/customers/CustomerOrdersList.tsx | 29 |
| src/pages/inventory/InventoryDashboard.tsx | 28 |
| src/pages/dashboard/agent/QuoteApprovalEditor.tsx | 28 |
| src/components/dashboard/marketing/AnalyticsDashboard.tsx | 28 |
| src/components/rfq/SubmittedDetailsCard.tsx | 26 |
| src/pages/dashboard/tenants/TenantsListPage.tsx | 25 |
| src/components/customers/CustomerRFQsList.tsx | 24 |
| src/components/customers/CustomerEditForm.tsx | 24 |
| src/components/dashboard/marketing/SubscribersTable.tsx | 23 |
| src/components/catalog/MaterialDetailPanel.tsx | 23 |
| src/pages/inventory/QRScanner.tsx | 22 |
| src/components/dashboard/MediaLibraryModal.tsx | 22 |
| src/pages/dashboard/ApprovalsPage.tsx | 20 |
| src/components/dashboard/marketing/CampaignTemplatesDialog.tsx | 20 |
| src/components/rfq/RfqFileUpload.tsx | 19 |
| src/components/rfq/RfqFileList.tsx | 19 |
| src/components/rfq/RfqFileDownload.tsx | 19 |
| src/pages/dashboard/agent/AgentSwitches.tsx | 18 |
| src/components/customers/CustomerSearchAssign.tsx | 18 |
| src/components/leads/KeywordManager.tsx | 17 |
| src/components/customers/CustomerDetailsPanel.tsx | 17 |
| src/components/dashboard/marketing/CampaignsTable.tsx | 16 |
| src/pages/dashboard/EmailMarketing.tsx | 15 |
| src/components/leads/SubredditManager.tsx | 15 |
| src/components/tenants/CustomDomainInstructions.tsx | 13 |
| src/components/leads/LeadStatsBar.tsx | 13 |
| src/components/catalog/MaterialTable.tsx | 13 |
| src/pages/dashboard/agent/AgentActivity.tsx | 12 |
| src/components/dashboard/marketing/AddSubscriberDialog.tsx | 12 |
| src/components/tenants/TenantQuoteFieldsTab.tsx | 11 |
| src/pages/inventory/InventoryAlerts.tsx | 10 |
| src/pages/dashboard/agent/ApprovalCard.tsx | 10 |
| src/components/inventory/InventoryLayout.tsx | 9 |
| src/pages/dashboard/agent/NotInstalled.tsx | 8 |
| src/components/catalog/DimensionTableView.tsx | 8 |
| src/components/catalog/CatalogFilters.tsx | 7 |
| src/components/tenants/TenantPageRenderer.tsx | 6 |
| src/components/tenants/TenantCapabilitiesTab.tsx | 4 |
| src/components/catalog/CatalogSidebar.tsx | 4 |
| src/components/ErrorBoundary.tsx | 3 |

## Owner to decide
- Whether the inner admin pages need translating at all (used by staff only). If yes, start with the first group
  (RfqDetails 272, OrderDetailsPage 159, RfqManagement 130, PartnerManagement 105): about 1,000 strings.
- The dashboard shell has no language switcher (adding one changes the shell layout, which is out of scope here);
  staff get the language last chosen on the public site.
- `rfqs.language` is only used when the browser has no saved choice. If the owner prefers the request language to
  win always, that is a one-line change in `CustomerPortalLayout.tsx` (`useRequestLanguageFallback`).
