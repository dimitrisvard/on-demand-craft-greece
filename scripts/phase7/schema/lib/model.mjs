// The cumulative schema model: the live structure snapshot (live-structure.json) plus additions.json (agent layer,
// impressum_settings, auth and internal tables, the fixes of PHASE7_SPEC.md §4.3.6) plus every change file
// (changes/000N_<name>.json, F7-33). Everything the generator emits (SQL, metadata, frontend types) is rendered from
// this one model.
import { parseIndexDefinition, translateCheck, translateExpression } from './pgexpr.mjs';
import { mapType, parseDefault, typeCheck } from './types.mjs';
import { byName, fail, qid } from './util.mjs';

const ON_DELETE = { 'NO ACTION': 'NO ACTION', CASCADE: 'CASCADE', 'SET NULL': 'SET NULL', RESTRICT: 'RESTRICT' };
const ORIGINS = new Set(['live', 'agent_layer', 'phase7', 'auth', 'internal']);
export const CHANGE_OPERATIONS = ['create_table', 'add_column', 'create_index', 'insert_rows'];

/** Forbidden in hand-written SQLite expressions of additions.json and change files (Postgres-only syntax). */
const NON_SQLITE = [/~/, /::/, /\bjsonb_/i, /\bchar_length\b/i, /\bpg_/i, /->/, /\?/, /\bILIKE\b/i, /\bSIMILAR\b/i, /\bNULLS\s+NOT\s+DISTINCT\b/i, /\bnow\(\)/i, /\bregexp\b/i];

export function assertSqliteExpression(sql, where) {
  if (typeof sql !== 'string' || !sql.trim()) fail(`${where}: empty SQLite expression`);
  for (const re of NON_SQLITE) if (re.test(sql)) fail(`${where}: Postgres-only syntax ${re} in ${JSON.stringify(sql)}`);
}

// ----- columns ----------------------------------------------------------------------------------------------------

/** Snapshot or additions column -> model column. */
function buildColumn(raw, enums, where) {
  if (!raw || typeof raw.name !== 'string') fail(`${where}: column without a name`);
  if (raw.generated) fail(`${where}.${raw.name}: generated columns are not supported`);
  const type = mapType(raw.type, enums);
  const col = {
    name: raw.name,
    pgType: raw.type,
    kind: type.kind,
    sqlite: type.sqlite,
    nullable: raw.nullable !== false,
    default: null,
    identity: false,
    identityAlways: raw.identity === 'ALWAYS',
  };
  for (const k of ['maxLength', 'precision', 'scale', 'enumName', 'enumValues']) if (type[k] !== undefined) col[k] = type[k];
  col.default = parseDefault(col, raw.default ?? null, raw.identity ?? null);
  if (col.default && col.default.kind === 'identity') {
    if (col.kind !== 'bigint' && col.kind !== 'int') fail(`${where}.${raw.name}: identity on a ${col.kind} column`);
    col.identity = true;
  }
  return col;
}

function buildIndexFromKeys(table, raw, where) {
  if (!Array.isArray(raw.keys) || raw.keys.length === 0) fail(`${where}: index ${raw.name} has no keys`);
  const keys = raw.keys.map((k) => {
    const m = /^([a-z_][a-z0-9_]*)( DESC| ASC)?$/.exec(k);
    if (m) return { sql: qid(m[1]), column: m[1], desc: m[2] === ' DESC' };
    assertSqliteExpression(k, `${where}: index ${raw.name}`);
    return { sql: k, column: null, desc: false };
  });
  if (raw.where !== undefined && raw.where !== null) assertSqliteExpression(raw.where, `${where}: index ${raw.name}`);
  const ix = { name: raw.name, table, unique: raw.unique === true, keys, where: raw.where ?? null };
  if (raw.null_variant_of !== undefined || raw.when_null !== undefined) {
    if (typeof raw.null_variant_of !== 'string' || !Array.isArray(raw.when_null) || raw.when_null.length === 0) {
      fail(`${where}: index ${raw.name} needs both null_variant_of (a key name) and when_null (its columns that are NULL)`);
    }
    ix.nullVariantOf = raw.null_variant_of;
    ix.whenNull = [...raw.when_null];
  }
  return ix;
}

