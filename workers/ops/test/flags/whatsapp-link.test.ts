// The switch site.whatsapp_link (roadmap WP 9.1) on the real data engine with the migrated schema and the real flag list.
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
const KEY = 'site.whatsapp_link';

let sqlite: SqliteD1;
beforeEach(() => { for (const m of ['log', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {}); });
afterEach(() => { sqlite.close(); vi.restoreAllMocks(); });

it('is seeded off without a number, and goes on only with a number that has + and the country code', async () => {
  sqlite = createSqliteDriver();
  sqlite.db.exec(`INSERT INTO "auth_users" ("id", "email", "encrypted_password") VALUES ('${ADMIN.uid}', 'admin@example.test', 'not-a-password-hash')`);
  const db = new D1Db(createEngine({ driver: sqlite.driver, now: () => NOW }));
  const ports = agentPorts({ db: db as never });
  ports.clock.set(NOW);
  const handlers = createAgentAdminHandlers(() => ports);
  const row = async () => (await db.select<{ rev: number; enabled: boolean; value: Record<string, unknown> }>('feature_flags', { filters: [['key', 'eq', KEY]] }))[0];
  const edit = async (settings?: Record<string, unknown>) => {
    const a = new Hono<OpsHono>();
    a.use('*', async (c, next) => {
      c.set('call', opsCall({ endpoint: 'agent', functionUrl: '/api/agent/flag', action: 'flag', principal: ADMIN }) as OpsCall);
      await next();
    });
    a.all('*', (c) => handlers.handleFlag(c));
    const res = await a.request('https://x/api/agent/flag', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v: 1, key: KEY, expected_rev: Number((await row()).rev), enabled: true, settings }) }, opsEnv(agentBindings()));
    return { status: res.status, needs: ((await res.json()) as { needs?: string[] }).needs };
  };
  expect(await row()).toMatchObject({ enabled: false, value: { number: '' } });
  expect(await edit()).toEqual({ status: 409, needs: ['Enter the WhatsApp number of the business.'] });
  expect(await edit({ number: '01632 960011' })).toEqual({ status: 409, needs: ['Enter the number with + and the country code, for example +30 and then the number.'] });
  expect((await edit({ number: '+44 (0)1632 960011' })).needs).toEqual(['Enter the number as it is dialled from abroad, without "(0)".']);
  expect((await row()).enabled).toBe(false);
  expect((await edit({ number: '+44 1632 960011' })).status).toBe(200);
  expect(await row()).toMatchObject({ enabled: true, value: { number: '+44 1632 960011' } });
});
