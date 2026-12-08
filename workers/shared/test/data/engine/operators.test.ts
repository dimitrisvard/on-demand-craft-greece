// Every filter operator of §4.4.3 on every column kind it accepts, the not. forms, the live or= strings of the
// frontend (FE §2.4), and the SQL forms the like/ilike strategies choose for long patterns (PHASE7_SPEC.md §4.4.3,
// §5.2 and the review cases). Values are synthetic (G7-6).
import { beforeEach, describe, expect, it } from 'vitest';
import type { EngineFixture } from '../../helpers/data-fixtures';
import { SERVICE, engineFixture, restCall, seed } from '../../helpers/data-fixtures';
import { SCHEMA } from '../../../src/data/schema.generated';
import { MINI_DDL, MINI_SCHEMA } from './mini-schema';

const R1 = 'aaaa0000-0000-4000-8000-000000000001';
const R2 = 'aaaa0000-0000-4000-8000-000000000002';
const R3 = 'aaaa0000-0000-4000-8000-000000000003';
const R4 = 'aaaa0000-0000-4000-8000-000000000004';
const U1 = '10000000-0000-4000-8000-000000000001';
const U2 = '20000000-0000-4000-8000-000000000002';
const U3 = '30000000-0000-4000-8000-000000000003';

let fx: EngineFixture;

async function ids(table: string, params: Array<[string, string]>, order = 'id.asc'): Promise<string[]> {
  const r = await restCall(fx.engine, SERVICE, 'GET', table, [['select', 'id'], ...params, ['order', order]]);
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return (r.body as Array<{ id: string }>).map((x) => x.id);
}

/** The SQL of the last read statement the driver ran. */
function lastReadSql(): string {
  const reads = fx.db.log.filter((s) => s.sql.startsWith('SELECT'));
  return reads[reads.length - 1].sql;
}

