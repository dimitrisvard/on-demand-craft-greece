// The counter of failed calls of the quote form (src/data-plane/form-errors.ts, roadmap WP 1.7) over the migrated
// schema: which answers count and as what, that nothing of the request is kept, the limit of the writes, a failing
// database, and the way through handleDataPlane. Synthetic data only.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signAccessToken } from '../../../shared/src/auth/session-token';
import { TURNSTILE_RESULT_HEADER } from '../../../shared/src/data/constants';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { handleDataPlane } from '../../src/data-plane/app';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { formErrorReason, NDA_FORM, noteFormResult, noteFormStatus, resetFormErrors, WRITES_PER_MINUTE } from '../../src/data-plane/form-errors';
import { opsEnv, testContext } from '../helpers/ops';

const PATH = '/rest/v1/rpc/create_public_rfq';
const SIGNING = ['form', 'errors', 'test', 'signing', 'value'].join('-');
const NOW = new Date('2026-12-24T10:00:30Z');

let sqlite: SqliteD1;
let printed: string[];

beforeEach(() => {
  resetFormErrors();
  sqlite = createSqliteDriver();
  printed = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void printed.push(a.map(String).join(' ')));
});
afterEach(() => {
  sqlite.close();
  vi.restoreAllMocks();
});

const context = () => testContext() as ExecutionContext & { pending: Promise<unknown>[] };
const settle = (ctx: ExecutionContext) => Promise.all((ctx as unknown as { pending: Promise<unknown>[] }).pending);
const counted = () => sqlite.rows('SELECT day, form, reason, count FROM form_errors ORDER BY day, reason');

async function note(status: number, now = NOW, method = 'POST', path = PATH, db: D1Database = sqlite.d1): Promise<number> {
  const ctx = context();
  noteFormResult({ DB: db }, ctx, method, path, status, now);
  const n = ctx.pending.length;
  await settle(ctx);
  return n;
}

describe('noteFormResult', () => {
  it('knows the call in every spelling that runs it, as the security check does', async () => {
    for (const p of ['rpc/create_public_rfq/', 'rpc/create%5Fpublic_rfq', '/rpc/create_public_rfq', 'rpc%2Fcreate_public_rfq']) await note(400, NOW, 'POST', `/rest/v1/${p}`);
    for (const p of ['/auth/v1/rpc/create_public_rfq', '/rest/v1/rpc/create_public_rfq/x', '/rest/v1/%', '/rest/v1']) await note(400, NOW, 'POST', p);
    expect(counted()).toMatchObject([{ reason: 'refused', count: 4 }]);
  });

  it('counts per UTC day and reason; good answers, other methods and other paths do not count', async () => {
    expect([200, 201, 429, 403, 500, 503, 400, 401, 404].map(formErrorReason)).toEqual([null, null, 'rate_limited', 'security_check', 'server', 'server', 'refused', 'refused', 'refused']);
    for (const status of [400, 401, 429, 503, 200]) await note(status);
    await note(400, new Date('2026-12-25T00:00:00Z'));
    await note(405, NOW, 'GET');
    await note(204, NOW, 'OPTIONS');
    await note(400, NOW, 'POST', '/rest/v1/rpc/has_role');
    expect(counted()).toEqual([
      { day: '2026-12-24', form: 'quote', reason: 'rate_limited', count: 1 },
      { day: '2026-12-24', form: 'quote', reason: 'refused', count: 2 },
      { day: '2026-12-24', form: 'quote', reason: 'server', count: 1 },
      { day: '2026-12-25', form: 'quote', reason: 'refused', count: 1 },
    ]);
  });

  it('a flood writes a few times a minute; what waits goes with the next write', async () => {
    let writes = 0;
    for (let i = 0; i < 500; i++) writes += await note(429);
    expect(writes).toBe(WRITES_PER_MINUTE);
    expect(counted()).toMatchObject([{ count: WRITES_PER_MINUTE }]);
    await note(429, new Date(NOW.getTime() + 60_000));
    expect(counted()).toMatchObject([{ count: 501 }]);
  });

  it('two forms keep their own numbers, also what waited after an outage', async () => {
    const broken = { batch: async () => { throw new Error('down'); }, prepare: () => ({ bind: () => ({}) }) } as unknown as D1Database;
    await note(400, NOW, 'POST', PATH, broken);
    const ctx = context();
    for (const status of [429, 200]) noteFormStatus({ DB: sqlite.d1 }, (p) => ctx.waitUntil(p), NDA_FORM, status, NOW);
    await settle(ctx);
    expect(counted().map((r) => [r.form, r.reason, r.count])).toEqual([['nda', 'rate_limited', 1], ['quote', 'refused', 1]]);
    expect(printed.join('\n')).toContain('quote');
  });

  it('a failing or missing database: nothing thrown, the number waits for the next write', async () => {
    const broken = { prepare: () => { throw new Error('secret detail'); }, batch: async () => { throw new Error('secret detail'); } } as unknown as D1Database;
    await note(400, NOW, 'POST', PATH, broken);
    expect(printed.join('\n')).toContain('form error not counted');
    expect(printed.join('\n')).not.toContain('secret detail');
    noteFormResult({}, context(), 'POST', PATH, 503, NOW);
    await note(400);
    expect(counted()).toMatchObject([{ reason: 'refused', count: 2 }]);
  });
});

