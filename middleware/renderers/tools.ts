import { DEFAULT_IMAGE, SITE_BASE, type Lang, type ParsedRoute } from '../types';
import { t } from '../i18n';
import { breadcrumbSchema, itemListSchema } from '../schema';
import { localizedPath } from '../slugs';
import { bendDataText } from '../bend-data/i18n';
import { bendDataPath } from '../bend-data/slugs';
import { bendDataLink } from '../bend-data/view';
import { drawingCheckText } from '../drawing-check/i18n';
import { drawingCheckPath } from '../drawing-check/slugs';
import { drawingCheckLink } from '../drawing-check/view';
import { designOfficesText } from '../design-offices/i18n';
import { designOfficesPath } from '../design-offices/slugs';
import { replacementText } from '../replacement-parts/i18n';
import { replacementPath } from '../replacement-parts/slugs';
import { toolsText } from '../tools/i18n';
import { articleTool } from '../tools/articles';
import type { ToolRate } from '../tools/rates';
import { TOOLS } from '../tools/registry';
import { toolPath, toolsIndexPath, type ToolId } from '../tools/slugs';
import { activeInputs, printInput, runTool, toolsIndexView, toolView, fieldLabel, type ChartView, type SiteWords, type ToolLink } from '../tools/view';
import { escapeHtml, renderBreadcrumbs, renderFooterLinks } from './common';
import { materialHreflang, type MaterialRender } from './materials';

/**
 * Crawler HTML and head of the calculators (roadmap WP 7.6), from the view model the React pages use
 * (middleware/tools/view.ts): same H1, same ordered H2s, same example values and results, formula, source and table.
 * The caller decides which tools are live (workers/site/src/tools.ts); null means "no document".
 */
export interface LiveTools {
  live: readonly ToolId[];
  rates: readonly ToolRate[];
  /** The free drawing check (roadmap WP 10.1) is live: it is listed with the calculators. */
  drawingCheck?: boolean;
  /** The same for the bend data (roadmap WP 10.5). */
  bendData?: boolean;
  /** The page "Part no longer available?" (roadmap WP 10.7) is live: only its menu link is made here. */
  replacementParts?: boolean;
  /** The same for the page for design offices (roadmap WP 10.8). */
  designOffices?: boolean;
}

const e = escapeHtml;

const siteWords = (lang: Lang): SiteWords => ({ home: t(lang, 'home', 'Home'), materials: t(lang, 'mh_nav_materials', 'Materials') });

const section = (id: string, title: string, inner: string): string => `  <section class="tool-${id}">
    <h2>${e(title)}</h2>
${inner}
  </section>`;

const definitions = (rows: Array<[string, string]>): string => `    <dl>
${rows.map(([k, v]) => `      <dt>${e(k)}</dt><dd>${e(v)}</dd>`).join('\n')}
    </dl>`;

const chartTable = (c: ChartView): string => `    <table>
      <thead><tr>${c.headers.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead>
      <tbody>
${c.rows.map((r) => `        <tr>${r.map((v, i) => (i === 0 ? `<th scope="row">${e(v)}</th>` : `<td>${e(v)}</td>`)).join('')}</tr>`).join('\n')}
      </tbody>
    </table>`;

const toolList = (tools: readonly ToolLink[]): string => `    <ul>
${tools.map((x) => `      <li><h3><a href="${x.href}">${e(x.name)}</a></h3><p>${e(x.lead)}</p></li>`).join('\n')}
    </ul>`;

function ctaBlock(lang: Lang, title: string, text: string, contact: string): string {
  return `  <section>
    <h2>${e(title)}</h2>
    <p>${e(text)}</p>
    <p><a href="${localizedPath(lang, 'quote')}">${e(t(lang, 'mh_get_quote', 'Get a quote'))}</a> <a href="${localizedPath(lang, 'contact')}">${e(contact)}</a></p>
  </section>`;
}

