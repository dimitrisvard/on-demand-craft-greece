// api/_lib/gsc-client.js with answers in the shape of Google's documentation (roadmap WP 7.2): one try per question, a fixed
// code per kind of refusal, a new connection counts without a restart, and no secret in an error.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Client = typeof import('../../../../api/_lib/gsc-client.js') & { searchAnalytics(q: Record<string, unknown>): Promise<{ rows?: unknown[] }> };
const CONFIG = { client_id: 'client-1', client_secret: 'secret-value', refresh_token: 'refresh-value', service_account: {}, site_url: 'sc-domain:micronshub.eu' };

let config: Record<string, unknown> | null;
let token: () => Response;
let api: () => Response;
let calls: string[];
let client: Client;
let now: number;

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('SUPABASE_URL', 'https://data.example.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service-value');
  now = Date.parse('2026-12-28T05:30:00Z');
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  config = { ...CONFIG };
  calls = [];
  token = () => Response.json({ access_token: 'access-value', expires_in: 3599, token_type: 'Bearer' });
  api = () => Response.json({ rows: [{ keys: ['bend radius'], clicks: 1, impressions: 9, ctr: 0.1, position: 9.4 }], responseAggregationType: 'byProperty' });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url.hostname);
    if (url.hostname === 'data.example.test') return config ? Response.json(config) : Response.json({ code: 'PGRST116', message: 'no rows' }, { status: 406 });
    if (url.hostname === 'oauth2.googleapis.com') {
      calls.push(String(new URLSearchParams(String(init?.body)).get('refresh_token')));
      return token();
    }
    return api();
  });
  client = (await import('../../../../api/_lib/gsc-client.js')) as unknown as Client;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ask = () => client.searchAnalytics({ startDate: '2026-11-28', endDate: '2026-12-25', dimensions: ['query'] });
const failure = async () => {
  const e = (await ask().then(() => null, (x: unknown) => x)) as Error & { code?: string; status?: number };
  expect(e).toBeInstanceOf(Error);
  expect(`${e.message} ${JSON.stringify(e)}`).not.toMatch(/secret-value|refresh-value|access-value/);
  return e;
};
const google = () => calls.filter((c) => c.endsWith('googleapis.com'));

describe('gsc-client', () => {
  it('reads with one token call; the token is used again', async () => {
    expect((await ask()).rows).toHaveLength(1);
    await ask();
    expect(google()).toEqual(['oauth2.googleapis.com', 'www.googleapis.com', 'www.googleapis.com']);
  });

  it.each([
    ['invalid_grant', 400], ['unauthorized_client', 401], ['invalid_client', 401],
  ])('a connection Google declines (%s): AUTH_FAILED after one call, with the way to renew it', async (error, status) => {
    token = () => Response.json({ error, error_description: 'refresh-value' }, { status });
    const e = await failure();
    expect(e).toMatchObject({ code: 'AUTH_FAILED', status });
    expect(e.message).toContain('Connect Google');
    expect(google()).toEqual(['oauth2.googleapis.com']);
  });

  it('no row: NOT_CONNECTED without a call to Google', async () => {
    config = null;
    expect((await failure()).code).toBe('NOT_CONNECTED');
    expect(google()).toEqual([]);
  });

  it.each([
    ['403 of the property', 403, { error: { code: 403, message: 'User does not have sufficient permission', errors: [{ reason: 'forbidden' }], status: 'PERMISSION_DENIED' } }, 'AUTH_FAILED'],
    ['403 of a quota', 403, { error: { code: 403, message: 'Quota exceeded', errors: [{ reason: 'quotaExceeded' }] } }, 'RATE_LIMITED'],
    ['429', 429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED' } }, 'RATE_LIMITED'],
    ['500', 500, { error: { code: 500, status: 'INTERNAL' } }, 'API_ERROR'],
  ])('%s', async (_name, status, body, code) => {
    api = () => Response.json(body, { status });
    expect(await failure()).toMatchObject({ code, status });
    expect(google()).toHaveLength(2);
  });

  it('an answer that is no JSON is an error of the API, not of the parser', async () => {
    api = () => new Response('<html>Bad Gateway</html>', { status: 502 });
    expect(await failure()).toMatchObject({ code: 'API_ERROR', status: 502 });
  });

  it('a new connection counts at once after a refusal, and within a minute otherwise', async () => {
    token = () => Response.json({ error: 'invalid_grant' }, { status: 400 });
    await failure();
    config = { ...CONFIG, refresh_token: 'second' };
    token = () => Response.json({ access_token: 'a2', expires_in: 3599 });
    await ask();
    config = { ...CONFIG, refresh_token: 'third' };
    await ask();
    expect(calls).not.toContain('third');
    now += 61_000;
    await ask();
    expect(calls).toContain('third');
  });
});
