#!/usr/bin/env node
// Difference of two exports (PHASE7_SPEC.md §4.18, F7-31): the delta check before the source is paused.
//
//   node diff.mjs --a <export dir> --b <export dir>
//
// Compares every table (and the auth users and the storage object list) by primary key with row hashes, never values:
// prints `<table> added <n> changed <n> removed <n>`; exit 0 when every count is 0, else 4.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EXIT, ToolError, isMain, parseToolArgs, runTool } from './lib/cli.mjs';
import { keyIdentity, rowHash } from './lib/checksum.mjs';
import { assertOutsideWorktree } from './lib/files.mjs';
import { readJsonl } from './lib/jsonl.mjs';

const USAGE = 'usage: node diff.mjs --a <export dir> --b <export dir>';
const STORAGE = 'storage.objects';
const STORAGE_KEY = ['bucket', 'name'];
const STORAGE_COLUMNS = ['bucket', 'name', 'size', 'mimetype', 'updated_at'];

function readManifest(dir, label) {
  const p = join(dir, 'export-manifest.json');
  if (!existsSync(p)) throw new ToolError(EXIT.FAILED, `${label}: no export-manifest.json`);
  return JSON.parse(readFileSync(p, 'utf8'));
}

/** Map key identity → row hash for one table of one export. */
async function hashes(file, label, primaryKey, columns) {
  const out = new Map();
  if (!existsSync(file)) return out;
  for await (const row of readJsonl(file, label)) out.set(keyIdentity(row, primaryKey, columns), rowHash(row, columns));
  return out;
}

function storageHashes(dir) {
  const out = new Map();
  const p = join(dir, 'storage', 'manifest.json');
  if (!existsSync(p)) return out;
  for (const o of JSON.parse(readFileSync(p, 'utf8')).objects ?? []) out.set(keyIdentity(o, STORAGE_KEY, STORAGE_COLUMNS), rowHash(o, STORAGE_COLUMNS));
  return out;
}

/** Counts of one table: added (only in b), changed (both, different hash), removed (only in a). */
export function compareHashes(a, b) {
  let added = 0;
  let changed = 0;
  let removed = 0;
  for (const [k, h] of b) {
    if (!a.has(k)) added += 1;
    else if (a.get(k) !== h) changed += 1;
  }
  for (const k of a.keys()) if (!b.has(k)) removed += 1;
  return { added, changed, removed };
}

/** Per-table counts for two export directories. */
export async function diffExports(dirA, dirB) {
  const ma = readManifest(dirA, '--a');
  const mb = readManifest(dirB, '--b');
  const entries = new Map();
  const add = (name, file, entry) => {
    const cur = entries.get(name) ?? { file, primaryKey: entry.primary_key ?? [], columns: [] };
    for (const c of entry.columns ?? []) if (!cur.columns.includes(c)) cur.columns.push(c);
    entries.set(name, cur);
  };
  for (const m of [ma, mb]) {
    for (const [t, e] of Object.entries(m.tables ?? {})) add(t, join('tables', `${t}.jsonl`), e);
    if (m.auth_users) add('auth_users', join('auth', 'users.jsonl'), m.auth_users);
  }
  const out = [];
  for (const name of [...entries.keys()].sort()) {
    const e = entries.get(name);
    const a = await hashes(join(dirA, e.file), name, e.primaryKey, e.columns);
    const b = await hashes(join(dirB, e.file), name, e.primaryKey, e.columns);
    out.push({ table: name, ...compareHashes(a, b) });
  }
  out.push({ table: STORAGE, ...compareHashes(storageHashes(dirA), storageHashes(dirB)) });
  return out;
}

export async function main(argv, deps = {}) {
  const { io } = deps;
  const { values } = parseToolArgs(argv, { a: { type: 'string' }, b: { type: 'string' } });
  if (values.help) {
    io.out(USAGE);
    return EXIT.OK;
  }
  if (!values.a || !values.b) throw new ToolError(EXIT.REFUSED, USAGE);
  const a = resolve(values.a);
  const b = resolve(values.b);
  assertOutsideWorktree(a, '--a');
  assertOutsideWorktree(b, '--b');
  const rows = await diffExports(a, b);
  let different = 0;
  for (const r of rows) {
    if (r.added || r.changed || r.removed) different += 1;
    io.out(`${r.table} added ${r.added} changed ${r.changed} removed ${r.removed}`);
  }
  io.out(different ? `diff: ${different} tables differ` : 'diff: no difference');
  return different ? EXIT.DIFFERENT : EXIT.OK;
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('diff', USAGE, main, process.argv.slice(2));
}
