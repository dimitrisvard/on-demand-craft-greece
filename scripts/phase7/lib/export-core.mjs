// Read-only export of the source database (PHASE7_SPEC.md §4.18 export.mjs): connection rules, the one-snapshot
// transaction, the pre-flight checks and the table reads. The database client is injected (`pg` in production, a fake
// in the tests), so nothing here opens a connection by itself.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT, ToolError } from './cli.mjs';
import { TableChecksum } from './checksum.mjs';
import { writePrivateFile, ensurePrivateDir } from './files.mjs';
import { JsonlWriter } from './jsonl.mjs';
import { AUTH_USERS_TABLE, columnMap } from './model.mjs';
import { AUTH_EXPORT_COLUMNS, decodedExportRow } from './transform-core.mjs';
import { CATALOG_QUERIES, assembleCatalog, dsnRefusal, stripStructure } from '../schema/lib/catalog.mjs';

export const EXPORT_FORMAT = 'p7-export/1';
/** Rows per read inside the snapshot transaction. */
export const PAGE_ROWS = 2000;
/** The transaction pooler: session settings and one snapshot do not hold there. */
export const REFUSED_PORT = 6543;

/**
 * The `pg` client configuration from the environment (P7_SOURCE_DSN, P7_SOURCE_CA). TLS is always verified against
 * the project's CA (`rejectUnauthorized: true`). The DSN is parsed here and never handed to `pg` as a connection
 * string, so no parameter in it can change the TLS settings; TLS parameters in it are refused all the same (the rule
 * snapshot.mjs applies), as are the transaction pooler and a process that switches certificate checks off (exit 2).
 * No message quotes the DSN or a part of it.
 * @param {Record<string, string|undefined>} env
 * @param {(path: string) => string} [readCa]
 */
