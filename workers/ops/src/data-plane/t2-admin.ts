// T2-only admin endpoint /__t2/data of the ops data plane: seeds, row reads, reset, token minting and fault
// injection for the T2 harness on local D1 (PHASE7_SPEC.md §5.5).
//
// Rules
//   - Guard (G7-9): the endpoint acts only when T2_DATA_ADMIN is '1' and t2SeamsAllowed(env, url) holds (no
//     production-only binding bound, a loopback request host); otherwise it answers 404 with no body, as if it did not
//     exist. The data-plane app applies the same guard before it calls handleT2Admin; this module checks it again.
//   - Every operation acts as the service principal directly on the D1 binding (raw SQL, no engine): seeded rows are
//     existing data, so engine hooks (updated_at, revisions, contact names) do not run.
//   - Requests: POST with a JSON object {op, ...}. Answers are JSON; a malformed request answers 400 {error}, a
//     database failure 409 {error, kind} (constraint) or 503 {error} (the database could not be asked). Messages name
//     tables and columns only, never values.
//
// Operations
//   {op: 'seed', tables: {<table>: row | rows[]}, replace?: true | [<table>, ...], ignoreDuplicates?: true}
//     Inserts the rows as existing data, in foreign-key order, in one batch (PRAGMA defer_foreign_keys first).
//     Omitted columns get their schema default; an omitted NOT NULL column without a default gets a synthetic value
//     of its kind (for a text column with a CHECK list of values, the first value of the list); an explicit null in a
//     NOT NULL column that has a default stores the default. A parent row a seeded row references and that neither
//     exists nor is seeded is created with synthetic values (recursively), so a seed never fails on a foreign key.
//     Values go through the column codecs.
//     `replace` empties the named tables first (true: every seeded table); rows of other tables that reference the
//     removed rows through a NO ACTION or RESTRICT key are removed with them, CASCADE and SET NULL keys act as
//     defined. `ignoreDuplicates` skips a seeded row whose key is already stored (ON CONFLICT DO NOTHING) instead of
//     failing the seed. Answer {ok: true, rows: {<table>: n}, parents: n}.
//   {op: 'rows', table}  every row of the table (or view) in insertion order, decoded as the REST surface returns it.
//   {op: 'reset'}        empties every table except _sequences and impressum_settings, then restores the default
//                        tenant row (the anchor of the agent-layer tables), so the database holds no test data.
//   {op: 'mint', email, uid?, roles?, tenantId?, passwordHash?, userMetadata?}
//                        an auth user (created when the id is new; e-mail stored trimmed and lower-case; passwordHash
//                        is stored as encrypted_password, else a value no password matches; userMetadata becomes
//                        raw_user_meta_data), and from `roles`: every app role as a user_roles row, and at most one
//                        tenant role ('super_admin' or 'tenant_admin') as the user_tenant_roles row on tenantId or the
//                        default tenant; then a session (not_after = created + 30 days) with a refresh token, and an
//                        access token signed with AUTH_JWT_SECRET (no secret: 503, nothing written). Answer
//                        {access_token, token_type, expires_in, expires_at, refresh_token, user_id, session_id}.
//   {op: 'rest', method, path, headers?, body?}
//                        one /rest/v1 request (path = '/rest/v1/<table or rpc/fn>?<query>') answered by the REST surface
//                        on the engine as the service principal; the answer is the REST answer itself (status, headers,
//                        body). The stub's own /rest/v1 surface, which T2 tests call directly, is this operation.
//   {op: 'fault', match, mode, once?}
//                        registers a fault for the data-plane app (t2FaultFor): `match` is a RegExp source tested on
//                        path + query, or {method?, path}; mode 'status500' | 'throw' | 'hang'; `once` consumes the
//                        fault on its first match. {op: 'fault', clear: true} removes every fault. Faults live in the
//                        memory of this isolate and never apply to /__t2/data itself.

