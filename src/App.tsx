import React, { lazy, Suspense } from 'react';
import PagePlaceholder from '@/components/PagePlaceholder';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePageTracking } from './hooks/usePageTracking';
import AuthProvider from './contexts/AuthContext';
import { LanguageProvider } from './contexts/LanguageContext';
import { TenantProvider, useTenant as useTenantCtx } from './contexts/TenantContext';
import { SiteHeader, SiteFooter } from './design';
import ScrollToTop from './components/ScrollToTop';
import CookieConsentBanner from './components/CookieConsentBanner';
import { ToastHost } from './components/ToastHost';
import QuotePopupSlot from './components/quote-popup/QuotePopupSlot';
import ChatLauncherSlot from './components/chat/ChatLauncherSlot';
import TranslatedRouteMatcher from './components/TranslatedRouteMatcher';
import SEORedirects from './components/SEORedirects';
import { hasCustomPage } from './pages/tenants/customPageRegistry';
import LegacyDashboardRedirect from './components/dashboard/shell/LegacyDashboardRedirect';
import { LEGACY_DASHBOARD_ROUTES } from './components/dashboard/shell/dashboardNav';

// Lazy load pages to reduce initial bundle size. The portal layouts are lazy
// too, so public pages do not download the customer and partner portal shells (rebuild Phase 2).
// The quote popup is loaded by QuotePopupSlot only when it is about to appear.
const AreaPage = lazy(() => import('./components/customer-portal/AreaPage'));
const CustomerPortalLayout = lazy(() => import('./components/customer-portal/CustomerPortalLayout'));
const PartnerPortalLayout = lazy(() => import('./components/partner-portal/PartnerPortalLayout'));
// The dashboard shell (sidebar, top bar, command palette) wraps every /dashboard/* route; public visitors never load it.
const DashboardShell = lazy(() => import('./components/dashboard/shell/DashboardShell'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Login = lazy(() => import('./pages/Login'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const CustomersPage = lazy(() => import('./pages/dashboard/CustomersPage'));
const DesignOfficeReviewPage = lazy(() => import('./pages/dashboard/DesignOfficeReviewPage'));
const PartnerManagement = lazy(() => import('./pages/PartnerManagement'));
const SupplierEnquiriesPage = lazy(() => import('./pages/dashboard/SupplierEnquiriesPage'));
const OrderDetailsPage = lazy(() => import('./pages/OrderDetailsPage'));
const QuoteRequestForm = lazy(() => import('./pages/QuoteRequestForm'));
const Index = lazy(() => import('./pages/Index'));
const Quote = lazy(() => import('./pages/Quote'));
const Services = lazy(() => import('./pages/Services'));
const ServicePage = lazy(() => import('./pages/ServicePage'));
const MaterialsIndex = lazy(() => import('./pages/MaterialsIndex'));
const MaterialPage = lazy(() => import('./pages/MaterialPage'));
const ToolsIndex = lazy(() => import('./pages/ToolsIndex'));
const ToolPage = lazy(() => import('./pages/ToolPage'));
const ServiceSubPage = lazy(() => import('./pages/ServiceSubPage'));
// Content-pages-backed pages. Used for every language now that content_pages
// is seeded in all 14 languages — useContentPage keys off i18n.language so
// the same component renders the correct localized row.
const ContactPageDB = lazy(() => import('./pages/content/ContactPage'));
const OurWorkPageDB = lazy(() => import('./pages/content/OurWorkPage'));
const EducationPageDB = lazy(() => import('./pages/content/EducationPage'));
const IndustriesPageDB = lazy(() => import('./pages/content/IndustriesPage'));
const AboutPageDB = lazy(() => import('./pages/content/AboutPage'));
const LegalNoticePageDB = lazy(() => import('./pages/content/LegalNoticePage'));
const PrivacyPolicyPageDB = lazy(() => import('./pages/content/PrivacyPolicyPage'));
const RfqDetails = lazy(() => import('./pages/RfqDetails'));
const RfqManagement = lazy(() => import('./pages/RfqManagement'));
const QuoteSuccess = lazy(() => import('./pages/QuoteSuccess'));
const ContactSuccess = lazy(() => import('./pages/ContactSuccess'));
const CookiePolicy = lazy(() => import('./pages/CookiePolicy'));
const ImpressumPage = lazy(() => import('./pages/ImpressumPage'));
const TermsPage = lazy(() => import('./pages/TermsPage'));
const AnalyticsPage = lazy(() => import('./pages/dashboard/AnalyticsPage'));
const BlogList = lazy(() => import('./pages/dashboard/BlogList'));
const BlogEditor = lazy(() => import('./pages/dashboard/BlogEditor'));
const BlogIndex = lazy(() => import('./pages/BlogIndex'));
const BlogPost = lazy(() => import('./pages/BlogPost'));
const BlogCategory = lazy(() => import('./pages/BlogCategory'));
const EmailMarketing = lazy(() => import('./pages/dashboard/EmailMarketing'));
const SettingsPage = lazy(() => import('./pages/dashboard/SettingsPage'));
const DesignSystemPage = lazy(() => import('./pages/dashboard/DesignSystemPage'));
const AutoBlogDashboard = lazy(() => import('./pages/dashboard/AutoBlogDashboard'));
const LeadMonitorPage = lazy(() => import('./pages/dashboard/LeadMonitorPage'));
const SeoConsolePage = lazy(() => import('./pages/dashboard/SeoConsolePage'));
const CompanyScannerPage = lazy(() => import('./pages/dashboard/CompanyScannerPage'));
const TenderMonitorPage = lazy(() => import('./pages/dashboard/TenderMonitorPage'));
const RadarPage = lazy(() => import('./pages/dashboard/RadarPage'));
const FundedStartupsPage = lazy(() => import('./pages/dashboard/FundedStartupsPage'));
const XometryQueuePage = lazy(() => import('./pages/dashboard/XometryQueuePage'));
const RfqInboxPage = lazy(() => import('./pages/dashboard/RfqInboxPage'));
const ApprovalsPage = lazy(() => import('./pages/dashboard/ApprovalsPage'));

// Inventory Management Pages
const InventoryDashboard = lazy(() => import('./pages/inventory/InventoryDashboard'));
const StockReceive = lazy(() => import('./pages/inventory/StockReceive'));
const NestingSessionManager = lazy(() => import('./pages/inventory/NestingSessionManager'));
const QRScanner = lazy(() => import('./pages/inventory/QRScanner'));
const InventoryAlerts = lazy(() => import('./pages/inventory/InventoryAlerts'));
const InventorySettingsPage = lazy(() => import('./pages/inventory/InventorySettingsPage'));

// Material Catalog Pages
const MaterialCatalogPage = lazy(() => import('./pages/catalog/MaterialCatalogPage'));
const MaterialAdminPage = lazy(() => import('./pages/catalog/MaterialAdminPage'));

// Customer Portal Pages
const CustomerDashboard = lazy(() => import('./pages/customer/CustomerDashboard'));
const MyProjectsPage = lazy(() => import('./pages/customer/MyProjectsPage'));
const QuoteDetailPage = lazy(() => import('./pages/customer/QuoteDetailPage'));

const OrderPage = lazy(() => import('./pages/customer/OrderPage'));
const ClientsPage = lazy(() => import('./pages/customer/ClientsPage'));
const PartsPage = lazy(() => import('./pages/customer/PartsPage'));
const MyFinancePage = lazy(() => import('./pages/customer/MyFinancePage'));
const PartConfigurationPage = lazy(() => import('./pages/customer/PartConfigurationPage'));
const CheckoutPage = lazy(() => import('./pages/customer/CheckoutPage'));
const CustomerQuotePage = lazy(() => import('./pages/customer/CustomerQuotePage'));

// Partner Portal Pages
const PartnerJobBoard = lazy(() => import('./pages/partner/PartnerJobBoard'));
const PartnerFinancePage = lazy(() => import('./pages/partner/PartnerFinancePage'));
const PartnerOrderDetailPage = lazy(() => import('./pages/partner/PartnerOrderDetailPage'));
const PartnerOrdersPage = lazy(() => import('./pages/partner/PartnerOrdersPage'));

// Multi-Tenant Admin Pages
const TenantsListPage = lazy(() => import('./pages/dashboard/tenants/TenantsListPage'));
const TenantEditPage = lazy(() => import('./pages/dashboard/tenants/TenantEditPage'));

// While the code of a page loads: the text of the server on the first page, a spinner on the next ones
const PageLoader = () => (
  <PagePlaceholder>
    <div className="flex items-center justify-center min-h-screen">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brand-primary"></div>
    </div>
  </PagePlaceholder>
);

const queryClient = new QueryClient();

// Component to conditionally render Navbar (hide when tenant has custom page)
function ConditionalNavbar() {
  const { tenant, isTenantSubdomain, isCustomDomain } = useTenantCtx();
  const location = useLocation();
  if ((isTenantSubdomain || isCustomDomain) && hasCustomPage(tenant?.slug)) {
    return null;
  }
  // The admin dashboard has its own shell; the public header is not drawn above it (rebuild Phase 3).
  if (location.pathname.startsWith('/dashboard')) {
    return null;
  }
  // The customer portal draws its own single navigation bar (rebuild Phase 5, CustomerPortalLayout).
  if (location.pathname === '/customer' || location.pathname.startsWith('/customer/')) {
    return null;
  }
  return <SiteHeader />;
}

// Component to conditionally render Footer (exclude dashboard routes + custom tenant pages)
function ConditionalFooter() {
  const location = useLocation();
  const path = location.pathname;
  const { tenant, isTenantSubdomain, isCustomDomain } = useTenantCtx();

  // Don't show footer when tenant has a custom page (it ships its own footer)
  if ((isTenantSubdomain || isCustomDomain) && hasCustomPage(tenant?.slug)) {
    return null;
  }

  // Don't show footer on dashboard routes
  const isDashboardRoute = path.startsWith('/dashboard') ||
                          path.startsWith('/orders') ||
                          path.startsWith('/customers') ||
                          path.startsWith('/partners') ||
                          path.startsWith('/calendar') ||
                          path.startsWith('/products') ||
                          path.startsWith('/rfq') ||
                          path.startsWith('/customer') ||
                          path.startsWith('/partner') ||
                          path.startsWith('/dashboard/inventory');

  if (isDashboardRoute) {
    return null;
  }

  return <SiteFooter />;
}

// Component to handle Google Analytics tracking
function AppContent() {
  usePageTracking(); // This hook must be used inside BrowserRouter
  
  return (
    <>
      <ScrollToTop />
      <SEORedirects />
      <TenantProvider>
      <LanguageProvider>
        <AuthProvider>
            <ConditionalNavbar />
            <Suspense fallback={<PageLoader />}>
              <Routes>
                {/* Root redirect - will be handled by LanguageProvider */}
                <Route path="/" element={<Index />} />
                
                {/* Language-specific routes */}
                <Route path="/:lang" element={<Index />} />
                
                {/* Blog routes - support both English and translated blog slugs */}
                {/* English blog */}
                <Route path="/:lang/blog" element={<BlogIndex />} />
                <Route path="/:lang/blog/category/:category" element={<BlogCategory />} />
                <Route path="/:lang/blog/:slug" element={<BlogPost />} />
                {/* Swedish/Norwegian blog (blogg) */}
                <Route path="/:lang/blogg" element={<BlogIndex />} />
                <Route path="/:lang/blogg/category/:category" element={<BlogCategory />} />
                <Route path="/:lang/blogg/:slug" element={<BlogPost />} />
                {/* Finnish blog (blogi) */}
                <Route path="/:lang/blogi" element={<BlogIndex />} />
                <Route path="/:lang/blogi/category/:category" element={<BlogCategory />} />
                <Route path="/:lang/blogi/:slug" element={<BlogPost />} />
                
                {/* Static routes - support both English and translated slugs */}
                <Route path="/:lang/login" element={<Login />} />
                
                {/* Quote routes */}
                <Route path="/:lang/quote" element={<Quote />} />
                <Route path="/:lang/quote/success" element={<QuoteSuccess />} />
                <Route path="/:lang/quote-request" element={<QuoteRequestForm />} />
                
                {/* Explicit /en routes — DB-backed ContentPage-style components.
                    Declared before /:lang/ so React Router matches them first. */}
                {/* Material pages: same segment and slugs in every language. The pages show the 404 page for a
                    language without a complete text file (middleware/data/materialLanguages.ts). */}
                <Route path="/:lang/materials" element={<MaterialsIndex />} />
                <Route path="/:lang/materials/:slug" element={<MaterialPage />} />
                {/* Calculators (roadmap WP 7.6): the 404 page while a tool is not live. */}
                <Route path="/:lang/tools" element={<ToolsIndex />} />
                {/* ToolPage hands the addresses of the free drawing check and of the bend data on (roadmap WP 10.1, 10.5). */}
                <Route path="/:lang/tools/:slug" element={<ToolPage />} />
                <Route path="/en/industries" element={<IndustriesPageDB />} />
                <Route path="/en/our-work" element={<OurWorkPageDB />} />
                <Route path="/en/about" element={<AboutPageDB />} />
                <Route path="/en/contact" element={<ContactPageDB />} />
                <Route path="/en/contact/success" element={<ContactSuccess />} />
                <Route path="/en/education" element={<EducationPageDB />} />
                <Route path="/en/legal-notice" element={<LegalNoticePageDB />} />
                <Route path="/en/privacy-policy" element={<PrivacyPolicyPageDB />} />

                {/* /:lang/ routes — point at the DB-backed components for all 14
                    languages. content_pages is now seeded in every language, so
                    the legacy i18n-driven <About /> / <Contact /> / ... stubs
                    would render the old static template and mask the DB copy. */}
                <Route path="/:lang/services" element={<Services />} />
                <Route path="/:lang/industries" element={<IndustriesPageDB />} />
                <Route path="/:lang/our-work" element={<OurWorkPageDB />} />
                <Route path="/:lang/about" element={<AboutPageDB />} />
                <Route path="/:lang/contact" element={<ContactPageDB />} />
                <Route path="/:lang/contact/success" element={<ContactSuccess />} />
                <Route path="/:lang/education" element={<EducationPageDB />} />
                <Route path="/:lang/legal-notice" element={<LegalNoticePageDB />} />
                <Route path="/:lang/privacy-policy" element={<PrivacyPolicyPageDB />} />
                <Route path="/:lang/cookie-policy" element={<CookiePolicy />} />
                <Route path="/:lang/terms" element={<TermsPage />} />
                
                <Route path="/:lang/services/surface-finishes" element={<ServicePage slug="surface-finishes" />} />
                <Route path="/:lang/services/sheet-metal" element={<ServicePage slug="sheet-metal" />} />
                <Route path="/:lang/services/cnc-machining" element={<ServicePage slug="cnc-machining" />} />
                <Route path="/:lang/services/3d-printing" element={<ServicePage slug="3d-printing" />} />
                <Route path="/:lang/services/injection-molding" element={<ServicePage slug="injection-molding" />} />
                <Route path="/:lang/services/rapid-prototyping" element={<ServicePage slug="rapid-prototyping" />} />
                
                {/* Catch-all routes for translated URLs - placed AFTER specific English routes */}
                {/* These will match translated slugs like /de/dienstleistungen and reverse-translate them */}
                {/* Service sub-pages, /{lang}/<services>/<parent>/<sub> in every language (SEO work order Phase 6.2): the
                    page resolves the path through middleware/slugs.ts and shows the 404 page for anything else. */}
                <Route path="/:lang/:slug/:subslug/:subsub" element={<ServiceSubPage />} />
                <Route path="/:lang/:slug/:subslug" element={<TranslatedRouteMatcher />} />
                <Route path="/:lang/:slug" element={<TranslatedRouteMatcher />} />

                {/* Legacy routes (without language prefix) - for backward compatibility */}
                <Route path="/login" element={<Login />} />
                {/* Password recovery target of AuthContext.resetPassword (redirectTo); no language prefix, not indexed */}
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/quote" element={<Quote />} />
                <Route path="/quote/success" element={<QuoteSuccess />} />
                <Route path="/quote-request" element={<QuoteRequestForm />} />
                <Route path="/services" element={<Services />} />
                <Route path="/industries" element={<IndustriesPageDB />} />
                <Route path="/our-work" element={<OurWorkPageDB />} />
                <Route path="/about" element={<AboutPageDB />} />
                <Route path="/contact" element={<ContactPageDB />} />
                <Route path="/contact/success" element={<ContactSuccess />} />
                <Route path="/education" element={<EducationPageDB />} />
                <Route path="/legal-notice" element={<LegalNoticePageDB />} />
                <Route path="/privacy-policy" element={<PrivacyPolicyPageDB />} />
                
                <Route path="/services/surface-finishes" element={<ServicePage slug="surface-finishes" />} />
                <Route path="/services/sheet-metal" element={<ServicePage slug="sheet-metal" />} />
                <Route path="/services/cnc-machining" element={<ServicePage slug="cnc-machining" />} />
                <Route path="/services/3d-printing" element={<ServicePage slug="3d-printing" />} />
                <Route path="/services/injection-molding" element={<ServicePage slug="injection-molding" />} />
                <Route path="/services/rapid-prototyping" element={<ServicePage slug="rapid-prototyping" />} />

                {/* Customer Portal routes */}
                <Route path="/customer/dashboard" element={<CustomerPortalLayout><CustomerDashboard /></CustomerPortalLayout>} />
                <Route path="/customer/projects" element={<CustomerPortalLayout><MyProjectsPage /></CustomerPortalLayout>} />
                <Route path="/customer/quotes/:id" element={<CustomerPortalLayout><QuoteDetailPage /></CustomerPortalLayout>} />
                <Route path="/customer/quotes/:quoteId/parts/:partIndex" element={<CustomerPortalLayout><PartConfigurationPage /></CustomerPortalLayout>} />

                {/* Roadmap WP 8.1: unknown addresses while portal.customer_area is off (AreaPage) */}
                <Route path="/customer/orders/:id" element={<AreaPage><OrderPage /></AreaPage>} />
                <Route path="/customer/parts" element={<AreaPage><PartsPage /></AreaPage>} />
                <Route path="/customer/clients" element={<AreaPage flag="portal.design_office"><ClientsPage /></AreaPage>} />
                <Route path="/customer/finance" element={<CustomerPortalLayout><MyFinancePage /></CustomerPortalLayout>} />
                <Route path="/customer/quote" element={<CustomerPortalLayout><CustomerQuotePage /></CustomerPortalLayout>} />
                <Route path="/customer/order" element={<CustomerPortalLayout><CustomerQuotePage /></CustomerPortalLayout>} />
                <Route path="/customer/checkout/:id" element={<CustomerPortalLayout><CheckoutPage /></CustomerPortalLayout>} />

                {/* Partner Portal routes */}
                <Route path="/partner/jobs" element={<PartnerPortalLayout><PartnerJobBoard /></PartnerPortalLayout>} />
                <Route path="/partner/orders" element={<PartnerPortalLayout><PartnerOrdersPage /></PartnerPortalLayout>} />
                <Route path="/partner/orders/:id" element={<PartnerPortalLayout><PartnerOrderDetailPage /></PartnerPortalLayout>} />
                <Route path="/partner/finance" element={<PartnerPortalLayout><PartnerFinancePage /></PartnerPortalLayout>} />

                {/* Old admin URLs: redirected to their /dashboard/* path, deep links kept (rebuild Phase 6). */}
                {LEGACY_DASHBOARD_ROUTES.map((path) => (
                  <Route key={path} path={path} element={<LegacyDashboardRedirect />} />
                ))}

                {/* Dashboard: one shell for every /dashboard/* route (language-agnostic). */}
                <Route element={<DashboardShell />}>
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/dashboard/requests" element={<RfqManagement section="requests" />} />
                  <Route path="/dashboard/requests/:id" element={<RfqDetails />} />
                  <Route path="/dashboard/orders" element={<RfqManagement section="orders" />} />
                  <Route path="/dashboard/orders/:id" element={<OrderDetailsPage />} />
                  <Route path="/dashboard/customers" element={<CustomersPage />} />
                  <Route path="/dashboard/customers/design-offices" element={<DesignOfficeReviewPage />} />
                  <Route path="/dashboard/suppliers" element={<PartnerManagement />} />
                  <Route path="/dashboard/suppliers/enquiries" element={<SupplierEnquiriesPage />} />
                  <Route path="/dashboard/analytics" element={<AnalyticsPage />} />
                  <Route path="/dashboard/blog" element={<BlogList />} />
                  <Route path="/dashboard/blog/new" element={<BlogEditor />} />
                  <Route path="/dashboard/blog/edit/:id" element={<BlogEditor />} />
                  <Route path="/dashboard/auto-blog" element={<AutoBlogDashboard />} />
                  <Route path="/dashboard/email-marketing" element={<EmailMarketing />} />
                  <Route path="/dashboard/email-marketing/*" element={<EmailMarketing />} />
                  <Route path="/dashboard/settings" element={<SettingsPage />} />
                  <Route path="/dashboard/design" element={<DesignSystemPage />} />
                  <Route path="/dashboard/leads" element={<LeadMonitorPage />} />
                  <Route path="/dashboard/seo" element={<SeoConsolePage />} />
                  <Route path="/dashboard/company-scanner" element={<CompanyScannerPage />} />
                  <Route path="/dashboard/tenders" element={<TenderMonitorPage />} />
                  <Route path="/dashboard/radar" element={<RadarPage />} />
                  <Route path="/dashboard/funded-startups" element={<FundedStartupsPage />} />
                  <Route path="/dashboard/xometry" element={<XometryQueuePage />} />
                  <Route path="/dashboard/rfq-inbox" element={<RfqInboxPage />} />
                  <Route path="/dashboard/approvals" element={<ApprovalsPage />} />

                  {/* Materials and pricing: material catalog and inventory, one menu entry with tabs */}
                  <Route path="/dashboard/materials" element={<MaterialCatalogPage />} />
                  <Route path="/dashboard/materials/admin" element={<MaterialAdminPage />} />
                  <Route path="/dashboard/materials/:categorySlug" element={<MaterialCatalogPage />} />
                  <Route path="/dashboard/inventory" element={<InventoryDashboard />} />
                  <Route path="/dashboard/inventory/receive" element={<StockReceive />} />
                  <Route path="/dashboard/inventory/sessions" element={<NestingSessionManager />} />
                  <Route path="/dashboard/inventory/scan" element={<QRScanner />} />
                  <Route path="/dashboard/inventory/scan/:qrCode" element={<QRScanner />} />
                  <Route path="/dashboard/inventory/alerts" element={<InventoryAlerts />} />
                  <Route path="/dashboard/inventory/settings" element={<InventorySettingsPage />} />

                  {/* Multi-Tenant Management */}
                  <Route path="/dashboard/tenants" element={<TenantsListPage />} />
                  <Route path="/dashboard/tenants/:id" element={<TenantEditPage />} />
                </Route>

                <Route path="/cookie-policy" element={<CookiePolicy />} />
                {/* Legacy impressum route without language prefix - for backward compatibility */}
                <Route path="/impressum" element={<ImpressumPage />} />
                {/* Translated impressum routes are handled by TranslatedRouteMatcher above */}
              </Routes>
            </Suspense>
          <ToastHost />
          <CookieConsentBanner />
          <QuotePopupSlot />
          <ChatLauncherSlot />
          <ConditionalFooter />
        </AuthProvider>
      </LanguageProvider>
      </TenantProvider>
    </>
  );
}

function App() {
  console.log('App rendered');
  
  // Suppress harmless postMessage errors from embedded iframes (YouTube, Google Maps, etc.)
  // These errors occur when iframes try to communicate but origin checks fail
  React.useEffect(() => {
    // Override console.error to filter out postMessage origin mismatch errors
    const originalError = console.error;
    console.error = (...args: any[]) => {
      const message = args[0]?.toString() || '';
      // Suppress postMessage origin mismatch errors from embedded content
      if (message.includes('postMessage') && 
          (message.includes('google.com') || 
           message.includes('youtube.com') ||
           message.includes('DOMWindow'))) {
        // Suppress this harmless error - it's from third-party iframes
        return;
      }
      // Log all other errors normally
      originalError.apply(console, args);
    };

    return () => {
      console.error = originalError;
    };
  }, []);

  return (
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AppContent />
        </BrowserRouter>
      </QueryClientProvider>
    </HelmetProvider>
  );
}

export default App;
