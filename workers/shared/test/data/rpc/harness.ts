// Test world for the RPC ports and the table hooks (PHASE7_SPEC.md §4.7, §4.8, §5.7 "RPC and hooks"): a fresh
// database with the ops migrations (node:sqlite stand-in for D1), the real engine over it, a clock the test moves,
// deterministic uuids, and service-principal writes as the ops Db port issues them. Every value is synthetic (G7-6).

import { canonicalTimestamp } from '../../../src/data/codec';
import { createEngine } from '../../../src/data/engine';
import type { DataEngine } from '../../../src/data/engine';
import { decodeRow } from '../../../src/data/rpc/util';
import { SCHEMA } from '../../../src/data/schema.generated';
import { DataError } from '../../../src/data/types';
import type { AuthContext, Condition, DataPrincipal, SqlValue, WriteOptions } from '../../../src/data/types';
import { createSqliteDriver } from '../../helpers/sqlite-driver';
import type { SqliteD1 } from '../../helpers/sqlite-driver';

export const T1 = '00000000-0000-0000-0000-000000000001';
export const T2 = 'bb71e74e-4273-496f-a75b-319357666ebc';
export const SERVICE: DataPrincipal = { kind: 'service' };
export const ANON: DataPrincipal = { kind: 'anon' };

export function user(uid: string, email: string | null = null): DataPrincipal {
  return { kind: 'user', uid, email, sessionId: '99999999-0000-4000-8000-000000000001' };
}

/** A failure as the vectors compare it. */
export interface Failure { error: { code: string | null; message: string } }

export function failureOf(e: unknown): Failure {
  if (e instanceof DataError) return { error: { code: e.body.code, message: e.body.message } };
  const x = e as { code?: unknown; message?: unknown };
  return { error: { code: typeof x.code === 'string' ? x.code : null, message: String(x.message) } };
}

/** Runs fn; a failure is returned as {error: {code, message}}. */
export async function attempt<T>(fn: () => Promise<T>): Promise<T | Failure> {
  try {
    return await fn();
  } catch (e) {
    return failureOf(e);
  }
}

const STAR: WriteOptions = { onConflict: null, resolution: null, returning: [{ kind: 'star' }], missingDefault: false, columns: null, single: false };

export interface World {
  readonly db: SqliteD1;
  readonly engine: DataEngine;
  /** The clock every call reads (ctx.now). */
  now: Date;
  /** Moves the clock forward (default one second) and returns the new time. */
  tick(ms?: number): Date;
  ctx(p?: DataPrincipal, extra?: Partial<AuthContext>): AuthContext;
  rpc(name: string, args?: Record<string, unknown>, ctx?: AuthContext, via?: 'rest' | 'server'): Promise<unknown>;
  insert(table: string, rows: Record<string, unknown> | Array<Record<string, unknown>>, ctx?: AuthContext): Promise<Array<Record<string, unknown>>>;
  upsert(table: string, rows: Array<Record<string, unknown>>, onConflict: string[] | null, resolution: 'merge' | 'ignore', ctx?: AuthContext): Promise<Array<Record<string, unknown>>>;
  update(table: string, patch: Record<string, unknown>, where: Record<string, unknown>, ctx?: AuthContext): Promise<Array<Record<string, unknown>>>;
  remove(table: string, where: Record<string, unknown>, ctx?: AuthContext): Promise<Array<Record<string, unknown>>>;
  /** Rows of a table (decoded JSON values), optionally filtered by raw SQL. */
  rows(table: string, where?: string, ...params: SqlValue[]): Array<Record<string, unknown>>;
  /** Raw SQL (no hooks): fixtures that must bypass the engine. */
  exec(sql: string): void;
}

/** `{col: value}` → eq conditions (values as PostgREST filter text). */
export function eqWhere(where: Record<string, unknown>): Condition[] {
  return Object.entries(where).map(([column, v]) => ({
    kind: 'cond' as const, column, op: v === null ? 'is' as const : 'eq' as const, negate: false,
    value: v === null ? 'null' : typeof v === 'string' ? v : JSON.stringify(v),
  }));
}

export function makeWorld(o: { start?: Date; uuidPrefix?: string; migrations?: boolean; sql?: string } = {}): World {
  const db = createSqliteDriver({ migrations: o.migrations, sql: o.sql });
  let n = 0;
  const prefix = o.uuidPrefix ?? 'aaaaaaaa';
  const uuid = (): string => `${prefix}-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const w: World = {
    db,
    now: o.start ?? new Date('2026-12-06T10:00:00.000Z'),
    engine: undefined as unknown as DataEngine,
    tick(ms = 1000) {
      w.now = new Date(w.now.getTime() + ms);
      return w.now;
    },
    ctx(p = SERVICE, extra = {}) {
      return {
        principal: p,
        uid: p.kind === 'user' ? p.uid : null,
        email: p.kind === 'user' ? p.email : null,
        roles: [], staff: false, admin: false, superAdmin: false, partner: false,
        customerIds: [], partnerIds: [], tenantIds: [], tenantAdminIds: [],
        now: canonicalTimestamp(w.now),
        ...extra,
      };
    },
    async rpc(name, args = {}, ctx, via = 'server') {
      return (await w.engine.rpc(name, args, ctx ?? w.ctx(), via)).value;
    },
    async insert(table, rows, ctx) {
      const r = await w.engine.insert(table, Array.isArray(rows) ? rows : [rows], STAR, ctx ?? w.ctx());
      return (r.rows ?? []) as Array<Record<string, unknown>>;
    },
    async upsert(table, rows, onConflict, resolution, ctx) {
      const r = await w.engine.insert(table, rows, { ...STAR, onConflict, resolution }, ctx ?? w.ctx());
      return (r.rows ?? []) as Array<Record<string, unknown>>;
    },
    async update(table, patch, where, ctx) {
      const r = await w.engine.update(table, patch, eqWhere(where), STAR, ctx ?? w.ctx());
      return (r.rows ?? []) as Array<Record<string, unknown>>;
    },
    async remove(table, where, ctx) {
      const r = await w.engine.delete(table, eqWhere(where), STAR, ctx ?? w.ctx());
      return (r.rows ?? []) as Array<Record<string, unknown>>;
    },
    rows(table, where, ...params) {
      return db.rows(`SELECT * FROM "${table}"${where ? ` WHERE ${where}` : ''} ORDER BY rowid`, ...params)
        .map((r) => decodeRow(SCHEMA, table, r));
    },
    exec(sql) {
      db.exec(sql);
    },
  };
  (w as { engine: DataEngine }).engine = createEngine({ driver: db.driver, now: () => w.now, uuid });
  return w;
}

/** Adds a tenant row (raw). */
export function addTenant(w: World, id: string, slug: string): void {
  w.db.db.prepare('INSERT INTO "tenants" ("id", "slug", "name") VALUES (?, ?, ?)').run(id, slug, `Tenant ${slug}`);
}

/** Adds an account (raw; a synthetic placeholder instead of a password hash). */
export function addUser(w: World, id: string, email: string, roles: readonly string[] = []): void {
  w.db.db.prepare('INSERT INTO "auth_users" ("id", "email", "encrypted_password") VALUES (?, ?, ?)').run(id, email, 'not-a-password-hash');
  for (const role of roles) {
    w.db.db.prepare('INSERT INTO "user_roles" ("id", "user_id", "role") VALUES (?, ?, ?)').run(crypto.randomUUID(), id, role);
  }
}
