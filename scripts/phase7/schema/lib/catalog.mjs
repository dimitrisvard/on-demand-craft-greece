// The live structure snapshot (PHASE7_SPEC.md §4.3.5, §4.3.7): read-only catalog queries of the public schema and the
// stripping to structure only. Kept: tables, columns, types, defaults, PK, UNIQUE, FK, CHECK, indexes, enums,
// sequences without last_value, the view definition. Dropped: row counts, sizes, policies, grants, triggers,
// function bodies, comments and every note on how a table is configured. The export pre-flight of the data-move tools
// (§4.18) compares the source catalog with the committed snapshot through the same functions.

/** Keys the committed snapshot never contains (§4.3.7). */
export const FORBIDDEN_KEYS = ['row_count', 'total_bytes', 'last_value', 'policy_count', 'policies'];
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;

const COLUMN_KEYS = ['name', 'type', 'is_enum', 'is_array', 'nullable', 'default', 'identity', 'generated'];
const FK_KEYS = ['name', 'columns', 'ref_schema', 'ref_table', 'ref_columns', 'on_delete', 'on_update'];
const INDEX_KEYS = ['name', 'definition', 'unique', 'method', 'partial', 'expression'];
const SEQUENCE_KEYS = ['schema', 'name', 'data_type', 'start', 'increment', 'owned_by', 'kind'];

function pick(obj, keys) {
  const out = {};
  for (const k of keys) out[k] = obj[k] === undefined ? null : obj[k];
  return out;
}

const byNameKey = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

function sortedObject(obj, mapValue) {
  const out = {};
  for (const k of Object.keys(obj ?? {}).sort()) out[k] = mapValue(obj[k], k);
  return out;
}

/**
 * Raw catalog shape (as `assembleCatalog` builds it, or a dump of the same shape) -> committed structure.
 * Deterministic: maps sorted by name, lists sorted by name (columns keep their position).
 */
export function stripStructure(raw) {
  if (!raw || typeof raw !== 'object' || !raw.tables) throw new Error('not a catalog dump: no tables');
  const capturedAt = raw.captured_at ?? raw.meta?.captured_at ?? null;
  return {
    format: 'p7-live-structure/1',
    schema: raw.schema ?? raw.meta?.schema ?? 'public',
    captured_at: capturedAt,
    tables: sortedObject(raw.tables, (t) => ({
      columns: t.columns.map((c) => pick(c, COLUMN_KEYS)),
      primary_key: t.primary_key ? { name: t.primary_key.name, columns: [...t.primary_key.columns] } : null,
      unique_constraints: (t.unique_constraints ?? []).map((u) => ({ name: u.name, columns: [...u.columns] })).sort(byNameKey),
      foreign_keys: (t.foreign_keys ?? []).map((f) => pick(f, FK_KEYS)).sort(byNameKey),
      check_constraints: (t.check_constraints ?? []).map((c) => ({ name: c.name, definition: c.definition })).sort(byNameKey),
      indexes: (t.indexes ?? []).map((i) => pick(i, INDEX_KEYS)).sort(byNameKey),
    })),
    views: sortedObject(raw.views, (v) => ({
      columns: v.columns.map((c) => ({ name: c.name, type: c.type, nullable: c.nullable !== false })),
      definition: v.definition,
    })),
    enums: sortedObject(raw.enums, (labels) => [...labels]),
    sequences: (raw.sequences ?? []).map((s) => pick(s, SEQUENCE_KEYS)).sort(byNameKey),
  };
}

/** Findings that make a snapshot unfit for the repository (§4.3.7); empty when it is structure only. */
export function snapshotViolations(structure) {
  const out = [];
  const walk = (v, path) => {
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (FORBIDDEN_KEYS.includes(k)) out.push(`${path}.${k}: key ${k} is not structure`);
        if (k === 'functions') out.push(`${path}.${k}: function definitions are not part of the snapshot`);
        if (k === 'definition' && !/^\.views\.[^.]+$|^\.tables\.[^.]+\.(indexes|check_constraints)\[\d+\]$/.test(path)) {
          out.push(`${path}.definition: only view, index and CHECK definitions are allowed`);
        }
        walk(x, `${path}.${k}`);
      }
      return;
    }
    if (typeof v === 'string' && EMAIL_RE.test(v)) out.push(`${path}: a string shaped like an e-mail address`);
  };
  walk(structure, '');
  return out;
}

// ----- catalog queries (run in one READ ONLY transaction by snapshot.mjs) -----------------------------------------

