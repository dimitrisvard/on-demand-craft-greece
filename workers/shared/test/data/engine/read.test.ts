// Reads through /rest/v1 (PHASE7_SPEC.md §4.4.2-§4.4.4, §5.2): every operator on the column kinds it accepts,
// negations, or=, in with quoted values, cs/ov, order with the NULLS defaults and NOCASE, limit/offset and the
// MAX_ROWS cap, count with Content-Range, HEAD, single, and the select grammar with embeds.
import { beforeEach, describe, expect, it } from 'vitest';
import type { EngineFixture } from '../../helpers/data-fixtures';
import { SERVICE, engineFixture, restCall, seed } from '../../helpers/data-fixtures';
import { C1, C2, C3, MINI_DDL, MINI_SCHEMA, P1, P2 } from './mini-schema';

const K1 = 'aaaa0000-0000-4000-8000-000000000001';
const K2 = 'aaaa0000-0000-4000-8000-000000000002';
const K3 = 'aaaa0000-0000-4000-8000-000000000003';
const K4 = 'aaaa0000-0000-4000-8000-000000000004';

let fx: EngineFixture;

function get(target: string, params: Array<[string, string]> = [], headers: Record<string, string> = {}) {
  return restCall(fx.engine, SERVICE, 'GET', target, params, { headers });
}

async function ids(params: Array<[string, string]>): Promise<string[]> {
  const r = await get('kinds', [['select', 'id'], ...params, ['order', 'id.asc']]);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return (r.body as Array<{ id: string }>).map((x) => x.id);
}

beforeEach(() => {
  fx = engineFixture({ migrations: false, sql: MINI_DDL, schema: MINI_SCHEMA });
  seed(fx.db, MINI_SCHEMA, 'kinds', [
    {
      id: K1, t: 'Alpha', vc: 'a_b@x.eu', i: 1, b: 9007199254740991, n: 12.3, p: 0.5, flag: true, ts: '2026-12-01T10:00:00Z', d: '2026-12-01',
      tm: '09:00:00', j: { url: 'https://x', n: 1, ok: true, tags: ['a', 'b'], nested: { k: 'v' }, nil: null }, ta: ['red', 'blue'], ia: [1, 2], ua: [P1], st: 'draft',
    },
    { id: K2, t: 'beta', vc: 'aXb@x.eu', i: 2, n: 1.5, flag: false, ts: '2026-12-02T10:00:00.5Z', d: '2026-12-02', j: ['_csv_only', 'x'], ta: ['green'], ia: [3], st: 'closed' },
    { id: K3, t: 'Gamma ελληνικά', i: 3, flag: null, ts: '2026-11-30T23:59:59Z', j: { url: 'https://y' }, ta: [], st: 'sent' },
    { id: K4, t: null, i: null, flag: true },
  ]);
  seed(fx.db, MINI_SCHEMA, 'parents', [
    { id: P1, name: 'P one', code: 'p1' },
    { id: P2, name: 'P two', code: 'p2' },
  ]);
  seed(fx.db, MINI_SCHEMA, 'children', [
    { id: C1, parent_id: P1, label: 'first' },
    { id: C2, parent_id: P1, label: 'second' },
    { id: C3, parent_id: null, label: 'orphan' },
  ]);
  seed(fx.db, MINI_SCHEMA, 'grandkids', [{ id: 'abababab-0000-4000-8000-000000000001', child_id: C1, v: 'g' }]);
});

describe('values and kinds', () => {
  it('returns every kind in its JSON form', async () => {
    const r = await get('kinds', [['id', `eq.${K1}`]]);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(r.body).toEqual([
      {
        id: K1, t: 'Alpha', vc: 'a_b@x.eu', i: 1, b: 9007199254740991, n: 12.3, p: 0.5, flag: true, ts: '2026-12-01T10:00:00+00:00', d: '2026-12-01', tm: '09:00:00',
        j: { url: 'https://x', n: 1, ok: true, tags: ['a', 'b'], nested: { k: 'v' }, nil: null }, ta: ['red', 'blue'], ia: [1, 2], ua: [P1], st: 'draft',
        note: 'none', req: 'x', created_at: expect.any(String), updated_at: expect.any(String),
      },
    ]);
  });

  it('selects listed and quoted columns only', async () => {
    const r = await get('kinds', [['select', 'id,"t",flag'], ['id', `eq.${K2}`]]);
    expect(r.body).toEqual([{ id: K2, t: 'beta', flag: false }]);
  });
});

