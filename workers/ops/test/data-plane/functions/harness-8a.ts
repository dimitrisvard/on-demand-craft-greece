// T1 harness of the WP7-8a function handlers: a FnContext per caller class (anonymous, customer, partner, staff,
// admin, a tenant super_admin), a FakeEngine (an in-memory DataEngine over the generated schema's column lists and
// defaults, with the PostgREST filter, order, count and paging semantics leads-api uses) and the content harness of
// the Phase 5 tests for the Db-port handlers. Synthetic data only.

import { nowCanonical as canonicalNow } from '../../../../shared/src/data/codec';
import { MAX_ROWS } from '../../../../shared/src/data/constants';
import type { DataEngine } from '../../../../shared/src/data/engine';
import { SCHEMA } from '../../../../shared/src/data/schema.generated';
import {
  DataError,
  type AuthContext,
  type Condition,
  type DataPrincipal,
  type Logic,
  type ReadQuery,
  type ReadResult,
  type SelectItem,
  type SessionChecker,
  type SqlDriver,
  type WriteOptions,
  type WriteResult,
} from '../../../../shared/src/data/types';
import type { FnContext } from '../../../src/data-plane/functions/registry';
import type { DataPlaneEnv } from '../../../src/data-plane/env';
import { testContext, type TestContext } from '../../helpers/ops';

type Row = Record<string, unknown>;

export type Caller = 'anon' | 'anon_ctx' | 'customer' | 'partner' | 'staff' | 'admin' | 'tenant_super_admin';

export const UIDS: Readonly<Record<Exclude<Caller, 'anon' | 'anon_ctx'>, string>> = Object.freeze({
  customer: '11111111-1111-4111-8111-111111111111',
  partner: '22222222-2222-4222-8222-222222222222',
  staff: '33333333-3333-4333-8333-333333333333',
  admin: '44444444-4444-4444-8444-444444444444',
  tenant_super_admin: '55555555-5555-4555-8555-555555555555',
});

function context(principal: DataPrincipal, now: Date, o: Partial<AuthContext> = {}): AuthContext {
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
    now: canonicalNow(now),
    ...o,
  };
}

/** Principal and auth context of a caller class, as the data-plane app builds them (§4.5). */
export function callerAuth(who: Caller, now: Date): { principal: DataPrincipal; auth: AuthContext | null } {
  if (who === 'anon') return { principal: { kind: 'anon' }, auth: null };
  if (who === 'anon_ctx') return { principal: { kind: 'anon' }, auth: context({ kind: 'anon' }, now) };
  const uid = UIDS[who];
  const principal: DataPrincipal = { kind: 'user', uid, email: `${who}@example.test`, sessionId: '99999999-9999-4999-8999-999999999999' };
  switch (who) {
    case 'customer':
      return { principal, auth: context(principal, now, { roles: ['customer'] }) };
    case 'partner':
      return { principal, auth: context(principal, now, { roles: ['partner_seller'], partner: true }) };
    case 'staff':
      return { principal, auth: context(principal, now, { roles: ['sales_rep'], staff: true }) };
    case 'admin':
      return { principal, auth: context(principal, now, { roles: ['admin'], staff: true, admin: true }) };
    case 'tenant_super_admin':
      return { principal, auth: context(principal, now, { roles: [], staff: true, admin: true, superAdmin: true, tenantIds: ['00000000-0000-0000-0000-000000000001'] }) };
  }
}

