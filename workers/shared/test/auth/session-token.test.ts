import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { d1SessionChecker, signAccessToken, verifyAccessToken } from '../../src/auth/session-token';
import type { SqlDriver, SqlResult, SqlStatement, SqlValue } from '../../src/data/types';

// Synthetic values built at run time.
const SECRET = ['session', 'token', 'test', 'value', 'not', 'secret'].join('-');
const ISSUER = 'https://www.micronshub.eu/auth/v1';
const UID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';
const SID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const NOW = 1_765_000_000;
const enc = new TextEncoder();

async function mint(payload: Record<string, unknown>, o: { secret?: string; header?: Record<string, unknown> } = {}): Promise<string> {
  return new SignJWT(payload).setProtectedHeader({ alg: 'HS256', typ: 'JWT', ...o.header } as { alg: string }).sign(enc.encode(o.secret ?? SECRET));
}

function claims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { iss: ISSUER, sub: UID, aud: 'authenticated', exp: NOW + 60, iat: NOW, email: 'person@example.test', role: 'authenticated', session_id: SID, ...overrides };
}

function b64(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

const opts = { secret: SECRET, issuer: ISSUER, nowSec: NOW };

describe('verifyAccessToken', () => {
  it('accepts a token signed by signAccessToken until exp (no leeway)', async () => {
    const { token, exp } = await signAccessToken({
      sub: UID, email: 'person@example.test', sessionId: SID, appMetadata: {}, userMetadata: {}, amr: { method: 'password', timestamp: NOW }, iat: NOW,
    }, { secret: SECRET, issuer: ISSUER });
    expect(exp).toBe(NOW + 3600);
    expect(await verifyAccessToken(token, { ...opts, nowSec: exp - 1 })).toEqual({
      ok: true, claims: { sub: UID, email: 'person@example.test', sessionId: SID, exp, iat: NOW },
    });
    expect(await verifyAccessToken(token, { ...opts, nowSec: exp })).toEqual({ ok: false, reason: 'expired' });
  });

  it('refuses malformed tokens', async () => {
    const good = await mint(claims());
    const [h, p] = good.split('.');
    for (const token of ['', 'abc', 'a.b', `${h}.${p}`, `${h}.${p}.`, `${h}.${p}.sig=`, `${h}.${p}.si g`, `${h}.!!!.sig`, `${h}.${b64('text')}.sig`, `${b64({ alg: 'none' })}.${p}.`, `${b64({ alg: 'none' })}.${p}.x`]) {
      expect((await verifyAccessToken(token, opts)).ok, token).toBe(false);
    }
    expect(await verifyAccessToken(`${b64({ alg: 'none', typ: 'JWT' })}.${p}.AAAA`, opts)).toEqual({ ok: false, reason: 'malformed' });
    expect(await verifyAccessToken(`${b64({ alg: 'RS256', typ: 'JWT' })}.${p}.AAAA`, opts)).toEqual({ ok: false, reason: 'malformed' });
  });

  it('refuses a signature made with another secret', async () => {
    expect(await verifyAccessToken(await mint(claims(), { secret: `${SECRET}-other` }), opts)).toEqual({ ok: false, reason: 'signature' });
    const good = await mint(claims());
    const [h, p, s] = good.split('.');
    const flipped = `${h}.${p}.${s!.slice(0, -2)}${s!.endsWith('AA') ? 'BB' : 'AA'}`;
    expect(await verifyAccessToken(flipped, opts)).toEqual({ ok: false, reason: 'signature' });
    // A payload changed after signing.
    expect(await verifyAccessToken(`${h}.${b64(claims({ sub: '00000000-0000-4000-8000-000000000000' }))}.${s}`, opts)).toEqual({ ok: false, reason: 'signature' });
  });

  it('refuses wrong issuer, audience, role, sub, session_id and missing times', async () => {
    for (const bad of [
      { iss: 'https://project.supabase.test/auth/v1' }, { iss: undefined }, { aud: 'anon' }, { aud: ['other'] },
      { role: 'anon' }, { role: 'service_role' }, { sub: 'not-a-uuid' }, { session_id: undefined }, { session_id: 'abc' },
      { exp: '9999999999' }, { iat: undefined },
    ]) {
      expect(await verifyAccessToken(await mint(claims(bad)), opts), JSON.stringify(bad)).toEqual({ ok: false, reason: 'claims' });
    }
    expect((await verifyAccessToken(await mint(claims({ aud: ['authenticated'] })), opts)).ok).toBe(true);
  });

  it('refuses an expired token', async () => {
    expect(await verifyAccessToken(await mint(claims({ exp: NOW })), opts)).toEqual({ ok: false, reason: 'expired' });
    expect(await verifyAccessToken(await mint(claims({ exp: NOW - 1000 })), opts)).toEqual({ ok: false, reason: 'expired' });
  });

  it('an empty secret never verifies', async () => {
    expect((await verifyAccessToken(await mint(claims()), { ...opts, secret: '' })).ok).toBe(false);
  });
});

// ----- d1SessionChecker -----

interface SessionFixture { user_id: string; not_after: string | null; revoked_at: string | null; deleted_at?: string | null }

/** One held read: it settles only when the test releases it or makes it fail. */
interface HeldRead { release(): void; fail(error: Error): void }

class FakeDb implements SqlDriver {
  readonly sessions = new Map<string, SessionFixture>();
  queries = 0;
  fail = false;
  private gate: Promise<void> | null = null;
  private release: (() => void) | null = null;
  private readonly heldReads: Array<Promise<void>> = [];

  hold(): void {
    this.gate = new Promise((resolve) => { this.release = resolve; });
  }

  open(): void {
    this.release?.();
    this.gate = null;
  }

  /** Holds only the next read to start; later reads run freely. */
  holdNext(): HeldRead {
    let release!: () => void;
    let fail!: (error: Error) => void;
    this.heldReads.push(new Promise<void>((resolve, reject) => { release = resolve; fail = reject; }));
    return { release, fail };
  }

  async all(stmt: SqlStatement): Promise<SqlResult> {
    this.queries++;
    if (this.fail) throw new Error('D1_ERROR: Network connection lost.');
    expect(stmt.sql).toMatch(/FROM auth_sessions s JOIN auth_users u ON u\.id = s\.user_id WHERE s\.id = \? AND s\.user_id = \?/);
    const [sid, uid] = stmt.params as [string, string];
    const s = this.sessions.get(sid);
    // The row is read before the gate, so a held query answers what the table held when it started.
    const rows: Array<Record<string, SqlValue>> = s && s.user_id === uid ? [{ not_after: s.not_after, revoked_at: s.revoked_at, deleted_at: s.deleted_at ?? null }] : [];
    const held = this.heldReads.shift();
    if (held) await held;
    if (this.gate) await this.gate;
    return { rows, changes: 0, lastRowId: null };
  }

  async batch(): Promise<SqlResult[]> {
    throw new Error('not used');
  }
}

function iso(ms: number): string {
  return new Date(ms).toISOString().replace('Z', '+00:00');
}

const T0 = Date.parse('2026-12-06T10:00:00Z');

/** The value of `p` if it settles within `ms`, otherwise 'still pending'. */
async function settledWithin<T>(p: Promise<T>, ms = 50): Promise<T | 'still pending'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<'still pending'>((resolve) => { timer = setTimeout(() => resolve('still pending'), ms); });
  try {
    return await Promise.race([p, late]);
  } finally {
    clearTimeout(timer);
  }
}

