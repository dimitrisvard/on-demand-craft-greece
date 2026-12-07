// Helpers shared by the SQL-function ports (PHASE7_SPEC.md §4.7, §4.3.3, G7-7): exact decimal arithmetic rounded as
// numeric does, Postgres argument casts with their error texts, jsonb key order and text output, UTC date helpers,
// the mapping of constraint failures to PostgREST codes, and the D1 limit check that runs before any statement of a
// function is sent.

import { describe, expect, it } from 'vitest';
import { SqlError } from '../../../src/data/driver';
import { SqlLimitError } from '../../../src/data/sql/json-expr';
import { SCHEMA } from '../../../src/data/schema.generated';
import type { SqlDriver, SqlStatement } from '../../../src/data/types';
import {
  addMonths,
  bigintArg,
  boolText,
  constraintError,
  ddmmyyyy,
  dec,
  decAdd,
  decCmp,
  decDiv,
  decMul,
  decRound,
  decSub,
  decToNumber,
  intText,
  isoMillis,
  jsonbOrder,
  jsonbText,
  jsonEqual,
  RpcError,
  runBatch,
  runOne,
  textArg,
  timestampArg,
  txt,
  uuidArg,
} from '../../../src/data/rpc/util';

const n = (s: string): number => decToNumber(dec(s));

describe('exact decimals', () => {
  it('parse numbers, numeric text and exponents; refuse other text with 22P02', () => {
    expect(dec('12.30')).toEqual({ n: 1230n, s: 2 });
    expect(dec(-0.5)).toEqual({ n: -5n, s: 1 });
    expect(decToNumber(dec('1.5e3'))).toBe(1500);
    expect(decToNumber(dec('.25'))).toBe(0.25);
    expect(() => dec('12,5')).toThrow(new RpcError('22P02', 'invalid input syntax for type numeric: "12,5"'));
    expect(() => dec(Number.NaN)).toThrow(RpcError);
  });

  it('round half away from zero on the decimal digits, not on the binary value', () => {
    expect(decToNumber(decRound(dec('1.005'), 2))).toBe(1.01);
    expect(decToNumber(decRound(dec('-1.005'), 2))).toBe(-1.01);
    expect(decToNumber(decRound(dec('2.0049'), 2))).toBe(2);
    expect(decToNumber(decRound(dec('3.075'), 2))).toBe(3.08);
    expect(decToNumber(decRound(dec('0.5'), 0))).toBe(1);
    expect(decToNumber(decRound(dec('-0.4'), 0))).toBe(0);
  });

  it('add, subtract, multiply, divide and compare exactly', () => {
    expect(decToNumber(decAdd(dec('0.1'), dec('0.2')))).toBe(0.3);
    expect(decToNumber(decSub(dec('4500000'), dec('1200000.25')))).toBe(3299999.75);
    expect(decToNumber(decMul(dec('2.05'), dec('1.5')))).toBe(3.075);
    expect(decToNumber(decDiv(dec('2'), dec('3'), 2))).toBe(0.67);
    expect(decToNumber(decDiv(dec('-2'), dec('3'), 2))).toBe(-0.67);
    expect(decToNumber(decDiv(dec('1'), dec('8'), 2))).toBe(0.13);
    expect(decCmp(dec('1.10'), dec('1.1'))).toBe(0);
    expect(decCmp(dec('-1'), dec('0'))).toBe(-1);
    expect(n('-0.00')).toBe(0);
    expect(Object.is(n('-0.00'), -0)).toBe(false);
  });
});