/** UNIQUE constraint of the snapshot, additions.json or a change file; `nulls_not_distinct` = Postgres NULLS NOT DISTINCT. */
function uniqueConstraint(u, where) {
  const out = { name: u.name, columns: [...u.columns] };
  if (u.nulls_not_distinct !== undefined) {
    if (u.nulls_not_distinct !== true) fail(`${where}: unique ${u.name}: nulls_not_distinct is true or absent`);
    out.nullsNotDistinct = true;
  }
  return out;
}

// ----- tables -----------------------------------------------------------------------------------------------------

function liveTable(name, raw, enums, enumSet) {
  const where = `live table ${name}`;
  const table = {
    name,
    kind: 'table',
    origin: 'live',
    columns: raw.columns.map((c) => buildColumn(c, enums, where)),
    primaryKey: raw.primary_key ? { name: raw.primary_key.name, columns: [...raw.primary_key.columns] } : null,
    uniques: (raw.unique_constraints ?? []).map((u) => uniqueConstraint(u, where)),
    foreignKeys: (raw.foreign_keys ?? []).map((f) => foreignKey(f, `${where}`)),
    checks: (raw.check_constraints ?? []).map((c) => ({ name: c.name, sql: translateCheck(c.definition, enumSet), origin: 'live' })),
    indexes: [],
    conflictAliases: {},
  };
  for (const ix of raw.indexes ?? []) {
    if (ix.method !== 'btree') continue; // GIN indexes have no SQLite counterpart; listed in dropped
    const p = parseIndexDefinition(ix.definition, enumSet);
    if (p.table !== name) fail(`${where}: index ${ix.name} is defined on ${p.table}`);
    if (p.name !== ix.name) fail(`${where}: index name ${ix.name} differs from its definition`);
    table.indexes.push({ name: ix.name, table: name, unique: p.unique, keys: p.keys, where: p.where });
  }
  return table;
}

function foreignKey(f, where) {
  const onDelete = ON_DELETE[f.on_delete ?? 'NO ACTION'];
  if (!onDelete) fail(`${where}: unsupported ON DELETE ${f.on_delete} on ${f.name}`);
  if ((f.on_update ?? 'NO ACTION') !== 'NO ACTION') fail(`${where}: unsupported ON UPDATE ${f.on_update} on ${f.name}`);
  let refTable = f.ref_table;
  const schema = f.ref_schema ?? 'public';
  if (schema === 'auth') {
    if (f.ref_table !== 'users') fail(`${where}: foreign key ${f.name} to auth.${f.ref_table}`);
    refTable = 'auth_users';
  } else if (schema !== 'public') fail(`${where}: foreign key ${f.name} to schema ${schema}`);
  return { name: f.name, columns: [...f.columns], refTable, refColumns: [...f.ref_columns], onDelete };
}

function additionTable(raw, enums, where) {
  if (!ORIGINS.has(raw.origin) || raw.origin === 'live') fail(`${where}: origin ${raw.origin} is not allowed for an added table`);
  const table = {
    name: raw.name,
    kind: 'table',
    origin: raw.origin,
    columns: raw.columns.map((c) => buildColumn(c, enums, `${where} ${raw.name}`)),
    primaryKey: raw.primary_key ? { name: raw.primary_key.name, columns: [...raw.primary_key.columns] } : null,
    uniques: (raw.unique_constraints ?? []).map((u) => uniqueConstraint(u, `${where} ${raw.name}`)),
    foreignKeys: (raw.foreign_keys ?? []).map((f) => foreignKey(f, `${where} ${raw.name}`)),
    checks: (raw.checks ?? []).map((c) => {
      assertSqliteExpression(c.sqlite, `${where} ${raw.name}.${c.name}`);
      return { name: c.name, sql: c.sqlite, origin: 'addition' };
    }),
    indexes: (raw.indexes ?? []).map((ix) => buildIndexFromKeys(raw.name, ix, `${where} ${raw.name}`)),
    conflictAliases: {},
  };
  if (raw.source) table.source = raw.source;
  return table;
}

// ----- the model --------------------------------------------------------------------------------------------------

/**
 * @param {object} structure parsed live-structure.json
 * @param {object} additions parsed additions.json
 * @param {Array<{file: string, number: number, name: string, body: object}>} changes sorted change files
 */
