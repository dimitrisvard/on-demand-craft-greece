// The world of the conformance suite (PHASE7_SPEC.md §5.4): the ops data-plane app in-process over the T1 D1
// stand-in (node:sqlite with workers/ops/migrations applied), a memory R2, one signed-in account per role, and
// supabase-js 2.101.1 (the root install, the copy the browser bundles) whose fetch reaches the app in-process.
//
// Rules
//   - One world per test: a fresh database, so writes of one call shape never meet another.
//   - Accounts come from the T2 admin endpoint's mint operation (src/data-plane/t2-admin.ts): an auth user, its roles
//     and a 30-day session with tokens, without a bcrypt round trip. Sign-in through /auth/v1 is the auth group's.
//   - seedTables() writes one row per table as existing data, through the same endpoint (defaults, synthetic NOT NULL
//     values, parents created for every reference), then rowFor() and patch() let a call shape pick and adjust it.
//   - Server code reaches the data plane through the real in-process seams of each Worker (§4.13): the ops callers
//     through createOpsDataFetch (F7-5 decided by isServiceRequest, the T2 bridge wrapper, the legacy origin), the
//     site gate, tracking and sitemap through createDataFetch over createSiteDataHandler on the same database (with
//     and without AUTH_JWT_SECRET; user work without it forwarded to ops on the public plane), and the mail Worker
//     through createDataFetch over createServiceOnlyHandler.
//   - Data and secrets are synthetic and built at run time.

import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { vi } from 'vitest';
import { DEFAULT_TENANT_ID, PUBLIC_ANON_KEY } from '../../../shared/src/data/constants';
import { decodeValue, encodeValue } from '../../../shared/src/data/codec';
import { SCHEMA } from '../../../shared/src/data/schema.generated';
import type { ColumnMeta, SqlValue, TableMeta } from '../../../shared/src/data/types';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { createMemoryR2, type MemoryR2 } from '../../../shared/test/storage/compat/memory-r2';
import { d1Driver } from '../../../shared/src/data/driver';
import { createDataFetch } from '../../../shared/src/data/inprocess';
import { createServiceOnlyHandler } from '../../../shared/src/data/service-only';
import type { SiteDataEnv } from '../../../site/src/data/env';
import { createSiteDataHandler } from '../../../site/src/data/inprocess';
import { handleDataPlane } from '../../src/data-plane/app';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { createOpsDataFetch } from '../../src/data-plane/inprocess';
import { handleT2Admin } from '../../src/data-plane/t2-admin';
import { opsEnv, testContext } from '../helpers/ops';

export const BASE = 'https://www.micronshub.eu';
export const RESEND_BASE = 'https://resend.compat.test';
/** The host the CAD functions may fetch inputs from (CAD_INPUT_HOSTS); it serves workers/ops/test/fixtures/cad. */
export const FILES = 'https://files.compat.test';
export const SERVICE_KEY = ['compat', 'in', 'process', 'service', 'key', 'value', 'long', 'enough'].join('-');
const SECRET = ['compat', 'suite', 'signing', 'value', 'not', 'a', 'secret'].join('-');

export type Role = 'anon' | 'customer' | 'partner' | 'staff' | 'admin' | 'super_admin';
export const ROLES: readonly Role[] = ['anon', 'customer', 'partner', 'staff', 'admin', 'super_admin'];

const ROLE_GRANTS: Record<Exclude<Role, 'anon'>, string[]> = {
  customer: ['customer'],
  partner: ['partner_seller'],
  staff: ['sales_rep'],
  admin: ['admin'],
  super_admin: ['super_admin'],
};

export interface Account { uid: string; email: string; accessToken: string; refreshToken: string; sessionId: string }

/** In-memory Storage for auth-js (persistSession with no browser storage). */
export function memoryStorage(): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

