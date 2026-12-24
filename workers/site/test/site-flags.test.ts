// Switches of the public pages (src/site-flags.ts, roadmap WP 1.3): the renderer helper and GET /api/site-flags.
// Off for every kind of failure; only flags that are on and only their public fields leave the Worker; one KV read.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlagRegistry, SiteFlagKey } from '../../shared/src/flags/registry';
import type { Env } from '../src/env';
import worker from '../src/index';
import { handleSiteFlags, readSiteFlags, SITE_FLAGS_TIMEOUT_MS, siteNames } from '../src/site-flags';
import { MemoryKV, TestContext } from './helpers/kv';

const entry = (more: Partial<FlagRegistry[string]> = {}): FlagRegistry[string] => ({ group: 'website', label: 'Test', summary: 'Shows a test on a page.', edit: true, ...more });
const REGISTRY: FlagRegistry = {
  'site.a': entry({ public_values: ['live', 'missing'] }),
  'quote.b': entry(),
  'portal.c': entry({ needs: [{ kind: 'env', names: ['SITE_KEY', 'OTHER_KEY'], worker: 'site', first: 'Set it.' }, { kind: 'env', names: ['OPS_KEY'], first: 'Set it.' }] }),
  'agent.d': entry({ public_values: ['secret'] }),
};
const keys = (...k: string[]) => k as unknown as SiteFlagKey[];
const key = (k: string) => k as unknown as SiteFlagKey;

let kv: MemoryKV;
const env = () => ({ FLAGS: kv.asBinding() });
const put = (k: string, record: unknown) => kv.store.set(k, typeof record === 'string' ? record : JSON.stringify(record));

beforeEach(() => {
  kv = new MemoryKV();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('readSiteFlags', () => {
  it('on with its value, off, missing, malformed', async () => {
    put('site.a', { enabled: true, value: { live: true, x: 1 }, rev: 3 });
    put('quote.b', { enabled: false, value: { x: 1 } });
    const f = await readSiteFlags(env(), keys('site.a', 'quote.b', 'portal.c'), REGISTRY);
    expect([f.on(key('site.a')), f.on(key('quote.b')), f.on(key('portal.c')), f.failed]).toEqual([true, false, false, false]);
    expect(f.value(key('site.a'))).toEqual({ live: true, x: 1 });
    expect(f.value(key('quote.b'))).toEqual({});
    for (const bad of ['', 'x', '[]', 'null', '{"enabled":"true"}', '{"enabled":1}', '{"enabled":true,"value":"x"}', '{"enabled":true,"value":[]}']) {
      put('site.a', bad);
      expect((await readSiteFlags(env(), keys('site.a'), REGISTRY)).on(key('site.a')), bad).toBe(false);
    }
  });

  it('keys outside the list and keys of agents are off and not read', async () => {
    put('site.zzz', { enabled: true });
    put('agent.d', { enabled: true });
    const f = await readSiteFlags(env(), keys('site.zzz', 'agent.d'), REGISTRY);
    expect([f.on(key('site.zzz')), f.on(key('agent.d'))]).toEqual([false, false]);
    expect(kv.gets).toEqual([]);
  });

  it('a KV error and a KV read that hangs: every flag off within the time limit', async () => {
    put('site.a', { enabled: true });
    kv.failGet = true;
    expect(await readSiteFlags(env(), keys('site.a'), REGISTRY).then((f) => [f.on(key('site.a')), f.failed])).toEqual([false, true]);
    kv.failGet = false;
    kv.hangGet = true;
    vi.useFakeTimers();
    const read = readSiteFlags(env(), keys('site.a'), REGISTRY);
    await vi.advanceTimersByTimeAsync(SITE_FLAGS_TIMEOUT_MS);
    expect((await read).on(key('site.a'))).toBe(false);
  });
});

describe('GET /api/site-flags', () => {
  const get = (method = 'GET') => handleSiteFlags(new Request('https://www.micronshub.eu/api/site-flags', { method }), env(), REGISTRY);

  it('names only flags that are on, with their public fields', async () => {
    put('site.a', { enabled: true, value: { live: false, internal: 'x' }, rev: 9, updated_at: 'x' });
    put('quote.b', { enabled: true, value: { internal: 'x' } });
    put('portal.c', { enabled: false, value: { internal: 'x' } });
    put('agent.d', { enabled: true, value: { secret: 'x' } });
    const res = await get();
    expect(await res.json()).toEqual({ v: 1, flags: { 'site.a': { live: false }, 'quote.b': {} } });
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('after a failed read: empty and not cached', async () => {
    put('site.a', { enabled: true });
    kv.failGet = true;
    const res = await get();
    expect([res.status, await res.json(), res.headers.get('cache-control')]).toEqual([200, { v: 1, flags: {} }, 'no-store']);
  });

  it('GET and HEAD only', async () => {
    const head = await get('HEAD');
    expect([head.status, await head.text()]).toEqual([200, '']);
    const post = await get('POST');
    expect([post.status, post.headers.get('allow')]).toEqual([405, 'GET, HEAD']);
  });

  it('is served by the Worker, without microns-ops, and never forwarded', async () => {
    const outside = vi.fn();
    vi.stubGlobal('fetch', outside);
    const full = { FLAGS: kv.asBinding(), SEO_CACHE: new MemoryKV().asBinding(), PREVIEW_HOSTNAMES: '', SEO_STRICT_404: 'false', API_FORWARD_TO_VERCEL: 'true', API_FORWARD_ORIGIN: 'https://upstream.example.test' } as unknown as Env;
    const res = await worker.fetch(new Request('https://www.micronshub.eu/api/site-flags'), full, new TestContext().asContext());
    vi.unstubAllGlobals();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ v: 1, flags: {} });
    expect(outside).not.toHaveBeenCalled();
  });
});

describe('siteNames', () => {
  it('names set on this Worker that the list asks of it, never a value or an ops name', () => {
    expect(siteNames({ SITE_KEY: 'value', OTHER_KEY: ' ', OPS_KEY: 'x', MORE: 'x' }, REGISTRY)).toEqual(['SITE_KEY']);
    expect(siteNames({}, REGISTRY)).toEqual([]);
  });
});
