// SqlDriver over a D1 binding and the mapping of D1 and SQLite failures to SqlErrorShape (PHASE7_SPEC.md §4.2,
// §4.4.9).

import { UNIQUE_KEYS } from './schema.generated';
import type { SqlDriver, SqlErrorShape, SqlResult, SqlStatement, SqlValue } from './types';

/** A driver failure with its classification; `cause` is the original error (never logged with its text). */
export class SqlError extends Error {
  readonly shape: SqlErrorShape;
  constructor(shape: SqlErrorShape, cause: unknown) {
    super(`sql ${shape.kind}`, { cause });
    this.shape = shape;
  }
}

interface D1Meta { changes?: number; last_row_id?: number | null }
interface D1ResultLike { results?: unknown[]; meta?: D1Meta }

function toResult(r: D1ResultLike): SqlResult {
  const rows = (r.results ?? []) as Array<Record<string, SqlValue>>;
  const lastRowId = r.meta?.last_row_id;
  return { rows, changes: Number(r.meta?.changes ?? 0), lastRowId: lastRowId === undefined || lastRowId === null ? null : Number(lastRowId) };
}

function prepared(db: D1Database, stmt: SqlStatement): D1PreparedStatement {
  return db.prepare(stmt.sql).bind(...stmt.params);
}

/** SqlDriver over a D1 binding; `batch()` is one D1 batch (one transaction). Failures are mapped with sqlErrorShape(). */
export function d1Driver(db: D1Database): SqlDriver {
  return {
    async all(stmt: SqlStatement): Promise<SqlResult> {
      try {
        return toResult((await prepared(db, stmt).all()) as D1ResultLike);
      } catch (e) {
        throw new SqlError(sqlErrorShape(e), e);
      }
    },
    async batch(stmts: SqlStatement[]): Promise<SqlResult[]> {
      if (stmts.length === 0) return [];
      try {
        const results = (await db.batch(stmts.map((s) => prepared(db, s)))) as D1ResultLike[];
        return results.map(toResult);
      } catch (e) {
        throw new SqlError(sqlErrorShape(e), e);
      }
    },
  };
}

function messageOf(err: unknown): string {
  const parts: string[] = [];
  let e: unknown = err;
  for (let depth = 0; e !== undefined && e !== null && depth < 4; depth++) {
    if (e instanceof Error) {
      parts.push(e.message);
      e = (e as Error & { cause?: unknown }).cause;
    } else {
      parts.push(String(e));
      break;
    }
  }
  return parts.join(' | ');
}

/**
 * The unique key of `table` over exactly `columns` (any order), else Postgres's default name for it. A null variant
 * of a NULLS NOT DISTINCT key is reported under the key's own name, as Postgres names it.
 */
function uniqueName(table: string, columns: readonly string[]): string {
  const want = [...columns].sort().join(',');
  const keys = Object.prototype.hasOwnProperty.call(UNIQUE_KEYS, table) ? UNIQUE_KEYS[table] : [];
  const key = keys.find((k) => !k.expression && !k.nullVariantOf && [...k.columns].sort().join(',') === want)
    ?? keys.find((k) => !k.expression && [...k.columns].sort().join(',') === want);
  if (key) return key.nullVariantOf ?? key.name;
  return `${table}_${columns.join('_')}_key`;
}

function tableOfIndex(index: string): string | null {
  for (const [table, keys] of Object.entries(UNIQUE_KEYS)) {
    if (keys.some((k) => k.name === index)) return table;
  }
  return null;
}

function keyNameOfIndex(index: string): string {
  for (const keys of Object.values(UNIQUE_KEYS)) {
    const key = keys.find((k) => k.name === index);
    if (key) return key.nullVariantOf ?? key.name;
  }
  return index;
}

const TOO_BIG = /string or blob too big|statement too long|too many SQL variables|LIKE or GLOB pattern too complex|SQLITE_TOOBIG|too many arguments on function/i;
const UNAVAILABLE =
  /overloaded|Network connection lost|transient issue|internal error|timed? ?out|exceeded timeout|SQLITE_BUSY|database is locked|Too many (API )?requests|Cannot resolve D1|reset because its code was updated|storage caused object to be reset/i;

/** Classifies a D1 or node:sqlite failure by its message patterns (§4.4.9). */
export function sqlErrorShape(err: unknown): SqlErrorShape {
  if (err instanceof SqlError) return err.shape;
  const msg = messageOf(err);
  const shape = (kind: SqlErrorShape['kind'], constraint: string | null = null, table: string | null = null, column: string | null = null): SqlErrorShape => ({
    kind,
    constraint,
    table,
    column,
  });

  if (/CHECK constraint failed: "?policy_check"?/.test(msg)) return shape('policy', 'policy_check');

  const uniqueIndex = /UNIQUE constraint failed: index '([^']+)'/.exec(msg);
  if (uniqueIndex) return shape('unique', keyNameOfIndex(uniqueIndex[1]), tableOfIndex(uniqueIndex[1]));
  const unique = /UNIQUE constraint failed: ((?:[A-Za-z0-9_]+\.[A-Za-z0-9_]+)(?:, [A-Za-z0-9_]+\.[A-Za-z0-9_]+)*)/.exec(msg);
  if (unique) {
    const pairs = unique[1].split(', ').map((p) => p.split('.'));
    const table = pairs[0][0];
    const columns = pairs.map((p) => p[1]);
    return shape('unique', uniqueName(table, columns), table, columns[0]);
  }

  if (/FOREIGN KEY constraint failed/.test(msg)) return shape('foreign_key');

  const check = /CHECK constraint failed: "?([A-Za-z0-9_]+)"?/.exec(msg);
  if (check) return shape('check', check[1]);

  const notNull = /NOT NULL constraint failed: ([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)/.exec(msg);
  if (notNull) return shape('not_null', null, notNull[1], notNull[2]);

  if (TOO_BIG.test(msg)) return shape('too_big');
  if (UNAVAILABLE.test(msg)) return shape('unavailable');
  // A D1 failure without a SQLite message (network, isolate or storage trouble) is temporary.
  if (/D1_ERROR/.test(msg) && !/SQLITE_/.test(msg)) return shape('unavailable');
  if (/fetch failed|network/i.test(msg) && !/SQLITE_/.test(msg)) return shape('unavailable');
  return shape('other');
}