export function buildModel(structure, additions, changes = []) {
  const enums = { ...structure.enums };
  const enumSet = new Set(Object.keys(enums));
  const tables = new Map();
  const views = new Map();
  const dropped = [];
  const seeds = [];

  // live tables
  for (const name of Object.keys(structure.tables).sort()) {
    const raw = structure.tables[name];
    tables.set(name, liveTable(name, raw, enums, enumSet));
    for (const ix of raw.indexes ?? []) {
      if (ix.method !== 'btree') dropped.push({ name: ix.name, table: name, method: ix.method, reason: `${ix.method.toUpperCase()} index, no SQLite counterpart` });
    }
  }

  // additions: tables, columns of existing tables, indexes, aliases
  for (const raw of additions.tables ?? []) {
    if (tables.has(raw.name)) fail(`additions: table ${raw.name} exists already`);
    tables.set(raw.name, additionTable(raw, enums, 'additions'));
  }
  for (const add of additions.columns ?? []) addColumns(tables, add, enums, 'additions');
  for (const ix of additions.indexes ?? []) {
    const t = tables.get(ix.table) ?? fail(`additions: index ${ix.name} on unknown table ${ix.table}`);
    t.indexes.push(buildIndexFromKeys(ix.table, ix, 'additions'));
  }
  for (const a of additions.conflict_aliases ?? []) {
    const t = tables.get(a.table) ?? fail(`additions: conflict alias on unknown table ${a.table}`);
    t.conflictAliases[a.on_conflict] = [...a.key];
  }
  for (const d of additions.dropped_indexes ?? []) dropped.push({ name: d.name, table: d.table, method: d.method, reason: d.reason });

  // views: live columns, SQLite body from additions
  for (const name of Object.keys(structure.views ?? {}).sort()) {
    const raw = structure.views[name];
    const add = (additions.views ?? []).find((v) => v.name === name) ?? fail(`view ${name} has no SQLite definition in additions.json`);
    assertSqliteExpression(add.sqlite, `view ${name}`);
    views.set(name, {
      name,
      kind: 'view',
      origin: 'live',
      columns: raw.columns.map((c) => ({ ...buildColumn({ ...c, default: null }, enums, `view ${name}`), nullable: true })),
      sql: add.sqlite,
      dependsOn: [...add.depends_on],
    });
  }
  for (const v of additions.views ?? []) if (!views.has(v.name)) fail(`additions: view ${v.name} is not in the live structure`);

  for (const s of additions.seed ?? []) seeds.push({ ...s, migration: '0002_seed' });

  const model = { enums, tables, views, dropped, seeds, rpcTypes: additions.rpc_types ?? [], changes: [] };
  finishTypeChecks(model);
  validate(model, 'base schema');

  // change files, in order (F7-33)
  for (const ch of changes) applyChange(model, ch);
  return model;
}

function addColumns(tables, add, enums, where) {
  const t = tables.get(add.table) ?? fail(`${where}: columns for unknown table ${add.table}`);
  for (const c of add.columns) {
    if (t.columns.some((x) => x.name === c.name)) fail(`${where}: ${add.table}.${c.name} exists already`);
    t.columns.push(buildColumn(c, enums, `${where} ${add.table}`));
  }
  for (const c of add.checks ?? []) {
    assertSqliteExpression(c.sqlite, `${where} ${add.table}.${c.name}`);
    t.checks.push({ name: c.name, sql: c.sqlite, origin: 'addition' });
  }
  for (const f of add.foreign_keys ?? []) t.foreignKeys.push(foreignKey(f, `${where} ${add.table}`));
  for (const u of add.unique_constraints ?? []) t.uniques.push(uniqueConstraint(u, `${where} ${add.table}`));
  for (const ix of add.indexes ?? []) t.indexes.push(buildIndexFromKeys(add.table, ix, `${where} ${add.table}`));
  return t;
}

/** The CHECK every column type needs (§4.3.1), named <table>_<column>_<what>. */
function finishTypeChecks(model) {
  for (const t of model.tables.values()) {
    for (const col of t.columns) {
      if (col.typeCheck !== undefined) continue;
      const tc = typeCheck(col);
      col.typeCheck = tc ? { name: `${t.name}_${col.name}_${tc.suffix}`, sql: tc.sql } : null;
    }
  }
}

// ----- validation -------------------------------------------------------------------------------------------------

