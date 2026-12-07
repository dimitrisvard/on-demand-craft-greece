// Enforcement mechanics of the engine (PHASE7_SPEC.md §4.6.3, §4.6.4, F7-22, F7-28, §5.2): SELECT rules on top-level
// and embedded rows, server exposure refused before any SQL, insert/update checks through the guard statement with
// rollback of the whole batch, upserts with two guard statements (a guarded conflict column, NULL conflict keys and
// identity keys included), column value guards (insert values, update unchanged, the Phase B condition), the M1 keep
// rule in PATCH and upsert, the M2 refusal, and masks in select,
// filter, order and RETURNING. The policy modules are replaced by test doubles here so that only the engine's
// mechanics are under test; the real rules are tested by the policy matrix.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext, ColumnMeta, DataPrincipal, SchemaMeta, TableMeta } from '../../../src/data/types';

const state = vi.hoisted(() => ({ extra: {} as Record<string, unknown> }));
const MARKER = '__masked__';

vi.mock('../../../src/data/policy/rules', () => ({
  RULES: { docs: { exposure: 'browser' }, notes: { exposure: 'browser' }, seqs: { exposure: 'browser' }, hidden: { exposure: 'server' } },
}));

vi.mock('../../../src/data/policy/classes', () => ({
  classesOf: (ctx: AuthContext) => {
    if (ctx.principal.kind === 'service') return ['anon', 'customer', 'partner', 'staff', 'admin', 'super_admin', 'tenant_admin'];
    if (ctx.principal.kind === 'anon') return ['anon'];
    return ctx.staff ? ['anon', 'customer', 'staff'] : ['anon', 'customer'];
  },
}));

vi.mock('../../../src/data/policy/context', () => ({
  buildAuthContext: async (_driver: unknown, p: DataPrincipal, now: string) => ({
    principal: p,
    uid: p.kind === 'user' ? p.uid : null,
    email: p.kind === 'user' ? p.email : null,
    roles: [],
    staff: false,
    admin: false,
    superAdmin: false,
    partner: false,
    customerIds: [],
    partnerIds: [],
    tenantIds: [],
    tenantAdminIds: [],
    now,
    ...state.extra,
  }),
}));

vi.mock('../../../src/data/policy/compile', () => ({
  compileRule: (table: string, command: string, ctx: AuthContext, r: string) => {
    if (ctx.principal.kind === 'service') return { kind: 'all' };
    const uid = ctx.uid;
    if (table === 'docs') {
      if (command === 'select') return uid ? { kind: 'sql', sql: `(${r}.public = 1 OR ${r}.owner = ?)`, params: [uid] } : { kind: 'sql', sql: `${r}.public = 1`, params: [] };
      if (!uid) return { kind: 'none' };
      if (ctx.staff) return { kind: 'all' };
      return { kind: 'sql', sql: `${r}.owner = ?`, params: [uid] };
    }
    if (table === 'notes') {
      if (command === 'select') return { kind: 'sql', sql: `${r}.visible = 1`, params: [] };
      return uid ? { kind: 'all' } : { kind: 'none' };
    }
    if (table === 'seqs') return uid ? { kind: 'sql', sql: `${r}.owner = ?`, params: [uid] } : { kind: 'none' };
    return { kind: 'none' };
  },
}));

vi.mock('../../../src/data/policy/guards', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  COLUMN_GUARDS: {
    docs: [
      { column: 'status', exempt: ['staff'], insert: (v: unknown) => v === undefined || v === 'draft', update: 'unchanged' },
      { column: 'email', exempt: [], insert: 'free', update: (next: unknown, cur: unknown, ctx: AuthContext) => next === cur || next === ctx.email },
      { column: 'code', exempt: [], insert: 'free', update: 'unchanged' },
    ],
  },
}));

vi.mock('../../../src/data/policy/masks', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  MASKS: {
    docs: {
      secret: {
        expr: (r: string) => `CASE WHEN ${r}.protected = 1 AND ${r}.secret IS NOT NULL THEN '${'__masked__'}' ELSE ${r}.secret END`,
        marker: '__masked__',
        onWrite: 'keep',
        protectedRow: (r: string) => `${r}.protected = 1`,
      },
      cfg: {
        expr: (r: string) => `CASE WHEN ${r}.cfg IS NULL THEN NULL ELSE json_object('token', '${'__masked__'}') END`,
        marker: '__masked__',
        onWrite: 'refuse',
      },
    },
  },
}));

const { restCall, engineFixture, seed, SERVICE, ANON, userPrincipal } = await import('../../helpers/data-fixtures');
type Fixture = ReturnType<typeof engineFixture>;

