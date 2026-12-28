import { Lang, SITE_BASE, ServiceId } from '../types';
import { t } from '../i18n';
import { localizedPath } from '../slugs';
import { SERVICE_IDS } from '../services';
import { escapeHtml, renderFooterLinks } from './common';
import { blogArticlePath } from '../blog';
import { itemListSchema, faqPageSchemaFromRow, breadcrumbSchema } from '../schema';
import { homeCopy, HOME_INDUSTRY_KEYS } from '../labels/homeLabels';
import { DIRECT_MANUFACTURER_TEXT } from '../labels/directManufacturer';
import { imgTag, workshopPhoto } from '../images';
import { MATERIAL_SLUGS, materialPath, materialsIndexPath } from '../data/materialSlugs';
import { materialsText } from '../data/materials-i18n';

// Navigation slugs of the six processes, in menu order, with the i18n keys the React header uses.
const SERVICE_NAV: { id: ServiceId; key: string; label: string; descKey: string; desc: string }[] = [
  { id: 'cnc-machining', key: 'mh_svc_cnc', label: 'CNC machining', descKey: 'mh_svc_cnc_desc', desc: 'Milled and turned parts in metals and plastics, from a single prototype to series.' },
  { id: 'sheet-metal', key: 'mh_svc_sheet', label: 'Sheet metal', descKey: 'mh_svc_sheet_desc', desc: 'Laser cutting, bending and welding for brackets, enclosures and frames.' },
  { id: '3d-printing', key: 'mh_svc_3dp', label: '3D printing', descKey: 'mh_svc_3dp_desc', desc: 'Functional prototypes and small batches in engineering plastics and resins.' },
  { id: 'injection-molding', key: 'mh_svc_im', label: 'Injection molding', descKey: 'mh_svc_im_desc', desc: 'Tooling and molded plastic parts, from bridge tooling to production runs.' },
  { id: 'surface-finishes', key: 'mh_svc_sf', label: 'Surface finishes', descKey: 'mh_svc_sf_desc', desc: 'Anodizing, powder coating, plating and polishing, applied before delivery.' },
  { id: 'rapid-prototyping', key: 'mh_svc_rp', label: 'Rapid prototyping', descKey: 'mh_svc_rp_desc', desc: 'The fastest route from a first design to a part you can test.' },
];

/**
 * Crawler HTML of the home page. Built from the same copy module as the React page
 * (middleware/labels/homeLabels.ts), so H1, H2s and the FAQ match in every language. The guides section
 * lists the newest articles of the language (`guides`: the first three rows of the blog list, the same query and
 * order as React's), so it is printed when the caller passes them.
 */
