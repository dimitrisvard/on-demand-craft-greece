#!/usr/bin/env node
// Read-only export of the source database (PHASE7_SPEC.md §4.18, D7-14).
//
//   node export.mjs --out <dir>        with P7_SOURCE_DSN (postgresql:// URI) and P7_SOURCE_CA (CA certificate file)
//
// One REPEATABLE READ READ ONLY transaction (time zone UTC) holds every read: the pre-flight (catalog equal to the
// committed scripts/phase7/schema/live-structure.json; no duplicate group and no NULL in a unique key the schema adds;
// otherwise exit 3), then every live table as to_jsonb rows in insertion order (created_at, then the primary key),
// auth.users and the storage object list. TLS is always verified against P7_SOURCE_CA; the transaction pooler (port
// 6543) is refused. <dir> must lie outside any git worktree and must be empty or new; it is created with mode 0700,
// files 0600, because it holds personal data and credentials in clear. Prints table names, counts and timings only.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EXIT, ToolError, isMain, parseToolArgs, runTool } from './lib/cli.mjs';
import { ADDITIONS, LIVE_STRUCTURE, assertOutsideWorktree, ensurePrivateDir, nonEmptyDir } from './lib/files.mjs';
import { connectPg, connectionConfig, runExport } from './lib/export-core.mjs';
import { loadDataModel } from './lib/model.mjs';

const USAGE = 'usage: node export.mjs --out <dir>   (P7_SOURCE_DSN and P7_SOURCE_CA in the environment)';

export async function main(argv, deps = {}) {
  const { io } = deps;
  const env = deps.env ?? process.env;
  const { values } = parseToolArgs(argv, { out: { type: 'string' } });
  if (values.help) {
    io.out(USAGE);
    return EXIT.OK;
  }
  if (!values.out) throw new ToolError(EXIT.REFUSED, USAGE);
  const outDir = resolve(values.out);
  assertOutsideWorktree(outDir, '--out');
  if (nonEmptyDir(outDir)) throw new ToolError(EXIT.REFUSED, 'refused: --out exists and is not empty; use a new directory for every export');
  const config = connectionConfig(env, deps.readCa);
  const model = deps.model ?? await loadDataModel();
  const liveStructure = JSON.parse(readFileSync(deps.liveStructurePath ?? LIVE_STRUCTURE, 'utf8'));
  const additions = JSON.parse(readFileSync(deps.additionsPath ?? ADDITIONS, 'utf8'));
  ensurePrivateDir(outDir);
  const client = await (deps.connect ?? connectPg)(config);
  try {
    const { code } = await runExport({ client, schema: model.schema, codec: model.codec, liveStructure, additions, outDir, io, now: deps.now });
    return code;
  } catch (e) {
    if (e instanceof ToolError) throw e;
    // A database error: its SQLSTATE only (a message could quote a value).
    throw new ToolError(EXIT.FAILED, `export failed (${typeof e?.code === 'string' ? e.code : e?.name ?? 'error'}); nothing was written to the source`);
  } finally {
    await client.end?.().catch?.(() => {});
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('export', USAGE, main, process.argv.slice(2));
}
