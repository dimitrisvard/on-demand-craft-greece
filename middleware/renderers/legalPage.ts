// Crawler documents of the two legal pages without a content_pages row (rebuild Phase 4, step p4-misc-pages):
// /{lang}/cookie-policy and /{lang}/terms. Used by the Worker (workers/site/src/seo/handler.ts) and middleware.ts,
// so both answer the same bytes; the React pages (src/pages/CookiePolicy.tsx, src/pages/TermsPage.tsx) render the
// same H1 and H2s from middleware/labels/legalLabels.ts.
import { DEFAULT_IMAGE, SITE_BASE, type Lang, type PageMeta } from '../types';
import { t } from '../i18n';
import { buildHreflangTags } from '../inject';
import { breadcrumbSchema } from '../schema';
import { legalPath } from '../legal';
import { COMPANY } from '../company';
import { withBrand } from '../titles';
import { COOKIE_POLICY_UPDATED, cookieTables, formatLegalDate, legalCopy, type CookieTableRow } from '../labels/legalLabels';
import { escapeHtml, renderBreadcrumbs, renderFooterLinks } from './common';

export type LegalStaticType = 'cookie-policy' | 'terms';

export interface LegalStaticDocument {
  meta: PageMeta;
  canonicalPath: string;
  hreflangTags: string;
  jsonLd: string[];
  bodyHtml: string;
  /** robots meta content; the terms placeholder is noindex until the owner supplies the text (M-16). */
  robots: string;
}

function table(caption: string, cols: [string, string, string], rows: CookieTableRow[]): string {
  const head = cols.map((c) => `<th scope="col">${escapeHtml(c)}</th>`).join('');
  const body = rows.map((r) => `      <tr><td><code>${escapeHtml(r.name)}</code></td><td>${escapeHtml(r.purpose)}</td><td>${escapeHtml(r.duration)}</td></tr>`).join('\n');
  return `    <table>
      <caption>${escapeHtml(caption)}</caption>
      <thead><tr>${head}</tr></thead>
      <tbody>
${body}
      </tbody>
    </table>`;
}

function cookieBody(lang: Lang, canonicalPath: string): { bodyHtml: string; crumbs: Array<{ label: string; href: string }> } {
  const { cookie: c, layout } = legalCopy(lang);
  const tables = cookieTables(lang);
  const cols: [string, string, string] = [c.colName, c.colPurpose, c.colDuration];
  const crumbs = [{ label: t(lang, 'home', 'Home'), href: `/${lang}` }, { label: c.h1, href: canonicalPath }];
  const bodyHtml = `
  <header>
    <h1>${escapeHtml(c.h1)}</h1>
    <p>${escapeHtml(layout.updated)}: <time datetime="${COOKIE_POLICY_UPDATED}">${escapeHtml(formatLegalDate(lang, COOKIE_POLICY_UPDATED))}</time></p>
    <p>${escapeHtml(c.intro)}</p>
  </header>
${renderBreadcrumbs(lang, crumbs)}
  <section>
    <h2>${escapeHtml(c.necessaryH2)}</h2>
    <p>${escapeHtml(c.necessaryText)}</p>
${table(c.necessaryH2, cols, tables.necessary)}
  </section>
  <section>
    <h2>${escapeHtml(c.analyticsH2)}</h2>
    <p>${escapeHtml(c.analyticsText)}</p>
    <p>${escapeHtml(c.analyticsRestricted)}</p>
${table(c.analyticsH2, cols, tables.analytics)}
  </section>
  <section>
    <h2>${escapeHtml(c.changeH2)}</h2>
    <p>${escapeHtml(c.changeText)}</p>
  </section>
  <section>
    <h2>${escapeHtml(c.contactH2)}</h2>
    <p>${escapeHtml(c.contactText)} <a href="${legalPath(lang, 'privacy-policy')}">${escapeHtml(c.privacyLink)}</a>.</p>
  </section>
${renderFooterLinks(lang)}
`;
  return { bodyHtml, crumbs };
}

function termsBody(lang: Lang, canonicalPath: string): { bodyHtml: string; crumbs: Array<{ label: string; href: string }> } {
  const { terms: c } = legalCopy(lang);
  const crumbs = [{ label: t(lang, 'home', 'Home'), href: `/${lang}` }, { label: c.h1, href: canonicalPath }];
  const bodyHtml = `
  <header>
    <h1>${escapeHtml(c.h1)}</h1>
    <p>${escapeHtml(c.text)}</p>
  </header>
${renderBreadcrumbs(lang, crumbs)}
  <section>
    <h2>${escapeHtml(c.contactH2)}</h2>
    <p>${escapeHtml(COMPANY.legalName)}</p>
    <p>${escapeHtml(c.email)}: <a href="mailto:${COMPANY.email}">${COMPANY.email}</a></p>
    <p>${escapeHtml(c.phone)}: <a href="tel:${COMPANY.telephoneE164}">${escapeHtml(COMPANY.telephone)}</a></p>
  </section>
${renderFooterLinks(lang)}
`;
  return { bodyHtml, crumbs };
}

export function legalStaticDocument(lang: Lang, type: LegalStaticType): LegalStaticDocument {
  const canonicalPath = legalPath(lang, type);
  const copy = legalCopy(lang);
  const page = type === 'cookie-policy' ? copy.cookie : copy.terms;
  const { bodyHtml, crumbs } = type === 'cookie-policy' ? cookieBody(lang, canonicalPath) : termsBody(lang, canonicalPath);
  const webPage = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: page.title,
    description: page.description,
    url: `${SITE_BASE}${canonicalPath}`,
    inLanguage: lang,
    ...(type === 'cookie-policy' ? { dateModified: COOKIE_POLICY_UPDATED } : {}),
    isPartOf: { '@type': 'WebSite', name: 'Microns Hub', url: SITE_BASE },
  });
  return {
    meta: { title: withBrand(page.title), description: page.description, ogType: 'website', image: DEFAULT_IMAGE },
    canonicalPath,
    // The placeholder is noindex, so it lists no alternates either.
    hreflangTags: type === 'terms' ? '' : buildHreflangTags((l) => legalPath(l, type)),
    jsonLd: [webPage, breadcrumbSchema(lang, crumbs.map((c) => ({ name: c.label, path: c.href })))],
    bodyHtml,
    robots: type === 'terms' ? 'noindex,follow' : 'index,follow,max-image-preview:large,max-snippet:-1',
  };
}