export const CATALOG_QUERIES = {
  tables: `SELECT c.relname AS table_name
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relkind IN ('r', 'p') ORDER BY c.relname`,
  views: `SELECT c.relname AS view_name, pg_get_viewdef(c.oid, true) AS definition
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = $1 AND c.relkind = 'v' ORDER BY c.relname`,
  columns: `SELECT c.relname AS table_name, a.attnum, a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type,
      (t.typtype = 'e') AS is_enum, (t.typcategory = 'A') AS is_array, NOT a.attnotnull AS nullable,
      CASE WHEN a.attgenerated = '' THEN pg_get_expr(d.adbin, d.adrelid) END AS "default",
      CASE a.attidentity WHEN 'a' THEN 'ALWAYS' WHEN 'd' THEN 'BY DEFAULT' END AS identity,
      CASE a.attgenerated WHEN 's' THEN 'STORED' END AS generated
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_type t ON t.oid = a.atttypid
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE n.nspname = $1 AND c.relkind IN ('r', 'p', 'v') AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY c.relname, a.attnum`,
  constraints: `SELECT c.relname AS table_name, con.conname AS name, con.contype AS type,
      ARRAY(SELECT a.attname FROM unnest(con.conkey) WITH ORDINALITY k(attnum, ord)
            JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum ORDER BY k.ord)::text[] AS columns,
      rn.nspname AS ref_schema, rc.relname AS ref_table,
      ARRAY(SELECT a.attname FROM unnest(con.confkey) WITH ORDINALITY k(attnum, ord)
            JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum ORDER BY k.ord)::text[] AS ref_columns,
      con.confdeltype AS on_delete, con.confupdtype AS on_update, pg_get_constraintdef(con.oid) AS definition
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_class rc ON rc.oid = con.confrelid LEFT JOIN pg_namespace rn ON rn.oid = rc.relnamespace
    WHERE n.nspname = $1 AND con.contype IN ('p', 'u', 'f', 'c')
    ORDER BY c.relname, con.conname`,
  indexes: `SELECT c.relname AS table_name, i.relname AS name, pg_get_indexdef(i.oid) AS definition,
      ix.indisunique AS "unique", am.amname AS method, (ix.indpred IS NOT NULL) AS partial,
      (ix.indexprs IS NOT NULL) AS expression
    FROM pg_index ix
    JOIN pg_class i ON i.oid = ix.indexrelid JOIN pg_class c ON c.oid = ix.indrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_am am ON am.oid = i.relam
    WHERE n.nspname = $1
      AND NOT EXISTS (SELECT 1 FROM pg_constraint con WHERE con.conindid = ix.indexrelid AND con.contype IN ('p', 'u', 'x'))
    ORDER BY c.relname, i.relname`,
  enums: `SELECT t.typname AS enum_name, e.enumlabel AS label
    FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = $1 ORDER BY t.typname, e.enumsortorder`,
  sequences: `SELECT s.schemaname AS schema, s.sequencename AS name, s.data_type::text AS data_type,
      s.start_value AS start, s.increment_by AS increment,
      (SELECT tc.relname || '.' || a.attname FROM pg_depend d
         JOIN pg_class tc ON tc.oid = d.refobjid
         JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
        WHERE d.objid = (quote_ident(s.schemaname) || '.' || quote_ident(s.sequencename))::regclass
          AND d.classid = 'pg_class'::regclass AND d.deptype IN ('a', 'i') LIMIT 1) AS owned_by,
      (SELECT CASE WHEN d.deptype = 'i' THEN 'identity' ELSE 'serial/bigserial default nextval()' END FROM pg_depend d
        WHERE d.objid = (quote_ident(s.schemaname) || '.' || quote_ident(s.sequencename))::regclass
          AND d.classid = 'pg_class'::regclass AND d.deptype IN ('a', 'i') LIMIT 1) AS kind
    FROM pg_sequences s WHERE s.schemaname = $1 ORDER BY s.sequencename`,
};

const FK_ACTION = { a: 'NO ACTION', r: 'RESTRICT', c: 'CASCADE', n: 'SET NULL', d: 'SET DEFAULT' };

/**
 * Rows of CATALOG_QUERIES -> the raw catalog shape that stripStructure() takes.
 * @param {Record<keyof CATALOG_QUERIES, object[]>} rows
 */
