// The weekly outbound-pool check (SEO work order 2026-12-15, Phase 2.4 item 4): ISO catalogue pages against ISO Open
// Data, other entries by request; blocked publishers, two strikes to 'dead', revival on a 200, withdrawn standards
// pointed at their successor with the citing articles listed; run by content-links on Mondays only.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { checkIsoEntries, checkWebEntries, httpVerdict, isoIdOf, isoVerdict, ISO_OPEN_DATA_URL, pageTitle, poolCheckTargets, scanIsoOpenData, titleMatches } from '../../../src/content/pool-check';
import { isPoolCheckDay, runContentLinks } from '../../../src/workflows/content-links';
import { FakeStep } from '../../helpers/fake-step';
import { contentHarness, runByKey, T0, type ContentHarness } from './helpers';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const NOW = '2026-12-21T03:20:00.000+00:00';
const ISO_LINES = [
  '{"id":1,"deliverableType":"IS","reference":"ISO 1:2002","currentStage":9599,"replacedBy":[5]}',
  '{"id":2,"deliverableType":"IS","reference":"ISO 2768-1:1989","currentStage":9599,"replacedBy":[9]}',
  '{"id":3,"deliverableType":"IS","reference":"ISO 286-1:2010","currentStage":9093,"replacedBy":null}',
  '{"id":9,"deliverableType":"IS","reference":"ISO 2768:2026","currentStage":6060,"replacedBy":null}',
].join('\n');

function stream(text: string, chunk = 17): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  let i = 0;
  return new ReadableStream({
    pull(c) {
      if (i >= bytes.length) return c.close();
      c.enqueue(bytes.slice(i, i + chunk));
      i += chunk;
    },
  });
}

const entry = (id: string, url: string, o: Record<string, unknown> = {}) => ({ id, publisher: 'x', kind: 'standard', title: o.title ?? 'Aluminium alloys data sheet', url, url_by_lang: null, lang: 'en', supports: 's', status: 'active', verified: 'v', added_by: 'seed', fail_count: 0, ...o });

function seeded(): ContentHarness {
  const h = contentHarness();
  h.db.seed('outbound_link_pool', [
    entry('iso-2768-1', 'https://www.iso.org/standard/2.html'),
    entry('iso-286-1', 'https://www.iso.org/standard/3.html'),
    entry('iso-2768-2026', 'https://www.iso.org/standard/9.html'),
    entry('nist-al', 'https://www.nist.gov/al'),
    entry('lex', 'https://eur-lex.europa.eu/eli/reg/2023/1230/oj'),
    entry('gone', 'https://example.org/gone', { fail_count: 1 }),
    entry('gone-once', 'https://example.org/gone-once'),
    entry('back', 'https://example.org/back', { status: 'dead', fail_count: 3 }),
    entry('off', 'https://example.org/off', { status: 'disabled' }),
  ]);
  h.db.seed('article_outbound_links', [{ translation_id: '00000000-0000-4000-8000-0000000000aa', pool_id: 'iso-2768-1', position: 1, supports_sentence: 's' }]);
  return h;
}

const fakeFetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url === ISO_OPEN_DATA_URL) return new Response(stream(ISO_LINES));
  if (url.includes('nist.gov')) return new Response('<html><head><title>Aluminium Alloys | NIST</title></head></html>', { headers: { 'content-type': 'text/html' } });
  if (url.includes('eur-lex')) return new Response('', { status: 202 });
  if (url.includes('gone')) return new Response('', { status: 404 });
  if (url.includes('back')) return new Response('<title>Aluminium data</title>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
  return new Response('', { status: 500 });
}) as typeof fetch;

const pool = (h: ContentHarness, id: string) => h.db.rows('outbound_link_pool').find((r) => r.id === id)!;

describe('pool check: pure parts', () => {
  it('reads ISO ids, stages and HTTP verdicts', async () => {
    expect(isoIdOf('https://www.iso.org/standard/12345.html')).toBe(12345);
    expect(isoIdOf('https://www.iso.org/fr/standard/12345.html')).toBe(12345);
    expect(isoIdOf('https://www.iso.org/obp/ui')).toBeNull();
    const found = await scanIsoOpenData(stream(ISO_LINES), new Set([2, 3, 77]));
    expect([...found.keys()].sort()).toEqual([2, 3]);
    expect(isoVerdict(found.get(2))).toBe('withdrawn');
    expect(isoVerdict(found.get(3))).toBe('published');
    expect(isoVerdict(undefined)).toBe('not_found');
    expect(isoVerdict({ id: 4, reference: 'ISO/DIS 4', currentStage: 4020, replacedBy: null })).toBe('not_published');
    expect(httpVerdict(200, 'nist.gov')).toBe('ok');
    expect(httpVerdict(403, 'iso.org')).toBe('blocked');
    expect(httpVerdict(202, 'eur-lex.europa.eu')).toBe('blocked');
    expect(httpVerdict(403, 'example.org')).toBe('error');
    expect(httpVerdict(410, 'example.org')).toBe('missing');
    expect(pageTitle('<head><title>\n A  B </title>')).toBe('A B');
    expect(titleMatches('Aluminium alloys data sheet', 'Aluminium | NIST')).toBe(true);
    expect(titleMatches('Aluminium alloys data sheet', 'Page not available')).toBe(false);
  });
});

