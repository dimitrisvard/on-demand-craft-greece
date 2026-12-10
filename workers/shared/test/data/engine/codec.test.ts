// Codecs and canonical timestamps (PHASE7_SPEC.md §4.3.1-§4.3.3, §5.2): every ColumnKind round-trips, the accepted
// timestamp forms are canonicalised to UTC, numeric(p,s) rounds half away from zero on the decimal string.
import { describe, expect, it } from 'vitest';
import {
  CodecError,
  canonicalDate,
  canonicalTime,
  canonicalTimestamp,
  decodeValue,
  encodeValue,
  jsonExpr,
  nowCanonical,
  parsePgArrayLiteral,
  roundNumeric,
  sqlLiteral,
} from '../../../src/data/codec';
import * as time from '../../../src/data/time';
import type { ColumnKind, ColumnMeta } from '../../../src/data/types';

function col(kind: ColumnKind, extra: Partial<ColumnMeta> = {}): ColumnMeta {
  return { name: 'c', kind, pgType: kind, nullable: true, default: null, ...extra };
}

function codecError(fn: () => unknown): { code: string; message: string } {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(CodecError);
    return { code: (e as CodecError).code, message: (e as CodecError).message };
  }
  throw new Error('expected a CodecError');
}

describe('canonicalTimestamp', () => {
  it.each([
    ['2026-02-22T07:01:54.50318+00:00', '2026-02-22T07:01:54.50318+00:00'],
    ['2026-02-22T07:01:54.503180+00:00', '2026-02-22T07:01:54.50318+00:00'],
    ['2026-02-22T07:01:54.000+00:00', '2026-02-22T07:01:54+00:00'],
    ['2026-02-22T07:01:54Z', '2026-02-22T07:01:54+00:00'],
    ['2026-02-22 07:01:54.5z', '2026-02-22T07:01:54.5+00:00'],
    ['2026-02-22T09:01:54.123456+02:00', '2026-02-22T07:01:54.123456+00:00'],
    ['2026-02-22T09:01:54+0200', '2026-02-22T07:01:54+00:00'],
    ['2026-02-22T04:01:54-03', '2026-02-22T07:01:54+00:00'],
    ['2026-02-22T07:01:54', '2026-02-22T07:01:54+00:00'],
    ['2026-02-22T07:01:54.1234565Z', '2026-02-22T07:01:54.123457+00:00'],
    ['2026-02-22T07:01:54.1234564Z', '2026-02-22T07:01:54.123456+00:00'],
    ['2026-12-31T23:59:59.9999996Z', '2027-01-01T00:00:00+00:00'],
    ['2026-01-01T00:30:00+01:00', '2025-12-31T23:30:00+00:00'],
    ['2024-02-29T12:00:00Z', '2024-02-29T12:00:00+00:00'],
    ['2026-12-01T24:00:00Z', '2026-12-02T00:00:00+00:00'],
  ])('%s → %s', (input, expected) => {
    expect(canonicalTimestamp(input)).toBe(expected);
  });

  it('accepts a date alone (midnight UTC) and a time without seconds', () => {
    expect(canonicalTimestamp('2026-12-01')).toBe('2026-12-01T00:00:00+00:00');
    expect(canonicalTimestamp('2026-12-01T10:30')).toBe('2026-12-01T10:30:00+00:00');
    expect(canonicalTimestamp('2026-12-01 10:30+02:00')).toBe('2026-12-01T08:30:00+00:00');
  });

  it('converts Date values with millisecond precision', () => {
    expect(canonicalTimestamp(new Date(Date.UTC(2026, 0, 2, 3, 4, 8, 900)))).toBe('2026-01-02T03:04:08.9+00:00');
    expect(nowCanonical(new Date(Date.UTC(2026, 0, 2, 3, 4, 10, 0)))).toBe('2026-01-02T03:04:10+00:00');
    expect(nowCanonical(new Date(Date.UTC(2026, 0, 2, 3, 4, 10, 120)))).toBe('2026-01-02T03:04:10.12+00:00');
  });

  it.each([
    'Thu Jan 01 1970 00:00:00 GMT+0000 (Coordinated Universal Time)',
    'undefined',
    '',
    '2026-02-30',
    '2026-13-01',
    '2026-12-01T25:00:00Z',
    '2026-12-01T10:60:00Z',
    '2026-12-01T10:00:00+16:00',
    '2026-12-01T10:00:00.Z',
    '26-12-01',
  ])('refuses %j with 22P02', (input) => {
    const e = codecError(() => canonicalTimestamp(input));
    expect(e.code).toBe('22P02');
    expect(e.message).toBe(`invalid input syntax for type timestamp with time zone: "${input}"`);
  });

  it('sorts as text in time order (fixed-width prefix, + before . and digits)', () => {
    const values = [
      '2026-02-22T07:01:54.5+00:00',
      '2026-02-22T07:01:54+00:00',
      '2026-02-22T07:01:54.05+00:00',
      '2026-02-22T07:01:55+00:00',
      '2026-02-22T07:01:54.123456+00:00',
    ];
    const byText = [...values].sort();
    const byTime = [...values].sort((a, b) => Date.parse(a) - Date.parse(b) || a.length - b.length);
    expect(byText).toEqual(byTime);
  });

  it('time.ts re-exports the same functions', () => {
    expect(time.canonicalTimestamp).toBe(canonicalTimestamp);
    expect(time.nowCanonical).toBe(nowCanonical);
    expect(time.canonicalDate).toBe(canonicalDate);
    expect(time.canonicalTime).toBe(canonicalTime);
  });
});

