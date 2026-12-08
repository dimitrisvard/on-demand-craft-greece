// Every error code of §4.4.8 with its status and body, the D1 failure mapping of §4.4.9 on the way out of the
// engine (unavailable → 503 PGRST000 after one retry of a read, too_big → 400 PGRST100, never 500), the header and
// path rules of §4.4.1, and the 503 answers of every data-plane surface (§4.14). PGRST301 (an invalid bearer) is
// answered by principal resolution before handleRest is reached (§4.5, WP7-7) and is not produced here.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EngineFixture } from '../../helpers/data-fixtures';
import { ANON, SERVICE, engineFixture, restCall, seed, userPrincipal } from '../../helpers/data-fixtures';
import { sqlErrorShape } from '../../../src/data/driver';
import { createEngine } from '../../../src/data/engine';
import { errorResponse, pgError, sqlFailure, surfaceUnavailable } from '../../../src/data/errors';
import { handleRest } from '../../../src/data/rest';
import type { SqlDriver, SqlStatement } from '../../../src/data/types';
import { MINI_DDL, MINI_SCHEMA, P1, P2 } from './mini-schema';

let fx: EngineFixture;

function call(method: string, target: string, params: Array<[string, string]> = [], body?: unknown, headers: Record<string, string> = {}) {
  return restCall(fx.engine, SERVICE, method, target, params, { body, headers });
}

const body = (code: string, message: string, details: string | null = null, hint: string | null = null) => ({ code, details, hint, message });