import { signAccessToken } from '../../../shared/src/auth/session-token';
import { CodecError, decodeValue, encodeValue, nowCanonical } from '../../../shared/src/data/codec';
import { DEFAULT_TENANT_ID, INTERNAL_DATA_ORIGIN, REST_PREFIX, T2_ADMIN_PATH } from '../../../shared/src/data/constants';
import { d1Driver, SqlError } from '../../../shared/src/data/driver';
import { createEngine } from '../../../shared/src/data/engine';
import { handleRest } from '../../../shared/src/data/rest';
import { SCHEMA } from '../../../shared/src/data/schema.generated';
import { isDataOrigin } from '../../../shared/src/data/inprocess';
import { t2SeamsAllowed } from '../../../shared/src/data/t2-bridge';
import type { ColumnMeta, SqlDriver, SqlStatement, SqlValue, TableMeta } from '../../../shared/src/data/types';
import { newSessionStatements } from './auth/sessions';
import type { DataPlaneEnv } from './env';
import { dataIssuer, sessionCheckerFor } from './principal';

/** Modes of the `{op: 'fault', match, mode, once}` registration of /__t2/data (§5.5). */
export type T2FaultMode = 'status500' | 'throw' | 'hang';

const FAULT_MODES: ReadonlySet<string> = new Set(['status500', 'throw', 'hang']);
const JSON_TYPE = 'application/json; charset=utf-8';
/** Tables `reset` keeps: the revision counter and the impressum row the migrations seed. */
const RESET_KEEPS: ReadonlySet<string> = new Set(['_sequences', 'impressum_settings']);
/** Tenant roles of user_tenant_roles that `mint` accepts (every other role is an app role of user_roles). */
const TENANT_ROLES: ReadonlySet<string> = new Set(['super_admin', 'tenant_admin']);
const MAX_PARENT_DEPTH = 4;
const MAX_DELETE_DEPTH = 6;

interface Fault { method: string | null; path: RegExp; mode: T2FaultMode; once: boolean }

const faults: Fault[] = [];

class AdminError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': JSON_TYPE } });
const notFound = (): Response => new Response(null, { status: 404 });
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const quote = (name: string): string => `"${name.replace(/"/g, '""')}"`;

function guardHolds(request: Request, env: DataPlaneEnv): URL | null {
  if (env.T2_DATA_ADMIN !== '1') return null;
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  return t2SeamsAllowed(env, url) ? url : null;
}

/**
 * Called by the data-plane app for /__t2/data. Answers 404 unless t2SeamsAllowed(env, url) holds and
 * T2_DATA_ADMIN is '1'; acts as the service principal. New signature, not in §4 (BA7-8).
 */
export async function handleT2Admin(request: Request, env: DataPlaneEnv): Promise<Response> {
  const url = guardHolds(request, env);
  if (!url || url.pathname !== T2_ADMIN_PATH) return notFound();
  if (request.method.toUpperCase() !== 'POST') return json(405, { error: 'POST only' });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'the body must be a JSON object' });
  }
  if (!isObject(body) || typeof body.op !== 'string') return json(400, { error: 'the body must be a JSON object with op' });
  try {
    if (body.op === 'fault') return json(200, registerFault(body));
    const db = env.DB;
    if (!db) return json(503, { error: 'DB is not bound' });
    const driver = d1Driver(db);
    switch (body.op) {
      case 'seed': return json(200, await seed(driver, body));
      case 'rows': return json(200, await rows(driver, body));
      case 'reset': return json(200, await reset(driver));
      case 'mint': return json(200, await mint(driver, db, env, body));
      case 'rest': return await rest(driver, body);
      default: return json(400, { error: `unknown op ${body.op}` });
    }
  } catch (e) {
    if (e instanceof AdminError) return json(e.status, { error: e.message });
    if (e instanceof SqlError) {
      const { kind, table, column, constraint } = e.shape;
      if (kind === 'unavailable') return json(503, { error: 'database unavailable' });
      const where = [table, column, constraint].filter(Boolean).join(' ');
      return json(409, { error: `database refused the statement${where ? ` (${where})` : ''}`, kind });
    }
    if (e instanceof CodecError) return json(400, { error: e.message });
    return json(503, { error: 'unexpected failure' });
  }
}