const c = (name: string, kind: ColumnMeta['kind'], extra: Partial<ColumnMeta> = {}): ColumnMeta => ({ name, kind, pgType: kind, nullable: true, default: null, ...extra });
const t = (name: string, columns: ColumnMeta[], extra: Partial<TableMeta> = {}): TableMeta => ({
  name, kind: 'table', columns, primaryKey: ['id'], uniques: [], foreignKeys: [], conflictAliases: {}, hasUpdatedAt: false, origin: 'phase7', ...extra,
});
const ID = c('id', 'uuid', { nullable: false, default: { kind: 'uuid' } });

const SCHEMA: SchemaMeta = {
  version: 'policy-mechanics',
  tables: {
    docs: t('docs', [ID, c('owner', 'text'), c('public', 'bool'), c('protected', 'bool'), c('secret', 'text'), c('cfg', 'json'), c('status', 'text'), c('email', 'text'), c('body', 'text'), c('code', 'text')], { uniques: [['code']] }),
    notes: t('notes', [ID, c('doc_id', 'uuid'), c('visible', 'bool'), c('txt', 'text')], {
      foreignKeys: [{ name: 'notes_doc_id_fkey', columns: ['doc_id'], refTable: 'docs', refColumns: ['id'], onDelete: 'CASCADE' }],
    }),
    hidden: t('hidden', [ID, c('v', 'text')]),
    seqs: t('seqs', [c('id', 'bigint', { nullable: false, default: { kind: 'identity' } }), c('owner', 'text'), c('slot', 'text')], { uniques: [['slot']] }),
  },
};

const DDL = `
CREATE TABLE docs (id TEXT PRIMARY KEY, owner TEXT, public INTEGER, protected INTEGER, secret TEXT, cfg TEXT, status TEXT, email TEXT, body TEXT, code TEXT UNIQUE);
CREATE TABLE notes (id TEXT PRIMARY KEY, doc_id TEXT REFERENCES docs(id) ON DELETE CASCADE, visible INTEGER, txt TEXT);
CREATE TABLE hidden (id TEXT PRIMARY KEY, v TEXT);
CREATE TABLE seqs (id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT, slot TEXT UNIQUE);
CREATE TABLE "_policy_guard" ("ok" INTEGER NOT NULL, CONSTRAINT "policy_check" CHECK ("ok" = 1));
`;

const U1 = 'u1u1u1u1-0000-4000-8000-000000000001'.replace(/u/g, 'a');
const U2 = 'u2u2u2u2-0000-4000-8000-000000000002'.replace(/u/g, 'b');
const D1 = 'd0000000-0000-4000-8000-000000000001';
const D2 = 'd0000000-0000-4000-8000-000000000002';
const D3 = 'd0000000-0000-4000-8000-000000000003';
const ME = userPrincipal(U1, 'me@example.invalid');
const REP = { Prefer: 'return=representation' };

let fx: Fixture;

function as(principal: DataPrincipal, method: string, target: string, params: Array<[string, string]> = [], body?: unknown, headers: Record<string, string> = {}) {
  return restCall(fx.engine, principal, method, target, params, { body, headers });
}

beforeEach(() => {
  state.extra = {};
  fx = engineFixture({ migrations: false, sql: DDL, schema: SCHEMA });
  seed(fx.db, SCHEMA, 'docs', [
    { id: D1, owner: U1, public: false, protected: true, secret: 's3cret', cfg: { token: 'real' }, status: 'draft', email: 'me@example.invalid', body: 'mine', code: 'c1' },
    { id: D2, owner: U2, public: true, protected: false, secret: 'open', status: 'final', body: 'theirs public', code: 'c2' },
    { id: D3, owner: U2, public: false, protected: false, secret: 'x', status: 'draft', body: 'theirs private', code: 'c3' },
  ]);
  seed(fx.db, SCHEMA, 'notes', [
    { id: 'e0000000-0000-4000-8000-000000000001', doc_id: D1, visible: true, txt: 'shown' },
    { id: 'e0000000-0000-4000-8000-000000000002', doc_id: D1, visible: false, txt: 'hidden' },
    { id: 'e0000000-0000-4000-8000-000000000003', doc_id: D3, visible: true, txt: 'on a private doc' },
  ]);
});