function uniqueKeySets(t) {
  const sets = [];
  if (t.primaryKey) sets.push(t.primaryKey.columns);
  for (const u of t.uniques) sets.push(u.columns);
  for (const ix of t.indexes) if (ix.unique && !ix.where && ix.keys.every((k) => k.column)) sets.push(ix.keys.map((k) => k.column));
  return sets;
}

function sameSet(a, b) {
  return a.length === b.length && a.every((x) => b.includes(x));
}

/** Checks SQLite needs at DML time (a foreign key must reference a PRIMARY KEY or a full UNIQUE key) and name clashes. */
export function validate(model, where) {
  const objectNames = new Map();
  const claim = (name, what) => {
    const key = name.toLowerCase();
    if (objectNames.has(key)) fail(`${where}: name ${name} is used by ${objectNames.get(key)} and ${what}`);
    objectNames.set(key, what);
  };
  for (const t of model.tables.values()) {
    claim(t.name, `table ${t.name}`);
    const names = new Set();
    for (const c of t.columns) {
      if (names.has(c.name)) fail(`${where}: duplicate column ${t.name}.${c.name}`);
      names.add(c.name);
    }
    if (t.columns.length > 100) fail(`${where}: ${t.name} has ${t.columns.length} columns (D1 allows 100)`);
    const has = (c) => names.has(c) || fail(`${where}: ${t.name} has no column ${c}`);
    if (t.primaryKey) t.primaryKey.columns.forEach(has);
    for (const u of t.uniques) u.columns.forEach(has);
    for (const f of t.foreignKeys) f.columns.forEach(has);
    for (const ix of t.indexes) ix.keys.filter((k) => k.column).forEach((k) => has(k.column));
    const identities = t.columns.filter((c) => c.identity);
    for (const c of identities) {
      if (!t.primaryKey || t.primaryKey.columns.length !== 1 || t.primaryKey.columns[0] !== c.name) fail(`${where}: identity column ${t.name}.${c.name} is not the single-column primary key`);
    }
    const constraintNames = new Set();
    for (const n of [...t.checks.map((c) => c.name), ...t.columns.filter((c) => c.typeCheck).map((c) => c.typeCheck.name)]) {
      if (constraintNames.has(n)) fail(`${where}: duplicate CHECK name ${n} on ${t.name}`);
      constraintNames.add(n);
    }
    for (const [alias, key] of Object.entries(t.conflictAliases)) {
      if (!uniqueKeySets(t).some((s) => sameSet(s, key))) fail(`${where}: conflict alias ${alias} of ${t.name} names no unique key`);
    }
    validateNullVariants(t, where);
  }
  for (const v of model.views.values()) claim(v.name, `view ${v.name}`);
  for (const t of model.tables.values()) {
    for (const ix of t.indexes) claim(ix.name, `index ${ix.name}`);
    for (const f of t.foreignKeys) {
      const parent = model.tables.get(f.refTable) ?? fail(`${where}: ${t.name}.${f.name} references unknown table ${f.refTable}`);
      for (const c of f.refColumns) if (!parent.columns.some((x) => x.name === c)) fail(`${where}: ${f.name} references unknown column ${f.refTable}.${c}`);
      if (!uniqueKeySets(parent).some((s) => sameSet(s, f.refColumns))) {
        fail(`${where}: ${t.name}.${f.name} references ${f.refTable}(${f.refColumns.join(', ')}), which is not a primary or unique key`);
      }
      if (f.columns.length !== f.refColumns.length) fail(`${where}: ${f.name} column count differs from its reference`);
    }
  }
}

/** `"a" IS NULL AND "b" IS NULL`: the predicate of the null variant for the columns `whenNull`. */
export function nullVariantWhere(whenNull) {
  return whenNull.map((c) => `${qid(c)} IS NULL`).join(' AND ');
}

/** Non-empty subsets of `cols`, each in the order of `cols`. */
function nonEmptySubsets(cols) {
  const out = [];
  for (let mask = 1; mask < 1 << cols.length; mask++) out.push(cols.filter((_, i) => mask & (1 << i)));
  return out;
}

/**
 * A Postgres UNIQUE NULLS NOT DISTINCT constraint is a UNIQUE constraint in SQLite (NULLs distinct, so it covers the
 * rows without a NULL in its columns) plus one partial unique index per non-empty set S of its nullable columns: the
 * remaining columns, `WHERE <every column of S> IS NULL`, marked `null_variant_of` / `when_null`. Every variant must
 * exist, exactly once, with exactly that shape, so the metadata the engine reads (UNIQUE_KEYS) is complete.
 */