export interface World {
  readonly sqlite: SqliteD1;
  readonly r2: MemoryR2;
  readonly env: DataPlaneEnv;
  readonly accounts: Record<Exclude<Role, 'anon'>, Account>;
  /** The customers row of the customer account and the production_partners row of the partner account. */
  readonly customerId: string;
  readonly partnerId: string;
  /** fetch of the public data plane in-process (what the browser reaches on the same origin). */
  readonly fetch: typeof fetch;
  /** fetch of server code in ops: createOpsDataFetch(env, providers) (the interceptor's seam; F7-5 decides service). */
  readonly serviceFetch: typeof fetch;
  /**
   * fetch of server code in the site (gate, tracking, sitemap): createDataFetch over createSiteDataHandler on the same
   * database and R2; `localAuth` binds AUTH_JWT_SECRET (user bearers verified in the site), otherwise user work and
   * /auth/v1 go to ops on the public plane through the OPS binding.
   */
  siteFetch(o: { localAuth: boolean }): typeof fetch;
  /** fetch of the mail Worker: createDataFetch over createServiceOnlyHandler on the same database. */
  readonly mailFetch: typeof fetch;
  /** POST /__t2/data in-process (seed, rows, rest as the service principal). */
  admin(body: Record<string, unknown>): Promise<Response>;
  /** A supabase-js client as the browser creates it, signed in as `role` (anon: no session). */
  client(role: Role, o?: { realtime?: Record<string, unknown> }): Promise<SupabaseClient>;
  /** supabase-js as server code creates it: the in-process key as apikey, through `fetchImpl` (default: ops). */
  serviceClient(fetchImpl?: typeof fetch): SupabaseClient;
  /** Rows of a table as the REST surface returns them (service principal, insertion order). */
  rows(table: string): Promise<Array<Record<string, unknown>>>;
  /** Mails the handlers sent to the Resend stub (to, subject, html) and the outbound-mail queue. */
  readonly mails: Array<{ to: string[]; subject: string; html: string; text: string }>;
  readonly outboundQueue: BatchQueue;
  /** Work handed to ctx.waitUntil (recovery mail, sign-up link mail): awaited by settle(). */
  settle(): Promise<void>;
  /** The next `n` D1 calls of the data plane fail as an unavailable database does (D1_ERROR, network lost). */
  failDb(n: number): void;
  /** Requests a rate-limit binding refused, by binding name; set `limits[name] = n` to allow n calls per key. */
  readonly limits: Record<string, number>;
  close(): void;
}

/** A D1 binding whose next calls fail while `state.fail` > 0 (the error D1 gives when it cannot be reached). */
function failableD1(d1: D1Database, state: { fail: number }): D1Database {
  const inner = new WeakMap<object, D1PreparedStatement>();
  const check = (): void => {
    if (state.fail > 0) {
      state.fail -= 1;
      throw new Error('D1_ERROR: Network connection lost.');
    }
  };
  const wrap = (st: D1PreparedStatement): D1PreparedStatement => {
    const w = {
      bind: (...values: unknown[]) => wrap(st.bind(...values)),
      all: async () => { check(); return st.all(); },
      first: async (col?: string) => { check(); return col === undefined ? st.first() : st.first(col); },
      run: async () => { check(); return st.run(); },
      raw: async (o?: { columnNames?: boolean }) => { check(); return st.raw(o as never); },
    } as unknown as D1PreparedStatement;
    inner.set(w as unknown as object, st);
    return w;
  };
  return {
    prepare: (sql: string) => wrap(d1.prepare(sql)),
    batch: async (stmts: D1PreparedStatement[]) => { check(); return d1.batch(stmts.map((s) => inner.get(s as unknown as object) ?? s)); },
    exec: (sql: string) => d1.exec(sql),
  } as unknown as D1Database;
}

/** A rate-limit binding with `limits[name]` calls per key (unlimited when unset). */
function limiter(name: string, limits: Record<string, number>): RateLimit {
  const counts = new Map<string, number>();
  return {
    async limit({ key }: { key: string }) {
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return { success: limits[name] === undefined || n <= limits[name] };
    },
  } as RateLimit;
}

/** A queue binding that records send() and sendBatch() (the outbound-mail producer sends batches). */
export interface BatchQueue { binding: Queue<unknown>; sent: unknown[] }

function batchQueue(): BatchQueue {
  const sent: unknown[] = [];
  const binding = {
    async send(body: unknown) {
      sent.push(structuredClone(body));
      return {};
    },
    async sendBatch(messages: Iterable<{ body: unknown }>) {
      for (const m of messages) sent.push(structuredClone(m.body));
      return {};
    },
    async metrics() {
      return { backlogCount: 0, backlogBytes: 0 };
    },
  } as unknown as Queue<unknown>;
  return { binding, sent };
}

/** Provider stand-ins on the global fetch: Resend (records mails) and the CAD input host; anything else fails. */
function providerFetch(mails: World['mails']): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.origin === RESEND_BASE && url.pathname === '/emails') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { to?: string[] | string; subject?: string; html?: string; text?: string };
      mails.push({ to: Array.isArray(body.to) ? body.to : [String(body.to)], subject: String(body.subject ?? ''), html: String(body.html ?? ''), text: String(body.text ?? '') });
      return new Response(JSON.stringify({ id: `resend-${mails.length}` }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.origin === FILES && url.pathname.startsWith('/cad/')) {
      try {
        return new Response(readFileSync(new URL(`../fixtures/cad/${url.pathname.slice(5)}`, import.meta.url)));
      } catch {
        return new Response('missing', { status: 404 });
      }
    }
    throw new Error(`no provider stub for ${url.origin}${url.pathname}`);
  }) as typeof fetch;
}

