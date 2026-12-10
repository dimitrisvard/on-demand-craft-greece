// SQL of inserts, updates, upserts and deletes (PHASE7_SPEC.md §4.4.6, §4.6.4, F7-22).
//
// Writes return `k` (the row key, json_array of the primary key) and, for a representation without embeds, `j`
// (the row as json_object with masks applied). SQLite's RETURNING cannot see a table alias, so it reads the row
// through the table name; WHERE clauses use the alias `r`, as the policy compiler expects.

import { POLICY_GUARD_TABLE } from '../constants';
import type { SelectItem, SqlStatement, SqlValue, TableMeta } from '../types';
import { keyExpr, rowJson } from './build-read';
import type { BuildContext } from './build-read';
import { cat, frag, join, quoteIdent, statement } from './json-expr';
import type { Frag } from './json-expr';

export const ROW_ALIAS = 'r';

export function hasEmbed(items: readonly SelectItem[] | null): boolean {
  return !!items && items.some((i) => i.kind === 'embed');
}

/**
 * `RETURNING <key> AS k[, <row json> AS j]`; the row json only for a representation without embeds that is not read
 * again after the batch (`keyOnly`).
 */
export function returningFrag(bc: BuildContext, meta: TableMeta, items: readonly SelectItem[] | null, keyOnly = false): Frag {
  const ref = quoteIdent(meta.name);
  const key = `${keyExpr(meta, ref)} AS k`;
  if (!items || keyOnly || hasEmbed(items)) return frag(` RETURNING ${key}`);
  return cat(` RETURNING ${key}, `, rowJson(bc, meta.name, items, ref, 0), ' AS j');
}

/**
 * The row the previous statement of the batch inserted when SQLite assigned its key: the largest rowid, because a
 * rowid SQLite assigns is above every rowid in the table (AUTOINCREMENT and INTEGER PRIMARY KEY alike).
 */
export function lastInsertedRow(meta: TableMeta, alias = ROW_ALIAS): Frag {
  return frag(`${alias}.rowid = (SELECT max(rowid) FROM ${quoteIdent(meta.name)})`);
}

/** One SET term `"col" = <expr>`. */
export interface SetTerm { column: string; expr: Frag }

export function insertStatement(meta: TableMeta, columns: readonly string[], values: readonly SqlValue[], returning: Frag): SqlStatement {
  if (columns.length === 0) return statement(cat(`INSERT INTO ${quoteIdent(meta.name)} DEFAULT VALUES`, returning));
  return statement(
    cat(
      `INSERT INTO ${quoteIdent(meta.name)} (${columns.map(quoteIdent).join(', ')}) VALUES (`,
      frag(values.map(() => '?').join(', '), [...values]),
      ')',
      returning,
    ),
  );
}

export interface ConflictTarget { columns: readonly string[]; where: string | null }

/**
 * `INSERT INTO t AS r (…) VALUES (…) ON CONFLICT (<key>) [WHERE <partial>] DO UPDATE SET … WHERE <cond>` or
 * `DO NOTHING`. With `onlyIf` the row is proposed only while a row matching it exists:
 * `INSERT INTO t AS r (…) SELECT ?, … WHERE EXISTS (SELECT 1 FROM t AS r WHERE <onlyIf>) ON CONFLICT …`, so a row that
 * disappeared since it was read is not inserted (the statement then writes nothing).
 */
