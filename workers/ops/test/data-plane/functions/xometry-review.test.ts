// /functions/v1/xometry-review (PHASE7_SPEC.md §4.11 row 34): the review queue on D1 for ADMIN_FN users; skip and
// submit are guarded single-statement claims, so of two concurrent submits exactly one reaches Xometry; failures are
// parked in 'error'; errors are {detail} with the live statuses.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlDriver } from '../../../../shared/src/data/types';
import { handleXometryReview, isIsoDate, xometryReview, type XometryReviewDeps } from '../../../src/data-plane/functions/xometry-review';
import { RecordingLogger, assertNoSecretsLogged } from '../../helpers/recorders';
import {
  ANON,
  customerCaller,
  ENGINE_NOW,
  ENGINE_NOW_CANONICAL,
  handlerCode,
  harness,
  partnerCaller,
  post,
  recordingDriver,
  runtimeSecret,
  SITE,
  staffCaller,
  userCaller,
  type Caller,
  type Harness,
} from './helpers-8b';

let h: Harness;
let logger: RecordingLogger;
let restore: () => void;
let token: string;
let mutation: string;

interface Seed {
  code: string;
  status?: string;
  publication_end?: string | null;
  suggested_price?: number | null;
  suggested_leadtime?: string | null;
  allow_counter_from?: number | null;
  partner_cost?: number | null;
  flags?: string[];
}

function seed(o: Seed): void {
  h.db.db
    .prepare(
      'INSERT INTO xometry_offers (code, offer_id, is_urgent, tags, part_files, flags, status, suggested_price, suggested_leadtime, allow_counter_from, partner_cost, publication_end, raw, threads_present, created_at, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)',
    )
    .run(
      o.code,
      `offer-${o.code}`,
      JSON.stringify(['milling']),
      JSON.stringify([{ name: 'part.step' }]),
      JSON.stringify(o.flags ?? []),
      o.status ?? 'ready',
      o.suggested_price ?? null,
      o.suggested_leadtime ?? null,
      o.allow_counter_from ?? null,
      o.partner_cost ?? null,
      o.publication_end === undefined ? '2026-12-20T12:00:00+00:00' : o.publication_end,
      JSON.stringify({ secret_dump: true }),
      '2026-12-01T00:00:00+00:00',
      '2026-12-01T00:00:00+00:00',
    );
}

function row(code: string): Record<string, unknown> {
  return h.db.rows('SELECT status, flags, final_price, final_leadtime, submitted_at FROM xometry_offers WHERE code = ?', code)[0];
}

const admin = (): Caller => userCaller('ad000000-0000-4000-8000-000000000071', 'ops-admin@example.test', ['admin']);

beforeEach(() => {
  token = runtimeSecret('xo-token');
  mutation = `mutation Synthetic { ${runtimeSecret('m', 12)} }`;
  h = harness({ env: { XOMETRY_PARTNER_AUTH_TOKEN: token, XOMETRY_COUNTEROFFER_MUTATION: mutation, XOMETRY_COUNTEROFFER_OPERATION_NAME: 'Synthetic', XOMETRY_PARTNER_COOKIE: 'session=abc' } });
  logger = new RecordingLogger();
  restore = logger.start();
});

afterEach(() => {
  restore();
  assertNoSecretsLogged(logger.lines, [token, mutation]);
  h.db.close();
});

function call(body: unknown, caller: Caller = staffCaller(), deps: XometryReviewDeps = {}, envOverride?: Partial<typeof h.env>) {
  const fc = h.fc(caller, envOverride ? { env: { ...h.env, ...envOverride } } : {});
  return handleXometryReview(post('xometry-review', body), fc, deps);
}

/** A partner GraphQL fake: records calls, answers `answer` (or waits for `gate`). */
function graphql(answer: () => Response = () => Response.json({ data: { submitCounteroffer: { ok: true } } }), gate?: Promise<void>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    if (gate) await gate;
    return answer();
  }) as typeof fetch;
  return { calls, fetch: fetchImpl };
}

