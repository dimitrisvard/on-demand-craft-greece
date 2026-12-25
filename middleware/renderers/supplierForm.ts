import { DEFAULT_IMAGE, type Lang } from '../types';
import { t } from '../i18n';
import { DIRECT_MANUFACTURER_TEXT } from '../labels/directManufacturer';
import { breadcrumbSchema } from '../schema';
import { localizedPath } from '../slugs';
import { supplierFormText } from '../supplier-form/i18n';
import { supplierFormPath } from '../supplier-form/slugs';
import { withBrand } from '../titles';
import { escapeHtml as e, renderBreadcrumbs, renderFooterLinks } from './common';
import type { MaterialRender } from './materials';

/**
 * HTML and head of the supplier enquiry form (roadmap WP 9.5), from the texts the React page uses
 * (src/pages/SupplierFormPage.tsx). Never indexed, so it names no other language either. The caller asks only while
 * site.supplier_form is on.
 */
export function renderSupplierForm(lang: Lang): MaterialRender & { robots: string } {
  const { ui } = supplierFormText(lang);
  const path = supplierFormPath(lang);
  const crumbs = [{ label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') }, { label: ui.nav, href: path }];
  return {
    meta: { title: withBrand(ui.title), description: ui.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: path,
    hreflangTags: '',
    robots: 'noindex,follow',
    bodyHtml: `
${renderBreadcrumbs(lang, crumbs)}
  <header>
    <h1>${e(ui.h1)}</h1>
    <p>${e(ui.lead)}</p>
  </header>
  <section>
    <p>${e(DIRECT_MANUFACTURER_TEXT[lang])}</p>
    <p>${e(ui.note)}</p>
    <p>${e(ui.once)}</p>
    <p>${e(ui.privacy)}</p>
  </section>
${renderFooterLinks(lang)}
`,
    jsonLd: [breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href })))],
  };
}