/**
 * The fault registered through /__t2/data that matches this request, or null (BA7-9). The data-plane app (WP7-7)
 * calls it first for every request, before routing, and applies the mode: 'status500' answers 500 with no body;
 * 'throw' throws inside the app's top-level catch (so the surface's 503 answer of §4.14 follows); 'hang' awaits a
 * promise that never settles. Returns null at once, without calling t2SeamsAllowed, unless T2_DATA_ADMIN is '1';
 * then null unless t2SeamsAllowed(env, new URL(request.url)) holds. A `once` fault is consumed by the call that
 * returns it. Faults live in isolate memory (the app and /__t2/data run in the same ops isolate) and never match
 * /__t2/data itself (so the harness can always clear them) nor an in-process call (in-process or legacy origin).
 */
export function t2FaultFor(request: Request, env: DataPlaneEnv): T2FaultMode | null {
  if (env.T2_DATA_ADMIN !== '1') return null;
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  // In-process calls (the in-process and legacy origins) are never faulted: faults act on the public plane. They are
  // also left out before the guard, so ordinary in-process traffic never logs a refusal.
  if (faults.length === 0 || url.pathname === T2_ADMIN_PATH || isDataOrigin(url.href)) return null;
  if (!t2SeamsAllowed(env, url)) return null;
  const method = request.method.toUpperCase();
  const target = url.pathname + url.search;
  const i = faults.findIndex((f) => (f.method === null || f.method === method) && f.path.test(target));
  if (i < 0) return null;
  const fault = faults[i];
  if (fault.once) faults.splice(i, 1);
  return fault.mode;
}

/** Tests: forget every registered fault. */
export function resetT2Faults(): void {
  faults.length = 0;
}

// ----- fault -----

function registerFault(body: Record<string, unknown>): { ok: true; faults: number } {
  if (body.clear === true) {
    faults.length = 0;
    return { ok: true, faults: 0 };
  }
  const mode = body.mode;
  if (typeof mode !== 'string' || !FAULT_MODES.has(mode)) throw new AdminError(400, "mode must be 'status500', 'throw' or 'hang'");
  const match = body.match;
  let method: string | null = null;
  let source: unknown = match;
  if (isObject(match)) {
    if (match.method !== undefined && typeof match.method !== 'string') throw new AdminError(400, 'match.method must be a string');
    method = typeof match.method === 'string' && match.method !== '*' ? match.method.toUpperCase() : null;
    source = match.path;
  }
  if (typeof source !== 'string' || source === '') throw new AdminError(400, 'match must be a RegExp source or {method, path}');
  let path: RegExp;
  try {
    path = new RegExp(source);
  } catch {
    throw new AdminError(400, 'match is not a valid RegExp source');
  }
  faults.push({ method, path, mode: mode as T2FaultMode, once: body.once === true });
  return { ok: true, faults: faults.length };
}

// ----- schema helpers -----

function tableMeta(name: unknown, o: { views?: boolean } = {}): TableMeta {
  if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(SCHEMA.tables, name)) throw new AdminError(400, `unknown table ${String(name)}`);
  const meta = SCHEMA.tables[name];
  if (meta.kind !== 'table' && !o.views) throw new AdminError(400, `${name} is a view`);
  return meta;
}

/** Every table in foreign-key order (a referenced table before the tables that reference it; self-references ignored). */
function tablesInFkOrder(): readonly string[] {
  const order: string[] = [];
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (name: string): void => {
    if (state.get(name) !== undefined) return;
    state.set(name, 'visiting');
    for (const fk of SCHEMA.tables[name].foreignKeys) {
      if (fk.refTable !== name && Object.prototype.hasOwnProperty.call(SCHEMA.tables, fk.refTable)) visit(fk.refTable);
    }
    state.set(name, 'done');
    order.push(name);
  };
  for (const name of Object.keys(SCHEMA.tables).sort()) if (SCHEMA.tables[name].kind === 'table') visit(name);
  return order;
}