describe('comparison operators', () => {
  it('eq/neq/gt/gte/lt/lte on text, int, bigint, real, bool, enum, uuid, timestamps, dates, times', async () => {
    expect(await ids([['t', 'eq.Alpha']])).toEqual([K1]);
    expect(await ids([['i', 'gt.1']])).toEqual([K2, K3]);
    expect(await ids([['i', 'gte.2'], ['i', 'lte.2']])).toEqual([K2]);
    expect(await ids([['i', 'lt.2']])).toEqual([K1]);
    expect(await ids([['i', 'neq.2']])).toEqual([K1, K3]);
    expect(await ids([['b', 'eq.9007199254740991']])).toEqual([K1]);
    expect(await ids([['n', 'eq.12.30']])).toEqual([K1]);
    expect(await ids([['n', 'gt.2']])).toEqual([K1]);
    expect(await ids([['flag', 'eq.true']])).toEqual([K1, K4]);
    expect(await ids([['flag', 'eq.false']])).toEqual([K2]);
    expect(await ids([['st', 'eq.sent']])).toEqual([K3]);
    expect(await ids([['id', `eq.${K2.toUpperCase()}`]])).toEqual([K2]);
    expect(await ids([['ts', 'gte.2026-12-01']])).toEqual([K1, K2]);
    expect(await ids([['ts', 'gte.2026-12-02T12:00:00+02:00']])).toEqual([K2]);
    expect(await ids([['ts', 'lt.2026-12-02T10:00:00.5Z']])).toEqual([K1, K3]);
    expect(await ids([['d', 'eq.2026-12-02']])).toEqual([K2]);
    expect(await ids([['tm', 'eq.09:00']])).toEqual([K1]);
  });

  it('eq on json and array columns compares the JSON value', async () => {
    expect(await ids([['ta', 'eq.{red,blue}']])).toEqual([K1]);
    expect(await ids([['ia', 'eq.[3]']])).toEqual([K2]);
    expect(await ids([['j', 'eq.{"url": "https://y"}']])).toEqual([K3]);
  });

  it('a value that does not encode → 400 22P02', async () => {
    const r = await get('kinds', [['id', 'eq.undefined']]);
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ code: '22P02', details: null, hint: null, message: 'invalid input syntax for type uuid: "undefined"' });
    expect((await get('kinds', [['st', 'eq.nope']])).body.code).toBe('22P02');
    expect((await get('kinds', [['i', 'eq.abc']])).body.code).toBe('22P02');
    expect((await get('kinds', [['ts', 'gte.Thu Jan 01 1970 00:00:00 GMT+0000 (Coordinated Universal Time)']])).body.code).toBe('22P02');
  });
});

describe('like and ilike', () => {
  it('like is case-sensitive, ilike folds ASCII', async () => {
    expect(await ids([['t', 'like.Al%']])).toEqual([K1]);
    expect(await ids([['t', 'like.al%']])).toEqual([]);
    expect(await ids([['t', 'ilike.al%']])).toEqual([K1]);
    expect(await ids([['t', 'ilike.*ET*']])).toEqual([K2]);
  });

  it('_ keeps its wildcard meaning; an escaped _ is literal', async () => {
    expect(await ids([['vc', 'ilike.a_b@x.eu']])).toEqual([K1, K2]);
    expect(await ids([['vc', 'ilike.a\\_b@x.eu']])).toEqual([K1]);
    expect(await ids([['vc', 'like.a\\_b@x.eu']])).toEqual([K1]);
  });

  it('Greek text: ilike folds ASCII only (F7-10)', async () => {
    expect(await ids([['t', 'ilike.%ελληνικά%']])).toEqual([K3]);
    expect(await ids([['t', 'ilike.%ΕΛΛΗΝΙΚΆ%']])).toEqual([]);
  });

  it('%term% over 50 bytes uses instr; a long literal uses equality; a long _-only pattern uses length/substr', async () => {
    const long = `x${'y'.repeat(60)}z`;
    seed(fx.db, MINI_SCHEMA, 'kinds', [{ id: 'aaaa0000-0000-4000-8000-000000000009', t: `pre ${long} post`, vc: null }]);
    expect(await ids([['t', `ilike.%${long}%`]])).toEqual(['aaaa0000-0000-4000-8000-000000000009']);
    expect(await ids([['t', `ilike.pre ${long} post`]])).toEqual(['aaaa0000-0000-4000-8000-000000000009']);
    expect(await ids([['t', `like.pre ${long} pos_`]])).toEqual(['aaaa0000-0000-4000-8000-000000000009']);
    expect(await ids([['t', `like.pre ${long}%`]])).toEqual(['aaaa0000-0000-4000-8000-000000000009']);
  });

  it('a long pattern with % in the middle → 400 PGRST100', async () => {
    const r = await get('kinds', [['t', `like.${'a'.repeat(30)}%${'b'.repeat(30)}`]]);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('PGRST100');
    expect(r.body.message).toBe('pattern too long');
  });

  it('like on a numeric column is refused', async () => {
    expect((await get('kinds', [['i', 'like.1%']])).body.code).toBe('PGRST100');
  });
});