/** A deterministic uuid source. */
export function uuidSource(prefix = 'f'): () => string {
  let n = 0;
  return () => {
    n++;
    return `${prefix.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;
  };
}

const REFUSING_DRIVER: SqlDriver = {
  async all() {
    throw new Error('the WP7-8a handlers never use the driver directly');
  },
  async batch() {
    throw new Error('the WP7-8a handlers never use the driver directly');
  },
};

const NO_SESSIONS: SessionChecker = {
  async check() {
    return 'unavailable';
  },
  invalidate() {},
};

export interface FnTestContext extends FnContext {
  ctx: TestContext;
}

/** A FnContext of `who`; the engine and env are the test's own (fc.now follows `now`). */
export function fnContext(o: { who: Caller; env: DataPlaneEnv; engine?: DataEngine; now?: () => Date; uuid?: () => string }): FnTestContext {
  const now = o.now ?? (() => new Date(Date.UTC(2026, 11, 6, 10, 0, 0)));
  const { principal, auth } = callerAuth(o.who, now());
  return {
    env: o.env,
    ctx: testContext(),
    principal,
    auth,
    engine: o.engine ?? new FakeEngine({ now }),
    driver: REFUSING_DRIVER,
    sessions: NO_SESSIONS,
    now,
    uuid: o.uuid ?? uuidSource(),
  };
}

/** A request to /functions/v1/<path> on the www origin. */
export function fnRequest(path: string, init: RequestInit & { json?: unknown } = {}): Request {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (json !== undefined) headers.set('content-type', 'application/json');
  return new Request(`https://www.micronshub.eu/functions/v1/${path}`, { ...rest, headers, ...(json !== undefined ? { body: JSON.stringify(json) } : {}) });
}

// ----- FakeEngine -----

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function dataError(status: number, code: string, message: string): DataError {
  return new DataError(status, { code, details: null, hint: null, message });
}

function columnKind(table: string, column: string): string | null {
  return SCHEMA.tables[table]?.columns.find((c) => c.name === column)?.kind ?? null;
}

/** ilike / like pattern -> RegExp: '*' is '%', '\x' is the literal x, '%' any run, '_' one character. */
export function likeRegExp(pattern: string, caseInsensitive: boolean): RegExp {
  const p = pattern.replace(/\*/g, '%');
  let out = '';
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === '\\' && i + 1 < p.length) {
      out += p[++i].replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    } else if (ch === '%') out += '[\\s\\S]*';
    else if (ch === '_') out += '[\\s\\S]';
    else out += ch.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  }
  return new RegExp(`^${out}$`, caseInsensitive ? 'i' : '');
}

function arrayOperand(value: string | readonly string[]): unknown[] {
  if (Array.isArray(value)) return [...value];
  const text = String(value);
  if (text.startsWith('[')) return JSON.parse(text) as unknown[];
  if (text.startsWith('{') && text.endsWith('}')) return text.slice(1, -1).split(',').filter(Boolean).map((s) => s.replace(/^"|"$/g, ''));
  throw dataError(400, 'PGRST100', 'unsupported operand');
}

function compareValues(kind: string | null, a: unknown, b: string): number {
  if (kind === 'timestamptz') return Date.parse(String(a)) - Date.parse(b);
  if (typeof a === 'number') return a - Number(b);
  const x = String(a);
  return x < b ? -1 : x > b ? 1 : 0;
}

function matchCond(table: string, row: Row, c: Condition): boolean | null {
  const kind = columnKind(table, c.column);
  if (kind === null) throw dataError(400, '42703', `column ${table}.${c.column} does not exist`);
  const v = row[c.column];
  const value = c.value;
  let result: boolean | null;
  switch (c.op) {
    case 'eq':
    case 'neq': {
      if (kind === 'uuid' && typeof value === 'string' && !UUID.test(value)) throw dataError(400, '22P02', `invalid input syntax for type uuid: "${value}"`);
      if (v === null || v === undefined) result = null;
      else if (typeof v === 'boolean') result = String(v) === value;
      else result = compareValues(kind, v, String(value)) === 0;
      if (c.op === 'neq' && result !== null) result = !result;
      break;
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (v === null || v === undefined) result = null;
      else {
        const d = compareValues(kind, v, String(value));
        result = c.op === 'gt' ? d > 0 : c.op === 'gte' ? d >= 0 : c.op === 'lt' ? d < 0 : d <= 0;
      }
      break;
    }
    case 'like':
    case 'ilike':
      result = v === null || v === undefined ? null : likeRegExp(String(value), c.op === 'ilike').test(String(v));
      break;
    case 'is':
      result = value === 'null' ? v === null || v === undefined : v === (value === 'true');
      break;
    case 'in':
      result = v === null || v === undefined ? null : arrayOperand(value).map(String).includes(String(v));
      break;
    case 'cs':
      result = v === null || v === undefined ? null : Array.isArray(v) ? arrayOperand(value).every((x) => (v as unknown[]).some((y) => String(y) === String(x))) : false;
      break;
    case 'ov':
      result = v === null || v === undefined ? null : Array.isArray(v) ? arrayOperand(value).some((x) => (v as unknown[]).some((y) => String(y) === String(x))) : false;
      break;
  }
  if (c.negate) return result === null ? null : !result;
  return result;
}

