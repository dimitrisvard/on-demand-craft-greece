// Rebuild step p4-content-pages: content pages from content_pages (about, contact, our-work, industries,
// education, legal pages). The React pages (src/components/content/ContentPageLayout.tsx) and the Worker
// renderers (middleware/renderers/contentPage.ts, simplePage.ts, industries.ts) build their body from one view
// model (middleware/labels/contentPageLabels.ts). These tests pin the crawler HTML to that model in all 14
// languages (H1 and ordered H2s, work order 2.3) and pin the rule 8 behaviour of the content pages.
import { describe, expect, it } from 'vitest';
import rest from './fixtures/seo/rest.json';
import { LANGUAGES, type ContentPageSlug, type Lang } from '../../../middleware/types';
import { t } from '../../../middleware/i18n';
import { renderContentFromRow, legalView, LEGAL_CONTENT_SLUGS, type ContentPageRow } from '../../../middleware/renderers/contentPage';
import { localizedContentSlug } from '../../../middleware/slugs';
import { renderSimplePage } from '../../../middleware/renderers/simplePage';
import { renderIndustries } from '../../../middleware/renderers/industries';
import {
  CONTENT_PAGE_LABELS, COMPANY, OSM_URL, contentHeadMeta, contentPageH2s, contentPageView, parseMeta,
  CONTENT_CLAIM_RES, stripContentClaims, fitDescription,
} from '../../../middleware/labels/contentPageLabels';
import { hasUnconfirmedClaim, stripUnconfirmed } from '../../../middleware/labels/claimFilter';

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const tagTexts = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))]
  .map((m) => decode(m[1].replace(/<[^>]+>/g, '').trim()));

// Full content_pages rows recorded in the SEO fixture (several slugs and languages).
const rows = Object.entries(rest as Record<string, unknown>)
  .filter(([url]) => url.includes('/rest/v1/content_pages?or='))
  .flatMap(([, v]) => {
    const body = (v as { body?: unknown }).body ?? v;
    return Array.isArray(body) ? body : [];
  })
  .filter((r) => r && typeof r === 'object' && Array.isArray((r as { sections?: unknown }).sections)) as ContentPageRow[];

const tr = (lang: Lang) => (k: string, d: string) => t(lang, k, d);

