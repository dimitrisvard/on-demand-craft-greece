// D1Db (src/db/d1.ts) and dbFromEnv (src/db/factory.ts), PHASE7_SPEC.md §4.13 and F7-20.
//
// The contract cases run twice, once against MemoryDb (the Db oracle of the earlier phases) and once against D1Db
// over the data engine on node:sqlite with the generated migrations; both must give the same answers: filters
// (eq, gte, lt, in, is, ilike as a literal match, cs, ov), order and limit, column lists, numeric scale, unique and
// CHECK failures as DbError(status, code), on_conflict ignore and merge, update with returning, and rpc dispatch.
// A second group covers what only the D1 port has: numeric overflow, embedded select lists, a clock read per call,
// messages without values, and the factory's choice between D1Db and PostgrestDb. Synthetic data only.

import { describe, expect, it } from 'vitest';
import { createEngine } from '../../../shared/src/data/engine';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { D1Db } from '../../src/db/d1';
import { dbFromEnv } from '../../src/db/factory';
import { DbError, PostgrestDb, type Db, type Row } from '../../src/db/postgrest';
import { MemoryDb } from '../helpers/memory-db';

const NOW = new Date('2026-12-06T10:00:00.000Z');
const HEX = (c: string) => c.repeat(64);

interface Harness {
  db: Db;
  close(): void;
}

const IMPLEMENTATIONS: ReadonlyArray<{ name: string; make(): Harness }> = [
  { name: 'MemoryDb (oracle)', make: () => ({ db: new MemoryDb({ clock: () => NOW }), close: () => {} }) },
  {
    name: 'D1Db over the engine',
    make: () => {
      const sqlite = createSqliteDriver();
      return { db: new D1Db(createEngine({ driver: sqlite.driver, now: () => NOW })), close: () => sqlite.close() };
    },
  },
];

function run(agent: string, key: string, extra: Row = {}): Row {
  return { agent, trigger: 'cron', idempotency_key: key, ...extra };
}

function mail(n: number, extra: Row = {}): Row {
  return {
    message_id: `<m${n}@example.test>`,
    message_id_sha256: HEX(String(n)),
    mailbox: 'replies',
    source: 'email_routing',
    from_email: `sender${n}@example.test`,
    received_at: '2026-12-06T09:00:00Z',
    ...extra,
  };
}

async function failure(p: Promise<unknown>): Promise<{ status: number; code: string | null }> {
  try {
    await p;
  } catch (e) {
    if (e instanceof DbError) return { status: e.status, code: e.code };
    throw e;
  }
  throw new Error('expected a DbError');
}