function matches(table: string, row: Row, where: ReadonlyArray<Condition | Logic>): boolean {
  return where.every((w) => matchItem(table, row, w) === true);
}

function matchItem(table: string, row: Row, w: Condition | Logic): boolean | null {
  if (w.kind === 'cond') return matchCond(table, row, w);
  const results = w.items.map((i) => matchItem(table, row, i));
  if (w.kind === 'or') return results.some((r) => r === true) ? true : results.every((r) => r === false) ? false : null;
  return results.every((r) => r === true) ? true : results.some((r) => r === false) ? false : null;
}

function project(row: Row, items: readonly SelectItem[] | null): Row {
  if (!items || items.some((i) => i.kind === 'star')) return structuredClone(row);
  const out: Row = {};
  for (const i of items) if (i.kind === 'column') out[i.name] = structuredClone(row[i.name] ?? null);
  return out;
}

export interface EngineCall {
  method: 'select' | 'insert' | 'update' | 'delete';
  table: string;
  principal: DataPrincipal['kind'];
  query?: ReadQuery;
}

/** An in-memory DataEngine for the handler tests (no policies: every call must be the service principal). */
export class FakeEngine implements DataEngine {
  readonly schema = SCHEMA;
  readonly tables = new Map<string, Row[]>();
  readonly calls: EngineCall[] = [];
  /** When set, the next call throws it (then it is cleared). */
  failNext: Error | null = null;
  private readonly now: () => Date;
  private readonly ids: () => string;
  private identity = 0;

  constructor(o: { now?: () => Date; uuid?: () => string } = {}) {
    this.now = o.now ?? (() => new Date());
    this.ids = o.uuid ?? uuidSource('e');
  }

  private list(table: string): Row[] {
    if (!SCHEMA.tables[table]) throw dataError(404, 'PGRST205', `Could not find the table 'public.${table}' in the schema cache`);
    let rows = this.tables.get(table);
    if (!rows) {
      rows = [];
      this.tables.set(table, rows);
    }
    return rows;
  }

  private check(method: EngineCall['method'], table: string, ctx: AuthContext, query?: ReadQuery): void {
    this.calls.push({ method, table, principal: ctx.principal.kind, ...(query ? { query } : {}) });
    const fail = this.failNext;
    if (fail) {
      this.failNext = null;
      throw fail;
    }
  }

  /** A full row with the schema defaults (uuid, now, literals, identity) for the columns `input` leaves out. */
  private complete(table: string, input: Row): Row {
    const meta = SCHEMA.tables[table];
    const row: Row = {};
    for (const key of Object.keys(input)) {
      if (!meta.columns.some((c) => c.name === key)) throw dataError(400, 'PGRST204', `Could not find the '${key}' column of '${table}' in the schema cache`);
    }
    for (const col of meta.columns) {
      if (Object.hasOwn(input, col.name)) row[col.name] = structuredClone(input[col.name]);
      else if (col.default?.kind === 'uuid') row[col.name] = this.ids();
      else if (col.default?.kind === 'now') row[col.name] = canonicalNow(this.now());
      else if (col.default?.kind === 'current_date') row[col.name] = this.now().toISOString().slice(0, 10);
      else if (col.default?.kind === 'identity') row[col.name] = ++this.identity;
      else if (col.default?.kind === 'literal') row[col.name] = structuredClone(col.default.json);
      else row[col.name] = null;
      if ((row[col.name] === null || row[col.name] === undefined) && !col.nullable) {
        throw dataError(400, '23502', `null value in column "${col.name}" of relation "${table}" violates not-null constraint`);
      }
    }
    return row;
  }

  private assertUnique(table: string, rows: Row[], candidate: Row): void {
    const meta = SCHEMA.tables[table];
    const keys = [meta.primaryKey, ...meta.uniques].filter((k) => k.length > 0);
    for (const key of keys) {
      if (key.some((c) => candidate[c] === null || candidate[c] === undefined)) continue;
      if (rows.some((r) => r !== candidate && key.every((c) => String(r[c]) === String(candidate[c])))) {
        throw dataError(409, '23505', `duplicate key value violates unique constraint "${table}_${key.join('_')}_key"`);
      }
    }
  }