function validateNullVariants(t, where) {
  const variants = t.indexes.filter((ix) => ix.nullVariantOf !== undefined);
  for (const ix of variants) {
    const key = t.uniques.find((u) => u.name === ix.nullVariantOf);
    if (!key || !key.nullsNotDistinct) fail(`${where}: ${t.name}.${ix.name} is a null variant of ${ix.nullVariantOf}, which is not a NULLS NOT DISTINCT unique constraint of ${t.name}`);
  }
  for (const key of t.uniques.filter((u) => u.nullsNotDistinct)) {
    const nullable = key.columns.filter((c) => t.columns.find((x) => x.name === c)?.nullable);
    if (nullable.length > 3) fail(`${where}: ${t.name}.${key.name} has ${nullable.length} nullable columns (at most 3 are supported)`);
    const own = variants.filter((ix) => ix.nullVariantOf === key.name);
    for (const set of nonEmptySubsets(nullable)) {
      const rest = key.columns.filter((c) => !set.includes(c));
      if (rest.length === 0) fail(`${where}: ${t.name}.${key.name}: every column can be NULL, no null variant can hold the rows that are NULL in all of them`);
      const found = own.filter((ix) => sameSet(ix.whenNull, set));
      if (found.length !== 1) fail(`${where}: ${t.name}.${key.name} needs exactly one null variant for ${set.join(', ')} IS NULL (found ${found.length})`);
      const ix = found[0];
      if (!ix.unique) fail(`${where}: null variant ${ix.name} must be a unique index`);
      if (ix.keys.some((k) => !k.column || k.desc)) fail(`${where}: null variant ${ix.name} must list plain columns`);
      if (JSON.stringify(ix.keys.map((k) => k.column)) !== JSON.stringify(rest)) fail(`${where}: null variant ${ix.name} must index (${rest.join(', ')})`);
      if (ix.where !== nullVariantWhere(set)) fail(`${where}: null variant ${ix.name} must be WHERE ${nullVariantWhere(set)}`);
    }
    if (own.length !== nonEmptySubsets(nullable).length) fail(`${where}: ${t.name}.${key.name} has a null variant for a column that is not nullable`);
  }
}

// ----- change files (F7-33) ---------------------------------------------------------------------------------------

