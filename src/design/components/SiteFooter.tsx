import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTenant } from '@/contexts/TenantContext';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { CONTACT } from '../facts';
import { SERVICES_NAV, RESOURCES_NAV, COMPANY_NAV, MATERIALS_NAV } from '../nav';
import { materialsIndexPath, materialsLangFor } from '../../../middleware/data/materialSlugs';
import { legalCopy } from '../../../middleware/labels/legalLabels';

const LOGO = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png';

/** Footer on the desk ground: identity, capabilities, resources, company, legal, language. */
export function SiteFooter() {
  const { t } = useTranslation();
  const { getLocalizedPath, currentLanguage } = useLanguage();
  const legal = legalCopy(currentLanguage);
  const { tenant, isTenantSubdomain, isCustomDomain } = useTenant();
  const year = new Date().getFullYear();
  const email = tenant?.contactEmail || CONTACT.email;
  const phone = tenant?.contactPhone || CONTACT.phoneDisplay;

  // `href` is a finished path (the material pages); `path` goes through getLocalizedPath.
  const col = (title: string, links: { path: string; label: string; href?: string; hrefLang?: string; note?: string }[]) => (
    <div>
      <h2 className="mh-small font-semibold mh-muted m-0 mb-3">{title}</h2>
      <ul className="list-none m-0 p-0 space-y-2 min-w-0 hyphens-auto [overflow-wrap:anywhere]">
        {links.map((l) => (
          <li key={l.path}>
            <Link to={l.href ?? getLocalizedPath(l.path)} hrefLang={l.hrefLang} className="text-mh-graphite no-underline hover:text-mh-teal hover:underline">
              {l.label}{l.note && <span className="sr-only"> {l.note}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
  // Material pages: in the page language when it has them, else the English pages, marked as English.
  const notEnglish = materialsLangFor(currentLanguage) !== currentLanguage;
  const materialsLink = {
    path: MATERIALS_NAV.path,
    href: materialsIndexPath(currentLanguage),
    label: t(MATERIALS_NAV.key, MATERIALS_NAV.label),
    hrefLang: notEnglish ? 'en' : undefined,
    note: notEnglish ? t('mh_nav_in_english', '(in English)') : undefined,
  };

  return (
    <footer className="mh bg-mh-desk">
      <div className="mh-wrap pt-16 pb-8">
        <div className="grid gap-10 grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
          <div className="col-span-2 md:col-span-3 lg:col-span-1 mh-small">
            <img src={tenant?.logoUrl || LOGO} alt={tenant?.name || 'Microns Hub'} width={180} height={42} className="h-[42px] w-auto mb-4" loading="lazy" />
            <p className="m-0 mb-4 max-w-[34ch]">{t('mh_footer_tagline', 'Custom parts, made to your drawing: CNC machining, sheet metal, 3D printing and injection molding.')}</p>
            <p className="m-0"><a href={`mailto:${email}`} className="text-mh-graphite no-underline hover:underline">{email}</a></p>
            <p className="m-0">{phone}</p>
            <p className="m-0">{t('mh_footer_place', CONTACT.place)}</p>
          </div>
          {col(t('mh_nav_capabilities', 'Capabilities'), SERVICES_NAV.map((s) => ({ path: `/services/${s.slug}`, label: t(s.key, s.label) })))}
          {col(t('mh_nav_resources', 'Resources'), [materialsLink, ...RESOURCES_NAV.map((r) => ({ path: r.path, label: t(r.key, r.label) })), { path: '/industries', label: t('mh_nav_industries', 'Industries') }])}
          {col(t('mh_nav_company', 'Company'), COMPANY_NAV.map((r) => ({ path: r.path, label: t(r.key, r.label) })))}
          {col(t('mh_footer_legal', 'Legal'), [
            { path: '/legal-notice', label: t('mh_footer_legal_notice', 'Legal notice') },
            { path: '/privacy-policy', label: t('mh_footer_privacy', 'Privacy policy') },
            { path: '/cookie-policy', label: legal.cookie.title },
            { path: '/terms', label: legal.terms.title },
          ])}
        </div>
        <div className="mt-12 pt-5 border-t-[1.5px] border-mh-graphite flex flex-wrap items-center justify-between gap-4 mh-small">
          <div>
            <p className="m-0">{t('mh_footer_rights', '© {{year}} Microns Hub. All rights reserved.', { year })}</p>
            {!(isTenantSubdomain || isCustomDomain) && <p className="m-0 mh-muted">MICRONS HUB DV Ε.Ε., VAT EL803129638, GEMI 190254227000, Industrial Area, Street B 4, 71601 Heraklion, Greece</p>}
          </div>
          <LanguageSwitcher placement="top" />
        </div>
      </div>
    </footer>
  );
}
