// Table order of the import and the reset (PHASE7_SPEC.md §4.18): auth first, parents before children,
// self-references, the tables the reset keeps, and the export read order (created_at, then the primary key).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportOrderBy, tableReadSql } from '../lib/export-core.mjs';
import { KEPT_TABLES, fkOrder, keptParents, liveTables, resetTables } from '../lib/model.mjs';
import { STATEMENT_MAX_BYTES, keptRowStatements, resetSql } from '../lib/sqlgen.mjs';
import { LIVE_STRUCTURE, model, uuid } from './fixtures/helpers.mjs';

test('import order: auth_users first, every table after the tables it references', async () => {
  const { schema } = await model();
  const tables = [...liveTables(schema), 'auth_users'];
  const order = fkOrder(schema, tables);
  assert.equal(order[0], 'auth_users');
  assert.equal(new Set(order).size, tables.length);
  const pos = new Map(order.map((t, i) => [t, i]));
  for (const t of tables) {
    for (const fk of schema.tables[t].foreignKeys) {
      if (fk.refTable === t || !pos.has(fk.refTable)) continue;
      assert.ok(pos.get(fk.refTable) < pos.get(t), `${fk.refTable} before ${t}`);
    }
  }
  for (const t of ['customers', 'user_roles', 'articles']) assert.ok(pos.get('auth_users') < pos.get(t));
});

test('a self-reference does not block the order (stock_items references itself)', async () => {
  const { schema } = await model();
  assert.ok(schema.tables.stock_items.foreignKeys.some((fk) => fk.refTable === 'stock_items'));
  const order = fkOrder(schema, ['stock_items', 'materials']);
  assert.deepEqual(order, ['materials', 'stock_items']);
});

test('a cycle between tables fails the import order and is broken deterministically for the reset', () => {
  const fk = (refTable) => ({ name: `fk_${refTable}`, columns: ['x'], refTable, refColumns: ['id'], onDelete: 'NO ACTION' });
  const schema = { tables: {
    a: { name: 'a', kind: 'table', origin: 'live', foreignKeys: [fk('b')] },
    b: { name: 'b', kind: 'table', origin: 'live', foreignKeys: [fk('a')] },
    c: { name: 'c', kind: 'table', origin: 'live', foreignKeys: [fk('a')] },
  } };
  assert.throws(() => fkOrder(schema, ['a', 'b', 'c']), /foreign-key cycle between tables: a, b, c/);
  const once = fkOrder(schema, ['a', 'b', 'c'], { allowCycles: true });
  assert.deepEqual(once, fkOrder(schema, ['c', 'b', 'a'], { allowCycles: true }));
  assert.equal(once.length, 3);
  assert.ok(once.indexOf('a') < once.indexOf('c'));
});

test('the reset empties every live, agent-layer and auth table and never the kept tables', async () => {
  const { schema } = await model();
  const emptied = resetTables(schema);
  for (const t of liveTables(schema)) assert.ok(emptied.includes(t), t);
  for (const t of ['auth_users', 'auth_sessions', 'auth_refresh_tokens', 'auth_one_time_tokens', 'agent_runs', 'inbound_emails', 'cad_jobs']) assert.ok(emptied.includes(t), t);
  for (const t of KEPT_TABLES) assert.ok(!emptied.includes(t), t);
  assert.ok(!emptied.includes('_policy_guard'));
  assert.ok(!emptied.includes('gsc_latest_submissions'), 'views are not deleted from');
});

test('reset file: children before parents; rows a kept table references stay (tenants, auth_users)', async () => {
  const { schema } = await model();
  const emptied = resetTables(schema);
  const kept = keptParents(schema, emptied);
  assert.deepEqual([...kept.keys()].sort(), ['auth_users', 'tenants']);
  const sql = resetSql(fkOrder(schema, emptied, { allowCycles: true }).reverse(), kept);
  const lines = sql.trim().split('\n');
  assert.equal(lines[0], 'PRAGMA defer_foreign_keys = true;');
  const at = (t) => lines.findIndex((l) => l.startsWith(`DELETE FROM "${t}"`));
  for (const t of emptied) assert.ok(at(t) > 0, t);
  assert.ok(at('user_roles') < at('auth_users'));
  assert.ok(at('customers') < at('tenants'));
  assert.ok(at('stock_items') < at('materials'));
  assert.ok(lines.includes('DELETE FROM "tenants" WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" AS "k" WHERE "k"."tenant_id" = "tenants"."id");'));
  assert.ok(lines.includes('DELETE FROM "auth_users" WHERE NOT EXISTS (SELECT 1 FROM "feature_flags" AS "k" WHERE "k"."updated_by" = "auth_users"."id");'));
  for (const t of KEPT_TABLES) assert.ok(!sql.includes(`DELETE FROM "${t}"`), t);
});

