// Writes through /rest/v1 (PHASE7_SPEC.md §4.3.4, §4.4.6, §5.2): object and array inserts, ?columns= with missing
// keys, missing=default, defaults in JavaScript and in SQLite, upsert merge and ignore with returning, the conflict
// alias of §4.3.6, a partial unique index target, PGRST204, PATCH/DELETE without a filter, representation and single,
// statuses 201/204/200, date-only timestamps and numeric rounding on write.
import { beforeEach, describe, expect, it } from 'vitest';
import type { EngineFixture } from '../../helpers/data-fixtures';
import { FIXED_NOW_TEXT, SERVICE, engineFixture, restCall, seed } from '../../helpers/data-fixtures';
import { SCHEMA } from '../../../src/data/schema.generated';
import { MINI_DDL, MINI_SCHEMA, P1, P2 } from './mini-schema';

const REP = { Prefer: 'return=representation' };
let fx: EngineFixture;

function call(method: string, target: string, params: Array<[string, string]>, body: unknown, headers: Record<string, string> = {}) {
  return restCall(fx.engine, SERVICE, method, target, params, { body, headers });
}

describe('inserts (mini schema)', () => {
  beforeEach(() => {
    fx = engineFixture({ migrations: false, sql: MINI_DDL, schema: MINI_SCHEMA });
  });

  it('an object: 201 with no body; with return=representation the row; defaults filled', async () => {
    const r = await call('POST', 'kinds', [], { t: 'one', n: '12.345', flag: 'yes' });
    expect(r.status).toBe(201);
    expect(r.text).toBe('');
    const rep = await call('POST', 'kinds', [['select', '*']], { t: 'two', n: -12.345, ts: '2026-12-01', tm: '09:00' }, REP);
    expect(rep.status).toBe(201);
    expect(rep.body).toEqual([
      expect.objectContaining({
        id: 'aaaaaaaa-0000-4000-8000-000000000002',
        t: 'two',
        n: -12.35,
        ts: '2026-12-01T00:00:00+00:00',
        tm: '09:00:00',
        note: 'none',
        req: 'x',
        created_at: FIXED_NOW_TEXT,
        updated_at: FIXED_NOW_TEXT,
      }),
    ]);
    const stored = fx.db.rows('SELECT "t", "n", "flag", "note", "created_at" FROM "kinds" ORDER BY rowid');
    expect(stored).toEqual([
      { t: 'one', n: 12.35, flag: 1, note: 'none', created_at: FIXED_NOW_TEXT },
      { t: 'two', n: -12.35, flag: null, note: 'none', created_at: FIXED_NOW_TEXT },
    ]);
  });

  it('literal defaults come from the SQLite DEFAULT clause (not bound); generated ones are bound', async () => {
    fx.db.log.length = 0;
    await call('POST', 'kinds', [], { t: 'x' });
    const insert = fx.db.log.find((s) => s.sql.startsWith('INSERT INTO "kinds"'))!;
    expect(insert.sql).toContain('"id"');
    expect(insert.sql).toContain('"created_at"');
    expect(insert.sql).not.toContain('"note"');
    expect(insert.params).toEqual(['aaaaaaaa-0000-4000-8000-000000000001', 'x', FIXED_NOW_TEXT, FIXED_NOW_TEXT]);
  });

  it('an array with ?columns=: a listed key missing from one object is NULL; unlisted keys are ignored', async () => {
    const r = await call('POST', 'kinds', [['columns', '"t","note","i"'], ['select', 't,note,i,p']], [{ t: 'a', note: 'n1', i: 1, p: 9 }, { t: 'b' }], REP);
    expect(r.status).toBe(201);
    expect(r.body).toEqual([
      { t: 'a', note: 'n1', i: 1, p: null },
      { t: 'b', note: null, i: null, p: null },
    ]);
  });

  it('missing=default: a listed key missing from one object takes the default', async () => {
    const r = await call('POST', 'kinds', [['columns', '"t","note"'], ['select', 't,note']], [{ t: 'a', note: 'n1' }, { t: 'b' }], {
      Prefer: 'missing=default, return=representation',
    });
    expect(r.body).toEqual([
      { t: 'a', note: 'n1' },
      { t: 'b', note: 'none' },
    ]);
  });

  it('a provided id is kept; an explicit null is kept (NOT NULL → 23502)', async () => {
    const r = await call('POST', 'parents', [['select', 'id']], { id: P1.toUpperCase(), name: 'x' }, REP);
    expect(r.body).toEqual([{ id: P1 }]);
    const nn = await call('POST', 'kinds', [], { t: 'x', req: null });
    expect(nn.status).toBe(400);
    expect(nn.body).toEqual({ code: '23502', details: null, hint: null, message: 'null value in column "req" of relation "kinds" violates not-null constraint' });
  });

  it('an unknown key → 400 PGRST204 naming the column (also in ?columns=)', async () => {
    const r = await call('POST', 'kinds', [], { t: 'x', part_id: 'p' });
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ code: 'PGRST204', details: null, hint: null, message: "Could not find the 'part_id' column of 'kinds' in the schema cache" });
    expect((await call('POST', 'kinds', [['columns', 't,zz']], [{ t: 'x' }])).body.message).toBe("Could not find the 'zz' column of 'kinds' in the schema cache");
  });

  it('identity keys are assigned by SQLite and returned', async () => {
    const r = await call('POST', 'ident', [['select', 'id,v']], [{ v: 'a' }, { v: 'b' }], REP);
    expect(r.body).toEqual([
      { id: 1, v: 'a' },
      { id: 2, v: 'b' },
    ]);
  });

  it('single after a write returns the object; ≠ 1 row → 406 and the write is kept', async () => {
    const one = await call('POST', 'parents', [['select', 'name']], { id: P1, name: 'one' }, { ...REP, Accept: 'application/vnd.pgrst.object+json' });
    expect(one.status).toBe(201);
    expect(one.body).toEqual({ name: 'one' });
    const two = await call('POST', 'parents', [['select', 'name']], [{ id: P2, name: 'two' }, { name: 'three', id: 'bbbbbbbb-0000-4000-8000-000000000003' }], {
      ...REP,
      Accept: 'application/vnd.pgrst.object+json',
    });
    expect(two.status).toBe(406);
    expect(two.body.code).toBe('PGRST116');
    expect(fx.db.rows('SELECT count(*) AS n FROM "parents"')).toEqual([{ n: 3 }]);
  });

  it('a constraint failure rolls the whole batch back (23505 with the key name, 23514 with the check name)', async () => {
    const dup = await call('POST', 'parents', [], [{ id: P1, name: 'a', code: 'c' }, { id: P2, name: 'b', code: 'c' }]);
    expect(dup.status).toBe(409);
    expect(dup.body).toEqual({ code: '23505', details: null, hint: null, message: 'duplicate key value violates unique constraint "parents_code_key"' });
    expect(fx.db.rows('SELECT count(*) AS n FROM "parents"')).toEqual([{ n: 0 }]);
    const check = await call('POST', 'kinds', [], { i: -5000 });
    expect(check.status).toBe(400);
    expect(check.body.message).toBe('new row for relation "kinds" violates check constraint "kinds_i_positive"');
    const fk = await call('POST', 'children', [], { id: P1, parent_id: P2 });
    expect(fk.status).toBe(409);
    expect(fk.body).toEqual({ code: '23503', details: null, hint: null, message: 'insert or update on table "children" violates foreign key constraint "children_parent_id_fkey"' });
  });

  it('codec failures and numeric overflow → 400 with their SQLSTATE', async () => {
    expect((await call('POST', 'kinds', [], { n: 123456789.1 })).body).toEqual({ code: '22003', details: null, hint: null, message: 'numeric field overflow' });
    expect((await call('POST', 'kinds', [], { st: 'nope' })).body.code).toBe('22P02');
    expect((await call('POST', 'kinds', [], { vc: 'x'.repeat(11) })).body.code).toBe('22001');
    expect((await call('POST', 'kinds', [], { ta: '{a,{b}}' })).body.code).toBe('22P02');
  });

  it('invalid bodies → 400 PGRST102', async () => {
    expect((await call('POST', 'kinds', [], 'not json')).body.code).toBe('PGRST102');
    expect((await call('POST', 'kinds', [], 5)).body.code).toBe('PGRST102');
    expect((await call('POST', 'kinds', [], [1, 2])).body.code).toBe('PGRST102');
    expect((await call('PATCH', 'kinds', [['t', 'eq.x']], [{ t: 'y' }])).body.code).toBe('PGRST102');
  });
});