describe('select rules and exposure', () => {
  it('rows of other users are not returned; anon sees public rows only', async () => {
    const mine = await as(ME, 'GET', 'docs', [['select', 'id'], ['order', 'id.asc']]);
    expect(mine.body).toEqual([{ id: D1 }, { id: D2 }]);
    const anon = await as(ANON, 'GET', 'docs', [['select', 'id']]);
    expect(anon.body).toEqual([{ id: D2 }]);
  });

  it('embedded rows follow the target SELECT rule: to-many filtered, a hidden to-one is null', async () => {
    const r = await as(ME, 'GET', 'docs', [['select', 'id,notes(txt)'], ['id', `eq.${D1}`]]);
    expect(r.body).toEqual([{ id: D1, notes: [{ txt: 'shown' }] }]);
    const up = await as(ME, 'GET', 'notes', [['select', 'txt,docs(id)'], ['order', 'txt.asc']]);
    expect(up.body).toEqual([
      { txt: 'on a private doc', docs: null },
      { txt: 'shown', docs: { id: D1 } },
    ]);
  });

  it('server exposure answers 42501 before any SQL: 401 anon, 403 user; the service principal reaches it', async () => {
    fx.db.log.length = 0;
    const anon = await as(ANON, 'GET', 'hidden');
    expect(anon.status).toBe(401);
    expect(anon.body).toEqual({ code: '42501', details: null, hint: null, message: 'permission denied for table hidden' });
    const user = await as(ME, 'POST', 'hidden', [], { v: 'x' });
    expect(user.status).toBe(403);
    expect(fx.db.log).toHaveLength(0);
    expect((await as(SERVICE, 'GET', 'hidden')).status).toBe(200);
    const embed = await as(ME, 'GET', 'docs', [['select', 'id,hidden(id)']]);
    expect(embed.body.code).toBe('PGRST200');
  });
});

