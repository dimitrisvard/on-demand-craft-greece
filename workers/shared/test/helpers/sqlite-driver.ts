// T1 stand-in for D1 (PHASE7_SPEC.md §5.1): a SqlDriver and a D1Database shape over node:sqlite DatabaseSync.
//
// D1 rules reproduced: foreign keys enforced; booleans bound as 1/0, undefined and bigint refused (D1_TYPE_ERROR);
// batch() runs every statement in one transaction and rolls back on the first failure; transaction statements are
// refused; at most 100 bound parameters and 100,000 bytes per statement; failures carry D1's message form
// (`D1_ERROR: <SQLite message>: SQLITE_<class>`), so sqlErrorShape() is exercised on the same texts as in production.
// node:sqlite accepts more than D1 in places this fake does not check (function arguments, LIKE pattern length):
// the SQL builder's own assertions enforce those (G7-7).
//
// Migrations: by default every `workers/ops/migrations/*.sql` file is applied in name order to a fresh database (one
// database per createSqliteDriver() call). The files are well over 100 MB, so they run once into a template file in the
// temp folder and each call gets its own private copy of it. The template's name contains the size and time of every
// migration file and the day, so a changed migration never meets an old template.

import { createHash, randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SqlDriver, SqlResult, SqlStatement, SqlValue } from '../../src/data/types';

const MIGRATIONS_DIR = fileURLToPath(new URL('../../../ops/migrations/', import.meta.url));
const MAX_PARAMS = 100;
const MAX_STATEMENT_BYTES = 100_000;

let migrationCache: Array<{ name: string; sql: string }> | null = null;

/** The text of every `workers/ops/migrations/*.sql` file in name order (read once per test file). */
export function opsMigrations(): ReadonlyArray<{ name: string; sql: string }> {
  migrationCache ??= readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(`${MIGRATIONS_DIR}${name}`, 'utf8') }));
  return migrationCache;
}

let templateFile: string | null = null;

/** Path of the migrated template database; built once, safe when several test processes build it at the same time. */
function migratedTemplate(): string {
  if (templateFile && existsSync(templateFile)) return templateFile;
  const hash = createHash('sha256').update(new Date().toISOString().slice(0, 10));
  for (const f of readdirSync(MIGRATIONS_DIR).filter((n) => n.endsWith('.sql')).sort()) {
    const st = statSync(`${MIGRATIONS_DIR}${f}`);
    hash.update(`${f}:${st.size}:${st.mtimeMs}\n`);
  }
  const dir = join(tmpdir(), 'microns-t1-db');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${hash.digest('hex').slice(0, 24)}.sqlite`);
  if (!existsSync(file)) {
    const building = `${file}.${randomUUID()}`;
    const db = new DatabaseSync(':memory:');
    try {
      db.exec('PRAGMA foreign_keys = ON');
      for (const m of opsMigrations()) db.exec(m.sql);
      db.exec(`VACUUM INTO '${building.replaceAll("'", "''")}'`);
    } finally {
      db.close();
    }
    renameSync(building, file);
  }
  templateFile = file;
  return file;
}

/** A private copy of the template; the file is unlinked as soon as it is open (kept until close where that fails). */
function openMigratedCopy(): { db: DatabaseSync; leftover: string | null } {
  const template = migratedTemplate();
  const copy = `${template}.copy-${randomUUID()}`;
  copyFileSync(template, copy);
  const db = new DatabaseSync(copy);
  // Nothing has to survive a crash: no journal file and no fsync.
  db.exec('PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF; PRAGMA temp_store = MEMORY');
  try {
    rmSync(copy);
    return { db, leftover: null };
  } catch {
    return { db, leftover: copy };
  }
}

export interface SqliteDriverOptions {
  /** Apply workers/ops/migrations/*.sql (default true). */
  migrations?: boolean;
  /** Extra DDL or seed SQL run after the migrations (several statements, no bindings). */
  sql?: string;
}

