// Test helpers of the data-move tools: the data model, temporary directories, collected output, synthetic rows,
// a fake `pg` client that answers the export's queries from fixtures, and fake wrangler runners. No network.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOG_QUERIES } from '../../schema/lib/catalog.mjs';
import { CODEC_MODULE, loadDataModel } from '../../lib/model.mjs';

export const PHASE7_DIR = fileURLToPath(new URL('../../', import.meta.url));
export const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
export const LIVE_STRUCTURE = JSON.parse(readFileSync(join(PHASE7_DIR, 'schema', 'live-structure.json'), 'utf8'));
export const ADDITIONS = JSON.parse(readFileSync(join(PHASE7_DIR, 'schema', 'additions.json'), 'utf8'));
export const FAKE_WRANGLER = fileURLToPath(new URL('./fake-wrangler.mjs', import.meta.url));
/** A --persist-to path outside the worktree for runs whose wrangler is a fake (never created). */
export const LOCAL_STATE = join(tmpdir(), 'p7-test-local-state-unused');

let modelPromise = null;
/** The real schema metadata and codecs (loaded once per test file). */
export function model() {
  modelPromise ??= loadDataModel({ codecModule: process.env.P7_TEST_CODEC || CODEC_MODULE });
  return modelPromise;
}

/** A temporary directory outside the worktree, removed by the returned cleanup. */
export function tempDir(t, prefix = 'p7-test-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t?.after?.(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Runs a tool's main as its command line would (errors become an exit code and one line in io.err). */
export async function call(main, argv, deps) {
  const { runTool } = await import('../../lib/cli.mjs');
  return runTool('tool', 'usage', main, argv, deps);
}

/** io that collects lines. */
export function collectIo() {
  const out = [];
  const err = [];
  return { out: (l) => out.push(l), err: (l) => err.push(l), lines: { out, err }, text: () => [...out, ...err].join('\n') };
}

/** Synthetic uuid number n (version 4 layout). */
export function uuid(n, tag = 'a') {
  const hex = n.toString(16).padStart(12, '0');
  return `00000000-0000-4000-8${tag.padEnd(3, '0').slice(0, 3)}-${hex}`;
}

/** An e-mail address on the reserved .test domain, built at run time. */
export function email(local) {
  return [local, ['example', 'test'].join('.')].join('@');
}

const FIXED_NOW = '2026-11-30T10:00:00.123+00:00';

/** A synthetic value of a live column (export form, as to_jsonb would give it). */
function synthetic(colLive, colMeta, seq) {
  const kind = colMeta.kind;
  const short = (s) => (colMeta.maxLength !== undefined ? s.slice(0, colMeta.maxLength) : s);
  switch (kind) {
    case 'uuid': return uuid(seq, 'f');
    case 'text': return short(`${colLive.name}-${seq}`);
    case 'int': return seq;
    case 'bigint': return seq;
    case 'real': return 1.5;
    case 'bool': return false;
    case 'timestamptz': return FIXED_NOW;
    case 'date': return '2026-11-30';
    case 'time': return '09:00:00';
    case 'json': return {};
    case 'text_array': case 'int_array': case 'uuid_array': return [];
    case 'enum': return colMeta.enumValues[0];
    default: throw new Error(`no synthetic value for ${kind}`);
  }
}

/**
 * A full live row of `table` (every live column, as to_jsonb returns it): NOT NULL columns without a default get a
 * synthetic value, columns with a default get it, nullable ones null; `overrides` win.
 */
export function liveRow(schema, table, seq, overrides = {}) {
  const meta = schema.tables[table];
  const cols = new Map(meta.columns.map((c) => [c.name, c]));
  const row = {};
  for (const c of LIVE_STRUCTURE.tables[table].columns) {
    const m = cols.get(c.name);
    let v = null;
    if (m.default?.kind === 'literal') v = m.default.json;
    else if (m.default?.kind === 'uuid') v = uuid(seq, 'e');
    else if (m.default?.kind === 'now') v = FIXED_NOW;
    else if (m.default?.kind === 'current_date') v = '2026-11-30';
    else if (m.default?.kind === 'identity') v = seq;
    else if (!c.nullable) v = synthetic(c, m, seq);
    row[c.name] = v;
  }
  for (const [k, v] of Object.entries(overrides)) row[k] = v;
  return row;
}

/** Catalog query rows that assemble to `structure` (the reverse of assembleCatalog). */
export function catalogRowsFrom(structure) {
  const rows = { tables: [], views: [], columns: [], constraints: [], indexes: [], enums: [], sequences: [] };
  for (const [t, def] of Object.entries(structure.tables)) {
    rows.tables.push({ table_name: t });
    def.columns.forEach((c, i) => rows.columns.push({ table_name: t, attnum: i + 1, ...c }));
    if (def.primary_key) rows.constraints.push({ table_name: t, name: def.primary_key.name, type: 'p', columns: def.primary_key.columns });
    for (const u of def.unique_constraints) rows.constraints.push({ table_name: t, name: u.name, type: 'u', columns: u.columns });
    for (const c of def.check_constraints) rows.constraints.push({ table_name: t, name: c.name, type: 'c', columns: [], definition: c.definition });
    for (const f of def.foreign_keys) rows.constraints.push({ table_name: t, type: 'f', ...f });
    for (const ix of def.indexes) rows.indexes.push({ table_name: t, ...ix });
  }
  for (const [v, def] of Object.entries(structure.views)) {
    rows.views.push({ view_name: v, definition: def.definition });
    def.columns.forEach((c, i) => rows.columns.push({ table_name: v, attnum: i + 1, ...c }));
  }
  for (const [e, labels] of Object.entries(structure.enums)) for (const label of labels) rows.enums.push({ enum_name: e, label });
  rows.sequences = structure.sequences.map((s) => ({ ...s }));
  return rows;
}

/**
 * A fake pg client for export.mjs: answers the snapshot statements, the catalog queries (from `structure`), the
 * pre-flight counts, the paged table reads (rows in fixture order, as the ORDER BY would return them), auth.users and
 * storage.objects. Unknown SQL fails the test.
 */
export function fakePgClient({ structure = LIVE_STRUCTURE, tables = {}, authUsers = [], objects = [], duplicates = {}, nulls = {} } = {}) {
  const catalog = catalogRowsFrom(structure);
  const log = [];
  const page = (rows, sql) => {
    const m = /LIMIT (\d+) OFFSET (\d+)$/.exec(sql);
    const [limit, offset] = [Number(m[1]), Number(m[2])];
    return rows.slice(offset, offset + limit).map((r) => ({ r: JSON.parse(JSON.stringify(r)) }));
  };
  return {
    log,
    ended: false,
    async query(sql, params) {
      log.push(sql);
      if (/^(BEGIN|SET LOCAL|COMMIT|ROLLBACK)/.test(sql)) return { rows: [] };
      for (const [k, q] of Object.entries(CATALOG_QUERIES)) {
        if (sql === q) {
          if (params?.[0] !== 'public') throw new Error('catalog query without the public schema');
          return { rows: catalog[k] };
        }
      }
      let m = /GROUP BY .* HAVING count\(\*\) > 1\) d$/.test(sql) && /FROM public\."([^"]+)"/.exec(sql);
      if (m) return { rows: [{ n: duplicates[m[1]] ?? 0 }] };
      m = /^SELECT count\(\*\)::int AS n FROM public\."([^"]+)" WHERE .* IS NULL/.exec(sql);
      if (m) return { rows: [{ n: nulls[m[1]] ?? 0 }] };
      m = /^SELECT to_jsonb\(t\) AS r FROM public\."([^"]+)" t/.exec(sql);
      if (m) return { rows: page(tables[m[1]] ?? [], sql) };
      if (/FROM auth\.users\) u/.test(sql)) return { rows: page(authUsers, sql) };
      if (/FROM storage\.objects\) o/.test(sql)) return { rows: objects.map((o) => ({ r: o })) };
      throw new Error(`fake pg: unexpected query ${sql.slice(0, 60)}`);
    },
    async end() {
      this.ended = true;
    },
  };
}

