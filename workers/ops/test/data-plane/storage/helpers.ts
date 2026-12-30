// Test support for the /storage/v1 surface: a fake engine for the lookups the surface makes, with the row rules of
// §4.6.2 modelled (tenants under the caller's context: active tenants for everyone, every tenant for super_admin and
// service, its own tenants for a tenant admin; rfq_files under the caller's context: staff and service see every
// row, a customer the rows of its own RFQs, a partner the rows of RFQs of orders visible to it, everyone else
// nothing; rfqs as the service principal only), a memory R2 and a request runner. Synthetic data only.

import type { DataEngine } from '../../../../shared/src/data/engine';
import type { AuthContext, Condition, DataPrincipal, Logic, ReadQuery } from '../../../../shared/src/data/types';
import { CONTEXTS, IDS, type ClassName } from '../../../../shared/test/storage/compat/contexts';
import { createMemoryR2, type MemoryR2 } from '../../../../shared/test/storage/compat/memory-r2';
import type { DataPlaneEnv } from '../../../src/data-plane/env';
import { handleStorage } from '../../../src/data-plane/storage/router';
import { opsEnv } from '../../helpers/ops';

export { CONTEXTS, IDS, type ClassName };

export interface RfqRow { id: string; rfq_number: string | null; customer_id: string | null; parts_details?: unknown }
export interface RfqFileRow { rfq_id: string; file_path: string; part_id?: string | null; file_name?: string }

export interface FakeTenant { id: string; slug: string; /** Default true. */ is_active?: boolean }

export interface FakeData {
  tenants: FakeTenant[];
  rfqs: RfqRow[];
  rfqFiles: RfqFileRow[];
  /** RFQ ids a partner context may see (orders visible to it). */
  partnerRfqIds: string[];
}

export interface EngineCall { table: string; principal: DataPrincipal['kind']; uid: string | null; where: ReadonlyArray<Condition | Logic> }

export interface FakeEngine extends DataEngine {
  readonly calls: EngineCall[];
  data: FakeData;
  /** When set, every select throws it (a database outage). */
  failWith: Error | null;
  contextCalls: number;
}

function matches(row: Record<string, unknown>, where: ReadonlyArray<Condition | Logic>): boolean {
  return where.every((w) => {
    if (w.kind !== 'cond') throw new Error('fake engine: only plain conditions');
    const v = row[w.column];
    if (w.op === 'eq') return v === w.value;
    if (w.op === 'in') return Array.isArray(w.value) && (w.value as readonly string[]).includes(v as string);
    if (w.op === 'ilike') {
      if (typeof w.value !== 'string' || /[%_*\\]/.test(w.value)) throw new Error('fake engine: literal ilike patterns only');
      return typeof v === 'string' && v.toLowerCase() === w.value.toLowerCase();
    }
    throw new Error(`fake engine: operator ${w.op}`);
  });
}

function project(row: Record<string, unknown>, q: ReadQuery): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const item of q.select) {
    if (item.kind !== 'column') throw new Error('fake engine: columns only');
    out[item.name] = row[item.name];
  }
  return out;
}

