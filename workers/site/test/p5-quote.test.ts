// Rebuild step p5-quote-design: the quote page. The React page (src/pages/Quote.tsx and the first form step) and
// the Worker renderer (middleware/renderers/simplePage.ts) take their H1, H2s and questions from one copy module
// (middleware/labels/quoteLabels.ts). These tests pin the crawler HTML to it in all 14 languages and keep the
// unconfirmed claims of the old page (reply "within 24 hours", lead times) out of the head and body.
import { pageMetaDescription } from '../../../middleware/labels/pageMetaLabels';
import { describe, expect, it } from 'vitest';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { t } from '../../../middleware/i18n';
import { renderSimplePage } from '../../../middleware/renderers/simplePage';
import { getMeta } from '../../../middleware/meta';
import { quotePageCopy } from '../../../middleware/labels/quoteLabels';

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const tagTexts = (html: string, tag: string) => [...html.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'g'))]
  .map((m) => decode(m[1].replace(/<[^>]+>/g, '').trim()));
const tr = (lang: Lang) => (k: string, d: string) => t(lang, k, d);

describe('quote page: crawler HTML follows the shared copy', () => {
  it('H1 and the ordered H2s (first form step, questions) match the copy in every language', () => {
    for (const lang of LANGUAGES) {
      const c = quotePageCopy(tr(lang));
      const html = renderSimplePage(lang, 'quote').bodyHtml;
      expect(tagTexts(html, 'h1'), lang).toEqual([c.h1]);
      expect(tagTexts(html, 'h2'), lang).toEqual([c.stepPartsTitle, c.faq.title]);
      expect(tagTexts(html, 'dt'), lang).toEqual(c.faq.items.map((f) => f.q));
    }
  });

  it('carries a FAQPage block with the visible questions and a breadcrumb', () => {
    const { jsonLd } = renderSimplePage('en', 'quote');
    const types = jsonLd.map((b) => JSON.parse(b)['@type']);
    expect(types).toContain('BreadcrumbList');
    const faq = jsonLd.map((b) => JSON.parse(b)).find((b) => b['@type'] === 'FAQPage');
    expect(faq.mainEntity.map((q: { name: string }) => q.name)).toEqual(quotePageCopy(tr('en')).faq.items.map((f) => f.q));
  });

  it('promises no reply time and no lead time (rule 8)', () => {
    for (const lang of ['en', 'de'] as Lang[]) {
      const meta = getMeta({ type: 'quote', lang } as Parameters<typeof getMeta>[0]);
      const html = renderSimplePage(lang, 'quote').bodyHtml;
      for (const text of [meta.description, html]) {
        expect(text).not.toMatch(/24 hours|24 Stunden|1-3 weeks|working days/i);
      }
    }
    // Description from the validated per-language table (Phase 2 item 4), shared with the React title helpers.
    expect(getMeta({ type: 'quote', lang: 'en' } as Parameters<typeof getMeta>[0]).description).toBe(pageMetaDescription('quote', 'en'));
  });
});