describe('canonicalDate and canonicalTime', () => {
  it('dates', () => {
    expect(canonicalDate('2026-12-01')).toBe('2026-12-01');
    expect(canonicalDate('2026-12-01T23:30:00-02:00')).toBe('2026-12-02');
    expect(canonicalDate(new Date(Date.UTC(2026, 5, 7, 23, 0)))).toBe('2026-06-07');
    expect(codecError(() => canonicalDate('2026-02-29'))).toEqual({ code: '22P02', message: 'invalid input syntax for type date: "2026-02-29"' });
  });

  it('times', () => {
    expect(canonicalTime('09:00')).toBe('09:00:00');
    expect(canonicalTime('09:00:00')).toBe('09:00:00');
    expect(canonicalTime('09:00:00.500')).toBe('09:00:00.5');
    expect(canonicalTime('23:59:59.9999999')).toBe('24:00:00');
    expect(canonicalTime('2026-12-01T10:30:15+02:00')).toBe('08:30:15');
    expect(codecError(() => canonicalTime('9am')).code).toBe('22P02');
    expect(codecError(() => canonicalTime('12:61')).message).toBe('invalid input syntax for type time: "12:61"');
  });
});

describe('roundNumeric and numeric(p,s)', () => {
  const n102 = col('real', { pgType: 'numeric(10,2)', precision: 10, scale: 2 });

  it.each([
    [12.345, 12.35],
    [-12.345, -12.35],
    [1.005, 1.01],
    [2.675, 2.68],
    [12.3, 12.3],
    [0.004, 0],
    [-0.004, 0],
    [99999999.994, 99999999.99],
  ])('%s → %s', (input, expected) => {
    expect(roundNumeric(n102, input)).toBe(expected);
    expect(encodeValue(n102, input)).toBe(expected);
    expect(encodeValue(n102, String(input))).toBe(expected);
  });

  it('overflow → 22003', () => {
    expect(codecError(() => encodeValue(n102, 123456789.1))).toEqual({ code: '22003', message: 'numeric field overflow' });
    expect(codecError(() => roundNumeric(n102, 99999999.995)).code).toBe('22003');
  });

  it('plain numeric keeps the value', () => {
    const plain = col('real', { pgType: 'numeric' });
    expect(roundNumeric(plain, 1.23456789)).toBe(1.23456789);
    expect(encodeValue(plain, '1e3')).toBe(1000);
  });

  it('refuses non-numbers', () => {
    expect(codecError(() => encodeValue(n102, 'abc'))).toEqual({ code: '22P02', message: 'invalid input syntax for type numeric: "abc"' });
    expect(codecError(() => encodeValue(n102, Number.NaN)).code).toBe('22P02');
  });
});

