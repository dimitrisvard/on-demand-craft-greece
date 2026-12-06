// Type mapping and defaults of PHASE7_SPEC.md §4.3.1 and §4.3.4: Postgres column type -> ColumnKind, SQLite
// declaration and the CHECK the type needs; Postgres default text -> DefaultSpec and SQLite DEFAULT clause.
import { fail, qid, qstr } from './util.mjs';

/**
 * @param {string} pgType format_type() text, e.g. 'numeric(10,2)', 'timestamp with time zone', 'text[]', 'app_role'
 * @param {Record<string, string[]>} enums enum name -> labels
 * @returns {{kind: string, sqlite: string, maxLength?: number, precision?: number, scale?: number, enumName?: string, enumValues?: string[]}}
 */
export function mapType(pgType, enums) {
  let m;
  if ((m = /^numeric\((\d+),(\d+)\)$/.exec(pgType))) return { kind: 'real', sqlite: 'REAL', precision: Number(m[1]), scale: Number(m[2]) };
  if (pgType === 'numeric') return { kind: 'real', sqlite: 'REAL' };
  if ((m = /^character varying\((\d+)\)$/.exec(pgType))) return { kind: 'text', sqlite: 'TEXT', maxLength: Number(m[1]) };
  switch (pgType) {
    case 'text':
    case 'character varying':
      return { kind: 'text', sqlite: 'TEXT' };
    case 'uuid':
      return { kind: 'uuid', sqlite: 'TEXT' };
    case 'integer':
    case 'smallint':
      return { kind: 'int', sqlite: 'INTEGER' };
    case 'bigint':
      return { kind: 'bigint', sqlite: 'INTEGER' };
    case 'boolean':
      return { kind: 'bool', sqlite: 'INTEGER' };
    case 'timestamp with time zone':
      return { kind: 'timestamptz', sqlite: 'TEXT' };
    case 'date':
      return { kind: 'date', sqlite: 'TEXT' };
    case 'time without time zone':
      return { kind: 'time', sqlite: 'TEXT' };
    case 'jsonb':
    case 'json':
      return { kind: 'json', sqlite: 'TEXT' };
    case 'text[]':
    case 'character varying[]':
      return { kind: 'text_array', sqlite: 'TEXT' };
    case 'integer[]':
    case 'smallint[]':
      return { kind: 'int_array', sqlite: 'TEXT' };
    case 'uuid[]':
      return { kind: 'uuid_array', sqlite: 'TEXT' };
    default:
      break;
  }
  if (Object.hasOwn(enums, pgType)) return { kind: 'enum', sqlite: 'TEXT', enumName: pgType, enumValues: [...enums[pgType]] };
  fail(`unsupported column type ${JSON.stringify(pgType)}`);
}

/**
 * CHECK body the type needs (§4.3.1), or null. Wrapped `(c IS NULL OR …)` for nullable columns.
 * @returns {{suffix: string, sql: string} | null}
 */
export function typeCheck(col) {
  const c = qid(col.name);
  let body = null;
  let suffix = null;
  if (col.maxLength !== undefined) { body = `length(${c}) <= ${col.maxLength}`; suffix = 'length'; }
  else if (col.kind === 'bool') { body = `${c} IN (0, 1)`; suffix = 'bool'; }
  else if (col.kind === 'json') { body = `json_valid(${c})`; suffix = 'json'; }
  else if (col.kind === 'text_array' || col.kind === 'int_array' || col.kind === 'uuid_array') {
    body = `json_valid(${c}) AND json_type(${c}) = 'array'`;
    suffix = 'array';
  } else if (col.kind === 'enum') { body = `${c} IN (${col.enumValues.map(qstr).join(', ')})`; suffix = 'enum'; }
  if (body === null) return null;
  return { suffix, sql: col.nullable ? `${c} IS NULL OR (${body})` : body };
}

// ----- defaults ---------------------------------------------------------------------------------------------------

