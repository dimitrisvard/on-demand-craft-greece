import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTenant } from '@/contexts/TenantContext';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { CONTACT, phoneOf } from '../facts';
import { SERVICES_NAV, RESOURCES_NAV, COMPANY_NAV, MATERIALS_NAV } from '../nav';
import { toolLinks } from '@/lib/tools';
import { usePageCorner } from '@/lib/pageCorner';
import { supplierFormOnPage, useSupplierFormText } from '@/lib/supplierForm';
import { supplierFormPath } from '../../../middleware/supplier-form/slugs';
import type { Lang } from '../../../middleware/types';
import { materialsIndexPath, materialsLangFor } from '../../../middleware/data/materialSlugs';
import { legalCopy } from '../../../middleware/labels/legalLabels';
import { COMPANY } from '../../../middleware/company';

const LOGO = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png';

/** White footer with columns: identity, capabilities, resources, company, legal; then rights, company data and language. */
export function SiteFooter() {
  const { t } = useTranslation();
  const { getLocalizedPath, currentLanguage } = useLanguage();
  const legal = legalCopy(currentLanguage);
  const { tenant, isTenantSubdomain, isCustomDomain } = useTenant();
  // Supplier enquiry form (roadmap WP 9.5): this link is the only way to it, while its switch is on.
  const supplierText = useSupplierFormText(supplierFormOnPage() ? currentLanguage : null);
  // Room below the last line for the button of the website assistant, only while it is on the page.
  const { chatButton } = usePageCorner();
  const year = new Date().getFullYear();
  const email = tenant?.contactEmail || CONTACT.email;
  const phone = phoneOf(tenant?.contactPhone).display;

  // `href` is a finished path (the material pages); `path` goes through getLocalizedPath.
  const col = (title: string, links: { path: string; label: string; href?: string; hrefLang?: string; note?: string }[]) => (
    <div>
      <h2 className="m-0 mb-3 text-[13px] leading-5 font-extrabold uppercase tracking-[0.06em] text-mh-graphite">{title}</h2>
      <ul className="list-none m-0 p-0 space-y-1 min-w-0 hyphens-auto [overflow-wrap:anywhere] text-[15px] leading-[22px]">
        {links.map((l) => (
          <li key={l.path}>
            <Link to={l.href ?? getLocalizedPath(l.path)} hrefLang={l.hrefLang} className="inline-block py-1 text-mh-slate no-underline transition-colors duration-200 hover:text-mh-teal hover:underline underline-offset-4">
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
    <footer className="mh bg-white border-t border-mh-rule">
      <div className={`mh-wrap pt-14 ${chatButton ? 'pb-24' : 'pb-8'}`}>
        <div className="grid gap-x-8 gap-y-10 grid-cols-2 md:grid-cols-4 lg:grid-cols-[1.6fr_repeat(4,minmax(0,1fr))]">
          <div className="col-span-2 md:col-span-4 lg:col-span-1 text-[14.5px] leading-[23px] text-mh-muted">
            <img src={tenant?.logoUrl || LOGO} alt={tenant?.name || 'Microns Hub'} width={180} height={42} className="h-[40px] w-auto mb-4" loading="lazy" />
            <p className="m-0 mb-4 max-w-[36ch]">{t('mh_footer_tagline', 'Custom parts, made to your drawing: CNC machining, sheet metal, 3D printing and injection molding.')}</p>
            <p className="m-0"><a href={`mailto:${email}`} className="font-semibold text-mh-graphite no-underline hover:text-mh-teal hover:underline underline-offset-4">{email}</a></p>
            <p className="m-0 mh-mono text-mh-slate">{phone}</p>
            <p className="m-0">{t('mh_footer_place', CONTACT.place)}</p>
          </div>
          {col(t('mh_nav_capabilities', 'Capabilities'), [...SERVICES_NAV.map((s) => ({ path: `/services/${s.slug}`, label: t(s.key, s.label) })), { path: '/services', label: t('mh_nav_all_capabilities', 'Compare all capabilities') }])}
          {col(t('mh_nav_resources', 'Resources'), [materialsLink, ...[...RESOURCES_NAV, ...toolLinks(currentLanguage)].map((r) => ({ path: r.path as string, label: t(r.key, r.label) as string })), { path: '/industries', label: t('mh_nav_industries', 'Industries') }])}
          {col(t('mh_nav_company', 'Company'), [...COMPANY_NAV.map((r) => ({ path: r.path as string, label: t(r.key, r.label) as string })), ...(supplierText ? [{ path: 'supplier-form', href: supplierFormPath(currentLanguage as Lang), label: supplierText.ui.nav }] : [])])}
          {col(t('mh_footer_legal', 'Legal'), [
            { path: '/legal-notice', label: t('mh_footer_legal_notice', 'Legal notice') },
            { path: '/privacy-policy', label: t('mh_footer_privacy', 'Privacy policy') },
            { path: '/cookie-policy', label: legal.cookie.title },
            { path: '/terms', label: legal.terms.title },
          ])}
        </div>
        <div className="mt-12 pt-6 border-t border-mh-rule flex flex-wrap items-center justify-between gap-4 text-[13.5px] leading-[21px] text-mh-muted">
          <div>
            <p className="m-0">{t('mh_footer_rights', '© {{year}} Microns Hub. All rights reserved.', { year })}</p>
            {!(isTenantSubdomain || isCustomDomain) && <p className="m-0 mh-muted">{COMPANY.legalName}, VAT {COMPANY.vatId}, GEMI {COMPANY.gemi}, {COMPANY.streetAddress}, {COMPANY.postalCode} {COMPANY.locality}, {COMPANY.countryName}</p>}
          </div>
          <LanguageSwitcher placement="top" />
        </div>
      </div>
    </footer>
  );
}
