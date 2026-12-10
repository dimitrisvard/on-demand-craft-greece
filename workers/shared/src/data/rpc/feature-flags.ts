// The feature_flags functions of the agent layer (PHASE7_SPEC.md §4.7.2; service only): the KV key and record of a
// flag, the rows whose revision is not in KV yet, the mark after a KV put, and the one-time import from KV.
// Behavioural spec: the agent-layer functions and workers/ops/test/helpers/memory-rpc.ts (vectors/rpc.json and
// vectors/flags-sync.json). Writes follow H-flags (hooks.ts): a change of enabled or value takes a new revision in the
// same batch; sync bookkeeping (kv_*) keeps rev and updated_at. The sync batch and the mark first raise the revision
// counter to every stored revision (flagCounterCatchUpStatement, same batch), so a revision that is read for KV or
// marked synced is never above the counter and a later "counter + 1" writer (the kill-switch SQL) always moves the row
// to a revision the mirror has not seen.

import { DEFAULT_TENANT_ID } from '../constants';
import { FLAG_REV_CURRENT, flagCounterCatchUpStatement, nextFlagRevStatement } from '../hooks';
import type { RpcSpec } from './registry';
import {
  bigintArg,
  boolArg,
  decodeRow,
  isObject,
  isoMillis,
  jsonEqual,
  jsonbOrder,
  jsonText,
  nowText,
  runBatch,
  runOne,
  textArg,
  timestampArg,
  utf8Length,
  uuidArg,
} from './util';
import type { SqlStatement } from '../types';

const FLAG_MODES = ['shadow', 'assist', 'auto'];
/** feature_flags_value_check: the stored value is at most 8 KiB. */
const MAX_VALUE_BYTES = 8192;

/** feature_flags_kv_key(): the flag key for the default tenant, 't:<tenant_id>:<key>' for any other tenant. */
export function flagKvKey(key: string | null, tenantId: string | null): string | null {
  if (key === null || tenantId === null) return null;
  return tenantId === DEFAULT_TENANT_ID ? key : `t:${tenantId}:${key}`;
}

/**
 * feature_flags_kv_value(): {enabled, value, updated_at (milliseconds, Z), rev} plus mode when value has one; keys in
 * jsonb order, as the function returns them.
 */
export function flagKvValue(enabled: boolean | null, value: unknown, updatedAt: string | null, rev: number | null): Record<string, unknown> {
  const out: Record<string, unknown> = {
    enabled,
    value: value === undefined ? null : value,
    updated_at: updatedAt === null ? null : isoMillis(updatedAt),
    rev,
  };
  if (isObject(value) && 'mode' in value) out.mode = value.mode;
  return jsonbOrder(out);
}

export const featureFlagsKvKey: RpcSpec = {
  name: 'feature_flags_kv_key',
  args: { p_key: { kind: 'text', required: true }, p_tenant_id: { kind: 'uuid', required: true } },
  result: 'scalar',
  callers: [],
  async run(args) {
    return flagKvKey(textArg(args.p_key), uuidArg(args.p_tenant_id));
  },
};

export const featureFlagsKvValue: RpcSpec = {
  name: 'feature_flags_kv_value',
  args: {
    p_enabled: { kind: 'bool', required: true },
    p_value: { kind: 'json', required: true },
    p_updated_at: { kind: 'timestamptz', required: true },
    p_rev: { kind: 'bigint', required: true },
  },
  result: 'json',
  callers: [],
  async run(args) {
    return flagKvValue(boolArg(args.p_enabled), args.p_value ?? null, timestampArg(args.p_updated_at), bigintArg(args.p_rev));
  },
};

/** Rows whose current revision is not in KV yet (rows waiting for the seed import are left out), by tenant and key. */
export const featureFlagsSyncBatch: RpcSpec = {
  name: 'feature_flags_sync_batch',
  args: {},
  result: 'rows',
  callers: [],
  async run(_args, rc) {
    const [, r] = await runBatch(rc.driver, [flagCounterCatchUpStatement(), {
      sql: 'SELECT "key", "tenant_id", "enabled", "value", "updated_at", "rev" FROM "feature_flags" '
        + 'WHERE "kv_seed_pending" = 0 AND "kv_synced_rev" IS NOT "rev" ORDER BY "tenant_id", "key"',
      params: [],
    }]);
    return r.rows.map((raw) => {
      const row = decodeRow(rc.engine.schema, 'feature_flags', raw);
      const rev = Number(row.rev);
      return {
        flag_key: row.key,
        flag_tenant_id: row.tenant_id,
        kv_key: flagKvKey(row.key as string, row.tenant_id as string),
        kv_value: flagKvValue(row.enabled as boolean, row.value, row.updated_at as string, rev),
        rev,
      };
    });
  },
};

/**
 * Called after a successful KV put of revision p_rev: true and kv_synced_rev = p_rev while the row still has that
 * revision; false when the row moved on, and then kv_synced_rev = NULL so the next batch writes the current revision
 * (puts of one key land in any order).
 */
