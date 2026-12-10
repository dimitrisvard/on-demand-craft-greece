// Parsers of the PostgREST subset (PHASE7_SPEC.md §4.4.1-§4.4.5) and the like/ilike SQL forms (§4.4.3).
import { describe, expect, it } from 'vitest';
import { parseCondition, parseOr, parseOrder } from '../../../src/data/query/parse-filters';
import { acceptsSingle, checkProfiles, parsePrefer, parseTableQuery, parseTarget } from '../../../src/data/query/parse-request';
import { parseSelect } from '../../../src/data/query/parse-select';
import { likeSql, likeTokens } from '../../../src/data/sql/like';
import { DataError } from '../../../src/data/types';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(DataError);
    return (e as DataError).body.code;
  }
  throw new Error('expected a DataError');
}

describe('select grammar', () => {
  it('star, columns, quoted columns, embeds with aliases, nesting; whitespace outside quotes ignored', () => {
    expect(parseSelect('*')).toEqual([{ kind: 'star' }]);
    expect(parseSelect('')).toEqual([{ kind: 'star' }]);
    expect(parseSelect(' id , "a b" ')).toEqual([
      { kind: 'column', name: 'id' },
      { kind: 'column', name: 'a b' },
    ]);
    expect(parseSelect('*,category:material_categories(*),rfqs(customer_id,customers(email))')).toEqual([
      { kind: 'star' },
      { kind: 'embed', relation: 'material_categories', alias: 'category', items: [{ kind: 'star' }] },
      {
        kind: 'embed',
        relation: 'rfqs',
        alias: null,
        items: [
          { kind: 'column', name: 'customer_id' },
          { kind: 'embed', relation: 'customers', alias: null, items: [{ kind: 'column', name: 'email' }] },
        ],
      },
    ]);
  });

  it('three levels of embedding are accepted, four refused', () => {
    expect(() => parseSelect('a(b(c(*)))')).not.toThrow();
    expect(code(() => parseSelect('a(b(c(d(*))))'))).toBe('PGRST100');
  });

  it.each(['id::text', 'j->a', 'j->>a', 'count()', 'r!inner(id)', 'r!fk(id)', '...r(id)', 'x:id', 'id,', '(id)', 'a(b', 'a)b', 'bad-name'])('refuses %s', (s) => {
    expect(code(() => parseSelect(s))).toBe('PGRST100');
  });
});