describe('through handleDataPlane', () => {
  const env = (o: Partial<DataPlaneEnv> = {}) => ({ ...opsEnv({ SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) }), DB: sqlite.d1, AUTH_JWT_SECRET: SIGNING, ...o }) as DataPlaneEnv;
  const post = async (e: DataPlaneEnv, payload: unknown, headers: Record<string, string> = {}) => {
    const ctx = context();
    const r = await handleDataPlane(new Request(`https://www.micronshub.eu${PATH}`, {
      method: 'POST',
      headers: { apikey: 'microns-public-anon-key', 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7', ...headers },
      body: JSON.stringify({ p_payload: payload }),
    }), e, ctx);
    await settle(ctx);
    return r.status;
  };

  it('the refusals of the gate for visitors: security check failed, not reachable, too many for one address', async () => {
    const flags = { get: async (key: string) => (key === 'quote.turnstile_enforce' ? { enabled: true, value: {} } : null) } as unknown as KVNamespace;
    const limiter = { limit: async () => ({ success: false }) } as unknown as RateLimit;
    const payload = { contact_email: 'buyer@example.test', parts: [] };
    expect(await post(env({ FLAGS: flags }), payload)).toBe(403);
    expect(await post(env({ FLAGS: flags }), payload, { [TURNSTILE_RESULT_HEADER]: 'unavailable' })).toBe(503);
    expect(await post(env({ FLAGS: flags, AUTH_RATE_LIMIT_EMAIL: limiter }), payload, { [TURNSTILE_RESULT_HEADER]: 'ok' })).toBe(429);
    expect(counted().map((r) => [r.reason, r.count])).toEqual([['rate_limited', 1], ['security_check', 1], ['server', 1]]);
    expect(JSON.stringify(sqlite.rows('SELECT * FROM form_errors')) + printed.join('\n')).not.toMatch(/buyer|203\.0\.113/);
  });

  it('a refused payload, the limiter and an expired sign-in count; nothing of the request is stored or logged', async () => {
    const limiter = { limit: async () => ({ success: false }) } as unknown as RateLimit;
    expect(await post(env(), { general_notes: 'a buyer', parts: [] })).toBe(400);
    expect(await post(env({ DATA_RATE_LIMIT_PUBLIC: limiter }), { contact_email: 'buyer@example.test' })).toBe(429);
    const iat = Math.floor(Date.now() / 1000) - 7200;
    const { token } = await signAccessToken(
      { sub: '5a000000-0000-4000-8000-000000000001', email: 'buyer@example.test', sessionId: '5b000000-0000-4000-8000-000000000001', appMetadata: {}, userMetadata: {}, amr: { method: 'password', timestamp: iat }, iat },
      { secret: SIGNING, issuer: 'https://www.micronshub.eu/auth/v1' },
    );
    expect(await post(env(), { company_name: 'Example Ltd', parts: [] }, { authorization: `Bearer ${token}` })).toBe(401);
    expect(await post(env(), { company_name: 'Example Ltd', contact_email: 'buyer@example.test', parts: [] })).toBe(200);
    expect(counted()).toMatchObject([{ reason: 'rate_limited', count: 1 }, { reason: 'refused', count: 2 }]);
    const stored = JSON.stringify(sqlite.rows('SELECT * FROM form_errors'));
    expect(Object.keys(sqlite.rows('SELECT * FROM form_errors')[0]).sort()).toEqual(['count', 'day', 'form', 'id', 'reason']);
    for (const text of [stored, printed.join('\n')]) expect(text).not.toMatch(/buyer|203\.0\.113/);
  });
});
