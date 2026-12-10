#!/usr/bin/env node
// Copy of the stored files to R2 (PHASE7_SPEC.md §4.18, D7-10).
//
//   node storage-copy.mjs --in <dir> --remote         with P7_STORAGE_URL (source origin) and P7_STORAGE_KEY
//   node storage-copy.mjs --in <dir> --local --persist-to <dir>   (outside every git worktree)
//
// For every object of <dir>/storage/manifest.json: download through
// GET <P7_STORAGE_URL>/storage/v1/object/authenticated/<bucket>/<name> with the key, SHA-256, upload with
// `wrangler r2 object put microns-storage/<bucket>/<name> --file … --content-type … --remote --jurisdiction eu` (the
// name with empty segments dropped: the key the storage surface serves for it), read back and compare. Prints
// `<bucket> objects <n> bytes <n> ok|MISMATCH` per bucket, never an object name. A name the surface refuses, or two
// names that give one key, are counted and not copied, and the tool exits 1 (so `run.mjs final` stops before the
// cutover marker): rename or remove those objects in the source, export again and re-run.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EXIT, ToolError, isMain, parseToolArgs, runTool, seconds } from './lib/cli.mjs';
import { assertLocalState, assertOutsideWorktree, ensurePrivateDir, writePrivateFile } from './lib/files.mjs';
import { downloadHeaders, downloadUrl, r2Args, storageOrigin, storagePlan } from './lib/storage.mjs';
import { errorClass, privateLogDir, wranglerRunner } from './lib/wrangler.mjs';

const USAGE = `usage: node storage-copy.mjs --in <dir> --remote   (P7_STORAGE_URL and P7_STORAGE_KEY in the environment)
       node storage-copy.mjs --in <dir> --local --persist-to <dir>`;

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

/**
 * Copies one bucket's objects. @returns {Promise<{objects: number, bytes: number, ok: boolean, failure: string|null}>}
 */
export async function copyBucket({ items, origin, key, fetchImpl, run, target, tmpDir }) {
  let bytes = 0;
  for (const [i, item] of items.entries()) {
    let res;
    let body;
    try {
      res = await fetchImpl(downloadUrl(origin, item.bucket, item.name), { headers: downloadHeaders(key), redirect: 'error' });
      if (res.status !== 200) return { objects: i, bytes, ok: false, failure: `object ${i + 1} download HTTP ${res.status}` };
      body = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      return { objects: i, bytes, ok: false, failure: `object ${i + 1} download failed (${e?.cause?.code ?? e?.name ?? 'error'})` };
    }
    if (item.size !== null && body.length !== item.size) return { objects: i, bytes, ok: false, failure: `object ${i + 1} size differs from the manifest` };
    const digest = sha256(body);
    const file = join(tmpDir, `object-${i}`);
    try {
      writePrivateFile(file, body);
      const { put, get } = r2Args(item, file, target);
      const p = await run(put);
      if (p.code !== 0) return { objects: i, bytes, ok: false, failure: `object ${i + 1} upload FAILED ${errorClass(`${p.stdout}\n${p.stderr}`)}` };
      const g = await run(get);
      if (g.code !== 0 || !existsSync(`${file}.back`)) return { objects: i, bytes, ok: false, failure: `object ${i + 1} read-back FAILED` };
      if (sha256(readFileSync(`${file}.back`)) !== digest) return { objects: i, bytes, ok: false, failure: `object ${i + 1} read-back checksum differs` };
    } finally {
      rmSync(file, { force: true });
      rmSync(`${file}.back`, { force: true });
    }
    bytes += body.length;
  }
  return { objects: items.length, bytes, ok: true, failure: null };
}

export async function main(argv, deps = {}) {
  const { io } = deps;
  const env = deps.env ?? process.env;
  const { values } = parseToolArgs(argv, { in: { type: 'string' }, remote: { type: 'boolean' }, local: { type: 'boolean' }, 'persist-to': { type: 'string' } });
  if (values.help) {
    io.out(USAGE);
    return EXIT.OK;
  }
  if (!values.in) throw new ToolError(EXIT.REFUSED, USAGE);
  if (values.remote === values.local) throw new ToolError(EXIT.REFUSED, 'usage: exactly one of --remote and --local');
  if (values.remote && values['persist-to'] !== undefined) throw new ToolError(EXIT.REFUSED, '--persist-to is for --local runs only');
  const dir = resolve(values.in);
  assertOutsideWorktree(dir, '--in');
  const target = assertLocalState({ remote: values.remote === true, persistTo: values['persist-to'] === undefined ? null : resolve(values['persist-to']) }, { required: true });
  const origin = storageOrigin(env.P7_STORAGE_URL);
  const key = env.P7_STORAGE_KEY;
  if (!key) throw new ToolError(EXIT.REFUSED, 'P7_STORAGE_KEY is not set (read it with `read -rs P7_STORAGE_KEY`, then export it)');
  const manifestPath = join(dir, 'storage', 'manifest.json');
  if (!existsSync(manifestPath)) throw new ToolError(EXIT.FAILED, 'storage/manifest.json missing: run export.mjs first');
  const { buckets, invalid, collisions } = storagePlan(JSON.parse(readFileSync(manifestPath, 'utf8')));
  const run = deps.run ?? wranglerRunner({ env, logDir: privateLogDir(dir) });
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const tmpDir = ensurePrivateDir(join(dir, 'storage', 'tmp'));
  const t0 = performance.now();
  let failed = 0;
  try {
    for (const [bucket, n] of invalid) {
      failed += 1;
      io.err(`${bucket} objects with a name that is not a valid storage key ${n} (not copied)`);
    }
    for (const [bucket, n] of collisions) {
      failed += 1;
      io.err(`${bucket} objects whose names give the same storage key ${n} (not copied)`);
    }
    for (const [bucket, items] of [...buckets].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const r = await copyBucket({ items, origin, key, fetchImpl, run, target, tmpDir });
      if (!r.ok) {
        failed += 1;
        io.err(`${bucket} objects ${r.objects} of ${items.length} bytes ${r.bytes} MISMATCH: ${r.failure}`);
        continue;
      }
      io.out(`${bucket} objects ${r.objects} bytes ${r.bytes} ok`);
    }
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
  io.out(`storage copy done: buckets ${buckets.size} ${failed ? `MISMATCH ${failed}` : 'all ok'} in ${seconds(t0)}`);
  return failed ? EXIT.FAILED : EXIT.OK;
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('storage-copy', USAGE, main, process.argv.slice(2));
}
