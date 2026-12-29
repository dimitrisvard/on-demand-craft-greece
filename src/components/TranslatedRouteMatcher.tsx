/**
 * TranslatedRouteMatcher Component
 * Single catch-all handler that reverse-translates URLs and renders the correct component
 * This allows translated URLs like /de/dienstleistungen to work
 */

import React, { useEffect, useState } from 'react';
import { useParams, useLocation, useNavigate, Navigate } from 'react-router-dom';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/contexts/LanguageContext';
import NotFound from '../pages/NotFound';
import { isDesignOfficesSlug } from '../../middleware/design-offices/slugs';
import { isReplacementSlug } from '../../middleware/replacement-parts/slugs';
import { renamedServiceRedirectTarget } from '../../middleware/slugs';
import { isSupplierFormSlug } from '../../middleware/supplier-form/slugs';
import type { Lang } from '../../middleware/types';
import PagePlaceholder from '@/components/PagePlaceholder';

// Lazy load page components (code-splitting)
const Services = lazy(() => import('../pages/Services'));
const Quote = lazy(() => import('../pages/Quote'));
const QuoteSuccess = lazy(() => import('../pages/QuoteSuccess'));
const QuoteRequestForm = lazy(() => import('../pages/QuoteRequestForm'));
const ContactSuccess = lazy(() => import('../pages/ContactSuccess'));
const ServicePage = lazy(() => import('../pages/ServicePage'));
// "Part no longer available?" (roadmap WP 10.7): its slug comes from its own table, not from the url_slug_* texts.
const ReplacementPartsPage = lazy(() => import('../pages/ReplacementPartsPage'));
// For design offices (roadmap WP 10.8): the same.
const DesignOfficesPage = lazy(() => import('../pages/DesignOfficesPage'));
// DB-backed content pages. Reused across all 14 languages because
// content_pages is seeded in every language; useContentPage keys off
// i18n.language so the same component renders the correct localized row.
const IndustriesPageDB = lazy(() => import('../pages/content/IndustriesPage'));
const OurWorkPageDB = lazy(() => import('../pages/content/OurWorkPage'));
const AboutPageDB = lazy(() => import('../pages/content/AboutPage'));
const ContactPageDB = lazy(() => import('../pages/content/ContactPage'));
const EducationPageDB = lazy(() => import('../pages/content/EducationPage'));
const LegalNoticePageDB = lazy(() => import('../pages/content/LegalNoticePage'));
const PrivacyPolicyPageDB = lazy(() => import('../pages/content/PrivacyPolicyPage'));

const SupplierFormPage = lazy(() => import('../pages/SupplierFormPage'));

// Wrapper components that lock in the service slug at the route level.
const SurfaceFinishesRoute = () => <ServicePage slug="surface-finishes" />;
const SheetMetalRoute = () => <ServicePage slug="sheet-metal" />;
const CncMachiningRoute = () => <ServicePage slug="cnc-machining" />;
const ThreeDPrintingRoute = () => <ServicePage slug="3d-printing" />;
const InjectionMoldingRoute = () => <ServicePage slug="injection-molding" />;
const RapidPrototypingRoute = () => <ServicePage slug="rapid-prototyping" />;

// Route mapping: English path -> Component. Non-English URLs reverse-translate
// into one of these keys before dispatching. content_pages now has rows in
// every language, so every localized content URL resolves to the DB-backed
// component — the legacy i18n-driven <About /> / <Contact /> / <Industries />
// / <OurWork /> / <Education /> stubs would render the static template and
// mask the localized DB copy.
const ROUTE_MAP: Record<string, React.ComponentType<any>> = {
  '/services': Services,
  '/industries': IndustriesPageDB,
  '/our-work': OurWorkPageDB,
  '/about': AboutPageDB,
  '/contact': ContactPageDB,
  '/education': EducationPageDB,
  '/quote': Quote,
  '/quote/success': QuoteSuccess,
  '/quote-request': QuoteRequestForm,
  '/contact/success': ContactSuccess,
  '/services/surface-finishes': SurfaceFinishesRoute,
  '/services/sheet-metal': SheetMetalRoute,
  '/services/cnc-machining': CncMachiningRoute,
  '/services/3d-printing': ThreeDPrintingRoute,
  '/services/injection-molding': InjectionMoldingRoute,
  '/services/rapid-prototyping': RapidPrototypingRoute,
  '/legal-notice': LegalNoticePageDB,
  '/privacy-policy': PrivacyPolicyPageDB,
  // '/impressum' is handled as a legacy route in App.tsx.
};

