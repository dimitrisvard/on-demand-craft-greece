import { DEFAULT_IMAGE, LANGUAGES, type Lang } from '../types';
import { t } from '../i18n';
import { DIRECT_MANUFACTURER_TEXT } from '../labels/directManufacturer';
import { breadcrumbSchema } from '../schema';
import { localizedPath } from '../slugs';
import { designOfficesText } from '../design-offices/i18n';
import { designOfficesPath } from '../design-offices/slugs';
import { withBrand } from '../titles';
import { escapeHtml as e, renderBreadcrumbs, renderFooterLinks } from './common';
import { materialHreflang, type MaterialRender } from './materials';

/**
 * Crawler HTML and head of the page for design offices (roadmap WP 10.8), from the texts the React page uses
 * (src/pages/DesignOfficesPage.tsx): same H1 and H2s. The caller asks only while portal.design_office is on.
 */
export function renderDesignOffices(lang: Lang): MaterialRender {
  const { ui } = designOfficesText(lang);
  const path = designOfficesPath(lang);
  const crumbs = [{ label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') }, { label: ui.nav, href: path }];
  return {
    meta: { title: withBrand(ui.title), description: ui.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: path,
    hreflangTags: materialHreflang([...LANGUAGES.map((l) => ({ lang: l as string, path: designOfficesPath(l) })), { lang: 'x-default', path: designOfficesPath('en') }]),
    bodyHtml: `
${renderBreadcrumbs(lang, crumbs)}
  <header>
    <h1>${e(ui.h1)}</h1>
    <p>${e(ui.lead)}</p>
  </header>
  <section>
    <p>${e(DIRECT_MANUFACTURER_TEXT[lang])}</p>
    <h2>${e(ui.offerTitle)}</h2>
${([['offer1Title', 'offer1'], ['offer2Title', 'offer2'], ['offer3Title', 'offer3']] as const).map(([h, p]) => `    <h3>${e(ui[h])}</h3>\n    <p>${e(ui[p])}</p>`).join('\n')}
  </section>
  <section>
    <h2>${e(ui.formTitle)}</h2>
    <p>${e(ui.note)}</p>
    <p>${e(ui.once)}</p>
    <p>${e(ui.privacy)}</p>
  </section>
${renderFooterLinks(lang)}
`,
    jsonLd: [breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href })))],
  };
}