describe('PostgREST error codes and statuses (mini schema)', () => {
  beforeEach(() => {
    fx = engineFixture({ migrations: false, sql: MINI_DDL, schema: MINI_SCHEMA });
    seed(fx.db, MINI_SCHEMA, 'parents', [{ id: P1, name: 'p', code: 'p1' }]);
    seed(fx.db, MINI_SCHEMA, 'children', [{ id: P2, parent_id: P1 }]);
  });

  it.each<[string, () => Promise<{ status: number; body: any; headers: Headers }>, number, string]>([
    ['PGRST100 parse error', () => call('GET', 'parents', [['select', 'id::text']]), 400, 'PGRST100'],
    ['PGRST102 invalid body', () => call('POST', 'parents', [], '{not json'), 400, 'PGRST102'],
    ['PGRST106 schema', () => call('GET', 'parents', [], undefined, { 'Accept-Profile': 'storage' }), 406, 'PGRST106'],
    ['PGRST106 content profile', () => call('POST', 'parents', [], { name: 'x' }, { 'Content-Profile': 'auth' }), 406, 'PGRST106'],
    ['PGRST107 media type', () => call('GET', 'parents', [], undefined, { Accept: 'text/csv' }), 406, 'PGRST107'],
    ['PGRST116 single', () => call('GET', 'parents', [['code', 'eq.none']], undefined, { Accept: 'application/vnd.pgrst.object+json' }), 406, 'PGRST116'],
    ['PGRST117 PUT', () => call('PUT', 'parents', [], { name: 'x' }), 405, 'PGRST117'],
    ['PGRST117 OPTIONS', () => call('OPTIONS', 'parents'), 405, 'PGRST117'],
    ['PGRST117 GET on a function', () => call('GET', 'rpc/whatever'), 405, 'PGRST117'],
    ['PGRST200 relationship not found', () => call('GET', 'parents', [['select', 'id,wide(id)']]), 400, 'PGRST200'],
    ['PGRST201 ambiguous relationship', () => call('GET', 'parents', [['select', 'id,twofk(id)']]), 300, 'PGRST201'],
    ['PGRST202 function not found', () => call('POST', 'rpc/no_such_function', [], {}), 404, 'PGRST202'],
    ['PGRST204 column not found', () => call('POST', 'parents', [], { name: 'x', part_id: 'y' }), 400, 'PGRST204'],
    ['PGRST205 table not found', () => call('GET', 'no_such_table'), 404, 'PGRST205'],
    ['21000 unfiltered UPDATE', () => call('PATCH', 'parents', [], { name: 'x' }), 400, '21000'],
    ['21000 unfiltered DELETE', () => call('DELETE', 'parents'), 400, '21000'],
    ['22P02 value does not encode', () => call('GET', 'parents', [['id', 'eq.undefined']]), 400, '22P02'],
    ['22003 numeric overflow', () => call('POST', 'kinds', [], { n: 123456789.1 }), 400, '22003'],
    ['23502 NOT NULL', () => call('POST', 'parents', [], { name: null }), 400, '23502'],
    ['23503 FK on insert', () => call('POST', 'children', [], { parent_id: '99999999-9999-4999-8999-999999999999' }), 409, '23503'],
    ['23503 FK on delete', () => call('DELETE', 'parents', [['id', `eq.${P1}`]]), 409, '23503'],
    ['23505 unique', () => call('POST', 'parents', [], { name: 'x', code: 'p1' }), 409, '23505'],
    ['23514 CHECK', () => call('POST', 'kinds', [], { i: -5000 }), 400, '23514'],
    ['42501 anon on a server table', () => restCall(fx.engine, ANON, 'GET', 'parents'), 401, '42501'],
    ['42501 anon write on a server table', () => restCall(fx.engine, ANON, 'POST', 'parents', [], { body: { name: 'x' } }), 401, '42501'],
    ['42703 unknown column', () => call('GET', 'parents', [['order', 'nope.asc']]), 400, '42703'],
    ['42P10 no matching unique key', () => call('POST', 'parents', [['on_conflict', 'name']], { name: 'x' }, { Prefer: 'resolution=merge-duplicates' }), 400, '42P10'],
  ])('%s', async (_, run, status, code) => {
    const r = await run();
    expect(r.status, JSON.stringify(r.body)).toBe(status);
    expect(r.body.code).toBe(code);
    expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(Object.keys(r.body).sort()).toEqual(['code', 'details', 'hint', 'message']);
  });

  it('the exact bodies of the fixed messages', async () => {
    expect((await call('GET', 'no_such_table')).body).toEqual(body('PGRST205', "Could not find the table 'public.no_such_table' in the schema cache"));
    expect((await call('PUT', 'parents', [], {})).body).toEqual(body('PGRST117', 'Unsupported HTTP method: PUT'));
    expect((await call('GET', 'parents', [], undefined, { 'Accept-Profile': 'x' })).body).toEqual(body('PGRST106', 'The schema must be one of the following: public'));
    const fn = await call('POST', 'rpc/no_such_function', [], {});
    expect(fn.body.message).toBe('Could not find the function public.no_such_function without parameters in the schema cache');
    const fnArgs = await call('POST', 'rpc/no_such_function', [], { b: 1, a: 2 });
    expect(fnArgs.body.message).toBe('Could not find the function public.no_such_function(a, b) in the schema cache');
    expect((await call('DELETE', 'parents', [['id', `eq.${P1}`]])).body).toEqual(
      body('23503', 'update or delete on table "parents" violates foreign key constraint "children_parent_id_fkey" on table "children"'),
    );
  });

  it('401 without apikey or Authorization; Authorization alone or ?apikey= is enough', async () => {
    const none = await restCall(fx.engine, SERVICE, 'GET', 'parents', [], { noApiKey: true });
    expect(none.status).toBe(401);
    expect(none.body).toEqual({ message: 'No API key found in request', hint: 'No `apikey` request header or url param was found.' });
    expect((await restCall(fx.engine, SERVICE, 'GET', 'parents', [], { noApiKey: true, headers: { Authorization: 'Bearer x' } })).status).toBe(200);
    expect((await restCall(fx.engine, SERVICE, 'GET', 'parents', [['apikey', 'x']], { noApiKey: true })).status).toBe(200);
  });

  it('GET /rest/v1/ (the root) and a nested path → 404', async () => {
    expect((await call('GET', '')).status).toBe(404);
    expect((await call('GET', 'parents/1')).status).toBe(404);
  });

  it('Accept: */* and application/json are served; profile public is accepted', async () => {
    expect((await call('GET', 'parents', [], undefined, { Accept: '*/*', 'Accept-Profile': 'public' })).status).toBe(200);
    expect((await call('GET', 'parents', [], undefined, { Accept: 'application/json, text/plain' })).status).toBe(200);
  });

  it('PGRST413: a body above the limit (declared or actual) → 413 and nothing written', async () => {
    const big = { name: 'x'.repeat(200) };
    const request = new Request('https://data.microns.internal/rest/v1/parents', { method: 'POST', headers: { apikey: 'k', 'Content-Type': 'application/json' }, body: JSON.stringify(big) });
    const r = await handleRest(request, 'parents', { engine: fx.engine, principal: SERVICE, maxBodyBytes: 100 });
    expect(r.status).toBe(413);
    expect(((await r.json()) as { code: string }).code).toBe('PGRST413');
    expect(fx.db.rows('SELECT count(*) AS n FROM parents')).toEqual([{ n: 1 }]);
  });

  it('PGRST413: a streamed body without Content-Length is refused once the limit is passed, without reading the rest', async () => {
    let pulled = 0;
    let cancelled = false;
    const chunk = new TextEncoder().encode(`{"name":"${'x'.repeat(40)}`);
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 10_000) controller.close();
        else controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const init = { method: 'POST', headers: { apikey: 'k', 'Content-Type': 'application/json' }, body: stream, duplex: 'half' };
    const request = new Request('https://data.microns.internal/rest/v1/parents', init as RequestInit);
    expect(request.headers.get('content-length')).toBeNull();
    const r = await handleRest(request, 'parents', { engine: fx.engine, principal: SERVICE, maxBodyBytes: 100 });
    expect(r.status).toBe(413);
    expect(await r.json()).toEqual({ code: 'PGRST413', details: 'The request body is larger than 100 bytes', hint: null, message: 'Payload Too Large' });
    expect(pulled).toBeLessThan(10);
    expect(cancelled).toBe(true);
    const fits = new Request('https://data.microns.internal/rest/v1/parents', {
      method: 'POST',
      headers: { apikey: 'k', 'Content-Type': 'application/json' },
      body: new Blob([JSON.stringify({ name: 'streamed' })]).stream(),
      duplex: 'half',
    } as RequestInit);
    expect((await handleRest(fits, 'parents', { engine: fx.engine, principal: SERVICE, maxBodyBytes: 100 })).status).toBe(201);
    expect(fx.db.rows('SELECT name FROM parents ORDER BY name')).toEqual([{ name: 'p' }, { name: 'streamed' }]);
  });
});

