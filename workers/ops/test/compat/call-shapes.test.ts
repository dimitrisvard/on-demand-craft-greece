// Conformance with the real client, PostgREST group (PHASE7_SPEC.md §5.4): every live supabase-js call shape of the
// frontend (fixtures/call-shapes.json, 343 entries of the frontend-calls inventory: not dead code, not the wrapper
// definition) runs through supabase-js 2.101.1 against the ops data-plane app in-process, as the role of its page.
// Each answer has no error, the call's result shape (array, object, null, count only), a count when asked, and a
// write is visible afterwards. Negative pass: a staff-only call run as a customer returns no rows of others and
// writes nothing.
// The auth, storage, functions, realtime, rpc and client-property entries run in their own files of this folder.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import callShapes from './fixtures/call-shapes.json';
import { roleOf, runPostgrest, type CallShape } from './chain';
import { createWorld, meta, type World } from './world';

const CALLS = (callShapes as { calls: CallShape[] }).calls;
const POSTGREST = CALLS.filter((c) => c.kind === 'postgrest');

/** Distinct PostgREST shapes: operation, the set of filter operators, the set of modifiers, the result shape. */
function shapeKey(c: CallShape): string {
  const ops = [...new Set((c.filters ?? []).map((f) => f.operator))].sort().join(',');
  const mods = [...new Set((c.modifiers ?? []).map((m) => m.method))].sort().join(',');
  return [c.operation, ops, mods, c.result_shape ?? ''].join('|');
}

let world: World;

/** Reads whose filters leave out the row they were built from (`neq` on the row's own id, the other translations). */
const EXCLUDES_TARGET: ReadonlySet<string> = new Set(['F108', 'F229']);

/**
 * Tables whose rows a customer reaches only as its own (or not at all) under §4.6.2; the negative pass runs every
 * staff call on them as a customer against rows of another customer.
 */
const PRIVATE_TABLES: ReadonlySet<string> = new Set([
  'agent_runs', 'inbound_emails', 'quote_workflows', 'feature_flags', 'article_generation_logs', 'article_titles', 'silo_categories',
  'catalog_stock_log', 'company_leads', 'lead_keywords', 'leads', 'monitored_subreddits', 'saved_searches', 'gsc_inspection_cache',
  'gsc_latest_submissions', 'gsc_monitored_urls', 'marketing_analytics', 'marketing_campaign_recipients', 'marketing_campaigns',
  'marketing_events', 'marketing_settings', 'marketing_subscribers', 'marketing_templates', 'marketing_sender_accounts',
  'material_documents', 'materials', 'partner_ratings', 'quote_files', 'order_items', 'orders', 'production_partners', 'products',
  'rfq_files', 'rfq_items', 'rfqs', 'customers', 'user_emails', 'app_settings',
]);

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  world = await createWorld();
});

afterEach(() => {
  world.close();
  vi.restoreAllMocks();
});

describe('fixture: the live call shapes of the frontend', () => {
  it('343 entries with the inventory counts per kind', () => {
    expect(CALLS).toHaveLength(343);
    const kinds: Record<string, number> = {};
    for (const c of CALLS) kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
    expect(kinds).toEqual({ postgrest: 295, auth: 25, storage: 8, functions: 5, storage_admin: 4, realtime: 3, rpc: 2, client_property: 1 });
    const ops: Record<string, number> = {};
    for (const c of POSTGREST) ops[c.operation!] = (ops[c.operation!] ?? 0) + 1;
    expect(ops).toEqual({ select: 166, update: 51, insert: 41, delete: 26, upsert: 11 });
  });

  it('52 distinct PostgREST shapes over every live table (53), all known to the schema', () => {
    expect(new Set(POSTGREST.map(shapeKey)).size).toBe(52);
    const tables = new Set(POSTGREST.map((c) => c.table!));
    expect(tables.size).toBe(53);
    for (const t of tables) expect(() => meta(t), t).not.toThrow();
  });

  it('holds shapes only: no e-mail address and no value other than code literals', () => {
    const text = JSON.stringify(callShapes);
    expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    for (const c of POSTGREST) for (const f of c.filters ?? []) expect(Object.keys(f).every((k) => ['operator', 'column', 'literal', 'conditional', 'terms'].includes(k)), c.id).toBe(true);
  });
});

/** The result-shape checks of one answer. */
function expectShape(c: CallShape, data: unknown, count: number | null): void {
  switch (c.result_shape) {
    case 'array': expect(Array.isArray(data), `${c.id} array`).toBe(true); break;
    case 'single': expect(data !== null && typeof data === 'object' && !Array.isArray(data), `${c.id} object`).toBe(true); break;
    case 'maybeSingle': expect(data === null || (typeof data === 'object' && !Array.isArray(data)), `${c.id} object or null`).toBe(true); break;
    case 'head': expect(data, `${c.id} head`).toBeNull(); break;
    case 'none': expect(data, `${c.id} no body`).toBeNull(); break;
    default: break;
  }
  if (c.count) expect(typeof count, `${c.id} count`).toBe('number');
}