for (const impl of IMPLEMENTATIONS) {
  describe(`Db contract: ${impl.name}`, () => {
    const withDb = (fn: (db: Db) => Promise<void>) => async () => {
      const h = impl.make();
      try {
        await fn(h.db);
      } finally {
        h.close();
      }
    };

    it('filters, order (nulls last ascending), limit and a column list', withDb(async (db) => {
      await db.insert('agent_runs', [
        run('quote', 'a', { started_at: '2026-10-05T01:00:00Z', cost_cents: 3 }),
        run('quote', 'b', { started_at: '2026-10-05T03:00:00+00:00', cost_cents: 1 }),
        run('cad', 'c', { started_at: '2026-10-04T23:00:00.000Z', cost_cents: 2 }),
      ]);
      const recent = await db.select('agent_runs', {
        columns: 'idempotency_key',
        filters: [['agent', 'in', ['quote', 'cad']], ['started_at', 'gte', '2026-10-05T00:00:00.000Z']],
        order: [{ column: 'started_at', ascending: false }],
        limit: 5,
      });
      expect(recent).toEqual([{ idempotency_key: 'b' }, { idempotency_key: 'a' }]);
      expect(await db.select('agent_runs', { columns: 'idempotency_key', filters: [['started_at', 'lt', '2026-10-05T00:00:00Z']] })).toEqual([{ idempotency_key: 'c' }]);
      expect(await db.select('agent_runs', { columns: 'idempotency_key', order: [{ column: 'cost_cents' }], limit: 2 })).toEqual([{ idempotency_key: 'b' }, { idempotency_key: 'c' }]);
      expect(await db.select('agent_runs', { columns: 'agent', filters: [['idempotency_key', 'eq', 'c']] })).toEqual([{ agent: 'cad' }]);
      expect((await db.select('agent_runs', { filters: [['parked_reason', 'is', null]] })).length).toBe(3);
      expect(await db.select('agent_runs', { filters: [['agent', 'in', []]] })).toEqual([]);
    }));

    it('ilike is an exact, case-insensitive match: %, _ and \\ are literals; a value with * answers no rows', withDb(async (db) => {
      await db.insert('agent_runs', [run('quote', 'key_1%x'), run('quote', 'keyA1yx'), run('quote', 'other')]);
      expect(await db.select('agent_runs', { columns: 'idempotency_key', filters: [['idempotency_key', 'ilike', 'KEY_1%X']] })).toEqual([{ idempotency_key: 'key_1%x' }]);
      expect(await db.select('agent_runs', { columns: 'idempotency_key', filters: [['idempotency_key', 'ilike', 'key%']] })).toEqual([]);
      expect(await db.select('agent_runs', { filters: [['idempotency_key', 'ilike', 'key*']] })).toEqual([]);
      expect(await db.update('agent_runs', { cost_cents: 9 }, { filters: [['idempotency_key', 'ilike', '*']], returning: true })).toEqual([]);
      expect(await db.select('agent_runs', { columns: 'cost_cents', filters: [['idempotency_key', 'eq', 'other']] })).toEqual([{ cost_cents: 0 }]);
    }));

    it('cs and ov on a text array; is true/false on a boolean', withDb(async (db) => {
      await db.insert('inbound_emails', [mail(1, { references_ids: ['<a@x>', '<b@x>'] }), mail(2, { references_ids: ['<c@x>'] })]);
      const ids = async (filters: Parameters<Db['select']>[1]) =>
        ((await db.select('inbound_emails', { columns: 'message_id', ...filters, order: [{ column: 'message_id' }] })) as Array<{ message_id: string }>).map((r) => r.message_id);
      expect(await ids({ filters: [['references_ids', 'ov', ['<b@x>', '<z@x>']]] })).toEqual(['<m1@example.test>']);
      expect(await ids({ filters: [['references_ids', 'cs', ['<a@x>', '<b@x>']]] })).toEqual(['<m1@example.test>']);
      expect(await ids({ filters: [['references_ids', 'cs', ['<a@x>', '<c@x>']]] })).toEqual([]);
      expect(await ids({ filters: [['references_ids', 'cs', []]] })).toEqual(['<m1@example.test>', '<m2@example.test>']);

      await db.insert('feature_flags', [{ key: 'test.one', enabled: true }, { key: 'test.two', enabled: false }]);
      expect(await db.select('feature_flags', { columns: 'key,enabled', filters: [['key', 'in', ['test.one', 'test.two']], ['enabled', 'is', true]] })).toEqual([{ key: 'test.one', enabled: true }]);
      expect(await db.select('feature_flags', { columns: 'key', filters: [['key', 'in', ['test.one', 'test.two']], ['enabled', 'eq', false]] })).toEqual([{ key: 'test.two' }]);
    }));

    it('numeric(p,s) values are rounded half away from zero on every write', withDb(async (db) => {
      const written = await db.insert('agent_runs', [run('eval', 'n1', { cost_cents: 1.23455 }), run('eval', 'n2', { cost_cents: '0.00005' })], { returning: 'idempotency_key,cost_cents' });
      expect(written).toEqual([{ idempotency_key: 'n1', cost_cents: 1.2346 }, { idempotency_key: 'n2', cost_cents: 0.0001 }]);
      await db.insert('inbound_emails', mail(3, { parse_confidence: 0.1235 }));
      expect(await db.select('inbound_emails', { columns: 'parse_confidence' })).toEqual([{ parse_confidence: 0.124 }]);
      const updated = await db.update('inbound_emails', { parse_confidence: 0.9995 }, { filters: [['message_id', 'eq', '<m3@example.test>']], returning: 'parse_confidence' });
      expect(updated).toEqual([{ parse_confidence: 1 }]);
    }));

    it('unique and CHECK failures are DbError(status, code); a failed statement writes nothing', withDb(async (db) => {
      await expect(db.insert('agent_runs', run('quote', 'x'))).resolves.toEqual([]);
      expect(await failure(db.insert('agent_runs', run('quote', 'x')))).toEqual({ status: 409, code: '23505' });
      expect(await failure(db.insert('agent_runs', run('quote', 'y', { trigger: 'never' })))).toEqual({ status: 400, code: '23514' });
      expect(await failure(db.insert('agent_runs', [run('quote', 'z'), run('quote', 'x')]))).toEqual({ status: 409, code: '23505' });
      expect(await db.select('agent_runs', { columns: 'idempotency_key' })).toEqual([{ idempotency_key: 'x' }]);
      expect(await failure(db.update('agent_runs', { status: 'succeeded' }, { filters: [['idempotency_key', 'eq', 'x']] }))).toEqual({ status: 400, code: '23514' });
    }));

    it('on_conflict: ignore-duplicates returns only inserted rows, merge-duplicates returns the written ones', withDb(async (db) => {
      await db.insert('agent_runs', run('quote', 'x'));
      const ignored = await db.insert('agent_runs', [run('quote', 'x'), run('quote', 'new')], { onConflict: ['agent', 'idempotency_key'], returning: 'idempotency_key' });
      expect(ignored).toEqual([{ idempotency_key: 'new' }]);
      const merged = await db.insert('agent_runs', run('quote', 'x', { trigger: 'manual' }), { onConflict: ['agent', 'idempotency_key'], ignoreDuplicates: false, returning: 'trigger' });
      expect(merged).toEqual([{ trigger: 'manual' }]);
      expect(await db.insert('agent_runs', run('quote', 'x', { trigger: 'queue' }), { onConflict: ['agent', 'idempotency_key'], ignoreDuplicates: false })).toEqual([]);
      expect(await db.select('agent_runs', { columns: 'trigger', filters: [['idempotency_key', 'eq', 'x']] })).toEqual([{ trigger: 'queue' }]);
      expect((await db.select('agent_runs')).length).toBe(2);
    }));

    it('update needs a filter and returns the written rows when asked', withDb(async (db) => {
      await db.insert('agent_runs', [run('quote', 'a'), run('quote', 'b')]);
      await expect(db.update('agent_runs', { cost_cents: 1 }, { filters: [] as never })).rejects.toThrow(/at least one filter/);
      expect(await db.update('agent_runs', { cost_cents: 2 }, { filters: [['idempotency_key', 'eq', 'a']] })).toEqual([]);
      expect(await db.update('agent_runs', { cost_cents: 5 }, { filters: [['agent', 'eq', 'quote']], returning: 'idempotency_key,cost_cents' }))
        .toEqual([{ idempotency_key: 'a', cost_cents: 5 }, { idempotency_key: 'b', cost_cents: 5 }]);
      const all = (await db.update('agent_runs', { output: { ok: true } }, { filters: [['idempotency_key', 'eq', 'b']], returning: true })) as Row[];
      expect(all[0]).toMatchObject({ idempotency_key: 'b', output: { ok: true }, cost_cents: 5 });
    }));

    it('rpc dispatches by name; an unknown name is 404 PGRST202', withDb(async (db) => {
      const begun = await db.rpc<Array<{ created: boolean }>>('agent_run_begin', { p_agent: 'eval', p_trigger: 'manual', p_idempotency_key: 'e1', p_fields: {} });
      expect(begun[0].created).toBe(true);
      const again = await db.rpc<Array<{ created: boolean }>>('agent_run_begin', { p_agent: 'eval', p_trigger: 'manual', p_idempotency_key: 'e1', p_fields: {} });
      expect(again[0].created).toBe(false);
      expect(await failure(db.rpc('no_such_function', {}))).toEqual({ status: 404, code: 'PGRST202' });
    }));
  });
}