export function connectionConfig(env, readCa = (p) => readFileSync(p, 'utf8')) {
  const dsn = env.P7_SOURCE_DSN;
  if (!dsn) throw new ToolError(EXIT.REFUSED, 'P7_SOURCE_DSN is not set (read it with `read -rs P7_SOURCE_DSN`, then export it)');
  if (!env.P7_SOURCE_CA) throw new ToolError(EXIT.REFUSED, 'P7_SOURCE_CA (the CA certificate file of the database) is not set');
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new ToolError(EXIT.REFUSED, 'refused: NODE_TLS_REJECT_UNAUTHORIZED=0 disables certificate checks');
  let u;
  try {
    u = new URL(dsn);
  } catch {
    throw new ToolError(EXIT.REFUSED, 'P7_SOURCE_DSN must be a postgresql:// URI');
  }
  if (u.protocol !== 'postgresql:' && u.protocol !== 'postgres:') throw new ToolError(EXIT.REFUSED, 'P7_SOURCE_DSN must be a postgresql:// URI');
  const port = u.port ? Number(u.port) : 5432;
  if (port === REFUSED_PORT) throw new ToolError(EXIT.REFUSED, 'refused: port 6543 is the transaction pooler; use the session pooler (5432) or the direct host');
  const refusal = dsnRefusal(dsn);
  if (refusal) throw new ToolError(EXIT.REFUSED, `refused: ${refusal}`);
  let ca;
  try {
    ca = readCa(env.P7_SOURCE_CA);
  } catch {
    throw new ToolError(EXIT.REFUSED, 'P7_SOURCE_CA cannot be read');
  }
  if (!/-----BEGIN CERTIFICATE-----/.test(ca)) throw new ToolError(EXIT.REFUSED, 'P7_SOURCE_CA is not a PEM certificate');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host) throw new ToolError(EXIT.REFUSED, 'P7_SOURCE_DSN has no host');
  return {
    host,
    port,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: decodeURIComponent(u.pathname.replace(/^\//, '')) || 'postgres',
    ssl: { rejectUnauthorized: true, ca, servername: host },
    application_name: 'microns-p7-export',
    connectionTimeoutMillis: 30_000,
  };
}

/**
 * Throws ToolError(2) unless `config` verifies the server certificate against a given CA. connectPg calls it before
 * any connection, so no code path can open the export with `rejectUnauthorized: false` or without the CA.
 */
export function assertVerifiedTls(config) {
  const ssl = config?.ssl;
  if (!ssl || typeof ssl !== 'object' || ssl.rejectUnauthorized !== true || typeof ssl.ca !== 'string' || !ssl.ca.includes('-----BEGIN CERTIFICATE-----')) {
    throw new ToolError(EXIT.REFUSED, 'refused: the connection must verify the server certificate against P7_SOURCE_CA (rejectUnauthorized: true)');
  }
  if (Object.hasOwn(config, 'connectionString')) throw new ToolError(EXIT.REFUSED, 'refused: a connection string would override the TLS settings');
  if (Number(config.port) === REFUSED_PORT) throw new ToolError(EXIT.REFUSED, 'refused: port 6543 is the transaction pooler');
}

/** Opens a `pg` client (scripts/phase7 dependency, loaded only here). */
export async function connectPg(config) {
  assertVerifiedTls(config);
  let pg;
  try {
    pg = (await import('pg')).default;
  } catch {
    throw new ToolError(EXIT.FAILED, 'the pg package is not installed: run `npm ci` in scripts/phase7');
  }
  const client = new pg.Client(config);
  try {
    await client.connect();
  } catch (e) {
    throw new ToolError(EXIT.FAILED, `cannot connect to the source database (${e?.code ?? 'connection error'})`);
  }
  return client;
}

/** Postgres identifier quoting. */
export const pgId = (name) => `"${String(name).replaceAll('"', '""')}"`;

/** The statements that open the one snapshot of the export. */
export const SNAPSHOT_STATEMENTS = Object.freeze([
  'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',
  "SET LOCAL TIME ZONE 'UTC'",
  "SET LOCAL statement_timeout = '120s'",
]);

const COLLATABLE = /^(text|character varying(\(\d+\))?|varchar(\(\d+\))?|character(\(\d+\))?|char(\(\d+\))?)$/;

/** ORDER BY of a live table: created_at when it has one, then the primary key (text columns with COLLATE "C"). */
export function exportOrderBy(tableStructure) {
  const cols = new Map(tableStructure.columns.map((c) => [c.name, c]));
  const terms = [];
  if (cols.has('created_at')) terms.push('t."created_at"');
  for (const k of tableStructure.primary_key?.columns ?? []) {
    terms.push(`t.${pgId(k)}${COLLATABLE.test(cols.get(k)?.type ?? '') ? ' COLLATE "C"' : ''}`);
  }
  return terms.length ? ` ORDER BY ${terms.join(', ')}` : '';
}

/** The paged read of one live table (to_jsonb keeps every type in its JSON form; time zone UTC). */
export function tableReadSql(table, tableStructure, offset, limit = PAGE_ROWS) {
  return `SELECT to_jsonb(t) AS r FROM public.${pgId(table)} t${exportOrderBy(tableStructure)} LIMIT ${limit} OFFSET ${offset}`;
}

export function authReadSql(offset, limit = PAGE_ROWS) {
  return `SELECT to_jsonb(u) AS r FROM (SELECT ${AUTH_EXPORT_COLUMNS.map(pgId).join(', ')} FROM auth.users) u ORDER BY u."created_at", u."id" LIMIT ${limit} OFFSET ${offset}`;
}

export const STORAGE_MANIFEST_SQL = `SELECT to_jsonb(o) AS r FROM (SELECT bucket_id AS bucket, name, (metadata->>'size')::bigint AS size, metadata->>'mimetype' AS mimetype, metadata->>'cacheControl' AS cache_control, updated_at FROM storage.objects) o ORDER BY o.bucket COLLATE "C", o.name COLLATE "C"`;

/**
 * Unique keys that additions.json adds to live tables (§4.3.6): each must have no duplicate group and no NULL in its
 * columns on the source data before a copy. Keys come from `indexes` and from the `unique_constraints` and unique
 * `indexes` of `columns` entries. A key that also covers a column the source does not have is skipped when that new
 * column is nullable without a default: every imported row holds NULL there, and NULLs never collide (for example
 * `rfq_files (rfq_id, sha256)`). Any other key that the source cannot answer fails the pre-flight (exit 3).
 */
export function addedUniqueKeys(additions, liveStructure) {
  const out = [];
  const newColumns = new Map();
  for (const entry of additions.columns ?? []) {
    for (const c of entry.columns ?? []) newColumns.set(`${entry.table}.${c.name}`, c);
  }
  const candidates = [
    ...(additions.indexes ?? []).filter((ix) => ix.unique).map((ix) => ({ table: ix.table, name: ix.name, columns: ix.keys, where: ix.where ?? null })),
    ...(additions.columns ?? []).flatMap((entry) => [
      ...(entry.unique_constraints ?? []).map((u) => ({ table: entry.table, name: u.name, columns: u.columns, where: null })),
      ...(entry.indexes ?? []).filter((ix) => ix.unique).map((ix) => ({ table: entry.table, name: ix.name, columns: ix.keys, where: ix.where ?? null })),
    ]),
  ];
  for (const key of candidates) {
    const t = liveStructure.tables[key.table];
    if (!t) continue;
    const live = new Set(t.columns.map((c) => c.name));
    const missing = key.columns.filter((k) => !live.has(k));
    if (missing.length) {
      const alwaysNull = missing.every((k) => {
        const c = newColumns.get(`${key.table}.${k}`);
        return c && c.nullable !== false && (c.default === null || c.default === undefined);
      });
      if (alwaysNull) continue;
      throw new ToolError(EXIT.PREFLIGHT, `pre-flight: unique key ${key.name} on ${key.table} uses a column the source does not have`);
    }
    if (key.where) throw new ToolError(EXIT.PREFLIGHT, `pre-flight: unique key ${key.name} on ${key.table} is partial and cannot be checked`);
    out.push({ name: key.name, table: key.table, columns: [...key.columns] });
  }
  return out;
}

export function duplicateGroupsSql(key) {
  const cols = key.columns.map(pgId).join(', ');
  return `SELECT count(*)::int AS n FROM (SELECT 1 FROM public.${pgId(key.table)} GROUP BY ${cols} HAVING count(*) > 1) d`;
}

export function nullKeySql(key) {
  return `SELECT count(*)::int AS n FROM public.${pgId(key.table)} WHERE ${key.columns.map((c) => `${pgId(c)} IS NULL`).join(' OR ')}`;
}

const COLUMN_FIELDS = ['type', 'is_enum', 'is_array', 'nullable', 'default', 'identity', 'generated'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Differences between the source catalog and the committed snapshot (both stripped by stripStructure): tables,
 * columns (type, nullability, default, identity), primary keys, UNIQUE constraints and unique indexes, foreign keys,
 * CHECK constraints and enum labels. Lines name tables, columns and constraints only, never a definition.
 */
export function catalogDifferences(source, snapshot) {
  const out = [];
  const names = (o) => Object.keys(o ?? {});
  for (const t of names(source.tables)) if (!snapshot.tables[t]) out.push(`table ${t} exists only in the source`);
  for (const t of names(snapshot.tables)) if (!source.tables[t]) out.push(`table ${t} exists only in the snapshot`);
  for (const t of names(snapshot.tables)) {
    const a = source.tables[t];
    const b = snapshot.tables[t];
    if (!a) continue;
    const ac = new Map(a.columns.map((c) => [c.name, c]));
    const bc = new Map(b.columns.map((c) => [c.name, c]));
    for (const c of ac.keys()) if (!bc.has(c)) out.push(`table ${t} column ${c} exists only in the source`);
    for (const c of bc.keys()) if (!ac.has(c)) out.push(`table ${t} column ${c} exists only in the snapshot`);
    for (const [c, bcol] of bc) {
      const acol = ac.get(c);
      if (!acol) continue;
      const fields = COLUMN_FIELDS.filter((f) => !same(acol[f] ?? null, bcol[f] ?? null));
      if (fields.length) out.push(`table ${t} column ${c} differs (${fields.join(', ')})`);
    }
    if (!same(a.primary_key, b.primary_key)) out.push(`table ${t} primary key differs`);
    const byName = (list) => new Map((list ?? []).map((x) => [x.name, x]));
    const groups = [
      ['unique constraint', a.unique_constraints, b.unique_constraints],
      ['foreign key', a.foreign_keys, b.foreign_keys],
      ['check constraint', a.check_constraints, b.check_constraints],
      ['unique index', (a.indexes ?? []).filter((i) => i.unique), (b.indexes ?? []).filter((i) => i.unique)],
    ];
    for (const [label, la, lb] of groups) {
      const ma = byName(la);
      const mb = byName(lb);
      for (const n of ma.keys()) if (!mb.has(n)) out.push(`table ${t} ${label} ${n} exists only in the source`);
      for (const [n, x] of mb) {
        if (!ma.has(n)) out.push(`table ${t} ${label} ${n} exists only in the snapshot`);
        else if (!same(ma.get(n), x)) out.push(`table ${t} ${label} ${n} differs`);
      }
    }
  }
  for (const e of new Set([...names(source.enums), ...names(snapshot.enums)])) {
    if (!same(source.enums?.[e], snapshot.enums?.[e])) out.push(`enum ${e} differs`);
  }
  return out;
}

/** Reads the catalog of the public schema through CATALOG_QUERIES inside the open transaction. */
export async function readCatalog(client) {
  const rows = {};
  for (const [k, sql] of Object.entries(CATALOG_QUERIES)) rows[k] = (await client.query(sql, ['public'])).rows;
  return stripStructure(assembleCatalog(rows, { schema: 'public' }));
}

/**
 * The pre-flight inside the snapshot: catalog equal to the committed snapshot, then every added unique key without
 * duplicate groups and NULLs. Returns the lines to print; an empty list means the copy may go on.
 */
export async function preflight(client, liveStructure, additions) {
  const source = await readCatalog(client);
  const drift = catalogDifferences(source, liveStructure);
  if (drift.length) return drift.map((l) => `pre-flight: catalog drift: ${l}`);
  const lines = [];
  for (const key of addedUniqueKeys(additions, liveStructure)) {
    const dup = Number((await client.query(duplicateGroupsSql(key))).rows[0].n);
    const nul = Number((await client.query(nullKeySql(key))).rows[0].n);
    if (dup || nul) lines.push(`pre-flight: ${key.table} unique key ${key.name}: duplicate groups ${dup}, rows with NULL in a key column ${nul}`);
  }
  return lines;
}

/** Reads all pages of one query into a JSONL writer and a checksum; returns the row count. */
async function copyPages(client, sqlAt, onRow) {
  let offset = 0;
  for (;;) {
    const { rows } = await client.query(sqlAt(offset));
    for (const r of rows) onRow(r.r);
    if (rows.length < PAGE_ROWS) return;
    offset += rows.length;
  }
}

/**
 * The whole export inside one snapshot. `client` is a connected pg client (or a fake with `query(sql, params)`).
 * @returns {Promise<{code: number, manifest?: object}>}
 */
export async function runExport({ client, schema, codec, liveStructure, additions, outDir, io, now = () => new Date() }) {
  const t0 = performance.now();
  for (const s of SNAPSHOT_STATEMENTS) await client.query(s);
  let committed = false;
  try {
    const refusal = await preflight(client, liveStructure, additions);
    if (refusal.length) {
      for (const l of refusal) io.err(l);
      return { code: EXIT.PREFLIGHT };
    }
    ensurePrivateDir(join(outDir, 'tables'));
    ensurePrivateDir(join(outDir, 'auth'));
    ensurePrivateDir(join(outDir, 'storage'));
    const manifest = { format: EXPORT_FORMAT, exported_at: codec.nowCanonical(now()), schema_version: schema.version, tables: {}, auth_users: null, storage: null };
    const copyTable = async (name, tableMeta, sqlAt, file, sourceColumns) => {
      const writer = new JsonlWriter(file);
      const colMap = columnMap(tableMeta);
      // Every row of a to_jsonb read carries the same keys: the source columns.
      const columns = orderedKeys(tableMeta, sourceColumns);
      const sum = new TableChecksum(columns, tableMeta.primaryKey);
      try {
        await copyPages(client, sqlAt, (row) => {
          writer.write(row);
          sum.add(decodedExportRow(colMap, columns, row, codec));
        });
      } finally {
        writer.close();
      }
      return { rows: writer.rows, columns, primary_key: [...tableMeta.primaryKey], checksum: sum.digest() };
    };
    for (const table of Object.keys(liveStructure.tables).sort()) {
      const meta = schema.tables[table];
      if (!meta) throw new ToolError(EXIT.FAILED, `live table ${table} has no counterpart in the schema metadata`);
      const ts = performance.now();
      const live = liveStructure.tables[table].columns.map((c) => c.name);
      manifest.tables[table] = await copyTable(table, meta, (o) => tableReadSql(table, liveStructure.tables[table], o), join(outDir, 'tables', `${table}.jsonl`), live);
      if (manifest.tables[table].rows) io.out(`export ${table} rows ${manifest.tables[table].rows} ${((performance.now() - ts) / 1000).toFixed(1)} s`);
    }
    const empty = Object.values(manifest.tables).filter((t) => !t.rows).length;
    if (empty) io.out(`export tables without rows ${empty}`);
    manifest.auth_users = await copyTable(AUTH_USERS_TABLE, schema.tables[AUTH_USERS_TABLE], (o) => authReadSql(o), join(outDir, 'auth', 'users.jsonl'), AUTH_EXPORT_COLUMNS);
    io.out(`export auth users ${manifest.auth_users.rows}`);
    const objects = (await client.query(STORAGE_MANIFEST_SQL)).rows.map((r) => r.r);
    writePrivateFile(join(outDir, 'storage', 'manifest.json'), `${JSON.stringify({ objects }, null, 1)}\n`);
    manifest.storage = { objects: objects.length, bytes: objects.reduce((n, o) => n + (Number(o.size) || 0), 0) };
    io.out(`export storage objects ${manifest.storage.objects} bytes ${manifest.storage.bytes}`);
    await client.query('COMMIT');
    committed = true;
    writePrivateFile(join(outDir, 'export-manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`);
    const total = Object.values(manifest.tables).reduce((n, t) => n + t.rows, 0);
    io.out(`export done: tables ${Object.keys(manifest.tables).length} rows ${total} auth users ${manifest.auth_users.rows} storage objects ${manifest.storage.objects} in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    return { code: EXIT.OK, manifest };
  } finally {
    if (!committed) await client.query('ROLLBACK').catch(() => {});
  }
}

/**
 * Source column names in schema column order; names the schema does not know follow in source order (the transform
 * refuses them, naming table and key).
 */
export function orderedKeys(tableMeta, sourceColumns) {
  const src = new Set(sourceColumns);
  const known = tableMeta.columns.map((c) => c.name).filter((n) => src.has(n));
  const knownSet = new Set(known);
  return [...known, ...sourceColumns.filter((n) => !knownSet.has(n))];
}
