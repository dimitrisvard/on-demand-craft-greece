// expected.json of a transformed export (PHASE7_SPEC.md §4.18): per table rows, columns, primary key and checksum
// of the transformed rows, the ordered SQL file list and the transform counters. Never holds a value.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT, ToolError } from './cli.mjs';

export const EXPECTED_FORMAT = 'p7-expected/1';
/** File of the kept-row count queries, next to expected.json. */
export const KEPT_CHECKS_FILE = 'kept-checks.json';

/** Reads <dir>/expected.json and checks it against the current schema version and the SQL files on disk. */
export function readExpected(dir, schema, { needFiles = true } = {}) {
  const path = join(dir, 'expected.json');
  if (!existsSync(path)) throw new ToolError(EXIT.FAILED, 'expected.json missing: run transform.mjs first');
  let expected;
  try {
    expected = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new ToolError(EXIT.FAILED, 'expected.json is not JSON');
  }
  if (expected.format !== EXPECTED_FORMAT) throw new ToolError(EXIT.FAILED, 'expected.json has an unknown format');
  if (schema && expected.schema_version !== schema.version) {
    throw new ToolError(EXIT.FAILED, 'the export was transformed with another schema version: run transform.mjs again');
  }
  for (const f of expected.files ?? []) {
    if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(f.file)) throw new ToolError(EXIT.FAILED, 'expected.json lists an invalid file name');
    if (needFiles && !existsSync(join(dir, 'sql', f.file))) throw new ToolError(EXIT.FAILED, `sql file ${f.file.slice(0, 4)} missing: run transform.mjs again`);
  }
  for (const [t, e] of Object.entries(expected.tables ?? {})) {
    if (!/^[a-z_][a-z0-9_]*$/.test(t) || !Array.isArray(e.columns) || !Array.isArray(e.primary_key)) throw new ToolError(EXIT.FAILED, 'expected.json has an invalid table entry');
  }
  return expected;
}

/**
 * The kept-row checks of a transformed export (sqlgen keptRowStatements): `<dir>/kept-checks.json` holds the count
 * queries (they list exported key values, so they stay out of expected.json); expected.json lists their tables and
 * references, and both must agree.
 * @returns {Array<{table: string, reference: string, before_import: boolean, sql: string}>}
 */
export function readKeptChecks(dir, expected) {
  const listed = expected.kept_checks ?? [];
  if (!listed.length) return [];
  let checks;
  try {
    checks = JSON.parse(readFileSync(join(dir, KEPT_CHECKS_FILE), 'utf8'));
  } catch {
    throw new ToolError(EXIT.FAILED, `${KEPT_CHECKS_FILE} missing or not JSON: run transform.mjs again`);
  }
  const same = Array.isArray(checks) && checks.length === listed.length && checks.every((c, i) => c.table === listed[i].table
    && c.reference === listed[i].reference && c.before_import === listed[i].before_import && typeof c.sql === 'string' && c.sql.startsWith('SELECT count(*) AS "n" FROM '));
  if (!same) throw new ToolError(EXIT.FAILED, `${KEPT_CHECKS_FILE} does not match expected.json: run transform.mjs again`);
  return checks;
}

/**
 * Runs kept-row checks (one query each). @returns {Promise<Array<{table: string, reference: string, n: number}>>}
 * @param {{query: (sql: string, what?: string) => Promise<object[][]>}} d1
 */
export async function countKeptRows(d1, checks) {
  const out = [];
  for (const c of checks) {
    const [rows = []] = await d1.query(c.sql, `checking kept rows of ${c.table}`);
    const n = Number(rows[0]?.n);
    if (!Number.isInteger(n)) throw new ToolError(EXIT.FAILED, `checking kept rows of ${c.table} failed (no count returned)`);
    out.push({ table: c.table, reference: c.reference, n });
  }
  return out;
}
