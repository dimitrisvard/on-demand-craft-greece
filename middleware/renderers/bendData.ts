import { DEFAULT_IMAGE, type Lang } from '../types';
import { t } from '../i18n';
import { breadcrumbSchema } from '../schema';
import { localizedPath } from '../slugs';
import { bendDataText } from '../bend-data/i18n';
import type { BendData } from '../bend-data/rules';
import { bendDataView } from '../bend-data/view';
import { toolPath, type ToolId } from '../tools/slugs';
import { escapeHtml as e, renderBreadcrumbs, renderFooterLinks } from './common';
import { materialHreflang, type MaterialRender } from './materials';

/**
 * Crawler HTML and head of the bend data page (roadmap WP 10.5), from the view model the React page uses
 * (src/pages/BendDataPage.tsx): same H1 and H2s, same table, same downloads. The caller asks only while the page is live.
 */
export function renderBendData(lang: Lang, data: BendData, live: readonly ToolId[]): MaterialRender {
  const text = bendDataText(lang);
  const { ui } = text;
  const view = bendDataView(lang, data, text);
  const crumbs = [{ label: t(lang, 'home', 'Home'), href: localizedPath(lang, 'homepage') }, { label: ui.nav, href: view.canonicalPath }];
  return {
    meta: { title: view.title, description: view.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: view.canonicalPath,
    hreflangTags: materialHreflang(view.alternates),
    bodyHtml: `
${renderBreadcrumbs(lang, crumbs)}
  <header>
    <h1>${e(ui.h1)}</h1>
    <p>${e(ui.lead)}</p>
    <p>${e(view.version)}</p>
  </header>
  <section>
    <h2>${e(ui.filesTitle)}</h2>
${view.files.map((f) => `    <h3>${e(f.name)}</h3>
    <ul>${f.links.map((l) => `<li><a href="${e(l.href)}" rel="nofollow">${e(l.label)}</a></li>`).join('')}</ul>`).join('\n')}
  </section>
  <section>
    <h2>${e(ui.tableTitle)}</h2>
    <table>
      <thead><tr>${view.headers.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead>
      <tbody>
${view.rows.map((r) => `        <tr>${r.map((v, i) => (i === 0 ? `<th scope="row">${e(v)}</th>` : `<td>${e(v)}</td>`)).join('')}</tr>`).join('\n')}
      </tbody>
    </table>
  </section>
  <section>
    <h2>${e(ui.howTitle)}</h2>
${view.how.map((h) => `    <h3>${e(h.name)}</h3>
    <p>${e(h.text)}</p>`).join('\n')}
  </section>
  <section>
    <h2>${e(ui.notesTitle)}</h2>
    <ul>
${text.notes.map((n) => `      <li>${e(n)}</li>`).join('\n')}
    </ul>${live.includes('bend-allowance') ? `
    <p><a href="${toolPath(lang, 'bend-allowance')}">${e(ui.calculator)}</a></p>` : ''}
  </section>
  <section>
    <h2>${e(ui.ctaTitle)}</h2>
    <p>${e(ui.ctaText)}</p>
    <p><a href="${localizedPath(lang, 'quote')}">${e(t(lang, 'mh_get_quote', 'Get a quote'))}</a></p>
  </section>
${renderFooterLinks(lang)}
`,
    jsonLd: [breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href })))],
  };
}
