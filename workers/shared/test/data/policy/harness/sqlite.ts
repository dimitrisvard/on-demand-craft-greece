// A SqlDriver over node:sqlite for the policy tests (T1), on the D1 schema of workers/ops/migrations/0001_schema.sql.
// - Foreign keys are enforced, as on D1.
// - batch() is all or nothing; it uses a savepoint, so a test can wrap a whole request in an outer savepoint and roll
//   it back afterwards (each matrix action starts from the same seeded rows).
// - Failures carry D1's message form (`D1_ERROR: <SQLite message>: SQLITE_CONSTRAINT`).

import type { SqlDriver, SqlResult, SqlStatement, SqlValue } from '../../../../src/data/types';

interface StatementSync {
  all(...params: SqlValue[]): Array<Record<string, unknown>>;
}
interface DatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): StatementSync;
  close(): void;
}
interface FsLike {
  readFileSync(path: string, encoding: 'utf8'): string;
}

// Loaded through variables so the type check (Workers types only) does not need Node's declarations.
const NODE_SQLITE: string = 'node:sqlite';
const NODE_FS: string = 'node:fs';
const sqlite = (await import(/* @vite-ignore */ NODE_SQLITE)) as { DatabaseSync: new (path: string) => DatabaseSync };
const fs = (await import(/* @vite-ignore */ NODE_FS)) as FsLike;

const MIGRATIONS_DIR = new URL('../../../../../ops/migrations/', (import.meta as unknown as { url: string }).url).pathname;
const SCHEMA_SQL = fs.readFileSync(`${MIGRATIONS_DIR}0001_schema.sql`, 'utf8');

export interface TestDb {
  readonly driver: SqlDriver;
  /** Runs one statement directly (seeding and checks; no policy). */
  run(sql: string, params?: SqlValue[]): Array<Record<string, SqlValue>>;
  /** Runs `fn` and rolls back everything it wrote. */
  isolated<T>(fn: () => Promise<T>): Promise<T>;
  /** Statements the driver received (for tests that look at the SQL). */
  readonly log: SqlStatement[];
  close(): void;
}

let savepointSeq = 0;

export function openTestDb(): TestDb {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA_SQL);
  const log: SqlStatement[] = [];

  const exec = (stmt: SqlStatement): SqlResult => {
    log.push(stmt);
    const before = scalar(db, 'SELECT total_changes() AS n');
    let rows: Array<Record<string, unknown>>;
    try {
      rows = db.prepare(stmt.sql).all(...stmt.params);
    } catch (err) {
      throw d1Error(err);
    }
    const changes = scalar(db, 'SELECT total_changes() AS n') - before;
    return { rows: rows.map((r) => ({ ...r }) as Record<string, SqlValue>), changes, lastRowId: scalar(db, 'SELECT last_insert_rowid() AS n') };
  };

  const driver: SqlDriver = {
    async all(stmt) {
      return exec(stmt);
    },
    async batch(stmts) {
      const name = `batch_${++savepointSeq}`;
      db.exec(`SAVEPOINT ${name}`);
      try {
        const out = stmts.map(exec);
        db.exec(`RELEASE ${name}`);
        return out;
      } catch (err) {
        db.exec(`ROLLBACK TO ${name}`);
        db.exec(`RELEASE ${name}`);
        throw err;
      }
    },
  };

  return {
    driver,
    log,
    run(sql, params = []) {
      try {
        return db.prepare(sql).all(...params).map((r) => ({ ...r }) as Record<string, SqlValue>);
      } catch (err) {
        throw d1Error(err);
      }
    },
    async isolated(fn) {
      const name = `case_${++savepointSeq}`;
      db.exec(`SAVEPOINT ${name}`);
      try {
        return await fn();
      } finally {
        db.exec(`ROLLBACK TO ${name}`);
        db.exec(`RELEASE ${name}`);
      }
    },
    close() {
      db.close();
    },
  };
}

function scalar(db: DatabaseSync, sql: string): number {
  const row = db.prepare(sql).all()[0];
  return Number(row?.n ?? 0);
}

function d1Error(err: unknown): Error {
  const message = err instanceof Error ? err.message : String(err);
  const suffix = /constraint failed/i.test(message) ? ': SQLITE_CONSTRAINT' : ': SQLITE_ERROR';
  const out = new Error(`D1_ERROR: ${message}${suffix}`);
  (out as Error & { cause?: unknown }).cause = err;
  return out;
}
