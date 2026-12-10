// The per-job flags kill-switch (PHASE7_SPEC.md §4.18 flags.mjs, F7-16, D7-12) as SQL that follows the H-flags rule of
// §4.8: a row whose `enabled` changes gets the next `_sequences('feature_flags_rev')` value as its `rev`,
// `kv_seed_pending = 0` and `updated_at` = now; a row already in the wanted state is not touched.
//
// The next value is taken as the engine's own revision writers take it (workers/shared/src/data/hooks.ts
// nextFlagRevStatement): one above the larger of the counter and every stored `rev`, creating the counter row when it
// is missing. So a lagging or missing counter still gives a revision above every earlier one.
import { EXIT, ToolError } from './cli.mjs';

/** The six per-job flags seeded ON (§4.3.5). */
export const PER_JOB_FLAGS = Object.freeze([
  'agent.growth.reddit',
  'agent.growth.hn',
  'agent.growth.tenders',
  'agent.growth.xometry',
  'agent.content_daily',
  'agent.ops_digest',
]);

/** Canonical now in SQL (the DEFAULT clause of §4.3.4). */
export const NOW_SQL = "(rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00')";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const quote = (s) => `'${s.replaceAll("'", "''")}'`;

/** The read of the flag rows. */
export function flagStateSql() {
  return `SELECT "key", "tenant_id", "enabled", "rev" FROM "feature_flags" WHERE "key" IN (${PER_JOB_FLAGS.map(quote).join(', ')}) ORDER BY "key", "tenant_id"`;
}

/**
 * Statements that set every listed flag row to `enabled` (two per row that changes: the revision, then the row).
 * @param {Array<{key: string, tenant_id: string, enabled: number}>} rows the current state
 * @param {boolean} enabled
 */
export function flagUpdateSql(rows, enabled) {
  const want = enabled ? 1 : 0;
  const out = [];
  for (const r of rows) {
    if (!PER_JOB_FLAGS.includes(r.key) || !UUID.test(String(r.tenant_id))) throw new ToolError(EXIT.FAILED, 'unexpected flag row');
    if (Number(r.enabled) === want) continue;
    const where = `"key" = ${quote(r.key)} AND "tenant_id" = ${quote(r.tenant_id)} AND "enabled" <> ${want}`;
    out.push(`INSERT INTO "_sequences" ("name", "value") SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1 WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE ${where}) ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");`);
    out.push(`UPDATE "feature_flags" SET "enabled" = ${want}, "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), "kv_seed_pending" = 0, "updated_at" = ${NOW_SQL} WHERE ${where};`);
  }
  return out;
}