describe('RPC errors (full schema)', () => {
  beforeEach(() => {
    fx = engineFixture();
  });

  it('42501: a user on a server-exposure table → 403 before any SQL on that table', async () => {
    const r = await restCall(fx.engine, userPrincipal('e0000000-0000-4000-8000-000000000001', 'synthetic@example.invalid'), 'GET', 'logs');
    expect(r.status).toBe(403);
    expect(r.body).toEqual(body('42501', 'permission denied for table logs'));
    expect(fx.db.log.some((s) => s.sql.includes('"logs"'))).toBe(false);
  });

  it('P0001: a function that raises → 400 with its message', async () => {
    const r = await restCall(fx.engine, ANON, 'POST', 'rpc/create_public_rfq', [], { body: { p_payload: {} } });
    expect(r.status).toBe(400);
    expect(r.body).toEqual(body('P0001', 'company_name is required'));
  });

  it('42501: a service-only function → 401 for anon, 403 for a user', async () => {
    const anon = await restCall(fx.engine, ANON, 'POST', 'rpc/enqueue_next_article', [], { body: {} });
    expect(anon.status).toBe(401);
    expect(anon.body).toEqual(body('42501', 'permission denied for function enqueue_next_article'));
    const user = await restCall(fx.engine, userPrincipal('e0000000-0000-4000-8000-000000000001', 'synthetic@example.invalid'), 'POST', 'rpc/enqueue_next_article', [], { body: {} });
    expect(user.status).toBe(403);
    expect(user.body.code).toBe('42501');
  });

  it('PGRST202 for unknown or missing arguments of a registered function', async () => {
    expect((await restCall(fx.engine, ANON, 'POST', 'rpc/create_public_rfq', [], { body: { nope: 1 } })).body.code).toBe('PGRST202');
    expect((await restCall(fx.engine, ANON, 'POST', 'rpc/create_public_rfq', [], { body: {} })).body.code).toBe('PGRST202');
  });

  it('PGRST102: function arguments must be a JSON object', async () => {
    expect((await restCall(fx.engine, ANON, 'POST', 'rpc/create_public_rfq', [], { body: [1] })).body.code).toBe('PGRST102');
  });

  it('PGRST429: an anonymous create_public_rfq over the limit → 429, Retry-After 60, nothing written; signed-in calls are not counted', async () => {
    const limiter = vi.fn(async () => false);
    const payload = { p_payload: { company_name: 'Synthetic Ltd', contact_email: 'synthetic@example.invalid' } };
    const r = await restCall(fx.engine, ANON, 'POST', 'rpc/create_public_rfq', [], { body: payload, publicRpcAllowed: limiter });
    expect(r.status).toBe(429);
    expect(r.text).toBe('{"code":"PGRST429","details":null,"hint":null,"message":"Too many requests"}');
    expect(r.headers.get('retry-after')).toBe('60');
    expect(limiter).toHaveBeenCalledWith('create_public_rfq');
    expect(fx.db.rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 0 }]);
    const user = userPrincipal('e0000000-0000-4000-8000-000000000002', 'synthetic@example.invalid');
    limiter.mockClear();
    await restCall(fx.engine, user, 'POST', 'rpc/create_public_rfq', [], { body: payload, publicRpcAllowed: limiter });
    expect(limiter).not.toHaveBeenCalled();
    const allowed = await restCall(fx.engine, ANON, 'POST', 'rpc/create_public_rfq', [], { body: payload, publicRpcAllowed: async () => true });
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200);
  });
});

