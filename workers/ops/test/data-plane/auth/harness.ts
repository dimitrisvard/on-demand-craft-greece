// T1 harness of the auth surface: a SqlDriver over node:sqlite with the D1 migrations of workers/ops/migrations
// applied, a fixed clock, a fake rate limiter, a recording mailer and an ExecutionContext that collects waitUntil
// promises. Every value is synthetic; password hashes are computed at run time.

import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import type { SqlDriver, SqlResult, SqlStatement, SqlValue } from '../../../../shared/src/data/types';
import { d1SessionChecker } from '../../../../shared/src/auth/session-token';
import { SqlError, sqlErrorShape } from '../../../../shared/src/data/driver';
import { handleAuth, type AuthRouterOptions } from '../../../src/data-plane/auth/router';
import type { DataPlaneEnv } from '../../../src/data-plane/env';
import { RecordingMailer } from '../../helpers/recorders';
import { opsEnv } from '../../helpers/ops';

const MIGRATIONS = fileURLToPath(new URL('../../../migrations/', import.meta.url));

/** A synthetic signing secret, built at run time. */
export const TEST_SECRET = ['auth', 'test', 'signing', 'value', 'not', 'secret', 'x'.repeat(8)].join('-');
export const ISSUER = 'https://www.micronshub.eu/auth/v1';
export const T0 = Date.parse('2026-12-06T10:00:00.000Z');

/**
 * node:sqlite driver; `batch()` is one transaction with rollback. `failAll`/`failNext` simulate D1 failures;
 * `wrapErrors` throws failures as d1Driver does (SqlError with the shape and the original error as cause).
 */
export class SqliteDriver implements SqlDriver {
  readonly db: DatabaseSync;
  failAll = false;
  failNext = 0;
  wrapErrors = false;
  readonly statements: SqlStatement[] = [];

  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys = ON');
    for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
      this.db.exec(readFileSync(MIGRATIONS + file, 'utf8'));
    }
  }

  private maybeFail(): void {
    if (this.failAll) throw new Error('D1_ERROR: Network connection lost.');
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('D1_ERROR: Network connection lost.');
    }
  }

  private run(stmt: SqlStatement): SqlResult {
    this.statements.push(stmt);
    const rows = this.db.prepare(stmt.sql).all(...stmt.params) as Array<Record<string, SqlValue>>;
    const changes = Number((this.db.prepare('SELECT changes() AS n').get() as { n: number }).n);
    return { rows: rows.map((r) => ({ ...r })), changes, lastRowId: null };
  }

  async all(stmt: SqlStatement): Promise<SqlResult> {
    this.maybeFail();
    return this.run(stmt);
  }

  async batch(stmts: SqlStatement[]): Promise<SqlResult[]> {
    this.maybeFail();
    this.db.exec('BEGIN');
    try {
      const results = stmts.map((s) => this.run(s));
      this.db.exec('COMMIT');
      return results;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw this.wrapErrors ? new SqlError(sqlErrorShape(error), error) : error;
    }
  }

  rows<T = Record<string, SqlValue>>(sql: string, ...params: SqlValue[]): T[] {
    return (this.db.prepare(sql).all(...params) as Array<Record<string, SqlValue>>).map((r) => ({ ...r })) as T[];
  }

  exec(sql: string, ...params: SqlValue[]): void {
    this.db.prepare(sql).run(...params);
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
    async call(method, pathAndQuery, init = {}) {
      const origin = init.origin ?? 'https://www.micronshub.eu';
      const headers: Record<string, string> = { apikey: 'microns-public-anon-key', ...init.headers };
      let body: string | undefined;
      if (init.body !== undefined) {
        body = typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
        headers['content-type'] = 'application/json;charset=UTF-8';
      }
      const request = new Request(`${origin}/auth/v1/${pathAndQuery}`, { method, headers, body });
      const path = new URL(request.url).pathname.slice('/auth/v1/'.length);
      return handleAuth(request, path, h.opts);
    },
  };
  return h;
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

/** The fragment parameters of a Location header. */
export function fragmentOf(location: string): URLSearchParams {
  return new URLSearchParams(location.slice(location.indexOf('#') + 1));
}

export function sessionRow(h: Harness, id: string): Record<string, SqlValue> | undefined {
  return h.driver.rows('SELECT * FROM auth_sessions WHERE id = ?', id)[0];
}
