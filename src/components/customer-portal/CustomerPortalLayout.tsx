// Customer portal frame (rebuild Phase 5, mockups PortalProjects / PortalQuote): one navigation bar with the logo,
// the portal sections, "New quote" and the account, then the page on the desk ground and a slim footer. The public
// site header is not drawn above it (App.tsx ConditionalNavbar). "Finance" shows only when an invoice exists for the
// customer: there is no invoice store yet, so it stays hidden (the /customer/finance URL still answers). "Parts" (roadmap WP 8.1)
// shows while portal.customer_area is on, "Clients" (WP 10.8) only to an approved design office.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, Navigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { LifeBuoy, LogOut, Plus } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useTenant } from '@/contexts/TenantContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { CONTACT } from '@/design/facts';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { isLanguageGuessed, LANGUAGES } from '@/i18n';
import { supabase } from '@/integrations/supabase/client';
import { useSiteFlag } from '@/lib/siteFlags';
import { getMyCustomerIds } from '@/utils/myCustomer';
import { useIsOffice } from './officeApi';
import { requestLanguage } from './portalQuote';

const LOGO = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png';
const LOGO_WEBP = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e-344.webp';

interface CustomerPortalLayoutProps {
  children: ReactNode;
  /** Kept for older callers; the pages draw their own heading and breadcrumbs. */
  breadcrumbs?: { label: string; href?: string }[];
  title?: string;
  /** Where somebody who is not signed in goes. */
  signInPath?: string;
}

interface PortalNavItem { to: string; key: string; label: string; match: (path: string, search: string) => boolean }

/** No invoice store exists yet, so no customer has an invoice: Finance stays out of the bar. */
export const PORTAL_HAS_INVOICES = false;

const NAV: readonly PortalNavItem[] = [
  { to: '/customer/dashboard', key: 'mh_portal_nav_overview', label: 'Overview', match: (p) => p === '/customer/dashboard' },
  {
    to: '/customer/projects',
    key: 'mh_portal_nav_projects',
    label: 'Projects',
    match: (p, s) => (p === '/customer/projects' && !s.includes('tab=orders')) || p.startsWith('/customer/quotes/'),
  },
  { to: '/customer/projects?tab=orders', key: 'mh_portal_nav_orders', label: 'Orders', match: (p, s) => (p === '/customer/projects' && s.includes('tab=orders')) || p.startsWith('/customer/orders/') },
];
const PARTS: PortalNavItem = { to: '/customer/parts', key: 'mh_area_nav_parts', label: 'Parts', match: (p) => p === '/customer/parts' };
const CLIENTS: PortalNavItem = { to: '/customer/clients', key: 'mh_office_nav', label: 'Clients', match: (p) => p === '/customer/clients' };
const FINANCE: PortalNavItem = { to: '/customer/finance', key: 'mh_portal_nav_finance', label: 'Finance', match: (p) => p === '/customer/finance' };

function initialsOf(name: string): string {
  const parts = name.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

function AccountMenu() {
  const { t } = useTranslation();
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname, location.search]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    const onClick = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, [open]);
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const name = [meta.first_name, meta.last_name].filter((v) => typeof v === 'string' && v).join(' ') || user?.email || '';
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        className="w-11 h-11 rounded-full bg-mh-slate border-2 border-white ring-1 ring-mh-rule text-[14px] font-bold text-white cursor-pointer transition-shadow duration-150 hover:ring-mh-teal"
        aria-expanded={open}
        aria-controls="mh-portal-account"
        aria-label={t('mh_portal_account', 'Your account')}
        onClick={() => setOpen(!open)}
      >
        <span aria-hidden="true">{initialsOf(name)}</span>
      </button>
      {open && (
        <div id="mh-portal-account" className="absolute right-0 top-full mt-2 w-[260px] rounded-[10px] bg-white border border-mh-rule p-4 z-50 shadow-[0_18px_40px_-12px_rgba(15,23,42,0.28)]">
          {name && <p className="m-0 font-semibold [overflow-wrap:anywhere]">{name}</p>}
          {user?.email && name !== user.email && <p className="m-0 mh-small mh-muted [overflow-wrap:anywhere]">{user.email}</p>}
          <button type="button" onClick={signOut} className="mt-3 inline-flex w-full items-center gap-2 min-h-[44px] rounded-[8px] border border-mh-rule-strong bg-white px-3 cursor-pointer text-mh-graphite font-bold transition-colors duration-150 hover:border-mh-graphite">
            <LogOut className="w-4 h-4" aria-hidden="true" />
            {t('mh_nav_sign_out', 'Sign out')}
          </button>
        </div>
      )}
    </div>
  );
}