describe('is, in and negations', () => {
  it('is.null / is.true / is.false and not.is.null', async () => {
    expect(await ids([['t', 'is.null']])).toEqual([K4]);
    expect(await ids([['t', 'not.is.null']])).toEqual([K1, K2, K3]);
    expect(await ids([['flag', 'is.true']])).toEqual([K1, K4]);
    expect(await ids([['flag', 'not.is.true']])).toEqual([K2, K3]);
    expect(await ids([['flag', 'is.false']])).toEqual([K2]);
    expect((await get('kinds', [['t', 'is.maybe']])).body.code).toBe('PGRST100');
  });

  it('in with quoted values containing , ( ) and not.in', async () => {
    seed(fx.db, MINI_SCHEMA, 'kinds', [{ id: 'aaaa0000-0000-4000-8000-000000000008', t: 'a,(b)' }]);
    expect(await ids([['t', 'in.("a,(b)",beta)']])).toEqual([K2, 'aaaa0000-0000-4000-8000-000000000008']);
    expect(await ids([['i', 'in.(1,3)']])).toEqual([K1, K3]);
    expect(await ids([['i', 'not.in.(1,3)']])).toEqual([K2]);
    expect(await ids([['id', 'in.()']])).toEqual([]);
    expect(await ids([['st', 'not.in.(draft,closed)']])).toEqual([K3]);
  });

  it('in with 1,000 values binds one parameter', async () => {
    const values = Array.from({ length: 999 }, (_, i) => `aaaa0000-0000-4000-8000-1${String(i).padStart(11, '0')}`);
    values.push(K2);
    fx.db.log.length = 0;
    expect(await ids([['id', `in.(${values.join(',')})`]])).toEqual([K2]);
    const stmt = fx.db.log.find((s) => s.sql.includes('json_each'))!;
    expect(stmt.params.filter((p) => typeof p === 'string' && p.startsWith('['))).toHaveLength(1);
  });
});

describe('or=', () => {
  it('the live strings: two and three ilike terms, and user_id.eq,email.ilike', async () => {
    expect(await ids([['or', '(t.ilike.%alp%,vc.ilike.%alp%)']])).toEqual([K1]);
    expect(await ids([['or', '(t.ilike.%gam%,vc.ilike.%gam%,st.eq.closed)']])).toEqual([K2, K3]);
    expect(await ids([['or', `(id.eq.${K4},vc.ilike.a\\_b@x.eu)`]])).toEqual([K1, K4]);
  });

  it('negated terms and in inside or', async () => {
    expect(await ids([['or', '(i.in.(1,2),t.not.is.null)'], ['flag', 'is.false']])).toEqual([K2]);
  });

  it('an unparsable or → 400 PGRST100; nested logic refused', async () => {
    expect((await get('kinds', [['or', '(t.eq.a,t.eq.b']])).body.code).toBe('PGRST100');
    expect((await get('kinds', [['or', '(t.eq.a,)']])).body.code).toBe('PGRST100');
    expect((await get('kinds', [['or', '(and(t.eq.a,i.eq.1),i.eq.2)']])).body.code).toBe('PGRST100');
    expect((await get('kinds', [['and', '(t.eq.a,i.eq.1)']])).body.code).toBe('PGRST100');
    expect((await get('kinds', [['or', 't.eq.a']])).body.code).toBe('PGRST100');
  });

  it('the first ) after a term closes the list and the text after it is not read, as on PostgREST', async () => {
    // (t.eq.Alpha,t.eq.(b)) reads t = Alpha or t = (b; the last ) is after the list.
    expect(await ids([['or', '(t.eq.Alpha,t.eq.(b))']])).toEqual([K1]);
    expect(await ids([['or', '(i.eq.2),i.eq.3)']])).toEqual([K2]);
    expect(await ids([['i', 'in.(1,3)x']])).toEqual([K1, K3]);
  });
});