function setup(o: { ttlMs?: number; maxEntries?: number } = {}) {
  const db = new FakeDb();
  const clock = { ms: T0 };
  const checker = d1SessionChecker(db, { ...o, nowMs: () => clock.ms });
  return { db, clock, checker };
}

describe('d1SessionChecker', () => {
  it('active only for an unrevoked session before not_after whose user is not deleted', async () => {
    const { db, checker } = setup();
    db.sessions.set('s-active', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    db.sessions.set('s-revoked', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: iso(T0 - 1000) });
    db.sessions.set('s-ended', { user_id: UID, not_after: iso(T0), revoked_at: null });
    db.sessions.set('s-deleted', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null, deleted_at: iso(T0 - 1) });
    expect(await checker.check('s-active', UID)).toBe('active');
    expect(await checker.check('s-revoked', UID)).toBe('revoked');
    expect(await checker.check('s-ended', UID)).toBe('revoked');
    expect(await checker.check('s-deleted', UID)).toBe('revoked');
    expect(await checker.check('s-unknown', UID)).toBe('revoked');
    expect(await checker.check('s-active', '00000000-0000-4000-8000-000000000000')).toBe('revoked');
  });

  it('a session without not_after (or with an unreadable one) is never active', async () => {
    const { db, checker } = setup();
    db.sessions.set('s-open', { user_id: UID, not_after: null, revoked_at: null });
    db.sessions.set('s-garbled', { user_id: UID, not_after: 'not a time', revoked_at: null });
    expect(await checker.check('s-open', UID)).toBe('revoked');
    expect(await checker.check('s-garbled', UID)).toBe('revoked');
  });

  it('caches for the TTL: a revocation written to D1 is seen once the entry expires', async () => {
    const { db, clock, checker } = setup();
    db.sessions.set('s1', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    expect(await checker.check('s1', UID)).toBe('active');
    db.sessions.get('s1')!.revoked_at = iso(T0 + 1);
    clock.ms = T0 + 59_999;
    expect(await checker.check('s1', UID)).toBe('active');
    expect(db.queries).toBe(1);
    clock.ms = T0 + 60_000;
    expect(await checker.check('s1', UID)).toBe('revoked');
    expect(db.queries).toBe(2);
  });

  it('bounds the cache by the session end (not_after)', async () => {
    const { db, clock, checker } = setup();
    db.sessions.set('s1', { user_id: UID, not_after: iso(T0 + 10_000), revoked_at: null });
    expect(await checker.check('s1', UID)).toBe('active');
    clock.ms = T0 + 10_000;
    expect(await checker.check('s1', UID)).toBe('revoked');
    expect(db.queries).toBe(2);
  });

  it('invalidate() takes effect at once', async () => {
    const { db, checker } = setup();
    db.sessions.set('s1', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    expect(await checker.check('s1', UID)).toBe('active');
    db.sessions.get('s1')!.revoked_at = iso(T0);
    checker.invalidate(['s1']);
    expect(await checker.check('s1', UID)).toBe('revoked');
  });

  it('a check running while its session is invalidated does not cache its stale answer', async () => {
    const { db, checker } = setup();
    db.sessions.set('s1', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    db.hold();
    const pending = checker.check('s1', UID);
    db.sessions.get('s1')!.revoked_at = iso(T0);
    checker.invalidate(['s1']);
    db.open();
    expect(await pending).toBe('active');
    expect(await checker.check('s1', UID)).toBe('revoked');
    expect(db.queries).toBe(2);
  });

  it('never caches unavailable', async () => {
    const { db, checker } = setup();
    db.sessions.set('s1', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    db.fail = true;
    expect(await checker.check('s1', UID)).toBe('unavailable');
    db.fail = false;
    expect(await checker.check('s1', UID)).toBe('active');
    expect(db.queries).toBe(2);
  });

  it('concurrent checks of one session each run their own read; the settled answer is then shared', async () => {
    const { db, checker } = setup();
    db.sessions.set('s1', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    db.hold();
    const both = Promise.all([checker.check('s1', UID), checker.check('s1', UID)]);
    expect(db.queries).toBe(2);
    db.open();
    expect(await both).toEqual(['active', 'active']);
    expect(await checker.check('s1', UID)).toBe('active');
    expect(db.queries).toBe(2);
  });

  it('a check never awaits a read that another call started and that has not settled', async () => {
    const { db, checker } = setup();
    db.sessions.set('s1', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    // The first read does not settle, as when the request that started it was cancelled mid-read.
    const first = db.holdNext();
    const a = checker.check('s1', UID);
    const b = checker.check('s1', UID);
    expect(await settledWithin(b)).toBe('active');
    expect(await settledWithin(a, 10)).toBe('still pending');
    expect(db.queries).toBe(2);
    // A later check reads the settled cache entry and does not wait for the pending read either.
    expect(await settledWithin(checker.check('s1', UID))).toBe('active');
    expect(db.queries).toBe(2);
    first.release();
    expect(await a).toBe('active');
    expect(db.queries).toBe(2);
  });

  it('a failed read caches nothing and does not disturb a concurrent read or its cached answer', async () => {
    const { db, checker } = setup();
    db.sessions.set('s1', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    const first = db.holdNext();
    const a = checker.check('s1', UID);
    const b = checker.check('s1', UID);
    expect(await settledWithin(b)).toBe('active');
    first.fail(new Error('D1_ERROR: The operation was aborted.'));
    expect(await a).toBe('unavailable');
    expect(await checker.check('s1', UID)).toBe('active');
    expect(db.queries).toBe(2);

    // Alone, a failed read leaves the cache empty: the next check reads again.
    checker.invalidate(['s1']);
    const lone = db.holdNext();
    const c = checker.check('s1', UID);
    lone.fail(new Error('D1_ERROR: The operation was aborted.'));
    expect(await c).toBe('unavailable');
    expect(await checker.check('s1', UID)).toBe('active');
    expect(db.queries).toBe(4);
  });

  it('an older read that settles after a newer one never replaces the newer answer', async () => {
    const { db, checker } = setup();
    db.sessions.set('s1', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    const first = db.holdNext();
    const a = checker.check('s1', UID); // reads the row while the session is active
    db.sessions.get('s1')!.revoked_at = iso(T0); // revoked in another isolate: this checker is not invalidated
    expect(await settledWithin(checker.check('s1', UID))).toBe('revoked');
    first.release();
    expect(await a).toBe('active');
    expect(await checker.check('s1', UID)).toBe('revoked');
    expect(db.queries).toBe(2);
  });

  it('the TTL counts from the start of the read', async () => {
    const { db, clock, checker } = setup();
    db.sessions.set('s1', { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    const slow = db.holdNext();
    const a = checker.check('s1', UID);
    clock.ms = T0 + 5_000;
    slow.release();
    expect(await a).toBe('active');
    clock.ms = T0 + 59_999;
    expect(await checker.check('s1', UID)).toBe('active');
    expect(db.queries).toBe(1);
    clock.ms = T0 + 60_000;
    expect(await checker.check('s1', UID)).toBe('active');
    expect(db.queries).toBe(2);

    // A read that outlasts the TTL answers but caches nothing.
    checker.invalidate(['s1']);
    const slower = db.holdNext();
    const b = checker.check('s1', UID);
    clock.ms += 60_000;
    slower.release();
    expect(await b).toBe('active');
    expect(await checker.check('s1', UID)).toBe('active');
    expect(db.queries).toBe(4);
  });

  it('keeps at most maxEntries entries', async () => {
    const { db, checker } = setup({ maxEntries: 2 });
    for (const id of ['a', 'b', 'c']) db.sessions.set(id, { user_id: UID, not_after: iso(T0 + 86_400_000), revoked_at: null });
    for (const id of ['a', 'b', 'c']) await checker.check(id, UID);
    expect(db.queries).toBe(3);
    await checker.check('c', UID);
    await checker.check('b', UID);
    expect(db.queries).toBe(3);
    await checker.check('a', UID);
    expect(db.queries).toBe(4);
  });

  it('works over a D1Database binding', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const d1 = {
      prepare(sql: string) {
        return {
          bind(...params: unknown[]) {
            return {
              async all() {
                calls.push({ sql, params });
                return { results: [{ not_after: iso(T0 + 60_000_000), revoked_at: null, deleted_at: null }], success: true, meta: {} };
              },
            };
          },
        };
      },
    } as unknown as D1Database;
    const checker = d1SessionChecker(d1, { nowMs: () => T0 });
    expect(await checker.check(SID, UID)).toBe('active');
    expect(calls).toEqual([{ sql: expect.stringContaining('FROM auth_sessions'), params: [SID, UID] }]);
  });
});
