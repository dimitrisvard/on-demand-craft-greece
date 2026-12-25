import { DEFAULT_IMAGE, LANGUAGES, type Lang } from '../types';
import { t } from '../i18n';
import { breadcrumbSchema } from '../schema';
import { localizedPath } from '../slugs';
import { replacementText } from '../replacement-parts/i18n';
import { replacementPath } from '../replacement-parts/slugs';
import { withBrand } from '../titles';
import { escapeHtml as e, renderBreadcrumbs, renderFooterLinks } from './common';
import { materialHreflang, type MaterialRender } from './materials';

/**
 * Crawler HTML and head of the page "Part no longer available?" (roadmap WP 10.7), from the texts the React page uses
 * (src/pages/ReplacementPartsPage.tsx): same H1 and H2s. The caller asks only while site.replacement_parts is on.
 */
export function renderReplacementParts(lang: Lang): MaterialRender {
  const { ui } = replacementText(lang);
  const path = replacementPath(lang);
  const crumbs = [{ label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') }, { label: ui.nav, href: path }];
  return {
    meta: { title: withBrand(ui.title), description: ui.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: path,
    hreflangTags: materialHreflang([...LANGUAGES.map((l) => ({ lang: l as string, path: replacementPath(l) })), { lang: 'x-default', path: replacementPath('en') }]),
    bodyHtml: `
${renderBreadcrumbs(lang, crumbs)}
  <header>
    <h1>${e(ui.h1)}</h1>
    <p>${e(ui.lead)}</p>
  </header>
  <section>
    <h2>${e(ui.form)}</h2>
    <p>${e(ui.photosHint)}</p>
    <p>${e(ui.safety)} ${e(ui.safetyHint)}</p>
    <p>${e(ui.privacy)}</p>
    <p><a href="${localizedPath(lang, 'quote')}">${e(ui.quoteForm)}</a></p>
  </section>
  <section>
    <h2>${e(ui.howTitle)}</h2>
    <ol>
${[ui.how1, ui.how2, ui.how3].map((x) => `      <li>${e(x)}</li>`).join('\n')}
    </ol>
  </section>
  <section>
    <h2>${e(ui.limitsTitle)}</h2>
    <ul>
${[ui.limit1, ui.limit2, ui.limit3].map((x) => `      <li>${e(x)}</li>`).join('\n')}
    </ul>
  </section>
${renderFooterLinks(lang)}
`,
    jsonLd: [breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href })))],
  };
}