describe('cs and ov', () => {
  it('cs on text[] with an array literal and a JSON array; cs.{} true for non-NULL rows only', async () => {
    expect(await ids([['ta', 'cs.{red}']])).toEqual([K1]);
    expect(await ids([['ta', 'cs.["red","blue"]']])).toEqual([K1]);
    expect(await ids([['ta', 'cs.{red,green}']])).toEqual([]);
    expect(await ids([['ta', 'cs.{}']])).toEqual([K1, K2, K3]);
    expect(await ids([['ta', 'not.cs.{red}']])).toEqual([K2, K3]);
  });

  it('cs on json with an array literal {a,b} and a JSON array; not.cs excludes NULL rows', async () => {
    expect(await ids([['j', 'cs.{_csv_only}']])).toEqual([K2]);
    expect(await ids([['j', 'cs.["x"]']])).toEqual([K2]);
    expect(await ids([['j', 'not.cs.["_csv_only"]']])).toEqual([K1, K3]);
  });

  it('cs with an object operand: scalars of every type, nested objects, arrays', async () => {
    expect(await ids([['j', 'cs.{"url":"https://x"}']])).toEqual([K1]);
    expect(await ids([['j', 'cs.{"n":1,"ok":true,"nil":null}']])).toEqual([K1]);
    expect(await ids([['j', 'cs.{"n":1.0}']])).toEqual([K1]);
    expect(await ids([['j', 'cs.{"ok":false}']])).toEqual([]);
    expect(await ids([['j', 'cs.{"nested":{"k":"v"}}']])).toEqual([K1]);
    expect(await ids([['j', 'cs.{"nested":{"k":"w"}}']])).toEqual([]);
    expect(await ids([['j', 'cs.{"tags":["b"]}']])).toEqual([K1]);
    expect(await ids([['j', 'cs.{}']])).toEqual([K1, K3]);
  });

  describe('containment skips NULL elements of the stored array, as Postgres does', () => {
    const N1 = 'aaaa0000-0000-4000-8000-000000000011';
    const N2 = 'aaaa0000-0000-4000-8000-000000000012';
    const N3 = 'aaaa0000-0000-4000-8000-000000000013';
    const N4 = 'aaaa0000-0000-4000-8000-000000000014';

    it('text[]: a stored NULL element does not make every operand contained (cs and not.cs)', async () => {
      seed(fx.db, MINI_SCHEMA, 'kinds', [{ id: N1, ta: ['cnc', null] }, { id: N2, ta: ['medical'] }]);
      expect(await ids([['ta', 'cs.{medical}']])).toEqual([N2]);
      expect(await ids([['ta', 'cs.{cnc}']])).toEqual([N1]);
      expect(await ids([['ta', 'not.cs.{medical}']])).toEqual([K1, K2, K3, N1]);
      // A NULL operand element is never contained, even in an array that holds a NULL.
      expect(await ids([['ta', 'cs.{cnc,NULL}']])).toEqual([]);
      expect(await ids([['ta', 'cs.{}']])).toEqual([K1, K2, K3, N1, N2]);
    });

    it('jsonb: a stored null element does not make every operand contained (cs and not.cs)', async () => {
      seed(fx.db, MINI_SCHEMA, 'kinds', [{ id: N1, j: ['scraped', null] }, { id: N2, j: ['vip'] }]);
      expect(await ids([['j', 'cs.{vip}']])).toEqual([N2]);
      expect(await ids([['j', 'cs.["vip"]']])).toEqual([N2]);
      expect(await ids([['j', 'not.cs.["_csv_only"]']])).toEqual([K1, K3, N1, N2]);
      // A JSON null operand element matches a stored null, as jsonb containment does.
      expect(await ids([['j', 'cs.[null]']])).toEqual([N1]);
      expect(await ids([['j', 'cs.["scraped",null]']])).toEqual([N1]);
      // The same rule inside an object operand's array.
      seed(fx.db, MINI_SCHEMA, 'kinds', [{ id: N3, j: { tags: ['a', null] } }]);
      expect(await ids([['j', 'cs.{"tags":["b"]}']])).toEqual([K1]);
      expect(await ids([['j', 'cs.{"tags":[null]}']])).toEqual([N3]);
    });

    it('jsonb: true and false are not the numbers 1 and 0; integer and real are one numeric type', async () => {
      seed(fx.db, MINI_SCHEMA, 'kinds', [{ id: N1, j: [1] }, { id: N2, j: [true] }, { id: N3, j: { tags: [0] } }]);
      // A stored real (2.0, as data written by another client may hold it) equals the integer 2.
      fx.db.db.prepare('INSERT INTO "kinds" ("id", "j") VALUES (?, ?)').run(N4, '[2.0]');
      expect(await ids([['j', 'cs.[true]']])).toEqual([N2]);
      expect(await ids([['j', 'cs.[1]']])).toEqual([N1]);
      expect(await ids([['j', 'cs.[1.0]']])).toEqual([N1]);
      expect(await ids([['j', 'cs.[2]']])).toEqual([N4]);
      expect(await ids([['j', 'cs.["1"]']])).toEqual([]);
      expect(await ids([['j', 'not.cs.[true]']])).toEqual([K1, K2, K3, N1, N3, N4]);
      expect(await ids([['j', 'cs.{"tags":[false]}']])).toEqual([]);
      expect(await ids([['j', 'cs.{"tags":[0]}']])).toEqual([N3]);
    });
  });

  it('cs refusals: arrays of objects, keys with quotes, non-array operands, non-array columns', async () => {
    expect((await get('kinds', [['j', 'cs.{"tags":[{"a":1}]}']])).body.code).toBe('PGRST100');
    expect((await get('kinds', [['j', 'cs.[{"a":1}]']])).body.code).toBe('PGRST100');
    expect((await get('kinds', [['j', 'cs.{"a\\"b":1}']])).body.code).toBe('PGRST100');
    expect((await get('kinds', [['j', 'cs.plain']])).body.code).toBe('PGRST100');
    expect((await get('kinds', [['t', 'cs.{a}']])).body.code).toBe('PGRST100');
  });

  it('ov on arrays; not.ov excludes NULL rows', async () => {
    expect(await ids([['ta', 'ov.{green,red}']])).toEqual([K1, K2]);
    expect(await ids([['ia', 'ov.{3,9}']])).toEqual([K2]);
    expect(await ids([['ta', 'not.ov.{red}']])).toEqual([K2, K3]);
    expect((await get('kinds', [['j', 'ov.{a}']])).body.code).toBe('PGRST100');
  });
});