export function renderToolsIndex(lang: Lang, tools: LiveTools): MaterialRender | null {
  const view = toolsIndexView(lang, toolsText(lang), tools.live, siteWords(lang));
  if (!view) return null;
  const ui = view.text.ui;
  return {
    meta: { title: view.title, description: view.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: view.canonicalPath,
    hreflangTags: materialHreflang(view.alternates),
    bodyHtml: `
${renderBreadcrumbs(lang, view.crumbs)}
  <header>
    <h1>${e(view.h1)}</h1>
    <p>${e(view.lead)}</p>
  </header>
${section('calculators', ui.indexList, toolList([...view.tools, ...(tools.drawingCheck ? [drawingCheckLink(lang, drawingCheckText(lang))] : []), ...(tools.bendData ? [bendDataLink(lang, bendDataText(lang))] : [])]))}
${ctaBlock(lang, ui.ctaTitle, ui.ctaText, ui.contact)}
${renderFooterLinks(lang)}
`,
    jsonLd: [
      breadcrumbSchema(lang, view.crumbs.map((c) => ({ name: c.label, path: c.href }))),
      itemListSchema(view.tools.map((x) => ({ name: x.name, url: `${SITE_BASE}${x.href}` }))),
    ],
  };
}

export function renderToolDetail(id: ToolId, lang: Lang, tools: LiveTools): MaterialRender | null {
  const view = toolView(TOOLS[id], lang, toolsText(lang), tools.live, tools.rates, siteWords(lang));
  if (!view) return null;
  const { text, def } = view;
  const ui = text.ui;
  const result = runTool(def, view.values, tools.rates, text, lang) ?? [];
  const blocks = [
    section('values', ui.inputs, definitions(activeInputs(def, view.values).map((i) => [fieldLabel(text, i.id), printInput(def, i.id, view.values, text, lang)]))),
    section('result', ui.result, `${definitions(result.map((r) => [r.label, r.value]))}${def.notOffer ? `
    <p>${e(ui.notOffer)}</p>` : ''}
    <p><a href="${localizedPath(lang, 'quote')}">${e(ui.quote)}</a></p>`),
    section('formula', ui.formula, `    <ul>
${view.formula.map((f) => `      <li>${e(f)}</li>`).join('\n')}
    </ul>
    <p>${e(view.texts.formula)}</p>
    <p>${e(ui.source)}:</p>
    <ul>
${view.sources.map((s) => `      <li>${s.href ? `<a href="${e(s.href)}"${s.internal ? '' : ' rel="noopener"'}>${e(s.name)}</a>` : e(s.name)}</li>`).join('\n')}
    </ul>`),
    ...view.charts.map((c, i) => section(`table-${i + 1}`, c.title, chartTable(c))),
    section('notes', ui.notes, `    <ul>
${view.texts.notes.map((n) => `      <li>${e(n)}</li>`).join('\n')}
    </ul>`),
    ...(view.others.length ? [section('more', ui.other, `${toolList(view.others)}
    <p><a href="${toolsIndexPath(lang)}">${e(ui.all)}</a></p>`)] : []),
  ];
  return {
    meta: { title: view.title, description: view.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath: view.canonicalPath,
    hreflangTags: materialHreflang(view.alternates),
    bodyHtml: `
${renderBreadcrumbs(lang, view.crumbs)}
  <header>
    <h1>${e(view.h1)}</h1>
    <p>${e(view.lead)}</p>
  </header>
${blocks.join('\n')}
${ctaBlock(lang, ui.ctaTitle, ui.ctaText, ui.contact)}
${renderFooterLinks(lang)}
`,
    jsonLd: [breadcrumbSchema(lang, view.crumbs.map((c) => ({ name: c.label, path: c.href })))],
  };
}

export function renderToolRoute(route: ParsedRoute, tools: LiveTools): MaterialRender | null {
  if (route.type === 'tools-index') return renderToolsIndex(route.lang, tools);
  if (route.type === 'tool-detail' && route.toolId) return renderToolDetail(route.toolId, route.lang, tools);
  return null;
}

/** The link below an article to the calculator of its topic; null while that calculator is not live. */
export function articleToolLink(lang: Lang, translationId: string | null | undefined, live: readonly ToolId[]): { label: string; name: string; href: string } | null {
  const id = articleTool(translationId, live);
  if (!id) return null;
  const text = toolsText(lang);
  return { label: text.ui.article, name: text.tools[id].name, href: toolPath(lang, id) };
}

/** Menu links of the tools that are live: the calculators, the free drawing check, the bend data, replacement parts, design offices. */
export const toolMenuLinks = (lang: Lang, tools: LiveTools): Array<{ href: string; label: string }> => [
  ...(tools.live.length > 0 ? [{ href: toolsIndexPath(lang), label: toolsText(lang).ui.nav }] : []),
  ...(tools.drawingCheck ? [{ href: drawingCheckPath(lang), label: drawingCheckText(lang).ui.nav }] : []),
  ...(tools.bendData ? [{ href: bendDataPath(lang), label: bendDataText(lang).ui.nav }] : []),
  ...(tools.replacementParts ? [{ href: replacementPath(lang), label: replacementText(lang).ui.nav }] : []),
  ...(tools.designOffices ? [{ href: designOfficesPath(lang), label: designOfficesText(lang).ui.nav }] : []),
];

/** The links after the Education link of the page's link list; the body unchanged when that link is not in it. Only
 *  called while a tool is live. */
export function withMenuLinks(bodyHtml: string, educationHref: string, links: ReadonlyArray<{ href: string; label: string }>): string {
  const at = bodyHtml.lastIndexOf(`        <li><a href="${educationHref}"`);
  const end = at < 0 ? -1 : bodyHtml.indexOf('</li>\n', at);
  if (end < 0) return bodyHtml;
  const cut = end + '</li>\n'.length;
  return `${bodyHtml.slice(0, cut)}${links.map((x) => `        <li><a href="${x.href}">${e(x.label)}</a></li>\n`).join('')}${bodyHtml.slice(cut)}`;
}
