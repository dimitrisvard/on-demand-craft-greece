// SEO audit Phase 5.3/5.4: every JSON-LD node of every fixture document parses and carries the fields its type
// needs; every SSR document has a page-specific og:image with og:image:alt.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CASES, runWorker } from './helpers/seo-harness';
import { renderMaterialDetail } from '../../../middleware/renderers/materials';
import { serviceSchema } from '../../../middleware/schema';

type Node = Record<string, any>;

function jsonLd(html: string): Node[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]) as Node);
}

const nonEmpty = (v: unknown) => typeof v === 'string' ? v.trim() !== '' : v != null;

/** The required fields per type (Google's structured-data requirements, plus our own rules). */
export function missingFields(n: Node): string[] {
  const need: Record<string, string[]> = {
    Organization: ['name', 'url', 'logo'],
    WebSite: ['name', 'url'],
    TechArticle: ['headline', 'author', 'publisher', 'image'],
    Article: ['headline', 'author', 'publisher'],
    Service: ['name', 'provider', 'url'],
    BreadcrumbList: ['itemListElement'],
    FAQPage: ['mainEntity'],
    ItemList: ['itemListElement'],
    AboutPage: ['name'],
    ContactPage: ['name'],
    WebPage: ['name'],
    CollectionPage: ['name'],
  };
  const fields = need[n['@type']] ?? [];
  const missing = fields.filter((f) => !nonEmpty(n[f]));
  if (n['@type'] === 'BreadcrumbList') {
    (n.itemListElement as Node[]).forEach((it, i) => {
      if (it.position !== i + 1 || !nonEmpty(it.name) || !nonEmpty(it.item)) missing.push(`itemListElement[${i}]`);
    });
  }
  if (n['@type'] === 'FAQPage') {
    (n.mainEntity as Node[]).forEach((q, i) => {
      if (q['@type'] !== 'Question' || !nonEmpty(q.name) || !nonEmpty(q.acceptedAnswer?.text)) missing.push(`mainEntity[${i}]`);
    });
  }
  if (n['@type'] === 'TechArticle' && Array.isArray(n.citation)) {
    (n.citation as Node[]).forEach((c, i) => { if (!nonEmpty(c.url) || !nonEmpty(c.name)) missing.push(`citation[${i}]`); });
  }
  return missing;
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('structured data', () => {
  const documents = CASES.filter((c) => c.expect === 'document');

  it('every node of every fixture document parses with its required fields', async () => {
    let checked = 0;
    for (const c of documents) {
      const run = await runWorker(c.path, { overrides: c.overrides });
      const html = run.outcome!.body;
      for (const n of jsonLd(html)) {
        expect(n['@context'], c.path).toBe('https://schema.org');
        expect(missingFields(n), `${c.path} ${n['@type']}`).toEqual([]);
        checked++;
      }
      // One preview card per page (Phase 5.3): never the logo, always with alt text.
      const og = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1] ?? '';
      expect(og, c.path).not.toContain('lovable-uploads');
      expect(html, c.path).toMatch(/<meta property="og:image:alt" content="[^"]+"/);
    }
    expect(checked).toBeGreaterThan(documents.length * 2);
  });

  it('material pages carry a TechArticle about the material', () => {
    const page = renderMaterialDetail('aluminium-6061', 'de')!;
    const node = page.jsonLd.map((s) => JSON.parse(s) as Node).find((n) => n['@type'] === 'TechArticle')!;
    expect(node.about.name).toBeTruthy();
    expect(node.url).toBe(`https://www.micronshub.eu${page.canonicalPath}`);
    expect(missingFields(node)).toEqual([]);
  });

  it('service nodes use the own hero photo and none for 3D printing', () => {
    expect(JSON.parse(serviceSchema('en', 'cnc-machining')).image).toBe('https://www.micronshub.eu/images/workshop/cnc-machining-hero-1600.webp');
    expect(JSON.parse(serviceSchema('en', '3d-printing')).image).toBeUndefined();
  });
});
