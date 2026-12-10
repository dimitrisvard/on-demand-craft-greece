// Every case of supabase/tests/agent_layer/vectors/flags-sync.json against D1 (PHASE7_SPEC.md §4.7.2, §5.7): the
// reference tick of supabase/tests/agent_layer/flags-sync.mjs runs unchanged; its four SQL calls are answered by the
// D1 ports of the feature_flags functions through the engine, and the scenario's edits and inserts go through the
// engine's write path (hook H-flags), as the ops Db port issues them. Starts from the state the agent-layer migration
// leaves: the 13 flags pending the KV import, revisions 1…13.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as M from '../../../../ops/test/helpers/memory-rpc';
import { addTenant, makeWorld, T1, type World } from './harness';

const ROOT = new URL('../../../../../', import.meta.url);
const RAW = JSON.parse(readFileSync(new URL('supabase/tests/agent_layer/vectors/flags-sync.json', ROOT), 'utf8')) as Vectors;
const MIGRATION = readFileSync(new URL('supabase/migrations/20261005_agent_layer.sql', ROOT), 'utf8');
const REFERENCE = new URL('supabase/tests/agent_layer/flags-sync.mjs', ROOT).href;

interface KvExpect { enabled: boolean; value: Record<string, unknown>; mode?: string }
interface SeedCase { name: string; key: string; tenant?: string; kv: string | null; result: 'imported' | 'absent' | 'invalid'; row: { enabled: boolean; value: unknown }; kv_after?: KvExpect | null }
interface ScenarioStep {
  op: 'tick' | 'edit' | 'insert' | 'race' | 'kv_fail_next';
  name?: string; key?: string; tenant?: string; set?: Record<string, unknown>; first?: Record<string, unknown>;
  then?: Record<string, unknown>; expect_mark?: boolean; newer_first?: boolean;
  expect?: { imported?: string[]; absent_count?: number; invalid?: string[]; written?: string[]; stale?: string[]; failed?: string[]; kv?: Record<string, KvExpect | null> };
}
interface Vectors {
  admin_user: string; other_tenant: string; seed_cases: SeedCase[];
  seed_rows: Array<{ key: string; tenant: string; value: Record<string, unknown> }>;
  scenario: { kv: Record<string, string>; steps: ScenarioStep[] };
}
type Summary = Record<'imported' | 'absent' | 'invalid' | 'written' | 'stale' | 'failed' | 'seed_failed', string[]>;
interface FakeKvLike { map: Map<string, string>; failNext: Set<string>; put(key: string, value: string): Promise<void> }
interface Reference {
  flagsSyncTick(sql: (text: string, params?: unknown[]) => Promise<Array<Record<string, unknown>>>, kv: FakeKvLike): Promise<Summary>;
  FakeKV: new (initial?: Record<string, string>) => FakeKvLike;
}

const sub = (s: string): string => s.replaceAll('$admin', RAW.admin_user).replaceAll('$other_tenant', RAW.other_tenant)
  .replace(/\$x(\d+)/g, (_m, n: string) => 'x'.repeat(Number(n)));
function subAll<T>(o: T): T {
  if (typeof o === 'string') return sub(o) as T;
  if (Array.isArray(o)) return o.map(subAll) as T;
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).map(([k, v]) => [sub(k), subAll(v)])) as T;
  return o;
}
const VECTORS: Vectors = subAll(RAW);
const kvKeyOf = (key: string, tenant?: string): string => (tenant && tenant !== T1 ? `t:${tenant}:${key}` : key);

/** A world in the migration's flag state, with the admin account and the other tenant present. */
async function flagWorld(): Promise<World> {
  const w = makeWorld({ start: new Date('2026-10-05T07:01:00.000Z') });
  w.exec('DELETE FROM "feature_flags"; UPDATE "_sequences" SET "value" = 0 WHERE "name" = \'feature_flags_rev\';');
  for (const row of M.seededFlagsFromMigration(MIGRATION)) await w.insert('feature_flags', row);
  addTenant(w, VECTORS.other_tenant, 'second');
  w.db.db.prepare('INSERT INTO "auth_users" ("id", "email", "encrypted_password") VALUES (?, ?, ?)').run(VECTORS.admin_user, 'admin@example.test', 'not-a-password-hash');
  return w;
}

