// Switches on the dashboard (roadmap WP 1.3) on the real data engine with the migrated schema: a flag seeded the way a
// package seeds it (a change file with an insert_rows entry), a flag list with quote.* and site.* entries, and the
// handlers of src/routes/agent-admin.ts. Covers: on and off reaches KV in the form the site reads; an unlisted key is
// refused; every kind of need refuses with its reason; settings and the cap; the 'flags' answer.

import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngine } from '../../../shared/src/data/engine';
import { isAgentApiErrorBody, isFlagEditResult, isFlagStates } from '../../../shared/src/agent-api';
import { CAP_FIELD, type FlagRegistry } from '../../../shared/src/flags/registry';
import type { OpsCall, Principal } from '../../../shared/src/http/rpc';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { readFlag } from '../../src/agents/flags';
import { D1Db } from '../../src/db/d1';
import type { OpsHono } from '../../src/env';
import { isDataFileReady } from '../../src/flags/data-files';
import { isEnvSet, missingNeeds } from '../../src/flags/needs';
import { createAgentAdminHandlers } from '../../src/routes/agent-admin';
import { agentBindings, agentPorts, FakeKV } from '../helpers/agent-env';
import { opsCall, opsEnv, STAFF } from '../helpers/ops';

const ADMIN: Principal = { class: 'ADMIN', uid: '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', roles: ['admin'] };
const NOW = new Date('2026-12-24T12:00:00.000Z');

const REGISTRY: FlagRegistry = {
  'quote.test_box': {
    group: 'quotes', label: 'Test box', summary: 'Shows a test box on the quote page.', edit: true,
    cost: { agents: ['test_box'], default_cap_cents: 500 },
    settings: [{ field: 'text_id', label: 'Text', type: 'choice', options: ['a', 'b'] }, { field: 'note', label: 'Note', type: 'text' }],
  },
  'site.test_needs': {
    group: 'website', label: 'Needs', summary: 'Needs one thing of every kind.', edit: true,
    needs: [
      { kind: 'env', names: ['TEST_KEY'], first: 'Set the test key.' },
      { kind: 'env', names: ['SITE_KEY'], worker: 'site', first: 'Set the site key.' },
      { kind: 'value', field: 'text_id', first: 'Choose a text.' },
      { kind: 'table', table: 'pricing_rules', where: { is_active: true }, first: 'Enter your price rules.' },
    ],
    settings: [{ field: 'text_id', label: 'Text', type: 'choice', options: ['a', 'b'] }],
  },
  'portal.locked': { group: 'portal', label: 'Locked', summary: 'Is not for the dashboard.', edit: false },
};

let sqlite: SqliteD1 | null = null;
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  sqlite?.close();
  sqlite = null;
  vi.restoreAllMocks();
});

