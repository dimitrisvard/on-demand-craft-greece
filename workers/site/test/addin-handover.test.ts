// /api/addin-handover and /{lang}/addin-handover in the router of microns-site (roadmap WP 10.6): switched off, both are
// unknown addresses; switched on, they are answered. The rules themselves: workers/ops/test/addin-handover/.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGES } from '../../../middleware/types';
import { localizedPath } from '../../../middleware/slugs';
import { ADDIN_PAGE_TEXT } from '../src/addin-page';
import type { Env } from '../src/env';
import worker from '../src/index';
import { installUpstream } from './gate-support';
import { runWorker } from './helpers/seo-harness';
import { MemoryKV, TestContext } from './helpers/kv';

const ORIGIN = 'https://www.micronshub.eu';
let kv: MemoryKV;
let used: string[];
const env = (): Env => ({
  SITE_ORIGIN: ORIGIN, API_FORWARD_ORIGIN: 'https://forward.example.test', FLAGS: kv.asBinding(),
  ASSETS: { fetch: async () => new Response('<!doctype html><html><head><title>x</title></head><body><div id="root"></div></body></html>', { headers: { 'content-type': 'text/html' } }) },
  PRIVATE_FILES: { put: async () => { used.push('put'); }, get: async () => { used.push('get'); return null; } },
  OPS: { handle: async () => { used.push('ops'); return new Response('Not Found', { status: 404 }); } },
} as unknown as Env);
const send = (path: string, init?: RequestInit): Promise<Response> => worker.fetch(new Request(`${ORIGIN}${path}`, init), env(), new TestContext() as unknown as ExecutionContext);
const seen = async (r: Response): Promise<[number, Array<[string, string]>, string]> => [r.status, [...r.headers], await r.text()];

beforeEach(async () => {
  await installUpstream();
  kv = new MemoryKV();
  used = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([['missing', null], ['off', '{"enabled":false}'], ['malformed', '{"enabled":"yes"}']])('flag %s: both answer like an address that does not exist', async (_, flag) => {
  if (flag) kv.store.set('site.addin_handover', flag);
  kv.store.set('seo.strict_404', '{"enabled":true}');
  for (const method of ['POST', 'GET', 'OPTIONS']) {
    const init = { method, headers: { 'X-Microns-Addin': '1' }, ...(method === 'POST' ? { body: 'x' } : {}) };
    for (const path of ['/api/addin-handover', '/api/addin-handover/open']) expect(await seen(await send(path, init)), `${method} ${path}`).toEqual(await seen(await send('/api/no-such-path', init)));
  }
  const mine = await seen(await send('/de/addin-handover'));
  const other = await seen(await send('/de/no-such-page-x'));
  expect([mine[0], mine[2].replaceAll('addin-handover', 'no-such-page-x')]).toEqual([other[0], other[2]]);
  expect(used).toEqual([]);
  // With the site's data at hand that is a real 404, for the page handler as for every unknown address.
  const run = await runWorker('/de/addin-handover', { emptyForUnknown: true, flags: kv });
  expect(run.outcome?.status).toBe(404);
});

describe('switched on', () => {
  beforeEach(() => { kv.store.set('site.addin_handover', '{"enabled":true,"value":{}}'); });

  it('answers the page in every language with its own policy', async () => {
    for (const lang of LANGUAGES) {
      const r = await send(`/${lang}/addin-handover`);
      const html = await r.text();
      expect(r.status).toBe(200);
      expect(r.headers.get('content-security-policy')).toContain("default-src 'none'");
      expect(r.headers.get('x-microns-addin')).toBe('1');
      expect(r.headers.get('referrer-policy')).toBe('no-referrer');
      for (const s of [...ADDIN_PAGE_TEXT[lang], `href="${localizedPath(lang, 'quote')}"`]) expect(html).toContain(s);
    }
    expect(new Set(Object.values(ADDIN_PAGE_TEXT).map((t) => t[0])).size).toBe(LANGUAGES.length);
    expect(used).toEqual([]);
  });

  it('refuses while a part of the protection is missing, and never shares its answer with other sites', async () => {
    const r = await send('/api/addin-handover', { method: 'POST', headers: { 'X-Microns-Addin': '1', 'CF-Connecting-IP': '203.0.113.9' }, body: 'x' });
    expect([r.status, await r.json()]).toEqual([503, { error: 'unavailable' }]);
    expect([...r.headers.keys()].filter((h) => h.startsWith('access-control'))).toEqual([]);
    expect(used).toEqual([]);
  });
});