describe('argument casts with the Postgres error texts', () => {
  it('uuid: the input forms Postgres accepts, canonical lower case; others 22P02', () => {
    const canonical = 'a0000000-0000-4000-8000-00000000000b';
    expect(uuidArg('A0000000-0000-4000-8000-00000000000B')).toBe(canonical);
    expect(uuidArg('{a0000000-0000-4000-8000-00000000000b}')).toBe(canonical);
    expect(uuidArg(canonical.replace(/-/g, '').toUpperCase())).toBe(canonical);
    expect(uuidArg(null)).toBeNull();
    expect(() => uuidArg('nope')).toThrow(new RpcError('22P02', 'invalid input syntax for type uuid: "nope"'));
  });

  it('boolean: unique prefixes of true/false/yes/no, on/off, 1/0; an ambiguous prefix is refused', () => {
    for (const t of ['t', 'TRUE', 'ye', 'on', '1', ' y ']) expect(boolText(t), t).toBe(true);
    for (const f of ['f', 'False', 'no', 'off', '0', 'of']) expect(boolText(f), f).toBe(false);
    expect(() => boolText('o')).toThrow(new RpcError('22P02', 'invalid input syntax for type boolean: "o"'));
    expect(boolText(null)).toBeNull();
  });

  it('integer and bigint: range and syntax', () => {
    expect(intText(' 42 ')).toBe(42);
    expect(() => intText('2147483648')).toThrow(new RpcError('22003', 'value "2147483648" is out of range for type integer'));
    expect(() => intText('4.5')).toThrow(new RpcError('22P02', 'invalid input syntax for type integer: "4.5"'));
    expect(bigintArg('9007199254740991')).toBe(9007199254740991);
    expect(() => bigintArg(1.5)).toThrow(RpcError);
  });

  it('timestamptz: canonical UTC text; a value that is not a time is 22007', () => {
    expect(timestampArg('2026-12-06 12:00+02:00')).toBe('2026-12-06T10:00:00+00:00');
    expect(timestampArg(new Date('2026-12-06T10:00:00.120Z'))).toBe('2026-12-06T10:00:00.12+00:00');
    expect(() => timestampArg('tomorrow')).toThrow(new RpcError('22007', 'invalid input syntax for type timestamp with time zone: "tomorrow"'));
  });

  it('text and ->> extraction', () => {
    expect(textArg(3)).toBe('3');
    expect(textArg({ b: 1, a: [true] })).toBe('{"a": [true], "b": 1}');
    expect(txt({ q: 2, b: false, s: 'x', o: { z: 1 }, nil: null }, 'q')).toBe('2');
    expect(txt({ b: false }, 'b')).toBe('false');
    expect(txt({ o: { z: 1 } }, 'o')).toBe('{"z": 1}');
    expect(txt({ nil: null }, 'nil')).toBeNull();
    expect(txt(['x'], '0')).toBeNull();
  });
});

describe('jsonb helpers', () => {
  it('key order: shorter keys first, then byte order, recursively', () => {
    const v = jsonbOrder({ bb: 1, c: { zz: 1, y: 2 }, a: [{ dd: 1, b: 2 }] });
    expect(JSON.stringify(v)).toBe('{"a":[{"b":2,"dd":1}],"c":{"y":2,"zz":1},"bb":1}');
    expect(jsonbText(v)).toBe('{"a": [{"b": 2, "dd": 1}], "c": {"y": 2, "zz": 1}, "bb": 1}');
  });

  it('equality ignores key order and compares numbers by value', () => {
    expect(jsonEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2.0 }], a: 1 })).toBe(true);
    expect(jsonEqual({ a: 1 }, { a: 1, b: null })).toBe(false);
    expect(jsonEqual([1, 2], [2, 1])).toBe(false);
  });
});

describe('dates (UTC)', () => {
  it('DDMMYYYY of the UTC day, month arithmetic clamped to the month length, millisecond ISO text', () => {
    expect(ddmmyyyy(new Date('2026-12-06T23:59:59.999Z'))).toBe('06122026');
    expect(ddmmyyyy(new Date('2026-12-07T00:00:00.000Z'))).toBe('07122026');
    expect(addMonths(new Date('2026-01-31T10:00:00Z'), 1).toISOString()).toBe('2026-02-28T10:00:00.000Z');
    expect(addMonths(new Date('2026-03-31T10:00:00Z'), -13).toISOString()).toBe('2025-02-28T10:00:00.000Z');
    expect(isoMillis('2026-12-06T10:00:00.5+00:00')).toBe('2026-12-06T10:00:00.500Z');
    expect(isoMillis('2026-12-06T10:00:00.123456+00:00')).toBe('2026-12-06T10:00:00.123Z');
    expect(isoMillis('2026-12-06T10:00:00+00:00')).toBe('2026-12-06T10:00:00.000Z');
  });
});

