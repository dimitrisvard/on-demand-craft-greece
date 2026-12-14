import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Menu, Phone, Mail, X } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTenant } from '@/contexts/TenantContext';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { MhButton } from './Button';
import { CONTACT } from '../facts';
import { SERVICES_NAV, RESOURCES_NAV, COMPANY_NAV, MATERIALS_NAV } from '../nav';
import { materialsIndexPath, materialsLangFor } from '../../../middleware/data/materialSlugs';

const LOGO = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png';
const LOGO_WEBP = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e-344.webp';

type MenuId = 'capabilities' | 'resources' | 'company' | null;

/**
 * Public header: utility bar (phone, e-mail, language, track an order, sign in), primary menu and a
 * persistent "Get a quote" button. Below 1024px the menu is a drawer. Dropdowns open on click and close
 * on Escape, outside click and navigation.
 */
export function SiteHeader() {
  const { t } = useTranslation();
  const { getLocalizedPath, getPathWithoutLanguage, currentLanguage } = useLanguage();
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

  const here = getPathWithoutLanguage(location.pathname);
  const active = (p: string) => here === p || here.startsWith(`${p}/`);
  const accountPath = isAdmin() ? '/dashboard' : isPartner() ? '/partner/jobs' : isCustomer() ? '/customer/projects' : '/customer/projects';
  const phone = tenant?.contactPhone ? { display: tenant.contactPhone, href: `tel:${tenant.contactPhone.replace(/\s+/g, '')}` } : { display: CONTACT.phoneDisplay, href: CONTACT.phoneHref };
  const email = tenant?.contactEmail || CONTACT.email;

  const menuButton = (id: Exclude<MenuId, null>, label: string, isActive: boolean) => (
    <button
      type="button"
      className={`inline-flex items-center gap-1 min-h-[44px] px-3 font-semibold text-[16px] bg-transparent border-0 cursor-pointer ${isActive ? 'shadow-[inset_0_-2px_0_#00C4C4]' : ''}`}
      aria-expanded={open === id}
      aria-controls={`mh-menu-${id}`}
      onClick={() => setOpen(open === id ? null : id)}
    >
      {label}<ChevronDown className={`w-4 h-4 transition-transform ${open === id ? 'rotate-180' : ''}`} aria-hidden="true" />
    </button>
  );
  const topLink = (path: string, label: string) => (
    <Link to={getLocalizedPath(path)} className={`inline-flex items-center min-h-[44px] px-3 font-semibold text-[16px] text-mh-graphite no-underline ${active(path) ? 'shadow-[inset_0_-2px_0_#00C4C4]' : ''}`} aria-current={active(path) ? 'page' : undefined}>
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
  const materialsActive = location.pathname === materialsHref || location.pathname.startsWith(`${materialsHref}/`);
  const panelLink = (path: string, label: string, desc?: string) => (
    <li key={path} className="border-b border-mh-rule last:border-b-0">
      <Link to={getLocalizedPath(path)} className="block py-3 no-underline text-mh-graphite hover:text-mh-teal">
        <span className="font-display font-bold text-[20px] leading-tight block">{label}</span>
        {desc && <span className="mh-small mh-muted block mt-0.5">{desc}</span>}
      </Link>
    </li>
  );

  return (
    <div className="mh">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:bg-white focus:p-3">{t('mh_skip_to_content', 'Skip to content')}</a>
      <div className="bg-mh-desk mh-small">
        <div className="mh-wrap flex flex-wrap items-center justify-between gap-x-6 min-h-[44px]">
          <div className="flex items-center gap-x-6">
            <a href={phone.href} className="inline-flex items-center gap-1.5 text-mh-graphite no-underline min-h-[44px]"><Phone className="w-[15px] h-[15px]" aria-hidden="true" />{phone.display}</a>
            <a href={`mailto:${email}`} className="hidden sm:inline-flex items-center gap-1.5 text-mh-graphite no-underline min-h-[44px]"><Mail className="w-[15px] h-[15px]" aria-hidden="true" />{email}</a>
          </div>
          <div className="flex items-center gap-x-4">
            <div className="hidden sm:block"><LanguageSwitcher /></div>
            {user ? (
              <>
                <Link to={accountPath} className="text-mh-graphite no-underline min-h-[44px] inline-flex items-center">{isAdmin() ? t('mh_nav_dashboard', 'Dashboard') : t('mh_nav_my_account', 'My account')}</Link>
                <button type="button" onClick={signOut} className="bg-transparent border-0 p-0 cursor-pointer text-mh-graphite min-h-[44px]">{t('mh_nav_sign_out', 'Sign out')}</button>
              </>
            ) : (
              <>
                <Link to="/customer/projects" className="hidden sm:inline-flex text-mh-graphite no-underline min-h-[44px] items-center">{t('mh_nav_track_order', 'Track an order')}</Link>
                <Link to={getLocalizedPath('/login')} className="text-mh-graphite no-underline min-h-[44px] inline-flex items-center">{t('mh_nav_sign_in', 'Sign in')}</Link>
              </>
            )}
          </div>
        </div>
      </div>

      <header ref={navRef} className="sticky top-0 z-50 bg-white border-b-2 border-mh-graphite">
        <div className="mh-wrap flex items-center justify-between gap-6 min-h-[76px]">
          <div className="flex items-center gap-6">
            <Link to={getLocalizedPath('/')} className="shrink-0" aria-label={tenant?.name || 'Microns Hub'}>
              {tenant?.logoUrl ? (
                <img src={tenant.logoUrl} alt="" width={150} height={35} className="h-[35px] w-auto" />
              ) : (
                <picture>
                  <source type="image/webp" srcSet={LOGO_WEBP} />
                  {/* @ts-expect-error fetchpriority is valid HTML */}
                  <img src={LOGO} alt="" width={150} height={35} className="h-[35px] w-auto" fetchpriority="high" />
                </picture>
              )}
            </Link>
            <nav aria-label={t('mh_nav_primary', 'Main')} className="hidden lg:flex items-center">
              <div className="relative">
                {menuButton('capabilities', t('mh_nav_capabilities', 'Capabilities'), active('/services'))}
                {open === 'capabilities' && (
                  <div id="mh-menu-capabilities" className="absolute left-0 top-full mt-[18px] w-[640px] bg-white border-[1.5px] border-mh-graphite p-6 grid grid-cols-2 gap-x-8">
                    <ul className="list-none m-0 p-0">{SERVICES_NAV.slice(0, 3).map((s) => panelLink(`/services/${s.slug}`, t(s.key, s.label), t(s.descKey, s.desc)))}</ul>
                    <ul className="list-none m-0 p-0">{SERVICES_NAV.slice(3).map((s) => panelLink(`/services/${s.slug}`, t(s.key, s.label), t(s.descKey, s.desc)))}</ul>
                    <div className="col-span-2 pt-4 mt-2 border-t-[1.5px] border-mh-graphite">
                      <Link to={getLocalizedPath('/services')} className="mh-link">{t('mh_nav_all_capabilities', 'Compare all capabilities')}</Link>
                    </div>
                  </div>
                )}
              </div>
              <Link to={materialsHref} hrefLang={notEnglish ? 'en' : undefined} className={`inline-flex items-center min-h-[44px] px-3 font-semibold text-[16px] text-mh-graphite no-underline ${materialsActive ? 'shadow-[inset_0_-2px_0_#00C4C4]' : ''}`} aria-current={materialsActive ? 'page' : undefined}>
                {materialsLabel}
              </Link>
              {topLink('/industries', t('mh_nav_industries', 'Industries'))}
              <div className="relative">
                {menuButton('resources', t('mh_nav_resources', 'Resources'), RESOURCES_NAV.some((r) => active(r.path)))}
                {open === 'resources' && (
                  <ul id="mh-menu-resources" className="absolute left-0 top-full mt-[18px] w-[280px] bg-white border-[1.5px] border-mh-graphite px-6 py-2 list-none m-0">
                    {RESOURCES_NAV.map((r) => panelLink(r.path, t(r.key, r.label)))}
                  </ul>
                )}
              </div>
              <div className="relative">
                {menuButton('company', t('mh_nav_company', 'Company'), COMPANY_NAV.some((r) => active(r.path)))}
                {open === 'company' && (
                  <ul id="mh-menu-company" className="absolute left-0 top-full mt-[18px] w-[280px] bg-white border-[1.5px] border-mh-graphite px-6 py-2 list-none m-0">
                    {COMPANY_NAV.map((r) => panelLink(r.path, t(r.key, r.label)))}
                  </ul>
                )}
              </div>
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <MhButton to={getLocalizedPath("/quote")} size="sm">{t('mh_get_quote', 'Get a quote')}</MhButton>
            <button type="button" className="lg:hidden inline-flex items-center justify-center w-11 h-11 bg-transparent border-[1.5px] border-mh-graphite rounded cursor-pointer" aria-expanded={drawer} aria-controls="mh-drawer" aria-label={drawer ? t('mh_nav_close', 'Close menu') : t('mh_nav_menu', 'Menu')} onClick={() => setDrawer(!drawer)}>
              {drawer ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
            </button>
          </div>
        </div>

        {drawer && (
          <div id="mh-drawer" className="lg:hidden fixed inset-x-0 top-[78px] bottom-0 bg-white overflow-y-auto border-t border-mh-rule">
            <div className="mh-wrap py-6">
              <p className="mh-small mh-muted m-0 mb-1">{t('mh_nav_capabilities', 'Capabilities')}</p>
              <ul className="mh-ruled mb-6">{SERVICES_NAV.map((s) => panelLink(`/services/${s.slug}`, t(s.key, s.label)))}
                {panelLink('/services', t('mh_nav_all_capabilities', 'Compare all capabilities'))}</ul>
              <ul className="mh-ruled mb-6">
                <li className="border-b border-mh-rule last:border-b-0">
                  <Link to={materialsHref} hrefLang={notEnglish ? 'en' : undefined} className="block py-3 no-underline text-mh-graphite hover:text-mh-teal">
                    <span className="font-display font-bold text-[20px] leading-tight block">{materialsLabel}</span>
                  </Link>
                </li>
                {panelLink('/industries', t('mh_nav_industries', 'Industries'))}
                {RESOURCES_NAV.map((r) => panelLink(r.path, t(r.key, r.label)))}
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