export function assembleCatalog(rows, { schema = 'public', capturedAt = null } = {}) {
  const tables = {};
  for (const r of rows.tables) {
    tables[r.table_name] = { columns: [], primary_key: null, unique_constraints: [], foreign_keys: [], check_constraints: [], indexes: [] };
  }
  const views = {};
  for (const r of rows.views) views[r.view_name] = { columns: [], definition: r.definition };
  for (const r of rows.columns) {
    const col = {
      name: r.name, type: r.type, is_enum: r.is_enum === true, is_array: r.is_array === true, nullable: r.nullable === true,
      default: r.default ?? null, identity: r.identity ?? null, generated: r.generated ?? null,
    };
    if (tables[r.table_name]) tables[r.table_name].columns.push(col);
    else if (views[r.table_name]) views[r.table_name].columns.push({ name: col.name, type: col.type, nullable: col.nullable });
  }
  for (const r of rows.constraints) {
    const t = tables[r.table_name];
    if (!t) continue;
    const columns = [...(r.columns ?? [])];
    if (r.type === 'p') t.primary_key = { name: r.name, columns };
    else if (r.type === 'u') t.unique_constraints.push({ name: r.name, columns });
    else if (r.type === 'c') t.check_constraints.push({ name: r.name, definition: r.definition });
    else if (r.type === 'f') {
      t.foreign_keys.push({
        columns, ref_schema: r.ref_schema, ref_table: r.ref_table, ref_columns: [...(r.ref_columns ?? [])],
        on_delete: FK_ACTION[r.on_delete] ?? r.on_delete, on_update: FK_ACTION[r.on_update] ?? r.on_update, name: r.name,
      });
    }
  }
  for (const r of rows.indexes) {
    const t = tables[r.table_name];
    if (!t) continue;
    t.indexes.push({ name: r.name, definition: r.definition, unique: r.unique === true, method: r.method, partial: r.partial === true, expression: r.expression === true });
  }
  const enums = {};
  for (const r of rows.enums) (enums[r.enum_name] ??= []).push(r.label);
  const sequences = rows.sequences.map((s) => ({
    schema: s.schema, name: s.name, data_type: s.data_type, start: Number(s.start), increment: Number(s.increment),
    owned_by: s.owned_by ?? null, kind: s.kind ?? null,
  }));
  return { schema, captured_at: capturedAt, tables, views, enums, sequences };
}

// ----- arguments and connection rules (credentials only from the environment) -------------------------------------

/** True for an argument that carries a credential or a connection string (refused, §4.18 common rules). */
export function credentialShaped(arg) {
  return /postgres(ql)?:\/\//i.test(arg) || /password=/i.test(arg) || /sslkey/i.test(arg) || /[A-Za-z0-9_-]{32,}/.test(arg) || /^--(dsn|key|token)(=|$)/.test(arg);
}

/** Port of a DSN (5432 when absent). */
export function dsnPort(dsn) {
  try {
    const u = new URL(dsn);
    return u.port ? Number(u.port) : 5432;
  } catch {
    const m = /(?:^|\s)port=(\d+)/.exec(dsn);
    return m ? Number(m[1]) : 5432;
  }
}

// pg merges the parsed connection string over the code's options (`Object.assign({}, config, parse(connectionString))`),
// and pg-connection-string turns these parameters into a new `ssl` value: `sslmode=disable` or `ssl=false` gives
// plaintext, `sslmode=no-verify` turns verification off, any of them drops the CA of P7_SOURCE_CA. They are refused.
const TLS_PARAMETERS = ['ssl', 'sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'sslpassword', 'sslcrl', 'sslnegotiation', 'sslcompression', 'sslsni', 'uselibpqcompat'];
const TLS_PARAMETER_RE = /^(ssl[a-z0-9_]*|uselibpqcompat)$/i;

/** Parameter names (never values) of a DSN that would override the tool's TLS settings; names outside the known list print as `ssl*`. */
export function dsnTlsParameters(dsn) {
  const names = new Set();
  const add = (name) => {
    if (!TLS_PARAMETER_RE.test(name)) return;
    const lower = name.toLowerCase();
    names.add(TLS_PARAMETERS.includes(lower) ? lower : 'ssl*');
  };
  // key=value pairs anywhere (libpq form, URL query text): fails closed on a look-alike inside other text
  for (const m of dsn.matchAll(/(?:^|[\s?&;])([A-Za-z][A-Za-z0-9_]*)\s*=/g)) add(m[1]);
  // the URL form as pg-connection-string reads it, with percent-decoded parameter names
  let s = dsn;
  if (/ |%[^a-f0-9]|%[a-f0-9][^a-f0-9]/i.test(s)) s = encodeURI(s).replace(/%25(\d\d)/g, '%$1');
  let url = null;
  try {
    url = new URL(s, 'postgres://base');
  } catch {
    try {
      url = new URL(s.replace('@/', '@___DUMMY___/'), 'postgres://base');
    } catch {
      url = null;
    }
  }
  if (url) for (const k of url.searchParams.keys()) add(k);
  return [...names].sort();
}

/**
 * Why a source DSN is refused before any connection (§4.18 rules shared by snapshot.mjs and the export tool), or null.
 * The message never contains the DSN or a part of it.
 */
export function dsnRefusal(dsn) {
  if (dsnPort(dsn) === 6543) return 'port 6543 (transaction pooler) is refused: use the session pooler (5432) or the direct host';
  const tls = dsnTlsParameters(dsn);
  if (tls.length) return `the connection string carries TLS parameters (${tls.join(', ')}): remove them; the tool always verifies TLS against P7_SOURCE_CA`;
  return null;
}