function PortalHeader() {
  const { t } = useTranslation();
  const { tenant } = useTenant();
  const { getLocalizedPath } = useLanguage();
  const location = useLocation();
  const area = useSiteFlag('portal.customer_area').on;
  const office = useIsOffice();
  const items = [...NAV, ...(area ? [PARTS] : []), ...(office ? [CLIENTS] : []), ...(PORTAL_HAS_INVOICES ? [FINANCE] : [])];
  // Five links leave no room for "New quote" beside them on a tablet: then the second row stays up to 1280px.
  const long = items.length > 4;
  const link = (item: PortalNavItem, extra = '') => {
    const active = item.match(location.pathname, location.search);
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end
        aria-current={active ? 'page' : undefined}
        className={() => `inline-flex items-center min-h-[44px] px-3.5 rounded-[8px] font-semibold text-[15px] no-underline whitespace-nowrap transition-colors duration-150 ${active ? 'bg-mh-tint text-mh-teal font-bold' : 'text-mh-slate hover:bg-mh-desk hover:text-mh-graphite'} ${extra}`}
      >
        {t(item.key, item.label)}
      </NavLink>
    );
  };
  return (
    <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-mh-rule">
      <div className="mh-wrap flex items-center justify-between gap-4 min-h-[68px]">
        <div className="flex items-center gap-4 lg:gap-8 min-w-0 self-stretch">
          {/* On a phone the logo gives way to a long word on "New quote" (French) instead of lying under it, as in the public header. */}
          <Link to={getLocalizedPath('/')} className="max-sm:min-w-0 sm:shrink-0 self-center" aria-label={tenant?.name || 'Microns Hub'}>
            {tenant?.logoUrl ? (
              <img src={tenant.logoUrl} alt="" width={150} height={35} className="h-[35px] w-auto max-sm:max-w-full max-sm:object-contain max-sm:object-left" />
            ) : (
              <picture>
                <source type="image/webp" srcSet={LOGO_WEBP} />
                <img src={LOGO} alt="" width={150} height={35} className="h-[35px] w-auto max-sm:max-w-full max-sm:object-contain max-sm:object-left" />
              </picture>
            )}
          </Link>
          <nav aria-label={t('mh_portal_nav_label', 'Customer portal')} className={`hidden ${long ? 'xl:flex' : 'md:flex'} items-center gap-1`}>
            {items.map((i) => link(i))}
          </nav>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {/* The site's own language switcher; from 1024px in the bar, always in the portal footer. */}
          <div className="hidden lg:block"><LanguageSwitcher /></div>
          <Link to="/customer/quote" className="mh-btn mh-btn-action mh-btn-sm">
            <Plus className="w-4 h-4" aria-hidden="true" />
            {t('mh_portal_new_quote', 'New quote')}
          </Link>
          <AccountMenu />
        </div>
      </div>
      {/* Below 768px (1280px with five links) the same links sit in a second row of the one bar. */}
      <nav aria-label={t('mh_portal_nav_label', 'Customer portal')} className={`${long ? 'xl:hidden' : 'md:hidden'} border-t border-mh-rule overflow-x-auto`}>
        <div className="mh-wrap flex items-center gap-1 py-1.5">{items.map((i) => link(i))}</div>
      </nav>
    </header>
  );
}