/** A PEM-shaped CA text for connectionConfig (never a real certificate). */
export const FAKE_CA = ['-----BEGIN CERTIFICATE-----', 'TUlDUk9OUy1URVNULUNB', '-----END CERTIFICATE-----'].join('\n');

/** The environment of a test export (the DSN built at run time; it points nowhere: the client is a fake). */
export function exportEnv(extra = {}) {
  const dsn = ['postgresql', '://', 'reader', ':', 'pw', '@', 'db.example.invalid', ':5432/postgres'].join('');
  return { P7_SOURCE_DSN: dsn, P7_SOURCE_CA: '/nonexistent/ca.pem', ...extra };
}

/**
 * A fake wrangler runner: `handler(args)` returns {code, stdout, stderr} (default: success with an empty JSON list);
 * every call is recorded (and the content of a --file argument, read at call time).
 */
export function fakeRunner(handler = () => ({ code: 0, stdout: '[]', stderr: '' })) {
  const calls = [];
  const run = async (args) => {
    const i = args.indexOf('--file');
    const file = i >= 0 ? args[i + 1] : null;
    let content = null;
    try {
      content = file && args[0] === 'd1' ? readFileSync(file, 'utf8') : null;
    } catch {
      content = null;
    }
    calls.push({ args, content });
    return (await handler(args, content)) ?? { code: 0, stdout: '[]', stderr: '' };
  };
  run.calls = calls;
  return run;
}