test('kept rows outside the export: SET NULL references cleared in the reset, other references counted', async () => {
  const { schema } = await model();
  const kept = keptParents(schema, resetTables(schema));
  const users = [uuid(1, 'b'), uuid(2, 'b')].map((u) => `'${u}'`);
  const tenants = ["'00000000-0000-0000-0000-000000000001'"];
  const lits = (table, column) => {
    assert.equal(column, 'id');
    return table === 'auth_users' ? users : tenants;
  };
  const { clears, checks } = keptRowStatements(kept, lits);
  assert.deepEqual(clears, [`UPDATE "feature_flags" SET "updated_by" = NULL WHERE "updated_by" IS NOT NULL AND "updated_by" NOT IN (${users.join(', ')});`]);
  assert.deepEqual(checks, [{
    table: 'tenants', reference: 'feature_flags.tenant_id', before_import: true,
    sql: `SELECT count(*) AS "n" FROM "tenants" AS "p" WHERE EXISTS (SELECT 1 FROM "feature_flags" AS "k" WHERE "k"."tenant_id" = "p"."id") AND "p"."id" NOT IN (${tenants[0]})`,
  }]);
  // Nothing exported: every reference is outside the export.
  const none = keptRowStatements(kept, () => []);
  assert.deepEqual(none.clears, ['UPDATE "feature_flags" SET "updated_by" = NULL WHERE "updated_by" IS NOT NULL;']);
  assert.equal(none.checks[0].sql, 'SELECT count(*) AS "n" FROM "tenants" AS "p" WHERE EXISTS (SELECT 1 FROM "feature_flags" AS "k" WHERE "k"."tenant_id" = "p"."id")');
  // The clears come first in the reset file, before any DELETE.
  const sql = resetSql(fkOrder(schema, resetTables(schema), { allowCycles: true }).reverse(), kept, clears);
  assert.equal(sql.split('\n')[1], clears[0]);
  // A key list that does not fit one statement fails the transform with the table named.
  const many = Array.from({ length: Math.ceil(STATEMENT_MAX_BYTES / 40) + 10 }, (_, i) => `'${uuid(i, 'b')}'`);
  assert.throws(() => keptRowStatements(kept, (t) => (t === 'auth_users' ? many : tenants)), /table auth_users: \d+ exported keys do not fit one statement/);
  // A composite reference from a kept table is refused rather than guessed.
  const composite = new Map([['tenants', [{ from: 'feature_flags', fk: { columns: ['a', 'b'], refColumns: ['c', 'd'], onDelete: 'NO ACTION' } }]]]);
  assert.throws(() => keptRowStatements(composite, () => []), /composite reference/);
});

test('export read order: created_at, then the primary key; text keys with COLLATE "C"', () => {
  assert.equal(exportOrderBy(LIVE_STRUCTURE.tables.customers), ' ORDER BY t."created_at", t."id"');
  assert.equal(exportOrderBy(LIVE_STRUCTURE.tables.app_settings), ' ORDER BY t."id"');
  assert.equal(exportOrderBy(LIVE_STRUCTURE.tables.capabilities_registry), ' ORDER BY t."key" COLLATE "C"');
  assert.equal(exportOrderBy(LIVE_STRUCTURE.tables.gsc_inspection_cache), ' ORDER BY t."url" COLLATE "C"');
  assert.equal(tableReadSql('customers', LIVE_STRUCTURE.tables.customers, 2000),
    'SELECT to_jsonb(t) AS r FROM public."customers" t ORDER BY t."created_at", t."id" LIMIT 2000 OFFSET 2000');
});
