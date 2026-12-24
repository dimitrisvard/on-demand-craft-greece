// The weekly translation check (roadmap WP 7.6): what counts as a finding on a page, which pages are read, and what the
// run does with pages that do not answer. The site is a map of made-up pages; nothing is requested.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkPage, imperialOnly, internalLinks, isEnglish, pageTexts, wrongDecimals } from '../../src/content/translation-check';
import { KEPT, pagesByLanguage, runTranslationCheck, sampleOf, type SiteFindings } from '../../src/content/translation-check-run';
import type { OpsEnv } from '../../src/env';

const ORIGIN = 'https://www.micronshub.eu';
const page = (body: string, title = 'Titel') => `<!doctype html><html><head><title>${title}</title></head><body>${body}</body></html>`;
const ENGLISH = 'Send us your drawing and we check it with the team that makes the parts.';
const GERMAN = 'Senden Sie uns Ihre Zeichnung, wir prüfen sie mit dem Team, das die Teile fertigt.';

describe('the texts of a page', () => {
  it('one entry per block, inline elements stay inside, entities decoded, scripts and marked English left out', () => {
    expect(pageTexts(page(`<script>var the = "with your"</script><p>Ein <b>Satz</b> mit 5&nbsp;mm</p><ul><li>eins</li><li>zwei</li></ul>
      <blockquote lang="en"><div>${ENGLISH}</div><div>x</div></blockquote><span translate="no">Read more</span><p title="a > b">Ende</p>`)))
      .toEqual(['Titel', 'Ein Satz mit 5 mm', 'eins', 'zwei', 'Ende']);
  });

  it('an article that says of itself that it is English is read: on a German page it was never translated', () => {
    expect(checkPage(page(`<article lang="en"><p>${ENGLISH}</p></article>`), 'de').map((f) => f.check)).toEqual(['english_leftover']);
  });
});

describe('English leftovers', () => {
  it('finds English sentences and labels, on every language but English', () => {
    expect(isEnglish(ENGLISH)).toBe(true);
    expect(isEnglish('Read more →')).toBe(true);
    expect(checkPage(page(`<p>${GERMAN}</p><p>${ENGLISH}</p><a href="/de">Get a quote</a>`), 'de')).toEqual([{ check: 'english_leftover', count: 2, example: ENGLISH }]);
    expect(checkPage(page(`<p>${ENGLISH}</p>`), 'en')).toEqual([]);
  });

  it('leaves the other languages, product names and source lists alone', () => {
    for (const text of [
      GERMAN,
      'Vi sender dig et tilbud på delene, og vi har svar på de fleste spørgsmål om materialer og tolerancer.',
      'We sturen u een offerte voor de onderdelen die u nodig hebt, en we are in the loop van het project.',
      'Laser Cutting, CNC Machining and Sheet Metal',
      'Why You Should Stop Deburring by Hand and What the Pros Do with Your Parts, https://example.test/deburring',
    ]) expect(isEnglish(text), text).toBe(false);
  });
});

describe('decimal signs and units', () => {
  it('a number with a unit, in the sign of the other language', () => {
    expect(wrongDecimals('Radius 1.6 mm, Ra 0.8 µm, Spalt 0.025 mm', 'de')).toEqual(['1.6 mm', '0.8 µm', '0.025 mm']);
    expect(wrongDecimals('Radius 1,6 mm', 'en')).toEqual(['1,6 mm']);
  });

  it('not a thousand, a material number, a thread, a date or a list', () => {
    expect(wrongDecimals('1.000 mm, Werkstoff 1.4301, M8 x 1.25, 24.12. um 9 h, 1,6 mm, Version 2.1.3 m', 'de')).toEqual([]);
    expect(wrongDecimals('1,000 mm, 1.6 mm, sizes 2, 3, 5 mm', 'en')).toEqual([]);
  });

  it('an imperial value without a metric one', () => {
    expect(imperialOnly('Tolerance of 0.005 inch and 30 psi')).toEqual(['0.005 inch', '30 psi']);
    expect(imperialOnly('0.127 mm (0.005 inch)')).toEqual([]);
    expect(imperialOnly('12 months in 2026, 3 inside corners')).toEqual([]);
  });
});

it('links: this site only, pages only, each once', () => {
  expect(internalLinks('<a class="x > y" href="/de/a?x=1#y">a</a><a href="/de/a">a</a><a href=\'b\'>b</a><a href="https://other.test/">o</a><a href="mailto:a@example.test">m</a><a href="/api/x">x</a><a href="http://[">bad</a>', ORIGIN, `${ORIGIN}/de/`))
    .toEqual([`${ORIGIN}/de/a`, `${ORIGIN}/de/b`]);
});

describe('the sample', () => {
  it('the home page every week, every other page once in a round', () => {
    const urls = ['/de', ...Array.from({ length: 50 }, (_, i) => `/de/s${i}`)].map((p) => ORIGIN + p);
    const rounds = Array.from({ length: Math.ceil(50 / 11) }, (_, w) => sampleOf(urls, 2990 + w));
    for (const r of rounds) {
      expect(r[0]).toBe(`${ORIGIN}/de`);
      expect(r.length).toBeLessThanOrEqual(12);
    }
    expect(rounds.flatMap((r) => r.slice(1)).sort()).toEqual(urls.slice(1).sort());
    expect(sampleOf([], 1)).toEqual([]);
  });

  it('reads the sitemap by language and leaves other addresses out', () => {
    const by = pagesByLanguage(`<url><loc>${ORIGIN}/de</loc></url><url><loc> ${ORIGIN}/nb/x </loc></url><url><loc>${ORIGIN}/xx</loc></url><url><loc>https://other.test/de</loc></url>`, ORIGIN);
    expect([by.size, by.get('de'), by.get('nb'), by.get('en')]).toEqual([14, [`${ORIGIN}/de`], [`${ORIGIN}/nb/x`], []]);
  });
});