/** The four SQL calls of the reference tick, answered by the D1 ports. */
function sqlOf(w: World): (text: string, params?: unknown[]) => Promise<Array<Record<string, unknown>>> {
  return async (text, params = []) => {
    if (/from public\.feature_flags where kv_seed_pending order by key/.test(text)) {
      const rows = w.rows('feature_flags', '"kv_seed_pending" = 1').sort((a, b) => (String(a.key) < String(b.key) ? -1 : 1));
      return Promise.all(rows.map(async (r) => ({
        key: r.key, tenant_id: r.tenant_id, kv_key: await w.rpc('feature_flags_kv_key', { p_key: r.key, p_tenant_id: r.tenant_id }),
      })));
    }
    if (/feature_flags_seed_from_kv\(\$1, \$2, \$3::jsonb\)/.test(text)) {
      const arg = params[2] as string | null;
      return [{ result: await w.rpc('feature_flags_seed_from_kv', { p_key: params[0], p_tenant_id: params[1], p_kv: arg === null ? null : JSON.parse(arg) }) }];
    }
    if (/feature_flags_sync_batch\(\)/.test(text)) return (await w.rpc('feature_flags_sync_batch', {})) as Array<Record<string, unknown>>;
    if (/feature_flags_mark_synced\(\$1, \$2, \$3\)/.test(text)) {
      return [{ ok: await w.rpc('feature_flags_mark_synced', { p_key: params[0], p_tenant_id: params[1], p_rev: params[2] }) }];
    }
    throw new Error(`unexpected SQL in the reference tick: ${text}`);
  };
}

/** KV text against an expectation (null = absent); null when it matches (as workers/ops/test/flags/vectors.ts). */
function kvMismatch(raw: string | undefined, exp: KvExpect | null): string | null {
  if (exp === null) return raw === undefined ? null : `expected absent, got ${raw}`;
  if (raw === undefined) return 'expected a record, key absent';
  const rec = JSON.parse(raw) as Record<string, unknown>;
  if (rec.enabled !== exp.enabled) return `enabled ${String(rec.enabled)}`;
  if (JSON.stringify(M.jsonbOrder(rec.value)) !== JSON.stringify(M.jsonbOrder(exp.value))) return `value ${JSON.stringify(rec.value)}`;
  if (('mode' in exp) !== ('mode' in rec) || rec.mode !== exp.mode) return `mode ${String(rec.mode)}`;
  if (typeof rec.rev !== 'number' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(String(rec.updated_at))) return `rev/updated_at ${raw}`;
  return null;
}

