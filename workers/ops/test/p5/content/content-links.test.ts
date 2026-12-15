// ContentLinksWorkflow over FakeStep (SEO work order 2026-12-15, Phases 2.1 and 2.3): the nightly link pass converts
// legacy anchors to references with computed local addresses, fixes spacing, keeps the previous body in
// article_revisions, is idempotent, runs while generation is paused, scans without writing in shadow or
// links_pass "scan", skips when the flag is off, and leaves a row alone when it changed between read and write.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { linkPassForGroup, linkPassForLanguage, loadLinkData } from '../../../src/content/link-pass-db';
import { runContentLinks } from '../../../src/workflows/content-links';
import { FakeStep } from '../../helpers/fake-step';
import { contentHarness, DATE, runByKey, T0, uuid, type ContentHarness } from './helpers';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const INSTANCE = `content-links-${DATE}`;
const STEEL = uuid('71', 1);
const ALU = uuid('71', 2);
const TS = '2026-09-01T00:00:00Z';

function setup(): ContentHarness {
  const h = contentHarness();
  h.db.seed('articles', [
    { id: uuid('e1', 1), title: 'Steel', slug: 'steel-guide', language: 'en', status: 'published', translation_id: STEEL, content: '<p>Steel.</p>', updated_at: TS },
    { id: uuid('e1', 2), title: 'Teräs', slug: 'teras-opas', language: 'fi', status: 'published', translation_id: STEEL, content: '<p>Teräs.</p>', updated_at: TS },
    { id: uuid('e1', 3), title: 'Alu', slug: 'alu-guide', language: 'en', status: 'published', translation_id: ALU, content: '<p>Compare results,<a href="/en/blog/steel-guide" target="_blank">steel</a>and <a href="/en/services">our manufacturing services</a>.</p>', updated_at: TS },
    // the Finnish article links the wrong folder (/fi/blog/) and the English slug; no German version of steel exists
    { id: uuid('e1', 4), title: 'Alu FI', slug: 'alu-opas', language: 'fi', status: 'published', translation_id: ALU, content: '<p>Katso <a href="/fi/blog/steel-guide">teräs</a>.</p><table><tr><td><strong>A:</strong>1</td></tr></table>', updated_at: TS },
    { id: uuid('e1', 5), title: 'Alu DE', slug: 'alu-leitfaden', language: 'de', status: 'published', translation_id: ALU, content: '<p>Siehe <a href="/de/blog/steel-guide">Stahl</a>.</p>', updated_at: TS },
  ]);
  return h;
}

const body = (h: ContentHarness, n: number): string => String(h.db.rows('articles').find((r) => r.id === uuid('e1', n))!.content);

async function run(h: ContentHarness, step = new FakeStep({ now: T0 })) {
  return { r: await runContentLinks({ date: DATE }, INSTANCE, { env: h.env, ports: h.ports, step }), step };
}

describe('ContentLinksWorkflow', () => {
  it('converts every language, saves previous bodies, closes the run with counts', async () => {
    const h = setup();
    const { r, step } = await run(h);
    expect(r.outcome).toBe('succeeded');
    expect(step.trace().filter((n) => n.startsWith('links-'))).toHaveLength(14);

    expect(body(h, 3)).toBe(`<p>Compare results, <a href="/en/blog/steel-guide" data-link="article:${STEEL}">steel</a> and <a href="/en/services" data-link="page:services">our manufacturing services</a>.</p>`);
    expect(body(h, 4)).toBe(`<p>Katso <a href="/fi/blogi/teras-opas" data-link="article:${STEEL}">teräs</a>.</p><table><tr><td><strong>A:</strong> 1</td></tr></table>`);
    // no German version of the target: the text stays, the reference stays, no link to another language
    expect(body(h, 5)).toBe(`<p>Siehe <span data-link="article:${STEEL}">Stahl</span>.</p>`);
    expect(body(h, 1)).toBe('<p>Steel.</p>');

    // body revisions of the link pass (the meta repair after it keeps its own, field meta_title etc., change set meta-<date>)
    const revs = h.db.rows('article_revisions').filter((x) => x.field === 'content');
    expect(revs.map((x) => x.article_id).sort()).toEqual([uuid('e1', 3), uuid('e1', 4), uuid('e1', 5)]);
    expect(new Set(revs.map((x) => x.change_set))).toEqual(new Set([`links-${DATE}`]));

    const runRow = runByKey(h, `content_daily.links:${DATE}`)!;
    expect(runRow.status).toBe('succeeded');
    expect(runRow.output).toMatchObject({ write: true, scanned: 5, changed: 3, written: 3, skipped: 0, unmapped: 0, unresolved: 1 });
  });

  it('is idempotent: a second pass changes nothing', async () => {
    const h = setup();
    await run(h);
    const before = h.db.rows('articles').map((x) => x.content);
    const data = await loadLinkData(h.ports.db);
    let changed = 0;
    for (const lang of ['en', 'fi', 'de']) changed += (await linkPassForLanguage(h.ports.db, lang, data, { write: true, changeSet: 'again' })).changed;
    expect(changed).toBe(0);
    expect(h.db.rows('articles').map((x) => x.content)).toEqual(before);
  });

  it('runs while generation is paused (steps ["sitemap"])', async () => {
    const h = setup();
    h.setFlag({ value: { steps: ['sitemap'] } });
    expect((await run(h)).r.outcome).toBe('succeeded');
    expect(body(h, 4)).toContain('/fi/blogi/teras-opas');
  });

  it('links_pass "scan" and shadow mode count without writing', async () => {
    for (const f of [{ value: { links_pass: 'scan' } }, { mode: 'shadow' as const }]) {
      const h = setup();
      h.setFlag(f);
      expect((await run(h)).r.outcome).toBe('succeeded');
      expect(body(h, 4)).toContain('href="/fi/blog/steel-guide"');
      expect(h.db.rows('article_revisions')).toEqual([]);
      expect(runByKey(h, `content_daily.links:${DATE}`)!.output).toMatchObject({ write: false, changed: 3, written: 0 });
    }
  });

  it('flag off -> skipped; a final run -> exists', async () => {
    const h = setup();
    h.setFlag({ enabled: false });
    expect((await run(h)).r.outcome).toBe('flag_off');
    expect(body(h, 4)).toContain('/fi/blog/steel-guide');
    const h2 = setup();
    await run(h2);
    expect((await run(h2)).r.outcome).toBe('exists');
  });

  it('a row changed between read and write is skipped, its revision kept once', async () => {
    const h = setup();
    const data = await loadLinkData(h.ports.db);
    const db = h.ports.db;
    const realSelect = db.select.bind(db);
    // the reader sees an older updated_at than the stored row: the guarded update matches nothing
    db.select = (async (table: string, q: unknown) => {
      const rows = await realSelect(table as never, q as never);
      return table === 'articles' ? rows.map((x) => ({ ...x, updated_at: '2026-01-01T00:00:00Z' })) : rows;
    }) as typeof db.select;
    const r = await linkPassForGroup(db, ALU, data, { write: true, changeSet: 'race' });
    expect(r).toMatchObject({ changed: 3, written: 0, skipped: 3 });
    expect(body(h, 4)).toContain('/fi/blog/steel-guide');
  });
});
