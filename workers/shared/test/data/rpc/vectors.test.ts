// Every case of supabase/tests/agent_layer/vectors/rpc.json against D1 (PHASE7_SPEC.md §4.7.2, §5.7 "RPC and
// hooks"): the steps run through the engine on the node:sqlite stand-in for D1 and through the behavioural spec
// workers/ops/test/helpers/memory-rpc.ts, with the same clock; every result and every listed table must be equal
// after the parity runner's normalisation (generated ids by position, timestamps as whole minutes from the start,
// numerics as numbers, object keys unordered). The oracle models plain `numeric`; D1 follows the live numeric(p,s)
// types (§4.3.1), so the oracle's values are rounded to the column's scale before they are compared. One deliberate
// difference: the SQL function dated an order 14 calendar days ahead, D1 counts the working days of the offer.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { roundNumeric } from '../../../src/data/codec';
import { SCHEMA } from '../../../src/data/schema.generated';
import { STANDARD_WORKING_DAYS } from '../../../src/business/quote-options';
import { addWorkingDays } from '../../../src/business/working-days';
import * as M from '../../../../ops/test/helpers/memory-rpc';
import { addTenant, addUser, attempt, makeWorld, T1, T2, type Failure, type World } from './harness';

const ROOT = new URL('../../../../../', import.meta.url);
const VECTORS = JSON.parse(readFileSync(new URL('supabase/tests/agent_layer/vectors/rpc.json', ROOT), 'utf8')) as {
  fixtures: Array<{ table: string; rows: Array<Record<string, unknown>> }>;
  cases: Array<{ name: string; tables: string[]; steps: Step[] }>;
};
const MIGRATION = readFileSync(new URL('supabase/migrations/20261005_agent_layer.sql', ROOT), 'utf8');

interface Step {
  rpc?: string;
  args?: Record<string, unknown>;
  unordered?: boolean;
  insert?: { table: string; rows: Array<Record<string, unknown>> };
  update?: {
    table: string; where: Record<string, unknown>; set?: Record<string, unknown>; compare?: boolean;
    set_from?: Record<string, { table: string; where: Record<string, unknown>; column: string }>;
  };
}

// ---- the parity runner's normalisation (supabase/tests/agent_layer/test.mjs) ----

const UUID_G = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const KNOWN_IDS = new Set([...JSON.stringify(VECTORS).matchAll(UUID_G)].map((m) => m[0]).concat([T1, T2]));

function resolveValue(v: unknown, now: Date): unknown {
  if (Array.isArray(v)) return v.map((x) => resolveValue(x, now));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveValue(x, now)]));
  if (v === '$T1') return T1;
  if (v === '$T2') return T2;
  const m = typeof v === 'string' ? /^\$now([+-])(\d+)(mo|m|h|d)$/.exec(v) : null;
  if (!m) return v;
  const n = Number(m[2]) * (m[1] === '-' ? -1 : 1);
  const d = new Date(now.getTime());
  if (m[3] === 'mo') {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + n);
    d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  } else {
    d.setTime(d.getTime() + n * { m: 60_000, h: 3_600_000, d: 86_400_000 }[m[3] as 'm' | 'h' | 'd']);
  }
  return d.toISOString();
}

function normalise(v: unknown, t0: number, ids: Map<string, string> | null): unknown {
  if (Array.isArray(v)) return v.map((x) => normalise(x, t0, ids));
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, normalise(o[k], t0, ids)]));
  }
  if (typeof v !== 'string') return v;
  if (/^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d(:?\d\d)?)?)?$/.test(v) && !Number.isNaN(Date.parse(v))) {
    return `@${Math.floor((Date.parse(v.length === 10 ? `${v}T00:00:00Z` : v) - t0) / 60_000)}`;
  }
  if (/^-?\d+(\.\d+)?$/.test(v) && v.length <= 30) return Number(v);
  return v.replace(UUID_G, (id) => {
    if (KNOWN_IDS.has(id)) return id;
    if (ids === null) return '<id>';
    if (!ids.has(id)) ids.set(id, `<id${ids.size + 1}>`);
    return ids.get(id) as string;
  });
}

const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]])) : x));

/** D1 table of a vector table name. */
const d1Table = (t: string): string => (t === 'auth.users' ? 'auth_users' : t);

/** The oracle's row as D1 stores it: keys D1 has, numerics rounded to the column's scale. */
function asD1(table: string, row: Record<string, unknown>): Record<string, unknown> {
  const meta = SCHEMA.tables[d1Table(table)];
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    const col = meta?.columns.find((c) => c.name === k);
    if (meta && !col) continue;
    out[k] = col && col.kind === 'real' && col.scale !== undefined && typeof v === 'number' ? roundNumeric(col, v) : v;
  }
  if (table === 'orders' && typeof out.delivery_date === 'string') out.delivery_date = `${addWorkingDays(new Date(out.start_date as string), STANDARD_WORKING_DAYS)}T12:00:00.000Z`;
  return out;
}

interface Outcome { results: unknown[]; tables: Record<string, string[]> }

function isFailure(x: unknown): x is Failure {
  return x !== null && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 1 && 'error' in x;
}

function memoryFailure(e: unknown): Failure {
  const x = e as { code?: unknown; message?: unknown };
  return { error: { code: typeof x.code === 'string' ? x.code : null, message: String(x.message) } };
}