describe('the run', () => {
  const at = new Date('2026-12-29T05:10:00.000Z');
  beforeEach(() => vi.spyOn(console, 'log').mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  function site(pages: Record<string, string | number>) {
    const calls: string[] = [];
    const fetchStub = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).slice(ORIGIN.length);
      calls.push(`${init?.method} ${path}`);
      const answer = pages[path] ?? 404;
      if (answer === 0) throw new Error('no answer');
      return typeof answer === 'number' ? new Response(null, { status: answer }) : new Response(init?.method === 'HEAD' ? null : answer);
    }) as typeof fetch;
    return { calls, fetchStub };
  }
  const env = (paths: string[] | null) => ({
    SITE_ORIGIN: ORIGIN,
    STORAGE_FILES: { get: async () => (paths ? { text: async () => paths.map((p) => `<loc>${ORIGIN}${p}</loc>`).join('') } : null) },
  }) as unknown as OpsEnv;

  it('reports texts, broken links and pages that are gone, and hands them to the store with the pages it read', async () => {
    const s = site({
      '/de': page(`<p>${ENGLISH}</p><a href="/de/gone">1</a><a href="/de/also-gone">2</a><a href="/de/old">3</a><a href="/de/silent">4</a>`),
      '/fr': page('<p>Rayon 1.5 mm</p>'),
      '/it': 500,
      '/de/old': 301,
      '/de/silent': 0,
    });
    const record = vi.fn<SiteFindings['record']>(async () => {});
    const out = await runTranslationCheck(env(['/de', '/fr', '/it']), { at, fetch: s.fetchStub, findings: { open: async () => [], record } });
    const findings = [
      { check: 'english_leftover', url: `${ORIGIN}/de`, count: 1, example: ENGLISH },
      { check: 'link_broken', url: `${ORIGIN}/de`, count: 2, example: `404 ${ORIGIN}/de/also-gone` },
      { check: 'decimal_separator', url: `${ORIGIN}/fr`, count: 1, example: '1.5 mm: Rayon 1.5 mm' },
      { check: 'page_status', url: `${ORIGIN}/it`, count: 1, example: '500' },
    ];
    expect(out).toMatchObject({ pages: 3, links: 4, no_answer: 1, found: 4, by_check: { english_leftover: 1, link_broken: 1, decimal_separator: 1, page_status: 1 }, findings });
    expect(record).toHaveBeenCalledTimes(1);
    const run = record.mock.calls[0]![0];
    expect(run.at).toBe(at);
    expect([...run.read.page_status].sort()).toEqual([`${ORIGIN}/de`, `${ORIGIN}/fr`, `${ORIGIN}/it`]);
    // The text of a page that did not open was not read.
    expect([...run.read.english_leftover].sort()).toEqual([`${ORIGIN}/de`, `${ORIGIN}/fr`]);
    expect(run.unsure).toEqual([{ url: `${ORIGIN}/de`, target: `${ORIGIN}/de/silent` }]);
    // Addresses only: the example stays in the output of the run.
    expect(run.findings).toHaveLength(5);
    expect(run.findings).toEqual(expect.arrayContaining([
      { check: 'english_leftover', url: `${ORIGIN}/de`, target: '' },
      { check: 'link_broken', url: `${ORIGIN}/de`, target: `${ORIGIN}/de/also-gone` },
      { check: 'link_broken', url: `${ORIGIN}/de`, target: `${ORIGIN}/de/gone` },
      { check: 'decimal_separator', url: `${ORIGIN}/fr`, target: '' },
      { check: 'page_status', url: `${ORIGIN}/it`, target: '' },
    ]));
    // A wrong answer is asked for twice before it counts; only GET and HEAD are ever sent.
    expect(s.calls.filter((c) => c === 'HEAD /de/gone')).toHaveLength(2);
    expect(s.calls.every((c) => /^(GET|HEAD) /.test(c))).toBe(true);
  });

  it('our own outage is not a finding: the run fails and stores nothing', async () => {
    const record = vi.fn<SiteFindings['record']>(async () => {});
    const s = site({ '/de': 0, '/fr': 0, '/it': page('<p>ok</p>') });
    await expect(runTranslationCheck(env(['/de', '/fr', '/it']), { at, fetch: s.fetchStub, findings: { open: async () => [], record } })).rejects.toMatchObject({ name: 'site_unreachable' });
    await expect(runTranslationCheck(env([]), { at, fetch: s.fetchStub })).rejects.toMatchObject({ name: 'site_unreachable' });
    await expect(runTranslationCheck(env(null), { at, fetch: s.fetchStub })).rejects.toMatchObject({ code: 'config_missing' });
    expect(record).not.toHaveBeenCalled();
  });

  it('the output stays under the 8 KB of a run row', async () => {
    const langs = ['de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'];
    const pages: Record<string, string> = {};
    for (const l of langs) for (let i = 0; i < 12; i++) pages[`/${l}/${'long-address-'.repeat(8)}${i}`] = page(`<p>${ENGLISH.repeat(4)}</p><p>Rayon 1.5 mm ${'é'.repeat(300)}</p>`);
    const out = await runTranslationCheck(env(Object.keys(pages)), { at, fetch: site(pages).fetchStub });
    expect(out.found).toBeGreaterThan(KEPT);
    expect(out.findings).toHaveLength(KEPT);
    expect(new TextEncoder().encode(JSON.stringify(out)).length).toBeLessThan(8 * 1024);
  });
});