describe('statements of a function', () => {
  const recording = (): { driver: SqlDriver; sent: SqlStatement[] } => {
    const sent: SqlStatement[] = [];
    return {
      sent,
      driver: {
        async all(stmt) {
          sent.push(stmt);
          return { rows: [], changes: 0, lastRowId: null };
        },
        async batch(stmts) {
          sent.push(...stmts);
          return stmts.map(() => ({ rows: [], changes: 0, lastRowId: null }));
        },
      },
    };
  };

  it('a statement over a D1 limit is refused before anything is sent', async () => {
    const { driver, sent } = recording();
    const params = Array.from({ length: 101 }, (_, i) => i);
    const wide = { sql: `SELECT ${params.map(() => '?').join(', ')}`, params };
    await expect(runBatch(driver, [{ sql: 'SELECT 1', params: [] }, wide])).rejects.toBeInstanceOf(SqlLimitError);
    await expect(runOne(driver, { sql: `SELECT '${'x'.repeat(100_001)}'`, params: [] })).rejects.toBeInstanceOf(SqlLimitError);
    expect(sent).toEqual([]);
    await runOne(driver, { sql: 'SELECT ?', params: [1] });
    expect(sent).toHaveLength(1);
  });

  it('constraint failures become the PostgREST codes and statuses of §4.4.8; other failures pass unchanged', () => {
    const stmts = [{ sql: 'INSERT INTO "orders" ("id") VALUES (?)', params: ['x'] }];
    const fail = (kind: 'unique' | 'foreign_key' | 'check' | 'not_null' | 'unavailable', constraint: string | null = null, table: string | null = null, column: string | null = null) =>
      constraintError(new SqlError({ kind, constraint, table, column }, new Error('x')), stmts);
    expect(fail('unique', 'orders_pkey')).toEqual(new RpcError('23505', 'duplicate key value violates unique constraint "orders_pkey"', 409));
    expect((fail('unique', 'orders_pkey') as RpcError).status).toBe(409);
    expect((fail('foreign_key') as RpcError).code).toBe('23503');
    expect((fail('foreign_key') as RpcError).status).toBe(409);
    // The FK is named as the engine names it: the first FK of the first changed table that has one.
    const ordersFk = SCHEMA.tables.orders.foreignKeys[0].name;
    expect(ordersFk).toMatch(/^orders_/);
    expect((fail('foreign_key') as RpcError).message).toBe(`insert or update on table "orders" violates foreign key constraint "${ordersFk}"`);
    const fk = (sqls: string[]) => (constraintError(new SqlError({ kind: 'foreign_key', constraint: null, table: null, column: null }, new Error('x')),
      sqls.map((sql) => ({ sql, params: [] }))) as RpcError).message;
    // A table without FKs first: the next changed table that has one is named.
    expect(fk(['UPDATE "_policy_guard" SET "ok" = 1', 'INSERT INTO "orders" ("id") VALUES (1)']))
      .toBe(`insert or update on table "orders" violates foreign key constraint "${ordersFk}"`);
    // Deletes only: the delete form with a child FK that blocks it.
    expect(fk(['DELETE FROM "customers" WHERE "id" = 1'])).toMatch(/^update or delete on table "customers" violates foreign key constraint "[a-z0-9_]+" on table "[a-z0-9_]+"$/);
    expect(fail('check', 'orders_status_check')).toMatchObject({ code: '23514', status: 400, message: 'new row for relation "orders" violates check constraint "orders_status_check"' });
    expect(fail('not_null', null, 'orders', 'title')).toMatchObject({ code: '23502', status: 400, message: 'null value in column "title" of relation "orders" violates not-null constraint' });
    const unavailable = new SqlError({ kind: 'unavailable', constraint: null, table: null, column: null }, new Error('x'));
    expect(constraintError(unavailable, stmts)).toBe(unavailable);
  });
});