describe('order, limit, offset', () => {
  async function ordered(order: string): Promise<Array<string | null>> {
    const r = await get('kinds', [['select', 't'], ['order', order]]);
    return (r.body as Array<{ t: string | null }>).map((x) => x.t);
  }

  it('ASC → NULLS LAST, DESC → NULLS FIRST, explicit nulls and NOCASE then binary', async () => {
    expect(await ordered('t.asc')).toEqual(['Alpha', 'beta', 'Gamma ελληνικά', null]);
    expect(await ordered('t.desc')).toEqual([null, 'Gamma ελληνικά', 'beta', 'Alpha']);
    expect(await ordered('t.asc.nullsfirst')).toEqual([null, 'Alpha', 'beta', 'Gamma ελληνικά']);
    expect(await ordered('t.desc.nullslast')).toEqual(['Gamma ελληνικά', 'beta', 'Alpha', null]);
    expect(await ordered('t')).toEqual(['Alpha', 'beta', 'Gamma ελληνικά', null]);
  });

  it('enums sort by label order; several terms', async () => {
    const r = await get('kinds', [['select', 'st'], ['st', 'not.is.null'], ['order', 'st.desc']]);
    expect(r.body.map((x: { st: string }) => x.st)).toEqual(['closed', 'sent', 'draft']);
    const two = await get('kinds', [['select', 'id'], ['order', 'flag.desc,i.asc']]);
    expect(two.body.map((x: { id: string }) => x.id)).toEqual([K3, K1, K4, K2]);
  });

  it('limit and offset; bad values → 400; unknown order column → 42703', async () => {
    const r = await get('kinds', [['select', 'i'], ['i', 'not.is.null'], ['order', 'i.asc'], ['limit', '1'], ['offset', '1']]);
    expect(r.body).toEqual([{ i: 2 }]);
    expect(r.headers.get('content-range')).toBe('1-1/*');
    expect((await get('kinds', [['limit', '-1']])).status).toBe(400);
    expect((await get('kinds', [['offset', 'x']])).body.code).toBe('PGRST100');
    const bad = await get('kinds', [['order', 'nope.asc']]);
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ code: '42703', details: null, hint: null, message: 'column kinds.nope does not exist' });
  });
});