export function upsertStatement(
  meta: TableMeta,
  columns: readonly string[],
  values: readonly SqlValue[],
  target: ConflictTarget,
  action: { kind: 'nothing' } | { kind: 'update'; set: readonly SetTerm[]; where: Frag | null },
  returning: Frag,
  onlyIf: Frag | null = null,
): SqlStatement {
  const table = quoteIdent(meta.name);
  const placeholders = frag(values.map(() => '?').join(', '), [...values]);
  // The WHERE of the SELECT form also keeps SQLite from reading ON CONFLICT as a join constraint.
  const source = onlyIf
    ? cat(' SELECT ', placeholders, ` WHERE EXISTS (SELECT 1 FROM ${table} AS ${ROW_ALIAS} WHERE `, onlyIf, ')')
    : cat(' VALUES (', placeholders, ')');
  const head = cat(
    `INSERT INTO ${table} AS ${ROW_ALIAS} (${columns.map(quoteIdent).join(', ')})`,
    source,
    ` ON CONFLICT (${target.columns.map(quoteIdent).join(', ')})`,
    target.where ? ` WHERE ${target.where}` : '',
  );
  if (action.kind === 'nothing') return statement(cat(head, ' DO NOTHING', returning));
  return statement(
    cat(
      head,
      ' DO UPDATE SET ',
      join(action.set.map((s) => cat(`${quoteIdent(s.column)} = `, s.expr)), ', '),
      action.where ? cat(' WHERE ', action.where) : '',
      returning,
    ),
  );
}

export function updateStatement(meta: TableMeta, set: readonly SetTerm[], where: Frag | null, returning: Frag): SqlStatement {
  return statement(
    cat(
      `UPDATE ${quoteIdent(meta.name)} AS ${ROW_ALIAS} SET `,
      join(set.map((s) => cat(`${quoteIdent(s.column)} = `, s.expr)), ', '),
      where ? cat(' WHERE ', where) : '',
      returning,
    ),
  );
}

export function deleteStatement(meta: TableMeta, where: Frag | null, returning: Frag): SqlStatement {
  return statement(cat(`DELETE FROM ${quoteIdent(meta.name)} AS ${ROW_ALIAS}`, where ? cat(' WHERE ', where) : '', returning));
}

/** `<key of r> IN <keys>`: one JSON parameter holding the key tuples (each a JSON array of stored values). */
export function keyIn(meta: TableMeta, columns: readonly string[], keys: ReadonlyArray<readonly SqlValue[]>, alias = ROW_ALIAS): Frag {
  if (keys.length === 0) return frag('0');
  if (columns.length === 1) {
    return frag(`${alias}.${quoteIdent(columns[0])} IN (SELECT value FROM json_each(?))`, [JSON.stringify(keys.map((k) => k[0]))]);
  }
  const extracts = columns.map((_, i) => `json_extract(value, '$[${i}]')`).join(', ');
  return frag(`(${columns.map((c) => `${alias}.${quoteIdent(c)}`).join(', ')}) IN (SELECT ${extracts} FROM json_each(?))`, [JSON.stringify(keys)]);
}

/** Primary key (or rowid) membership of written rows, from their `k` values. */
export function rowKeyIn(meta: TableMeta, keys: readonly string[], alias = ROW_ALIAS): Frag {
  const tuples = keys.map((k) => JSON.parse(k) as SqlValue[]);
  if (meta.primaryKey.length === 0) return frag(`${alias}.rowid IN (SELECT value FROM json_each(?))`, [JSON.stringify(tuples.map((t) => t[0]))]);
  return keyIn(meta, meta.primaryKey, tuples, alias);
}

/**
 * The guard of F7-22: inserts 0 into `_policy_guard` when a row matched by `rows` fails `check`, which aborts the
 * batch through the table's `policy_check` constraint.
 */
export function guardStatement(meta: TableMeta, rows: Frag, check: Frag): SqlStatement {
  return statement(
    cat(
      `INSERT INTO ${quoteIdent(POLICY_GUARD_TABLE)} ("ok") SELECT NOT EXISTS (SELECT 1 FROM ${quoteIdent(meta.name)} AS ${ROW_ALIAS} WHERE `,
      rows,
      ' AND NOT (',
      check,
      '))',
    ),
  );
}

export function guardCleanup(): SqlStatement {
  return statement(frag(`DELETE FROM ${quoteIdent(POLICY_GUARD_TABLE)}`));
}
