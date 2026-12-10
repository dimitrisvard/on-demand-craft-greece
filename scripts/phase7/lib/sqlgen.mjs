// SQL files of the import (PHASE7_SPEC.md §4.18 transform; D1 limits CF §1.1): one INSERT per row in export order,
// every statement under STATEMENT_MAX_BYTES (UTF-8), files of at most FILE_MAX_BYTES, each starting with
// `PRAGMA defer_foreign_keys = true;` (the deferral lasts for one file: D1 runs a file as one unit).
//
// A text value too long for one statement is inserted with its first part and completed by
// `UPDATE … SET c = c || '<part>'` statements in the same file; a json or array value too long fails (its json_valid
// CHECK would refuse a partial value). Values are literals made by the codec's sqlLiteral(); nothing is bound.
import { EXIT, ToolError } from './cli.mjs';

/** Every statement stays below this many UTF-8 bytes (D1 refuses statements over 100,000 bytes). */
export const STATEMENT_MAX_BYTES = 90_000;
/** Every SQL file stays at or below this many bytes. */
export const FILE_MAX_BYTES = 2_000_000;
export const FILE_HEADER = 'PRAGMA defer_foreign_keys = true;\n';

const encoder = new TextEncoder();
export const utf8Bytes = (s) => encoder.encode(s).length;

/** SQLite identifier, always double-quoted. */
export function qid(name) {
  if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new ToolError(EXIT.FAILED, 'invalid identifier in the schema');
  return `"${name}"`;
}

/** SQL string literal (quotes doubled); NUL is refused (SQLite text and D1 files cannot carry it). */
export function textLiteral(s) {
  if (s.includes('\u0000')) throw new ToolError(EXIT.FAILED, 'a NUL character cannot be written into a SQL literal');
  return `'${s.replaceAll("'", "''")}'`;
}

/** Bytes a part of a text value takes as a SQL literal (each quote doubled, plus the two delimiters). */
function literalCost(codePoint) {
  if (codePoint === "'") return 2;
  return utf8Bytes(codePoint);
}

/**
 * Splits `s` into a first part whose literal fits `firstBudget` bytes (at least one code point) and further parts
 * whose literals fit `partBudget` bytes each. Budgets include the two quote characters.
 */
export function splitText(s, firstBudget, partBudget) {
  const parts = [];
  let cur = '';
  let cost = 2;
  let budget = Math.max(firstBudget, 3);
  for (const cp of s) {
    const c = literalCost(cp);
    if (cost + c > budget && cur !== '') {
      parts.push(cur);
      cur = '';
      cost = 2;
      budget = partBudget;
    }
    cur += cp;
    cost += c;
  }
  if (cur !== '' || parts.length === 0) parts.push(cur);
  return parts;
}

/**
 * Statements for one row.
 * @param {object} p
 * @param {string} p.table
 * @param {readonly object[]} p.columns ColumnMeta of the written columns, in schema order
 * @param {Record<string, string|number|null>} p.stored stored values by column name
 * @param {(col: object, v: string|number|null) => string} p.literal SQL literal of a stored value
 * @param {readonly string[]} p.primaryKey
 * @param {boolean} p.upsert true for a table whose rows the reset may keep (ON CONFLICT on the primary key)
 * @returns {string[]} statements, each ending with ';'
 */