export interface SqliteD1 {
  /** SqlDriver with D1 semantics over the database. */
  readonly driver: SqlDriver;
  /** A D1Database shape over the same database (prepare/bind/all/run/first/raw, batch, exec). */
  readonly d1: D1Database;
  readonly db: DatabaseSync;
  /** Runs raw SQL (several statements, no bindings), e.g. fixtures that must bypass the engine. */
  exec(sql: string): void;
  /** SELECT helper for assertions: rows as plain objects. */
  rows(sql: string, ...params: SqlValue[]): Array<Record<string, SqlValue>>;
  /** Statements the driver ran, in order (driver and d1 shape both record). */
  readonly log: SqlStatement[];
  close(): void;
}

class D1LikeError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'Error';
  }
}

/** node:sqlite failure → the message D1 gives for it. */
function d1Error(e: unknown): D1LikeError {
  const err = e as { message?: string; errcode?: number };
  const message = String(err?.message ?? e);
  const primary = typeof err?.errcode === 'number' ? err.errcode & 0xff : 1;
  const cls = primary === 19 ? 'SQLITE_CONSTRAINT' : primary === 18 ? 'SQLITE_TOOBIG' : primary === 5 ? 'SQLITE_BUSY' : 'SQLITE_ERROR';
  return new D1LikeError(`D1_ERROR: ${message}: ${cls}`, e);
}

