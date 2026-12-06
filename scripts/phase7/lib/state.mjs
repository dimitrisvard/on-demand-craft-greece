// The cutover marker `_p7_state('cutover_at')` (PHASE7_SPEC.md §4.18): written last by `run.mjs final`; import.mjs
// refuses to reload over it unless --after-cutover, reset-schema.mjs refuses always.
import { EXIT, ToolError } from './cli.mjs';
import { errorClass, parseJsonOutput, targetArgs } from './wrangler.mjs';

export const CUTOVER_KEY = 'cutover_at';
export const MARKER_SQL = `SELECT "value" FROM "_p7_state" WHERE "key" = '${CUTOVER_KEY}'`;

/**
 * Reads the marker. @returns {Promise<{present: boolean, tableMissing: boolean}>} (the value is never returned:
 * callers print only that a marker exists)
 */
export async function readCutoverMarker(d1) {
  const r = await d1.run(['d1', 'execute', d1.database, ...targetArgs(d1.target), '--json', '--command', MARKER_SQL]);
  const text = `${r.stdout}\n${r.stderr}`;
  if (r.code !== 0) {
    if (/no such table/i.test(text)) return { present: false, tableMissing: true };
    throw new ToolError(EXIT.FAILED, `reading the cutover marker failed (${errorClass(text)})`);
  }
  const doc = parseJsonOutput(r.stdout);
  const rows = Array.isArray(doc) ? doc[0]?.results ?? [] : [];
  return { present: rows.length > 0, tableMissing: false };
}

/** The statement that writes the marker (an upsert, so a retried C7 records its own time). */
export function markerWriteSql(nowCanonical) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?\+00:00$/.test(nowCanonical)) throw new ToolError(EXIT.FAILED, 'invalid marker time');
  return `INSERT INTO "_p7_state" ("key", "value") VALUES ('${CUTOVER_KEY}', '${nowCanonical}') ON CONFLICT ("key") DO UPDATE SET "value" = excluded."value";`;
}