describe('insert and update checks (guard statement, F7-22)', () => {
  it('no insert rule → 42501 (401 for anon)', async () => {
    const r = await as(ANON, 'POST', 'docs', [], { owner: U1 });
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ code: '42501', details: null, hint: null, message: 'new row violates row-level security policy for table "docs"' });
  });

  it('a failed check rolls back the whole batch (no partial insert)', async () => {
    const r = await as(ME, 'POST', 'docs', [['columns', 'owner,body']], [{ owner: U1, body: 'ok' }, { owner: U2, body: 'not mine' }]);
    expect(r.status).toBe(403);
    expect(r.body.message).toBe('new row violates row-level security policy for table "docs"');
    expect(fx.db.rows('SELECT count(*) AS n FROM docs')).toEqual([{ n: 3 }]);
    expect(fx.db.rows('SELECT count(*) AS n FROM "_policy_guard"')).toEqual([{ n: 0 }]);
    const ok = await as(ME, 'POST', 'docs', [['select', 'owner,body']], { owner: U1, body: 'ok' }, REP);
    expect(ok.status).toBe(201);
    expect(ok.body).toEqual([{ owner: U1, body: 'ok' }]);
    expect(fx.db.rows('SELECT count(*) AS n FROM "_policy_guard"')).toEqual([{ n: 0 }]);
  });

  it('update: other users rows are untouched (0 rows); a new row failing the check → 42501 and unchanged', async () => {
    const other = await as(ME, 'PATCH', 'docs', [['id', `eq.${D3}`], ['select', 'id']], { body: 'hijack' }, REP);
    expect(other.status).toBe(200);
    expect(other.body).toEqual([]);
    const giveAway = await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`]], { owner: U2 });
    expect(giveAway.status).toBe(403);
    expect(fx.db.rows('SELECT owner FROM docs WHERE id = ?', D1)).toEqual([{ owner: U1 }]);
  });

  it('delete: rows outside the rule are not deleted', async () => {
    const r = await as(ME, 'DELETE', 'docs', [['body', 'like.theirs*'], ['select', 'id']], undefined, REP);
    expect(r.body).toEqual([]);
    expect(fx.db.rows('SELECT count(*) AS n FROM docs')).toEqual([{ n: 3 }]);
  });

  it('upsert: passes the insert check but fails the update check on an existing row → 42501 (two guard statements)', async () => {
    const r = await as(ME, 'POST', 'docs', [['on_conflict', 'code']], { code: 'c3', owner: U1, body: 'take over' }, { Prefer: 'resolution=merge-duplicates' });
    expect(r.status).toBe(403);
    expect(fx.db.rows('SELECT owner, body FROM docs WHERE id = ?', D3)).toEqual([{ owner: U2, body: 'theirs private' }]);
    const guards = fx.db.log.filter((s) => s.sql.startsWith('INSERT INTO "_policy_guard"'));
    expect(guards.length).toBeGreaterThanOrEqual(1);
    const own = await as(ME, 'POST', 'docs', [['on_conflict', 'code'], ['select', 'id,body']], [{ code: 'c1', owner: U1, body: 'edited' }, { code: 'c9', owner: U1, body: 'new' }], {
      Prefer: 'resolution=merge-duplicates,return=representation',
    });
    expect(own.status).toBe(201);
    expect(own.body).toEqual([{ id: D1, body: 'edited' }, { id: expect.any(String), body: 'new' }]);
    expect(fx.db.log.filter((s) => s.sql.startsWith('INSERT INTO "_policy_guard"')).length).toBeGreaterThanOrEqual(3);
  });

  it('upsert: a guarded conflict column is unchanged by definition on the update branch', async () => {
    const r = await as(ME, 'POST', 'docs', [['on_conflict', 'code'], ['select', 'id,code,body']], { code: 'c1', body: 'via key' }, {
      Prefer: 'resolution=merge-duplicates,return=representation',
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toEqual([{ id: D1, code: 'c1', body: 'via key' }]);
    expect((await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`]], { code: 'c7' })).body.message).toBe('permission denied for column code');
  });

  it('upsert: a row whose conflict key is NULL can never conflict and still gets the insert check (by primary key)', async () => {
    const merge = { Prefer: 'resolution=merge-duplicates' };
    const other = await as(ME, 'POST', 'docs', [['on_conflict', 'code']], { code: null, owner: U2, body: 'not mine' }, merge);
    expect(other.status).toBe(403);
    expect(other.body.message).toBe('new row violates row-level security policy for table "docs"');
    expect(fx.db.rows('SELECT count(*) AS n FROM docs WHERE code IS NULL')).toEqual([{ n: 0 }]);
    const mine = await as(ME, 'POST', 'docs', [['on_conflict', 'code']], [{ code: null, owner: U1 }, { code: null, owner: U1 }], merge);
    expect(mine.status).toBe(201);
    expect(fx.db.rows('SELECT count(*) AS n FROM docs WHERE code IS NULL')).toEqual([{ n: 2 }]);
  });

  it('identity keys: insert and NULL-key upsert rows are checked right after their own statement (by rowid)', async () => {
    expect((await as(ME, 'POST', 'seqs', [], [{ owner: U1 }, { owner: U2 }])).status).toBe(403);
    expect(fx.db.rows('SELECT count(*) AS n FROM seqs')).toEqual([{ n: 0 }]);
    const ok = await as(ME, 'POST', 'seqs', [['select', 'id,owner']], [{ owner: U1 }, { owner: U1, slot: 's1' }], REP);
    expect(ok.status).toBe(201);
    expect(ok.body).toEqual([{ id: expect.any(Number), owner: U1 }, { id: expect.any(Number), owner: U1 }]);
    const merge = { Prefer: 'resolution=merge-duplicates' };
    expect((await as(ME, 'POST', 'seqs', [['on_conflict', 'slot']], { slot: null, owner: U2 }, merge)).status).toBe(403);
    expect((await as(ME, 'POST', 'seqs', [['on_conflict', 'slot']], { slot: 's1', owner: U2 }, merge)).status).toBe(403);
    expect(fx.db.rows('SELECT owner, slot FROM seqs ORDER BY id')).toEqual([{ owner: U1, slot: null }, { owner: U1, slot: 's1' }]);
    expect((await as(ME, 'POST', 'seqs', [['on_conflict', 'slot']], [{ slot: null, owner: U1 }, { slot: 's2', owner: U1 }], merge)).status).toBe(201);
    expect(fx.db.rows('SELECT count(*) AS n FROM seqs')).toEqual([{ n: 4 }]);
  });

  it('insert with an embed in select: the post-write read applies the target SELECT rule', async () => {
    const r = await as(ME, 'POST', 'notes', [['select', '*,docs(id)']], [{ doc_id: D3, visible: true, txt: 'a' }, { doc_id: D1, visible: true, txt: 'b' }, { doc_id: D1, visible: false, txt: 'c' }], REP);
    expect(r.status).toBe(201);
    expect(r.body).toEqual([
      expect.objectContaining({ txt: 'a', docs: null }),
      expect.objectContaining({ txt: 'b', docs: { id: D1 } }),
    ]);
  });
});

