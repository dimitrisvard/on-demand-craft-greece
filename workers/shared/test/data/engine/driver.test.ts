// d1Driver() and sqlErrorShape() (PHASE7_SPEC.md §4.2, §4.4.9, §5.2): the same failures classified the same way on
// the node:sqlite driver and on d1Driver() over the D1Database shape; D1-only message forms (overloaded, network,
// D1_ERROR without a SQLite message, limits) classified by text.
import { beforeEach, describe, expect, it } from 'vitest';
import { SqlError, d1Driver, sqlErrorShape } from '../../../src/data/driver';
import type { SqlDriver, SqlErrorShape } from '../../../src/data/types';
import { createSqliteDriver } from '../../helpers/sqlite-driver';
import type { SqliteD1 } from '../../helpers/sqlite-driver';
import { MINI_DDL } from './mini-schema';

const P = '11111111-1111-4111-8111-111111111111';

const DRIVERS: Array<[string, (db: SqliteD1) => SqlDriver]> = [
  ['node:sqlite driver', (db) => db.driver],
  ['d1Driver over the D1 shape', (db) => d1Driver(db.d1)],
];

async function shapeOf(p: Promise<unknown>): Promise<SqlErrorShape> {
  try {
    await p;
  } catch (e) {
    return sqlErrorShape(e);
  }
  throw new Error('expected a failure');
}

describe.each(DRIVERS)('%s', (_, make) => {
  let driver: SqlDriver;
  beforeEach(() => {
    driver = make(createSqliteDriver({ migrations: false, sql: MINI_DDL }));
  });

  it('runs statements and batches with rows, changes and last row id', async () => {
    const ins = await driver.all({ sql: 'INSERT INTO "parents" ("id", "name") VALUES (?, ?) RETURNING "id"', params: [P, 'a'] });
    expect(ins.rows).toEqual([{ id: P }]);
    expect(ins.changes).toBe(1);
    const sel = await driver.all({ sql: 'SELECT "name" FROM "parents" WHERE "id" = ?', params: [P] });
    expect(sel).toEqual({ rows: [{ name: 'a' }], changes: 0, lastRowId: expect.any(Number) });
    const batch = await driver.batch([
      { sql: 'INSERT INTO "ident" ("v") VALUES (?)', params: ['x'] },
      { sql: 'SELECT count(*) AS n FROM "ident"', params: [] },
    ]);
    expect(batch[0].lastRowId).toBe(1);
    expect(batch[1].rows).toEqual([{ n: 1 }]);
  });

  it('a failing batch rolls back every statement', async () => {
    await expect(
      driver.batch([
        { sql: 'INSERT INTO "parents" ("id", "name", "code") VALUES (?, ?, ?)', params: ['22222222-2222-4222-8222-222222222222', 'b', 'dup'] },
        { sql: 'INSERT INTO "parents" ("id", "name", "code") VALUES (?, ?, ?)', params: ['33333333-3333-4333-8333-333333333333', 'c', 'dup'] },
      ]),
    ).rejects.toThrow();
    const n = await driver.all({ sql: 'SELECT count(*) AS n FROM "parents" WHERE "code" = ?', params: ['dup'] });
    expect(n.rows).toEqual([{ n: 0 }]);
  });

  it('classifies UNIQUE, FOREIGN KEY, CHECK, policy_check and NOT NULL', async () => {
    await driver.all({ sql: 'INSERT INTO "parents" ("id", "name", "code") VALUES (?, ?, ?)', params: [P, 'a', 'c1'] });
    expect(await shapeOf(driver.all({ sql: 'INSERT INTO "parents" ("id", "name", "code") VALUES (?, ?, ?)', params: ['44444444-4444-4444-8444-444444444444', 'b', 'c1'] }))).toEqual({
      kind: 'unique', constraint: 'parents_code_key', table: 'parents', column: 'code',
    });
    expect(await shapeOf(driver.all({ sql: 'INSERT INTO "parents" ("id", "name") VALUES (?, ?)', params: [P, 'b'] }))).toMatchObject({ kind: 'unique', constraint: 'parents_id_key', table: 'parents' });
    expect(await shapeOf(driver.all({ sql: 'INSERT INTO "children" ("id", "parent_id") VALUES (?, ?)', params: [P, 'nope'] }))).toEqual({
      kind: 'foreign_key', constraint: null, table: null, column: null,
    });
    expect(await shapeOf(driver.all({ sql: 'INSERT INTO "kinds" ("id", "flag") VALUES (?, ?)', params: [P, 7] }))).toEqual({
      kind: 'check', constraint: 'kinds_flag_bool', table: null, column: null,
    });
    expect(await shapeOf(driver.all({ sql: 'INSERT INTO "_policy_guard" ("ok") VALUES (0)', params: [] }))).toMatchObject({ kind: 'policy', constraint: 'policy_check' });
    expect(await shapeOf(driver.all({ sql: 'INSERT INTO "parents" ("id", "name") VALUES (?, NULL)', params: ['55555555-5555-4555-8555-555555555555'] }))).toEqual({
      kind: 'not_null', constraint: null, table: 'parents', column: 'name',
    });
  });

  it('too many parameters and statements over 100,000 bytes are too_big', async () => {
    const params = Array.from({ length: 101 }, (_, i) => i);
    expect((await shapeOf(driver.all({ sql: `SELECT ${params.map(() => '?').join(', ')}`, params }))).kind).toBe('too_big');
    expect((await shapeOf(driver.all({ sql: `SELECT '${'x'.repeat(100_001)}'`, params: [] }))).kind).toBe('too_big');
  });

  it('a syntax error is other', async () => {
    expect((await shapeOf(driver.all({ sql: 'SELEC 1', params: [] }))).kind).toBe('other');
  });
});