describe('upserts', () => {
  beforeEach(() => {
    fx = engineFixture({ migrations: false, sql: MINI_DDL, schema: MINI_SCHEMA });
    seed(fx.db, MINI_SCHEMA, 'parents', [{ id: P1, name: 'old', code: 'p1' }]);
  });

  it('merge-duplicates on the primary key updates provided columns and returns the row', async () => {
    const r = await call('POST', 'parents', [['select', 'id,name,code']], { id: P1, name: 'new' }, { Prefer: 'resolution=merge-duplicates,return=representation' });
    expect(r.status).toBe(201);
    expect(r.body).toEqual([{ id: P1, name: 'new', code: 'p1' }]);
  });

  it('merge on a unique key keeps the existing id (a generated id never replaces it)', async () => {
    const r = await call('POST', 'parents', [['on_conflict', 'code'], ['select', 'id,name']], [{ code: 'p1', name: 'renamed' }, { code: 'p2', name: 'fresh' }], {
      Prefer: 'resolution=merge-duplicates,return=representation',
    });
    expect(r.body).toEqual([
      { id: P1, name: 'renamed' },
      { id: 'aaaaaaaa-0000-4000-8000-000000000002', name: 'fresh' },
    ]);
  });

  it('ignore-duplicates leaves the existing row and does not return it', async () => {
    const r = await call('POST', 'parents', [['on_conflict', 'code'], ['select', 'code,name']], [{ code: 'p1', name: 'nope' }, { code: 'p3', name: 'yes' }], {
      Prefer: 'resolution=ignore-duplicates,return=representation',
    });
    expect(r.body).toEqual([{ code: 'p3', name: 'yes' }]);
    expect(fx.db.rows('SELECT name FROM parents WHERE code = ?', 'p1')).toEqual([{ name: 'old' }]);
  });

  it('merge with only key columns returns the existing row unchanged', async () => {
    seed(fx.db, MINI_SCHEMA, 'kinds', [{ id: P2, t: 'k', i: 7, note: 'kept' }]);
    const r = await call('POST', 'kinds', [['on_conflict', 'i,t'], ['select', 'id,note']], { t: 'k', i: 7 }, { Prefer: 'resolution=merge-duplicates,return=representation' });
    expect(r.body).toEqual([{ id: P2, note: 'kept' }]);
  });

  it('NOT NULL is checked on the proposed row before the conflict (as Postgres does)', async () => {
    const r = await call('POST', 'parents', [['on_conflict', 'code']], { code: 'p1' }, { Prefer: 'resolution=merge-duplicates' });
    expect(r.body.code).toBe('23502');
  });

  it('H-upd: updated_at = request time on the update branch', async () => {
    seed(fx.db, MINI_SCHEMA, 'kinds', [{ id: P1, t: 'k', i: 1, updated_at: '2020-01-01T00:00:00+00:00' }]);
    const r = await call('POST', 'kinds', [['on_conflict', 't,i'], ['select', 'id,note,updated_at']], { t: 'k', i: 1, note: 'n', updated_at: '1999-01-01' }, {
      Prefer: 'resolution=merge-duplicates,return=representation',
    });
    expect(r.body).toEqual([{ id: P1, note: 'n', updated_at: FIXED_NOW_TEXT }]);
  });

  it('on_conflict without a matching unique key → 400 42P10', async () => {
    const r = await call('POST', 'parents', [['on_conflict', 'name']], { name: 'x' }, { Prefer: 'resolution=merge-duplicates' });
    expect(r.status).toBe(400);
    expect(r.body).toEqual({ code: '42P10', details: null, hint: null, message: 'there is no unique or exclusion constraint matching the ON CONFLICT specification' });
  });
});

