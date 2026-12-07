#!/usr/bin/env node
// Import of a transformed export into D1 (PHASE7_SPEC.md §4.18, D7-14).
//
//   node import.mjs --in <dir> --database microns-db --remote [--yes] [--after-cutover]
//   node import.mjs --in <dir> --database microns-db --local --persist-to <dir> [--wrangler-config <file>] [--after-cutover]
//
// Runs `wrangler d1 execute <db> --file <f> --yes` (wrangler of workers/ops) for sql/0000_reset.sql, then every table
// file in order; stops at the first failure (the full reload is idempotent: re-run it from the start). Refuses when
// the database holds the cutover marker unless --after-cutover (a retried cutover after a rollback, logged), and
// before the reset when a kept table references a row the export does not contain (kept-checks.json). A --local
// import needs --persist-to outside every git worktree.
// A remote import empties every live table: it needs --yes or typing the database name at the prompt.
// Prints file numbers, table names, the error class of a failure and timings only.
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { EXIT, TARGET_OPTIONS, ToolError, checkDatabaseName, isMain, parseToolArgs, runTool, seconds, targetFrom } from './lib/cli.mjs';
import { countKeptRows, readExpected, readKeptChecks } from './lib/expected.mjs';
import { assertLocalState, assertOutsideWorktree } from './lib/files.mjs';
import { loadDataModel } from './lib/model.mjs';
import { readCutoverMarker } from './lib/state.mjs';
import { D1, privateLogDir, wranglerRunner } from './lib/wrangler.mjs';

const USAGE = `usage: node import.mjs --in <dir> --database microns-db --remote [--yes] [--after-cutover]
       node import.mjs --in <dir> --database microns-db --local --persist-to <dir> [--wrangler-config <file>] [--after-cutover]`;

async function confirmRemote(database, deps) {
  if (deps.confirm) return deps.confirm(database);
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await rl.question(`This empties every live, agent-layer and auth table of ${database} (remote) and reloads it. Type the database name to go on: `);
    return answer.trim() === database;
  } finally {
    rl.close();
  }
}

export async function main(argv, deps = {}) {
  const { io } = deps;
  const env = deps.env ?? process.env;
  const { values } = parseToolArgs(argv, {
    in: { type: 'string' }, database: { type: 'string' }, yes: { type: 'boolean' }, 'after-cutover': { type: 'boolean' }, ...TARGET_OPTIONS,
  });
  if (values.help) {
    io.out(USAGE);
    return EXIT.OK;
  }
  if (!values.in || !values.database) throw new ToolError(EXIT.REFUSED, USAGE);
  const database = checkDatabaseName(values.database);
  const dir = resolve(values.in);
  assertOutsideWorktree(dir, '--in');
  const target = assertLocalState(targetFrom(values), { required: true });
  const model = deps.model ?? await loadDataModel();
  const expected = readExpected(dir, model.schema);
  const keptChecks = readKeptChecks(dir, expected).filter((c) => c.before_import);

  if (target.remote && !values.yes && !(await confirmRemote(database, deps))) {
    throw new ToolError(EXIT.REFUSED, 'refused: a remote import needs --yes or the typed database name');
  }
  const run = deps.run ?? wranglerRunner({ env, logDir: privateLogDir(dir) });
  const d1 = new D1({ run, database, target });
  const marker = await readCutoverMarker(d1);
  if (marker.tableMissing) throw new ToolError(EXIT.FAILED, 'the database has no _p7_state table: apply the migrations first');
  if (marker.present && !values['after-cutover']) {
    throw new ToolError(EXIT.FAILED, 'refused: the database holds the cutover marker (a final copy ran); pass --after-cutover only for a retried cutover after a rollback');
  }
  if (marker.present) io.out('import: cutover marker present; reloading because of --after-cutover');

  // Rows a kept table references through a reference the reset cannot clear (feature_flags.tenant_id) survive every
  // reload; when such a row is not in the export, the reload could never be exact: refuse before anything changes.
  const outside = (await countKeptRows(d1, keptChecks)).filter((c) => c.n > 0);
  if (outside.length) {
    for (const c of outside) io.err(`import: ${c.table} kept rows not in the export ${c.n} (referenced by ${c.reference})`);
    io.err('import refused before the reset; nothing was changed. Remove those references in D1, or add the rows in the source and export again');
    return EXIT.FAILED;
  }

  const t0 = performance.now();
  for (const f of expected.files) {
    const ts = performance.now();
    const label = `${f.file.slice(0, 4)} ${f.table ?? 'reset'}`;
    const r = await d1.executeFile(join(dir, 'sql', f.file));
    if (!r.ok) {
      io.err(`import ${label} FAILED ${r.errorClass}`);
      io.err('import stopped; fix the cause and re-run the import from the start (the reload is idempotent)');
      return EXIT.FAILED;
    }
    io.out(`import ${label} ok ${seconds(ts)}`);
  }
  io.out(`import done: files ${expected.files.length} in ${seconds(t0)}`);
  return EXIT.OK;
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('import', USAGE, main, process.argv.slice(2));
}