describe('filters', () => {
  it('operators, negation, in lists with quotes and escapes', () => {
    expect(parseCondition('t', 'eq.a.b')).toEqual({ kind: 'cond', column: 't', op: 'eq', negate: false, value: 'a.b' });
    expect(parseCondition('t', 'not.is.null')).toEqual({ kind: 'cond', column: 't', op: 'is', negate: true, value: 'null' });
    expect(parseCondition('t', 'in.(a,"b,c","d\\"e","()")')).toEqual({ kind: 'cond', column: 't', op: 'in', negate: false, value: ['a', 'b,c', 'd"e', '()'] });
    expect(parseCondition('t', 'in.()')).toMatchObject({ value: [] });
    expect(parseCondition('t', 'cs.{a,b}')).toMatchObject({ op: 'cs', value: '{a,b}' });
  });

  it('in lists: a value is quoted only when it starts with " and its closing quote is followed by , or )', () => {
    // A double quote after the first character is ordinary (postgrest-js quotes only values with , ( or )).
    expect(parseCondition('t', 'in.(1/2" pipe)')).toMatchObject({ value: ['1/2" pipe'] });
    expect(parseCondition('t', 'in.(a"b,c)')).toMatchObject({ value: ['a"b', 'c'] });
    // A closing quote followed by anything else makes the whole value plain text.
    expect(parseCondition('t', 'in.("a"b,c)')).toMatchObject({ value: ['"a"b', 'c'] });
    expect(parseCondition('t', 'in.("ab)')).toMatchObject({ value: ['"ab'] });
    // An unquoted ( is an ordinary character; the value runs to the next , or ).
    expect(parseCondition('t', 'in.(a(b,c)')).toMatchObject({ value: ['a(b', 'c'] });
    for (const bad of ['in.(a', 'in.("a",', 'in.(a,b', 'in.a,b']) {
      expect(code(() => parseCondition('t', bad))).toBe('PGRST100');
    }
  });

  it('in lists: the parameter is read up to the ) that closes the list; the text after it is not read', () => {
    expect(parseCondition('t', 'in.(a)b')).toMatchObject({ op: 'in', value: ['a'] });
    expect(parseCondition('t', 'in.(a,())')).toMatchObject({ value: ['a', '('] });
    expect(parseCondition('t', 'in.(1),2)')).toMatchObject({ value: ['1'] });
    expect(parseCondition('t', 'not.in.("x,y") z')).toMatchObject({ negate: true, value: ['x,y'] });
  });

  it('in lists: spaces and tabs are skipped before and after the ( only; around a , they belong to the values', () => {
    expect(parseCondition('t', 'in.( a)')).toMatchObject({ value: ['a'] });
    expect(parseCondition('t', 'in.\t( \ta)')).toMatchObject({ value: ['a'] });
    expect(parseCondition('t', 'in. ("a b",c)')).toMatchObject({ value: ['a b', 'c'] });
    expect(parseCondition('t', 'in.(a , b)')).toMatchObject({ value: ['a ', ' b'] });
    expect(parseCondition('t', 'in.(a )')).toMatchObject({ value: ['a '] });
    // A closing quote followed by a space is not a quoted value.
    expect(parseCondition('t', 'in.("a" )')).toMatchObject({ value: ['"a" '] });
  });

  it('in lists: a list whose only element is empty is the empty list', () => {
    for (const empty of ['in.()', 'in.( )', 'in.(\t)', 'in.("")']) expect(parseCondition('t', empty)).toMatchObject({ value: [] });
    expect(parseCondition('t', 'in.(,)')).toMatchObject({ value: ['', ''] });
    expect(parseCondition('t', 'in.(" ")')).toMatchObject({ value: [' '] });
  });

  it.each(['cd.{a}', 'sl.(1,2)', 'sr.(1,2)', 'nxl.(1,2)', 'nxr.(1,2)', 'adj.(1,2)', 'fts.x', 'plfts.x', 'phfts.x', 'wfts.x', 'fts(english).x', 'match.x', 'imatch.x', 'isdistinct.x', 'like(any).{a}', 'like(all).{a}', 'nope.x', 'eq', 'in.a,b'])(
    'refuses %s',
    (raw) => {
      expect(code(() => parseCondition('t', raw))).toBe('PGRST100');
    },
  );

  it('or=: terms with dots in values, quoted values, nested logic refused', () => {
    expect(parseOr('(email.ilike.a.b@x.eu,user_id.eq.u1)')).toEqual({
      kind: 'or',
      items: [
        { kind: 'cond', column: 'email', op: 'ilike', negate: false, value: 'a.b@x.eu' },
        { kind: 'cond', column: 'user_id', op: 'eq', negate: false, value: 'u1' },
      ],
    });
    expect(parseOr('(t.eq."a,b",i.not.in.(1,2))').items).toEqual([
      { kind: 'cond', column: 't', op: 'eq', negate: false, value: 'a,b' },
      { kind: 'cond', column: 'i', op: 'in', negate: true, value: ['1', '2'] },
    ]);
    for (const bad of ['(and(a.eq.1,b.eq.2))', '(or(a.eq.1))', '(not.and(a.eq.1))', '( and (a.eq.1))', '(b.eq.1,or\t(a.eq.1))', 'a.eq.1', '()', '( )', '(a.eq.x', '(a.eq.1,)', '(a.eq.1, )', '(.eq.1)', '(a.eq,b.eq.1)', '(a b.eq.1)', '(a.eq.1 x']) {
      expect(code(() => parseOr(bad))).toBe('PGRST100');
    }
  });

  it('or=: the parameter is read up to the ) that closes the list; the text after it is not read', () => {
    expect(parseOr('(a.eq.x)y').items).toEqual([{ kind: 'cond', column: 'a', op: 'eq', negate: false, value: 'x' }]);
    expect(parseOr('(a.eq.1),b.eq.2)').items).toMatchObject([{ column: 'a', value: '1' }]);
    expect(parseOr('(a.in.(1,2))(b.eq.3)').items).toMatchObject([{ column: 'a', op: 'in', value: ['1', '2'] }]);
    // Inside or=(), the ) of an in.() list ends the term only: a , or the closing ) of or=() follows it (after optional spaces and tabs).
    for (const bad of ['(a.in.(1)x)', '(a.in.(1) x,b.eq.1)']) expect(code(() => parseOr(bad))).toBe('PGRST100');
  });

  it('or=: spaces and tabs around the ( and the , and around the column name are skipped; inside a value they are text', () => {
    expect(parseOr('(a.eq.1, b.eq.2)').items).toEqual([
      { kind: 'cond', column: 'a', op: 'eq', negate: false, value: '1' },
      { kind: 'cond', column: 'b', op: 'eq', negate: false, value: '2' },
    ]);
    expect(parseOr(' (\ta .eq.x y ,\tb\t.not.ilike.%z% )').items).toEqual([
      { kind: 'cond', column: 'a', op: 'eq', negate: false, value: 'x y ' },
      { kind: 'cond', column: 'b', op: 'ilike', negate: true, value: '%z% ' },
    ]);
    expect(parseOr('(a.in. ( 1,2) , b.eq.3)').items).toMatchObject([{ op: 'in', value: ['1', '2'] }, { column: 'b', value: '3' }]);
    expect(parseOr('(a.in.(1) )').items).toMatchObject([{ op: 'in', value: ['1'] }]);
    expect(parseOr('(ta.cs.{a,b} , a.is.NULL\t,b.is.true)').items).toMatchObject([
      { op: 'cs', value: '{a,b}' },
      { op: 'is', value: 'NULL' },
      { op: 'is', value: 'true' },
    ]);
    // A value does not skip spaces before it, and a quoted value followed by a space is plain text.
    expect(parseOr('(a.eq. x,b.eq."y" )').items).toMatchObject([{ value: ' x' }, { value: '"y" ' }]);
    // After a {…} or an is value, spaces are skipped before a , but not before the closing ).
    for (const bad of ['(ta.cs.{a} )', '(a.is.null )', '(a.is.null\t)']) expect(code(() => parseOr(bad))).toBe('PGRST100');
  });

  it('or=: an is value is the text up to the next , or ) (a quoted is value is not unquoted)', () => {
    expect(parseOr('(a.is."null",b.not.is.unknown)').items).toMatchObject([{ op: 'is', value: '"null"' }, { op: 'is', negate: true, value: 'unknown' }]);
  });

  it('or=: a single " inside search text is an ordinary character (two and three terms)', () => {
    const two = parseOr('(title.ilike.%1/2" pipe%,body.ilike.%1/2" pipe%)');
    expect(two.items).toEqual([
      { kind: 'cond', column: 'title', op: 'ilike', negate: false, value: '%1/2" pipe%' },
      { kind: 'cond', column: 'body', op: 'ilike', negate: false, value: '%1/2" pipe%' },
    ]);
    const three = parseOr('(name.ilike.%1/2"%,material_grade.ilike.%1/2"%,supplier.ilike.%1/2"%)');
    expect(three.items.map((c) => (c as { column: string; value: unknown }).value)).toEqual(['%1/2"%', '%1/2"%', '%1/2"%']);
    expect(three.items.map((c) => (c as { column: string }).column)).toEqual(['name', 'material_grade', 'supplier']);
  });

  it('or=: an unbalanced ( inside a term is an ordinary character; the value ends at the next , or )', () => {
    expect(parseOr('(title.ilike.%bracket (open%,body.ilike.%bracket (open%)').items).toEqual([
      { kind: 'cond', column: 'title', op: 'ilike', negate: false, value: '%bracket (open%' },
      { kind: 'cond', column: 'body', op: 'ilike', negate: false, value: '%bracket (open%' },
    ]);
    expect(parseOr('(slug.eq.foo(bar,localized_slug.eq.foo(bar)').items).toMatchObject([{ value: 'foo(bar' }, { value: 'foo(bar' }]);
    expect(parseOr('(a.eq.(x)').items).toMatchObject([{ column: 'a', value: '(x' }]);
    // A ) inside the text ends the term and closes the list; the text after it is not read.
    expect(parseOr('(title.ilike.%M8 (A2)%,body.ilike.%M8 (A2)%)').items).toEqual([
      { kind: 'cond', column: 'title', op: 'ilike', negate: false, value: '%M8 (A2' },
    ]);
  });

  it('or=: quoted values only when the closing quote is followed by , or ); {…} literals read whole; in lists', () => {
    expect(parseOr('(t.eq."a"b,t.eq.c)').items).toMatchObject([{ value: '"a"b' }, { value: 'c' }]);
    expect(parseOr('(t.eq."a\\"b",t.eq."c)d")').items).toMatchObject([{ value: 'a"b' }, { value: 'c)d' }]);
    expect(parseOr('(ta.cs.{a,b},t.eq.x)').items).toEqual([
      { kind: 'cond', column: 'ta', op: 'cs', negate: false, value: '{a,b}' },
      { kind: 'cond', column: 't', op: 'eq', negate: false, value: 'x' },
    ]);
    expect(parseOr('(j.not.cs.{"k":"v,w"})').items).toMatchObject([{ op: 'cs', negate: true, value: '{"k":"v,w"}' }]);
    expect(parseOr('(t.in.(a"b,"c,d"),i.eq.1)').items).toMatchObject([{ op: 'in', value: ['a"b', 'c,d'] }, { op: 'eq', value: '1' }]);
    // Nested logic is recognised only at the start of a term; elsewhere and( is ordinary text.
    expect(parseOr('(t.eq.and(x,i.eq.1)').items).toMatchObject([{ value: 'and(x' }, { value: '1' }]);
    expect(code(() => parseOr('(ta.cs.{a}b)'))).toBe('PGRST100');
  });

  it('order terms', () => {
    expect(parseOrder('created_at.desc,id.asc.nullsfirst,name,x.nullslast')).toEqual([
      { column: 'created_at', desc: true, nulls: null },
      { column: 'id', desc: false, nulls: 'first' },
      { column: 'name', desc: false, nulls: null },
      { column: 'x', desc: false, nulls: 'last' },
    ]);
    expect(code(() => parseOrder('a.sideways'))).toBe('PGRST100');
    expect(code(() => parseOrder('rel(col).asc'))).toBe('PGRST100');
  });

  it('the query string: repeated filters AND, or, apikey ignored, embedded filters refused', () => {
    const q = parseTableQuery(new URLSearchParams('select=id&i=gte.1&i=lte.2&or=(a.eq.1,b.eq.2)&apikey=x&limit=5&offset=0&on_conflict=a,b&columns=%22a%22,%22b%22'));
    expect(q.where).toHaveLength(3);
    expect(q.limit).toBe(5);
    expect(q.offset).toBe(0);
    expect(q.onConflict).toEqual(['a', 'b']);
    expect(q.columns).toEqual(['a', 'b']);
    expect(code(() => parseTableQuery(new URLSearchParams('kids.order=pos.asc')))).toBe('PGRST100');
    expect(code(() => parseTableQuery(new URLSearchParams('kids.limit=5')))).toBe('PGRST100');
    expect(code(() => parseTableQuery(new URLSearchParams('and=(a.eq.1)')))).toBe('PGRST100');
    // URLSearchParams turns + into a space, as PostgREST reads the query string.
    expect(parseTableQuery(new URLSearchParams('t=eq.a+b')).where[0]).toMatchObject({ value: 'a b' });
  });
});