  /** Adds rows with defaults filled (no checks beyond the column list). */
  seed(table: string, rows: readonly Row[]): Row[] {
    const list = this.list(table);
    const out = rows.map((r) => this.complete(table, r));
    list.push(...out);
    return out.map((r) => structuredClone(r));
  }

  rows(table: string): Row[] {
    return (this.tables.get(table) ?? []).map((r) => structuredClone(r));
  }

  /** The service context only (the handlers never ask for another principal's context). */
  async context(p: DataPrincipal): Promise<AuthContext> {
    if (p.kind !== 'service') throw new Error('FakeEngine.context: only the service principal is used by the WP7-8a handlers');
    return context(p, this.now());
  }

  async select(table: string, q: ReadQuery, ctx: AuthContext): Promise<ReadResult> {
    this.check('select', table, ctx, q);
    let rows = this.list(table).filter((r) => matches(table, r, q.where));
    if (q.order.length > 0) {
      rows = [...rows].sort((a, b) => {
        for (const o of q.order) {
          const av = a[o.column];
          const bv = b[o.column];
          const nullsFirst = o.nulls ? o.nulls === 'first' : o.desc;
          const an = av === null || av === undefined;
          const bn = bv === null || bv === undefined;
          if (an || bn) {
            if (an && bn) continue;
            return (an ? -1 : 1) * (nullsFirst ? 1 : -1);
          }
          const kind = columnKind(table, o.column);
          let d: number;
          if (kind === 'timestamptz') d = Date.parse(String(av)) - Date.parse(String(bv));
          else if (typeof av === 'number' && typeof bv === 'number') d = av - bv;
          else {
            const x = String(av).toLowerCase();
            const y = String(bv).toLowerCase();
            d = x < y ? -1 : x > y ? 1 : 0;
          }
          if (d !== 0) return o.desc ? -d : d;
        }
        return 0;
      });
    }
    const total = q.count ? rows.length : null;
    const offset = q.offset ?? 0;
    const limit = q.limit === null ? MAX_ROWS : Math.min(q.limit, MAX_ROWS);
    const page = q.head ? [] : rows.slice(offset, offset + limit);
    return { rows: page.map((r) => project(r, q.select)), total };
  }

  async insert(table: string, input: ReadonlyArray<Record<string, unknown>>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult> {
    this.check('insert', table, ctx);
    const list = this.list(table);
    const staged = [...list];
    const added: Row[] = [];
    for (const r of input) {
      const row = this.complete(table, r);
      staged.push(row);
      this.assertUnique(table, staged, row);
      added.push(row);
    }
    list.push(...added);
    return { rows: o.returning ? added.map((r) => project(r, o.returning)) : null, changes: added.length };
  }

  async update(table: string, patch: Record<string, unknown>, where: ReadonlyArray<Condition | Logic>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult> {
    this.check('update', table, ctx);
    const meta = SCHEMA.tables[table];
    for (const key of Object.keys(patch)) {
      if (!meta.columns.some((c) => c.name === key)) throw dataError(400, 'PGRST204', `Could not find the '${key}' column of '${table}' in the schema cache`);
    }
    const list = this.list(table);
    const hit = list.filter((r) => matches(table, r, where));
    for (const r of hit) Object.assign(r, structuredClone(patch));
    return { rows: o.returning ? hit.map((r) => project(r, o.returning)) : null, changes: hit.length };
  }

  async delete(table: string, where: ReadonlyArray<Condition | Logic>, o: WriteOptions, ctx: AuthContext): Promise<WriteResult> {
    this.check('delete', table, ctx);
    const list = this.list(table);
    const hit = list.filter((r) => matches(table, r, where));
    this.tables.set(table, list.filter((r) => !hit.includes(r)));
    return { rows: o.returning ? hit.map((r) => project(r, o.returning)) : null, changes: hit.length };
  }

  async rpc(): Promise<{ value: unknown; kind: 'void' }> {
    throw new Error('FakeEngine.rpc is not used by the WP7-8a handlers');
  }
}

/** The JSON body and status of a response. */
export async function answer(res: Response): Promise<{ status: number; body: unknown; text: string; type: string | null }> {
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: res.status, body, text, type: res.headers.get('content-type') };
}