describe('count, Content-Range, HEAD and single', () => {
  it('count=exact with rows, none, and without count', async () => {
    const r = await get('kinds', [['select', 'id'], ['limit', '2']], { Prefer: 'count=exact' });
    expect(r.headers.get('content-range')).toBe('0-1/4');
    const none = await get('kinds', [['t', 'eq.nothing']], { Prefer: 'count=exact' });
    expect(none.headers.get('content-range')).toBe('*/0');
    expect(none.body).toEqual([]);
    const noCount = await get('kinds', [['t', 'eq.nothing']]);
    expect(noCount.headers.get('content-range')).toBe('*/*');
    expect((await get('kinds', [['select', 'id']], { Prefer: 'count=planned' })).headers.get('content-range')).toBe('0-3/4');
  });

  it('HEAD has the headers and no body', async () => {
    const r = await restCall(fx.engine, SERVICE, 'HEAD', 'kinds', [['select', '*']], { headers: { Prefer: 'count=exact' } });
    expect(r.status).toBe(200);
    expect(r.text).toBe('');
    expect(r.headers.get('content-range')).toBe('0-3/4');
  });

  it('single: one object; 0 and 2 rows → 406 with the exact body', async () => {
    const accept = { Accept: 'application/vnd.pgrst.object+json' };
    const one = await get('kinds', [['select', 'id'], ['id', `eq.${K1}`]], accept);
    expect(one.status).toBe(200);
    expect(one.headers.get('content-type')).toBe('application/vnd.pgrst.object+json; charset=utf-8');
    expect(one.body).toEqual({ id: K1 });
    const zero = await get('kinds', [['id', `eq.${P1}`]], accept);
    expect(zero.status).toBe(406);
    expect(zero.text).toBe('{"code":"PGRST116","details":"The result contains 0 rows","hint":null,"message":"JSON object requested, multiple (or no) rows returned"}');
    const two = await get('kinds', [['i', 'in.(1,2)']], accept);
    expect(two.status).toBe(406);
    expect(two.text).toBe('{"code":"PGRST116","details":"The result contains 2 rows","hint":null,"message":"JSON object requested, multiple (or no) rows returned"}');
  });
});

describe('MAX_ROWS cap (F7-29)', () => {
  it('a 1,001-row table: no limit → 1,000 rows, limit=5000 → 1,000, count reports 1,001', async () => {
    const values = Array.from({ length: 1001 }, (_, i) => `('w${String(i).padStart(4, '0')}', 'row')`).join(', ');
    fx.db.exec(`INSERT INTO "wide" ("id", "c01") VALUES ${values}`);
    const all = await get('wide', [['select', 'id']]);
    expect(all.body).toHaveLength(1000);
    expect(all.headers.get('content-range')).toBe('0-999/*');
    const big = await get('wide', [['select', 'id'], ['limit', '5000']]);
    expect(big.body).toHaveLength(1000);
    const counted = await get('wide', [['select', 'id']], { Prefer: 'count=exact' });
    expect(counted.headers.get('content-range')).toBe('0-999/1001');
    const tail = await get('wide', [['select', 'id'], ['offset', '1000']], { Prefer: 'count=exact' });
    expect(tail.body).toHaveLength(1);
    expect(tail.headers.get('content-range')).toBe('1000-1000/1001');
  });
});

