import { encodePath, escapeHtml } from '../inject.js';
import { Lang } from '../types.js';
import { t } from '../i18n.js';
import { localizedPath } from '../slugs.js';
import { SERVICES, SERVICE_IDS } from '../services.js';
import { legalLine } from '../company.js';
import { siteNavGroups } from '../nav.js';

export { escapeHtml };

/** The site logo, the same file as React's header and footer (src/design/components/SiteHeader.tsx). */
export const SITE_LOGO = '/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png';

/** The list of all pages at the end of the Worker HTML; the menu button of the first header leads there (firstHeader.ts). */
export const SITE_NAV_ID = 'mh-site-nav';

/**
 * The site-wide navigation of the Worker HTML: the same link set as React's header and footer (middleware/nav.ts),
 * in the page's language (SEO work order 2026-12-15, Phase 5.1), then the legal-entity line.
 */
export function renderFooterLinks(lang: Lang): string {
  const groups = siteNavGroups(lang)
    .map((g) => {
      const lis = g.links
        .map((l) => `        <li><a href="${encodePath(l.href)}"${l.hreflang ? ` hreflang="${l.hreflang}"` : ''}>${escapeHtml(l.label)}</a></li>`)
        .join('\n');
      return `      <li>${escapeHtml(g.title)}\n      <ul>\n${lis}\n      </ul>\n      </li>`;
    })
    .join('\n');
  const home = `      <li><a href="${localizedPath(lang, 'homepage')}">Microns Hub</a></li>`;
  // Legal-entity line surfaces company identity to plain-curl / link-preview
  // bots that don't execute the React Footer (confirmed facts, middleware/company.ts).
  const legal = `  <p class="legal">${escapeHtml(legalLine())}</p>`;
  // The logo React's header and footer show (SiteFooter: same file, alt "Microns Hub").
  const logo = `  <p><img src="${SITE_LOGO}" alt="Microns Hub" width="180" height="42" loading="lazy" decoding="async" /></p>`;
  return `${logo}\n  <nav id="${SITE_NAV_ID}" aria-label="site">\n    <ul>\n${home}\n${groups}\n    </ul>\n  </nav>\n${legal}`;
}

/** Render a compact list of service links, used on homepage + services index. */
export function renderServicesList(lang: Lang): string {
  const items = SERVICE_IDS.map((id) => {
    const svc = SERVICES[id];
    const title = t(lang, `service_${svc.translationKey}_hero_title`,
      t(lang, `service_${svc.translationKey}_title`, id));
    const subtitle = t(lang, `service_${svc.translationKey}_hero_subtitle`, '');
    const description = t(lang, `seo_${svc.seoKeyBase}_description`, subtitle);
    return `      <li>
        <a href="${localizedPath(lang, 'service-detail', id)}">
          <strong>${escapeHtml(title)}</strong>
        </a>
        <p>${escapeHtml(description)}</p>
      </li>`;
  }).join('\n');
  return `    <ul>\n${items}\n    </ul>`;
}

/** Render breadcrumb HTML (separate from the JSON-LD version). */
export function renderBreadcrumbs(lang: Lang, crumbs: { label: string; href: string }[]): string {
  const parts = crumbs.map((c, i) => {
    const last = i === crumbs.length - 1;
    return last
      ? `<span aria-current="page">${escapeHtml(c.label)}</span>`
      : `<a href="${c.href}">${escapeHtml(c.label)}</a>`;
  }).join(' &rsaquo; ');
  return `  <nav aria-label="breadcrumb"><p>${parts}</p></nav>`;
}
