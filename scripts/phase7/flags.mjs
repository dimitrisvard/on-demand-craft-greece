#!/usr/bin/env node
// Kill-switch of the six per-job flags (PHASE7_SPEC.md §4.18, F7-16, D7-12).
//
//   node flags.mjs off|on --database microns-db --remote
//   node flags.mjs off|on --database microns-db --local [--persist-to <dir>] [--wrangler-config <file>]
//
// Sets `enabled` of agent.growth.{reddit,hn,tenders,xometry}, agent.content_daily and agent.ops_digest through the
// H-flags revision rule in SQL (each changed row takes the next `_sequences('feature_flags_rev')` value, so the KV
// mirror picks the change up). Prints each flag's state and the number of rows changed.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXIT, TARGET_OPTIONS, ToolError, checkDatabaseName, isMain, parseToolArgs, runTool, targetFrom } from './lib/cli.mjs';
import { assertLocalState } from './lib/files.mjs';
import { PER_JOB_FLAGS, flagStateSql, flagUpdateSql } from './lib/flags-sql.mjs';
import { FILE_HEADER } from './lib/sqlgen.mjs';
import { D1, privateLogDir, wranglerRunner } from './lib/wrangler.mjs';

const USAGE = `usage: node flags.mjs off|on --database microns-db --remote
       node flags.mjs off|on --database microns-db --local [--persist-to <dir>] [--wrangler-config <file>]`;

/**
 * Sets the per-job flags on `d1`. @returns {Promise<number>} exit code
 */
export async function setFlags(d1, enabled, io) {
  const [before] = await d1.query(flagStateSql(), 'reading the flags');
  const missing = PER_JOB_FLAGS.filter((k) => !before.some((r) => r.key === k));
  const statements = flagUpdateSql(before, enabled);
  if (statements.length) {
    const r = await d1.executeSql(`${FILE_HEADER}${statements.join('\n')}\n`);
    if (!r.ok) {
      io.err(`flags ${enabled ? 'on' : 'off'} FAILED ${r.errorClass}`);
      return EXIT.FAILED;
    }
  }
  const [after] = await d1.query(flagStateSql(), 'reading the flags');
  const want = enabled ? 1 : 0;
  let wrong = 0;
  for (const r of after) {
    if (Number(r.enabled) !== want) wrong += 1;
    io.out(`flag ${r.key} ${Number(r.enabled) === 1 ? 'on' : 'off'}`);
  }
  for (const k of missing) io.err(`flag ${k} missing (the seed migration has not run?)`);
  io.out(`flags ${enabled ? 'on' : 'off'}: rows changed ${statements.length / 2}`);
  return wrong || missing.length ? EXIT.FAILED : EXIT.OK;
}

export async function main(argv, deps = {}) {
  const { io } = deps;
  const env = deps.env ?? process.env;
  const { values, positionals } = parseToolArgs(argv, { database: { type: 'string' }, ...TARGET_OPTIONS }, { positionals: 1 });
  if (values.help) {
    io.out(USAGE);
    return EXIT.OK;
  }
  const mode = positionals[0];
  if ((mode !== 'on' && mode !== 'off') || !values.database) throw new ToolError(EXIT.REFUSED, USAGE);
  const database = checkDatabaseName(values.database);
  const target = assertLocalState(targetFrom(values));
  let logBase = null;
  const run = deps.run ?? wranglerRunner({ env, logDir: privateLogDir(logBase = mkdtempSync(join(tmpdir(), 'p7-flags-'))) });
  try {
    return await setFlags(new D1({ run, database, target }), mode === 'on', io);
  } finally {
    if (logBase) rmSync(logBase, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('flags', USAGE, main, process.argv.slice(2));
}
