// T1 harness of the auth surface: the shared T1 D1 model (workers/shared/test/helpers/sqlite-driver.ts: the ops
// migrations applied, D1's batch semantics, limits and error messages) behind a thin wrapper that can simulate D1
// outages, a fixed clock, a fake rate limiter, a recording mailer and an ExecutionContext that collects waitUntil
// promises. Every value is synthetic; password hashes are computed at run time.

import bcrypt from 'bcryptjs';
import type { SqlDriver, SqlResult, SqlStatement, SqlValue } from '../../../../shared/src/data/types';
import { d1SessionChecker } from '../../../../shared/src/auth/session-token';
import { SqlError, sqlErrorShape } from '../../../../shared/src/data/driver';
import { CUSTOMER_LANGUAGES, customerText } from '../../../../shared/src/mail/customer-messages.js';
import { createSqliteDriver, type SqliteD1 } from '../../../../shared/test/helpers/sqlite-driver';
import { handleAuth, type AuthRouterOptions } from '../../../src/data-plane/auth/router';
import type { DataPlaneEnv } from '../../../src/data-plane/env';
import { RecordingMailer } from '../../helpers/recorders';
import { opsEnv } from '../../helpers/ops';

/** A synthetic signing secret, built at run time. */
export const TEST_SECRET = ['auth', 'test', 'signing', 'value', 'not', 'secret', 'x'.repeat(8)].join('-');
export const ISSUER = 'https://www.micronshub.eu/auth/v1';
export const T0 = Date.parse('2026-12-06T10:00:00.000Z');

/**
 * The shared T1 driver (createSqliteDriver) with three test switches: `failAll`/`failNext` simulate D1 outages;
 * `wrapErrors` throws batch failures as d1Driver does (SqlError with the shape and the original error as cause).
 */
export class SqliteDriver implements SqlDriver {
  readonly t1: SqliteD1;
  failAll = false;
  failNext = 0;
  wrapErrors = false;

  constructor() {
    this.t1 = createSqliteDriver();
  }

  private maybeFail(): void {
    if (this.failAll) throw new Error('D1_ERROR: Network connection lost.');
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('D1_ERROR: Network connection lost.');
    }
  }

  async all(stmt: SqlStatement): Promise<SqlResult> {
    this.maybeFail();
    return this.t1.driver.all(stmt);
  }

  async batch(stmts: SqlStatement[]): Promise<SqlResult[]> {
    this.maybeFail();
    try {
      return await this.t1.driver.batch(stmts);
    } catch (error) {
      throw this.wrapErrors ? new SqlError(sqlErrorShape(error), error) : error;
    }
  }

  /** Assertion read, outside the driver (not logged, never failed). */
  rows<T = Record<string, SqlValue>>(sql: string, ...params: SqlValue[]): T[] {
    return this.t1.rows(sql, ...params) as T[];
  }

  /** Fixture write, outside the driver (not logged, never failed). */
  exec(sql: string, ...params: SqlValue[]): void {
    this.t1.db.prepare(sql).run(...params);
  }
}

/** Rate limiter fake: `limit` calls per key; records every key it saw. */
export class FakeLimiter {
  readonly keys: string[] = [];
  readonly counts = new Map<string, number>();
  constructor(readonly max: number) {}

  async limit(o: { key: string }): Promise<{ success: boolean }> {
    this.keys.push(o.key);
    const n = (this.counts.get(o.key) ?? 0) + 1;
    this.counts.set(o.key, n);
    return { success: n <= this.max };
  }
}

export interface TestCtx extends ExecutionContext {
  pending: Promise<unknown>[];
  settle(): Promise<void>;
}

export function testCtx(): TestCtx {
  const pending: Promise<unknown>[] = [];
  return {
    pending,
    waitUntil(p: Promise<unknown>) {
      pending.push(p);
    },
    passThroughOnException() {},
    props: {},
    async settle() {
      while (pending.length) await pending.shift();
    },
  } as unknown as TestCtx;
}

export interface Harness {
  driver: SqliteDriver;
  env: DataPlaneEnv;
  ctx: TestCtx;
  mailer: RecordingMailer;
  clock: { ms: number };
  opts: AuthRouterOptions;
  /** Calls the surface with a path after /auth/v1/. */
  call(method: string, pathAndQuery: string, init?: { body?: unknown; headers?: Record<string, string>; origin?: string }): Promise<Response>;
}

type Call = Harness['call'];

/** A `call` of the surface with the given router options (the same request shape as Harness.call). */
function callerFor(opts: () => AuthRouterOptions): Call {
  return async (method, pathAndQuery, init = {}) => {
    const origin = init.origin ?? 'https://www.micronshub.eu';
    const headers: Record<string, string> = { apikey: 'microns-public-anon-key', ...init.headers };
    let body: string | undefined;
    if (init.body !== undefined) {
      body = typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
      headers['content-type'] ??= 'application/json;charset=UTF-8';
    }
    const request = new Request(`${origin}/auth/v1/${pathAndQuery}`, { method, headers, body });
    const path = new URL(request.url).pathname.slice('/auth/v1/'.length);
    return handleAuth(request, path, opts());
  };
}

/**
 * Another isolate over the same D1: the same options with its own session checker (and so its own cache), as
 * the ops app builds one checker per isolate.
 */
export function otherIsolate(h: Harness): Call {
  const opts: AuthRouterOptions = { ...h.opts, sessions: d1SessionChecker(h.driver, { nowMs: () => h.clock.ms }) };
  return callerFor(() => opts);
}