describe('updates and deletes', () => {
  beforeEach(() => {
    fx = engineFixture({ migrations: false, sql: MINI_DDL, schema: MINI_SCHEMA });
    seed(fx.db, MINI_SCHEMA, 'kinds', [
      { id: P1, t: 'a', i: 1, updated_at: '2020-01-01T00:00:00+00:00' },
      { id: P2, t: 'b', i: 2, updated_at: '2020-01-01T00:00:00+00:00' },
    ]);
  });

  it('PATCH: 204 without representation, 200 with it; H-upd sets updated_at', async () => {
    const r = await call('PATCH', 'kinds', [['id', `eq.${P1}`]], { note: 'x' });
    expect(r.status).toBe(204);
    expect(r.text).toBe('');
    const rep = await call('PATCH', 'kinds', [['i', 'gte.1'], ['select', 'id,note,updated_at']], { note: 'y', updated_at: '1999-01-01' }, REP);
    expect(rep.status).toBe(200);
    expect([...rep.body].sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: P1, note: 'y', updated_at: FIXED_NOW_TEXT },
      { id: P2, note: 'y', updated_at: FIXED_NOW_TEXT },
    ]);
  });

  it('PATCH with single: one row → object; two rows → 406, the update kept', async () => {
    const one = await call('PATCH', 'kinds', [['id', `eq.${P1}`], ['select', 'note']], { note: 's' }, { ...REP, Accept: 'application/vnd.pgrst.object+json' });
    expect(one.body).toEqual({ note: 's' });
    const two = await call('PATCH', 'kinds', [['i', 'gte.1'], ['select', 'note']], { note: 't' }, { ...REP, Accept: 'application/vnd.pgrst.object+json' });
    expect(two.status).toBe(406);
    expect(fx.db.rows('SELECT note FROM kinds ORDER BY id')).toEqual([{ note: 't' }, { note: 't' }]);
  });

  it('PATCH/DELETE without a filter → 400 21000', async () => {
    expect((await call('PATCH', 'kinds', [], { note: 'x' })).body).toEqual({ code: '21000', details: null, hint: null, message: 'UPDATE requires a WHERE clause' });
    expect((await call('DELETE', 'kinds', [], undefined)).body).toEqual({ code: '21000', details: null, hint: null, message: 'DELETE requires a WHERE clause' });
  });

  it('PATCH with an unknown column → PGRST204; limit/order on writes refused', async () => {
    expect((await call('PATCH', 'kinds', [['id', `eq.${P1}`]], { nope: 1 })).body.code).toBe('PGRST204');
    expect((await call('DELETE', 'kinds', [['id', `eq.${P1}`], ['limit', '1']], undefined)).body.code).toBe('PGRST100');
  });

  it('DELETE: 204, 200 with representation; FK refusal → 409 23503 naming the child', async () => {
    const r = await call('DELETE', 'kinds', [['id', `eq.${P1}`], ['select', 't']], undefined, REP);
    expect(r.status).toBe(200);
    expect(r.body).toEqual([{ t: 'a' }]);
    expect((await call('DELETE', 'kinds', [['id', `eq.${P2}`]], undefined)).status).toBe(204);
    seed(fx.db, MINI_SCHEMA, 'parents', [{ id: P1, name: 'p' }]);
    seed(fx.db, MINI_SCHEMA, 'children', [{ id: P2, parent_id: P1 }]);
    const fk = await call('DELETE', 'parents', [['id', `eq.${P1}`]], undefined);
    expect(fk.status).toBe(409);
    expect(fk.body.message).toBe('update or delete on table "parents" violates foreign key constraint "children_parent_id_fkey" on table "children"');
  });

  it('count=exact on a write reports the changed rows', async () => {
    const r = await call('PATCH', 'kinds', [['i', 'gte.1']], { note: 'c' }, { Prefer: 'count=exact' });
    expect(r.headers.get('content-range')).toBe('*/2');
  });
});