/** SQLite expression of a random v4 UUID (raw SQL paths only; the engine generates ids with crypto.randomUUID()). */
export const UUID_V4_SQL =
  "(lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || " +
  "substr('89ab89ab89ab89ab', instr('0123456789ABCDEF', substr(hex(randomblob(1)), 1, 1)), 1) || " +
  "substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))))";

/** Canonical timestamp of now (§4.3.2): milliseconds, trailing zeros and a bare '.' trimmed, '+00:00'. */
export const NOW_SQL = "(rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00')";

export const CURRENT_DATE_SQL = "(strftime('%Y-%m-%d', 'now'))";

/** Postgres array literal text such as {} or {1,2,3} or {a,"b c"} -> JS array of strings (NULL -> null). */
export function parsePgArray(text) {
  if (!text.startsWith('{') || !text.endsWith('}')) fail(`not an array literal ${JSON.stringify(text)}`);
  const inner = text.slice(1, -1);
  if (inner === '') return [];
  const out = [];
  let i = 0;
  while (i <= inner.length) {
    if (inner[i] === '"') {
      let s = '';
      let j = i + 1;
      for (;;) {
        if (j >= inner.length) fail(`unterminated element in ${JSON.stringify(text)}`);
        if (inner[j] === '\\') { s += inner[j + 1]; j += 2; continue; }
        if (inner[j] === '"') break;
        s += inner[j++];
      }
      out.push(s);
      i = j + 1;
    } else {
      let j = inner.indexOf(',', i);
      if (j < 0) j = inner.length;
      const raw = inner.slice(i, j).trim();
      if (raw.includes('{') || raw.includes('}')) fail(`nested arrays are not supported: ${JSON.stringify(text)}`);
      out.push(raw.toUpperCase() === 'NULL' ? null : raw);
      i = j;
    }
    if (i < inner.length && inner[i] !== ',') fail(`unexpected text in array literal ${JSON.stringify(text)}`);
    i++;
  }
  return out;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A literal default value of a column kind -> {sql, json}. */
export function literalDefault(col, value) {
  switch (col.kind) {
    case 'bool':
      if (typeof value !== 'boolean') fail(`default of ${col.name} must be a boolean`);
      return { kind: 'literal', sql: value ? '1' : '0', json: value };
    case 'int':
    case 'bigint':
      if (!Number.isSafeInteger(value)) fail(`default of ${col.name} must be an integer`);
      return { kind: 'literal', sql: String(value), json: value };
    case 'real':
      if (typeof value !== 'number' || !Number.isFinite(value)) fail(`default of ${col.name} must be a number`);
      return { kind: 'literal', sql: String(value), json: value };
    case 'json':
      return { kind: 'literal', sql: qstr(JSON.stringify(value)), json: value };
    case 'text_array':
    case 'uuid_array':
    case 'int_array':
      if (!Array.isArray(value)) fail(`default of ${col.name} must be an array`);
      return { kind: 'literal', sql: qstr(JSON.stringify(value)), json: value };
    case 'uuid':
      if (typeof value !== 'string' || !UUID_RE.test(value)) fail(`default of ${col.name} must be a lower-case uuid`);
      return { kind: 'literal', sql: qstr(value), json: value };
    case 'enum':
      if (!col.enumValues.includes(value)) fail(`default of ${col.name} is not a label of ${col.enumName}`);
      return { kind: 'literal', sql: qstr(value), json: value };
    case 'time':
      if (typeof value !== 'string' || !/^\d{2}:\d{2}:\d{2}(\.\d{1,6})?$/.test(value)) fail(`default of ${col.name} must be HH:MM:SS`);
      return { kind: 'literal', sql: qstr(value), json: value };
    case 'date':
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(`default of ${col.name} must be YYYY-MM-DD`);
      return { kind: 'literal', sql: qstr(value), json: value };
    case 'text':
      if (typeof value !== 'string') fail(`default of ${col.name} must be a string`);
      return { kind: 'literal', sql: qstr(value), json: value };
    default:
      fail(`no literal default for ${col.kind} column ${col.name}`);
  }
}

/**
 * Postgres default text (pg_get_expr) -> DefaultSpec, or null for no default.
 * @param {{name: string, kind: string, enumValues?: string[], enumName?: string}} col
 * @param {string|null} text
 * @param {string|null} identity 'ALWAYS' | 'BY DEFAULT' | null
 */
export function parseDefault(col, text, identity) {
  if (identity) return { kind: 'identity' };
  if (text === null || text === undefined) return null;
  const t = text.trim();
  if (/^nextval\('[A-Za-z0-9_."]+'::regclass\)$/.test(t)) return { kind: 'identity' };
  if (t === 'gen_random_uuid()' || t === 'extensions.uuid_generate_v4()' || t === 'uuid_generate_v4()') {
    if (col.kind !== 'uuid') fail(`uuid default on ${col.kind} column ${col.name}`);
    return { kind: 'uuid' };
  }
  if (t === 'now()' || t === 'CURRENT_TIMESTAMP' || t === "timezone('utc'::text, now())") {
    if (col.kind !== 'timestamptz') fail(`now() default on ${col.kind} column ${col.name}`);
    return { kind: 'now' };
  }
  if (t === 'CURRENT_DATE') {
    if (col.kind !== 'date') fail(`CURRENT_DATE default on ${col.kind} column ${col.name}`);
    return { kind: 'current_date' };
  }
  if (/^NULL(::[a-z ]+(\(\d+(,\d+)?\))?(\[\])?)?$/.test(t)) return null;
  if (t === 'true' || t === 'false') return literalDefault(col, t === 'true');
  let m;
  if ((m = /^\(?(-?\d+(?:\.\d+)?)\)?(?:::(?:numeric|integer|bigint|smallint|real|double precision))?$/.exec(t))) {
    const n = Number(m[1]);
    if (col.kind === 'int' || col.kind === 'bigint') {
      if (!Number.isInteger(n)) fail(`fractional default ${t} on integer column ${col.name}`);
      return literalDefault(col, n);
    }
    if (col.kind === 'real') return literalDefault(col, n);
    fail(`numeric default ${t} on ${col.kind} column ${col.name}`);
  }
  if ((m = /^'((?:[^']|'')*)'(?:::([a-z_ ]+(?:\(\d+(?:,\d+)?\))?(?:\[\])?))?$/.exec(t))) {
    const s = m[1].replaceAll("''", "'");
    switch (col.kind) {
      case 'json': {
        let v;
        try { v = JSON.parse(s); } catch { fail(`default of ${col.name} is not JSON: ${t}`); }
        return literalDefault(col, v);
      }
      case 'text_array':
      case 'uuid_array':
        return literalDefault(col, parsePgArray(s));
      case 'int_array':
        return literalDefault(col, parsePgArray(s).map((x) => {
          if (x === null || !/^-?\d+$/.test(x)) fail(`default of ${col.name} is not an integer array: ${t}`);
          return Number(x);
        }));
      case 'bool': {
        const b = { t: true, true: true, f: false, false: false }[s.toLowerCase()];
        if (b === undefined) fail(`default of ${col.name} is not a boolean: ${t}`);
        return literalDefault(col, b);
      }
      case 'int':
      case 'bigint':
      case 'real': {
        if (!/^-?\d+(\.\d+)?$/.test(s)) fail(`default of ${col.name} is not a number: ${t}`);
        return parseDefault(col, s, null);
      }
      default:
        return literalDefault(col, s);
    }
  }
  fail(`unrecognised default ${JSON.stringify(text)} of column ${col.name}`);
}

/** SQLite DEFAULT clause body of a DefaultSpec, or null. */
export function defaultSql(spec) {
  if (!spec) return null;
  switch (spec.kind) {
    case 'literal': return spec.sql;
    case 'uuid': return UUID_V4_SQL;
    case 'now': return NOW_SQL;
    case 'current_date': return CURRENT_DATE_SQL;
    case 'identity': return null;
    default: fail(`internal: unknown default kind ${spec.kind}`);
  }
}
