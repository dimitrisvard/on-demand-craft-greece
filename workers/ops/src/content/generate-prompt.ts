// Substitution values of the frozen prompt content_daily.generate_en@v1 (src/content/prompts/generate_en.v1.md),
// as the live generate-daily-article (version 36) computes them. Pure (no prompt-file import), so the T2 tests can
// predict the exact prompt text.

export const BRAND_NAME = 'Microns Hub';

export const SERVICE_PAGES: ReadonlyArray<{ name: string; url: string; anchor: string }> = Object.freeze([
  { name: 'CNC Machining', url: '/en/services/cnc-machining', anchor: 'precision CNC machining services' },
  { name: 'Sheet Metal Fabrication', url: '/en/services/sheet-metal', anchor: 'sheet metal fabrication services' },
  { name: 'Injection Molding', url: '/en/services/injection-molding', anchor: 'injection molding services' },
]);

export const QUOTE_TEXTS: readonly string[] = Object.freeze([
  'Get a quote in 24 hours',
  'Receive a detailed quote within 24 hours',
  'Request a free quote and get pricing in 24 hours',
  'Get your custom quote delivered in 24 hours',
  'Submit your project for a 24-hour quote',
]);

export interface SiloNeighbor {
  title: string;
  slug: string;
}

/** The silo list of the prompt. */
export function formatSiloArticlesForPrompt(neighbors: readonly SiloNeighbor[]): string {
  if (neighbors.length === 0) {
    return 'No related articles available yet. This is the first article in this silo category. Skip silo context links for this article.';
  }
  return neighbors.slice(0, 2).map((n) => `- Title: "${n.title}" (Link: /en/blog/${n.slug})`).join('\n');
}

export interface GeneratePromptInput {
  title: string;
  siloCategory: string | null;
  relatedArticles: string;
  serviceIndex: number;
  quoteIndex: number;
}

/** template expression -> value, for renderTemplate(). */
export function generatePromptValues(i: GeneratePromptInput): Record<string, string> {
  const selectedService = SERVICE_PAGES[i.serviceIndex];
  const selectedQuoteText = QUOTE_TEXTS[i.quoteIndex];
  return {
    BRAND_NAME,
    title: i.title,
    relatedArticles: i.relatedArticles,
    'selectedService.name': selectedService.name,
    'selectedService.name.toLowerCase()': selectedService.name.toLowerCase(),
    'selectedService.url': selectedService.url,
    'selectedService.anchor': selectedService.anchor,
    selectedQuoteText,
    "siloCategory || 'General'": i.siloCategory || 'General',
  };
}

// ----- v2 (SEO work order 2026-12-15, Phase 1.2): links as references, sources from the verified pool -----

export interface ArticleCandidate {
  translationId: string;
  title: string;
}

export interface SourceCandidate {
  id: string;
  title: string;
  publisher: string;
  supports: string | null;
}

/** Service page keys the generator may reference (page:KEY). */
export const SERVICE_PAGE_KEYS: ReadonlyArray<{ key: string; name: string }> = Object.freeze([
  { key: 'services/cnc-machining', name: 'CNC machining' },
  { key: 'services/sheet-metal', name: 'Sheet metal fabrication' },
  { key: 'services/injection-molding', name: 'Injection molding' },
  { key: 'services/3d-printing', name: '3D printing' },
  { key: 'services/surface-finishes', name: 'Surface finishes' },
  { key: 'services/rapid-prototyping', name: 'Rapid prototyping' },
]);

/** Material pages the generator may reference (material:SLUG), with the names the text uses. */
export const MATERIAL_PAGE_NAMES: ReadonlyArray<{ slug: string; name: string }> = Object.freeze([
  { slug: 'aluminium-6061', name: 'aluminium 6061 (6061-T6)' },
  { slug: 'aluminium-6082', name: 'aluminium 6082' },
  { slug: 'aluminium-7075', name: 'aluminium 7075 (7075-T6)' },
  { slug: 'stainless-steel-304', name: 'stainless steel 304 (1.4301)' },
  { slug: 'stainless-steel-316l', name: 'stainless steel 316L (1.4404)' },
  { slug: 'structural-steel-s235-s355', name: 'structural steel S235 / S355' },
  { slug: 'steel-c45', name: 'steel C45 (1.0503)' },
  { slug: 'titanium-grade-5', name: 'titanium grade 5 (Ti-6Al-4V)' },
  { slug: 'brass-cuzn39pb3', name: 'brass CuZn39Pb3 (CW614N)' },
  { slug: 'copper-cu-etp', name: 'copper Cu-ETP (CW004A)' },
  { slug: 'pom-acetal', name: 'POM / acetal' },
  { slug: 'peek', name: 'PEEK' },
  { slug: 'pa12-nylon', name: 'PA12 nylon' },
]);

export interface GeneratePromptInputV2 {
  title: string;
  siloCategory: string | null;
  articles: readonly ArticleCandidate[];
  sources: readonly SourceCandidate[];
}

/** template expression -> value of generate_en.v2.md. */
export function generatePromptValuesV2(i: GeneratePromptInputV2): Record<string, string> {
  return {
    title: i.title,
    siloCategory: i.siloCategory || 'General',
    articleCandidates: i.articles.length
      ? i.articles.map((a) => `  - ID ${a.translationId}: "${a.title}"`).join('\n')
      : '  (none yet: skip article links)',
    servicePages: SERVICE_PAGE_KEYS.map((s) => `  - ${s.key}: ${s.name}`).join('\n'),
    materialPages: MATERIAL_PAGE_NAMES.map((m) => `  - ${m.slug}: ${m.name}`).join('\n'),
    sources: i.sources.length
      ? i.sources.map((s) => `  - ID ${s.id}: ${s.title} (${s.publisher})${s.supports ? `, supports: ${s.supports}` : ''}`).join('\n')
      : '  (none matches this topic: use no source link)',
  };
}

/** template expression -> value of generate_en.v3.md (roadmap WP 7.1): as v2, plus the values the fact check accepts. */
export const generatePromptValuesV3 = (i: GeneratePromptInputV2 & { provenValues: string }): Record<string, string> => ({
  ...generatePromptValuesV2(i),
  provenValues: i.provenValues.replace(/</g, '‹'),
});

const STOP = new Set(['with', 'from', 'that', 'this', 'what', 'when', 'which', 'your', 'into', 'over', 'under', 'between', 'versus', 'guide', 'parts', 'part', 'design', 'designing', 'choosing', 'how', 'why', 'the', 'and', 'for']);

/** Lower-case words of 3+ letters minus stop words (for the overlap score of candidates). */
export function topicWords(s: string): Set<string> {
  return new Set(
    s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)),
  );
}

/** Items ranked by the number of topic words they share with `title` (ties keep the input order); zero scores dropped. */
export function rankByOverlap<T>(title: string, items: readonly T[], text: (t: T) => string, limit: number): T[] {
  const want = topicWords(title);
  return items
    .map((item, i) => {
      let score = 0;
      for (const w of topicWords(text(item))) if (want.has(w)) score++;
      return { item, i, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.item);
}
