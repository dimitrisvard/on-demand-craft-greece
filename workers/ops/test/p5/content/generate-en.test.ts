// C5: the English article generator. v2 (SEO work order 2026-12-15, Phase 1.2): the parser keeps the live recovery
// (code fence, stray quote, truncated answers; recoverContentField is compared with generate-daily-article v36) but
// checks titles and descriptions by rule instead of cutting them, the clean-up no longer glues links to words (R1),
// the prompt passes references instead of addresses, and finishMasterContent compiles links and enforces the
// source rules. The database helpers below are still compared with the live queries.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { articleIndexFromRows, contextFromRows, type PoolEntry } from '../../../../shared/src/content/links';
import { tagSequence } from '../../../../shared/src/content/html-tokens';
import {
  ArticleRejectedError,
  cleanHtmlContent,
  fetchSiloNeighbors,
  finishMasterContent,
  generateSlug,
  parseMasterArticle,
  prepareGeneration,
  recoverContentField,
  renderGeneratePrompt,
  rotationIndices,
  SILO_ROTATION,
  todaysSilo,
  wordCount,
} from '../../../src/content/generate-en';
import { P5MemoryDb } from '../../../src/ports/p5-stub/index';
import { fakeSupabase } from '../../oracles/fake-supabase';
import * as oracle from '../../oracles/generate-daily-article.v36';
import { articleHtml, modelJson, strayQuoteJson } from './fixtures';

afterEach(() => vi.useRealTimers());

const TITLE = 'Precision CNC Machining of Al 6061-T6: Tolerances (ISO 2768) & Cost';