export function rowStatements({ table, columns, stored, literal, primaryKey, upsert }) {
  const names = columns.map((c) => qid(c.name));
  const lits = columns.map((c) => {
    const v = stored[c.name] ?? null;
    if (typeof v === 'string' && v.includes('\u0000')) throw new ToolError(EXIT.FAILED, `table ${table} column ${c.name}: a NUL character cannot be imported`);
    return literal(c, v);
  });
  const pkSet = new Set(primaryKey);
  let tail = ';';
  if (upsert) {
    if (!primaryKey.length) throw new ToolError(EXIT.FAILED, `table ${table}: an upsert needs a primary key`);
    const updates = columns.filter((c) => !pkSet.has(c.name)).map((c) => `${qid(c.name)} = excluded.${qid(c.name)}`);
    tail = ` ON CONFLICT (${primaryKey.map(qid).join(', ')}) DO ${updates.length ? `UPDATE SET ${updates.join(', ')}` : 'NOTHING'};`;
  }
  const render = (values) => `INSERT INTO ${qid(table)} (${names.join(', ')}) VALUES (${values.join(', ')})${tail}`;
  const full = render(lits);
  if (utf8Bytes(full) < STATEMENT_MAX_BYTES) return [full];

  // Too long: keep the small text values whole and split the largest ones into appends (never a key column).
  const textIdx = new Set(columns.map((c, i) => i).filter((i) => columns[i].kind === 'text' && !pkSet.has(columns[i].name) && typeof stored[columns[i].name] === 'string'));
  const minimal = lits.map((l, i) => (textIdx.has(i) ? "''" : l));
  const base = utf8Bytes(render(minimal));
  if (base >= STATEMENT_MAX_BYTES) {
    let worst = -1;
    for (let i = 0; i < lits.length; i++) if (!textIdx.has(i) && (worst < 0 || utf8Bytes(lits[i]) > utf8Bytes(lits[worst]))) worst = i;
    if (worst < 0) throw new ToolError(EXIT.FAILED, `table ${table}: a row does not fit one statement`);
    const col = columns[worst];
    const what = col.kind === 'json' ? 'a json value' : ['text_array', 'int_array', 'uuid_array'].includes(col.kind) ? 'an array value' : 'a value';
    throw new ToolError(EXIT.FAILED, `table ${table} column ${col.name}: ${what} of ${utf8Bytes(lits[worst])} bytes does not fit one statement (json and array values cannot be split)`);
  }
  if (!primaryKey.length) throw new ToolError(EXIT.FAILED, `table ${table}: a long text value needs a primary key to be completed by appends`);
  const where = ` WHERE ${primaryKey.map((k) => {
    const i = columns.findIndex((c) => c.name === k);
    if (i < 0) throw new ToolError(EXIT.FAILED, `table ${table}: primary-key column ${k} is not exported`);
    return `${qid(k)} = ${lits[i]}`;
  }).join(' AND ')};`;

  // Smallest text values first: each keeps its whole literal while it fits, the rest are split.
  const order = [...textIdx].sort((a, b) => utf8Bytes(lits[a]) - utf8Bytes(lits[b]) || a - b);
  const chosen = [...minimal];
  let used = base;
  const appends = [];
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    const room = STATEMENT_MAX_BYTES - 1 - used + 2; // the '' placeholder already counted 2 bytes
    const reserve = (order.length - k - 1) * 8; // later columns keep at least a short first part
    const whole = utf8Bytes(lits[i]);
    if (whole <= room - reserve) {
      chosen[i] = lits[i];
      used += whole - 2;
      continue;
    }
    const col = columns[i];
    const head = `UPDATE ${qid(table)} SET ${qid(col.name)} = ${qid(col.name)} || `;
    const partBudget = STATEMENT_MAX_BYTES - 1 - utf8Bytes(head) - utf8Bytes(where);
    if (partBudget < 64) throw new ToolError(EXIT.FAILED, `table ${table}: the key of a long row leaves no room for appends`);
    const firstBudget = Math.max(3, Math.min(room - reserve, partBudget));
    const parts = splitText(stored[col.name], firstBudget, partBudget);
    chosen[i] = textLiteral(parts[0]);
    used += utf8Bytes(chosen[i]) - 2;
    for (const p of parts.slice(1)) appends.push(`${head}${textLiteral(p)}${where}`);
  }
  const insert = render(chosen);
  if (utf8Bytes(insert) >= STATEMENT_MAX_BYTES) throw new ToolError(EXIT.FAILED, `table ${table}: a row does not fit one statement`);
  for (const a of appends) if (utf8Bytes(a) >= STATEMENT_MAX_BYTES) throw new ToolError(EXIT.FAILED, `table ${table}: an append does not fit one statement`);
  return [insert, ...appends];
}

/**
 * Packs statement groups (one group per row) into file bodies of at most FILE_MAX_BYTES, each starting with
 * FILE_HEADER. A group stays in one file whenever it fits one; a group larger than a whole file (a row whose text
 * needs more than about 2 MB of appends) starts a new file and continues statement by statement in the next ones.
 * Its appends are independent UPDATEs of the row its INSERT wrote in an earlier file of the same table, and after any
 * failure the reload is re-run from the start, so the split never leaves a partial row behind.
 * @param {Iterable<string[]>} groups
 * @returns {string[]} file bodies
 */
export function packFiles(groups) {
  const files = [];
  const headerBytes = utf8Bytes(FILE_HEADER);
  let cur = FILE_HEADER;
  let curBytes = headerBytes;
  let statements = 0;
  const flush = () => {
    files.push(cur);
    cur = FILE_HEADER;
    curBytes = headerBytes;
    statements = 0;
  };
  const append = (text, bytes, n) => {
    cur += text;
    curBytes += bytes;
    statements += n;
  };
  for (const g of groups) {
    const text = g.map((s) => `${s}\n`).join('');
    const bytes = utf8Bytes(text);
    if (statements > 0 && curBytes + bytes > FILE_MAX_BYTES) flush();
    if (curBytes + bytes <= FILE_MAX_BYTES) {
      append(text, bytes, g.length);
      continue;
    }
    for (const s of g) {
      const line = `${s}\n`;
      const b = utf8Bytes(line);
      if (headerBytes + b > FILE_MAX_BYTES) throw new ToolError(EXIT.FAILED, 'a statement does not fit one SQL file');
      if (statements > 0 && curBytes + b > FILE_MAX_BYTES) flush();
      append(line, b, 1);
    }
  }
  if (statements > 0) files.push(cur);
  return files;
}