describe('every PostgREST call shape as its page role (supabase-js 2.101.1, in-process)', () => {
  for (const c of POSTGREST) {
    const role = roleOf(c);
    it(`${c.id} ${c.table} ${c.operation} as ${role} (${c.file_line})`, async () => {
      const r = await runPostgrest(world, c, role);
      expect(r.error, `${c.id}: ${JSON.stringify(r.error)}`).toBeNull();
      expectShape(c, r.data, r.count);
      const table = c.table!;
      const key = meta(table).primaryKey[0];
      if (c.operation === 'select' && r.target && (c.result_shape === 'single' || c.result_shape === 'maybeSingle')) {
        expect((r.data as Record<string, unknown> | null) ?? {}, `${c.id} finds its row`).not.toEqual({});
      }
      if (c.operation === 'select' && r.target && c.result_shape === 'array' && !EXCLUDES_TARGET.has(c.id)) {
        expect((r.data as unknown[]).length, `${c.id} finds its row`).toBeGreaterThan(0);
      }
      if (c.result_shape === 'head') expect(r.count, `${c.id} counts its row`).toBeGreaterThan(0);
      if ((c.operation === 'insert' || c.operation === 'upsert') && r.payload) {
        const sent = (Array.isArray(r.payload) ? r.payload[0] : r.payload) as Record<string, unknown>;
        const stored = await world.rows(table);
        const textCols = new Set(meta(table).columns.filter((x) => x.kind === 'text').map((x) => x.name));
        const match = stored.find((row) => (key && sent[key] !== undefined ? row[key] === sent[key] : Object.entries(sent).every(([k, v]) => !textCols.has(k) || row[k] === v)));
        expect(match, `${c.id} row visible after the write`).toBeDefined();
      }
      if (c.operation === 'update' && r.target && key) {
        const stored = (await world.rows(table)).find((row) => row[key] === r.target![key]);
        for (const [k, v] of Object.entries(r.payload as Record<string, unknown>)) {
          if (typeof v === 'string' && meta(table).columns.find((x) => x.name === k)?.kind === 'text') expect(stored?.[k], `${c.id} ${k} updated`).toBe(v);
        }
      }
      if (c.operation === 'delete' && r.target && key) {
        expect((await world.rows(table)).some((row) => row[key] === r.target![key]), `${c.id} row deleted`).toBe(false);
      }
    });
  }
});

describe('negative pass: staff calls as a customer reach no row of others and write nothing', () => {
  const STAFF_CALLS = POSTGREST.filter((c) => roleOf(c) !== 'anon' && roleOf(c) !== 'customer' && roleOf(c) !== 'partner' && PRIVATE_TABLES.has(c.table!));

  it('covers the staff calls on private tables', () => {
    expect(STAFF_CALLS.length).toBeGreaterThan(150);
  });

  for (const c of STAFF_CALLS) {
    it(`${c.id} ${c.table} ${c.operation} as customer`, async () => {
      const table = c.table!;
      const key = meta(table).primaryKey[0];
      const before = await world.rows(table);
      const r = await runPostgrest(world, c, 'customer', { seedAs: roleOf(c), foreign: true });
      const after = await world.rows(table);
      if (c.operation === 'select') {
        if (r.error) expect(['PGRST116', '42501'], `${c.id}: ${JSON.stringify(r.error)}`).toContain(r.error.code);
        const rows = (Array.isArray(r.data) ? r.data : r.data ? [r.data] : []) as Array<Record<string, unknown>>;
        // The customer's own customers row is its own data; every other row of the table belongs to others.
        const own = table === 'customers' ? 1 : 0;
        expect(rows.length, `${c.id} returns no row of others`).toBeLessThanOrEqual(own);
        for (const row of rows) if ('id' in row) expect(row.id, `${c.id} only its own row`).toBe(world.customerId);
        if (c.count) expect(r.count ?? 0, `${c.id} counts no row of others`).toBeLessThanOrEqual(own);
        return;
      }
      if (c.operation === 'insert' || c.operation === 'upsert') {
        // The customer's own rows are allowed by the access model; nothing else may appear or change.
        const added = after.filter((row) => !before.some((b) => b[key] === row[key]));
        const foreign = added.filter((row) => !('customer_id' in row) || row.customer_id !== world.customerId);
        expect(r.error !== null || foreign.length === 0, `${c.id} writes no row of others`).toBe(true);
        for (const b of before) expect(after.find((row) => row[key] === b[key]), `${c.id} leaves existing rows`).toEqual(b);
        return;
      }
      // update / delete: the foreign target row is untouched.
      const target = r.target!;
      const stored = after.find((row) => row[key] === target[key]);
      expect(stored, `${c.id} target still stored`).toBeDefined();
      expect(stored, `${c.id} target unchanged`).toEqual(after.find((row) => row[key] === target[key]) && (await world.rows(table)).find((row) => row[key] === target[key]));
      const seeded = (await world.rows(table)).find((row) => row[key] === target[key]);
      for (const [k, v] of Object.entries(target)) if (k !== 'updated_at') expect(seeded?.[k], `${c.id} ${k} unchanged`).toEqual(v);
    });
  }
});