export function harness(o: { env?: Partial<DataPlaneEnv>; ctx?: TestCtx } = {}): Harness {
  const driver = new SqliteDriver();
  const clock = { ms: T0 };
  const env: DataPlaneEnv = {
    ...opsEnv(),
    AUTH_JWT_SECRET: TEST_SECRET,
    AUTH_MAIL_FROM: 'Microns Hub <info@micronshub.eu>',
    AUTH_REDIRECT_HOSTS: 'www.micronshub.eu,preview.microns.test',
    ...o.env,
  } as DataPlaneEnv;
  const ctx = o.ctx ?? testCtx();
  const mailer = new RecordingMailer();
  const sessions = d1SessionChecker(driver, { nowMs: () => clock.ms });
  const opts: AuthRouterOptions = { env, ctx, driver, sessions, mailer, now: () => new Date(clock.ms), uuid: () => crypto.randomUUID() };
  const h: Harness = {
    driver, env, ctx, mailer, clock, opts,
    call: callerFor(() => h.opts),
  };
  return h;
}

/**
 * Runs `action` once, just before the next driver.batch call is sent (the batch then runs on the state `action`
 * left). Batches that `action` itself sends run normally.
 */
export function beforeNextBatch(h: Harness, action: () => Promise<void>): void {
  const original = h.driver.batch.bind(h.driver);
  h.driver.batch = async (stmts) => {
    h.driver.batch = original;
    await action();
    return original(stmts);
  };
}

export interface SeededUser { id: string; email: string; password: string }

/** Inserts a confirmed user with a bcrypt hash of `cost` (and optional roles). */
export async function seedUser(h: Harness, o: { email: string; password?: string; cost?: number; roles?: string[]; prefix?: '2a' | '2b'; meta?: Record<string, unknown> }): Promise<SeededUser> {
  const id = crypto.randomUUID();
  const password = o.password ?? `pw-${crypto.randomUUID().slice(0, 8)}`;
  let hash = await bcrypt.hash(password, o.cost ?? 4);
  if (o.prefix === '2a') hash = `$2a$${hash.slice(4)}`;
  const ts = '2026-01-01T00:00:00+00:00';
  h.driver.exec(
    'INSERT INTO auth_users (id, email, encrypted_password, email_confirmed_at, confirmed_at, created_at, updated_at, raw_user_meta_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, o.email, hash, ts, ts, ts, ts, JSON.stringify(o.meta ?? {}),
  );
  for (const role of o.roles ?? []) {
    h.driver.exec('INSERT INTO user_roles (id, user_id, role) VALUES (?, ?, ?)', crypto.randomUUID(), id, role);
  }
  return { id, email: o.email, password };
}

/** Signs in through the surface and returns the session JSON. */
export async function signIn(h: Harness, email: string, password: string, headers?: Record<string, string>): Promise<Record<string, any>> {
  const response = await h.call('POST', 'token?grant_type=password', { body: { email, password, gotrue_meta_security: {} }, headers });
  if (response.status !== 200) throw new Error(`sign-in failed: ${response.status} ${await response.text()}`);
  return response.json() as Promise<Record<string, any>>;
}

export function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

/** Decodes the payload of a JWT (no verification). */
export function jwtPayload(token: string): Record<string, any> {
  const part = token.split('.')[1];
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, any>;
}

export function jwtHeader(token: string): Record<string, any> {
  return JSON.parse(Buffer.from(token.split('.')[0], 'base64url').toString('utf8')) as Record<string, any>;
}

/** What a browser sends with the button of a page of ours (the page sends no referrer, so its Origin is "null"). */
export const FORM_HEADERS = { 'content-type': 'application/x-www-form-urlencoded', origin: 'null', 'sec-fetch-site': 'same-origin' } as const;

/** The button behind a mailed /auth/v1/verify link: a POST with the parameters of the link. */
export function pressLink(h: Harness, link: string | URL, o: { type?: string; headers?: Record<string, string> } = {}): Promise<Response> {
  const url = new URL(link);
  if (o.type) url.searchParams.set('type', o.type);
  return h.call('POST', 'verify', { origin: url.origin, headers: { ...FORM_HEADERS, ...o.headers }, body: url.searchParams.toString() });
}

/** The answer to a link that is not live: a page (no redirect, no session) with the sentence of this state. */
export async function endedPage(response: Response): Promise<'used' | 'expired' | 'missing' | null> {
  const html = await response.clone().text();
  if (response.headers.get('location') !== null || html.includes('access_token')) return null;
  const says = (group: 'verify_page' | 'access_page', key: string): boolean =>
    CUSTOMER_LANGUAGES.some((l) => html.includes(`<p>${customerText(l, group, key as never).replace(/'/g, '&#39;')}</p>`));
  if (response.status === 200) return says('access_page', 'missing') ? 'missing' : null;
  if (response.status !== 410) return null;
  return says('verify_page', 'used') ? 'used' : says('verify_page', 'recovery_expired') || says('verify_page', 'link_expired') ? 'expired' : null;
}

/** The fragment parameters of a Location header. */
export function fragmentOf(location: string): URLSearchParams {
  return new URLSearchParams(location.slice(location.indexOf('#') + 1));
}

export function sessionRow(h: Harness, id: string): Record<string, SqlValue> | undefined {
  return h.driver.rows('SELECT * FROM auth_sessions WHERE id = ?', id)[0];
}