describe('flags-sync vectors (vectors/flags-sync.json) against D1', () => {
  it('seed rules: valid records are imported, absent keys marked in sync without a write, malformed keys stay pending', async () => {
    const ref = (await import(/* @vite-ignore */ REFERENCE)) as Reference;
    const w = await flagWorld();
    for (const r of VECTORS.seed_rows) await w.insert('feature_flags', { key: r.key, tenant_id: r.tenant, value: r.value, kv_seed_pending: true });
    const kv = new ref.FakeKV(Object.fromEntries(VECTORS.seed_cases.filter((c) => c.kv !== null).map((c) => [kvKeyOf(c.key, c.tenant), c.kv as string])));
    w.tick(60_000);
    const t = await ref.flagsSyncTick(sqlOf(w), kv);
    expect(t.seed_failed, 'no seed import call fails').toEqual([]);
    for (const c of VECTORS.seed_cases) {
      const kvKey = kvKeyOf(c.key, c.tenant);
      expect({ imported: t.imported, absent: t.absent, invalid: t.invalid }[c.result], `${c.name}: ${c.result}`).toContain(kvKey);
      const row = w.rows('feature_flags', '"key" = ? AND "tenant_id" = ?', c.key, c.tenant ?? T1)[0];
      expect({ enabled: row.enabled, value: row.value }, `${c.name}: row`).toEqual(c.row);
      expect(row.kv_seed_pending, `${c.name}: pending only when invalid`).toBe(c.result === 'invalid');
      if (c.kv_after !== undefined) expect(kvMismatch(kv.map.get(kvKey), c.kv_after), `${c.name}: KV`).toBeNull();
      else expect(kv.map.get(kvKey), `${c.name}: KV left as it was`).toBe(c.kv);
    }
  });

  it('scenario: ticks, edits, a batch/mark race, a failed put, another tenant', async () => {
    const ref = (await import(/* @vite-ignore */ REFERENCE)) as Reference;
    const w = await flagWorld();
    const kv = new ref.FakeKV(VECTORS.scenario.kv);
    for (const [i, s] of VECTORS.scenario.steps.entries()) {
      const label = `step ${i + 1} ${s.op}${s.name ? ` (${s.name})` : ''}`;
      const where = (key: string, tenant?: string): Record<string, unknown> => ({ key, tenant_id: tenant ?? T1 });
      w.tick(1000);
      if (s.op === 'edit') {
        expect(await w.update('feature_flags', s.set ?? {}, where(s.key as string, s.tenant)), label).toHaveLength(1);
      } else if (s.op === 'insert') {
        await w.insert('feature_flags', { key: s.key, tenant_id: s.tenant ?? T1, ...s.set });
      } else if (s.op === 'kv_fail_next') {
        kv.failNext.add(s.key as string);
      } else if (s.op === 'race') {
        type BatchRow = { flag_key: string; flag_tenant_id: string; kv_key: string; kv_value: unknown; rev: number };
        const batchRow = async (): Promise<BatchRow | undefined> =>
          ((await w.rpc('feature_flags_sync_batch', {})) as BatchRow[]).find((r) => r.flag_key === s.key && r.flag_tenant_id === T1);
        await w.update('feature_flags', s.first ?? {}, where(s.key as string));
        const stale = await batchRow();
        expect(stale, `${label}: row in the batch`).toBeDefined();
        w.tick(1000);
        await w.update('feature_flags', s.then ?? {}, where(s.key as string));
        if (s.newer_first) {
          const newer = await batchRow();
          expect(newer && newer.rev > stale!.rev, `${label}: newer rev in the batch`).toBe(true);
          await kv.put(newer!.kv_key, JSON.stringify(newer!.kv_value));
          expect(await w.rpc('feature_flags_mark_synced', { p_key: newer!.flag_key, p_tenant_id: newer!.flag_tenant_id, p_rev: newer!.rev }), `${label}: newer marked`).toBe(true);
        }
        await kv.put(stale!.kv_key, JSON.stringify(stale!.kv_value));
        const marked = await w.rpc('feature_flags_mark_synced', { p_key: stale!.flag_key, p_tenant_id: stale!.flag_tenant_id, p_rev: stale!.rev });
        expect(marked, `${label}: mark_synced`).toBe(s.expect_mark);
      } else {
        w.tick(60_000);
        const r = await ref.flagsSyncTick(sqlOf(w), kv);
        const e = s.expect ?? {};
        for (const k of ['imported', 'invalid', 'written', 'stale', 'failed'] as const) {
          if (e[k]) expect([...r[k]].sort(), `${label}: ${k}`).toEqual([...e[k]].sort());
        }
        if (e.absent_count !== undefined) expect(r.absent, `${label}: absent count`).toHaveLength(e.absent_count);
        for (const [key, exp] of Object.entries(e.kv ?? {})) expect(kvMismatch(kv.map.get(key), exp), `${label}: KV ${key}`).toBeNull();
      }
    }
  });
});
