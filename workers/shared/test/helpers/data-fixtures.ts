// T1 fixtures of the Phase 7 data engine: synthetic auth contexts, a fixed clock and uuid sequence, an engine over
// the node:sqlite driver, raw seeding that bypasses the engine, and a /rest/v1 caller that encodes query strings as
// postgrest-js does (URLSearchParams). Every value here is synthetic (G7-6).

import { encodeValue } from '../../src/data/codec';
import { createEngine } from '../../src/data/engine';
import type { DataEngine } from '../../src/data/engine';
import { handleRest } from '../../src/data/rest';
import type { RestOptions } from '../../src/data/rest';
import type { AuthContext, DataPrincipal, SchemaMeta, SqlValue } from '../../src/data/types';
import { createSqliteDriver } from './sqlite-driver';
import type { SqliteD1, SqliteDriverOptions } from './sqlite-driver';

export const FIXED_NOW = new Date('2026-12-06T12:00:00.000Z');
export const FIXED_NOW_TEXT = '2026-12-06T12:00:00+00:00';

/** Deterministic v4-shaped uuids: `<prefix>-0000-4000-8000-<counter>`. */
export function uuidSequence(prefix = 'aaaaaaaa'): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `${prefix}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  };
}

export function contextFor(principal: DataPrincipal, extra: Partial<AuthContext> = {}): AuthContext {
  return {
    principal,
    uid: principal.kind === 'user' ? principal.uid : null,
    email: principal.kind === 'user' ? principal.email : null,
    roles: [],
    staff: false,
    admin: false,
    superAdmin: false,
    partner: false,
    customerIds: [],
    partnerIds: [],
    tenantIds: [],
    tenantAdminIds: [],
    now: FIXED_NOW_TEXT,
    ...extra,
  };
}

export const SERVICE: DataPrincipal = { kind: 'service' };
export const ANON: DataPrincipal = { kind: 'anon' };

export function userPrincipal(uid: string, email: string | null = null, sessionId = '99999999-0000-4000-8000-000000000001'): DataPrincipal {
  return { kind: 'user', uid, email, sessionId };
}

export const serviceCtx = (): AuthContext => contextFor(SERVICE);
export const anonCtx = (): AuthContext => contextFor(ANON);

export interface EngineFixture {
  engine: DataEngine;
  db: SqliteD1;
  /** Advances or sets the clock the engine reads. */
  setNow(d: Date): void;
}

/** An engine over a fresh database (ops migrations unless `migrations: false`), with a fixed clock and uuids. */
export function engineFixture(o: SqliteDriverOptions & { schema?: SchemaMeta; uuidPrefix?: string } = {}): EngineFixture {
  const db = createSqliteDriver(o);
  let now = FIXED_NOW;
  const engine = createEngine({ driver: db.driver, schema: o.schema, now: () => now, uuid: uuidSequence(o.uuidPrefix) });
  return {
    engine,
    db,
    setNow(d: Date) {
      now = d;
    },
  };
}

/** Inserts rows with raw SQL (no hooks, no policies), values encoded with the schema's codecs. */
export function seed(db: SqliteD1, schema: SchemaMeta, table: string, rows: ReadonlyArray<Record<string, unknown>>): void {
  const meta = schema.tables[table];
  if (!meta) throw new Error(`seed: unknown table ${table}`);
  for (const row of rows) {
    const cols = Object.keys(row);
    const values: SqlValue[] = cols.map((c) => {
      const col = meta.columns.find((x) => x.name === c);
      if (!col) throw new Error(`seed: unknown column ${table}.${c}`);
      return encodeValue(col, row[c]);
    });
    db.db.prepare(`INSERT INTO "${table}" (${cols.map((c) => `"${c}"`).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...values);
  }
}

export interface RestCall {
  status: number;
  headers: Headers;
  text: string;
  /** Parsed JSON body, or null for an empty body. */
  body: any;
}

export interface CallInit {
  body?: unknown;
  headers?: Record<string, string>;
  publicRpcAllowed?: RestOptions['publicRpcAllowed'];
  /** Omit the default `apikey` header. */
  noApiKey?: boolean;
}

/**
 * Calls handleRest as the /rest/v1 surface would: `target` is `<table or rpc/fn>` and `params` the query
 * parameters, encoded with URLSearchParams (as postgrest-js does).
 */
export async function restCall(
  engine: DataEngine,
  principal: DataPrincipal,
  method: string,
  target: string,
  params: Array<[string, string]> = [],
  init: CallInit = {},
): Promise<RestCall> {
  const url = new URL(`https://data.microns.internal/rest/v1/${target}`);
  for (const [k, v] of params) url.searchParams.append(k, v);
  const headers: Record<string, string> = { ...(init.noApiKey ? {} : { apikey: 'microns-public-anon-key' }), ...(init.headers ?? {}) };
  let body: string | undefined;
  if (init.body !== undefined && method !== 'GET' && method !== 'HEAD') {
    body = typeof init.body === 'string' ? init.body : JSON.stringify(init.body);
    headers['Content-Type'] ??= 'application/json';
  }
  const request = new Request(url, { method, headers, body });
  const res = await handleRest(request, target, { engine, principal, publicRpcAllowed: init.publicRpcAllowed });
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: text === '' ? null : JSON.parse(text) };
}