export async function createWorld(): Promise<World> {
  const sqlite = createSqliteDriver();
  const r2 = createMemoryR2();
  const mails: World['mails'] = [];
  const outboundQueue = batchQueue();
  vi.stubGlobal('fetch', providerFetch(mails));
  const shared = testContext();
  const dbState = { fail: 0 };
  const limits: Record<string, number> = {};
  const ctx = (): ExecutionContext => shared as unknown as ExecutionContext;
  const env = {
    ...opsEnv({ SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, RESEND_API_BASE: RESEND_BASE, OUTBOUND_MAIL: outboundQueue.binding, CAD_INPUT_HOSTS: new URL(FILES).host } as never),
    DB: failableD1(sqlite.d1, dbState),
    STORAGE_FILES: r2.binding,
    AUTH_RATE_LIMIT_IP: limiter('AUTH_RATE_LIMIT_IP', limits),
    AUTH_RATE_LIMIT_EMAIL: limiter('AUTH_RATE_LIMIT_EMAIL', limits),
    DATA_RATE_LIMIT_PUBLIC: limiter('DATA_RATE_LIMIT_PUBLIC', limits),
    AUTH_JWT_SECRET: SECRET,
    AUTH_MAIL_FROM: 'Microns Hub <info@micronshub.eu>',
    AUTH_REDIRECT_HOSTS: 'preview.microns.test',
    T2_DATA_ADMIN: '1',
  } as DataPlaneEnv;

  const publicFetch = (async (input: RequestInfo | URL, init?: RequestInit) => handleDataPlane(new Request(input as RequestInfo, init), env, ctx())) as typeof fetch;
  const providers = providerFetch(mails);
  const serviceFetch = createOpsDataFetch(env, providers);
  const siteEnv = (localAuth: boolean): SiteDataEnv => ({
    SUPABASE_URL: 'https://data.microns.internal',
    SUPABASE_ANON_KEY: PUBLIC_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
    SITE_ORIGIN: env.SITE_ORIGIN,
    DB: env.DB,
    STORAGE_FILES: r2.binding,
    ...(localAuth ? { AUTH_JWT_SECRET: SECRET } : {}),
    // the service binding to ops: the public plane of the same app (the service marking is never forwarded)
    OPS: { fetch: (input: RequestInfo | URL, init?: RequestInit) => handleDataPlane(new Request(input as RequestInfo, init), env, ctx()) },
  }) as unknown as SiteDataEnv;
  const siteEnvs = { local: siteEnv(true), remote: siteEnv(false) };
  const siteFetch = (o: { localAuth: boolean }): typeof fetch =>
    createDataFetch({ handler: createSiteDataHandler(o.localAuth ? siteEnvs.local : siteEnvs.remote), serviceKey: () => SERVICE_KEY }, providers);
  const mailFetch = createDataFetch({ handler: createServiceOnlyHandler({ driver: d1Driver(env.DB!) }), serviceKey: () => SERVICE_KEY }, providers);
  const admin = (body: Record<string, unknown>): Promise<Response> =>
    handleT2Admin(new Request('http://127.0.0.1/__t2/data', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env);

  const accounts = {} as Record<Exclude<Role, 'anon'>, Account>;
  for (const role of Object.keys(ROLE_GRANTS) as Array<Exclude<Role, 'anon'>>) {
    const email = `compat-${role.replace('_', '-')}@example.test`;
    const res = await admin({ op: 'mint', email, roles: ROLE_GRANTS[role] });
    if (!res.ok) throw new Error(`mint ${role}: ${res.status} ${await res.text()}`);
    const m = (await res.json()) as { access_token: string; refresh_token: string; user_id: string; session_id: string };
    accounts[role] = { uid: m.user_id, email, accessToken: m.access_token, refreshToken: m.refresh_token, sessionId: m.session_id };
  }
  const customerId = '0c000000-0000-4000-8000-000000000001';
  const partnerId = '0d000000-0000-4000-8000-000000000001';
  const seeded = await admin({
    op: 'seed',
    tables: {
      customers: [{ id: customerId, user_id: accounts.customer.uid, email: accounts.customer.email, company_name: 'Compat Customer Ltd', first_name: 'Cora', last_name: 'Compat', status: 'active', tenant_id: DEFAULT_TENANT_ID }],
      production_partners: [{ id: partnerId, email: accounts.partner.email, company_name: 'Compat Partner GmbH', contact_name: 'Paul Partner', active: true, tenant_id: DEFAULT_TENANT_ID }],
    },
  });
  if (!seeded.ok) throw new Error(`seed accounts: ${seeded.status} ${await seeded.text()}`);

  const world: World = {
    sqlite,
    r2,
    env,
    accounts,
    customerId,
    partnerId,
    fetch: publicFetch,
    serviceFetch,
    siteFetch,
    mailFetch,
    admin,
    async client(role, o = {}) {
      const client = createClient(BASE, PUBLIC_ANON_KEY, {
        auth: { persistSession: true, storage: memoryStorage(), autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: publicFetch },
        ...(o.realtime ? { realtime: o.realtime } : {}),
      });
      if (role !== 'anon') {
        const a = accounts[role];
        const { error } = await client.auth.setSession({ access_token: a.accessToken, refresh_token: a.refreshToken });
        if (error) throw new Error(`setSession ${role}: ${error.message}`);
      }
      return client;
    },
    serviceClient(fetchImpl = serviceFetch) {
      return createClient('https://data.microns.internal', SERVICE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        global: { fetch: fetchImpl },
      });
    },
    async rows(table) {
      const res = await admin({ op: 'rows', table });
      if (!res.ok) throw new Error(`rows ${table}: ${res.status} ${await res.text()}`);
      return (await res.json()) as Array<Record<string, unknown>>;
    },
    mails,
    outboundQueue,
    async settle() {
      while (shared.pending.length) await Promise.allSettled(shared.pending.splice(0));
    },
    failDb(n) {
      dbState.fail = n;
    },
    limits,
    close() {
      sqlite.close();
      vi.unstubAllGlobals();
    },
  };
  return world;
}

