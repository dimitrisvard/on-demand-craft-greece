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
 * Packs statement groups (one group per row; a group never spans two files) into file bodies of at most
 * FILE_MAX_BYTES, each starting with FILE_HEADER.
 * @param {Iterable<string[]>} groups
 * @returns {string[]} file bodies
 */
export function packFiles(groups) {
  const files = [];
  let cur = FILE_HEADER;
  let curBytes = utf8Bytes(FILE_HEADER);
  let rows = 0;
  for (const g of groups) {
    const text = g.map((s) => `${s}\n`).join('');
    const bytes = utf8Bytes(text);
    if (rows > 0 && curBytes + bytes > FILE_MAX_BYTES) {
      files.push(cur);
      cur = FILE_HEADER;
      curBytes = utf8Bytes(FILE_HEADER);
      rows = 0;
    }
    cur += text;
    curBytes += bytes;
    rows += 1;
  }
  if (rows > 0) files.push(cur);
  return files;
}

/**
 * The reset file: DELETE FROM every emptied table in reverse FK order. A table whose rows a kept table references
 * keeps exactly those rows (NOT EXISTS over each referencing FK); its import is an upsert.
 * @param {readonly string[]} reverseOrder children before parents
 * @param {Map<string, Array<{from: string, fk: object}>>} kept
 */
export function resetSql(reverseOrder, kept) {
  const lines = [FILE_HEADER.trimEnd()];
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