/**
 * Runs export.mjs (the real code) against a fake pg client holding `set` and returns the export directory.
 * @returns {Promise<{dir: string, code: number, io: object, client: object}>}
 */
export async function exportFixture(t, set, { structure, duplicates, nulls, env } = {}) {
  const { main } = await import('../../export.mjs');
  const dir = join(tempDir(t, 'p7-export-'), 'export');
  const io = collectIo();
  const client = fakePgClient({ structure, tables: set.tables, authUsers: set.authUsers, objects: set.objects, duplicates, nulls });
  const code = await main(['--out', dir], { io, env: exportEnv(env), readCa: () => FAKE_CA, connect: async () => client, model: await model(), now: () => new Date('2026-12-06T12:00:00Z') });
  return { dir, code, io, client };
}

/** Splits SQL text into statements at `;` outside quotes (enough for the statements the tools generate). */
export function splitStatements(sql) {
  const out = [];
  let cur = '';
  let quote = null;
  for (const ch of sql) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === ';') {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export const MIGRATIONS_DIR = join(REPO_ROOT, 'workers', 'ops', 'migrations');

/** A node:sqlite database with the D1 migrations applied (each file in one transaction, as wrangler does). */
export async function sqliteWithMigrations() {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(':memory:');
  applyMigrations(db);
  return db;
}

function applyMigrations(db) {
  db.exec('CREATE TABLE IF NOT EXISTS "d1_migrations" ("id" INTEGER PRIMARY KEY AUTOINCREMENT, "name" TEXT UNIQUE, "applied_at" TEXT)');
  const done = new Set(db.prepare('SELECT "name" FROM "d1_migrations"').all().map((r) => r.name));
  for (const f of readdirSync(MIGRATIONS_DIR).filter((x) => /^\d{4}_.*\.sql$/.test(x)).sort()) {
    if (done.has(f)) continue;
    runInTransaction(db, readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));
    db.prepare('INSERT INTO "d1_migrations" ("name", "applied_at") VALUES (?, ?)').run(f, 'now');
  }
}

function runInTransaction(db, sql) {
  db.exec('BEGIN');
  try {
    db.exec(sql);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/**
 * A wrangler runner backed by a node:sqlite database: `d1 execute --command` (with --json, one result set per
 * statement), `d1 execute --file` (one transaction; a failure answers like wrangler with the SQLite message on stderr)
 * and `d1 migrations apply`. Calls are recorded.
 */
export function sqliteRunner(db) {
  const calls = [];
  const run = async (args) => {
    calls.push(args);
    if (args[0] === 'd1' && args[1] === 'execute') {
      const fileAt = args.indexOf('--file');
      try {
        if (fileAt >= 0) {
          runInTransaction(db, readFileSync(args[fileAt + 1], 'utf8'));
          return { code: 0, stdout: '', stderr: '' };
        }
        const sql = args[args.indexOf('--command') + 1];
        const sets = splitStatements(sql).map((s) => {
          const st = db.prepare(s);
          return /^\s*(SELECT|WITH)/i.test(s) ? st.all().map((r) => ({ ...r })) : (st.run(), []);
        });
        return { code: 0, stdout: d1Json(...sets), stderr: '' };
      } catch (e) {
        return { code: 1, stdout: JSON.stringify({ error: { text: String(e.message) } }), stderr: `ERROR ${e.message}` };
      }
    }
    if (args[0] === 'd1' && args[1] === 'migrations' && args[2] === 'apply') {
      try {
        applyMigrations(db);
        return { code: 0, stdout: 'applied', stderr: '' };
      } catch (e) {
        return { code: 1, stdout: '', stderr: String(e.message) };
      }
    }
    return { code: 0, stdout: '[]', stderr: '' };
  };
  run.calls = calls;
  return run;
}

/** wrangler --json output of result sets. */
export function d1Json(...resultSets) {
  return JSON.stringify(resultSets.map((results) => ({ results, success: true, meta: { duration: 0 } })));
}
