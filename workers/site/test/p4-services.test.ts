// Rebuild step p4-services: services index and service page templates.
// The React pages (src/pages/Services.tsx, src/pages/ServicePage.tsx) and the Worker renderers build their
// body from the same view model (middleware/labels/servicePageLabels.ts). These tests pin the crawler HTML to
// that model in all 14 languages (H1 and ordered H2s, work order 2.3) and pin the rule 8 filter.
import { describe, expect, it } from 'vitest';
import rest from './fixtures/seo/rest.json';
import { LANGUAGES, SERVICE_IDS, type Lang, type ServiceId } from '../../../middleware/types';
import { t } from '../../../middleware/i18n';
import { renderServiceDetail } from '../../../middleware/renderers/serviceDetail';
import { renderServicesIndex } from '../../../middleware/renderers/servicesIndex';
import { labelsFor, serviceDetailView, serviceHeadMeta, servicesIndexView, SERVICE_LINES, SERVICE_PAGE_LABELS } from '../../../middleware/labels/servicePageLabels';
import { getMeta } from '../../../middleware/meta';
import { cleanFaq, cleanTitle, dropClaimItems, hasUnconfirmedClaim, stripUnconfirmed } from '../../../middleware/labels/claimFilter';

type Row = Parameters<typeof renderServiceDetail>[2] & object;

const restRows = Object.entries(rest as Record<string, unknown>)
  .filter(([url]) => url.includes('/rest/v1/service_pages?'))
  .flatMap(([, v]) => (Array.isArray(v) ? v : [v])) as Array<Record<string, unknown>>;
const cncEn = restRows.find((r) => r.slug === 'cnc-machining' && r.language === 'en') as unknown as NonNullable<Row>;

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const tagTexts = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))]
  .map((m) => decode(m[1].replace(/<[^>]+>/g, '').trim()));

const sampleRow = {
  slug: 'cnc-machining', language: 'en', localized_slug: null, title: 'T', meta_description: 'M',
  h1: 'CNC machining service', tagline: 'Prototypes in 5 working days', lead_paragraph:
    'We mill and turn parts up to 1,000 mm. Prototype parts ship in 5 working days. Our partner network holds ISO 9001.',
  capabilities: [{ label: '3-axis milling', detail: 'Plates and housings.' }, { label: 'Swiss turning', detail: 'Available through partners.' }],
  applications: [{ name: 'Enclosures', description: 'Aluminium housings.' }],
  materials: [{ material: 'Aluminium', grade: '6082-T6', properties: 'Light. Matches Protolabs.', uses: 'Housings' }],
  tolerances: [{ spec: 'General tolerance', value: 'ISO 2768-m', notes: 'Default.' }],
  process_steps: [{ step: 1, title: 'Upload', description: 'Send CAD.' }],
  lead_times: [{ tier: 'Prototype', quantity_range: '1-5', working_days: '5 days' }],
  faq: [{ question: 'How fast?', answer: 'Prototypes ship in 3 working days.' }, { question: 'Formats?', answer: 'STEP is best. We reply within the same working day.' }],
  differentiators: [{ title: 'Price guarantee via producer network', description: 'x' }],
  cross_links: [{ slug: 'sheet-metal', label: 'Sheet', description: 'Flat parts.' }, { slug: 'zz-unknown', label: 'Gone', description: 'x' }],
};

describe('claim filter (rule 8)', () => {
  it('drops lead-time, network, certification, competitor and reply-time sentences in several languages', () => {
    for (const s of [
      'Prototype parts ship in 5 working days.', 'Prototypen in 5 Werktagen.', 'Livraison en 3 jours ouvrés.',
      'We work with a supplier network.', 'Wir arbeiten mit Partnern.', 'ISO 9001:2015 certified.', 'EN 10204 3.1 certificates.',
      'Cheaper than Xometry.', 'We reply within the same working day.', 'Toimitus 5 työpäivässä.', 'Dodání do 5 dnů.',
      'For standard geometries you get an instant price.', 'A part that costs €80 at quantity 1.',
    ]) expect(hasUnconfirmedClaim(s), s).toBe(true);
    for (const s of ['Standard tolerance is ISO 2768-m.', 'Milling up to 1,000 × 500 × 350 mm.', 'Fine finish Ra 0.8 µm.', 'Turning up to 450 mm diameter.'])
      expect(hasUnconfirmedClaim(s), s).toBe(false);
  });

  it('keeps the clean sentences of a paragraph and drops whole items that carry a claim', () => {
    expect(stripUnconfirmed(sampleRow.lead_paragraph)).toBe('We mill and turn parts up to 1,000 mm.');
    expect(dropClaimItems(sampleRow.capabilities, ['label', 'detail']).map((c) => c.label)).toEqual(['3-axis milling']);
    expect(cleanFaq(sampleRow.faq)).toEqual([{ question: 'Formats?', answer: 'STEP is best.' }]);
  });
});