describe('operator × column kind (mini schema)', () => {
  beforeEach(() => {
    fx = engineFixture({ migrations: false, sql: MINI_DDL, schema: MINI_SCHEMA });
    seed(fx.db, MINI_SCHEMA, 'kinds', [
      { id: R1, t: 'apple', i: 1, b: 10, n: 1.5, p: 0.25, flag: false, ts: '2026-01-01T00:00:00Z', d: '2026-01-01', tm: '08:00:00', st: 'draft', ua: [U1], ta: ['a'], ia: [1], j: { k: 1 } },
      { id: R2, t: 'banana', i: 2, b: 20, n: 2.5, p: 0.5, flag: true, ts: '2026-02-01T00:00:00.25Z', d: '2026-02-01', tm: '09:00:00.5', st: 'sent', ua: [U2], ta: ['b'], ia: [2], j: { k: 2 } },
      { id: R3, t: 'cherry', i: 3, b: 30, n: 3.5, p: 0.75, flag: true, ts: '2026-03-01T00:00:00Z', d: '2026-03-01', tm: '10:00:00', st: 'closed', ua: [U3], ta: ['c'], ia: [3], j: { k: 3 } },
      { id: R4 },
    ]);
  });

  // [column, low, middle, high] in the column's order; the middle value belongs to R2, low to R1, high to R3.
  const scalar: Array<[string, string, string, string]> = [
    ['t', 'apple', 'banana', 'cherry'],
    ['i', '1', '2', '3'],
    ['b', '10', '20', '30'],
    ['n', '1.5', '2.50', '3.5'],
    ['p', '0.25', '0.5', '0.75'],
    ['ts', '2026-01-01T00:00:00Z', '2026-02-01 02:00:00.25+02:00', '2026-03-01'],
    ['d', '2026-01-01', '2026-02-01', '2026-03-01'],
    ['tm', '08:00', '09:00:00.500', '10:00:00'],
    ['st', 'draft', 'sent', 'closed'],
    ['id', R1.toUpperCase(), R2, `{${R3}}`],
  ];

  it.each(scalar)('%s: eq, neq, gt, gte, lt, lte, in, not.in, not.eq, is.null, not.is.null', async (col, low, mid, high) => {
    const nonNull = col === 'id' ? [R1, R2, R3, R4] : [R1, R2, R3];
    expect(await ids('kinds', [[col, `eq.${mid}`]])).toEqual([R2]);
    expect(await ids('kinds', [[col, `neq.${mid}`]])).toEqual(nonNull.filter((x) => x !== R2 && (col === 'id' || x !== R4)));
    expect(await ids('kinds', [[col, `not.eq.${mid}`]])).toEqual(nonNull.filter((x) => x !== R2));
    expect(await ids('kinds', [[col, `gt.${mid}`]])).toEqual(col === 'id' ? [R3, R4] : [R3]);
    expect(await ids('kinds', [[col, `gte.${mid}`]])).toEqual(col === 'id' ? [R2, R3, R4] : [R2, R3]);
    expect(await ids('kinds', [[col, `lt.${mid}`]])).toEqual([R1]);
    expect(await ids('kinds', [[col, `lte.${mid}`]])).toEqual([R1, R2]);
    expect(await ids('kinds', [[col, `in.(${low},"${high}")`]])).toEqual([R1, R3]);
    expect(await ids('kinds', [[col, `not.in.(${low},${high})`]])).toEqual(col === 'id' ? [R2, R4] : [R2]);
    expect(await ids('kinds', [[col, 'is.null']])).toEqual(col === 'id' ? [] : [R4]);
    expect(await ids('kinds', [[col, 'not.is.null']])).toEqual(nonNull);
  });

  it('bool: eq with the Postgres text forms, is.true/is.false and their negations', async () => {
    expect(await ids('kinds', [['flag', 'eq.t']])).toEqual([R2, R3]);
    expect(await ids('kinds', [['flag', 'eq.off']])).toEqual([R1]);
    expect(await ids('kinds', [['flag', 'neq.true']])).toEqual([R1]);
    expect(await ids('kinds', [['flag', 'in.(false,true)']])).toEqual([R1, R2, R3]);
    expect(await ids('kinds', [['flag', 'is.true']])).toEqual([R2, R3]);
    expect(await ids('kinds', [['flag', 'is.false']])).toEqual([R1]);
    expect(await ids('kinds', [['flag', 'not.is.false']])).toEqual([R2, R3, R4]);
    expect(await ids('kinds', [['flag', 'is.null']])).toEqual([R4]);
  });

  it('enum comparisons follow the label order (draft < sent < closed), not the text order', async () => {
    expect(await ids('kinds', [['st', 'gt.draft']])).toEqual([R2, R3]);
    expect(await ids('kinds', [['st', 'lt.closed']])).toEqual([R1, R2]);
    expect((await restCall(fx.engine, SERVICE, 'GET', 'kinds', [['st', 'gt.unknown']])).body.code).toBe('22P02');
  });

  it('like and ilike on the text-stored kinds (text, enum, uuid, date, time, timestamptz)', async () => {
    expect(await ids('kinds', [['t', 'like.b%']])).toEqual([R2]);
    expect(await ids('kinds', [['t', 'ilike.B*A']])).toEqual([R2]);
    expect(await ids('kinds', [['t', 'not.like.b%']])).toEqual([R1, R3]);
    expect(await ids('kinds', [['t', 'not.ilike.%E%']])).toEqual([R2]);
    expect(await ids('kinds', [['st', 'like.s%']])).toEqual([R2]);
    expect(await ids('kinds', [['id', 'like.aaaa0000*0002']])).toEqual([R2]);
    expect(await ids('kinds', [['d', 'like.2026-02-*']])).toEqual([R2]);
    expect(await ids('kinds', [['tm', 'like.09:*']])).toEqual([R2]);
    expect(await ids('kinds', [['ts', 'like.2026-03-*']])).toEqual([R3]);
    for (const col of ['i', 'b', 'n', 'flag', 'j', 'ta']) {
      expect((await restCall(fx.engine, SERVICE, 'GET', 'kinds', [[col, 'like.1%']])).body.code, col).toBe('PGRST100');
    }
  });

  it('cs and ov on every array kind; cs on json; both refused on scalar kinds', async () => {
    expect(await ids('kinds', [['ta', 'cs.{b}']])).toEqual([R2]);
    expect(await ids('kinds', [['ia', 'cs.{3}']])).toEqual([R3]);
    expect(await ids('kinds', [['ua', `cs.{${U1.toUpperCase()}}`]])).toEqual([R1]);
    expect(await ids('kinds', [['ta', 'ov.{a,c}']])).toEqual([R1, R3]);
    expect(await ids('kinds', [['ia', 'ov.[2,3]']])).toEqual([R2, R3]);
    expect(await ids('kinds', [['ua', `ov.{${U2},${U3}}`]])).toEqual([R2, R3]);
    expect(await ids('kinds', [['ia', 'not.ov.{1}']])).toEqual([R2, R3]);
    expect(await ids('kinds', [['j', 'cs.{"k":2}']])).toEqual([R2]);
    expect(await ids('kinds', [['j', 'not.cs.{"k":2}']])).toEqual([R1, R3]);
    for (const [col, op] of [['t', 'cs'], ['i', 'ov'], ['st', 'cs'], ['j', 'ov']]) {
      expect((await restCall(fx.engine, SERVICE, 'GET', 'kinds', [[col, `${op}.{a}`]])).body.code, `${col} ${op}`).toBe('PGRST100');
    }
    expect((await restCall(fx.engine, SERVICE, 'GET', 'kinds', [['ia', 'cs.{x}']])).body.code).toBe('22P02');
  });

  it('cs.{a,b} and cs.{"k":…} inside or=() are each one term', async () => {
    const R5 = 'aaaa0000-0000-4000-8000-000000000005';
    seed(fx.db, MINI_SCHEMA, 'kinds', [{ id: R5, ta: ['a', 'b'] }]);
    expect(await ids('kinds', [['or', '(ta.cs.{a,b},t.eq.cherry)']])).toEqual([R3, R5]);
    expect(await ids('kinds', [['or', '(ta.not.cs.{a,b},j.cs.{"k":1})']])).toEqual([R1, R2, R3]);
  });

  it('json and arrays accept eq/neq only; in is refused on them', async () => {
    expect(await ids('kinds', [['ia', 'eq.{2}']])).toEqual([R2]);
    expect(await ids('kinds', [['j', 'neq.{"k":2}']])).toEqual([R1, R3]);
    for (const [col, v] of [['ia', 'gt.{2}'], ['j', 'lt.{}'], ['ta', 'in.(a)'], ['j', 'in.(1)']]) {
      expect((await restCall(fx.engine, SERVICE, 'GET', 'kinds', [[col, v]])).body.code, `${col} ${v}`).toBe('PGRST100');
    }
  });

  it('several parameters on one column are ANDed', async () => {
    expect(await ids('kinds', [['i', 'gte.1'], ['i', 'lt.3'], ['i', 'neq.1']])).toEqual([R2]);
  });

  it('count=exact reports 0-9/42 for the first ten of 42 rows', async () => {
    const values = Array.from({ length: 42 }, (_, i) => `('w${String(i).padStart(3, '0')}')`).join(', ');
    fx.db.exec(`INSERT INTO "wide" ("id") VALUES ${values}`);
    const r = await restCall(fx.engine, SERVICE, 'GET', 'wide', [['select', 'id'], ['limit', '10'], ['order', 'id.asc']], { headers: { Prefer: 'count=exact' } });
    expect(r.body).toHaveLength(10);
    expect(r.headers.get('content-range')).toBe('0-9/42');
  });
});

