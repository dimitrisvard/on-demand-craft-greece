// Paths and private files of the data-move tools (PHASE7_SPEC.md §4.18): output directories are refused inside a git
// worktree (the export holds personal data and credentials in clear), created with mode 0700, files 0600.
import { chmodSync, existsSync, mkdirSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT, ToolError } from './cli.mjs';

/** Root of this repository checkout. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
/** The wrangler the tools run (and its configuration, for --remote). */
export const OPS_DIR = join(REPO_ROOT, 'workers', 'ops');
export const SITE_WRANGLER_CONFIG = join(REPO_ROOT, 'workers', 'site', 'wrangler.jsonc');
export const LIVE_STRUCTURE = join(REPO_ROOT, 'scripts', 'phase7', 'schema', 'live-structure.json');
export const ADDITIONS = join(REPO_ROOT, 'scripts', 'phase7', 'schema', 'additions.json');

/** The nearest existing ancestor of `p`, with symbolic links resolved. */
function realExisting(p) {
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) break;
    rest.unshift(cur.slice(parent.length + 1));
    cur = parent;
  }
  return join(realpathSync(cur), ...rest);
}

/** The git worktree root that contains `p`, or null (a `.git` directory or file marks a worktree). */
export function worktreeOf(p) {
  let cur = realExisting(p);
  for (;;) {
    if (existsSync(join(cur, '.git'))) return cur;
    const parent = dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

/** Throws ToolError(2) when `dir` lies inside a git worktree (this checkout included). */
export function assertOutsideWorktree(dir, label = '--out') {
  const real = realExisting(dir);
  const repo = realExisting(REPO_ROOT);
  if (real === repo || real.startsWith(`${repo}/`) || worktreeOf(real)) {
    throw new ToolError(EXIT.REFUSED, `refused: ${label} lies inside a git worktree; use a directory outside any repository (it holds personal data)`);
  }
  return real;
}

/**
 * A --local run keeps the local D1 or R2 state (every imported row or stored file) under `target.persistTo`; without
 * it wrangler would use .wrangler/state next to the configuration, inside this repository. The directory must lie
 * outside every git worktree, and `required` refuses a --local run without one (import and storage copy).
 * @param {{remote: boolean, persistTo: string|null}} target
 */
export function assertLocalState(target, { required = false } = {}) {
  if (target.remote) return target;
  if (!target.persistTo) {
    if (required) throw new ToolError(EXIT.REFUSED, 'refused: --local needs --persist-to <dir> outside every git worktree (the local state holds the imported data)');
    return target;
  }
  assertOutsideWorktree(target.persistTo, '--persist-to');
  return target;
}

/** Creates `dir` (and missing parents of it) with mode 0700; an existing directory is set to 0700. */
export function ensurePrivateDir(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  return dir;
}

/** Writes a file with mode 0600 (also when it existed before). */
export function writePrivateFile(path, data) {
  writeFileSync(path, data, { mode: 0o600 });
  chmodSync(path, 0o600);
}

/** True when `dir` exists and holds at least one entry. */
export function nonEmptyDir(dir) {
  return existsSync(dir) && statSync(dir).isDirectory() && readdirSync(dir).length > 0;
}