describe('service page: crawler HTML follows the shared view model', () => {
  it('renders only confirmed sections, in order, and no lead times, steps or differentiators', () => {
    const { bodyHtml, jsonLd } = renderServiceDetail('en', 'cnc-machining', sampleRow);
    expect(tagTexts(bodyHtml, 'h1')).toEqual(['CNC machining service']);
    // SEO work order Phase 6.2: headings that carry the page's term (middleware/labels/serviceHeadings.ts)
    expect(tagTexts(bodyHtml, 'h2')).toEqual(['What our CNC machining service covers', 'CNC milling and turning capabilities', 'Materials for CNC machining', 'CNC machining tolerances and surface finish', 'Typical CNC machined parts', 'CNC machining questions', 'Related services', 'Have a drawing ready?']);
    for (const banned of ['5 working days', 'Lead times', 'How it works', 'Why Microns Hub', 'partner', 'network', 'Protolabs', 'Swiss turning', 'zz-unknown'])
      expect(bodyHtml.toLowerCase()).not.toContain(banned.toLowerCase());
    expect(bodyHtml).toContain('href="/en/services/sheet-metal"');
    expect(bodyHtml).toContain('href="/en/industries"');
    expect(bodyHtml).toContain('href="/en/quote"');
    expect(bodyHtml).toContain('<dt>Processes</dt><dd>3-axis milling</dd>');
    const faqLd = jsonLd.map((j) => JSON.parse(j)).find((j) => j['@type'] === 'FAQPage');
    expect(faqLd.mainEntity).toHaveLength(1);
  });

  it('H1 and ordered H2s equal the React page model in all 14 languages (fixture row and no row)', () => {
    for (const lang of LANGUAGES) {
      for (const id of SERVICE_IDS) {
        for (const row of [id === 'cnc-machining' && lang === 'en' ? cncEn : { ...sampleRow, slug: id }, null]) {
          const view = serviceDetailView(id, row, labelsFor(lang), (k, d) => t(lang, k, d));
          const { bodyHtml } = renderServiceDetail(lang, id as ServiceId, row as never);
          expect(tagTexts(bodyHtml, 'h1'), `${lang} ${id}`).toEqual([view.h1]);
          expect(tagTexts(bodyHtml, 'h2'), `${lang} ${id}`).toEqual([...view.sections.map((s) => s.title), view.cta.title]);
        }
      }
    }
  });

  it('section headings are translated in every language', () => {
    for (const lang of LANGUAGES.filter((l) => l !== 'en')) {
      const l = SERVICE_PAGE_LABELS[lang as Lang];
      for (const key of ['overview', 'capabilities', 'materials', 'tolerances', 'applications', 'faqTitle', 'relatedTitle', 'indexProcesses', 'selectionTitle', 'chooseTitle'] as const) {
        expect(l[key], `${lang}.${key}`).toBeTruthy();
      }
      // Sentences cannot coincide with English (single words like "Applications" can).
      for (const key of ['faqTitle', 'relatedTitle', 'indexProcesses', 'selectionTitle', 'chooseTitle', 'chooseText', 'indexIntro'] as const)
        expect(l[key], `${lang}.${key}`).not.toBe(SERVICE_PAGE_LABELS.en[key]);
      for (const s of SERVICE_LINES) expect(l.selection[s.slug].bestFor).not.toBe(SERVICE_PAGE_LABELS.en.selection[s.slug].bestFor);
    }
  });
});

describe('services index: crawler HTML follows the shared view model', () => {
  it('renders processes, selection table, choose paragraph, filtered FAQ and CTA in every language', () => {
    const indexRow = { slug: 'index', language: 'en', title: 'T', meta_description: 'M', h1: 'Manufacturing services', tagline: '', lead_paragraph: '', differentiators: [], faq: sampleRow.faq };
    for (const lang of LANGUAGES) {
      for (const row of [indexRow, null]) {
        const view = servicesIndexView(row, labelsFor(lang), (k, d) => t(lang, k, d));
        const { bodyHtml } = renderServicesIndex(lang, row as never, []);
        expect(tagTexts(bodyHtml, 'h1'), lang).toEqual([view.h1]);
        expect(tagTexts(bodyHtml, 'h2'), lang).toEqual([...view.sections.map((s) => s.title), view.cta.title]);
        expect(tagTexts(bodyHtml, 'h3'), lang).toEqual(view.processes.map((p) => p.name));
        expect((bodyHtml.match(/<tr><td>/g) ?? []).length, lang).toBe(6);
        expect(bodyHtml).not.toMatch(/working days|same working day/);
      }
    }
  });
});

