// Row transform of the data move (PHASE7_SPEC.md §4.18 transform, §4.3): exported rows → stored values of the D1
// schema through the same codecs as the engine, the storage URL rewrite, the one-off customer linking (F7-11 b), and
// the SQL statements of each table. Pure functions over rows; transform.mjs does the file work.
import { EXIT, ToolError } from './cli.mjs';
import { TableChecksum } from './checksum.mjs';
import { AUTH_USERS_TABLE, columnMap, selfReferences } from './model.mjs';
import { rowStatements, qid } from './sqlgen.mjs';

/** Path of a public object URL on the project host and on the new origin. */
export const PUBLIC_OBJECT_PATH = '/storage/v1/object/public/';
/** Columns of `auth.users` the export reads (§4.18; `deleted_at` keeps a soft-deleted account deleted). */
export const AUTH_EXPORT_COLUMNS = Object.freeze(['id', 'email', 'encrypted_password', 'email_confirmed_at', 'confirmed_at', 'last_sign_in_at', 'raw_user_meta_data', 'raw_app_meta_data', 'created_at', 'updated_at', 'deleted_at']);

const ARRAY_KINDS = new Set(['json', 'text_array', 'int_array', 'uuid_array']);

/** `P7_PUBLIC_ORIGIN` (default the production site): an http(s) origin without a path. */
export function publicOrigin(value, fallback) {
  const v = value === undefined || value === '' ? fallback : value;
  if (!/^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/.test(v)) throw new ToolError(EXIT.REFUSED, 'P7_PUBLIC_ORIGIN must be an origin such as https://www.example.eu (no path)');
  return v;
}

/** Occurrences of `needle` in `s`. */
function countOf(s, needle) {
  let n = 0;
  for (let i = s.indexOf(needle); i >= 0; i = s.indexOf(needle, i + needle.length)) n += 1;
  return n;
}

/**
 * Walks the strings of a value (text, or JSON values and arrays recursively; object keys are left unchanged) and
 * returns the value with `from` replaced by `to`, plus the replacement count, the remaining-host count and whether a
 * NUL character occurs.
 */
export function rewriteStrings(v, { from, to, host }) {
  const acc = { replaced: 0, remaining: 0, nul: false };
  const walk = (x) => {
    if (typeof x === 'string') {
      if (x.includes('\u0000')) acc.nul = true;
      let s = x;
      const n = countOf(s, from);
      if (n) {
        s = s.split(from).join(to);
        acc.replaced += n;
      }
      acc.remaining += countOf(s, host);
      return s;
    }
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object') {
      const o = {};
      for (const [k, val] of Object.entries(x)) {
        if (k.includes('\u0000')) acc.nul = true;
        o[k] = walk(val);
      }
      return o;
    }
    return x;
  };
  const value = walk(v);
  return { value, ...acc };
}

/**
 * Decoded form of an exported row for the checksum of the export manifest: each column encoded and decoded by the
 * codecs (so the export, the transform and the read-back agree on one form); a value the codecs refuse keeps its
 * exported form here (the transform then reports it).
 */
export function decodedExportRow(colMap, columns, row, codec) {
  const out = {};
  for (const name of columns) {
    const v = row[name] === undefined ? null : row[name];
    const col = colMap.get(name);
    if (!col) {
      out[name] = v;
      continue;
    }
    try {
      out[name] = codec.decodeValue(col, codec.encodeValue(col, v));
    } catch {
      out[name] = v;
    }
  }
  return out;
}

/** Exported column names of a table in schema column order; a key without a column fails (table and key named). */
export function exportedColumns(table, tableMeta, keys) {
  const known = new Set(tableMeta.columns.map((c) => c.name));
  for (const k of keys) {
    if (!known.has(k)) throw new ToolError(EXIT.FAILED, `table ${table}: exported key ${k} has no column in the schema`);
  }
  const present = new Set(keys);
  return tableMeta.columns.map((c) => c.name).filter((n) => present.has(n));
}