describe('parser and guards (v2)', () => {
  const long = articleHtml(2300, { seed: 1 });

  it('valid JSON, a code fence and a stray quote all parse; meta fields are kept whole', () => {
    for (const answer of [modelJson(long), modelJson(long, { fence: true }), strayQuoteJson(long)]) {
      const r = parseMasterArticle(answer, TITLE);
      expect(r.words).toBeGreaterThanOrEqual(2000);
      expect(r.metaTitle).toBe('Guide | Microns Hub');
      expect(r.metaDescription.length).toBeGreaterThanOrEqual(130);
      expect(r.excerpt).toMatch(/\.$/);
    }
  });

  it('truncated, short, no JSON and broken JSON are rejected', () => {
    expect(() => parseMasterArticle(modelJson(long).slice(0, 6000), TITLE)).toThrow(/Article too short/);
    expect(() => parseMasterArticle(modelJson(articleHtml(900, { seed: 2 })), TITLE)).toThrow(/Article too short: \d+ words/);
    expect(() => parseMasterArticle('I cannot do that.', TITLE)).toThrow(ArticleRejectedError);
    expect(() => parseMasterArticle('{"excerpt": "x", ', TITLE)).toThrow(ArticleRejectedError);
  });

  it('H1 removed; titles by rule: brand dropped when the topic alone is 49-60, rejected when longer, never cut', () => {
    const t52 = 'Toleranzen beim CNC-Fräsen von Aluminium und Messing';
    const r = parseMasterArticle(modelJson(`<h1>${TITLE}</h1>\n${long}`, { metaTitle: `${t52} | Microns Hub` }), TITLE);
    expect(r.content).not.toContain('<h1');
    expect(r.metaTitle).toBe(t52);
    // too long, and the H1 title is too long as well -> rejected
    expect(() => parseMasterArticle(modelJson(long, { metaTitle: 'T'.repeat(70) }), 'X'.repeat(70))).toThrow(/Meta title out of range \(70/);
    // too long, but the title fits -> the title by rule
    expect(parseMasterArticle(modelJson(long, { metaTitle: 'T'.repeat(70) }), 'Bending radii in 1.5 mm steel').metaTitle).toBe('Bending radii in 1.5 mm steel | Microns Hub');
    expect(() => parseMasterArticle(modelJson(long, { metaDescription: 'Too short.' }), TITLE)).toThrow(/Meta description out of range \(10/);
    expect(() => parseMasterArticle(modelJson(long, { metaDescription: `${'D'.repeat(140)}...` }), TITLE)).toThrow(/Meta description out of range/);
    expect(() => parseMasterArticle(modelJson(long, { excerpt: 'E'.repeat(400) }), TITLE)).toThrow(/Excerpt out of range \(400/);
  });

  it('recoverContentField equals the live helper; wordCount', () => {
    const text = '{"content": "a "b" c", "excerpt": "e"}';
    const start = text.indexOf('"content": "') + 12;
    expect(recoverContentField(text, start)).toEqual(oracle.recoverContentField(text, start));
    expect(wordCount('<p>one</p><p>two three</p>')).toBe(3);
  });
});

describe('cleanHtmlContent (v2)', () => {
  it('spacing around links and labels is repaired, never removed (R1)', () => {
    expect(cleanHtmlContent('<p>results,<a href="/en/quote">quote</a>and more.</p>')).toBe('<p>results, <a href="/en/quote">quote</a> and more.</p>');
    expect(cleanHtmlContent('<ul><li><strong>Label:</strong>Text</li></ul>')).toBe('<ul><li><strong>Label:</strong> Text</li></ul>');
    expect(cleanHtmlContent('<p>  spaced  </p>')).toBe('<p>spaced</p>');
  });

  it('spacer <br>, empty paragraphs and inline styles go; tables and pre/code keep their structure', () => {
    expect(cleanHtmlContent('<p>a</p><br><br><h2>B</h2><p></p><p style="color:red">c</p>')).toBe('<p>a</p>\n<h2>B</h2><p>c</p>');
    const table = "<table class='editor-table'><tbody><tr><td>A <a href='/x'>l</a> B</td></tr></tbody></table>";
    expect(tagSequence(cleanHtmlContent(table))).toEqual(tagSequence(table));
    expect(cleanHtmlContent('<pre>  keep   spaces  </pre>')).toBe('<pre>  keep   spaces  </pre>');
    expect(cleanHtmlContent('')).toBe('');
  });

  it('idempotent over a generated article', () => {
    const once = cleanHtmlContent(articleHtml(600, { seed: 9, blogSlugs: ['x-y'] }));
    expect(cleanHtmlContent(once)).toBe(once);
  });
});

describe('prompt text (v2)', () => {
  it('references and sources, no address, no sales instruction', () => {
    const p = renderGeneratePrompt({
      title: TITLE,
      siloCategory: 'Advanced CNC Machining Strategy',
      articles: [{ translationId: '71000000-0000-4000-8000-000000000001', title: 'ISO 2768 tolerances explained' }],
      sources: [{ id: 'iso-2768', title: 'ISO 2768:2026', publisher: 'ISO', supports: 'general tolerances' }],
    });
    expect(p).toContain(`Write a technical article on: "${TITLE}"`);
    expect(p).toContain('ID 71000000-0000-4000-8000-000000000001: "ISO 2768 tolerances explained"');
    expect(p).toContain('ID iso-2768: ISO 2768:2026 (ISO), supports: general tolerances');
    expect(p).toContain('services/cnc-machining: CNC machining');
    expect(p).toContain('aluminium-6061:');
    expect(p).not.toMatch(/href='\/en|Get a quote|marketplace platforms, /);
    expect(p).toMatch(/Never write that anyone holds a certificate/);
  });

  it('a title containing ${...} is inserted as text; empty lists say so', () => {
    const p = renderGeneratePrompt({ title: 'Cost ${x} guide', siloCategory: null, articles: [], sources: [] });
    expect(p).toContain('"Cost ${x} guide"');
    expect(p).toContain('(none yet: skip article links)');
    expect(p).toContain('(none matches this topic: use no source link)');
  });

  it('prepareGeneration ranks English articles and pool sources by shared topic words', async () => {
    const db = new P5MemoryDb();
    db.seed('articles', [
      { id: 'a1', title: 'CNC machining tolerances for aluminium', slug: 'a1', language: 'en', status: 'published', translation_id: '71000000-0000-4000-8000-000000000001', created_at: '2026-09-01T00:00:00Z' },
      { id: 'a2', title: 'Die casting draft angles', slug: 'a2', language: 'en', status: 'published', translation_id: '71000000-0000-4000-8000-000000000002', created_at: '2026-09-02T00:00:00Z' },
      { id: 'a3', title: 'CNC Bearbeitung', slug: 'a3', language: 'de', status: 'published', translation_id: '71000000-0000-4000-8000-000000000001', created_at: '2026-09-02T00:00:00Z' },
    ]);
    db.seed('outbound_link_pool', [
      { id: 'iso-2768', title: 'ISO 2768:2026 General tolerances', publisher: 'ISO', supports: 'general tolerances', status: 'active', url: 'https://www.iso.org/a', url_by_lang: '{}', lang: 'en' },
      { id: 'astm-a967', title: 'ASTM A967 passivation', publisher: 'ASTM', supports: 'passivation of stainless steel', status: 'active', url: 'https://www.astm.org/b', url_by_lang: '{}', lang: 'en' },
      { id: 'iso-old', title: 'ISO tolerances old', publisher: 'ISO', supports: null, status: 'dead', url: 'https://www.iso.org/c', url_by_lang: '{}', lang: 'en' },
    ]);
    const prep = await prepareGeneration(db, TITLE, 'Advanced CNC Machining Strategy');
    expect(prep.articles).toBe(1);
    expect(prep.sources).toBe(1);
    expect(prep.prompt).toContain('ID 71000000-0000-4000-8000-000000000001: "CNC machining tolerances for aluminium"');
    expect(prep.prompt).toContain('ID iso-2768:');
    expect(prep.prompt).not.toContain('iso-old');
    expect(prep.prompt).not.toContain('Die casting draft angles');
  });
});

describe('finishMasterContent', () => {
  const rows = [{ translation_id: '71000000-0000-4000-8000-000000000001', language: 'en', slug: 'iso-2768-explained', status: 'published' }];
  const pool: PoolEntry[] = [
    { id: 'iso-2768', url: 'https://www.iso.org/standard/2768.html', status: 'active' },
    { id: 'iso-286', url: 'https://www.iso.org/standard/286.html', status: 'active' },
    { id: 'astm-a967', url: 'https://www.astm.org/a967.html', status: 'active' },
  ];
  const links = { ctx: contextFromRows(rows, pool), index: articleIndexFromRows(rows) };

  it('compiles references, keeps two valid sources, unlinks the rest and every hand-written external link', () => {
    const html = [
      "<p>Intro on <a data-link='src:iso-286'>fits</a> and <a data-link='article:71000000-0000-4000-8000-000000000001'>general tolerances</a>.</p>",
      "<h2>Tolerances</h2><p>Classes per <a data-link='src:iso-2768'>ISO 2768:2026</a>, see <a href='https://competitor.example/x'>this</a>.</p>",
      "<p>Fits per <a data-link='src:iso-286'>ISO 286-1</a> and <a data-link='src:astm-a967'>ASTM A967</a>.</p>",
      "<p>Machined in <a data-link='material:aluminium-6061'>6061-T6</a>, see <a data-link='src:nope'>x</a>.</p>",
    ].join('');
    const r = finishMasterContent(html, links);
    expect(r.content).toContain('<a href="/en/blog/iso-2768-explained" data-link="article:71000000-0000-4000-8000-000000000001">general tolerances</a>');
    expect(r.content).toContain('<a href="https://www.iso.org/standard/2768.html" rel="noopener" data-link="src:iso-2768">ISO 2768:2026</a>');
    expect(r.content).toContain('<a href="https://www.iso.org/standard/286.html" rel="noopener" data-link="src:iso-286">ISO 286-1</a>');
    expect(r.content).toContain('Intro on fits and');
    expect(r.content).toContain('see this.');
    expect(r.content).toContain('and ASTM A967.');
    expect(r.content).toContain('/en/materials/aluminium-6061');
    expect(r.content).not.toContain('competitor');
    // an unknown source has no address: compileLinks keeps its words in a span
    expect(r.content).toContain('<span data-link="src:nope">x</span>');
    expect(r.unlinked).toBe(3);
  });
});

describe('database helpers against the live queries', () => {
  const titles = [
    { id: 't-1', title: 'Old A', silo_category: 'Sheet Metal & Fabrication', processed: true, created_at: '2026-09-01T00:00:00Z' },
    { id: 't-2', title: 'Old B', silo_category: 'Sheet Metal & Fabrication', processed: true, created_at: '2026-09-02T00:00:00Z' },
    { id: 't-3', title: 'Dup', silo_category: 'Sheet Metal & Fabrication', processed: true, created_at: '2026-09-03T00:00:00Z' },
    { id: 't-3b', title: 'Dup', silo_category: 'Sheet Metal & Fabrication', processed: true, created_at: '2026-09-03T00:00:00Z' },
    { id: 't-4', title: 'Other silo', silo_category: 'Die Casting & Metal Casting', processed: true, created_at: '2026-09-04T00:00:00Z' },
    { id: 't-5', title: 'Current', silo_category: 'Sheet Metal & Fabrication', processed: false, created_at: '2026-09-05T00:00:00Z' },
  ];
  const articles = [
    { id: 'a-1', title: 'Old A', slug: 'old-a', language: 'en', status: 'published', created_at: '2026-09-01T07:00:00Z' },
    { id: 'a-2', title: 'Dup', slug: 'dup', language: 'en', status: 'published', created_at: '2026-09-03T07:00:00Z' },
    { id: 'a-3', title: 'Other silo', slug: 'other', language: 'en', status: 'published', created_at: '2026-09-04T07:00:00Z' },
    { id: 'a-4', title: 'Old B', slug: 'old-b', language: 'en', status: 'published', created_at: '2026-09-02T07:00:00Z' },
    { id: 'a-5', title: 'Current', slug: 'current', language: 'en', status: 'draft', created_at: '2026-09-05T07:00:00Z' },
    { id: 'a-6', title: 'Old A', slug: 'old-a-de', language: 'de', status: 'published', created_at: '2026-09-01T08:00:00Z' },
  ];

  it('silo neighbours: up to 2 of the last 20 English articles with exactly one matching title row', async () => {
    oracle.setOracleSupabase(fakeSupabase({ articles: structuredClone(articles), article_titles: structuredClone(titles) }));
    const db = new P5MemoryDb();
    db.seed('articles', structuredClone(articles));
    db.seed('article_titles', structuredClone(titles));
    for (const [silo, current] of [['Sheet Metal & Fabrication', 't-5'], ['Sheet Metal & Fabrication', 't-1'], ['Die Casting & Metal Casting', 't-5'], [null, 't-5']] as const) {
      expect(await fetchSiloNeighbors(db, silo, current)).toEqual(await oracle.fetchSiloNeighbors(silo, current));
    }
    expect(await fetchSiloNeighbors(db, 'Sheet Metal & Fabrication', 't-5')).toEqual([{ title: 'Old B', slug: 'old-b' }, { title: 'Old A', slug: 'old-a' }]);
  });

  it('rotation indices: published English count mod 3 and mod 5', async () => {
    const many = Array.from({ length: 1500 }, (_, i) => ({ id: `b-${String(i).padStart(5, '0')}`, title: `t${i}`, slug: `s${i}`, language: i % 7 === 0 ? 'de' : 'en', status: i % 11 === 0 ? 'draft' : 'published', created_at: '2026-01-01T00:00:00Z' }));
    oracle.setOracleSupabase(fakeSupabase({ articles: structuredClone(many) }));
    const db = new P5MemoryDb();
    db.seed('articles', many);
    const live = await oracle.getRotationIndex();
    const port = await rotationIndices(db);
    expect({ serviceIndex: port.serviceIndex, quoteIndex: port.quoteIndex }).toEqual(live);
    expect(port.count).toBeGreaterThan(1000);
  });

  it('silo of the day and the slug equal the live functions', () => {
    for (const day of ['2026-01-01', '2026-01-05', '2026-01-06', '2026-02-28', '2026-10-08', '2028-12-31']) {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(`${day}T07:00:00Z`));
      expect(todaysSilo(day)).toBe(oracle.getTodaysSilo());
      vi.useRealTimers();
    }
    expect(SILO_ROTATION).toEqual(oracle.SILO_ROTATION);
    for (const t of [TITLE, '  --Hello, World!--  ', 'Ünïcode títle 2026']) expect(generateSlug(t)).toBe(oracle.generateSlug(t));
  });
});