// 301 Redirect map for old/bad slugs that need redirecting to correct URLs
// Format: { language: { oldSlug: 'full/path/to/new/slug' } }
// Note: Service pages need the /services/ prefix (translated), standalone pages don't
const OLD_SLUG_REDIRECTS: Record<string, Record<string, string>> = {
  // Swedish fixes - service pages need /tjanster/ prefix
  sv: {
    'spjutsgjutning': 'tjanster/formsprutning',  // /sv/tjanster/formsprutning
    'sprutgjutning': 'tjanster/formsprutning',
    'platarbe': 'tjanster/platbearbetning',      // /sv/tjanster/platbearbetning
  },
  // Danish fixes - service pages need /tjenester/ prefix
  da: {
    'spjutsgodsning': 'tjenester/sprojtestobning',  // /da/tjenester/sprojtestobning
    'sproejtestoebning': 'tjenester/sprojtestobning',
  },
  // Norwegian fixes - service pages need /tjenester/ prefix
  nb: {
    'spjutsgjetting': 'tjenester/sproytestoping',   // /nb/tjenester/sproytestoping
    'sproyetestoping': 'tjenester/sproytestoping',
  },
  // Polish fixes - service pages need /uslugi/ prefix
  pl: {
    'wykończenie-powierzchni': 'uslugi/wykonczenie-powierzchni',  // /pl/uslugi/wykonczenie-powierzchni
  },
};

// Blog slug redirects (old blog post slugs -> new correct slugs)
const OLD_BLOG_SLUG_REDIRECTS: Record<string, Record<string, string>> = {
  // Dutch fix
  nl: {
    'knoedelen-ontwerpen-voor-diamant-vs-rechte-patronen': 'kartelen-ontwerpen-voor-diamant-vs-rechte-patronen',
  },
  // Swedish fix
  sv: {
    'krapplingsoperationer-design-for-diamant-vs-raka-monster': 'lattring-operationer-design-for-diamant-vs-raka-monster',
  },
  // Italian fix
  it: {
    'minimizzare-chiacchiericcio-fresatura-cavita-profonde': 'minimizzare-vibrazioni-fresatura-cavita-profonde',
  },
};

interface TranslatedRouteMatcherProps {
  slug?: string; // For single-level routes like /:lang/:slug
  subslug?: string; // For two-level routes like /:lang/:slug/:subslug
}