describe('column value guards (F7-28)', () => {
  it('insert: a guarded column may carry its permitted value; another value → 42501 permission denied for column', async () => {
    expect((await as(ME, 'POST', 'docs', [], { owner: U1, status: 'draft' })).status).toBe(201);
    expect((await as(ME, 'POST', 'docs', [], { owner: U1 })).status).toBe(201);
    const bad = await as(ME, 'POST', 'docs', [], { owner: U1, status: 'final' });
    expect(bad.status).toBe(403);
    expect(bad.body).toEqual({ code: '42501', details: null, hint: null, message: 'permission denied for column status' });
    state.extra = { staff: true };
    expect((await as(ME, 'POST', 'docs', [], { owner: U1, status: 'final' })).status).toBe(201);
  });

  it('update unchanged: the same value is accepted, a change refused before any write; Phase B pins the value', async () => {
    fx.db.log.length = 0;
    const same = await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`]], { status: 'draft', body: 'whole row' });
    expect(same.status).toBe(204);
    const update = fx.db.log.find((s) => s.sql.startsWith('UPDATE "docs"'))!;
    expect(update.sql).toContain('r."status" IS ?');
    expect(update.params).toContain('draft');
    const changed = await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`]], { status: 'final' });
    expect(changed.status).toBe(403);
    expect(changed.body.message).toBe('permission denied for column status');
    expect(fx.db.rows('SELECT status, body FROM docs WHERE id = ?', D1)).toEqual([{ status: 'draft', body: 'whole row' }]);
  });

  it('a guard function: a value allowed whatever is stored adds no Phase B term; others are refused', async () => {
    fx.db.log.length = 0;
    expect((await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`]], { email: 'me@example.invalid' })).status).toBe(204);
    const update = fx.db.log.find((s) => s.sql.startsWith('UPDATE "docs"'))!;
    expect(update.sql).not.toContain('r."email" IS ?');
    expect((await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`]], { email: 'other@example.invalid' })).body.message).toBe('permission denied for column email');
  });

  it('the service principal is never guarded', async () => {
    expect((await as(SERVICE, 'PATCH', 'docs', [['id', `eq.${D1}`]], { status: 'final' })).status).toBe(204);
  });
});

describe('masks', () => {
  it('select, filter, order and RETURNING see the mask expression', async () => {
    const r = await as(ME, 'GET', 'docs', [['select', 'id,secret,cfg'], ['id', `eq.${D1}`]]);
    expect(r.body).toEqual([{ id: D1, secret: MARKER, cfg: { token: MARKER } }]);
    expect((await as(ME, 'GET', 'docs', [['select', 'id'], ['secret', 'eq.s3cret']])).body).toEqual([]);
    expect((await as(ME, 'GET', 'docs', [['select', 'id'], ['secret', `eq.${MARKER}`]])).body).toEqual([{ id: D1 }]);
    const rep = await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`], ['select', 'secret']], { body: 'b' }, REP);
    expect(rep.body).toEqual([{ secret: MARKER }]);
    const service = await as(SERVICE, 'GET', 'docs', [['select', 'secret'], ['id', `eq.${D1}`]]);
    expect(service.body).toEqual([{ secret: 's3cret' }]);
  });

  it('M1 keep in PATCH: null, empty and the marker keep a protected stored value; a new value replaces it', async () => {
    const stored = () => fx.db.rows('SELECT secret FROM docs WHERE id = ?', D1)[0].secret;
    for (const v of [null, '', MARKER]) {
      expect((await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`]], { secret: v })).status).toBe(204);
      expect(stored()).toBe('s3cret');
    }
    await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`]], { secret: 'rotated' });
    expect(stored()).toBe('rotated');
  });

  it('M1 keep in an upsert (load-then-save replay) and a new row given the marker stores NULL', async () => {
    state.extra = { staff: true };
    const loaded = await as(ME, 'GET', 'docs', [['select', 'code,secret,owner'], ['order', 'code.asc']]);
    const r = await as(ME, 'POST', 'docs', [['on_conflict', 'code']], [...loaded.body, { code: 'c9', secret: MARKER, owner: U1 }], { Prefer: 'resolution=merge-duplicates' });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(fx.db.rows('SELECT code, secret FROM docs ORDER BY code')).toEqual([
      { code: 'c1', secret: 's3cret' },
      { code: 'c2', secret: 'open' },
      { code: 'c3', secret: 'x' },
      { code: 'c9', secret: null },
    ]);
  });

  it('M2 refuse: a value carrying the marker → 42501 and the row unchanged', async () => {
    const r = await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`]], { cfg: { token: MARKER } });
    expect(r.status).toBe(403);
    expect(r.body.message).toBe('permission denied for column cfg');
    expect(fx.db.rows('SELECT cfg FROM docs WHERE id = ?', D1)).toEqual([{ cfg: '{"token":"real"}' }]);
    expect((await as(ME, 'POST', 'docs', [], { owner: U1, cfg: { token: MARKER } })).status).toBe(403);
    expect((await as(ME, 'PATCH', 'docs', [['id', `eq.${D1}`]], { cfg: { token: 'new' } })).status).toBe(204);
  });
});
