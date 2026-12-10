// Table checksums of the data move (PHASE7_SPEC.md §4.18, "Checksums"):
//   canonical line = JSON.stringify of the decoded row with keys in schema column order;
//   lines sorted by their primary-key values compared as UTF-8 byte strings (never by the order a database returned
//   them, so the source collation and SQLite's BINARY order give the same result; tables without a primary key sort
//   by the whole line); then SHA-256 over the sorted lines, each followed by "\n".
import { createHash } from 'node:crypto';

/** Canonical line of one decoded row: only `columns`, in that order (absent keys are written as null). */
export function canonicalLine(row, columns) {
  const o = {};
  for (const c of columns) o[c] = row[c] === undefined ? null : row[c];
  return JSON.stringify(o);
}

/** The text form of one key value (numbers and booleans by their JSON text). */
function keyText(v) {
  if (v === null || v === undefined) return '';
  return typeof v === 'string' ? v : JSON.stringify(v);
}

/** Buffers of the primary-key values of `row`, compared element by element. */
export function sortKey(row, primaryKey) {
  return primaryKey.map((c) => Buffer.from(keyText(row[c]), 'utf8'));
}

function compareKeys(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const c = Buffer.compare(a[i], b[i]);
    if (c) return c;
  }
  return a.length - b.length;
}

/**
 * Accumulates the rows of one table and yields its checksum. Rows are kept as (sort key, line) pairs only.
 */
export class TableChecksum {
  /**
   * @param {readonly string[]} columns schema column order of the compared columns
   * @param {readonly string[]} primaryKey empty for a table without a primary key
   */
  constructor(columns, primaryKey) {
    this.columns = columns;
    this.primaryKey = primaryKey;
    this.entries = [];
  }

  /** Adds one decoded row. */
  add(row) {
    const line = canonicalLine(row, this.columns);
    const key = this.primaryKey.length ? sortKey(row, this.primaryKey) : [Buffer.from(line, 'utf8')];
    this.entries.push({ key, line });
  }

  get rows() {
    return this.entries.length;
  }

  /** SHA-256 (hex) over the sorted lines. */
  digest() {
    const sorted = [...this.entries].sort((a, b) => compareKeys(a.key, b.key) || Buffer.compare(Buffer.from(a.line), Buffer.from(b.line)));
    const h = createHash('sha256');
    for (const e of sorted) h.update(`${e.line}\n`, 'utf8');
    return h.digest('hex');
  }
}

/** Checksum of an array of decoded rows (convenience for tests and small tables). */
export function tableChecksum(rows, columns, primaryKey) {
  const t = new TableChecksum(columns, primaryKey);
  for (const r of rows) t.add(r);
  return t.digest();
}

/** SHA-256 (hex) of one canonical line: the row hash of diff.mjs. */
export function rowHash(row, columns) {
  return createHash('sha256').update(canonicalLine(row, columns), 'utf8').digest('hex');
}

/** The primary-key identity of a row as one string (diff.mjs): the JSON array of its key texts. */
export function keyIdentity(row, primaryKey, columns) {
  return primaryKey.length ? JSON.stringify(primaryKey.map((c) => keyText(row[c]))) : canonicalLine(row, columns);
}
