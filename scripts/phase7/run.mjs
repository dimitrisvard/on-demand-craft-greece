#!/usr/bin/env node
// The data move in one command (PHASE7_SPEC.md §4.18, D7-14; runbook OW7-7, OW7-10, OW7-13, OW7-15).
//
//   node run.mjs rehearsal --out <dir>                    export → transform → import → verify → storage copy → flags off
//   node run.mjs final --out <dir> [--after-cutover]      export → transform → import → verify → storage copy → cutover marker
//   node run.mjs delta --base <final dir> --out <dir>     export → diff against the final copy (exit 4 on any difference)
//   node run.mjs --help
//
// Environment: P7_SOURCE_DSN, P7_SOURCE_CA (export), P7_STORAGE_URL, P7_STORAGE_KEY (storage copy), optional
// P7_PUBLIC_ORIGIN (transform); wrangler of workers/ops with a Cloudflare login. Targets the remote database
// microns-db (--database to name another). Credentials are never accepted as arguments. Prints only counts,
// checksum verdicts and timings. <dir> lies outside any git worktree; it holds personal data: keep it encrypted.
import { join, resolve } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { EXIT, ToolError, checkDatabaseName, isMain, parseToolArgs, runTool, seconds } from './lib/cli.mjs';
import { assertOutsideWorktree } from './lib/files.mjs';
import { loadDataModel } from './lib/model.mjs';
import { markerWriteSql } from './lib/state.mjs';
import { D1, privateLogDir, wranglerRunner } from './lib/wrangler.mjs';

export const HELP = `usage: node run.mjs <command> [options]

commands:
  rehearsal --out <dir>                 export, transform, import, verify, storage copy, then flags off (jobs held off)
  final --out <dir> [--after-cutover]   export, transform, import, verify, storage copy, then the cutover marker
                                        (--after-cutover: a retried cutover after a rollback; passed to import.mjs)
  delta --base <final dir> --out <dir>  export only, then diff.mjs against the final copy (exit 4 on a difference)

options:
  --database <name>                     D1 database (default microns-db; always --remote)

environment:
  P7_SOURCE_DSN, P7_SOURCE_CA           source database (postgresql:// URI, session pooler or direct host) and its CA file
  P7_STORAGE_URL, P7_STORAGE_KEY        source storage origin and key (storage copy)
  P7_PUBLIC_ORIGIN                      origin of rewritten public object URLs (default https://www.micronshub.eu)

single steps: export.mjs, transform.mjs, import.mjs, verify.mjs, storage-copy.mjs, flags.mjs, diff.mjs,
purge-kv.mjs, reset-schema.mjs (each with --help)`;

/** The default step implementations (each a tool's `main(argv, deps)`), loaded on use. */
export const STEPS = {
  export: async () => (await import('./export.mjs')).main,
  transform: async () => (await import('./transform.mjs')).main,
  import: async () => (await import('./import.mjs')).main,
  verify: async () => (await import('./verify.mjs')).main,
  'storage-copy': async () => (await import('./storage-copy.mjs')).main,
  flags: async () => (await import('./flags.mjs')).main,
  diff: async () => (await import('./diff.mjs')).main,
};

/**
 * The step list of a command: [step name, argv]. `marker` is the in-process write of the cutover marker.
 * @returns {Array<[string, string[]]>}
 */
export function plan(command, { out, base = null, database = 'microns-db', afterCutover = false }) {
  const db = ['--database', database, '--remote'];
  const copy = [
    ['export', ['--out', out]],
    ['transform', ['--in', out]],
    ['import', ['--in', out, ...db, '--yes', ...(afterCutover ? ['--after-cutover'] : [])]],
    ['verify', ['--in', out, ...db]],
    ['storage-copy', ['--in', out, '--remote']],
  ];
  if (command === 'rehearsal') return [...copy, ['flags', ['off', ...db]]];
  if (command === 'final') return [...copy, ['marker', db]];
  if (command === 'delta') return [['export', ['--out', out]], ['diff', ['--a', base, '--b', out]]];
  throw new ToolError(EXIT.REFUSED, HELP);
}

async function writeMarker(database, deps) {
  const { io } = deps;
  const model = deps.model ?? await loadDataModel();
  let logBase = null;
  const run = deps.run ?? wranglerRunner({ env: deps.env ?? process.env, logDir: privateLogDir(logBase = mkdtempSync(join(tmpdir(), 'p7-marker-'))) });
  try {
    const d1 = new D1({ run, database, target: { remote: true, persistTo: null, config: null } });
    const r = await d1.executeSql(markerWriteSql(model.codec.nowCanonical(deps.now ? deps.now() : new Date())));
    if (!r.ok) {
      io.err(`cutover marker FAILED ${r.errorClass}`);
      return EXIT.FAILED;
    }
    io.out('cutover marker written');
    return EXIT.OK;
  } finally {
    if (logBase) rmSync(logBase, { recursive: true, force: true });
  }
}

export async function main(argv, deps = {}) {
  const { io } = deps;
  const { values, positionals } = parseToolArgs(argv, {
    out: { type: 'string' }, base: { type: 'string' }, database: { type: 'string' }, 'after-cutover': { type: 'boolean' },
  }, { positionals: 1 });
  if (values.help || positionals.length === 0) {
    io.out(HELP);
    return values.help ? EXIT.OK : EXIT.REFUSED;
  }
  const command = positionals[0];
  if (!['rehearsal', 'final', 'delta'].includes(command) || !values.out) throw new ToolError(EXIT.REFUSED, HELP);
  if (command === 'delta' && !values.base) throw new ToolError(EXIT.REFUSED, 'delta needs --base <final dir>');
  if (command !== 'delta' && values.base) throw new ToolError(EXIT.REFUSED, '--base is for delta only');
  if (values['after-cutover'] && command !== 'final') throw new ToolError(EXIT.REFUSED, '--after-cutover is for final only');
  const database = checkDatabaseName(values.database ?? 'microns-db');
  const out = resolve(values.out);
  assertOutsideWorktree(out, '--out');
  const base = values.base ? resolve(values.base) : null;
  if (base) assertOutsideWorktree(base, '--base');
  if (values['after-cutover']) io.out('run final: --after-cutover given (a retried cutover after a rollback)');

  const steps = deps.steps ?? STEPS;
  const t0 = performance.now();
  for (const [name, args] of plan(command, { out, base, database, afterCutover: values['after-cutover'] === true })) {
    const ts = performance.now();
    let code;
    try {
      code = name === 'marker' ? await writeMarker(database, deps) : await (await steps[name]())(args, deps);
    } catch (e) {
      io.err(`run ${command}: step ${name} stopped`);
      throw e;
    }
    if (code !== EXIT.OK) {
      io.err(`run ${command}: step ${name} ended with exit ${code} after ${seconds(ts)}`);
      return code;
    }
    io.out(`run ${command}: step ${name} ok ${seconds(ts)}`);
  }
  io.out(`run ${command} done in ${seconds(t0)}`);
  return EXIT.OK;
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('run', HELP, main, process.argv.slice(2));
}