/** lower() of an e-mail value as Postgres compares it (no trim), or null. */
const lowerEmail = (e) => (typeof e === 'string' && e !== '' ? e.toLowerCase() : null);
/** The account form of an address (§4.9.1: trimmed, lower-case), or null. */
const accountEmail = (e) => (typeof e === 'string' ? lowerEmail(e.trim()) : null);

/**
 * The one-off linking of F7-11 (b): unlinked customers rows whose lower(email) equals the e-mail of an exported
 * account that is not a production-partner address get that account's id. A deleted account (deleted_at set) links
 * nothing; partner addresses are compared in the account form, so a partner address never links in any spelling.
 * @param {Array<Record<string, unknown>>} authUsers exported auth users (id, email, deleted_at)
 * @param {Array<Record<string, unknown>>} partners exported production_partners rows (email)
 * @returns {(row: Record<string, unknown>) => string | null} the user id to set, or null
 */
export function customerLinker(authUsers, partners) {
  const partnerEmails = new Set(partners.map((p) => accountEmail(p.email)).filter(Boolean));
  const byEmail = new Map();
  for (const u of authUsers) {
    if (u.deleted_at !== null && u.deleted_at !== undefined) continue;
    const e = accountEmail(u.email);
    if (e && !partnerEmails.has(e)) byEmail.set(e, u.id);
  }
  return (row) => {
    if (row.user_id !== null && row.user_id !== undefined) return null;
    const e = lowerEmail(row.email);
    return e ? byEmail.get(e) ?? null : null;
  };
}

/** auth.users export row → auth_users row (§4.9.1: e-mail stored lower-case and trimmed; NOT NULL columns filled). */
export function authUserRow(u, tableMeta) {
  const cols = columnMap(tableMeta);
  const out = { ...u };
  if (typeof out.email === 'string') out.email = out.email.trim().toLowerCase();
  if (out.encrypted_password === null || out.encrypted_password === undefined) out.encrypted_password = '';
  for (const k of ['raw_app_meta_data', 'raw_user_meta_data']) {
    if ((out[k] === null || out[k] === undefined) && cols.get(k)?.default?.kind === 'literal') out[k] = cols.get(k).default.json;
  }
  return out;
}

/**
 * Transforms the rows of one table into statement groups, the expected checksum and counters.
 * @param {object} p
 * @param {string} p.table D1 table name
 * @param {object} p.tableMeta TableMeta
 * @param {readonly string[]} p.columns exported columns in schema order
 * @param {Array<Record<string, unknown>>} p.rows exported rows, in export order
 * @param {object} p.codec
 * @param {{from: string, to: string, host: string}} p.rewrite
 * @param {boolean} p.upsert
 * @param {((row: Record<string, unknown>) => string | null) | null} [p.link] customers only
 * @param {readonly string[]} [p.keyColumns] columns whose exported values the reset's kept-row statements list
 * @returns {{groups: string[][], checksum: string, rows: number, rewrites: Record<string, number>, remaining: Record<string, number>, linked: number, keys: Record<string, string[]>}}
 */
