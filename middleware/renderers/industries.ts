import { Lang, SITE_BASE } from '../types';
import { t } from '../i18n';
import { localizedPath } from '../slugs';
import { itemListSchema, breadcrumbSchema } from '../schema';
import { contentPageView } from '../labels/contentPageLabels';
import { renderContentView } from './contentPage';

/**
 * Industries page without a content_pages row (REST failure or unpublished). Built from the same view model
 * the React page renders with no row (middleware/labels/contentPageLabels.ts): H1, lead and one H2 per
 * industry from the i18n keys, each with its anchor, then the closing band.
 */
export function renderIndustries(lang: Lang): { bodyHtml: string; jsonLd: string[] } {
  const self = localizedPath(lang, 'industries');
  const view = contentPageView('industries', null, lang, (k, d) => t(lang, k, d));
  const { bodyHtml, crumbs } = renderContentView(lang, view, self);

  const jsonLd = [
    itemListSchema(view.nav.map((n) => ({ name: n.title, url: `${SITE_BASE}${self}#${n.id}` }))),
    breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href }))),
  ];

  return { bodyHtml, jsonLd };
}
