// Child processes of the data-move tools (PHASE7_SPEC.md §4.18, common rules): wrangler of workers/ops runs with
// stdio ['ignore', 'pipe', 'pipe']; its output is parsed in memory and never echoed. A failure is reported by its
// SQLite error class only (UNIQUE, FOREIGN KEY, CHECK, NOT NULL, TOO BIG, OTHER). The environment of the child
// carries no source credential, wrangler sends no metrics, and its log files go to a private directory.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXIT, ToolError } from './cli.mjs';
import { OPS_DIR, ensurePrivateDir, writePrivateFile } from './files.mjs';

/** The wrangler CLI script of workers/ops (run with this Node), or P7_WRANGLER_JS (tests: a fake). */
export function wranglerScript(env = process.env) {
  const script = env.P7_WRANGLER_JS || join(OPS_DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  if (!existsSync(script)) throw new ToolError(EXIT.FAILED, 'wrangler of workers/ops is not installed: run `npm --prefix workers/ops ci`');
  return script;
}

/** Environment variables never passed to a child process (credentials of the source side). */
const WITHHELD = ['P7_SOURCE_DSN', 'P7_SOURCE_CA', 'P7_STORAGE_KEY', 'PGPASSWORD'];

/** The environment of a wrangler child. */
export function childEnv(env = process.env, logDir = null) {
  const out = { ...env };
  for (const k of WITHHELD) delete out[k];
  out.WRANGLER_SEND_METRICS = 'false';
  if (logDir) out.WRANGLER_LOG_PATH = logDir;
  return out;
}

/**
 * The default runner: spawns `node <wrangler script> ...args` in workers/ops and resolves to {code, stdout, stderr}
 * (captured, never printed).
 * @returns {(args: string[], o?: {timeoutMs?: number}) => Promise<{code: number, stdout: string, stderr: string}>}
 */
export function wranglerRunner({ env = process.env, logDir = null, cwd = OPS_DIR } = {}) {
  const script = wranglerScript(env);
  const childEnvironment = childEnv(env, logDir);
  return (args, { timeoutMs = 30 * 60 * 1000 } = {}) => new Promise((resolve) => {
    const child = spawn(process.execPath, [script, ...args], { cwd, env: childEnvironment, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ code: 127, stdout: '', stderr: '' });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code: code ?? (signal ? 128 : 1), stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
  });
}

/** SQLite error class of a failed wrangler run (from its captured output; nothing of it is printed). */
export function errorClass(text) {
  const s = String(text);
  if (/UNIQUE constraint failed|SQLITE_CONSTRAINT_(UNIQUE|PRIMARYKEY)/i.test(s)) return 'UNIQUE';
  if (/FOREIGN KEY constraint failed|SQLITE_CONSTRAINT_FOREIGNKEY/i.test(s)) return 'FOREIGN KEY';
  if (/CHECK constraint failed|SQLITE_CONSTRAINT_CHECK/i.test(s)) return 'CHECK';
  if (/NOT NULL constraint failed|SQLITE_CONSTRAINT_NOTNULL/i.test(s)) return 'NOT NULL';
  if (/SQLITE_TOOBIG|too big|statement too long|too large/i.test(s)) return 'TOO BIG';
  return 'OTHER';
}

/** The JSON document of a `--json` run (wrangler may print other lines around it). */
export function parseJsonOutput(stdout) {
  const s = String(stdout);
  const starts = [s.indexOf('\n['), s.indexOf('\n{')].filter((i) => i >= 0).map((i) => i + 1);
  if (s.startsWith('[') || s.startsWith('{')) starts.unshift(0);
  for (const i of starts.sort((a, b) => a - b)) {
    try {
      return JSON.parse(s.slice(i));
    } catch {
      // try the next candidate
    }
  }
  throw new ToolError(EXIT.FAILED, 'wrangler printed no JSON result');
}

/** Target arguments of a d1/r2/kv command. */
export function targetArgs(target) {
  const a = [target.remote ? '--remote' : '--local'];
  if (!target.remote && target.persistTo) a.push('--persist-to', target.persistTo);
  if (!target.remote && target.config) a.push('--config', target.config);
  return a;
}

/**
 * D1 access through wrangler: `query` runs `--command` with `--json` and returns the result sets; `executeFile`
 * runs a SQL file (one unit) and returns the error class on failure.
 */
export class D1 {
  /**
   * @param {{run: Function, database: string, target: {remote: boolean, persistTo: string|null, config: string|null}}} o
   */
  constructor({ run, database, target }) {
    this.run = run;
    this.database = database;
    this.target = target;
  }

  /** Result sets (one per statement) of `sql`; throws ToolError with the error class on failure. */
  async query(sql, what = 'query') {
    const r = await this.run(['d1', 'execute', this.database, ...targetArgs(this.target), '--json', '--command', sql]);
    if (r.code !== 0) throw new ToolError(EXIT.FAILED, `${what} failed (${errorClass(`${r.stdout}\n${r.stderr}`)})`);
    const doc = parseJsonOutput(r.stdout);
    if (!Array.isArray(doc)) throw new ToolError(EXIT.FAILED, `${what} failed (${errorClass(JSON.stringify(doc))})`);
    return doc.map((x) => x.results ?? []);
  }

  /** Runs a SQL file. @returns {Promise<{ok: true} | {ok: false, errorClass: string}>} */
  async executeFile(file) {
    const r = await this.run(['d1', 'execute', this.database, ...targetArgs(this.target), '--file', file, '--yes']);
    if (r.code === 0) return { ok: true };
    return { ok: false, errorClass: errorClass(`${r.stdout}\n${r.stderr}`) };
  }

  /** Runs SQL text through a private temporary file (removed afterwards). */
  async executeSql(sql) {
    const dir = mkdtempSync(join(tmpdir(), 'p7-sql-'));
    try {
      ensurePrivateDir(dir);
      const file = join(dir, 'statements.sql');
      writePrivateFile(file, sql);
      return await this.executeFile(file);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** `wrangler d1 migrations apply` for this database and target. */
  async applyMigrations() {
    const r = await this.run(['d1', 'migrations', 'apply', this.database, ...targetArgs(this.target)]);
    return r.code === 0 ? { ok: true } : { ok: false, errorClass: errorClass(`${r.stdout}\n${r.stderr}`) };
  }
}

/** A private directory for wrangler's log files (inside `base` when given, else a temporary one). */
export function privateLogDir(base = null) {
  if (base) return ensurePrivateDir(join(base, 'wrangler-logs'));
  return ensurePrivateDir(mkdtempSync(join(tmpdir(), 'p7-wrangler-logs-')));
}