export function transformTable({ table, tableMeta, columns, rows, codec, rewrite, upsert, link = null, keyColumns = [] }) {
  const cols = columnMap(tableMeta);
  const colMetas = columns.map((n) => cols.get(n));
  const rewrites = {};
  const remaining = {};
  let linked = 0;
  const storedRows = rows.map((raw) => {
    const row = table === AUTH_USERS_TABLE ? authUserRow(raw, tableMeta) : { ...raw };
    if (link) {
      const uid = link(row);
      if (uid) {
        row.user_id = uid;
        linked += 1;
      }
    }
    const stored = {};
    for (const col of colMetas) {
      let v = row[col.name] === undefined ? null : row[col.name];
      if (v !== null && (col.kind === 'text' || ARRAY_KINDS.has(col.kind))) {
        const r = rewriteStrings(v, rewrite);
        if (r.nul) throw new ToolError(EXIT.FAILED, `table ${table} column ${col.name}: a NUL character cannot be imported`);
        if (r.replaced) rewrites[col.name] = (rewrites[col.name] ?? 0) + r.replaced;
        if (r.remaining) remaining[col.name] = (remaining[col.name] ?? 0) + r.remaining;
        v = r.value;
      }
      try {
        stored[col.name] = codec.encodeValue(col, v);
      } catch (e) {
        const code = typeof e?.code === 'string' ? ` (${e.code})` : '';
        throw new ToolError(EXIT.FAILED, `table ${table} column ${col.name}: a value does not convert to its column type${code}`);
      }
      const s = stored[col.name];
      if (s === null && col.nullable === false) {
        // SQLite does not put a DEFAULT in place of an explicit NULL: the import would stop with NOT NULL.
        throw new ToolError(EXIT.FAILED, `table ${table} column ${col.name}: a NULL in a NOT NULL column`);
      }
      if (col.maxLength !== undefined && typeof s === 'string' && [...s].length > col.maxLength) {
        throw new ToolError(EXIT.FAILED, `table ${table} column ${col.name}: a value is longer than ${col.maxLength} characters`);
      }
    }
    return stored;
  });
  if (table === AUTH_USERS_TABLE) {
    // auth_users_email_key: addresses that differ only in case or surrounding spaces collide once stored lower-case.
    const seen = new Set();
    let duplicates = 0;
    for (const r of storedRows) {
      if (typeof r.email !== 'string') continue;
      if (seen.has(r.email)) duplicates += 1;
      seen.add(r.email);
    }
    if (duplicates) throw new ToolError(EXIT.FAILED, `table ${table}: ${duplicates} accounts share an e-mail address once it is trimmed and lower-cased; merge them in the source first`);
  }

  const checksum = new TableChecksum(columns, tableMeta.primaryKey);
  for (const stored of storedRows) {
    const decoded = {};
    for (const col of colMetas) decoded[col.name] = codec.decodeValue(col, stored[col.name]);
    checksum.add(decoded);
  }

  // Exported values of the columns a kept table references (distinct SQL literals, export order).
  const keys = {};
  for (const c of keyColumns) {
    if (!columns.includes(c)) throw new ToolError(EXIT.FAILED, `table ${table}: column ${c}, which a kept table references, is not exported`);
    const seen = new Set();
    for (const r of storedRows) if (r[c] !== null && r[c] !== undefined) seen.add(codec.sqlLiteral(cols.get(c), r[c]));
    keys[c] = [...seen];
  }

  // Self-references to a row later in the export order: inserted as NULL, set after every row of the table.
  const fixups = [];
  const selfRefs = selfReferences({ tables: { [table]: tableMeta } }, table).filter((fk) => fk.columns.every((c) => cols.has(c) && columns.includes(c)));
  if (selfRefs.length) {
    const pkOf = (r, keyCols) => JSON.stringify(keyCols.map((c) => r[c]));
    for (const fk of selfRefs) {
      const position = new Map(storedRows.map((r, i) => [pkOf(r, fk.refColumns), i]));
      storedRows.forEach((r, i) => {
        if (fk.columns.some((c) => r[c] === null)) return;
        const target = position.get(pkOf(r, fk.columns));
        if (target === undefined || target <= i) return;
        if (fk.columns.some((c) => !cols.get(c).nullable)) throw new ToolError(EXIT.FAILED, `table ${table}: a forward self-reference in a NOT NULL column cannot be imported`);
        const sets = fk.columns.map((c) => `${qid(c)} = ${codec.sqlLiteral(cols.get(c), r[c])}`).join(', ');
        const where = tableMeta.primaryKey.map((k) => `${qid(k)} = ${codec.sqlLiteral(cols.get(k), r[k])}`).join(' AND ');
        fixups.push(`UPDATE ${qid(table)} SET ${sets} WHERE ${where};`);
        storedRows[i] = { ...r, ...Object.fromEntries(fk.columns.map((c) => [c, null])) };
      });
    }
  }

  const groups = storedRows.map((stored) => rowStatements({
    table, columns: colMetas, stored, literal: (c, v) => codec.sqlLiteral(c, v), primaryKey: tableMeta.primaryKey, upsert,
  }));
  if (fixups.length) groups.push(fixups);
  return { groups, checksum: checksum.digest(), rows: storedRows.length, rewrites, remaining, linked, keys };
}