function setup(o: { env?: Record<string, unknown>; siteNames?: string[]; principal?: Principal } = {}) {
  const own = (sqlite = createSqliteDriver());
  const raw = (sql: string) => own.db.exec(sql);
  raw(`INSERT INTO "auth_users" ("id", "email", "encrypted_password") VALUES ('${ADMIN.uid}', 'admin@example.test', 'not-a-password-hash')`);
  // the seed form for a new flag: key, switched off, value; everything else keeps the column default
  raw(`INSERT INTO "feature_flags" ("key", "enabled", "value", "description") VALUES ('quote.test_box', 0, '{"kept":1}', 'x'), ('site.test_needs', 0, '{}', 'x'), ('portal.locked', 0, '{}', 'x')`);
  const db = new D1Db(createEngine({ driver: own.driver, now: () => NOW }));
  const ports = agentPorts({ db: db as never });
  ports.clock.set(NOW);
  const env = opsEnv({ ...agentBindings(), ...o.env });
  const kv = env.FLAGS as unknown as FakeKV;
  const handlers = createAgentAdminHandlers(() => ports, REGISTRY);
  const send = async (action: 'flag' | 'flags', body?: unknown) => {
    const a = new Hono<OpsHono>();
    a.use('*', async (c, next) => {
      c.set('call', opsCall({ endpoint: 'agent', functionUrl: `/api/agent/${action}`, action, principal: o.principal ?? ADMIN, siteNames: o.siteNames }) as OpsCall);
      await next();
    });
    a.all('*', (c) => (action === 'flag' ? handlers.handleFlag(c) : handlers.handleFlags(c)));
    const init = action === 'flag' ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { method: 'GET' };
    const res = await a.request(`https://x/api/agent/${action}`, init, env);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const row = async (key: string) => (await db.select<{ rev: number; enabled: boolean; value: Record<string, unknown> }>('feature_flags', { filters: [['key', 'eq', key]] }))[0];
  const edit = async (key: string, change: Record<string, unknown>) => send('flag', { v: 1, key, expected_rev: Number((await row(key))?.rev ?? 0), enabled: true, ...change });
  return { env, kv, db, raw, send, row, edit };
}

describe('a quote.* flag', () => {
  it('goes on and off from the dashboard and reaches KV as the Workers read it', async () => {
    const s = setup();
    expect(await readFlag(s.env, 'quote.test_box' as never)).toMatchObject({ enabled: false });
    const on = await s.edit('quote.test_box', { enabled: true, settings: { text_id: 'a' } });
    expect(on.status).toBe(200);
    expect(isFlagEditResult(on.body)).toBe(true);
    expect(on.body.kv).toBe('written');
    expect(JSON.parse(s.kv.store.get('quote.test_box')!)).toMatchObject({ enabled: true, value: { kept: 1, text_id: 'a' } });
    expect(await readFlag(s.env, 'quote.test_box' as never)).toMatchObject({ enabled: true, value: { text_id: 'a' } });
    const off = await s.edit('quote.test_box', { enabled: false });
    expect(off.status).toBe(200);
    expect(JSON.parse(s.kv.store.get('quote.test_box')!)).toMatchObject({ enabled: false });
    expect(await readFlag(s.env, 'quote.test_box' as never)).toMatchObject({ enabled: false });
  });

  it('keys outside the list, keys marked read-only and staff who are not admins are refused', async () => {
    const s = setup();
    for (const key of ['quote.other', 'site.other', 'portal.locked', 'seo.strict_404', 'agent.quote']) expect((await s.edit(key, { enabled: true })).status, key).toBe(403);
    expect(s.kv.store.size).toBe(0);
    sqlite?.close();
    const staff = setup({ principal: STAFF });
    expect((await staff.edit('quote.test_box', {})).status).toBe(403);
  });
});

describe('needs first', () => {
  const ready = { env: { TEST_KEY: 'set' }, siteNames: ['SITE_KEY'] };
  const rule = `INSERT INTO "pricing_rules" ("process", "rule_key", "value", "unit", "is_active") VALUES ('global', 'test', 1, 'eur', 1)`;

  it('refuses with every missing reason and changes nothing', async () => {
    const s = setup();
    const r = await s.edit('site.test_needs', {});
    expect(r).toEqual({ status: 409, body: { error: 'needs_first', needs: ['Set the test key.', 'Set the site key.', 'Choose a text.', 'Enter your price rules.'] } });
    expect(isAgentApiErrorBody(r.body)).toBe(true);
    expect((await s.row('site.test_needs')).enabled).toBe(false);
    expect(s.kv.store.size).toBe(0);
  });

  it('goes on once everything is there; the value may come with the same edit', async () => {
    const s = setup(ready);
    expect((await s.edit('site.test_needs', { settings: { text_id: 'a' } })).body.needs).toEqual(['Enter your price rules.']);
    s.raw(rule);
    expect((await s.edit('site.test_needs', { settings: { text_id: 'a' } })).status).toBe(200);
  });

  it('a value can be saved while the flag is off; while it is on, a value it needs cannot be removed', async () => {
    const s = setup(ready);
    expect((await s.edit('site.test_needs', { enabled: false, settings: { text_id: 'b' } })).status).toBe(200);
    s.raw(rule);
    expect((await s.edit('site.test_needs', {})).status).toBe(200);
    expect((await s.edit('site.test_needs', { settings: { text_id: null } })).body).toEqual({ error: 'needs_first', needs: ['Choose a text.'] });
    // switching off always works
    expect((await s.edit('site.test_needs', { enabled: false, settings: { text_id: null } })).status).toBe(200);
  });

  it('a stale edit is reported as stale, not as a missing need', async () => {
    const s = setup();
    expect(await s.send('flag', { v: 1, key: 'site.test_needs', expected_rev: 99, enabled: true })).toEqual({ status: 409, body: { error: 'stale' } });
  });
});

describe('settings and the cap', () => {
  it('stores declared fields only, each checked; null removes a field but means "no cap" for the cap', async () => {
    const s = setup();
    for (const settings of [{ other: 1 }, { kept: 2 }, { text_id: 'c' }, { [CAP_FIELD]: -1 }, { [CAP_FIELD]: '5' }, { [CAP_FIELD]: 1_000_001 }]) {
      expect((await s.edit('quote.test_box', { settings })).status, JSON.stringify(settings)).toBe(400);
    }
    await s.edit('quote.test_box', { settings: { note: 'hello', [CAP_FIELD]: 1250 } });
    expect((await s.row('quote.test_box')).value).toEqual({ kept: 1, note: 'hello', [CAP_FIELD]: 1250 });
    await s.edit('quote.test_box', { settings: { note: null, [CAP_FIELD]: null } });
    expect((await s.row('quote.test_box')).value).toEqual({ kept: 1, [CAP_FIELD]: null });
  });
});

describe('a value that is too large for the row', () => {
  it('is refused instead of failing in the database', async () => {
    const s = setup();
    await s.db.update('feature_flags', { value: { kept: 'x'.repeat(8000) } }, { filters: [['key', 'eq', 'quote.test_box']] });
    expect((await s.edit('quote.test_box', { settings: { note: 'y'.repeat(400) } })).status).toBe(400);
  });
});

describe('GET flags', () => {
  it('gives what is missing, the cost of this month, the cap and runs without a known price; staff may read it', async () => {
    const s = setup({ env: { TEST_KEY: 'set' }, principal: STAFF });
    const run = (key: string, started: string, cents: number) => ({ agent: 'test_box', trigger: 'manual', idempotency_key: key, status: 'succeeded', started_at: started, finished_at: started, cost_cents: cents, llm_calls: 1 });
    await s.db.insert('agent_runs', [run('a', '2026-11-30T23:00:00Z', 90), run('b', '2026-12-01T00:00:00Z', 12.5), run('c', '2026-12-02T00:00:00Z', 0.0001)]);
    const r = await s.send('flags');
    expect(r.status).toBe(200);
    expect(isFlagStates(r.body)).toBe(true);
    expect(r.body).toEqual({
      v: 1, ok: true, month: '2026-12',
      flags: [
        { key: 'quote.test_box', missing: [], cost: { spent_cents: 12.5001, unpriced_runs: 1, cap_cents: 500 } },
        { key: 'site.test_needs', missing: ['Set the site key.', 'Choose a text.', 'Enter your price rules.'] },
      ],
    });
  });
});

describe('the checks', () => {
  it('env: placeholders and empty lists do not count as set; bindings do', () => {
    for (const v of ['a', '["x"]', {}, 0]) expect(isEnvSet(v)).toBe(true);
    for (const v of ['', '  ', '{}', '[]', '<SET_ME>', undefined, null]) expect(isEnvSet(v)).toBe(false);
  });

  it('data files: listed, an object or a filled list, not marked as an example', () => {
    const files = { ok: { status: 'approved' }, ex: { status: 'example' }, ex2: { example: true }, empty: [], list: [1] };
    expect(['ok', 'ex', 'ex2', 'empty', 'list', 'none', 'toString'].map((f) => isDataFileReady(f, files))).toEqual([true, false, false, false, true, false, false]);
  });

  it('a value stored in the settings will do instead of a secret, an empty one will not', async () => {
    const s = setup();
    const need = { kind: 'env', names: ['A'], setting: 'apollo_api_key', first: 'Store the key.' } as const;
    const missing = (env: object, db = s.db) => missingNeeds({ needs: [need] }, {}, { env, db });
    expect(await missing({})).toEqual(['Store the key.']);
    await s.db.insert('app_settings', { key: 'apollo_api_key', value: ' ', is_secret: true });
    expect(await missing({})).toEqual(['Store the key.']);
    expect(await missing({ A: 'x' })).toEqual([]);
    await s.db.update('app_settings', { value: 'k' }, { filters: [['key', 'eq', 'apollo_api_key']] });
    expect(await missing({})).toEqual([]);
    expect(await missing({}, { ...s.db, select: async () => { throw new Error('down'); } } as unknown as typeof s.db)).toEqual(['Store the key.']);
  });

  it('any of several names; a table that cannot be read counts as missing', async () => {
    const s = setup();
    const any = { kind: 'env', names: ['A', 'B'], any: true, first: 'Set A or B.' } as const;
    expect(await missingNeeds({ needs: [any] }, {}, { env: { B: 'x' }, db: s.db })).toEqual([]);
    expect(await missingNeeds({ needs: [any, { kind: 'table', table: 'no_such_table', first: 'Fill the table.' }] }, {}, { env: {}, db: s.db })).toEqual(['Set A or B.', 'Fill the table.']);
  });
});
