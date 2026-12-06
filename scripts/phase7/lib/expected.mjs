// expected.json of a transformed export (PHASE7_SPEC.md §4.18): per table rows, columns, primary key and checksum
// of the transformed rows, the ordered SQL file list and the transform counters. Never holds a value.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT, ToolError } from './cli.mjs';

export const EXPECTED_FORMAT = 'p7-expected/1';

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