function bindable(v: unknown): SqlValue | Uint8Array {
  if (v === undefined) throw new D1LikeError("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (typeof v === 'bigint') throw new D1LikeError(`D1_TYPE_ERROR: Type 'bigint' not supported for value '${String(v)}'`);
  if (v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  throw new D1LikeError(`D1_TYPE_ERROR: Type '${typeof v}' not supported for value '${String(v)}'`);
}

const TRANSACTION_STATEMENT = /^\s*(BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i;

function checkLimits(sql: string, params: readonly unknown[]): void {
  if (TRANSACTION_STATEMENT.test(sql)) {
    throw new D1LikeError('D1_ERROR: To execute a transaction, please use the state.storage.transaction() APIs instead of the SQL BEGIN TRANSACTION or SAVEPOINT statements: SQLITE_ERROR');
  }
  if (params.length > MAX_PARAMS) throw new D1LikeError(`D1_ERROR: too many SQL variables at offset ${sql.length}: SQLITE_ERROR`);
  if (new TextEncoder().encode(sql).length > MAX_STATEMENT_BYTES) throw new D1LikeError('D1_ERROR: statement too long: SQLITE_TOOBIG');
}

function plain(row: Record<string, unknown>): Record<string, SqlValue> {
  return { ...row } as Record<string, SqlValue>;
}

function runOne(db: DatabaseSync, sql: string, params: readonly unknown[]): SqlResult {
  checkLimits(sql, params);
  try {
    const before = Number((db.prepare('SELECT total_changes() AS n').get() as { n: number }).n);
    const stmt = db.prepare(sql);
    const rows = stmt.all(...(params.map(bindable) as SqlValue[])).map((r) => plain(r as Record<string, unknown>));
    const after = Number((db.prepare('SELECT total_changes() AS n').get() as { n: number }).n);
    const changes = after === before ? 0 : Number((db.prepare('SELECT changes() AS n').get() as { n: number }).n);
    const lastRowId = Number((db.prepare('SELECT last_insert_rowid() AS n').get() as { n: number }).n);
    return { rows, changes, lastRowId };
  } catch (e) {
    if (e instanceof D1LikeError) throw e;
    throw d1Error(e);
  }
}

function inTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function d1Meta(r: SqlResult): Record<string, unknown> {
  return {
    served_by: 'node-sqlite-t1',
    duration: 0,
    changes: r.changes,
    last_row_id: r.lastRowId,
    changed_db: r.changes > 0,
    size_after: 0,
    rows_read: r.rows.length,
    rows_written: r.changes,
  };
}

class FakePreparedStatement {
  readonly sql: string;
  readonly params: unknown[];
  private readonly owner: SqliteD1Impl;
  constructor(owner: SqliteD1Impl, sql: string, params: unknown[] = []) {
    this.owner = owner;
    this.sql = sql;
    this.params = params;
  }
  bind(...values: unknown[]): FakePreparedStatement {
    return new FakePreparedStatement(this.owner, this.sql, values);
  }
  private exec(): SqlResult {
    return this.owner.execute(this.sql, this.params);
  }
  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: true; meta: Record<string, unknown> }> {
    const r = this.exec();
    return { results: r.rows as T[], success: true, meta: d1Meta(r) };
  }
  async run(): Promise<{ results: unknown[]; success: true; meta: Record<string, unknown> }> {
    return this.all();
  }
  async first<T = unknown>(column?: string): Promise<T | null> {
    const r = this.exec();
    const row = r.rows[0];
    if (!row) return null;
    return (column === undefined ? row : (row[column] ?? null)) as T;
  }
  async raw<T = unknown[]>(o?: { columnNames?: boolean }): Promise<T[]> {
    const r = this.exec();
    const out = r.rows.map((row) => Object.values(row));
    if (o?.columnNames) out.unshift(r.rows[0] ? Object.keys(r.rows[0]) : []);
    return out as T[];
  }
}

class SqliteD1Impl implements SqliteD1 {
  readonly db: DatabaseSync;
  readonly log: SqlStatement[] = [];
  readonly driver: SqlDriver;
  readonly d1: D1Database;
  private readonly leftover: string | null;

  constructor(o: SqliteDriverOptions) {
    const migrated = o.migrations !== false ? openMigratedCopy() : null;
    this.db = migrated?.db ?? new DatabaseSync(':memory:');
    this.leftover = migrated?.leftover ?? null;
    this.db.exec('PRAGMA foreign_keys = ON');
    if (o.sql) this.db.exec(o.sql);
    const self = this;
    this.driver = {
      async all(stmt: SqlStatement): Promise<SqlResult> {
        return self.execute(stmt.sql, stmt.params);
      },
      async batch(stmts: SqlStatement[]): Promise<SqlResult[]> {
        return self.executeBatch(stmts.map((s) => ({ sql: s.sql, params: s.params })));
      },
    };
    this.d1 = {
      prepare: (sql: string) => new FakePreparedStatement(self, sql),
      batch: async (stmts: FakePreparedStatement[]) => self.executeBatch(stmts.map((s) => ({ sql: s.sql, params: s.params as SqlValue[] }))).map((r) => ({ results: r.rows, success: true, meta: d1Meta(r) })),
      exec: async (sql: string) => {
        if (TRANSACTION_STATEMENT.test(sql)) throw new D1LikeError('D1_ERROR: transaction statements are not supported: SQLITE_ERROR');
        try {
          self.db.exec(sql);
        } catch (e) {
          throw d1Error(e);
        }
        return { count: sql.split('\n').filter((l) => l.trim() !== '').length, duration: 0 };
      },
      withSession: () => {
        throw new Error('withSession is not supported by the T1 fake');
      },
      dump: async () => {
        throw new Error('dump is not supported by the T1 fake');
      },
    } as unknown as D1Database;
  }

  execute(sql: string, params: readonly unknown[]): SqlResult {
    this.log.push({ sql, params: params as SqlValue[] });
    return runOne(this.db, sql, params);
  }

  executeBatch(stmts: Array<{ sql: string; params: readonly unknown[] }>): SqlResult[] {
    for (const s of stmts) this.log.push({ sql: s.sql, params: s.params as SqlValue[] });
    if (stmts.length === 0) return [];
    return inTransaction(this.db, () => stmts.map((s) => runOne(this.db, s.sql, s.params)));
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  rows(sql: string, ...params: SqlValue[]): Array<Record<string, SqlValue>> {
    return this.db.prepare(sql).all(...params).map((r) => plain(r as Record<string, unknown>));
  }

  close(): void {
    this.db.close();
    if (this.leftover) rmSync(this.leftover, { force: true });
  }
}

/** A fresh private database with the ops migrations applied (unless `migrations: false`). */
export function createSqliteDriver(o: SqliteDriverOptions = {}): SqliteD1 {
  return new SqliteD1Impl(o);
}