// ----- synthetic values -----

const CHECK_LISTS = new Map<string, string[]>();
let checksParsed = false;

/** `"col" IN ('a', 'b')` lists of each table's CHECK constraints in 0001_schema.sql (allowed values per column). */
function parseCheckLists(): void {
  if (checksParsed) return;
  checksParsed = true;
  const sqlite = createSqliteDriver({ migrations: true });
  try {
    for (const { name, sql } of sqlite.rows("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql IS NOT NULL") as Array<{ name: string; sql: string }>) {
      for (const m of String(sql).matchAll(/"([a-z_0-9]+)" IN \(((?:'[^']*'(?:,\s*)?)+)\)/g)) {
        const key = `${name}.${m[1]}`;
        if (CHECK_LISTS.has(key)) continue;
        CHECK_LISTS.set(key, [...m[2].matchAll(/'([^']*)'/g)].map((x) => x[1]));
      }
    }
  } finally {
    sqlite.close();
  }
}

/** The values a CHECK constraint allows for table.column, or null when no list constrains it. */
export function allowedValues(table: string, column: string): readonly string[] | null {
  parseCheckLists();
  return CHECK_LISTS.get(`${table}.${column}`) ?? null;
}

let counter = 0;

/** A synthetic JSON value of a column (the REST form), unique where that matters. */
export function syntheticValue(table: string, col: ColumnMeta): unknown {
  counter += 1;
  const allowed = col.kind === 'enum' ? col.enumValues ?? null : allowedValues(table, col.name);
  if (allowed && allowed.length) return allowed[0];
  const n = counter;
  switch (col.kind) {
    case 'uuid': return crypto.randomUUID();
    case 'int': case 'bigint': return 1;
    case 'real': return 1;
    case 'bool': return true;
    case 'timestamptz': return new Date(Date.now() - 60_000).toISOString();
    case 'date': return new Date().toISOString().slice(0, 10);
    case 'time': return '09:00:00';
    case 'json': return {};
    case 'text_array': return ['compat'];
    case 'int_array': return [1];
    case 'uuid_array': return [crypto.randomUUID()];
    default: {
      if (col.name === 'currency') return 'EUR';
      if (col.name.endsWith('email')) return `compat-${n}@example.test`;
      if (/sha256$/.test(col.name)) return 'ab'.repeat(32);
      if (col.name === 'country_code') return 'XX';
      // Lower case, digits and underscores only: satisfies the key-format CHECKs (agent names, flag keys, slugs).
      // the counter comes first, so the cut keeps values unique (unique text columns get distinct values)
      const text = `compat_${n}_${col.name}`;
      return col.maxLength !== undefined ? text.slice(0, col.maxLength) : text.slice(0, 20);
    }
  }
}

/** Table metadata (throws for a name the generated schema does not know). */
export function meta(table: string): TableMeta {
  const t = SCHEMA.tables[table];
  if (!t) throw new Error(`unknown table ${table}`);
  return t;
}

/** The decoded (REST) form of a stored value. */
export function restValue(table: string, column: string, stored: SqlValue): unknown {
  const col = meta(table).columns.find((c) => c.name === column);
  return col ? decodeValue(col, stored) : stored;
}

/** The stored form of a REST value. */
export function storedValue(table: string, column: string, value: unknown): SqlValue {
  const col = meta(table).columns.find((c) => c.name === column);
  if (!col) throw new Error(`unknown column ${table}.${column}`);
  return encodeValue(col, value);
}