describe('headers and paths', () => {
  it('Prefer tokens', () => {
    expect(parsePrefer('resolution=ignore-duplicates, count=exact, missing=default, return=representation')).toEqual({
      returning: 'representation',
      count: true,
      resolution: 'ignore',
      missingDefault: true,
    });
    expect(parsePrefer('return=headers-only,tx=rollback,resolution=merge-duplicates')).toEqual({ returning: 'minimal', count: false, resolution: 'merge', missingDefault: false });
    expect(parsePrefer(null)).toEqual({ returning: 'minimal', count: false, resolution: null, missingDefault: false });
  });

  it('Accept: absent, */*, application/json, the object type; others → 406 PGRST107', () => {
    expect(acceptsSingle(null)).toBe(false);
    expect(acceptsSingle('*/*')).toBe(false);
    expect(acceptsSingle('application/json, text/plain, */*')).toBe(false);
    expect(acceptsSingle('application/vnd.pgrst.object+json')).toBe(true);
    expect(acceptsSingle('application/vnd.pgrst.object+json;q=0.9')).toBe(true);
    expect(code(() => acceptsSingle('text/csv'))).toBe('PGRST107');
  });

  it('profiles must be public', () => {
    expect(() => checkProfiles(new Headers({ 'Accept-Profile': 'public', 'Content-Profile': 'public' }))).not.toThrow();
    expect(code(() => checkProfiles(new Headers({ 'Accept-Profile': 'auth' })))).toBe('PGRST106');
  });

  it('paths', () => {
    expect(parseTarget('')).toEqual({ kind: 'root' });
    expect(parseTarget('rfqs')).toEqual({ kind: 'table', table: 'rfqs' });
    expect(parseTarget('rpc/create_public_rfq')).toEqual({ kind: 'rpc', fn: 'create_public_rfq' });
    expect(parseTarget('rpc/a-b')).toEqual({ kind: 'invalid' });
    expect(parseTarget('rfqs/1')).toEqual({ kind: 'invalid' });
  });
});

