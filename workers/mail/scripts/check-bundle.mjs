// Bundle check of microns-mail, run after `wrangler deploy --dry-run --outdir .wrangler/dry --metafile
// .wrangler/dry/meta.json` (npm run build:dry runs both).
//
// Rules
//   - The mail Worker parses headers only (src/headers.ts): no npm package is bundled at all, in particular neither
//     postal-mime nor @anthropic-ai/sdk.
//   - Inputs come only from workers/mail/src, workers/shared/src and the one dependency-free module it shares
//     with microns-ops, workers/ops/src/mail-in/auth-results.ts; never from a test/ folder.
//   - The bundle stays below the Workers limit of 64 MiB uncompressed; its size and gzip size are printed.
//   - Phase 7 (data plane): the in-process handler is service-only, so no npm package (in particular neither jose nor
//     bcryptjs) enters the bundle (the rule above). wrangler.jsonc holds no T2-only name (T2_DATA_ADMIN,
//     T2_DATA_STUB_URL) as a var or a required secret, and its var SUPABASE_URL is the in-process origin
//     https://data.microns.internal, never a project host; both rules hold at the top level and in every env.<name>
//     block.
//
//   node scripts/check-bundle.mjs [path/to/meta.json]   exit 0 = pass, 1 = fail

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const metaPath = path.resolve(root, process.argv[2] ?? '.wrangler/dry/meta.json');

export const FORBIDDEN_PACKAGES = ['postal-mime', '@anthropic-ai/sdk'];
export const ALLOWED_INPUTS = [/^(\.\.\/)*src\//, /(^|\/)workers\/mail\/src\//, /(^|\/)shared\/src\//, /(^|\/)ops\/src\/mail-in\/auth-results\.ts$/];
export const MAX_BUNDLE_BYTES = 64 * 1024 * 1024;
/** Phase 7: names only generated T2 configs may set (workers/shared/src/data/constants.ts T2_ONLY_VARS). */
export const P7_T2_ONLY_VARS = ['T2_DATA_ADMIN', 'T2_DATA_STUB_URL'];
/** Phase 7: value of the var SUPABASE_URL (INTERNAL_DATA_ORIGIN of constants.ts). */
export const P7_SUPABASE_URL = 'https://data.microns.internal';

/** Problems of a metafile object; an empty array passes. */
export function bundleProblems(meta) {
  const problems = [];
  for (const input of Object.keys(meta.inputs ?? {})) {
    const p = input.replace(/\\/g, '/');
    for (const pkg of FORBIDDEN_PACKAGES) if (p.includes(`node_modules/${pkg}/`)) problems.push(`${pkg} is bundled (${p})`);
    if (p.includes('node_modules/')) problems.push(`npm package input ${p}`);
    if (/(^|\/)test\//.test(p)) problems.push(`test input ${p}`);
    if (!p.includes('node_modules/') && !ALLOWED_INPUTS.some((re) => re.test(p))) problems.push(`unexpected input ${p}`);
  }
  return problems;
}

/** JSONC -> object: drops comments outside strings, then trailing commas. */
export function parseJsonc(text) {
  let out = '';
  for (let i = 0; i < text.length;) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
    } else {
      out += ch;
      i++;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

/**
 * Phase 7 problems of the wrangler config object (top level and every `env.<name>` block, where vars and secrets are
 * not inherited); an empty array passes.
 */
export function configProblems(config) {
  const problems = [];
  const scopes = [['', config], ...Object.entries(config?.env ?? {}).map(([name, env]) => [`env.${name}: `, env])];
  for (const [scope, c] of scopes) {
    const names = new Set([...Object.keys(c?.vars ?? {}), ...(c?.secrets?.required ?? [])]);
    for (const name of P7_T2_ONLY_VARS) if (names.has(name)) problems.push(`${scope}wrangler.jsonc sets the T2-only name ${name}`);
    const url = c?.vars?.SUPABASE_URL;
    if (url !== P7_SUPABASE_URL) problems.push(`${scope}wrangler.jsonc var SUPABASE_URL is ${url === undefined ? 'missing' : 'not the in-process origin'} (expected ${P7_SUPABASE_URL})`);
  }
  return problems;
}

function main() {
  if (!existsSync(metaPath)) {
    console.error(`[check-bundle] no metafile at ${metaPath}; run npm run build:dry first`);
    process.exit(1);
  }
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const problems = bundleProblems(meta);
  problems.push(...configProblems(parseJsonc(readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8'))));
  const outputs = Object.keys(meta.outputs ?? {}).filter((o) => o.endsWith('.js'));
  let bytes = 0;
  let gzip = 0;
  for (const out of outputs) {
    const file = path.resolve(root, out);
    const target = existsSync(file) ? file : path.resolve(path.dirname(metaPath), path.basename(out));
    if (!existsSync(target)) continue;
    bytes += statSync(target).size;
    gzip += gzipSync(readFileSync(target)).length;
  }
  if (bytes === 0) problems.push('no bundle output found');
  if (bytes > MAX_BUNDLE_BYTES) problems.push(`bundle ${bytes} bytes exceeds ${MAX_BUNDLE_BYTES}`);
  console.log(`[check-bundle] microns-mail bundle ${bytes} bytes (${(bytes / 1024).toFixed(1)} KiB), gzip ${gzip} bytes; ${Object.keys(meta.inputs ?? {}).length} inputs`);
  if (problems.length) {
    for (const p of problems) console.error(`[check-bundle] ${p}`);
    process.exit(1);
  }
  console.log('[check-bundle] ok');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