describe('caller', () => {
  it('POST only, a bearer, a signed-in ADMIN_FN user (the live detail texts)', async () => {
    const get = await xometryReview(new Request(`${SITE}/functions/v1/xometry-review`), '', h.fc(staffCaller()));
    expect(get.status).toBe(405);
    expect(await get.json()).toEqual({ detail: 'POST only' });

    const noBearer = await handleXometryReview(new Request(`${SITE}/functions/v1/xometry-review`, { method: 'POST', body: '{}' }), h.fc(ANON));
    expect(noBearer.status).toBe(401);
    expect(await noBearer.json()).toEqual({ detail: 'Missing bearer token' });

    const anon = await call({ action: 'pending' }, ANON);
    expect(anon.status).toBe(401);
    expect(await anon.json()).toEqual({ detail: 'Invalid session' });

    for (const caller of [customerCaller(), partnerCaller(), userCaller('5a000000-0000-4000-8000-000000000072', 'tenant@example.test', [], { superAdmin: true })]) {
      const res = await call({ action: 'pending' }, caller);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ detail: 'Admin role required' });
    }
    for (const caller of [admin(), staffCaller(), userCaller('ac000000-0000-4000-8000-000000000073', 'books@example.test', ['accountant'])]) {
      expect((await call({ action: 'pending' }, caller)).status).toBe(200);
    }
  });

  it('an unknown action answers 404 {detail: "unknown action"}', async () => {
    const res = await call({ action: 'publish' });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ detail: 'unknown action' });
  });
});

describe('pending', () => {
  it('lists the review columns (never raw), decoded, by publication_end with nulls last', async () => {
    seed({ code: 'B2', publication_end: '2026-12-22T08:00:00+00:00' });
    seed({ code: 'N0', publication_end: null });
    seed({ code: 'A1', publication_end: '2026-12-09T08:00:00+00:00', suggested_price: 123.45, suggested_leadtime: '2027-01-15' });
    const res = await call({ action: 'pending' });
    expect(res.status).toBe(200);
    const rows = (await res.json()) as Array<Record<string, unknown>>;
    expect(rows.map((r) => r.code)).toEqual(['A1', 'B2', 'N0']);
    expect(rows[0]).not.toHaveProperty('raw');
    expect(rows[0]).toMatchObject({
      code: 'A1',
      offer_id: 'offer-A1',
      is_urgent: true,
      threads_present: false,
      tags: ['milling'],
      part_files: [{ name: 'part.step' }],
      flags: [],
      suggested_price: 123.45,
      suggested_leadtime: '2027-01-15',
      status: 'ready',
      publication_end: '2026-12-09T08:00:00+00:00',
    });
    expect(Object.keys(rows[0])).toHaveLength(30);
  });
});

describe('skip', () => {
  it('claims a non-terminal row once; terminal, transient or unknown rows answer 409', async () => {
    seed({ code: 'S1', status: 'needs_review' });
    seed({ code: 'S2', status: 'submitted' });
    seed({ code: 'S3', status: 'submitting' });
    const ok = await call({ action: 'skip', code: 'S1' });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ code: 'S1', status: 'skipped' });
    expect(row('S1').status).toBe('skipped');
    for (const code of ['S1', 'S2', 'S3', 'nope']) {
      const res = await call({ action: 'skip', code });
      expect(res.status, code).toBe(409);
      expect(await res.json()).toEqual({ detail: 'row not found or already terminal' });
    }
    expect(row('S2').status).toBe('submitted');
    const missing = await call({ action: 'skip' });
    expect(missing.status).toBe(422);
    expect(await missing.json()).toEqual({ detail: 'missing code' });
  });
});