const TranslatedRouteMatcher: React.FC<TranslatedRouteMatcherProps> = ({ slug, subslug }) => {
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { i18n } = useTranslation();
  const { getEnglishPath } = useLanguage();
  const [redirectTo, setRedirectTo] = useState<string | null>(null);
  
  const lang = params.lang || i18n.language || 'en';
  const currentSlug = params.slug || slug;
  const currentSubSlug = params.subslug || subslug;
  const currentPath = location.pathname;

  // Check for old slug redirects FIRST
  useEffect(() => {
    // Check if this is an old service page slug that needs redirecting
    if (currentSlug && OLD_SLUG_REDIRECTS[lang]?.[currentSlug]) {
      const newPathSegment = OLD_SLUG_REDIRECTS[lang][currentSlug];
      const newPath = `/${lang}/${newPathSegment}`;
      console.log(`[301 Redirect] Old slug: ${currentPath} -> ${newPath}`);
      setRedirectTo(newPath);
      return;
    }
    
    // Check if this is a blog path with an old article slug
    if (currentSlug && (currentSlug === 'blog' || currentSlug === 'blogg' || currentSlug === 'blogi') && currentSubSlug) {
      if (OLD_BLOG_SLUG_REDIRECTS[lang]?.[currentSubSlug]) {
        const newArticleSlug = OLD_BLOG_SLUG_REDIRECTS[lang][currentSubSlug];
        const newPath = `/${lang}/${currentSlug}/${newArticleSlug}`;
        console.log(`[301 Redirect] Old blog slug: ${currentPath} -> ${newPath}`);
        setRedirectTo(newPath);
        return;
      }
    }
    
    // Also check URL-decoded version for special characters
    try {
      const decodedSlug = currentSlug ? decodeURIComponent(currentSlug) : '';
      if (decodedSlug !== currentSlug && OLD_SLUG_REDIRECTS[lang]?.[decodedSlug]) {
        const newPathSegment = OLD_SLUG_REDIRECTS[lang][decodedSlug];
        const newPath = `/${lang}/${newPathSegment}`;
        console.log(`[301 Redirect] Old encoded slug: ${currentPath} -> ${newPath}`);
        setRedirectTo(newPath);
        return;
      }
    } catch {
      // Invalid encoding, continue
    }
  }, [lang, currentSlug, currentSubSlug, currentPath]);

  // If we have a redirect, perform it
  if (redirectTo) {
    return <Navigate to={redirectTo} replace />;
  }

  // Renamed service addresses (/pl/uslugi/obrobka-bluzy, /hu/szolgaltatasok/frccsnyomas): the same target as the
  // Worker's 301 (middleware/slugs.ts), query string and hash kept (step fix-slugs).
  const renamedTarget = renamedServiceRedirectTarget(currentPath);
  if (renamedTarget) {
    return <Navigate to={renamedTarget + location.search + location.hash} replace />;
  }
  
  if (currentSlug && !currentSubSlug && isReplacementSlug(lang, currentSlug)) {
    return <Suspense fallback={<PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>}><ReplacementPartsPage lang={lang as Lang} /></Suspense>;
  }
  if (currentSlug && !currentSubSlug && isDesignOfficesSlug(lang, currentSlug)) {
    return <Suspense fallback={<PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>}><DesignOfficesPage lang={lang as Lang} /></Suspense>;
  }

  // Supplier enquiry form (roadmap WP 9.5): its slugs come from a table of their own; the page is the 404 while it is off.
  if (currentSlug && !currentSubSlug && isSupplierFormSlug(lang, currentSlug)) {
    return (
      <Suspense fallback={<PagePlaceholder><div className="min-h-screen" aria-busy="true" /></PagePlaceholder>}>
        <SupplierFormPage lang={lang as Lang} />
      </Suspense>
    );
  }

  // Build the current path segment from params
  let pathSegment = '';
  if (currentSubSlug && currentSlug) {
    // Two-level route: /:lang/:slug/:subslug
    pathSegment = `/${currentSlug}/${currentSubSlug}`;
  } else if (currentSlug) {
    // Single-level route: /:lang/:slug
    pathSegment = `/${currentSlug}`;
  }
  
  // If English, check if pathSegment directly matches any route
  if (lang === 'en') {
    const Component = ROUTE_MAP[pathSegment];
    if (Component) {
      return (
        <Suspense fallback={<PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>}>
          <Component />
        </Suspense>
      );
    }
    // No match - show 404 (this shouldn't happen if routes are ordered correctly)
    return <NotFound />;
  }
  
  // For non-English, reverse translate the current path to English
  // location.pathname is percent-encoded on a direct load ("/fi/palvelut/cnc-ty%C3%B6st%C3%B6"); the slug
  // tables hold the decoded form, so decode before translating back (review fix p4-services).
  let decodedPath = currentPath;
  try { decodedPath = decodeURI(currentPath); } catch { /* keep the raw path on invalid encoding */ }
  const englishPath = getEnglishPath(decodedPath, lang);
  
  // Check if reverse-translated path matches any known route
  const Component = ROUTE_MAP[englishPath];
  if (Component) {
    return (
      <Suspense fallback={<PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>}>
        <Component />
      </Suspense>
    );
  }
  
  // No match found - show 404 page
  return <NotFound />;
};

export default TranslatedRouteMatcher;
