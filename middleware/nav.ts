// Navigation model of the public header and footer, shared by React (src/design/nav.ts re-exports it,
// SiteHeader/SiteFooter render it) and the Worker HTML (renderSiteNav in renderers/common.ts), so crawlers and
// visitors get the same link set in the page's language (SEO work order 2026-12-15, Phase 5.1).
// Paths are language-neutral for React's getLocalizedPath; siteNavLinks(lang) computes the finished addresses from
// the route table (slugs.ts, legal.ts). Only pages that exist are listed (rebuild rule 1: no dead links).

import { t } from './i18n';
import { educationPath, legalPath } from './legal';
import { legalCopy } from './labels/legalLabels';
import { localizedPath } from './slugs';
import type { Lang, ServiceId } from './types';

export const SERVICES_NAV = [
  { slug: 'cnc-machining', key: 'mh_svc_cnc', label: 'CNC machining', descKey: 'mh_svc_cnc_desc', desc: 'Milled and turned parts in metals and plastics, from a single prototype to series.' },
  { slug: 'sheet-metal', key: 'mh_svc_sheet', label: 'Sheet metal', descKey: 'mh_svc_sheet_desc', desc: 'Laser cutting, bending and welding for brackets, enclosures and frames.' },
  { slug: '3d-printing', key: 'mh_svc_3dp', label: '3D printing', descKey: 'mh_svc_3dp_desc', desc: 'Functional prototypes and small batches in engineering plastics and resins.' },
  { slug: 'injection-molding', key: 'mh_svc_im', label: 'Injection molding', descKey: 'mh_svc_im_desc', desc: 'Tooling and molded plastic parts, from bridge tooling to production runs.' },
  { slug: 'surface-finishes', key: 'mh_svc_sf', label: 'Surface finishes', descKey: 'mh_svc_sf_desc', desc: 'Anodizing, powder coating, plating and polishing, applied before delivery.' },
  { slug: 'rapid-prototyping', key: 'mh_svc_rp', label: 'Rapid prototyping', descKey: 'mh_svc_rp_desc', desc: 'The fastest route from a first design to a part you can test.' },
] as const;

export const RESOURCES_NAV = [
  { path: '/blog', key: 'mh_nav_blog', label: 'Blog' },
  { path: '/education', key: 'mh_nav_education', label: 'Education' },
] as const;

export const COMPANY_NAV = [
  { path: '/about', key: 'mh_nav_about', label: 'About' },
  { path: '/our-work', key: 'mh_nav_our_work', label: 'Our work' },
  { path: '/contact', key: 'mh_nav_contact', label: 'Contact' },
] as const;

// Material pages: /{lang}/materials in the languages that have them (materialsIndexPath(lang) of
// middleware/data/materialSlugs.ts); from any other language the link goes to the English page and carries
// hreflang="en" and a visually hidden "(in English)" note. `href` is the English page.
export const MATERIALS_NAV = { href: '/en/materials', path: '/materials', key: 'mh_nav_materials', label: 'Materials' } as const;

/** Calculators (roadmap WP 7.6): shown after Education while at least one is live (React: src/lib/tools.ts toolsInMenu;
 *  Worker HTML: toolMenuLinks in renderers/tools.ts). Not in siteNavGroups, which is the menu without them. */
export const TOOLS_NAV = { path: '/tools', key: 'mh_nav_tools', label: 'Calculators' } as const;

/** Free drawing check (roadmap WP 10.1): after the calculators while its flag is on. Its path is in the language of the
 *  page: middleware/drawing-check/slugs.ts. */
export const DRAWING_CHECK_NAV = { key: 'mh_nav_drawing_check', label: 'Drawing check' } as const;

/** Bend data for CAD programs (roadmap WP 10.5): after the drawing check while it is live; path: middleware/bend-data/slugs.ts. */
export const BEND_DATA_NAV = { key: 'mh_nav_bend_data', label: 'Bend data' } as const;

/** "Part no longer available?" (roadmap WP 10.7): after the bend data while its flag is on; path in middleware/replacement-parts/slugs.ts. */
export const REPLACEMENT_NAV = { key: 'mh_nav_replacement_parts', label: 'Replacement parts' } as const;

/** For design offices (roadmap WP 10.8): last of these while its flag is on; path in middleware/design-offices/slugs.ts. */
export const DESIGN_OFFICES_NAV = { key: 'mh_nav_design_offices', label: 'For design offices' } as const;

export interface NavLink {
  label: string;
  href: string;
  hreflang?: string;
}

export interface NavGroup {
  title: string;
  links: NavLink[];
}

/** The header and footer links of one language with finished addresses, in the order React shows them. */
export function siteNavGroups(lang: Lang): NavGroup[] {
  const materials = localizedPath(lang, 'materials-index');
  const materialsLink: NavLink = { label: t(lang, MATERIALS_NAV.key, MATERIALS_NAV.label), href: materials, ...(materials.startsWith(`/${lang}/`) ? {} : { hreflang: 'en' }) };
  const legal = legalCopy(lang);
  return [
    {
      title: t(lang, 'mh_nav_capabilities', 'Capabilities'),
      links: [
        ...SERVICES_NAV.map((s) => ({ label: t(lang, s.key, s.label), href: localizedPath(lang, 'service-detail', s.slug as ServiceId) })),
        { label: t(lang, 'mh_nav_all_capabilities', 'Compare all capabilities'), href: localizedPath(lang, 'services-index') },
      ],
    },
    {
      title: t(lang, 'mh_nav_resources', 'Resources'),
      links: [
        materialsLink,
        { label: t(lang, 'mh_nav_blog', 'Blog'), href: localizedPath(lang, 'blog-index') },
        { label: t(lang, 'mh_nav_education', 'Education'), href: educationPath(lang) },
        { label: t(lang, 'mh_nav_industries', 'Industries'), href: localizedPath(lang, 'industries') },
      ],
    },
    {
      title: t(lang, 'mh_nav_company', 'Company'),
      links: [
        { label: t(lang, 'mh_nav_about', 'About'), href: localizedPath(lang, 'about') },
        { label: t(lang, 'mh_nav_our_work', 'Our work'), href: localizedPath(lang, 'our-work') },
        { label: t(lang, 'mh_nav_contact', 'Contact'), href: localizedPath(lang, 'contact') },
        { label: t(lang, 'mh_get_quote', 'Get a quote'), href: localizedPath(lang, 'quote') },
      ],
    },
    {
      title: t(lang, 'mh_footer_legal', 'Legal'),
      links: [
        { label: t(lang, 'mh_footer_legal_notice', 'Legal notice'), href: legalPath(lang, 'legal-notice') },
        { label: t(lang, 'mh_footer_privacy', 'Privacy policy'), href: legalPath(lang, 'privacy-policy') },
        { label: legal.cookie.title, href: legalPath(lang, 'cookie-policy') },
        { label: legal.terms.title, href: legalPath(lang, 'terms') },
      ],
    },
  ];
}
