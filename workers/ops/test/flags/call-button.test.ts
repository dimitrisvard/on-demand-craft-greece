// The switch site.call_button (roadmap WP 5.2) on the real data engine with the migrated schema and the real flag list.
import { Hono } from 'hono';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createEngine } from '../../../shared/src/data/engine';
import type { OpsCall, Principal } from '../../../shared/src/http/rpc';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { D1Db } from '../../src/db/d1';
import type { OpsHono } from '../../src/env';
import { createAgentAdminHandlers } from '../../src/routes/agent-admin';
import { agentBindings, agentPorts } from '../helpers/agent-env';
import { opsCall, opsEnv } from '../helpers/ops';

const ADMIN: Principal = { class: 'ADMIN', uid: '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', roles: ['admin'] };
const NOW = new Date('2026-12-24T12:00:00.000Z');
const KEY = 'site.call_button';

let sqlite: SqliteD1 | null = null;
beforeEach(() => { for (const m of ['log', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {}); });
afterEach(() => {
  sqlite?.close();
  sqlite = null;
  vi.restoreAllMocks();
});

function setup() {
  const own = (sqlite = createSqliteDriver());
  own.db.exec(`INSERT INTO "auth_users" ("id", "email", "encrypted_password") VALUES ('${ADMIN.uid}', 'admin@example.test', 'not-a-password-hash')`);
  const db = new D1Db(createEngine({ driver: own.driver, now: () => NOW }));
  const ports = agentPorts({ db: db as never });
  ports.clock.set(NOW);
  const env = opsEnv(agentBindings());
  const handlers = createAgentAdminHandlers(() => ports);
  const row = async () => (await db.select<{ rev: number; enabled: boolean; value: Record<string, unknown> }>('feature_flags', { filters: [['key', 'eq', KEY]] }))[0];
  const edit = async (settings: Record<string, unknown>) => {
    const a = new Hono<OpsHono>();
    a.use('*', async (c, next) => {
      c.set('call', opsCall({ endpoint: 'agent', functionUrl: '/api/agent/flag', action: 'flag', principal: ADMIN }) as OpsCall);
      await next();
    });
    a.all('*', (c) => handlers.handleFlag(c));
    const res = await a.request('https://x/api/agent/flag', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v: 1, key: KEY, expected_rev: Number((await row()).rev), enabled: true, settings }) }, env);
    return { status: res.status, needs: ((await res.json()) as { needs?: string[] }).needs };
  };
  return { env, row, edit, sql: (s: string) => own.db.exec(s) };
}

it('is seeded off, without a number', async () => {
  expect(await setup().row()).toMatchObject({ enabled: false, value: { number: '', ways: [], max_calls_per_visitor_per_day: 5, max_browser_calls_per_day: 30 } });
});

it('needs a number with country code and a word on who answers', async () => {
  const s = setup();
  expect((await s.edit({ ways: [] })).needs).toEqual(['Enter the telephone number visitors should call.', 'Choose who answers the number: a person or the AI assistant.']);
  expect((await s.edit({ number: '01632 960011', answered_by: 'person' })).needs).toEqual(['Enter the number with + and the country code, for example +30 and then the number.']);
  expect((await s.edit({ number: '+44 (0)1632 960011', answered_by: 'person' })).needs).toEqual(['Enter the number as it is dialled from abroad, without "(0)".']);
  expect((await s.edit({ number: '+44 1632 960011', answered_by: 'robot' })).status).toBe(400);
  expect((await s.edit({ number: '+44 1632 960011', answered_by: 'person' })).status).toBe(200);
});

it('the assistant and the call from the browser need the running assistant, the second its access as well', async () => {
  const s = setup();
  const own = { number: '+44 1632 960011' };
  expect((await s.edit({ ...own, answered_by: 'assistant' })).needs).toEqual(['Switch the telephone assistant on first, or choose "person".']);
  const browser = await s.edit({ ...own, answered_by: 'person', ways: ['browser'] });
  expect(browser.status).toBe(409);
  expect(browser.needs?.[0]).toBe('Calls from the browser are answered by the telephone assistant: switch it on first, or take "browser" out.');
  expect(browser.needs?.some((n) => n.startsWith('Store the access for calls from the browser'))).toBe(true);
  s.sql(`UPDATE "feature_flags" SET "enabled" = 1 WHERE "key" = 'agent.voice'`);
  expect((await s.edit({ ...own, answered_by: 'assistant' })).status).toBe(200);
  // also when it is added to the running switch
  expect((await s.edit({ ways: ['browser'] })).status).toBe(409);
});