describe('select grammar and embeds', () => {
  it('to-one object, to-one null, to-many array and []', async () => {
    const r = await get('children', [['select', 'id,label,parents(name)'], ['order', 'label.asc']]);
    expect(r.body).toEqual([
      { id: C1, label: 'first', parents: { name: 'P one' } },
      { id: C3, label: 'orphan', parents: null },
      { id: C2, label: 'second', parents: { name: 'P one' } },
    ]);
    const many = await get('parents', [['select', 'code,children(label)'], ['order', 'code.asc']]);
    expect(many.body).toEqual([
      { code: 'p1', children: [{ label: 'first' }, { label: 'second' }] },
      { code: 'p2', children: [] },
    ]);
  });

  it('aliases and nesting (two and three levels)', async () => {
    const r = await get('grandkids', [['select', 'v,kid:children(label,parent:parents(*))']]);
    expect(r.body).toEqual([{ v: 'g', kid: { label: 'first', parent: { id: P1, name: 'P one', code: 'p1' } } }]);
    const three = await get('parents', [['select', 'code,children(label,grandkids(v,children(label)))'], ['code', 'eq.p1']]);
    expect(three.body).toEqual([
      { code: 'p1', children: [{ label: 'first', grandkids: [{ v: 'g', children: { label: 'first' } }] }, { label: 'second', grandkids: [] }] },
    ]);
  });

  it('ambiguous → 300 PGRST201; unknown → 400 PGRST200; deeper than 3 → PGRST100', async () => {
    const amb = await get('parents', [['select', 'id,twofk(id)']]);
    expect(amb.status).toBe(300);
    expect(amb.body.code).toBe('PGRST201');
    const unknown = await get('parents', [['select', 'id,nothing(id)']]);
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe('PGRST200');
    expect(unknown.body.message).toBe("Could not find a relationship between 'parents' and 'nothing' in the schema cache");
    const unrelated = await get('parents', [['select', 'id,wide(id)']]);
    expect(unrelated.body.code).toBe('PGRST200');
    const deep = await get('parents', [['select', 'id,children(id,grandkids(id,children(id,parents(id))))']]);
    expect(deep.body.code).toBe('PGRST100');
  });

  it.each([
    ['id::text'],
    ['j->>url'],
    ['j->url'],
    ['count()'],
    ['children!inner(id)'],
    ['children!children_parent_id_fkey(id)'],
    ['...children(id)'],
    ['alias:name'],
    ['id,'],
    ['children()'],
  ])('refuses %s with 400 PGRST100', async (select) => {
    const r = await get('parents', [['select', select]]);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('PGRST100');
  });

  it('unknown column → 42703; filters on embedded resources → PGRST100', async () => {
    const r = await get('parents', [['select', 'id,nope']]);
    expect(r.body).toEqual({ code: '42703', details: null, hint: null, message: 'column parents.nope does not exist' });
    expect((await get('parents', [['select', 'id,children(nope)']])).body.message).toBe('column children.nope does not exist');
    expect((await get('parents', [['nope', 'eq.1']])).body.code).toBe('42703');
    expect((await get('parents', [['select', 'id,children(id)'], ['children.label', 'eq.x']])).body.code).toBe('PGRST100');
    expect((await get('parents', [['select', 'id,children(id)'], ['children.order', 'id.asc']])).body.code).toBe('PGRST100');
  });

  it('a 70-column table is read as one json_object chain', async () => {
    const W1 = 'dddddddd-0000-4000-8000-000000000001';
    fx.db.exec(`INSERT INTO "wide" ("id", "c01", "c63", "c64", "c69") VALUES ('${W1}', 'a', 'b', 'c', 'd')`);
    fx.db.log.length = 0;
    const r = await get('wide', [['id', `eq.${W1}`]]);
    expect(Object.keys(r.body[0])).toHaveLength(70);
    expect(r.body[0]).toMatchObject({ id: W1, c01: 'a', c63: 'b', c64: 'c', c69: 'd', c02: null });
    expect(fx.db.log[0].sql).toContain('json_insert(json_object(');
  });
});