export const featureFlagsMarkSynced: RpcSpec = {
  name: 'feature_flags_mark_synced',
  args: {
    p_key: { kind: 'text', required: true },
    p_tenant_id: { kind: 'uuid', required: true },
    p_rev: { kind: 'bigint', required: true },
  },
  result: 'scalar',
  callers: [],
  async run(args, rc) {
    const key = textArg(args.p_key);
    const tenant = uuidArg(args.p_tenant_id);
    const rev = bigintArg(args.p_rev);
    if (rev === null) return false;
    const [, r] = await runBatch(rc.driver, [flagCounterCatchUpStatement(), {
      sql: 'UPDATE "feature_flags" SET "kv_synced_rev" = CASE WHEN "rev" = ? THEN ? END, '
        + '"kv_synced_at" = CASE WHEN "rev" = ? THEN ? ELSE "kv_synced_at" END '
        + 'WHERE "key" = ? AND "tenant_id" = ? AND "rev" >= ? RETURNING "rev" = ? AS "synced"',
      params: [rev, rev, rev, nowText(rc.now), key, tenant, rev, rev],
    }]);
    return r.rows.some((row) => row.synced === 1);
  },
};

/** A flag record as KV held it during Phases 1-3 (see the 'invalid' rule of feature_flags_seed_from_kv). */
function isFlagRecord(kv: unknown): kv is Record<string, unknown> {
  if (!isObject(kv) || typeof kv.enabled !== 'boolean') return false;
  if ('value' in kv && !isObject(kv.value)) return false;
  if ('mode' in kv && !FLAG_MODES.includes(kv.mode as string)) return false;
  if (isObject(kv.value) && 'mode' in kv.value && !FLAG_MODES.includes(kv.value.mode as string)) return false;
  return true;
}

/**
 * One-time seed of a pending row from the value set by hand in KV (p_kv = parsed KV value, NULL when the key is
 * absent): 'imported' (enabled and value copied, KV wins key by key), 'absent' (marked in sync without a KV write),
 * 'invalid' (not a flag record, or a record the table refuses; the row stays pending), 'not_pending'.
 */
export const featureFlagsSeedFromKv: RpcSpec = {
  name: 'feature_flags_seed_from_kv',
  args: {
    p_key: { kind: 'text', required: true },
    p_tenant_id: { kind: 'uuid', required: true },
    p_kv: { kind: 'json', required: true },
  },
  result: 'scalar',
  callers: [],
  async run(args, rc) {
    const key = textArg(args.p_key);
    const tenant = uuidArg(args.p_tenant_id);
    const found = await runOne(rc.driver, {
      sql: 'SELECT "enabled", "value", "rev", "kv_seed_pending" FROM "feature_flags" WHERE "key" = ? AND "tenant_id" = ?',
      params: [key, tenant],
    });
    if (!found.rows[0]) return 'not_pending';
    const row = decodeRow(rc.engine.schema, 'feature_flags', found.rows[0]);
    if (row.kv_seed_pending !== true) return 'not_pending';
    const now = nowText(rc.now);
    // The row as read must still be pending with the same revision; an edit meanwhile cleared kv_seed_pending.
    const where = 'WHERE "key" = ? AND "tenant_id" = ? AND "kv_seed_pending" = 1 AND "rev" = ?';
    const whereParams = [key, tenant, row.rev as number];
    const kv = args.p_kv;
    if (kv === null || kv === undefined) {
      const r = await runOne(rc.driver, {
        sql: `UPDATE "feature_flags" SET "kv_seed_pending" = 0, "kv_synced_rev" = "rev", "kv_synced_at" = ? ${where}`,
        params: [now, ...whereParams],
      });
      return r.changes > 0 ? 'absent' : 'not_pending';
    }
    if (!isFlagRecord(kv)) return 'invalid';
    const fromKv: Record<string, unknown> = { ...(isObject(kv.value) ? kv.value : {}) };
    if ('mode' in kv) fromKv.mode = kv.mode;
    const current = isObject(row.value) ? row.value : {};
    const merged = { ...current, ...fromKv };
    const text = jsonText(merged);
    if (utf8Length(text) > MAX_VALUE_BYTES) return 'invalid';
    const changed = kv.enabled !== row.enabled || !jsonEqual(current, merged);
    const statements: SqlStatement[] = [];
    if (changed) statements.push(nextFlagRevStatement());
    const set = changed
      ? `"enabled" = ?, "value" = ?, "kv_seed_pending" = 0, "rev" = ${FLAG_REV_CURRENT}, "updated_at" = ?`
      : '"enabled" = ?, "value" = ?, "kv_seed_pending" = 0';
    statements.push({
      sql: `UPDATE "feature_flags" SET ${set} ${where}`,
      params: changed ? [kv.enabled ? 1 : 0, text, now, ...whereParams] : [kv.enabled ? 1 : 0, text, ...whereParams],
    });
    let results;
    try {
      results = await runBatch(rc.driver, statements);
    } catch (e) {
      // A merged value the table's CHECKs refuse is a KV value the import refuses, not an error.
      if ((e as { code?: unknown }).code === '23514') return 'invalid';
      throw e;
    }
    return results[results.length - 1].changes > 0 ? 'imported' : 'not_pending';
  },
};