describe('D1Db only', () => {
  function world(): { sqlite: SqliteD1; db: D1Db; clock: { t: Date } } {
    const sqlite = createSqliteDriver();
    const clock = { t: NOW };
    return { sqlite, db: new D1Db(createEngine({ driver: sqlite.driver, now: () => clock.t })), clock };
  }

  it('an integer part longer than numeric(p,s) allows is 400 22003 and nothing is written', async () => {
    const { sqlite, db } = world();
    try {
      expect(await failure(db.insert('agent_runs', run('eval', 'big', { cost_cents: 123456789.5 })))).toEqual({ status: 400, code: '22003' });
      expect(sqlite.rows('SELECT count(*) AS n FROM agent_runs')).toEqual([{ n: 0 }]);
    } finally {
      sqlite.close();
    }
  });

  it('the service context is built per call, so a long-lived instance stamps each write with its own time', async () => {
    const { sqlite, db, clock } = world();
    try {
      await db.insert('agent_runs', run('eval', 't'));
      clock.t = new Date('2026-12-06T11:30:00.250Z');
      await db.update('agent_runs', { cost_cents: 1 }, { filters: [['idempotency_key', 'eq', 't']] });
      expect(sqlite.rows("SELECT created_at, updated_at FROM agent_runs WHERE idempotency_key = 't'")).toEqual([
        { created_at: '2026-12-06T10:00:00+00:00', updated_at: '2026-12-06T11:30:00.25+00:00' },
      ]);
    } finally {
      sqlite.close();
    }
  });

  it('select lists with an embedded resource (the inventory shape) and quoted names are passed to the engine grammar', async () => {
    const { sqlite, db } = world();
    try {
      const MAT = 'e7000000-0000-4000-8000-000000000001';
      await db.insert('materials', { id: MAT, name: 'S235', category: 'sheet_metal' });
      const items = await db.insert('stock_items', { material_id: MAT, width_mm: 100, height_mm: 50 }, { returning: '*, material:materials(name)' });
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ material_id: MAT, total_area_mm2: 5000, material: { name: 'S235' } });
      expect(await db.select('materials', { columns: ' "name" , category ' })).toEqual([{ name: 'S235', category: 'sheet_metal' }]);
      expect(await failure(db.select('materials', { columns: 'name::text' }))).toEqual({ status: 400, code: 'PGRST100' });
    } finally {
      sqlite.close();
    }
  });

  it('a malformed returning list on insert and update is DbError 400 PGRST100 (as PostgrestDb answers) and nothing is written', async () => {
    const { sqlite, db } = world();
    try {
      const bad = db.insert('agent_runs', run('eval', 'cast'), { returning: 'id::text' });
      await expect(bad).rejects.toBeInstanceOf(DbError);
      expect(await failure(db.insert('agent_runs', run('eval', 'cast'), { returning: 'id::text' }))).toEqual({ status: 400, code: 'PGRST100' });
      expect(sqlite.rows('SELECT count(*) AS n FROM agent_runs')).toEqual([{ n: 0 }]);
      await db.insert('agent_runs', run('eval', 'u'));
      expect(await failure(db.update('agent_runs', { cost_cents: 2 }, { filters: [['idempotency_key', 'eq', 'u']], returning: 'id::text' }))).toEqual({ status: 400, code: 'PGRST100' });
      expect(sqlite.rows("SELECT cost_cents FROM agent_runs WHERE idempotency_key = 'u'")).toEqual([{ cost_cents: 0 }]);
    } finally {
      sqlite.close();
    }
  });

  it('errors carry the status and code only, never a value; names are checked before any SQL', async () => {
    const { sqlite, db } = world();
    try {
      await db.insert('agent_runs', run('quote', 'secret-value-1'));
      try {
        await db.insert('agent_runs', run('quote', 'secret-value-1'));
        throw new Error('expected a failure');
      } catch (e) {
        expect(e).toBeInstanceOf(DbError);
        expect((e as DbError).message).toBe('d1 POST agent_runs: 409 23505');
      }
      expect(await failure(db.select('no_such_table'))).toEqual({ status: 404, code: 'PGRST205' });
      const before = sqlite.log.length;
      await expect(db.select('agent_runs; DROP TABLE x')).rejects.toThrow(/invalid table name/);
      await expect(db.select('agent_runs', { filters: [['bad column', 'eq', 1]] })).rejects.toThrow(/invalid filter column/);
      await expect(db.rpc('Bad-Name', {})).rejects.toThrow(/invalid rpc name/);
      expect(sqlite.log.length).toBe(before);
    } finally {
      sqlite.close();
    }
  });

  it('onConflict is passed through unchanged: the null variant of a NULLS NOT DISTINCT key ignores a repeat', async () => {
    const { sqlite, db } = world();
    try {
      const job = { job_type: 'analyse', idempotency_key: `${HEX('a')}:analyse:${HEX('b')}`, rfq_id: null, input_r2_key: 'cad/in/a.step', input_sha256: HEX('a') };
      const first = await db.insert('cad_jobs', job, { onConflict: ['rfq_id', 'idempotency_key'], returning: 'idempotency_key' });
      expect(first).toEqual([{ idempotency_key: job.idempotency_key }]);
      expect(await db.insert('cad_jobs', job, { onConflict: ['rfq_id', 'idempotency_key'], returning: 'idempotency_key' })).toEqual([]);
      expect(sqlite.rows('SELECT count(*) AS n FROM cad_jobs')).toEqual([{ n: 1 }]);
    } finally {
      sqlite.close();
    }
  });
});

