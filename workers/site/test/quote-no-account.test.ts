// The site's part of the quote request without an account (roadmap WP 2.1): the security check of the quote form's RPC
// (src/data/route.ts) and the visitor's country (src/visitor-country.ts). Synthetic data; siteverify is a stub.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleDataPlane } from '../src/data/route';
import type { SiteDataEnv } from '../src/data/env';
import { handleVisitorCountry } from '../src/visitor-country';

const BASE = 'https://www.micronshub.eu';
const RPC = `${BASE}/rest/v1/rpc/create_public_rfq`;
const RESULT = 'x-microns-turnstile';

let seen: Request[];
let siteverify: Array<Record<string, unknown> | Error>;

function env(flags: string[], o: Record<string, unknown> = {}): SiteDataEnv {
  return {
    SITE_ORIGIN: BASE, PREVIEW_HOSTNAMES: '', TURNSTILE_SECRET_KEY: ['turnstile', 'test', 'value'].join('-'),
    FLAGS: { get: async (keys: string[]) => new Map(keys.map((k) => [k, flags.includes(k) ? '{"enabled":true,"value":{}}' : null])) },
    OPS: { fetch: async (r: Request) => { seen.push(r); return Response.json([]); } },
    ...o,
  } as unknown as SiteDataEnv;
}
const ctx = {} as ExecutionContext;
const post = (headers: Record<string, string> = {}, url = RPC): Request => new Request(url, { method: 'POST', headers, body: '{"p_payload":{}}' });

beforeEach(() => {
  seen = [];
  siteverify = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async () => {
    const next = siteverify.shift() ?? new Error('unexpected call');
    if (next instanceof Error) throw next;
    return Response.json(next);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('create_public_rfq and the security check', () => {
  it('flag off: the very same request goes on, and a header of the visitor never does', async () => {
    const r = post({ 'x-turnstile-token': 't' });
    await handleDataPlane(r, env([]), ctx);
    expect(seen[0]).toBe(r);
    await handleDataPlane(post({ [RESULT]: 'ok' }), env([]), ctx);
    expect(seen[1].headers.get(RESULT)).toBeNull();
    expect(await seen[1].text()).toBe('{"p_payload":{}}');
  });

  it('flag on: ok, failed or unavailable, from the check and never from the visitor', async () => {
    const on = env(['quote.turnstile_enforce']);
    const good = { success: true, action: 'quote', hostname: 'www.micronshub.eu', challenge_ts: new Date().toISOString() };
    siteverify = [good, { ...good, action: 'contact' }, { ...good, hostname: 'evil.example' }, { success: false, 'error-codes': ['invalid-input-response'] }, new Error('down')];
    const result = async (headers: Record<string, string>, e = on): Promise<string | null> => {
      await handleDataPlane(post({ [RESULT]: 'ok', ...headers }), e, ctx);
      return (seen.at(-1) as Request).headers.get(RESULT);
    };
    const token = { 'x-turnstile-token': 'real-token' };
    expect(await result({})).toBeNull();
    expect([await result(token), await result(token), await result(token), await result(token), await result(token)]).toEqual(['ok', 'failed', 'failed', 'failed', 'unavailable']);
    expect(await result(token, env(['quote.turnstile_enforce'], { TURNSTILE_SECRET_KEY: undefined }))).toBe('unavailable');
  });

  it('every spelling of the path that runs the RPC is checked, and the header of a visitor never passes on any path', async () => {
    const on = env(['quote.turnstile_enforce']);
    const good = { success: true, action: 'quote', hostname: 'www.micronshub.eu', challenge_ts: new Date().toISOString() };
    for (const path of ['rpc/create_public_rfq/', 'rpc/create%5Fpublic_rfq', '/rpc/create_public_rfq', 'rpc%2Fcreate_public_rfq']) {
      const url = `${BASE}/rest/v1/${path}`;
      await handleDataPlane(post({ [RESULT]: 'ok' }, url), on, ctx);
      expect((seen.at(-1) as Request).headers.get(RESULT)).toBeNull();
      siteverify = [good];
      await handleDataPlane(post({ 'x-turnstile-token': 'real-token' }, url), on, ctx);
      expect((seen.at(-1) as Request).headers.get(RESULT)).toBe('ok');
    }
    for (const path of ['/rest/v1/rfqs', '/auth/v1/signup', '/functions/v1/x']) {
      await handleDataPlane(post({ [RESULT]: 'ok' }, `${BASE}${path}`), on, ctx);
      expect((seen.at(-1) as Request).headers.get(RESULT)).toBeNull();
    }
  });

  it('other paths are not touched', async () => {
    const r = post({}, `${BASE}/rest/v1/rpc/quote_accept`);
    await handleDataPlane(r, env(['quote.turnstile_enforce']), ctx);
    expect(seen[0]).toBe(r);
  });
});

describe('GET /api/visitor-country', () => {
  const ask = (country: unknown, flags = ['quote.no_account'], method = 'GET'): Promise<Response | null> => {
    const r = new Request(`${BASE}/api/visitor-country`, { method });
    Object.defineProperty(r, 'cf', { value: { country } });
    return handleVisitorCountry(r, env(flags));
  };
  it('the country, or null when it is unknown; never cached; nothing while the flag is off', async () => {
    const de = (await ask('DE')) as Response;
    expect([de.status, de.headers.get('cache-control'), await de.json()]).toEqual([200, 'no-store', { country: 'DE' }]);
    for (const v of ['XX', 'T1', undefined, 5]) expect(await ((await ask(v)) as Response).json()).toEqual({ country: null });
    expect(await ask('DE', [])).toBeNull();
    expect(await ask('DE', ['quote.no_account'], 'POST')).toBeNull();
  });
});