describe('submit (direct GraphQL)', () => {
  const ready = (code: string, extra: Partial<Seed> = {}) =>
    seed({ code, status: 'ready', suggested_price: 120, suggested_leadtime: '2027-01-15', allow_counter_from: 100, partner_cost: 80, ...extra });

  it('posts the counteroffer once and records the submission', async () => {
    ready('C1');
    const g = graphql();
    const res = await call({ action: 'submit', code: 'C1', comment: 'thanks' }, admin(), { fetch: g.fetch });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ code: 'C1', status: 'submitted', final_price: 120, final_leadtime: '2027-01-15' });
    expect(g.calls).toHaveLength(1);
    expect(g.calls[0].url).toBe('https://api.xometry.eu/partners/graphql');
    const headers = g.calls[0].init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${token}`);
    expect(headers.cookie).toBe('session=abc');
    expect(JSON.parse(String(g.calls[0].init.body))).toEqual({
      operationName: 'Synthetic',
      query: mutation,
      variables: { offerId: 'offer-C1', value: 120, leadtime: '2027-01-15', comment: 'thanks' },
    });
    expect(row('C1')).toEqual({ status: 'submitted', flags: '[]', final_price: 120, final_leadtime: '2027-01-15', submitted_at: '2026-12-07T10:30:00+00:00' });
  });

  it('sends no operation name when none is configured', async () => {
    ready('C2');
    const g = graphql();
    const res = await call({ action: 'submit', code: 'C2' }, admin(), { fetch: g.fetch }, { XOMETRY_COUNTEROFFER_OPERATION_NAME: undefined });
    expect(res.status).toBe(200);
    expect(JSON.parse(String(g.calls[0].init.body))).toEqual({ query: mutation, variables: { offerId: 'offer-C2', value: 120, leadtime: '2027-01-15', comment: '' } });
  });

  it('two concurrent submits of one row: exactly one claims it and reaches Xometry, the other answers 409', async () => {
    ready('R1');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const g = graphql(undefined, gate);
    const first = call({ action: 'submit', code: 'R1', price: 130, leadtime: '2027-01-20' }, admin(), { fetch: g.fetch });
    const second = call({ action: 'submit', code: 'R1', price: 140, leadtime: '2027-01-21' }, staffCaller(), { fetch: g.fetch });
    const loser = await second;
    expect(loser.status).toBe(409);
    expect(((await loser.json()) as { detail: string }).detail).toMatch(/^row not submittable from status '(ready|submitting)' \(allowed: ready; submitted rows stay submitted\)$/);
    expect(row('R1').status).toBe('submitting');
    release();
    const winner = await first;
    expect(winner.status).toBe(200);
    expect(g.calls).toHaveLength(1);
    expect(row('R1')).toMatchObject({ status: 'submitted', final_price: 130, final_leadtime: '2027-01-20' });
    const again = await call({ action: 'submit', code: 'R1', accept_review_row: true }, admin(), { fetch: g.fetch });
    expect(again.status).toBe(409);
    expect(g.calls).toHaveLength(1);
  });

  it('the trusted path claims only ready rows; accept_review_row widens it to the override statuses', async () => {
    ready('O1', { status: 'needs_review' });
    const g = graphql();
    const trusted = await call({ action: 'submit', code: 'O1' }, admin(), { fetch: g.fetch });
    expect(trusted.status).toBe(409);
    expect(g.calls).toHaveLength(0);
    const override = await call({ action: 'submit', code: 'O1', accept_review_row: true }, admin(), { fetch: g.fetch });
    expect(override.status).toBe(200);
    expect(g.calls).toHaveLength(1);
  });

  it('the guard refuses prices under the floors and lead times before today + 10 business days (409 blocked)', async () => {
    ready('G1');
    const g = graphql();
    const res = await call({ action: 'submit', code: 'G1', price: 90, leadtime: '2026-12-18' }, admin(), { fetch: g.fetch });
    expect(res.status).toBe(409);
    const body = (await res.json()) as { detail: { blocked: string[] } };
    expect(body.detail.blocked).toHaveLength(3);
    expect(body.detail.blocked[0]).toContain("below Xometry's counteroffer floor 100.00");
    expect(body.detail.blocked[1]).toContain('below cost floor 92.00');
    expect(body.detail.blocked[2]).toBe('lead time 2026-12-18 is earlier than 2026-12-21 (today + 10 business days)');
    expect(g.calls).toHaveLength(0);
    expect(row('G1').status).toBe('ready');
  });

  it('input errors: no price or lead time 422, a non-positive price 422, a non-date lead time 422, unknown offer 404', async () => {
    seed({ code: 'U1', status: 'new' });
    ready('U2');
    const g = graphql();
    const unpriced = await call({ action: 'submit', code: 'U1', accept_review_row: true }, admin(), { fetch: g.fetch });
    expect(unpriced.status).toBe(422);
    expect(await unpriced.json()).toEqual({ detail: 'no price/lead time available \u2014 row was never priced; pass both explicitly' });
    expect((await call({ action: 'submit', code: 'U2', price: -5 }, admin(), { fetch: g.fetch })).status).toBe(422);
    expect((await call({ action: 'submit', code: 'U2', leadtime: '15/01/2027' }, admin(), { fetch: g.fetch })).status).toBe(422);
    expect((await call({ action: 'submit', code: 'U2', leadtime: '2027-02-30' }, admin(), { fetch: g.fetch })).status).toBe(422);
    const unknown = await call({ action: 'submit', code: 'ZZ' }, admin(), { fetch: g.fetch });
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ detail: 'unknown offer ZZ' });
    expect((await call({ action: 'submit' }, admin(), { fetch: g.fetch })).status).toBe(422);
    expect(g.calls).toHaveLength(0);
  });

  it('a failed send parks the row in error with a submit_failed flag (502) and is not retried', async () => {
    ready('F1', { flags: ['existing'] });
    const g = graphql(() => Response.json({ errors: [{ message: 'offer closed' }] }));
    const res = await call({ action: 'submit', code: 'F1' }, admin(), { fetch: g.fetch });
    expect(res.status).toBe(502);
    expect(((await res.json()) as { detail: string }).detail).toBe('counteroffer mutation errors: [{"message":"offer closed"}]');
    const r = row('F1');
    expect(r.status).toBe('error');
    expect(JSON.parse(String(r.flags))).toEqual(['existing', 'submit_failed:counteroffer mutation errors: [{"message":"offer closed"}]']);
    expect(g.calls).toHaveLength(1);

    ready('F2');
    const denied = graphql(() => new Response('no', { status: 401 }));
    const expired = await call({ action: 'submit', code: 'F2' }, admin(), { fetch: denied.fetch });
    expect(expired.status).toBe(502);
    expect(((await expired.json()) as { detail: string }).detail).toMatch(/^partner API returned 401/);
    expect(row('F2').status).toBe('error');
  });

  it('without a configured backend submit answers 501; skip and pending still work', async () => {
    ready('N1');
    const res = await call({ action: 'submit', code: 'N1' }, admin(), {}, { XOMETRY_PARTNER_AUTH_TOKEN: undefined, XOMETRY_COUNTEROFFER_MUTATION: undefined });
    expect(res.status).toBe(501);
    expect(((await res.json()) as { detail: string }).detail).toMatch(/^submit backend not configured/);
    expect(row('N1').status).toBe('ready');
  });
});

describe('submit (review box)', () => {
  it('proxies to <box>/submit/<code> with the box token when the box is configured', async () => {
    const boxToken = runtimeSecret('box');
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return Response.json({ code: 'X/1', status: 'submitted' }, { status: 200 });
    }) as typeof fetch;
    const res = await call({ action: 'submit', code: 'X/1', price: 99, leadtime: '2027-01-15', comment: 'c' }, admin(), { fetch: fetchImpl }, {
      XOMETRY_REVIEW_API_URL: 'https://review.example.test/api/',
      XOMETRY_REVIEW_API_TOKEN: boxToken,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ code: 'X/1', status: 'submitted' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://review.example.test/api/submit/X%2F1');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe(`Bearer ${boxToken}`);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ price: 99, leadtime: '2027-01-15', comment: 'c', accept_review_row: false });
  });

  it('an http: box URL is never used (the token would travel in clear)', async () => {
    const calls: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return Response.json({});
    }) as typeof fetch;
    const res = await call({ action: 'submit', code: 'X1' }, admin(), { fetch: fetchImpl }, {
      XOMETRY_REVIEW_API_URL: 'http://review.example.test',
      XOMETRY_REVIEW_API_TOKEN: runtimeSecret('box'),
      XOMETRY_PARTNER_AUTH_TOKEN: undefined,
      XOMETRY_COUNTEROFFER_MUTATION: undefined,
    });
    expect(res.status).toBe(501);
    expect(calls).toHaveLength(0);
  });
});

describe('errors', () => {
  it('a sent counteroffer is answered as submitted even when recording it fails', async () => {
    seed({ code: 'W1', status: 'ready', suggested_price: 120, suggested_leadtime: '2027-01-15', allow_counter_from: 100, partner_cost: 80 });
    const g = graphql();
    let updates = 0;
    const flaky: SqlDriver = {
      all: async (stmt) => {
        if (/^UPDATE /.test(stmt.sql) && stmt.params[0] === 'submitted') {
          updates += 1;
          throw new Error('D1_ERROR: overloaded: SQLITE_BUSY');
        }
        return h.db.driver.all(stmt);
      },
      batch: (stmts) => h.db.driver.batch(stmts),
    };
    const res = await handleXometryReview(post('xometry-review', { action: 'submit', code: 'W1' }), h.fc(admin(), { driver: flaky }), { fetch: g.fetch });
    expect(res.status).toBe(200);
    expect(updates).toBe(1);
    expect(g.calls).toHaveLength(1);
    expect(row('W1').status).toBe('submitting');
    expect(logger.lines.some((l) => l.includes('fn xometry-review record failed'))).toBe(true);
  });

  it('a database failure answers 503 {detail}, for reads and for the engine writes', async () => {
    seed({ code: 'D1', status: 'ready' });
    const failing: SqlDriver = {
      all: async () => {
        throw new Error('D1_ERROR: overloaded: SQLITE_BUSY');
      },
      batch: async () => {
        throw new Error('D1_ERROR: overloaded: SQLITE_BUSY');
      },
    };
    for (const body of [{ action: 'pending' }, { action: 'skip', code: 'D1' }]) {
      const res = await handleXometryReview(post('xometry-review', body), h.fc(admin(), { driver: failing }));
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ detail: 'Temporarily unavailable' });
    }
    expect(row('D1').status).toBe('ready');
  });

  it('isIsoDate accepts real calendar dates only', () => {
    expect(isIsoDate('2028-02-29')).toBe(true);
    expect(isIsoDate('2027-02-29')).toBe(false);
    expect(isIsoDate('2027-1-05')).toBe(false);
  });
});

describe('writes go through the data engine (hooks in one place)', () => {
  const updatedAt = (code: string) => h.db.rows('SELECT updated_at FROM xometry_offers WHERE code = ?', code)[0]?.updated_at;

  it('skip, the claim and the submitted record take updated_at (and submitted_at) from the engine, not from the handler', async () => {
    h.engineClock.now = ENGINE_NOW;
    seed({ code: 'H1', status: 'needs_review' });
    seed({ code: 'H2', status: 'ready', suggested_price: 120, suggested_leadtime: '2027-01-15', allow_counter_from: 100, partner_cost: 80 });
    const rec = recordingDriver(h.db.driver);
    const g = graphql();
    expect((await handleXometryReview(post('xometry-review', { action: 'skip', code: 'H1' }), h.fc(admin(), { driver: rec.driver }))).status).toBe(200);
    expect(updatedAt('H1')).toBe(ENGINE_NOW_CANONICAL);
    expect((await handleXometryReview(post('xometry-review', { action: 'submit', code: 'H2' }), h.fc(admin(), { driver: rec.driver }), { fetch: g.fetch })).status).toBe(200);
    expect(updatedAt('H2')).toBe(ENGINE_NOW_CANONICAL);
    expect(row('H2')).toMatchObject({ status: 'submitted', submitted_at: ENGINE_NOW_CANONICAL });
    // The claim is one UPDATE ... RETURNING statement (no read-then-write), as the engine sends it for the service principal.
    const claims = rec.statements.filter((s) => /^UPDATE /.test(s.sql) && s.params[0] === 'submitting');
    expect(claims).toHaveLength(1);
    expect(claims[0].batch).toBe(false);
    expect(claims[0].sql).toContain('RETURNING');
  });

  it('the error record of a failed send also takes updated_at from the engine', async () => {
    h.engineClock.now = ENGINE_NOW;
    seed({ code: 'H3', status: 'ready', suggested_price: 120, suggested_leadtime: '2027-01-15', allow_counter_from: 100, partner_cost: 80 });
    const g = graphql(() => Response.json({ errors: [{ message: 'closed' }] }));
    expect((await call({ action: 'submit', code: 'H3' }, admin(), { fetch: g.fetch })).status).toBe(502);
    expect(row('H3').status).toBe('error');
    expect(updatedAt('H3')).toBe(ENGINE_NOW_CANONICAL);
  });

  it('the handler writes no SQL and never sets updated_at itself', () => {
    const code = handlerCode('xometry-review.ts');
    expect(code).not.toMatch(/\bUPDATE\s+\S/);
    expect(code).not.toMatch(/\bINSERT\s+INTO\b/);
    expect(code).not.toContain('updated_at');
  });
});