describe('pool check against the pool table', () => {
  it('ISO entries: published ones pass, a withdrawn one gets its successor and the citing articles are listed', async () => {
    const h = seeded();
    const t = await poolCheckTargets(h.db);
    expect(t.iso.map((r) => r.id)).toEqual(['iso-2768-1', 'iso-2768-2026', 'iso-286-1']);
    expect(t.web.map((r) => r.id)).toEqual(['back', 'gone', 'gone-once', 'lex', 'nist-al']);
    const r = await checkIsoEntries(h.db, t.iso, { fetch: fakeFetch, now: NOW, write: true });
    expect(r.ok).toBe(2);
    expect(r.iso_withdrawn).toEqual([{ id: 'iso-2768-1', replacement_id: 'iso-2768-2026', articles: ['00000000-0000-4000-8000-0000000000aa'] }]);
    expect(pool(h, 'iso-2768-1')).toMatchObject({ replacement_id: 'iso-2768-2026', status: 'active', last_checked_at: NOW });
  });

  it('web entries: ok, blocked publisher, second 404 makes dead, first 404 counts, a 200 revives', async () => {
    const h = seeded();
    const t = await poolCheckTargets(h.db);
    const r = await checkWebEntries(h.db, t.web, { fetch: fakeFetch, now: NOW, write: true });
    expect(r).toMatchObject({ checked: 5, ok: 2, blocked: ['lex'], dead: ['gone'], missing: ['gone-once'], revived: ['back'] });
    expect(pool(h, 'nist-al')).toMatchObject({ status: 'active', last_http_status: 200, last_title: 'Aluminium Alloys | NIST', fail_count: 0 });
    expect(pool(h, 'lex').status).toBe('blocked_check');
    expect(pool(h, 'gone')).toMatchObject({ status: 'dead', fail_count: 2 });
    expect(pool(h, 'gone-once')).toMatchObject({ status: 'active', fail_count: 1 });
    expect(pool(h, 'back')).toMatchObject({ status: 'active', fail_count: 0 });
    expect(pool(h, 'off').last_checked_at ?? null).toBeNull();
  });

  it('a dry run reports and writes nothing', async () => {
    const h = seeded();
    const t = await poolCheckTargets(h.db);
    const r = await checkWebEntries(h.db, t.web, { fetch: fakeFetch, now: NOW, write: false });
    expect(r.dead).toEqual(['gone']);
    expect(pool(h, 'gone').status).toBe('active');
  });
});

describe('content-links runs the pool check on Mondays only', () => {
  it('Monday: the pool report is in the run output', async () => {
    expect(isPoolCheckDay('2026-12-21')).toBe(true);
    expect(isPoolCheckDay('2026-10-08')).toBe(false);
    const h = seeded();
    const date = '2026-12-21';
    const r = await runContentLinks({ date }, `content-links-${date}`, { env: h.env, ports: h.ports, step: new FakeStep({ now: T0 }), fetch: fakeFetch });
    expect(r.outcome).toBe('succeeded');
    const out = runByKey(h, `content_daily.links:${date}`)!.output as { pool: { checked: number; dead: string[]; iso_withdrawn: unknown[] } };
    expect(out.pool.checked).toBe(8);
    expect(out.pool.dead).toEqual(['gone']);
    expect(out.pool.iso_withdrawn).toHaveLength(1);
  });

  it('a failing ISO download is recorded and the link pass still succeeds', async () => {
    const h = seeded();
    const date = '2026-12-21';
    const failing = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;
    const r = await runContentLinks({ date }, `content-links-${date}`, { env: h.env, ports: h.ports, step: new FakeStep({ now: T0 }), fetch: failing });
    expect(r.outcome).toBe('succeeded');
    const out = runByKey(h, `content_daily.links:${date}`)!.output as { pool_error?: string };
    expect(out.pool_error).toMatch(/^pool-iso: /);
  });
});