describe('sqlErrorShape on D1 message forms', () => {
  it.each([
    ['D1_ERROR: UNIQUE constraint failed: customers.email: SQLITE_CONSTRAINT (extended: SQLITE_CONSTRAINT_UNIQUE)', { kind: 'unique', constraint: 'customers_email_unique', table: 'customers', column: 'email' }],
    ["D1_ERROR: UNIQUE constraint failed: index 'customers_email_unique_idx': SQLITE_CONSTRAINT", { kind: 'unique', constraint: 'customers_email_unique_idx', table: 'customers', column: null }],
    ['D1_ERROR: UNIQUE constraint failed: marketing_campaign_recipients.campaign_id, marketing_campaign_recipients.subscriber_id, marketing_campaign_recipients.sequence_number: SQLITE_CONSTRAINT', {
      kind: 'unique', constraint: 'marketing_campaign_recipients_campaign_subscriber_seq_key', table: 'marketing_campaign_recipients', column: 'campaign_id',
    }],
    ['D1_ERROR: UNIQUE constraint failed: unknown_table.a, unknown_table.b: SQLITE_CONSTRAINT', { kind: 'unique', constraint: 'unknown_table_a_b_key', table: 'unknown_table', column: 'a' }],
    // A null variant of a NULLS NOT DISTINCT key is reported under the key's own (Postgres) name.
    ['D1_ERROR: UNIQUE constraint failed: cad_jobs.idempotency_key: SQLITE_CONSTRAINT', { kind: 'unique', constraint: 'cad_jobs_idem_key', table: 'cad_jobs', column: 'idempotency_key' }],
    ["D1_ERROR: UNIQUE constraint failed: index 'cad_jobs_idem_key_null_rfq': SQLITE_CONSTRAINT", { kind: 'unique', constraint: 'cad_jobs_idem_key', table: 'cad_jobs', column: null }],
    ['D1_ERROR: UNIQUE constraint failed: rfqs.id: SQLITE_CONSTRAINT_PRIMARYKEY', { kind: 'unique', constraint: 'rfqs_pkey', table: 'rfqs', column: 'id' }],
    ['D1_ERROR: FOREIGN KEY constraint failed: SQLITE_CONSTRAINT', { kind: 'foreign_key', constraint: null, table: null, column: null }],
    ['D1_ERROR: CHECK constraint failed: policy_check: SQLITE_CONSTRAINT', { kind: 'policy', constraint: 'policy_check', table: null, column: null }],
    ['D1_ERROR: CHECK constraint failed: rfqs_source_check: SQLITE_CONSTRAINT', { kind: 'check', constraint: 'rfqs_source_check', table: null, column: null }],
    ['D1_ERROR: NOT NULL constraint failed: rfqs.company_name: SQLITE_CONSTRAINT', { kind: 'not_null', constraint: null, table: 'rfqs', column: 'company_name' }],
  ])('%s', (message, shape) => {
    expect(sqlErrorShape(new Error(message))).toEqual(shape);
  });

  it.each([
    ['D1_ERROR: string or blob too big: SQLITE_TOOBIG', 'too_big'],
    ['D1_ERROR: statement too long: SQLITE_TOOBIG', 'too_big'],
    ['D1_ERROR: too many SQL variables at offset 512: SQLITE_ERROR', 'too_big'],
    ['D1_ERROR: LIKE or GLOB pattern too complex: SQLITE_ERROR', 'too_big'],
    ['D1_ERROR: D1 DB is overloaded. Too many requests queued.', 'unavailable'],
    ['D1_ERROR: Network connection lost.', 'unavailable'],
    ['D1_ERROR: Internal error in D1 DB storage caused object to be reset.', 'unavailable'],
    ['D1_ERROR: some new transient failure', 'unavailable'],
    ['TypeError: fetch failed', 'unavailable'],
    ['D1_ERROR: no such table: nope: SQLITE_ERROR', 'other'],
    ["D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'", 'other'],
    ['something unexpected', 'other'],
  ])('%s → %s', (message, kind) => {
    expect(sqlErrorShape(new Error(message)).kind).toBe(kind);
  });

  it('reads the cause chain and passes an SqlError through', () => {
    const wrapped = new Error('D1 batch failed', { cause: new Error('D1_ERROR: FOREIGN KEY constraint failed: SQLITE_CONSTRAINT') });
    expect(sqlErrorShape(wrapped).kind).toBe('foreign_key');
    const shape: SqlErrorShape = { kind: 'check', constraint: 'x', table: null, column: null };
    expect(sqlErrorShape(new SqlError(shape, null))).toBe(shape);
  });

  it('d1Driver wraps failures as SqlError with the shape', async () => {
    const db = createSqliteDriver({ migrations: false, sql: MINI_DDL });
    const driver = d1Driver(db.d1);
    const err = await driver.all({ sql: 'INSERT INTO "parents" ("id", "name") VALUES (?, NULL)', params: [P] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SqlError);
    expect((err as SqlError).shape.kind).toBe('not_null');
    expect(await driver.batch([])).toEqual([]);
  });
});