/** True for a reference that the database clears when the referenced row goes (ON DELETE SET NULL). */
const clearedOnDelete = (fk) => String(fk.onDelete ?? '').toUpperCase() === 'SET NULL';

/**
 * Statements for the rows the reset keeps because a kept table references them (keptParents) but that the export
 * does not contain. The import never writes such a row, so without these statements it would survive every reload.
 *  - A SET NULL reference (feature_flags.updated_by → auth_users) to a row outside the export is cleared first in
 *    the reset, as a deletion of that row in the source clears it; the row then goes with the other unreferenced rows.
 *  - Any other reference (feature_flags.tenant_id → tenants, NO ACTION) cannot be cleared and keeps its row: `checks`
 *    count those rows, import.mjs refuses before the reset when one exists (only for references from tables the
 *    reset never empties, whose rows are already final then) and verify.mjs reports them.
 * Each statement lists the exported values literally and must stay below STATEMENT_MAX_BYTES (about 2,000 uuid keys);
 * a larger export fails the transform with the table named.
 * @param {Map<string, Array<{from: string, fk: object}>>} kept parent table → the references that keep its rows
 * @param {(table: string, column: string) => readonly string[]} exportedLiterals distinct SQL literals of the
 *   exported values of a referenced column
 * @returns {{clears: string[], checks: Array<{table: string, reference: string, before_import: boolean, sql: string}>}}
 */
export function keptRowStatements(kept, exportedLiterals) {
  const clears = [];
  const checks = [];
  const fits = (table, n, sql) => {
    if (utf8Bytes(sql) >= STATEMENT_MAX_BYTES) throw new ToolError(EXIT.FAILED, `table ${table}: ${n} exported keys do not fit one statement of the kept-row cleanup`);
    return sql;
  };
  for (const table of [...kept.keys()].sort()) {
    for (const { from, fk } of kept.get(table)) {
      if (fk.columns.length !== 1 || fk.refColumns.length !== 1) throw new ToolError(EXIT.FAILED, `table ${table}: a composite reference from a kept table is not supported`);
      const [column] = fk.columns;
      const [refColumn] = fk.refColumns;
      const lits = exportedLiterals(table, refColumn);
      if (clearedOnDelete(fk)) {
        const notIn = lits.length ? ` AND ${qid(column)} NOT IN (${lits.join(', ')})` : '';
        clears.push(fits(table, lits.length, `UPDATE ${qid(from)} SET ${qid(column)} = NULL WHERE ${qid(column)} IS NOT NULL${notIn};`));
        continue;
      }
      const notIn = lits.length ? ` AND "p".${qid(refColumn)} NOT IN (${lits.join(', ')})` : '';
      checks.push({
        table,
        reference: `${from}.${column}`,
        before_import: !kept.has(from),
        sql: fits(table, lits.length, `SELECT count(*) AS "n" FROM ${qid(table)} AS "p" WHERE EXISTS (SELECT 1 FROM ${qid(from)} AS "k" WHERE "k".${qid(column)} = "p".${qid(refColumn)})${notIn}`),
      });
    }
  }
  return { clears, checks };
}

/**
 * The reset file: the `clears` of keptRowStatements, then DELETE FROM every emptied table in reverse FK order. A
 * table whose rows a kept table references keeps exactly those rows (NOT EXISTS over each referencing FK); its import
 * is an upsert.
 * @param {readonly string[]} reverseOrder children before parents
 * @param {Map<string, Array<{from: string, fk: object}>>} kept
 * @param {readonly string[]} [clears]
 */
export function resetSql(reverseOrder, kept, clears = []) {
  const lines = [FILE_HEADER.trimEnd(), ...clears];
  for (const t of reverseOrder) {
    const refs = kept.get(t);
    if (!refs?.length) {
      lines.push(`DELETE FROM ${qid(t)};`);
      continue;
    }
    const conds = refs.map(({ from, fk }) => {
      const on = fk.columns.map((c, i) => `"k".${qid(c)} = ${qid(t)}.${qid(fk.refColumns[i])}`).join(' AND ');
      return `NOT EXISTS (SELECT 1 FROM ${qid(from)} AS "k" WHERE ${on})`;
    });
    lines.push(`DELETE FROM ${qid(t)} WHERE ${conds.join(' AND ')};`);
  }
  return `${lines.join('\n')}\n`;
}