describe('D1 failures on the way out (§4.4.9)', () => {
  /** A driver over the mini schema whose next `failures` calls throw `message`. */
  function flaky(message: string, failures: number, opts: { batchOnly?: boolean } = {}) {
    const inner = engineFixture({ migrations: false, sql: MINI_DDL, schema: MINI_SCHEMA });
    let left = failures;
    const calls: SqlStatement[][] = [];
    const driver: SqlDriver = {
      async all(stmt) {
        calls.push([stmt]);
        if (!opts.batchOnly && left > 0) {
          left -= 1;
          throw new Error(message);
        }
        return inner.db.driver.all(stmt);
      },
      async batch(stmts) {
        calls.push(stmts);
        if (left > 0) {
          left -= 1;
          throw new Error(message);
        }
        return inner.db.driver.batch(stmts);
      },
    };
    return { engine: createEngine({ driver, schema: MINI_SCHEMA }), calls, db: inner.db };
  }

  it('a read whose database is unavailable is retried once', async () => {
    const f = flaky('D1_ERROR: Network connection lost.', 1);
    const r = await restCall(f.engine, SERVICE, 'GET', 'parents');
    expect(r.status).toBe(200);
    expect(f.calls).toHaveLength(2);
  });

  it('unavailable twice → 503 PGRST000 (never 500)', async () => {
    const f = flaky('D1_ERROR: D1 DB is overloaded. Too many requests queued.', 2);
    const r = await restCall(f.engine, SERVICE, 'GET', 'parents');
    expect(r.status).toBe(503);
    expect(r.body).toEqual(body('PGRST000', 'Database temporarily unavailable'));
    expect(f.calls).toHaveLength(2);
  });

  it('a write is not retried: one attempt, 503 PGRST000, nothing written', async () => {
    const f = flaky('D1_ERROR: Network connection lost.', 1);
    const r = await restCall(f.engine, SERVICE, 'POST', 'parents', [], { body: { name: 'x' } });
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('PGRST000');
    expect(f.calls).toHaveLength(1);
    expect(f.db.rows('SELECT count(*) AS n FROM parents')).toEqual([{ n: 0 }]);
  });

  it('too_big from D1 → 400 PGRST100 and one log line without values', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = flaky('D1_ERROR: string or blob too big: SQLITE_TOOBIG', 1);
    const r = await restCall(f.engine, SERVICE, 'POST', 'parents', [], { body: { name: 'secret-looking-value' } });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('PGRST100');
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain('[microns-ops] data statement refused');
    expect(line).not.toContain('secret-looking-value');
    warn.mockRestore();
  });

  it('an unclassified driver failure → 503 PGRST000; the context lookup failing → 503', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const f = flaky('D1_ERROR: no such table: parents: SQLITE_ERROR', 5);
    expect((await restCall(f.engine, SERVICE, 'POST', 'parents', [], { body: { name: 'x' } })).status).toBe(503);
    const user = flaky('D1_ERROR: Network connection lost.', 5);
    const r = await restCall(user.engine, userPrincipal(P1), 'GET', 'parents');
    expect(r.status).toBe(503);
    expect(r.body.code).toBe('PGRST000');
    warn.mockRestore();
  });

  it('a statement over a D1 limit is refused by the builder before it is sent (400 PGRST100)', async () => {
    const f = flaky('unused', 0);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const terms = Array.from({ length: 101 }, (_, i) => `name.eq.n${i}`).join(',');
    const r = await restCall(f.engine, SERVICE, 'GET', 'parents', [['or', `(${terms})`]]);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('PGRST100');
    expect(f.calls).toHaveLength(0);
    warn.mockRestore();
  });

  it('a programming error inside the surface → 503 PGRST000, never 500', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const engine = createEngine({ driver: { all: async () => ({ rows: [], changes: 0, lastRowId: null }), batch: async () => [] }, schema: MINI_SCHEMA });
    const broken = { ...engine, select: async () => { throw new TypeError('boom'); } };
    const r = await handleRest(new Request('https://data.microns.internal/rest/v1/parents', { headers: { apikey: 'k' } }), 'parents', { engine: broken, principal: SERVICE });
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual(body('PGRST000', 'Database temporarily unavailable'));
    warn.mockRestore();
  });
});