describe('encodeValue / decodeValue round trips', () => {
  const cases: Array<[ColumnMeta, unknown, unknown, unknown]> = [
    // [column, JSON in, stored, JSON out]
    [col('uuid'), 'A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'],
    [col('uuid'), '{a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11}', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'],
    [col('uuid'), 'a0eebc999c0b4ef8bb6d6bb9bd380a11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'],
    [col('text'), 'Ελληνικά "quoted"', 'Ελληνικά "quoted"', 'Ελληνικά "quoted"'],
    [col('int', { pgType: 'integer' }), '42', 42, 42],
    [col('int', { pgType: 'integer' }), -7, -7, -7],
    [col('bigint', { pgType: 'bigint' }), 9007199254740991, 9007199254740991, 9007199254740991],
    [col('real', { pgType: 'numeric' }), 12.5, 12.5, 12.5],
    [col('bool'), true, 1, true],
    [col('bool'), 'off', 0, false],
    [col('bool'), 'T', 1, true],
    [col('bool'), 'yes', 1, true],
    [col('bool'), '0', 0, false],
    [col('timestamptz'), '2026-02-22T09:01:54.50318+02:00', '2026-02-22T07:01:54.50318+00:00', '2026-02-22T07:01:54.50318+00:00'],
    [col('date'), '2026-12-01', '2026-12-01', '2026-12-01'],
    [col('time'), '09:00', '09:00:00', '09:00:00'],
    [col('json'), { b: 1, a: [true, null, 'x'] }, '{"b":1,"a":[true,null,"x"]}', { b: 1, a: [true, null, 'x'] }],
    [col('json'), 'just text', '"just text"', 'just text'],
    [col('json'), [], '[]', []],
    [col('text_array'), ['a', 'b c'], '["a","b c"]', ['a', 'b c']],
    [col('text_array'), '{a,"b c",NULL,"x,y","q\\"t"}', '["a","b c",null,"x,y","q\\"t"]', ['a', 'b c', null, 'x,y', 'q"t']],
    [col('text_array'), '{}', '[]', []],
    [col('int_array'), '{1,2,3,4,5}', '[1,2,3,4,5]', [1, 2, 3, 4, 5]],
    [col('int_array'), [1, '2'], '[1,2]', [1, 2]],
    [col('uuid_array'), ['A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11'], '["a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11"]', ['a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11']],
    [col('enum', { pgType: 'rfq_status', enumValues: ['draft', 'sent'] }), 'sent', 'sent', 'sent'],
  ];

  it.each(cases)('%# %j', (c, input, stored, output) => {
    expect(encodeValue(c, input)).toEqual(stored);
    expect(decodeValue(c, encodeValue(c, input))).toEqual(output);
  });

  it('null and undefined are NULL for every kind', () => {
    for (const kind of ['uuid', 'text', 'int', 'bigint', 'real', 'bool', 'timestamptz', 'date', 'time', 'json', 'text_array', 'int_array', 'uuid_array', 'enum'] as const) {
      expect(encodeValue(col(kind), null)).toBeNull();
      expect(encodeValue(col(kind), undefined)).toBeNull();
      expect(decodeValue(col(kind), null)).toBeNull();
    }
  });

  it('refusals carry the Postgres codes and messages', () => {
    expect(codecError(() => encodeValue(col('uuid'), 'undefined'))).toEqual({ code: '22P02', message: 'invalid input syntax for type uuid: "undefined"' });
    expect(codecError(() => encodeValue(col('enum', { pgType: 'rfq_status', enumValues: ['draft'] }), 'nope'))).toEqual({
      code: '22P02',
      message: 'invalid input value for enum rfq_status: "nope"',
    });
    expect(codecError(() => encodeValue(col('int', { pgType: 'integer' }), 1.5))).toEqual({ code: '22P02', message: 'invalid input syntax for type integer: "1.5"' });
    expect(codecError(() => encodeValue(col('int', { pgType: 'integer' }), 3000000000))).toEqual({ code: '22003', message: 'value "3000000000" is out of range for type integer' });
    expect(codecError(() => encodeValue(col('int', { pgType: 'smallint' }), 40000)).code).toBe('22003');
    expect(codecError(() => encodeValue(col('bigint', { pgType: 'bigint' }), 2 ** 60)).code).toBe('22003');
    expect(codecError(() => encodeValue(col('bool'), 'maybe'))).toEqual({ code: '22P02', message: 'invalid input syntax for type boolean: "maybe"' });
    expect(codecError(() => encodeValue(col('timestamptz'), 12)).code).toBe('22P02');
    expect(codecError(() => encodeValue(col('text_array'), '{a,{b}}'))).toEqual({ code: '22P02', message: 'malformed array literal: "{a,{b}}"' });
    expect(codecError(() => encodeValue(col('text_array'), [['a']])).code).toBe('22P02');
    expect(codecError(() => encodeValue(col('int_array'), '{1,x}')).code).toBe('22P02');
    expect(codecError(() => encodeValue(col('text'), 'a\u0000b')).code).toBe('22P05');
    expect(codecError(() => encodeValue(col('json'), { a: 'a\u0000b' })).code).toBe('22P05');
    expect(codecError(() => encodeValue(col('text', { maxLength: 3 }), 'abcd'))).toEqual({ code: '22001', message: 'value too long for type character varying(3)' });
    expect(encodeValue(col('text', { maxLength: 3 }), 'αβγ')).toBe('αβγ');
  });
});

describe('parsePgArrayLiteral', () => {
  it.each([
    ['{}', []],
    ['{a}', ['a']],
    ['{ a , b }', ['a', 'b']],
    ['{"a,b","(c)"}', ['a,b', '(c)']],
    ['{NULL,null,"NULL"}', [null, null, 'NULL']],
    ['{"a\\\\b"}', ['a\\b']],
  ])('%s', (input, expected) => {
    expect(parsePgArrayLiteral(input)).toEqual(expected);
  });

  it.each(['a,b', '{a,}', '{,a}', '{"a}', '{a"b}', '{{a}}'])('refuses %s', (input) => {
    expect(parsePgArrayLiteral(input)).toBeNull();
  });
});

describe('jsonExpr and sqlLiteral', () => {
  it('converts booleans, JSON and arrays in SQL', () => {
    expect(jsonExpr(col('bool'), 't0."b"')).toBe(`CASE WHEN t0."b" IS NULL THEN NULL WHEN t0."b" THEN json('true') ELSE json('false') END`);
    expect(jsonExpr(col('json'), 't0."j"')).toBe('json(t0."j")');
    expect(jsonExpr(col('int_array'), 'x')).toBe('json(x)');
    expect(jsonExpr(col('text'), 'x')).toBe('x');
    expect(jsonExpr(col('timestamptz'), 'x')).toBe('x');
  });

  it('literals', () => {
    expect(sqlLiteral(col('text'), "O'Brien")).toBe("'O''Brien'");
    expect(sqlLiteral(col('int'), 5)).toBe('5');
    expect(sqlLiteral(col('real'), 1.5)).toBe('1.5');
    expect(sqlLiteral(col('text'), null)).toBe('NULL');
  });
});
