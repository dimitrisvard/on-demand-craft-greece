import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Menu, Phone, Mail, X } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTenant } from '@/contexts/TenantContext';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { WhatsappLink } from '@/components/WhatsappLink';
import { MhButton } from './Button';
import { CONTACT, phoneOf } from '../facts';
import { HeaderCall } from '@/components/call/HeaderCall';
import { callOfferOfPage } from '@/lib/callOffer';
import { SERVICES_NAV, RESOURCES_NAV, COMPANY_NAV, MATERIALS_NAV } from '../nav';
import { toolLinks } from '@/lib/tools';
import { materialsIndexPath, materialsLangFor } from '../../../middleware/data/materialSlugs';

const LOGO = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png';
const LOGO_WEBP = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e-344.webp';

type MenuId = 'capabilities' | 'resources' | 'company' | null;

/**
 * Public header: navy utility bar (phone, e-mail, language, track an order, sign in), then a sticky white
 * bar with a light blur: primary menu and a persistent blue "Get a quote" button. Below 1024px the menu is
 * a drawer. Dropdowns open on click and close on Escape, outside click and navigation.
 * Its closed state is also in the HTML of the server, for the first picture (middleware/renderers/firstHeader.ts): a change
 * here belongs there too.
 */
export function SiteHeader() {
  const { t } = useTranslation();
  const { getLocalizedPath, getEnglishPath, currentLanguage } = useLanguage();
  const { user, signOut, isAdmin, isPartner, isCustomer } = useAuth();
  const { tenant } = useTenant();
  const location = useLocation();
  const [open, setOpen] = useState<MenuId>(null);
  const [drawer, setDrawer] = useState(false);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => { setOpen(null); setDrawer(false); }, [location.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(null); setDrawer(false); } };
    const onClick = (e: MouseEvent) => { if (navRef.current && !navRef.current.contains(e.target as Node)) setOpen(null); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, []);
  useEffect(() => {
    document.body.style.overflow = drawer ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [drawer]);

  // "/services" for /en/services and for /it/servizi: the menu names its pages by their English path.
  const here = `/${getEnglishPath(location.pathname, currentLanguage).replace(/^\//, '')}`;
  const active = (p: string) => here === p || here.startsWith(`${p}/`);
  const accountPath = isAdmin() ? '/dashboard' : isPartner() ? '/partner/jobs' : isCustomer() ? '/customer/projects' : '/customer/projects';
  const phone = phoneOf(tenant?.contactPhone);
  const email = tenant?.contactEmail || CONTACT.email;
  const callOffer = callOfferOfPage();

  const menuButton = (id: Exclude<MenuId, null>, label: string, isActive: boolean) => (
    <button
      type="button"
      className={`inline-flex items-center gap-1 min-h-[44px] px-3 rounded-md font-semibold text-[15px] text-mh-slate bg-transparent border-0 cursor-pointer transition-colors duration-200 hover:bg-mh-paper hover:text-mh-graphite ${open === id ? 'bg-mh-paper !text-mh-graphite' : ''} ${isActive ? '!text-mh-teal' : ''}`}
      aria-expanded={open === id}
      aria-controls={`mh-menu-${id}`}
      onClick={() => setOpen(open === id ? null : id)}
    >
      {label}<ChevronDown className={`w-4 h-4 transition-transform ${open === id ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  );
  const topLink = (path: string, label: string) => (
    <Link to={getLocalizedPath(path)} className={`inline-flex items-center min-h-[44px] px-3 rounded-md font-semibold text-[15px] text-mh-slate no-underline transition-colors duration-200 hover:bg-mh-paper hover:text-mh-graphite ${active(path) ? '!text-mh-teal' : ''}`} aria-current={active(path) ? 'page' : undefined}>
      {label}
    </Link>
  );
  // Material pages: in the page language when it has them, else the English pages, marked as English.
  const materialsHref = materialsIndexPath(currentLanguage);
  const notEnglish = materialsLangFor(currentLanguage) !== currentLanguage;
  const materialsLabel = (
    <>
      {t(MATERIALS_NAV.key, MATERIALS_NAV.label)}
      {notEnglish && <span className="sr-only"> {t('mh_nav_in_english', '(in English)')}</span>}
    </>
  );
  // The calculators and the drawing check, only while they are live (roadmap WP 7.6, 10.1).
  const resources: ReadonlyArray<{ path: string; key: string; label: string }> = [...RESOURCES_NAV, ...toolLinks(currentLanguage)];
  const materialsActive = location.pathname === materialsHref || location.pathname.startsWith(`${materialsHref}/`);
  const panelLink = (path: string, label: string, desc?: string) => (
    <li key={path}>
      <Link to={getLocalizedPath(path)} className="block rounded-lg px-3 py-2.5 no-underline text-mh-graphite transition-colors duration-200 hover:bg-mh-paper hover:text-mh-teal">
        <span className="font-bold text-[16px] leading-snug block">{label}</span>
        {desc && <span className="mh-small mh-muted block mt-0.5">{desc}</span>}
      </Link>
    </li>
  );

  return (
    // `contents`: the wrapper adds no box, so the sticky header sticks to the page, not to this wrapper.
    <div className="mh contents">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:bg-white focus:p-3 focus:rounded-lg">{t('mh_skip_to_content', 'Skip to content')}</a>
      <div className="mh-dark relative z-[60] text-[13.5px] leading-5 text-[#CBD5E1]">
        <div className="mh-wrap flex flex-wrap items-center justify-between gap-x-6 min-h-[44px]">
          <div className="flex items-center gap-x-6">
            {/* Only while the call button is on (roadmap WP 5.2); it has the height of the link it replaces. */}
            {callOffer ? <HeaderCall offer={callOffer} /> : <a href={phone.href} className="inline-flex items-center gap-1.5 text-[#E2E8F0] no-underline min-h-[44px] hover:text-white hover:underline underline-offset-4"><Phone className="w-[15px] h-[15px]" aria-hidden="true" /><span className="mh-mono">{phone.display}</span></a>}
            <a href={`mailto:${email}`} className="hidden sm:inline-flex items-center gap-1.5 text-[#E2E8F0] no-underline min-h-[44px] hover:text-white hover:underline underline-offset-4"><Mail className="w-[15px] h-[15px]" aria-hidden="true" />{email}</a>
            {/* Nothing while its switch is off (roadmap WP 9.1). */}
            <WhatsappLink place="header" signedIn={Boolean(user)} />
          </div>
          <div className="flex items-center gap-x-5">
            <div className="hidden sm:block"><LanguageSwitcher tone="dark" /></div>
            {user ? (
              <>
                <Link to={accountPath} className="text-[#E2E8F0] no-underline min-h-[44px] inline-flex items-center hover:text-white hover:underline underline-offset-4">{isAdmin() ? t('mh_nav_dashboard', 'Dashboard') : t('mh_nav_my_account', 'My account')}</Link>
                <button type="button" onClick={signOut} className="bg-transparent border-0 p-0 cursor-pointer text-[#E2E8F0] min-h-[44px] hover:text-white hover:underline underline-offset-4">{t('mh_nav_sign_out', 'Sign out')}</button>
              </>
            ) : (
              <>
                <Link to="/customer/projects" className="hidden sm:inline-flex text-[#E2E8F0] no-underline min-h-[44px] items-center hover:text-white hover:underline underline-offset-4">{t('mh_nav_track_order', 'Track an order')}</Link>
                <Link to={getLocalizedPath('/login')} className="text-[#E2E8F0] no-underline min-h-[44px] inline-flex items-center font-semibold hover:text-white hover:underline underline-offset-4">{t('mh_nav_sign_in', 'Sign in')}</Link>
              </>
            )}
          </div>
        </div>
      </div>

      <header ref={navRef} className="mh-site-header mh sticky top-0 z-50 border-b border-mh-rule">
        {/* Blurred white ground on its own layer: a backdrop-filter on the header itself would trap the fixed drawer. */}
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-white/95 backdrop-blur-md backdrop-saturate-150" />
        <div className="mh-wrap flex items-center justify-between gap-2 sm:gap-6 min-h-[72px]">
          <div className="flex items-center gap-4 xl:gap-8 max-sm:min-w-0">
            {/* On a phone the logo gives way to a long word on the quote button (Italian) instead of lying under it. */}
            <Link to={getLocalizedPath('/')} className="max-sm:min-w-0 sm:shrink-0" aria-label={tenant?.name || 'Microns Hub'}>
              {tenant?.logoUrl ? (
                <img src={tenant.logoUrl} alt="" width={197} height={46} className="h-[34px] sm:h-[40px] w-auto max-sm:max-w-full max-sm:object-contain max-sm:object-left" />
              ) : (
                <picture>
                  <source type="image/webp" srcSet={LOGO_WEBP} />
                  {/* @ts-expect-error fetchpriority is valid HTML */}
                  <img src={LOGO} alt="" width={197} height={46} className="h-[34px] sm:h-[40px] w-auto max-sm:max-w-full max-sm:object-contain max-sm:object-left" fetchpriority="high" />
                </picture>
              )}
            </Link>
            <nav aria-label={t('mh_nav_primary', 'Main')} className="hidden lg:flex items-center gap-1">
              <div className="relative">
                {menuButton('capabilities', t('mh_nav_capabilities', 'Capabilities'), active('/services'))}
                {open === 'capabilities' && (
                  <div id="mh-menu-capabilities" className="absolute left-0 top-full mt-[15px] w-[640px] bg-white border border-mh-rule rounded-[14px] shadow-[0_18px_40px_-12px_rgba(15,23,42,0.28)] p-4 grid grid-cols-2 gap-x-2">
                    <ul className="list-none m-0 p-0">{SERVICES_NAV.slice(0, 3).map((s) => panelLink(`/services/${s.slug}`, t(s.key, s.label), t(s.descKey, s.desc)))}</ul>
                    <ul className="list-none m-0 p-0">{SERVICES_NAV.slice(3).map((s) => panelLink(`/services/${s.slug}`, t(s.key, s.label), t(s.descKey, s.desc)))}</ul>
                    <div className="col-span-2 px-3 pt-4 pb-1 mt-2 border-t border-mh-rule">
                      <Link to={getLocalizedPath('/services')} className="mh-link">{t('mh_nav_all_capabilities', 'Compare all capabilities')}</Link>
                    </div>
                  </div>
                )}
              </div>
              <Link to={materialsHref} hrefLang={notEnglish ? 'en' : undefined} className={`inline-flex items-center min-h-[44px] px-3 rounded-md font-semibold text-[15px] text-mh-slate no-underline transition-colors duration-200 hover:bg-mh-paper hover:text-mh-graphite ${materialsActive ? '!text-mh-teal' : ''}`} aria-current={materialsActive ? 'page' : undefined}>
                {materialsLabel}
              </Link>
              {topLink('/industries', t('mh_nav_industries', 'Industries'))}
              <div className="relative">
                {menuButton('resources', t('mh_nav_resources', 'Resources'), resources.some((r) => active(r.path)))}
                {open === 'resources' && (
                  <ul id="mh-menu-resources" className="absolute left-0 top-full mt-[15px] w-[260px] bg-white border border-mh-rule rounded-[14px] shadow-[0_18px_40px_-12px_rgba(15,23,42,0.28)] p-2 list-none m-0">
                    {resources.map((r) => panelLink(r.path, t(r.key, r.label) as string))}
                  </ul>
                )}
              </div>
              <div className="relative">
                {menuButton('company', t('mh_nav_company', 'Company'), COMPANY_NAV.some((r) => active(r.path)))}
                {open === 'company' && (
                  <ul id="mh-menu-company" className="absolute left-0 top-full mt-[15px] w-[260px] bg-white border border-mh-rule rounded-[14px] shadow-[0_18px_40px_-12px_rgba(15,23,42,0.28)] p-2 list-none m-0">
                    {COMPANY_NAV.map((r) => panelLink(r.path, t(r.key, r.label)))}
                  </ul>
                )}
              </div>
            </nav>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <MhButton to={getLocalizedPath("/quote")} size="sm">{t('mh_get_quote', 'Get a quote')}</MhButton>
            <button type="button" className="lg:hidden inline-flex items-center justify-center w-11 h-11 bg-white text-mh-graphite border border-mh-rule-strong rounded-[8px] cursor-pointer transition-colors duration-200 hover:border-mh-graphite" aria-expanded={drawer} aria-controls="mh-drawer" aria-label={drawer ? t('mh_nav_close', 'Close menu') : t('mh_nav_menu', 'Menu')} onClick={() => setDrawer(!drawer)}>
              {drawer ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {drawer && (
          <div id="mh-drawer" className="lg:hidden absolute inset-x-0 top-full h-[calc(100dvh-73px)] bg-white overflow-y-auto overscroll-contain border-t border-mh-rule">
            <div className="mh-wrap pt-5 pb-16">
              <p className="m-0 mb-2 text-[12px] font-bold uppercase tracking-[0.06em] text-mh-muted">{t('mh_nav_capabilities', 'Capabilities')}</p>
              <ul className="list-none m-0 p-0 mb-5 -mx-3">{SERVICES_NAV.map((s) => panelLink(`/services/${s.slug}`, t(s.key, s.label)))}
                {panelLink('/services', t('mh_nav_all_capabilities', 'Compare all capabilities'))}</ul>
              <ul className="list-none m-0 p-0 mb-6 pt-4 -mx-3 border-t border-mh-rule">
                <li>
                  <Link to={materialsHref} hrefLang={notEnglish ? 'en' : undefined} className="block rounded-lg px-3 py-2.5 no-underline text-mh-graphite transition-colors duration-200 hover:bg-mh-paper hover:text-mh-teal">
                    <span className="font-bold text-[16px] leading-snug block">{materialsLabel}</span>
                  </Link>
                </li>
                {panelLink('/industries', t('mh_nav_industries', 'Industries'))}
                {resources.map((r) => panelLink(r.path, t(r.key, r.label) as string))}
                {COMPANY_NAV.map((r) => panelLink(r.path, t(r.key, r.label)))}
              </ul>
              <MhButton to={getLocalizedPath('/quote')} className="w-full">{t('mh_get_quote', 'Get a quote')}</MhButton>
              <div className="mt-6 sm:hidden"><LanguageSwitcher /></div>
            </div>
          </div>
        )}
      </header>
    </div>
  );
}