export function renderHomepage(lang: Lang, guides: ReadonlyArray<{ title: string; slug: string }> = []): { bodyHtml: string; jsonLd: string[] } {
  const c = homeCopy((k, d) => t(lang, k, d));
  const tb = c.titleBlock;
  const services = SERVICE_NAV.filter((s) => (SERVICE_IDS as readonly string[]).includes(s.id));

  const serviceRows = services.map((s) =>
    `      <li><h3><a href="${localizedPath(lang, 'service-detail', s.id)}">${escapeHtml(t(lang, s.key, s.label))}</a></h3><p>${escapeHtml(t(lang, s.descKey, s.desc))}</p></li>`).join('\n');
  const steps = c.steps.items.map((s) => `      <li><h3>${escapeHtml(s.title)}</h3><p>${escapeHtml(s.text)}</p></li>`).join('\n');
  // Each industry by its own section of the industries page (SEO work order Phase 6.2).
  const industries = HOME_INDUSTRY_KEYS.map(([k, d]) => `      <li><a href="${localizedPath(lang, 'industries')}#${k}">${escapeHtml(t(lang, `industry_${k}`, d))}</a></li>`).join('\n');
  const mtext = materialsText(lang);
  const materials = MATERIAL_SLUGS.map((m) => `      <li><a href="${materialPath(m, lang)}">${escapeHtml(mtext.materials[m]?.name ?? m)}</a></li>`).join('\n');
  const faq = c.faq.items.map((f) => `      <dt>${escapeHtml(f.q)}</dt>\n      <dd>${escapeHtml(f.a)}</dd>`).join('\n');
  const quote = localizedPath(lang, 'quote');

  // The part gallery React shows (src/pages/HomePage.tsx PartGallery), same photos, captions as alt text.
  const gallery = ([
    ['milling-turning-52', 600, 800, c.parts.captions.housing],
    ['sheet-metal-fabrication-28', 601, 800, c.parts.captions.trays],
    ['milling-turning-47', 800, 600, c.parts.captions.shaft],
    ['injection-molding-3', 600, 800, c.parts.captions.mould],
    ['sheet-metal-fabrication-24', 601, 800, c.parts.captions.profiles],
    ['milling-turning-44', 600, 800, c.parts.captions.flanges],
  ] as const).map(([name, w, h, caption], i) =>
    `      <li><figure>${imgTag(workshopPhoto(name, w, h), caption, { sizes: i === 0 ? '(min-width: 1024px) 800px, 100vw' : '(min-width: 1024px) 400px, 50vw' })}<figcaption>${escapeHtml(caption)}</figcaption></figure></li>`).join('\n');

  const bodyHtml = `
  <header>
    <h1>${escapeHtml(c.h1)}</h1>
    <p>${escapeHtml(c.lead)}</p>
    <p><a href="${quote}">${escapeHtml(c.ctaQuote)}</a> <a href="${localizedPath(lang, 'our-work')}">${escapeHtml(c.ctaWork)}</a></p>
    <dl>
      <dt>${escapeHtml(tb.drawnBy)}</dt><dd>${escapeHtml(tb.drawnByValue)}</dd>
      <dt>${escapeHtml(tb.checkedBy)}</dt><dd>${escapeHtml(tb.checkedByValue)}</dd>
      <dt>${escapeHtml(tb.madeIn)}</dt><dd>${escapeHtml(tb.madeInValue)}</dd>
      <dt>${escapeHtml(tb.quantity)}</dt><dd>${escapeHtml(tb.quantityValue)}</dd>
    </dl>
  </header>
  <section>
    <h2>${escapeHtml(c.processes.title)}</h2>
    <p>${escapeHtml(c.processes.intro)}</p>
    <ul>
${serviceRows}
    </ul>
    <p><a href="${localizedPath(lang, 'services-index')}">${escapeHtml(c.processes.compare)}</a></p>
  </section>
  <section>
    <h2>${escapeHtml(c.parts.title)}</h2>
    <p>${escapeHtml(`${DIRECT_MANUFACTURER_TEXT[lang]} ${c.parts.intro}`)}</p>
    <ul>
${gallery}
    </ul>
    <p><a href="${localizedPath(lang, 'our-work')}">${escapeHtml(c.parts.more)}</a></p>
  </section>
  <section>
    <h2>${escapeHtml(c.steps.title)}</h2>
    <ol>
${steps}
    </ol>
  </section>
  <section>
    <h2>${escapeHtml(c.industries.title)}</h2>
    <p>${escapeHtml(c.industries.intro)}</p>
    <ul>
${industries}
    </ul>
    <p><a href="${localizedPath(lang, 'industries')}">${escapeHtml(c.industries.all)}</a></p>
  </section>
  <section>
    <h2>${escapeHtml(c.materials.title)}</h2>
    <p>${escapeHtml(c.materials.intro)}</p>
    <ul>
${materials}
    </ul>
    <p><a href="${materialsIndexPath(lang)}">${escapeHtml(c.materials.all)}</a></p>
  </section>
${guides.length ? `  <section>
    <h2>${escapeHtml(c.guides.title)}</h2>
    <ul>
${guides.slice(0, 3).map((g) => `      <li><a href="${blogArticlePath(lang, g.slug)}">${escapeHtml(g.title)}</a></li>`).join('\n')}
    </ul>
    <p><a href="${localizedPath(lang, 'blog-index')}">${escapeHtml(c.guides.all)}</a></p>
  </section>
` : ''}  <section>
    <h2>${escapeHtml(c.faq.title)}</h2>
    <dl>
${faq}
    </dl>
  </section>
  <section>
    <h2>${escapeHtml(c.cta.title)}</h2>
    <p>${escapeHtml(c.cta.text)}</p>
    <p><a href="${quote}">${escapeHtml(c.ctaQuote)}</a> <a href="${localizedPath(lang, 'contact')}">${escapeHtml(c.cta.engineer)}</a></p>
  </section>
${renderFooterLinks(lang)}
`;

  const itemList = itemListSchema(services.map((s) => ({
    name: t(lang, s.key, s.label),
    url: `${SITE_BASE}${localizedPath(lang, 'service-detail', s.id)}`,
  })));
  const faqLd = faqPageSchemaFromRow(c.faq.items.map((f) => ({ question: f.q, answer: f.a })));

  // The Organization node is added by the handler on every page (one per page).
  const crumbs = breadcrumbSchema(lang, [{ name: t(lang, 'home', 'Home'), path: localizedPath(lang, 'homepage') }]);
  return { bodyHtml, jsonLd: [itemList, crumbs, ...(faqLd ? [faqLd] : [])] };
}