function applyChange(model, ch) {
  const where = `change ${ch.file}`;
  const body = ch.body;
  if (!body || !Array.isArray(body.operations) || body.operations.length === 0) fail(`${where}: no operations`);
  const record = { number: ch.number, name: ch.name, file: ch.file, migration: `${String(ch.number).padStart(4, '0')}_${ch.name}`, operations: [] };
  for (const op of body.operations) {
    if (!CHANGE_OPERATIONS.includes(op.op)) fail(`${where}: operation ${JSON.stringify(op.op)} is not additive (allowed: ${CHANGE_OPERATIONS.join(', ')})`);
    if (op.op === 'create_table') {
      if (model.tables.has(op.table?.name) || model.views.has(op.table?.name)) fail(`${where}: table ${op.table?.name} exists already`);
      const t = additionTable({ origin: 'phase7', ...op.table }, model.enums, where);
      model.tables.set(t.name, t);
      finishTypeChecks(model);
      record.operations.push({ op: 'create_table', table: t.name, snapshot: structuredClone(t) });
    } else if (op.op === 'add_column') {
      const t = model.tables.get(op.table) ?? fail(`${where}: add_column on unknown table ${op.table}`);
      const before = t.columns.length;
      addColumns(model.tables, { table: op.table, columns: [op.column], checks: op.checks, foreign_keys: op.foreign_key ? [op.foreign_key] : [] }, model.enums, where);
      const col = t.columns[before];
      if (op.unique) fail(`${where}: ALTER TABLE ADD COLUMN cannot add a UNIQUE column in SQLite; add a unique index instead`);
      if (col.identity) fail(`${where}: ${op.table}.${col.name}: identity columns cannot be added`);
      if (col.default && col.default.kind !== 'literal') fail(`${where}: ${op.table}.${col.name}: SQLite cannot add a column with an expression default`);
      if (!col.nullable && !(col.default && col.default.json !== null)) fail(`${where}: ${op.table}.${col.name}: a NOT NULL column needs a literal default`);
      if (op.foreign_key && col.default) fail(`${where}: ${op.table}.${col.name}: a column with REFERENCES must default to NULL`);
      if (op.foreign_key && (op.foreign_key.columns?.length !== 1 || op.foreign_key.columns[0] !== col.name)) {
        fail(`${where}: ${op.table}.${col.name}: an added column can only reference through itself`);
      }
      finishTypeChecks(model);
      record.operations.push({
        op: 'add_column',
        table: op.table,
        column: col.name,
        columnSnapshot: structuredClone(col),
        checkSnapshots: (op.checks ?? []).map((c) => structuredClone(t.checks.find((x) => x.name === c.name))),
        foreignKey: op.foreign_key ? structuredClone(t.foreignKeys[t.foreignKeys.length - 1]) : null,
      });
    } else if (op.op === 'create_index') {
      const t = model.tables.get(op.table) ?? fail(`${where}: create_index on unknown table ${op.table}`);
      const ix = buildIndexFromKeys(op.table, op.index ?? {}, where);
      t.indexes.push(ix);
      record.operations.push({ op: 'create_index', table: op.table, index: ix.name, indexSnapshot: structuredClone(ix) });
    } else if (op.op === 'insert_rows') {
      const t = model.tables.get(op.table) ?? fail(`${where}: insert_rows into unknown table ${op.table}`);
      if (!Array.isArray(op.rows) || op.rows.length === 0) fail(`${where}: insert_rows without rows`);
      record.operations.push({ op: 'insert_rows', table: op.table, rows: op.rows, on_conflict: op.on_conflict ?? null, tableSnapshot: structuredClone(t) });
    }
  }
  validate(model, where);
  model.changes.push(record);
}

/** Tables in foreign-key order: parents first; self-references ignored; a cycle is broken by name order. */
export function topologicalTables(model) {
  const pending = [...model.tables.values()].sort(byName);
  const done = new Set();
  const out = [];
  while (pending.length) {
    let idx = pending.findIndex((t) => t.foreignKeys.every((f) => f.refTable === t.name || done.has(f.refTable) || !model.tables.has(f.refTable)));
    if (idx < 0) idx = 0; // cycle (e.g. rfqs <-> inbound_emails): SQLite resolves references at DML time
    const [t] = pending.splice(idx, 1);
    done.add(t.name);
    out.push(t);
  }
  return out;
}

/**
 * Unique keys of a table for the engine: primary key, UNIQUE constraints, unique indexes (partial and expression ones
 * marked). A NULLS NOT DISTINCT constraint carries `nullsNotDistinct: true`; each of its null variants (partial unique
 * indexes) carries `nullVariantOf` (the constraint name) and `whenNull` (the constraint columns that are NULL in the
 * rows it covers).
 */
export function uniqueKeysOf(t) {
  const keys = [];
  if (t.primaryKey) keys.push({ name: t.primaryKey.name, columns: [...t.primaryKey.columns], primary: true, where: null, expression: false });
  for (const u of t.uniques) {
    const k = { name: u.name, columns: [...u.columns], primary: false, where: null, expression: false };
    if (u.nullsNotDistinct) k.nullsNotDistinct = true;
    keys.push(k);
  }
  for (const ix of t.indexes) {
    if (!ix.unique) continue;
    const expression = ix.keys.some((k) => !k.column);
    const columns = expression ? [...new Set(ix.keys.flatMap((k) => (k.column ? [k.column] : [...k.sql.matchAll(/"([^"]+)"/g)].map((m) => m[1]))))] : ix.keys.map((k) => k.column);
    const k = { name: ix.name, columns, primary: false, where: ix.where, expression };
    if (ix.nullVariantOf !== undefined) {
      k.nullVariantOf = ix.nullVariantOf;
      k.whenNull = [...ix.whenNull];
    }
    keys.push(k);
  }
  return keys;
}

/** `uniques` of TableMeta: full column-only unique keys other than the primary key (valid ON CONFLICT targets). */
export function conflictTargetsOf(t) {
  return uniqueKeysOf(t).filter((k) => !k.primary && !k.where && !k.expression).map((k) => k.columns);
}

export { translateExpression };
