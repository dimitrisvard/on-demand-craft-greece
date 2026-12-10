#!/usr/bin/env node
// Purge of cached SEO answers after the final copy (PHASE7_SPEC.md §4.18, OW7-13).
//
//   node purge-kv.mjs --binding SEO_CACHE --prefix seo:v1: --remote
//   node purge-kv.mjs --binding SEO_CACHE --prefix seo:v1: --local [--persist-to <dir>] [--site-config <file>]
//
// Reads the namespace id of the binding from workers/site/wrangler.jsonc (env.production), lists the keys with the
// prefix (`wrangler kv key list`) and deletes them in bulk (`wrangler kv bulk delete --force`). Prints the count only.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { EXIT, ToolError, isMain, parseToolArgs, runTool } from './lib/cli.mjs';
import { SITE_WRANGLER_CONFIG, assertLocalState, ensurePrivateDir, writePrivateFile } from './lib/files.mjs';
import { batches, keyNames, namespaceIdOf, parseJsonc } from './lib/kv.mjs';
import { errorClass, parseJsonOutput, privateLogDir, wranglerRunner } from './lib/wrangler.mjs';

const USAGE = `usage: node purge-kv.mjs --binding SEO_CACHE --prefix seo:v1: --remote
       node purge-kv.mjs --binding SEO_CACHE --prefix seo:v1: --local [--persist-to <dir>] [--site-config <file>]`;

/** The plan: the wrangler argument lists of the list call and of each bulk delete (file paths filled in later). */
export function kvTargetArgs({ remote, persistTo }) {
  return remote ? ['--remote'] : ['--local', ...(persistTo ? ['--persist-to', persistTo] : [])];
}

/**
 * Lists and deletes the keys. @returns {Promise<number>} exit code
 */
export async function purge({ run, namespaceId, prefix, target, binding, io }) {
  const list = await run(['kv', 'key', 'list', '--namespace-id', namespaceId, '--prefix', prefix, ...kvTargetArgs(target)]);
  if (list.code !== 0) {
    io.err(`kv ${binding} key list FAILED ${errorClass(`${list.stdout}\n${list.stderr}`)}`);
    return EXIT.FAILED;
  }
  const names = keyNames(parseJsonOutput(list.stdout), prefix);
  if (!names.length) {
    io.out(`kv ${binding} prefix ${prefix} keys 0`);
    return EXIT.OK;
  }
  const dir = ensurePrivateDir(mkdtempSync(join(tmpdir(), 'p7-kv-')));
  let deleted = 0;
  try {
    for (const [i, batch] of batches(names).entries()) {
      const file = join(dir, `keys-${i}.json`);
      writePrivateFile(file, JSON.stringify(batch));
      const r = await run(['kv', 'bulk', 'delete', file, '--namespace-id', namespaceId, ...kvTargetArgs(target), '--force']);
      if (r.code !== 0) {
        io.err(`kv ${binding} bulk delete FAILED ${errorClass(`${r.stdout}\n${r.stderr}`)} after ${deleted} of ${names.length} keys`);
        return EXIT.FAILED;
      }
      deleted += batch.length;
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  io.out(`kv ${binding} prefix ${prefix} deleted ${deleted}`);
  return EXIT.OK;
}

export async function main(argv, deps = {}) {
  const { io } = deps;
  const env = deps.env ?? process.env;
  const { values } = parseToolArgs(argv, {
    binding: { type: 'string' }, prefix: { type: 'string' }, remote: { type: 'boolean' }, local: { type: 'boolean' },
    'persist-to': { type: 'string' }, 'site-config': { type: 'string' },
  });
  if (values.help) {
    io.out(USAGE);
    return EXIT.OK;
  }
  if (!values.binding || values.prefix === undefined) throw new ToolError(EXIT.REFUSED, USAGE);
  if (!/^[A-Z][A-Z0-9_]*$/.test(values.binding)) throw new ToolError(EXIT.REFUSED, '--binding must be a binding name such as SEO_CACHE');
  if (!/^[A-Za-z0-9][A-Za-z0-9:._/-]{0,127}$/.test(values.prefix)) throw new ToolError(EXIT.REFUSED, '--prefix must be a non-empty key prefix such as seo:v1:');
  if (values.remote === values.local) throw new ToolError(EXIT.REFUSED, 'usage: exactly one of --remote and --local');
  if (values.remote && (values['persist-to'] !== undefined || values['site-config'] !== undefined)) {
    throw new ToolError(EXIT.REFUSED, '--persist-to and --site-config are for --local runs only');
  }
  const target = assertLocalState({ remote: values.remote === true, persistTo: values['persist-to'] === undefined ? null : resolve(values['persist-to']) });
  const configPath = values['site-config'] ? resolve(values['site-config']) : SITE_WRANGLER_CONFIG;
  let config;
  try {
    config = parseJsonc(readFileSync(configPath, 'utf8'));
  } catch {
    throw new ToolError(EXIT.FAILED, 'cannot read the site wrangler configuration');
  }
  const namespaceId = namespaceIdOf(config, values.binding, 'production', { local: values.local === true });
  let logBase = null;
  const run = deps.run ?? wranglerRunner({ env, logDir: privateLogDir(logBase = mkdtempSync(join(tmpdir(), 'p7-kvlog-'))) });
  try {
    return await purge({ run, namespaceId, prefix: values.prefix, target, binding: values.binding, io });
  } finally {
    if (logBase) rmSync(logBase, { recursive: true, force: true });
  }
}

if (isMain(import.meta.url)) {
  process.exitCode = await runTool('purge-kv', USAGE, main, process.argv.slice(2));
}