export function fakeEngine(data: Partial<FakeData> = {}): FakeEngine {
  const engine: FakeEngine = {
    calls: [],
    failWith: null,
    contextCalls: 0,
    data: { tenants: [], rfqs: [], rfqFiles: [], partnerRfqIds: [], ...data },
    schema: { version: 'fake', tables: {} },
    async context(p: DataPrincipal): Promise<AuthContext> {
      engine.contextCalls++;
      const found = Object.values(CONTEXTS).find((c) => c.principal.kind === 'user' && p.kind === 'user' && c.principal.uid === p.uid);
      if (!found) throw new Error('fake engine: unknown user');
      return found;
    },
    async select(table: string, q: ReadQuery, ctx: AuthContext) {
      engine.calls.push({ table, principal: ctx.principal.kind, uid: ctx.uid, where: q.where });
      if (engine.failWith) throw engine.failWith;
      const service = ctx.principal.kind === 'service';
      let rows: Array<Record<string, unknown>>;
      if (table === 'tenants') {
        rows = engine.data.tenants
          .filter((t) => service || ctx.superAdmin || t.is_active !== false || ctx.tenantAdminIds.includes(t.id))
          .map((t) => ({ id: t.id, slug: t.slug, is_active: t.is_active !== false }));
      } else if (table === 'rfqs') {
        if (!service) throw new Error('fake engine: rfqs are read as the service principal');
        rows = engine.data.rfqs.map((r) => ({ ...r }));
      } else if (table === 'rfq_files') {
        rows = engine.data.rfqFiles
          .filter((f) => {
            if (service || ctx.staff) return true;
            const rfq = engine.data.rfqs.find((r) => r.id === f.rfq_id);
            if (ctx.principal.kind !== 'user' || !rfq) return false;
            if (rfq.customer_id !== null && ctx.customerIds.includes(rfq.customer_id)) return true;
            return ctx.partner && engine.data.partnerRfqIds.includes(rfq.id);
          })
          .map((f) => ({ ...f }));
      } else {
        throw new Error(`fake engine: no table ${table}`);
      }
      const selected = rows.filter((r) => matches(r, q.where)).map((r) => project(r, q));
      return { rows: selected, total: null };
    },
    async insert() {
      throw new Error('fake engine: no writes');
    },
    async update() {
      throw new Error('fake engine: no writes');
    },
    async delete() {
      throw new Error('fake engine: no writes');
    },
    async rpc() {
      throw new Error('fake engine: no rpc');
    },
  };
  return engine;
}

// Built at run time (secret-shaped literals are never committed).
export const SIGNING_SECRET = ['storage', 'test', 'value', 'x'.repeat(8)].join('-');

export interface Harness {
  r2: MemoryR2;
  engine: FakeEngine;
  env: DataPlaneEnv;
  /** Runs one request as `as` (a principal class). `auth: null` passes no context (as the app does for anon). */
  run(method: string, path: string, o?: { as?: ClassName; body?: BodyInit | null; json?: unknown; headers?: Record<string, string>; auth?: 'context' | 'none' }): Promise<Response>;
}

export function harness(o: { data?: Partial<FakeData>; env?: Partial<DataPlaneEnv>; withStore?: boolean } = {}): Harness {
  const r2 = createMemoryR2();
  const engine = fakeEngine(o.data);
  const env: DataPlaneEnv = {
    ...opsEnv(),
    ...(o.withStore === false ? {} : { STORAGE_FILES: r2.binding }),
    AUTH_JWT_SECRET: SIGNING_SECRET,
    ...o.env,
  };
  return {
    r2,
    engine,
    env,
    async run(method, path, opts = {}) {
      const as = opts.as ?? 'anon';
      const ctx = CONTEXTS[as];
      const headers = new Headers(opts.headers ?? {});
      let body: BodyInit | null | undefined = opts.body;
      if (opts.json !== undefined) {
        body = JSON.stringify(opts.json);
        if (!headers.has('content-type')) headers.set('content-type', 'application/json');
      }
      const init = { method, headers, body: body ?? undefined, duplex: 'half' } as RequestInit;
      const request = new Request(`https://www.micronshub.eu/storage/v1/${path}`, init);
      const auth = as === 'service' || opts.auth === 'none' ? null : ctx;
      // As the data-plane app passes it: the raw URL path after /storage/v1/, without the query.
      const rawPath = new URL(request.url).pathname.slice('/storage/v1/'.length);
      return handleStorage(request, rawPath, { env, principal: ctx.principal, auth, engine });
    },
  };
}

export async function json(r: Response): Promise<unknown> {
  return JSON.parse(await r.text());
}

export const NOT_FOUND = { statusCode: '404', error: 'not_found', message: 'Object not found' };
export const BUCKET_NOT_FOUND = { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' };
export const NOT_SUPPORTED = { statusCode: '400', error: 'NotSupported', message: 'Operation not supported' };
export const UNAVAILABLE = { statusCode: '503', error: 'Unavailable', message: 'Temporarily unavailable' };
export const DENIED = { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' };