describe('content pages: crawler HTML follows the shared view model', () => {
  it('has recorded rows for the redesigned slugs', () => {
    const slugs = new Set(rows.map((r) => r.slug));
    for (const s of ['about', 'contact', 'our-work', 'industries', 'education']) expect(slugs.has(s), s).toBe(true);
  });

  it('H1 and ordered H2s equal the view model for every recorded row', () => {
    for (const row of rows) {
      const lang = row.language as Lang;
      const slug = row.slug as ContentPageSlug;
      const base = contentPageView(slug, row, lang, tr(lang));
      // Legal pages: no FAQ, related links under the legal "Related pages" heading (same as the React legal page).
      const view = LEGAL_CONTENT_SLUGS.has(slug) ? legalView(lang, base, row as ContentPageRow) : base;
      const html = renderContentFromRow(lang, row, slug).bodyHtml;
      expect(tagTexts(html, 'h1'), `${slug}/${lang}`).toEqual([view.h1]);
      expect(tagTexts(html, 'h2'), `${slug}/${lang}`).toEqual(contentPageH2s(view));
    }
  });

  it('without a row: about, contact, our work and industries match the view model in all 14 languages', () => {
    for (const lang of LANGUAGES) {
      for (const slug of ['about', 'contact', 'our-work'] as const) {
        const view = contentPageView(slug, null, lang, tr(lang));
        const html = renderSimplePage(lang, slug).bodyHtml;
        expect(view.h1, `${slug}/${lang}`).not.toBe('');
        expect(tagTexts(html, 'h1'), `${slug}/${lang}`).toEqual([view.h1]);
        expect(tagTexts(html, 'h2'), `${slug}/${lang}`).toEqual(contentPageH2s(view));
      }
      const view = contentPageView('industries', null, lang, tr(lang));
      const html = renderIndustries(lang).bodyHtml;
      expect(tagTexts(html, 'h1')).toEqual([view.h1]);
      expect(tagTexts(html, 'h2')).toEqual(contentPageH2s(view));
      expect(view.nav.length).toBeGreaterThanOrEqual(8);
      for (const n of view.nav) expect(html).toContain(`<section id="${n.id}">`);
    }
  });

  it('never ships stock pictures; industries get stable anchors', () => {
    for (const row of rows) {
      const html = renderContentFromRow(row.language as Lang, row, row.slug as ContentPageSlug).bodyHtml;
      expect(html, `${row.slug}/${row.language}`).not.toMatch(/unsplash|lovable-uploads\/(?!a27a8329-2c4a-4b05-b1c4-b200b903617e)[0-9a-f]{8}/);
    }
    const ind = rows.find((r) => r.slug === 'industries' && r.language === 'en')!;
    const view = contentPageView('industries', ind, 'en', tr('en'));
    expect(view.nav.map((n) => n.id).slice(0, 4)).toEqual(['aerospace', 'automotive', 'medical', 'robotics']);
    for (const s of view.sections) if (s.kind === 'industry') expect(s.photo?.src).toMatch(/^\/images\/workshop\//);
  });
});

describe('content pages: rule 8', () => {
  it('drops supplier-network, reply-time and "not a production facility" text', () => {
    for (const s of [
      'The Heraklion office is not a production facility.', 'Das Büro in Heraklion ist keine Fertigungsstätte.',
      'No minimum order, same-day pricing response on standard parts.', 'You get a reply within one working day.',
      'Wir antworten innerhalb eines Werktages.', 'Odpovíme do jednoho pracovního dne.',
      'Nous répondons dans la journée ouvrée.', 'Synpunkter arbetsdagen efter CAD-uppladdning.',
      'Statt reiner Marktplatz-Algorithmenlogik.', 'Zarządzamy kwalifikowaną siecią dostawców.',
      'Roughly 40% of our orders are prototypes.', 'Monday to Friday 09:00–18:00.', 'We answer within a week.',
      'Standardgeometrie in gängigen Werkstoffen: derselbe Werktag.', 'Email us with subject "Supplier application".',
    ]) expect(hasUnconfirmedClaim(s), s).toBe(true);
    // An ordinal is not a sentence end: the whole lead-time sentence is dropped, no fragment is left.
    expect(stripUnconfirmed('Wir halten Termine. Bei 7 Werktagen wird am 7. Werktag versandt. Danke.')).toBe('Wir halten Termine. Danke.');
    for (const s of ['Microns Hub is a direct manufacturer.', 'Aluminium 6061-T6 machines well.']) expect(hasUnconfirmedClaim(s), s).toBe(false);
  });

  it('marketing pages carry no unconfirmed claim in lead, paragraphs, list items and FAQ answers', () => {
    for (const row of rows.filter((r) => !['legal-notice', 'privacy-policy', 'home'].includes(r.slug))) {
      const lang = row.language as Lang;
      const view = contentPageView(row.slug, row, lang, tr(lang));
      const texts: string[] = [view.lead];
      for (const s of view.sections) {
        if (s.kind === 'prose' || s.kind === 'industry') texts.push(...s.paragraphs);
        if (s.kind === 'list') texts.push(...s.items.map((i) => i.description));
        if (s.kind === 'faq') texts.push(...s.items.map((i) => i.answer));
        if (s.kind === 'table') texts.push(...s.rows.flat());
      }
      for (const text of texts) expect(hasUnconfirmedClaim(text), `${row.slug}/${lang}: ${text}`).toBe(false);
    }
  });

  it('about: where parts are made, company identifiers from FACTS and an OpenStreetMap link (no iframe)', () => {
    const about = rows.find((r) => r.slug === 'about' && r.language === 'en')!;
    const html = renderContentFromRow('en', about, 'about').bodyHtml;
    for (const v of [COMPANY.legalName, COMPANY.vat, COMPANY.gemi, 'direct manufacturer']) expect(html).toContain(v);
    expect(html).toContain(OSM_URL.replace(/&/g, '&amp;'));
    expect(html).not.toMatch(/<iframe|maps\.google|google\.com\/maps/);
  });

  it('contact: short page with the three contact blocks, no reply-time promise and no office hours', () => {
    for (const lang of LANGUAGES) {
      const row = rows.find((r) => r.slug === 'contact' && r.language === lang) ?? null;
      const view = contentPageView('contact', row, lang, tr(lang));
      expect(view.sections.slice(0, 3).map((s) => s.kind)).toEqual(['message', 'price', 'direct']);
      expect(view.cta).toBeNull();
      expect(view.lead).toBe(CONTENT_PAGE_LABELS[lang].contactLead);
    }
    const de = rows.find((r) => r.slug === 'contact' && r.language === 'de');
    if (de) {
      const html = renderContentFromRow('de', de, 'contact').bodyHtml;
      expect(html).not.toMatch(/Werktag|24 Stunden|Mo(ntag)?\s*[–-]\s*Fr/);
    }
  });

  it('our work: anonymised note, no lead times or quantities while case figures are unconfirmed', () => {
    expect(parseMeta('Process: 5-axis CNC · Material: Al 6061-T6 · Qty: 25 · Lead time: 6 days')).toEqual([
      { label: 'Process', value: '5-axis CNC' }, { label: 'Material', value: 'Al 6061-T6' },
      { label: 'Qty', value: '25' }, { label: 'Lead time', value: '6 days' },
    ]);
    const ow = rows.find((r) => r.slug === 'our-work' && r.language === 'en');
    const row = ow ?? ({
      slug: 'our-work', language: 'en', h1: 'Our Work', lead_paragraph: '', faq: [], cross_links: [],
      sections: [{ type: 'cards', h2: 'Case Studies', cards: [{ title: 'Robotics — Base plate', description: 'Batch of 25. Delivered in 6 working days.', meta: 'Process: 5-axis CNC · Material: Al 6061-T6 · Qty: 25 · Lead time: 6 days' }] }],
    } as unknown as ContentPageRow);
    const view = contentPageView('our-work', row, 'en', tr('en'));
    const cases = view.sections.find((s) => s.kind === 'cases');
    // SEO work order Phase 6.2 (default answer): shown as example projects, no "every project above" list.
    expect(cases && cases.kind === 'cases' && cases.note).toBe(CONTENT_PAGE_LABELS.en.examplesNote);
    expect(cases && cases.title).toBe('Example projects');
    expect(view.lead).toBe(CONTENT_PAGE_LABELS.en.ourWorkLead);
    expect(view.sections.some((s) => s.kind === 'list')).toBe(false);
    if (cases && cases.kind === 'cases') {
      for (const c of cases.cases) {
        expect(c.description).toBe('');
        for (const f of c.fields) expect(f.value).not.toMatch(/^\d[\d.,\s]*$|days?|weeks?/);
      }
    }
    expect(view.sections.some((s) => s.kind === 'table')).toBe(false);
    expect(view.sections.some((s) => s.kind === 'gallery')).toBe(true);
  });

  it('head title and description are filtered and agree with the visible fallback', () => {
    const about = rows.find((r) => r.slug === 'about' && r.language === 'en')!;
    const head = contentHeadMeta('about', about, 'en')!;
    expect(hasUnconfirmedClaim(head.title)).toBe(false);
    expect(head.description).not.toBe('');
    expect(hasUnconfirmedClaim(head.description)).toBe(false);
    expect(contentHeadMeta('legal-notice', { title: 'Legal Notice', meta_description: 'Partner data processors.' })!.description).toBe('Partner data processors.');
  });
});

describe('content page labels', () => {
  it('are complete in all 14 languages', () => {
    const keys = Object.keys(CONTENT_PAGE_LABELS.en) as (keyof typeof CONTENT_PAGE_LABELS.en)[];
    for (const lang of LANGUAGES) {
      const L = CONTENT_PAGE_LABELS[lang];
      expect(L, lang).toBeTruthy();
      for (const k of keys) expect(typeof L[k] === 'string' && L[k].length > 0, `${lang}.${k}`).toBe(true);
      expect(L.whoText.includes('{name}'), `${lang}.whoText`).toBe(true);
      if (lang !== 'en') expect(L.whereText, lang).not.toBe(CONTENT_PAGE_LABELS.en.whereText);
      for (const k of keys) expect(hasUnconfirmedClaim(L[k]), `${lang}.${k}`).toBe(false);
    }
  });
});

// Review fixes (p4-content-pages-review): content-page-only rule 8 patterns, one company-details source on the
// about page, breadcrumbs on the localized URL.
describe('content pages: review fixes', () => {
  const contentClaim = (x: string) => hasUnconfirmedClaim(x) || CONTENT_CLAIM_RES.some((re) => re.test(x));

  it('drops tolerance promises, payment terms, discounts, sponsorship, free DFM review and market figures', () => {
    for (const x of [
      'We handle tolerances to ISO 2768-f and H7/h6 fits on bearing seats.', 'Cross tolerance ±0,05 mm.',
      'PO with NET30/NET60 invoicing.', 'Zahlungsziel 30/60 für institutionelle Rechnungsstellung.',
      'Formula Student teams get educational pricing on all orders.', 'Sponsorship arrangements are available.',
      'Wir bieten Sonderkonditionen für Forschungslabore.', 'Nous proposons des tarifs préférentiels.',
      'Objemové slevy od 25 ks.', 'Upload a CAD file for a free DFM review and quote.',
      'Bezplatné DFM komentáře.', 'Our customers span 11 manufacturing-intensive industries.',
      'Microns Hub fertigt für Teams aus 11 fertigungsintensiven Branchen.', 'Across more than 20 European countries.',
      'Spain is one of our largest markets by volume.', 'This is our highest-volume segment by part count.',
      'Tarifas preferentes y condiciones de pago', 'Tarifas preferenciais e condições de pagamento',
      'Tariffe preferenziali e condizioni di pagamento', 'Voorkeurstarieven en betalingsvoorwaarden',
      'Stawki preferencyjne i warunki płatności', 'Fortrinstakster og betalingsbetingelser', 'Etuhinnoittelu ja maksuehdot',
      'Fortrinnsbetingelser for utdanning', 'Minőség, minősítések és dokumentáció',
    ]) expect(contentClaim(x), x).toBe(true);
    for (const x of [
      'Microns Hub is a direct manufacturer.', 'Typical parts: structural brackets and avionics housings.',
      'Standard materials include aluminium 6061-T6 and titanium Grade 5.', 'Weight-reduction pocketing.',
      'Every quote is owned by a mechanical engineer who flags DFM issues.', 'No minimum order quantity.',
    ]) expect(contentClaim(x), x).toBe(false);
    expect(stripContentClaims('Typical parts: brackets. We handle tolerances to ISO 2768-f. Aluminium is common.'))
      .toBe('Typical parts: brackets. Aluminium is common.');
  });

  it('a lead paragraph used as head description is cut at a sentence end, at most 160 characters', () => {
    const a = 'Universities operate on different rules than commercial customers, with semester deadlines and procurement.';
    const b = 'Projects often scale from a single prototype to a small batch.';
    expect(fitDescription(`${a} ${b}`)).toBe(a);
    expect(fitDescription(a)).toBe(a);
    expect(fitDescription('x'.repeat(170) + '.')).toBe('');
  });

  it('marketing pages carry none of these claims (all recorded rows, head included)', () => {
    for (const row of rows.filter((r) => !['legal-notice', 'privacy-policy', 'home'].includes(r.slug))) {
      const lang = row.language as Lang;
      const view = contentPageView(row.slug, row, lang, tr(lang));
      const texts: string[] = [view.lead, ...contentPageH2s(view)];
      for (const sec of view.sections) {
        if (sec.kind === 'prose' || sec.kind === 'industry') texts.push(...sec.paragraphs);
        if (sec.kind === 'list') texts.push(...sec.items.flatMap((i) => [i.term, i.description]));
        if (sec.kind === 'cards') texts.push(...sec.cards.flatMap((c) => [c.title, c.description, c.meta]));
        if (sec.kind === 'audience') texts.push(...sec.items.map((i) => i.text));
        if (sec.kind === 'faq') texts.push(...sec.items.flatMap((i) => [i.question, i.answer]));
        if (sec.kind === 'table') texts.push(...sec.rows.flat());
      }
      const head = contentHeadMeta(row.slug, row, lang);
      if (head) texts.push(head.title, head.description);
      for (const text of texts.filter(Boolean)) {
        for (const sentence of text.split(/(?<=[.!?])\s+/)) expect(contentClaim(sentence), `${row.slug}/${lang}: ${sentence}`).toBe(false);
      }
    }
  });

  it('about: the row\'s company-facts table gives way to the confirmed company details block', () => {
    const about = rows.find((r) => r.slug === 'about' && r.language === 'en')!;
    const view = contentPageView('about', about, 'en', tr('en'));
    expect(view.sections.filter((x) => x.kind === 'table').some((x) => x.kind === 'table' && x.rows.flat().join(' ').includes(COMPANY.gemi))).toBe(false);
    expect(view.sections.filter((x) => x.kind === 'company')).toHaveLength(1);
  });

  it('breadcrumb JSON-LD points at the localized page URL', () => {
    for (const row of rows.filter((r) => r.language !== 'en' && r.slug !== 'home')) {
      const lang = row.language as Lang;
      const { jsonLd } = renderContentFromRow(lang, row, row.slug as ContentPageSlug);
      const path = `/${lang}/${localizedContentSlug(lang, row.slug as ContentPageSlug, row.localized_slug ?? null)}`;
      const crumbLd = jsonLd.find((j) => j.includes('BreadcrumbList'))!;
      expect(crumbLd, `${row.slug}/${lang}`).toContain(`${path}"`);
      if (path !== `/${lang}/${row.slug}`) expect(crumbLd, `${row.slug}/${lang}`).not.toContain(`/${lang}/${row.slug}"`);
    }
  });
});

describe('content pages: claims found in the nb, hu, cs and sv education rows', () => {
  it('drops a statement that the Heraklion office is not a production facility, in any language', () => {
    for (const s of [
      'Hovedkontoret vårt i Heraklion er ikke en produksjonsanlegg — det er der ingeniørteamene sitter.',
      'Naše centrála v Heraklionu není výrobním závodem — sídlí tam inženýrský tým.',
      'Our Heraklion office is not a production facility.',
      'Unser Büro ist keine Produktionsstätte.',
    ]) expect(stripContentClaims(s), s).toBe('');
  });
  it('keeps ordinary sentences that only say "not" near a manufacturing word', () => {
    const s = 'You do not need to manufacture extras "for volume" — ask for the one part you need.';
    expect(stripContentClaims(s)).toBe(s);
  });
  it('drops sponsorship offers in Hungarian and Swedish', () => {
    expect(stripContentClaims('Szponzorálnák a Formula Student csapatunkat?')).toBe('');
    expect(stripContentClaims('Vi svarar med villkoren och diskuterar sponsring om det är relevant.')).toBe('');
  });
});