let fkOrder: readonly string[] | null = null;
const fkRank = (name: string): number => (fkOrder ??= tablesInFkOrder()).indexOf(name);

/** `"col" IN ('a', …)` lists of the CHECK constraints of each table, read once per isolate from sqlite_master. */
let checkLists: Map<string, string[]> | null = null;

async function loadCheckLists(driver: SqlDriver): Promise<void> {
  if (checkLists) return;
  const lists = new Map<string, string[]>();
  const result = await driver.all({ sql: "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL", params: [] });
  for (const r of result.rows) {
    for (const m of String(r.sql).matchAll(/"([a-z_0-9]+)" IN \(((?:'[^']*'(?:,\s*)?)+)\)/g)) {
      const key = `${String(r.name)}.${m[1]}`;
      if (!lists.has(key)) lists.set(key, [...m[2].matchAll(/'([^']*)'/g)].map((x) => x[1]));
    }
  }
  checkLists = lists;
}

/** A synthetic stored value for a NOT NULL column without a default (unique where uniqueness may matter). */
function syntheticValue(col: ColumnMeta, nowText: string, table = ''): SqlValue {
  const allowed = checkLists?.get(`${table}.${col.name}`);
  if (allowed && allowed.length && col.kind === 'text') return allowed[0];
  const tag = crypto.randomUUID().slice(0, 8);
  switch (col.kind) {
    case 'uuid': return crypto.randomUUID();
    case 'int': case 'bigint': case 'real': return 0;
    case 'bool': return 0;
    case 'timestamptz': return nowText;
    case 'date': return nowText.slice(0, 10);
    case 'time': return '00:00:00';
    case 'json': return '{}';
    case 'text_array': case 'int_array': case 'uuid_array': return '[]';
    case 'enum': return col.enumValues?.[0] ?? '';
    default: {
      if (col.name === 'email' || col.name.endsWith('_email')) return `t2-${tag}@example.test`;
      const text = `t2-${tag}`;
      return col.maxLength !== undefined ? text.slice(0, col.maxLength) : text;
    }
  }
}

/** The stored value of an omitted column: its default, a synthetic value when it is NOT NULL, else undefined (NULL). */
function omittedValue(col: ColumnMeta, nowText: string, table = ''): SqlValue | undefined {
  const d = col.default;
  if (d) {
    if (d.kind === 'identity') return undefined;
    if (d.kind === 'uuid') return crypto.randomUUID();
    if (d.kind === 'now') return nowText;
    if (d.kind === 'current_date') return nowText.slice(0, 10);
    return encodeValue(col, d.json);
  }
  return col.nullable ? undefined : syntheticValue(col, nowText, table);
}

/** The full stored row: given values encoded, omitted columns filled. Unknown keys are refused. */
function storedRow(meta: TableMeta, row: Record<string, unknown>, nowText: string): Map<string, SqlValue> {
  for (const key of Object.keys(row)) {
    if (!meta.columns.some((c) => c.name === key)) throw new AdminError(400, `unknown column ${meta.name}.${key}`);
  }
  const out = new Map<string, SqlValue>();
  for (const col of meta.columns) {
    if (Object.prototype.hasOwnProperty.call(row, col.name) && !(row[col.name] === null && !col.nullable && col.default)) {
      const v = row[col.name];
      out.set(col.name, v === undefined ? null : encodeValue(col, v));
    } else {
      const v = omittedValue(col, nowText, meta.name);
      if (v !== undefined) out.set(col.name, v);
    }
  }
  return out;
}

function insertStatement(table: string, row: Map<string, SqlValue>, onlyWhenMissing: readonly string[] | null, ignoreDuplicates = false): SqlStatement {
  const cols = [...row.keys()];
  const params = cols.map((c) => row.get(c) ?? null);
  const list = cols.map(quote).join(', ');
  if (!onlyWhenMissing) {
    const conflict = ignoreDuplicates ? ' ON CONFLICT DO NOTHING' : '';
    return { sql: `INSERT INTO ${quote(table)} (${list}) VALUES (${cols.map(() => '?').join(', ')})${conflict}`, params };
  }
  const where = onlyWhenMissing.map((c) => `${quote(c)} IS ?`).join(' AND ');
  return {
    sql: `INSERT INTO ${quote(table)} (${list}) SELECT ${cols.map(() => '?').join(', ')} WHERE NOT EXISTS (SELECT 1 FROM ${quote(table)} WHERE ${where})`,
    params: [...params, ...onlyWhenMissing.map((c) => row.get(c) ?? null)],
  };
}

// ----- seed -----

interface PendingRow { table: string; row: Map<string, SqlValue>; match: readonly string[] | null }

/** Statements that remove the rows of `table` matching `where` and, first, their NO ACTION / RESTRICT dependents. */
function deleteWithDependents(table: string, where: string | null, depth: number): string[] {
  const out: string[] = [];
  if (depth < MAX_DELETE_DEPTH) {
    for (const child of Object.values(SCHEMA.tables)) {
      if (child.kind !== 'table') continue;
      for (const fk of child.foreignKeys) {
        if (fk.refTable !== table || child.name === table) continue;
        if (fk.onDelete !== 'NO ACTION' && fk.onDelete !== 'RESTRICT') continue;
        const cols = fk.columns.map(quote).join(', ');
        const refs = fk.refColumns.map(quote).join(', ');
        const inner = `SELECT ${refs} FROM ${quote(table)}${where ? ` WHERE ${where}` : ''}`;
        const lhs = fk.columns.length === 1 ? cols : `(${cols})`;
        out.push(...deleteWithDependents(child.name, `${lhs} IN (${inner})`, depth + 1));
      }
    }
  }
  out.push(`DELETE FROM ${quote(table)}${where ? ` WHERE ${where}` : ''}`);
  return out;
}

async function seed(driver: SqlDriver, body: Record<string, unknown>): Promise<{ ok: true; rows: Record<string, number>; parents: number }> {
  const tables = body.tables ?? {};
  if (!isObject(tables)) throw new AdminError(400, 'tables must be an object of table -> rows');
  const nowText = nowCanonical();
  await loadCheckLists(driver);
  const seeded: PendingRow[] = [];
  const counts: Record<string, number> = {};
  for (const [name, given] of Object.entries(tables)) {
    const meta = tableMeta(name);
    const list = Array.isArray(given) ? given : [given];
    counts[name] = 0;
    for (const row of list) {
      if (!isObject(row)) throw new AdminError(400, `rows of ${name} must be objects`);
      seeded.push({ table: name, row: storedRow(meta, row, nowText), match: null });
      counts[name]++;
    }
  }

  const replace = body.replace === true ? Object.keys(tables) : Array.isArray(body.replace) ? body.replace : [];
  for (const name of replace) tableMeta(name);
  const deletes = [...new Set(replace as string[])]
    .sort((a, b) => fkRank(b) - fkRank(a))
    .flatMap((name) => deleteWithDependents(name, null, 0));

  // Synthetic parents for references that neither the seed nor (at run time) the database holds.
  const parents: PendingRow[] = [];
  const keyOf = (table: string, cols: readonly string[], row: Map<string, SqlValue>): string => `${table}|${JSON.stringify(cols.map((c) => row.get(c) ?? null))}`;
  const provided = new Set<string>();
  const remember = (p: PendingRow): void => {
    const meta = SCHEMA.tables[p.table];
    const keys = [meta.primaryKey, ...meta.uniques];
    for (const cols of keys) if (cols.length && cols.every((c) => p.row.get(c) !== undefined && p.row.get(c) !== null)) provided.add(keyOf(p.table, cols, p.row));
  };
  seeded.forEach(remember);
  const needParents = (p: PendingRow, depth: number): void => {
    if (depth >= MAX_PARENT_DEPTH) return;
    for (const fk of SCHEMA.tables[p.table].foreignKeys) {
      const values = fk.columns.map((c) => p.row.get(c));
      if (values.some((v) => v === undefined || v === null)) continue;
      const parentMeta = SCHEMA.tables[fk.refTable];
      if (!parentMeta || parentMeta.kind !== 'table') continue;
      const parentRow = new Map<string, SqlValue>();
      fk.refColumns.forEach((c, i) => parentRow.set(c, values[i] as SqlValue));
      if (provided.has(keyOf(fk.refTable, fk.refColumns, parentRow))) continue;
      for (const col of parentMeta.columns) {
        if (parentRow.has(col.name)) continue;
        const v = omittedValue(col, nowText, fk.refTable);
        if (v !== undefined) parentRow.set(col.name, v);
      }
      const parent: PendingRow = { table: fk.refTable, row: parentRow, match: fk.refColumns };
      provided.add(keyOf(fk.refTable, fk.refColumns, parentRow));
      needParents(parent, depth + 1);
      parents.push(parent);
    }
  };
  for (const p of seeded) needParents(p, 0);

  const parentStatements = parents.map((p) => insertStatement(p.table, p.row, p.match));
  const ordered = seeded
    .map((p, i) => ({ p, i }))
    .sort((a, b) => fkRank(a.p.table) - fkRank(b.p.table) || a.i - b.i)
    .map(({ p }) => insertStatement(p.table, p.row, null, body.ignoreDuplicates === true));

  const statements: SqlStatement[] = [
    { sql: 'PRAGMA defer_foreign_keys = true', params: [] },
    ...deletes.map((sql) => ({ sql, params: [] as SqlValue[] })),
    ...parentStatements,
    ...ordered,
  ];
  await driver.batch(statements);
  return { ok: true, rows: counts, parents: parents.length };
}

// ----- rows -----

async function rows(driver: SqlDriver, body: Record<string, unknown>): Promise<unknown[]> {
  const meta = tableMeta(body.table, { views: true });
  const order = meta.kind === 'table' ? ' ORDER BY rowid' : '';
  const result = await driver.all({ sql: `SELECT * FROM ${quote(meta.name)}${order}`, params: [] });
  return result.rows.map((r) => {
    const out: Record<string, unknown> = {};
    for (const col of meta.columns) out[col.name] = decodeValue(col, (r[col.name] ?? null) as SqlValue);
    return out;
  });
}

// ----- reset -----

async function reset(driver: SqlDriver): Promise<{ ok: true }> {
  const order = fkOrder ??= tablesInFkOrder();
  const statements: SqlStatement[] = [{ sql: 'PRAGMA defer_foreign_keys = true', params: [] }];
  for (const name of [...order].reverse()) {
    if (RESET_KEEPS.has(name)) continue;
    statements.push({ sql: `DELETE FROM ${quote(name)}`, params: [] });
  }
  statements.push({
    sql: 'INSERT INTO "tenants" ("id", "slug", "name", "primary_color", "secondary_color", "is_active") VALUES (?, ?, ?, ?, ?, 1)',
    params: [DEFAULT_TENANT_ID, 'micronshub', 'Microns Hub', '#2563EB', '#1E40AF'],
  });
  await driver.batch(statements);
  return { ok: true };
}

// ----- rest -----

async function rest(driver: SqlDriver, body: Record<string, unknown>): Promise<Response> {
  const method = typeof body.method === 'string' ? body.method.toUpperCase() : 'GET';
  const path = typeof body.path === 'string' ? body.path : '';
  if (!path.startsWith(REST_PREFIX)) throw new AdminError(400, `path must start with ${REST_PREFIX}`);
  const headers = new Headers();
  if (isObject(body.headers)) for (const [k, v] of Object.entries(body.headers)) if (typeof v === 'string') headers.set(k, v);
  if (!headers.has('apikey') && !headers.has('authorization')) headers.set('apikey', 'service');
  const payload = body.body === undefined || body.body === null ? undefined : typeof body.body === 'string' ? body.body : JSON.stringify(body.body);
  if (payload !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const request = new Request(`${INTERNAL_DATA_ORIGIN}${path}`, { method, headers, body: method === 'GET' || method === 'HEAD' ? undefined : payload });
  const url = new URL(request.url);
  const engine = createEngine({ driver });
  return handleRest(request, url.pathname.slice(REST_PREFIX.length), { engine, principal: { kind: 'service' } });
}

// ----- mint -----

const APP_ROLES: readonly string[] = SCHEMA.tables.user_roles.columns.find((c) => c.name === 'role')?.enumValues ?? [];

async function mint(driver: SqlDriver, db: D1Database, env: DataPlaneEnv, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const secret = env.AUTH_JWT_SECRET;
  if (!secret) throw new AdminError(503, 'AUTH_JWT_SECRET is not set');
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) throw new AdminError(400, 'email is required');
  const uid = body.uid === undefined ? crypto.randomUUID() : typeof body.uid === 'string' ? body.uid.toLowerCase() : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(uid)) throw new AdminError(400, 'uid must be a uuid');
  const roles = body.roles === undefined ? [] : body.roles;
  if (!Array.isArray(roles) || !roles.every((r) => typeof r === 'string')) throw new AdminError(400, 'roles must be an array of role names');
  const tenantId = body.tenantId === undefined ? DEFAULT_TENANT_ID : String(body.tenantId).toLowerCase();
  const appRoles = (roles as string[]).filter((r) => !TENANT_ROLES.has(r));
  const tenantRoles = (roles as string[]).filter((r) => TENANT_ROLES.has(r));
  for (const r of appRoles) if (!APP_ROLES.includes(r)) throw new AdminError(400, `unknown role ${r}`);
  if (tenantRoles.length > 1) throw new AdminError(400, 'at most one tenant role (one user_tenant_roles row per tenant)');

  const now = new Date();
  const nowText = nowCanonical(now);
  const appMetadata = { provider: 'email', providers: ['email'] };
  const userMetadata = isObject(body.userMetadata) ? body.userMetadata : {};
  const session = await newSessionStatements(uid, 'password', { secret, now, uuid: () => crypto.randomUUID() });
  const statements: SqlStatement[] = [
    {
      sql: 'INSERT INTO auth_users (id, email, encrypted_password, email_confirmed_at, confirmed_at, last_sign_in_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data) '
        + 'SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM auth_users WHERE id = ?)',
      params: [uid, email, typeof body.passwordHash === 'string' ? body.passwordHash : 't2-no-password', nowText, nowText, nowText, nowText, nowText, JSON.stringify(appMetadata), JSON.stringify(userMetadata), uid],
    },
    ...appRoles.map((role) => ({
      sql: 'INSERT INTO user_roles (id, user_id, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, role) DO NOTHING',
      params: [crypto.randomUUID(), uid, role, nowText] as SqlValue[],
    })),
    ...tenantRoles.map((role) => ({
      sql: 'INSERT INTO user_tenant_roles (id, user_id, tenant_id, role, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user_id, tenant_id) DO UPDATE SET role = excluded.role',
      params: [crypto.randomUUID(), uid, tenantId, role, nowText] as SqlValue[],
    })),
    ...session.statements,
  ];
  await driver.batch(statements);
  // The session is new: drop any cached verdict for its id in this isolate (none expected; kept for symmetry).
  sessionCheckerFor(db).invalidate([session.sessionId]);
  const iat = Math.floor(now.getTime() / 1000);
  const { token, exp } = await signAccessToken(
    { sub: uid, email, sessionId: session.sessionId, appMetadata, userMetadata, amr: { method: 'password', timestamp: iat }, iat },
    { secret, issuer: dataIssuer(env) },
  );
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: exp - iat,
    expires_at: exp,
    refresh_token: session.refresh.token,
    user_id: uid,
    session_id: session.sessionId,
  };
}
