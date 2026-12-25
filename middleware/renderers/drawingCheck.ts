import { DEFAULT_IMAGE, LANGUAGES, type Lang } from '../types';
import { t } from '../i18n';
import { breadcrumbSchema } from '../schema';
import { localizedPath } from '../slugs';
import { MISSING_CODES, PRICE_CODES } from '../../workers/shared/src/business/drawing-check';
import { drawingCheckText } from '../drawing-check/i18n';
import { drawingCheckPath } from '../drawing-check/slugs';
import type { PointCode } from '../drawing-check/types';
import { withBrand } from '../titles';
import { escapeHtml as e, renderBreadcrumbs, renderFooterLinks } from './common';
import { materialHreflang, type MaterialRender } from './materials';

/**
 * Crawler HTML and head of the free drawing check (roadmap WP 10.1), from the texts the React page uses
 * (src/pages/DrawingCheckPage.tsx): same H1 and H2s. The caller asks only while site.drawing_check is on.
 */
export function renderDrawingCheck(lang: Lang): MaterialRender {
  const text = drawingCheckText(lang);
  const { ui } = text;
  const path = drawingCheckPath(lang);
  const crumbs = [{ label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') }, { label: ui.nav, href: path }];
  const points = (codes: readonly PointCode[]): string => `    <dl>
${codes.map((c) => `      <dt>${e(text.labels[c])}</dt><dd>${e(text.points[c])}</dd>`).join('\n')}
    </dl>`;
  return {
    meta: { title: withBrand(ui.title), description: ui.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: path,
    hreflangTags: materialHreflang([...LANGUAGES.map((l) => ({ lang: l as string, path: drawingCheckPath(l) })), { lang: 'x-default', path: drawingCheckPath('en') }]),
    bodyHtml: `
${renderBreadcrumbs(lang, crumbs)}
  <header>
    <h1>${e(ui.h1)}</h1>
    <p>${e(ui.lead)}</p>
  </header>
  <section>
    <p>${e(ui.formats)}</p>
    <p>${e(ui.privacy)}</p>
    <p>${e(ui.firstCheck)}</p>
    <p><a href="${localizedPath(lang, 'quote')}">${e(ui.normalForm)}</a></p>
  </section>
  <section>
    <h2>${e(ui.howTitle)}</h2>
    <ol>
${[ui.how1, ui.how2, ui.how3].map((x) => `      <li>${e(x)}</li>`).join('\n')}
    </ol>
  </section>
  <section>
    <h2>${e(ui.whatTitle)}</h2>
    <h3>${e(ui.missingTitle)}</h3>
${points(MISSING_CODES)}
    <h3>${e(ui.priceTitle)}</h3>
${points(PRICE_CODES)}
  </section>
${renderFooterLinks(lang)}
`,
    jsonLd: [breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href })))],
  };
}