describe('like/ilike strategies for long patterns (review cases)', () => {
  const LONG = `${'a'.repeat(50)}_b@x.eu`; // 57 characters: a 50-character local part and an underscore
  const R5 = 'aaaa0000-0000-4000-8000-000000000005';

  beforeEach(() => {
    fx = engineFixture({ migrations: false, sql: MINI_DDL, schema: MINI_SCHEMA });
    seed(fx.db, MINI_SCHEMA, 'kinds', [
      { id: R1, t: LONG },
      { id: R2, t: LONG.replace('_', 'Z') },
      { id: R3, t: `prefix ${'q'.repeat(60)} suffix` },
      { id: R4, t: 'a_b@x.eu' },
      { id: R5, t: 'aZb@x.eu' },
    ]);
  });

  it('email=ilike.a\\_b@x.eu matches only the literal address', async () => {
    expect(await ids('kinds', [['t', 'ilike.a\\_b@x.eu']])).toEqual([R4]);
    expect(await ids('kinds', [['t', 'ilike.a_b@x.eu']])).toEqual([R4, R5]);
  });

  it('a 60-byte literal ilike with an escaped _ uses equality (no 400)', async () => {
    const R6 = 'aaaa0000-0000-4000-8000-000000000006';
    const R7 = 'aaaa0000-0000-4000-8000-000000000007';
    const address = `${'a'.repeat(53)}_b@x.eu`;
    expect(new TextEncoder().encode(address).length).toBe(60);
    seed(fx.db, MINI_SCHEMA, 'kinds', [{ id: R6, t: address }, { id: R7, t: address.replace('_', 'Z') }]);
    expect(await ids('kinds', [['t', `ilike.${address.replace('_', '\\_').toUpperCase()}`]])).toEqual([R6]);
    expect(lastReadSql()).toContain('lower(t0."t") = lower(?)');
  });

  it('email.ilike.<long address with _> inside or=() uses the length/substr form', async () => {
    expect(await ids('kinds', [['or', `(id.eq.${R3},t.ilike.${LONG})`]])).toEqual([R1, R2, R3]);
    expect(lastReadSql()).toMatch(/length\(t0\."t"\) = 57 AND lower\(substr\(t0\."t", 1, 50\)\) = lower\(\?\) AND lower\(substr\(t0\."t", 52, 6\)\) = lower\(\?\)/);
  });

  it('%term% over 50 bytes uses instr; 60 bytes with % in the middle → 400; a 51-byte GLOB → 400, 50 bytes accepted', async () => {
    const q = 'q'.repeat(60);
    expect(await ids('kinds', [['t', `like.%${q}%`]])).toEqual([R3]);
    expect(lastReadSql()).toContain('instr(t0."t", ?) > 0');
    const sixty = await restCall(fx.engine, SERVICE, 'GET', 'kinds', [['t', `like.${'a'.repeat(30)}%${'b'.repeat(29)}`]]);
    expect(sixty.status).toBe(400);
    expect(sixty.body).toMatchObject({ code: 'PGRST100', message: 'pattern too long' });
    const glob51 = await restCall(fx.engine, SERVICE, 'GET', 'kinds', [['t', `like.${'a'.repeat(25)}%${'b'.repeat(25)}`]]);
    expect(glob51.status).toBe(400);
    expect(glob51.body.code).toBe('PGRST100');
    expect(await ids('kinds', [['t', `like.prefix%${'q'.repeat(36)} suffix`]])).toEqual([R3]);
    expect(lastReadSql()).toContain('GLOB ?');
    const glob50 = fx.db.log.filter((s) => s.sql.includes('GLOB ?')).pop()!;
    expect(new TextEncoder().encode(String(glob50.params.find((p) => typeof p === 'string' && p.includes('*')))).length).toBe(50);
  });

  it('a prefix or suffix pattern over 50 bytes uses substr (no 400)', async () => {
    expect(await ids('kinds', [['t', `like.prefix ${'q'.repeat(60)}%`]])).toEqual([R3]);
    expect(await ids('kinds', [['t', `ilike.%${'Q'.repeat(60)} SUFFIX`]])).toEqual([R3]);
  });
});