function PortalFooter() {
  const { t } = useTranslation();
  const { getLocalizedPath } = useLanguage();
  return (
    <footer className="bg-white border-t border-mh-rule">
      <div className="mh-wrap flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-5 mh-small text-mh-muted">
        <span>&copy; {new Date().getFullYear()} Microns Hub</span>
        <ul className="flex flex-wrap gap-x-5 list-none m-0 p-0">
          <li><Link to={getLocalizedPath('/legal-notice')} className="mh-link">{t('mh_portal_footer_legal', 'Legal notice')}</Link></li>
          <li><Link to={getLocalizedPath('/privacy-policy')} className="mh-link">{t('mh_portal_footer_privacy', 'Privacy policy')}</Link></li>
          <li><Link to={getLocalizedPath('/contact')} className="mh-link">{t('mh_portal_footer_contact', 'Contact')}</Link></li>
        </ul>
        <LanguageSwitcher />
      </div>
    </footer>
  );
}

/** "Need help" band at the foot of portal pages; the contact details are the confirmed ones (FACTS rule 8). */
export function PortalHelp() {
  const { t } = useTranslation();
  return (
    <section className="bg-white border border-mh-rule rounded-[10px] p-5 md:p-6 flex flex-wrap items-center justify-between gap-4 mt-8" aria-labelledby="mh-portal-help">
      <div className="flex items-start gap-4 min-w-0">
        <span aria-hidden="true" className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[10px] bg-mh-tint text-mh-teal"><LifeBuoy className="h-5 w-5" /></span>
        <div className="min-w-0">
        <h2 id="mh-portal-help" className="m-0 font-bold text-[17px] text-mh-graphite">{t('mh_portal_help_title', 'Need help with a project?')}</h2>
        <p className="m-0 mt-1 mh-small mh-muted">
          {t('mh_portal_help_body', 'Write or call us:')}{' '}
          <a href={`mailto:${CONTACT.email}`} className="mh-link">{CONTACT.email}</a>,{' '}
          <a href={CONTACT.phoneHref} className="mh-link whitespace-nowrap">{CONTACT.phoneDisplay}</a>
        </p>
        </div>
      </div>
      <Link to="/customer/quote" className="mh-btn mh-btn-outline mh-btn-sm">
        <Plus className="w-4 h-4" aria-hidden="true" />
        {t('mh_portal_start_quote', 'Start a new quote')}
      </Link>
    </section>
  );
}

/**
 * The portal has no /{lang} address: the language is the visitor's saved choice (set on any /{lang} page and by the
 * switcher). Only when this browser has none (English was a guess) the language saved with the customer's newest
 * request is used, once.
 */
function useRequestLanguageFallback(userId: string | undefined) {
  const { setLanguage, currentLanguage } = useLanguage();
  const done = useRef(false);
  useEffect(() => {
    if (!userId || done.current || !isLanguageGuessed()) return;
    done.current = true;
    (async () => {
      try {
        const customerIds = await getMyCustomerIds();
        if (customerIds.length === 0) return;
        const { data } = await supabase.from('rfqs').select('parts_details, created_at').in('customer_id', customerIds)
          .order('created_at', { ascending: false }).limit(5);
        const lang = requestLanguage(data ?? [], LANGUAGES);
        if (lang && lang !== currentLanguage && isLanguageGuessed()) setLanguage(lang);
      } catch { /* the portal stays in the current language */ }
    })();
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
}

const CustomerPortalLayout = ({ children, signInPath = '/login' }: CustomerPortalLayoutProps) => {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  useRequestLanguageFallback(user?.id);

  if (loading) {
    return (
      <div className="mh flex items-center justify-center min-h-screen" role="status">
        <span className="mh-muted">{t('mh_portal_loading', 'Loading')}</span>
      </div>
    );
  }
  if (!user) return <Navigate to={signInPath} replace />;

  return (
    <div className="mh min-h-screen flex flex-col bg-mh-desk text-[15px]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:bg-white focus:p-3 focus:rounded-[8px]">{t('mh_skip_to_content', 'Skip to content')}</a>
      <PortalHeader />
      <main id="main" className="flex-1 w-full">
        <div className="mh-wrap py-7 md:py-9">{children}</div>
      </main>
      <PortalFooter />
    </div>
  );
};

export default CustomerPortalLayout;