describe('agent-layer RPC vectors (vectors/rpc.json) against D1', () => {
  const t0 = Date.parse('2026-12-06T10:00:00.000Z');
  const d1: Record<string, Outcome> = {};
  const mem: Record<string, Outcome> = {};

  beforeAll(async () => {
    const w: World = makeWorld({ start: new Date(t0) });
    const tables: M.MemoryTableSet = {};
    // 100 ms per step keeps the whole run inside one minute, as the parity runner's real-time run is: timestamps are
    // compared as whole minutes, so `updated_at` of tables only D1 maintains (H-upd covers every table with the
    // column, D7-8; tested on its own in hooks.test.ts) compares equal to the oracle's insert time.
    const step = (): Date => w.tick(100);

    // The state the agent-layer migration leaves: the 13 flags pending the KV import, revisions 1…13.
    w.exec('DELETE FROM "feature_flags"; UPDATE "_sequences" SET "value" = 0 WHERE "name" = \'feature_flags_rev\';');
    for (const row of M.seededFlagsFromMigration(MIGRATION)) {
      const now = step();
      await w.insert('feature_flags', row);
      M.insertRow(tables, 'feature_flags', row, now);
    }
    addTenant(w, T2, 'second');
    for (const f of VECTORS.fixtures) {
      for (const raw of f.rows) {
        const now = step();
        const row = resolveValue(raw, now) as Record<string, unknown>;
        M.insertRow(tables, f.table, row, now);
        if (f.table === 'auth.users') addUser(w, row.id as string, row.email as string);
        else await w.insert(f.table, row);
      }
    }

    for (const c of VECTORS.cases) {
      const idsD1 = new Map<string, string>();
      const idsMem = new Map<string, string>();
      const resD1: unknown[] = [];
      const resMem: unknown[] = [];
      for (const s of c.steps) {
        const now = step();
        if (s.insert) {
          for (const raw of s.insert.rows) {
            const row = resolveValue(raw, now) as Record<string, unknown>;
            await w.insert(s.insert.table, row);
            M.insertRow(tables, s.insert.table, row, now);
          }
          continue;
        }
        if (s.update) {
          const u = s.update;
          const set = resolveValue(u.set ?? {}, now) as Record<string, unknown>;
          const patchD1 = { ...set };
          const patchMem = { ...set };
          for (const [col, f] of Object.entries(u.set_from ?? {})) {
            const src = M.rowsOf(tables, f.table).find((r) => Object.entries(f.where).every(([k, v]) => r[k] === v));
            patchMem[col] = src ? src[f.column] : null;
            const wh = Object.keys(f.where);
            const found = w.rows(d1Table(f.table), wh.map((k) => `"${k}" = ?`).join(' AND '), ...wh.map((k) => f.where[k] as string));
            patchD1[col] = found[0] ? found[0][f.column] : null;
          }
          const a = await attempt(async () => {
            await w.update(u.table, patchD1, u.where);
            return 'ok';
          });
          let b: unknown = 'ok';
          try {
            M.atomically(tables, () => {
              M.rowsOf(tables, u.table).forEach((r, i) => {
                if (Object.entries(u.where).every(([k, v]) => r[k] === v)) M.updateRow(tables, u.table, i, patchMem, now);
              });
            });
          } catch (e) {
            b = memoryFailure(e);
          }
          if (u.compare) {
            resD1.push({ update: u.table, result: a });
            resMem.push({ update: u.table, result: b });
          }
          continue;
        }
        const name = s.rpc as string;
        const args = resolveValue(s.args ?? {}, now) as Record<string, unknown>;
        const sortRows = (r: unknown): unknown => (s.unordered && Array.isArray(r)
          ? [...r].sort((x, y) => (canon(normalise(x, t0, null)) < canon(normalise(y, t0, null)) ? -1 : 1)) : r);
        const a = await attempt(() => w.rpc(name, args));
        resD1.push({ rpc: name, result: isFailure(a) ? a : normalise(sortRows(a), t0, idsD1) });
        let b: unknown;
        try {
          b = normalise(sortRows(JSON.parse(JSON.stringify(M.callRpc(tables, name, args, now) ?? null))), t0, idsMem);
        } catch (e) {
          b = memoryFailure(e);
        }
        resMem.push({ rpc: name, result: b });
      }
      const tD1: Record<string, string[]> = {};
      const tMem: Record<string, string[]> = {};
      for (const t of c.tables) {
        // Compared on the columns the oracle models; a column one oracle row lacks compares as null on both sides.
        const memRows = M.rowsOf(tables, t).map((r) => asD1(t, JSON.parse(JSON.stringify(r)) as Record<string, unknown>));
        const keys = [...new Set(memRows.flatMap((r) => Object.keys(r)))];
        const project = (r: Record<string, unknown>): string => canon(normalise(Object.fromEntries(keys.map((k) => [k, r[k] ?? null])), t0, null));
        tMem[t] = memRows.map(project).sort();
        tD1[t] = w.rows(d1Table(t)).map(project).sort();
      }
      d1[c.name] = { results: resD1, tables: tD1 };
      mem[c.name] = { results: resMem, tables: tMem };
    }
  });

  it('holds every case of the vector file', () => {
    expect(VECTORS.cases.length).toBe(14);
  });

  for (const c of VECTORS.cases) {
    it(c.name, () => {
      const a = d1[c.name];
      const b = mem[c.name];
      expect(a.results.map((x) => JSON.parse(canon(x)))).toEqual(b.results.map((x) => JSON.parse(canon(x))));
      for (const t of c.tables) expect(a.tables[t], `table ${t}`).toEqual(b.tables[t]);
    });
  }
});