describe('full schema', () => {
  beforeEach(() => {
    fx = engineFixture();
  });

  it('rfqs.due_date accepts a date-only value; orders.start_date PATCH with a date-only value', async () => {
    const rfq = await call('POST', 'rfqs', [['select', 'id,due_date,title,status,tenant_id']], { company_name: 'Synthetic Ltd', due_date: '2026-12-01' }, REP);
    expect(rfq.status).toBe(201);
    expect(rfq.body[0]).toMatchObject({ due_date: '2026-12-01T00:00:00+00:00', title: 'New RFQ', status: 'draft', tenant_id: '00000000-0000-0000-0000-000000000001' });
    const order = await call('POST', 'orders', [['select', 'id']], { title: 'Order', rfq_id: rfq.body[0].id, total_amount: 12.345 }, REP);
    const patched = await call('PATCH', 'orders', [['id', `eq.${order.body[0].id}`], ['select', 'start_date,total_amount']], { start_date: '2026-12-24' }, REP);
    expect(patched.body).toEqual([{ start_date: '2026-12-24T00:00:00+00:00', total_amount: 12.35 }]);
    const filtered = await call('GET', 'rfqs', [['select', 'id'], ['due_date', 'gte.2026-12-01']], undefined);
    expect(filtered.body).toHaveLength(1);
  });

  it('insert with select=*,material:materials(*) returns the embedded object', async () => {
    const mat = await call('POST', 'materials', [['select', 'id']], { name: 'Steel', category: 'sheet' }, REP);
    const r = await call('POST', 'stock_items', [['select', '*,material:materials(*)']], { material_id: mat.body[0].id, width_mm: 100, height_mm: 50 }, {
      ...REP,
      Accept: 'application/vnd.pgrst.object+json',
    });
    expect(r.status).toBe(201);
    expect(r.body.material).toMatchObject({ id: mat.body[0].id, name: 'Steel', category: 'sheet', is_active: true });
    expect(r.body.material_id).toBe(mat.body[0].id);
  });

  it('conflict alias: campaign_id,subscriber_id resolves to the 3-column key when every row carries sequence_number', async () => {
    const camp = await call('POST', 'marketing_campaigns', [['select', 'id']], { name: 'c', subject_a: 's', body: 'b' }, REP);
    const sub = await call('POST', 'marketing_subscribers', [['select', 'id']], { email: 'synthetic@example.invalid' }, REP);
    const row = { campaign_id: camp.body[0].id, subscriber_id: sub.body[0].id, sequence_number: 1, status: 'pending' };
    const ignore = { Prefer: 'resolution=ignore-duplicates,return=representation' };
    const first = await call('POST', 'marketing_campaign_recipients', [['on_conflict', 'campaign_id,subscriber_id'], ['select', 'sequence_number']], [row], ignore);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body).toEqual([{ sequence_number: 1 }]);
    const again = await call('POST', 'marketing_campaign_recipients', [['on_conflict', 'campaign_id,subscriber_id'], ['select', 'sequence_number']], [row], ignore);
    expect(again.body).toEqual([]);
    const followUp = await call('POST', 'marketing_campaign_recipients', [['on_conflict', 'campaign_id,subscriber_id'], ['select', 'sequence_number']], [{ ...row, sequence_number: 2 }], ignore);
    expect(followUp.body).toEqual([{ sequence_number: 2 }]);
    const withoutSeq = await call('POST', 'marketing_campaign_recipients', [['on_conflict', 'campaign_id,subscriber_id']], [{ campaign_id: row.campaign_id, subscriber_id: row.subscriber_id }], ignore);
    expect(withoutSeq.body.code).toBe('42P10');
  });

  it('representation after afterInsert statements (H-flags rev) shows the stored row, for an insert and both upsert branches', async () => {
    const stored = (key: string) => fx.db.rows('SELECT rev FROM feature_flags WHERE key = ?', key)[0].rev as number;
    const inserted = await call('POST', 'feature_flags', [['select', 'key,rev']], { key: 'probe.one' }, REP);
    expect(inserted.status, JSON.stringify(inserted.body)).toBe(201);
    expect(inserted.body).toEqual([{ key: 'probe.one', rev: stored('probe.one') }]);
    expect(stored('probe.one')).toBeGreaterThan(0);
    const merge = { Prefer: 'resolution=merge-duplicates,return=representation' };
    const fresh = await call('POST', 'feature_flags', [['select', 'key,rev']], { key: 'probe.two', enabled: true }, merge);
    expect(fresh.body).toEqual([{ key: 'probe.two', rev: stored('probe.two') }]);
    expect(stored('probe.two')).toBeGreaterThan(stored('probe.one'));
    const again = await call('POST', 'feature_flags', [['select', 'key,rev,enabled']], [{ key: 'probe.one', enabled: true }, { key: 'probe.three' }], merge);
    expect(again.body).toEqual([
      { key: 'probe.one', rev: stored('probe.one'), enabled: true },
      { key: 'probe.three', rev: stored('probe.three'), enabled: false },
    ]);
    expect(again.body.every((r: { rev: number }) => r.rev > 0)).toBe(true);
  });

  it('afterUpdate statements run in the write batch: the flag revision counter stays at every rev after PATCH and merge upsert', async () => {
    const counter = () => Number(fx.db.rows(`SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'`)[0]?.value ?? 0);
    const maxRev = () => Number(fx.db.rows('SELECT max(rev) AS m FROM feature_flags')[0].m ?? 0);
    const [flag] = fx.db.rows('SELECT key, enabled FROM feature_flags ORDER BY key LIMIT 1') as Array<{ key: string; enabled: number }>;
    const before = maxRev();
    expect((await call('PATCH', 'feature_flags', [['key', `eq.${flag.key}`]], { enabled: flag.enabled !== 1 })).status).toBe(204);
    expect(maxRev()).toBeGreaterThan(before);
    expect(counter()).toBe(maxRev());
    const merged = await call('POST', 'feature_flags', [['select', 'key,rev']], [{ key: flag.key, enabled: flag.enabled === 1 }, { key: 'probe.after' }], {
      Prefer: 'resolution=merge-duplicates,return=representation',
    });
    expect(merged.status, JSON.stringify(merged.body)).toBe(201);
    expect(counter()).toBeGreaterThanOrEqual(maxRev());
    expect(fx.db.log.filter((s) => s.sql.startsWith('INSERT INTO "_sequences"')).length).toBeGreaterThanOrEqual(3);
  });

  it('a partial unique index as the conflict target (its WHERE appended)', async () => {
    const run = { agent: 'growth.hn', trigger: 'cron', status: 'waiting_human', approval_token_sha256: 'c'.repeat(64) };
    const merge = { Prefer: 'resolution=merge-duplicates,return=representation' };
    const first = await call('POST', 'agent_runs', [['on_conflict', 'approval_token_sha256'], ['select', 'id,subject_type']], { ...run, idempotency_key: 'k1' }, merge);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const second = await call('POST', 'agent_runs', [['on_conflict', 'approval_token_sha256'], ['select', 'id,subject_type,idempotency_key']], { ...run, idempotency_key: 'k1', subject_type: 'rfq' }, merge);
    expect(second.body).toEqual([{ id: first.body[0].id, subject_type: 'rfq', idempotency_key: 'k1' }]);
    expect(fx.db.log.some((s) => /ON CONFLICT \("approval_token_sha256"\) WHERE "approval_token_sha256" IS NOT NULL/.test(s.sql))).toBe(true);
  });

  it('NULLS NOT DISTINCT key: a NULL-rfq job conflicts through its null variant, a linked job through the key (enqueueCadJob shape)', async () => {
    const sha = 'a'.repeat(64);
    const job = { idempotency_key: `${sha}:analyse:${'b'.repeat(64)}`, job_type: 'analyse', input_r2_key: 'in/1', input_sha256: sha, rfq_id: null };
    const ignore = { Prefer: 'resolution=ignore-duplicates,return=representation' };
    const target: Array<[string, string]> = [['on_conflict', 'rfq_id,idempotency_key'], ['select', 'id,rfq_id']];
    const first = await call('POST', 'cad_jobs', target, job, ignore);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body).toEqual([{ id: expect.any(String), rfq_id: null }]);
    const again = await call('POST', 'cad_jobs', target, job, ignore);
    expect(again.status, JSON.stringify(again.body)).toBe(201);
    expect(again.body).toEqual([]);
    expect(fx.db.log.some((s) => /ON CONFLICT \("idempotency_key"\) WHERE "rfq_id" IS NULL DO NOTHING/.test(s.sql))).toBe(true);

    const rfq = await call('POST', 'rfqs', [['select', 'id']], { company_name: 'Synthetic Ltd' }, REP);
    const linked = { ...job, rfq_id: rfq.body[0].id };
    const l1 = await call('POST', 'cad_jobs', target, linked, ignore);
    expect(l1.body).toEqual([{ id: expect.any(String), rfq_id: rfq.body[0].id }]);
    expect((await call('POST', 'cad_jobs', target, linked, ignore)).body).toEqual([]);
    expect(fx.db.rows('SELECT count(*) AS n FROM cad_jobs')).toEqual([{ n: 2 }]);

    const merged = await call('POST', 'cad_jobs', [['on_conflict', 'rfq_id,idempotency_key'], ['select', 'id,status']], { ...job, status: 'running' }, {
      Prefer: 'resolution=merge-duplicates,return=representation',
    });
    expect(merged.body).toEqual([{ id: first.body[0].id, status: 'running' }]);

    const plain = await call('POST', 'cad_jobs', [], job);
    expect(plain.status).toBe(409);
    expect(plain.body).toEqual({ code: '23505', details: null, hint: null, message: 'duplicate key value violates unique constraint "cad_jobs_idem_key"' });
    expect((await call('POST', 'cad_jobs', [['on_conflict', 'idempotency_key']], job, ignore)).body.code).toBe('42P10');
  });
});