describe('the live or= strings (FE §2.4) on the full schema', () => {
  const L1 = 'b0000000-0000-4000-8000-000000000001';
  const L2 = 'b0000000-0000-4000-8000-000000000002';
  const L3 = 'b0000000-0000-4000-8000-000000000003';
  const M1 = 'c0000000-0000-4000-8000-000000000001';
  const M2 = 'c0000000-0000-4000-8000-000000000002';
  const C1 = 'd0000000-0000-4000-8000-000000000001';
  const C2 = 'd0000000-0000-4000-8000-000000000002';
  const C3 = 'd0000000-0000-4000-8000-000000000003';
  const USER = 'e0000000-0000-4000-8000-000000000001';

  beforeEach(() => {
    fx = engineFixture();
    fx.db.exec('PRAGMA foreign_keys = OFF');
    seed(fx.db, SCHEMA, 'leads', [
      { id: L1, title: 'Need CNC parts', body: 'aluminium brackets', source: 'reddit' },
      { id: L2, title: 'Laser cutting', body: 'Looking for CNC shop', source: 'reddit' },
      { id: L3, title: 'Unrelated', body: null, source: 'hackernews' },
    ]);
    seed(fx.db, SCHEMA, 'catalog_materials', [
      { id: M1, name: 'Steel S235', material_grade: '1.0038', supplier: 'Synthetic Metals', category_id: M2, form_factor: 'sheet' },
      { id: M2, name: 'Aluminium', material_grade: 'EN AW-5754', supplier: null, category_id: M2, form_factor: 'sheet' },
    ]);
    seed(fx.db, SCHEMA, 'customers', [
      { id: C1, user_id: USER, email: 'other@example.invalid' },
      { id: C2, user_id: null, email: 'Me_Myself@Example.invalid' },
      { id: C3, user_id: null, email: 'meXmyself@example.invalid' },
    ]);
  });

  it('LeadMonitorPage: title.ilike.%s%,body.ilike.%s% (NULL bodies are not an error)', async () => {
    expect(await ids('leads', [['or', '(title.ilike.%cnc%,body.ilike.%cnc%)']])).toEqual([L1, L2]);
  });

  it('catalogApi: name, material_grade and supplier ilike terms', async () => {
    expect(await ids('catalog_materials', [['or', '(name.ilike.%5754%,material_grade.ilike.%5754%,supplier.ilike.%5754%)']])).toEqual([M2]);
    expect(await ids('catalog_materials', [['or', '(name.ilike.%synthetic%,material_grade.ilike.%synthetic%,supplier.ilike.%synthetic%)']])).toEqual([M1]);
  });

  it('myCustomer: user_id.eq.<uid>,email.ilike.<address> (an _ in the address keeps its wildcard meaning)', async () => {
    expect(await ids('customers', [['or', `(user_id.eq.${USER},email.ilike.me_myself@example.invalid)`]])).toEqual([C1, C2, C3]);
    expect(await ids('customers', [['or', `(user_id.eq.${USER},email.ilike.nobody@example.invalid)`]])).toEqual([C1]);
  });

  it('user text with a , changes the grammar as on PostgREST: an unparsable result → 400 PGRST100', async () => {
    const r = await restCall(fx.engine, SERVICE, 'GET', 'leads', [['or', '(title.ilike.%a,b%,body.ilike.%a,b%)']]);
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('PGRST100');
  });

  it('a ) in user text closes or=() as on PostgREST: 200, filtered by the first term up to that ) only', async () => {
    const L4 = 'b0000000-0000-4000-8000-000000000004';
    const L5 = 'b0000000-0000-4000-8000-000000000005';
    const L6 = 'b0000000-0000-4000-8000-000000000006';
    seed(fx.db, SCHEMA, 'leads', [
      { id: L4, title: 'Bolts M8 (A2', body: null, source: 'reddit' },
      { id: L5, title: 'Bolts M8 (A2) steel', body: null, source: 'reddit' },
      { id: L6, title: 'Bolts', body: 'need M8 (A2) bolts', source: 'reddit' },
    ]);
    // The value of the title term is %M8 (A2; the body term after the ) is not read.
    expect(await ids('leads', [['or', '(title.ilike.%M8 (A2)%,body.ilike.%M8 (A2)%)']])).toEqual([L4]);
  });

  it('or= with spaces after its commas and in() lists with spaces after the ( answer as on PostgREST', async () => {
    expect(await ids('leads', [['or', '(title.eq.Unrelated, body.ilike.%brackets%)']])).toEqual([L1, L3]);
    expect(await ids('leads', [['source', 'in.( hackernews)']])).toEqual([L3]);
    expect(await ids('leads', [['source', 'in.(reddit, hackernews)']])).toEqual([L1, L2]);
  });

  it('an unbalanced ( in user text is an ordinary character inside or=()', async () => {
    const L4 = 'b0000000-0000-4000-8000-000000000004';
    seed(fx.db, SCHEMA, 'leads', [{ id: L4, title: 'Need a bracket (open type', body: null, source: 'reddit' }]);
    expect(await ids('leads', [['or', '(title.ilike.%(x%,body.ilike.%(x%)']])).toEqual([]);
    expect(await ids('leads', [['or', '(title.ilike.%bracket (open%,body.ilike.%bracket (open%)']])).toEqual([L4]);
  });

  it('LeadMonitorPage and catalogApi: a single " in the search text (two and three terms)', async () => {
    const L4 = 'b0000000-0000-4000-8000-000000000004';
    const L5 = 'b0000000-0000-4000-8000-000000000005';
    const M3 = 'c0000000-0000-4000-8000-000000000003';
    seed(fx.db, SCHEMA, 'leads', [
      { id: L4, title: 'Need 1/2" pipe fittings', body: null, source: 'reddit' },
      { id: L5, title: 'Fittings', body: 'about 40 m of 1/2" pipe', source: 'reddit' },
    ]);
    seed(fx.db, SCHEMA, 'catalog_materials', [{ id: M3, name: 'Sheet', material_grade: 'DC01', supplier: 'Pipes 1/2" Ltd', category_id: M2, form_factor: 'sheet' }]);
    expect(await ids('leads', [['or', '(title.ilike.%1/2" pipe%,body.ilike.%1/2" pipe%)']])).toEqual([L4, L5]);
    expect(await ids('catalog_materials', [['or', '(name.ilike.%1/2"%,material_grade.ilike.%1/2"%,supplier.ilike.%1/2"%)']])).toEqual([M3]);
  });

  it('an in() value with a " and no comma (sent unquoted by postgrest-js) is one value', async () => {
    const L4 = 'b0000000-0000-4000-8000-000000000004';
    seed(fx.db, SCHEMA, 'leads', [{ id: L4, title: 'x', body: null, source: 'reddit', author: 'a"b' }]);
    seed(fx.db, SCHEMA, 'leads', [{ id: 'b0000000-0000-4000-8000-000000000005', title: 'y', body: null, source: 'reddit', author: 'c(d' }]);
    expect(await ids('leads', [['author', 'in.(a"b,nobody)']])).toEqual([L4]);
    expect(await ids('leads', [['author', 'in.(1/2" pipe)']])).toEqual([]);
    expect(await ids('leads', [['or', '(author.in.(a"b),title.eq.Unrelated)']])).toEqual([L3, L4]);
    // postgrest-js quotes a value holding , ( or ); the quoted form reads back whole.
    expect(await ids('leads', [['author', 'in.("c(d",a"b)']])).toEqual([L4, 'b0000000-0000-4000-8000-000000000005']);
  });

  it('the SEO content-page lookup with a slug holding ( or " answers 200', async () => {
    const P1 = 'f0000000-0000-4000-8000-000000000001';
    const page = { title: 'T', meta_description: 'M', h1: 'H', lead_paragraph: 'L', language: 'en', status: 'published' };
    const lookup = (slug: string) => [
      ['or', `(slug.eq.${slug},localized_slug.eq.${slug})`],
      ['language', 'eq.en'],
      ['status', 'eq.published'],
    ] as Array<[string, string]>;
    expect(await ids('content_pages', lookup('foo(bar'))).toEqual([]);
    expect(await ids('content_pages', lookup('foo"bar'))).toEqual([]);
    seed(fx.db, SCHEMA, 'content_pages', [{ id: P1, slug: 'foo(bar', ...page }]);
    expect(await ids('content_pages', lookup('foo(bar'))).toEqual([P1]);
  });
});