describe('like and ilike patterns', () => {
  it('tokens: * is %, escapes are literals, runs merged, %% collapsed', () => {
    expect(likeTokens('a*b')).toEqual([{ kind: 'lit', text: 'a' }, { kind: 'any' }, { kind: 'lit', text: 'b' }]);
    expect(likeTokens('a\\_b\\%c\\\\')).toEqual([{ kind: 'lit', text: 'a_b%c\\' }]);
    expect(likeTokens('%%x_')).toEqual([{ kind: 'any' }, { kind: 'lit', text: 'x' }, { kind: 'one' }]);
    expect(code(() => likeTokens('abc\\'))).toBe('22025');
  });

  it('like forms', () => {
    expect(likeSql('c', 'a\\_b', false)).toEqual({ sql: 'c = ?', params: ['a_b'] });
    expect(likeSql('c', '%term%', false)).toEqual({ sql: 'instr(c, ?) > 0', params: ['term'] });
    expect(likeSql('c', 'a*b?[', false)).toEqual({ sql: 'c GLOB ?', params: ['a*b[?][[]'] });
    expect(likeSql('c', 'a_b%', false)).toEqual({ sql: 'c GLOB ?', params: ['a?b*'] });
    const long = 'x'.repeat(60);
    expect(likeSql('c', `${long}%`, false)).toEqual({ sql: 'substr(c, 1, 60) = ?', params: [long] });
    expect(likeSql('c', `%${long}`, false)).toEqual({ sql: 'length(c) >= 60 AND substr(c, -60) = ?', params: [long] });
    expect(likeSql('c', `${long}_y`, false)).toEqual({ sql: 'length(c) = 62 AND substr(c, 1, 60) = ? AND substr(c, 62, 1) = ?', params: [long, 'y'] });
    expect(code(() => likeSql('c', `${'a'.repeat(30)}%${'b'.repeat(30)}`, false))).toBe('PGRST100');
    // 51 bytes in GLOB form with % in the middle → 400
    expect(code(() => likeSql('c', `${'a'.repeat(25)}%${'b'.repeat(25)}`, false))).toBe('PGRST100');
    expect(likeSql('c', `${'a'.repeat(24)}%${'b'.repeat(25)}`, false).sql).toBe('c GLOB ?');
  });

  it('ilike forms fold both sides', () => {
    expect(likeSql('c', 'A@x.eu', true)).toEqual({ sql: 'lower(c) = lower(?)', params: ['A@x.eu'] });
    expect(likeSql('c', '%Term%', true)).toEqual({ sql: 'instr(lower(c), lower(?)) > 0', params: ['Term'] });
    expect(likeSql('c', 'a_b@x.eu', true)).toEqual({ sql: "lower(c) LIKE lower(?) ESCAPE '\\'", params: ['a_b@x.eu'] });
    expect(likeSql('c', 'a%\\_', true)).toEqual({ sql: "lower(c) LIKE lower(?) ESCAPE '\\'", params: ['a%\\_'] });
    const email = `${'a'.repeat(50)}_b@x.eu`;
    expect(likeSql('c', email, true)).toEqual({
      sql: 'length(c) = 57 AND lower(substr(c, 1, 50)) = lower(?) AND lower(substr(c, 52, 6)) = lower(?)',
      params: ['a'.repeat(50), 'b@x.eu'],
    });
    const escaped = `${'a'.repeat(50)}\\_b@x.eu`;
    expect(likeSql('c', escaped, true)).toEqual({ sql: 'lower(c) = lower(?)', params: [`${'a'.repeat(50)}_b@x.eu`] });
  });
});