describe('error helpers', () => {
  it('sqlFailure maps every SqlErrorKind', () => {
    const c = { table: 'parents', command: 'insert' as const, principal: ANON, schema: MINI_SCHEMA };
    const map = (kind: Parameters<typeof sqlFailure>[0]['kind'], constraint: string | null = null, column: string | null = null) =>
      sqlFailure({ kind, constraint, table: null, column }, c);
    expect(map('unique', 'parents_code_key')).toMatchObject({ status: 409, body: { code: '23505' } });
    expect(map('foreign_key')).toMatchObject({ status: 409, body: { code: '23503' } });
    expect(map('check', 'parents_check')).toMatchObject({ status: 400, body: { code: '23514', message: 'new row for relation "parents" violates check constraint "parents_check"' } });
    expect(map('not_null', null, 'name')).toMatchObject({ status: 400, body: { code: '23502', message: 'null value in column "name" of relation "parents" violates not-null constraint' } });
    expect(map('policy')).toMatchObject({ status: 401, body: { code: '42501', message: 'new row violates row-level security policy for table "parents"' } });
    expect(sqlFailure({ kind: 'policy', constraint: null, table: null, column: null }, { ...c, principal: userPrincipal(P1) }).status).toBe(403);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(map('too_big')).toMatchObject({ status: 400, body: { code: 'PGRST100' } });
    expect(map('unavailable')).toMatchObject({ status: 503, body: { code: 'PGRST000' } });
    expect(map('other')).toMatchObject({ status: 503, body: { code: 'PGRST000' } });
    warn.mockRestore();
  });

  it('sqlFailure: a NULL written into the guard table by a unique value rule is that rule\'s unique violation (409 23505)', () => {
    const c = { table: 'rfqs', command: 'update' as const, principal: userPrincipal(P1), schema: MINI_SCHEMA };
    const guardNull = sqlErrorShape(new Error('D1_ERROR: NOT NULL constraint failed: _policy_guard.ok: SQLITE_CONSTRAINT'));
    expect(guardNull).toEqual({ kind: 'not_null', constraint: null, table: '_policy_guard', column: 'ok' });
    expect(sqlFailure(guardNull, { ...c, uniqueGuard: 'rfqs_rfq_number_key' })).toMatchObject({
      status: 409,
      body: { code: '23505', message: 'duplicate key value violates unique constraint "rfqs_rfq_number_key"', details: null },
    });
    expect(sqlFailure(guardNull, c)).toMatchObject({ status: 409, body: { code: '23505', message: 'duplicate key value violates unique constraint "rfqs_key"' } });
    // A NULL in any other table's column stays the not-null violation.
    const other = sqlErrorShape(new Error('NOT NULL constraint failed: rfqs.company_name'));
    expect(sqlFailure(other, { ...c, uniqueGuard: 'rfqs_rfq_number_key' })).toMatchObject({ status: 400, body: { code: '23502' } });
  });

  it('errorResponse adds Retry-After to 429 only', async () => {
    const r = errorResponse(pgError(429, 'PGRST429', 'Too many requests'));
    expect(r.headers.get('retry-after')).toBe('60');
    expect(errorResponse(pgError(400, 'PGRST100', 'x')).headers.get('retry-after')).toBeNull();
  });

  it('surfaceUnavailable answers 503 in the error shape of each surface', async () => {
    const auth = surfaceUnavailable('/auth/v1/token');
    expect(auth.status).toBe(503);
    expect(auth.headers.get('x-supabase-api-version')).toBe('2024-01-01');
    expect(await auth.json()).toEqual({ code: 'unexpected_failure', error_code: 'unexpected_failure', msg: 'Temporary failure, please retry', message: 'Temporary failure, please retry' });
    expect(await surfaceUnavailable('/rest/v1/rfqs').json()).toEqual(body('PGRST000', 'Database temporarily unavailable'));
    expect(await surfaceUnavailable('/storage/v1/object/x').json()).toEqual({ statusCode: '503', error: 'Unavailable', message: 'Temporarily unavailable' });
    expect(await surfaceUnavailable('/functions/v1/send-campaign').json()).toEqual({ error: 'Temporarily unavailable' });
    const rt = surfaceUnavailable('/realtime/v1/websocket');
    expect(rt.status).toBe(503);
    expect(await rt.text()).toBe('');
    expect(surfaceUnavailable('/rest/v1').status).toBe(503);
  });

  it('the service and anonymous contexts are built without SQL', async () => {
    const engine = createEngine({ driver: { all: async () => { throw new Error('no SQL expected'); }, batch: async () => { throw new Error('no SQL expected'); } }, schema: MINI_SCHEMA });
    expect((await engine.context(SERVICE)).principal).toEqual(SERVICE);
    const anon = await engine.context(ANON);
    expect(anon).toMatchObject({ principal: ANON, uid: null, roles: [], customerIds: [], staff: false });
    expect(anon.now).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?\+00:00$/);
  });
});