// Review fixes (p4-services review): Nordic and Czech lead-time forms, abbreviations before a number,
// competitor comparisons, and the head title / description of both templates.
describe('claim filter review fixes', () => {
  it('catches genitive and compound lead-time forms', () => {
    expect(hasUnconfirmedClaim('3–5 dagars ledtid, EU-leverans')).toBe(true);
    expect(hasUnconfirmedClaim('3–5 dages leveringstid')).toBe(true);
    expect(hasUnconfirmedClaim('5-dagers EU-levering')).toBe(true);
    expect(hasUnconfirmedClaim('3denní prototypy')).toBe(true);
    expect(hasUnconfirmedClaim('Toleranz H7 auf Bohrungen')).toBe(false);
  });
  it('keeps an abbreviation and its number in one sentence', () => {
    expect(stripUnconfirmed('Eloxieren, Polieren. Ca. 4 Tage Aufpreis.')).toBe('Eloxieren, Polieren.');
  });
  it('reads the Norwegian and Swedish brand possessive "Microns Hubs" as the brand, not the competitor Hubs', () => {
    expect(hasUnconfirmedClaim('Microns Hubs 3D-printtjeneste dekker FDM, SLA og SLS.')).toBe(false);
    expect(hasUnconfirmedClaim('Cheaper than Hubs.')).toBe(true);
    expect(hasUnconfirmedClaim("Tighter than Hubs' ±0.254 mm claim.")).toBe(true);
    expect(hasUnconfirmedClaim('Tiukempi kuin Hubsin julkaisema ±0,254 mm.')).toBe(true);
    expect(hasUnconfirmedClaim('Shafts, hubs, bushings, and housings machined to ISO 2768-f.')).toBe(false);
  });
  it('does not read word endings as the network words of other languages', () => {
    expect(hasUnconfirmedClaim('Passiverede dele i rustfrit stål.')).toBe(false);
    expect(hasUnconfirmedClaim('A DXF- vagy STEP-fájlokat részesítik előnyben?')).toBe(false);
    expect(hasUnconfirmedClaim('Uma rede de fornecedores.')).toBe(true);
    expect(hasUnconfirmedClaim('Výrobní síť dodavatelů.')).toBe(true);
  });
  it('reads material certificates and competitors in every language', () => {
    for (const x of ['Auf Wunsch mit Werkstoffzeugnissen.', 'Z atestami materiałowymi na życzenie.', 'Med materialintyg på begäran.', 'Materiaalitodistukset pyynnöstä.', 'Kérésre anyagbizonylattal.', 'Harsanalyserapporten op aanvraag.', 'Dłuższa niż u konkurentów.', 'Delší než u konkurentů.'])
      expect(hasUnconfirmedClaim(x), x).toBe(true);
    for (const x of ['Industrielle Erzeugnisse aus Aluminium.', 'The latest edition of ISO 2768.']) expect(hasUnconfirmedClaim(x), x).toBe(false);
  });
  it('drops competitor comparisons', () => {
    expect(hasUnconfirmedClaim('Longer than the typical 3 m ceiling at North American competitors.')).toBe(true);
  });
  it('cleans title segments', () => {
    expect(cleanTitle('CNC Machining Services | 3-5 Day Lead Time, EU Delivery | Microns Hub')).toBe('CNC Machining Services | Microns Hub');
    expect(cleanTitle('3D Printing Services | FDM, SLA, SLS — 5 Day EU Delivery | Microns Hub')).toBe('3D Printing Services | FDM, SLA, SLS | Microns Hub');
  });
  it('head meta of React and Worker come from the same filtered function', () => {
    const row = { title: 'CNC Machining Services | 3-5 Day Lead Time | Microns Hub', meta_description: 'Milling and turning. Prototypes in 5 days. Instant quote.' };
    const tr = (k: string, d: string) => t('en', k, d);
    const head = serviceHeadMeta('cnc-machining', row, labelsFor('en'), tr)!;
    expect(head).toEqual({ title: 'CNC Machining Services | Microns Hub', description: 'Milling and turning.' });
    const meta = getMeta({ lang: 'en', type: 'service-detail', serviceId: 'cnc-machining' } as Parameters<typeof getMeta>[0], row);
    expect(meta.title).toBe(head.title);
    expect(meta.description).toBe(head.description);
    // Description with nothing left falls back to the visible hero sentence.
    const empty = serviceHeadMeta('cnc-machining', { title: 'CNC', meta_description: 'Parts in 3 days.' }, labelsFor('en'), tr)!;
    expect(empty.description).toBe(t('en', 'mh_svc_cnc_desc', ''));
    const idx = getMeta({ lang: 'de', type: 'services-index' } as Parameters<typeof getMeta>[0], { title: 'Fertigung | Sofortangebot', meta_description: 'Lieferung in 3–9 Tagen.' });
    expect(idx.title).toBe('Fertigung | Microns Hub');
    expect(idx.description).toBe(labelsFor('de').indexIntro);
  });
});