describe('dbFromEnv', () => {
  it('DB bound: a D1Db on that database, no fetch', async () => {
    const sqlite = createSqliteDriver();
    try {
      const calls: string[] = [];
      const fetchImpl = (async (input: RequestInfo | URL) => {
        calls.push(String(input));
        return new Response('[]');
      }) as typeof fetch;
      const db = dbFromEnv({ DB: sqlite.d1, SUPABASE_URL: 'https://data.microns.internal', SUPABASE_SERVICE_ROLE_KEY: 'k'.repeat(40) }, fetchImpl);
      expect(db).toBeInstanceOf(D1Db);
      await db.insert('agent_runs', run('eval', 'via-d1'));
      expect(sqlite.rows('SELECT idempotency_key FROM agent_runs')).toEqual([{ idempotency_key: 'via-d1' }]);
      expect(calls).toEqual([]);
    } finally {
      sqlite.close();
    }
  });

  it('DB not bound: PostgrestDb against SUPABASE_URL through the given fetch (T1 suites and tests)', async () => {
    const seen: Array<{ url: string; apikey: string | null }> = [];
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push({ url: String(input), apikey: new Headers(init?.headers).get('apikey') });
      return new Response('[{"id":"1"}]', { status: 200 });
    }) as typeof fetch;
    const key = 'k'.repeat(40);
    const db = dbFromEnv({ SUPABASE_URL: 'https://data.microns.internal', SUPABASE_SERVICE_ROLE_KEY: key }, fetchImpl);
    expect(db).toBeInstanceOf(PostgrestDb);
    expect(await db.select('agent_runs', { columns: 'id' })).toEqual([{ id: '1' }]);
    expect(seen).toEqual([{ url: 'https://data.microns.internal/rest/v1/agent_runs?select=id', apikey: key }]);
  });
});
