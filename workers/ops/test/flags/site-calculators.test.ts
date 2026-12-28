// The switches site.calculators, site.materials and site.price_range (roadmap WP 7.6 and 10.4) on the real data engine with the migrated schema and the real flag list:
// the cost estimate cannot be put live without rates, the other tools can; and which tools the sitemap lists.

import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEngine } from '../../../shared/src/data/engine';
import type { OpsCall, Principal } from '../../../shared/src/http/rpc';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { liveTools } from '../../src/content/live-tools';
import { buildSitemapXml } from '../../src/content/sitemap-xml';
import { D1Db } from '../../src/db/d1';
import type { OpsHono } from '../../src/env';
import { createAgentAdminHandlers } from '../../src/routes/agent-admin';
import { agentBindings, agentPorts, FakeKV } from '../helpers/agent-env';
import { opsCall, opsEnv } from '../helpers/ops';

const ADMIN: Principal = { class: 'ADMIN', uid: '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d', roles: ['admin'] };
const NOW = new Date('2026-12-24T12:00:00.000Z');
const KEY = 'site.calculators';
const RATES_FIRST = 'Enter the rates for the laser cutting estimate, or leave that calculator out.';
// made-up numbers
const RATE = `INSERT INTO "public_estimate_rules" ("tool", "material", "thickness_to_mm", "low_eur_per_unit", "high_eur_per_unit") VALUES ('laser-cutting-cost', 'steel', 6, 100, 200)`;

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

function setup() {
  const own = (sqlite = createSqliteDriver());
  own.db.exec(`INSERT INTO "auth_users" ("id", "email", "encrypted_password") VALUES ('${ADMIN.uid}', 'admin@example.test', 'not-a-password-hash')`);
  // Migration 0395 switches these on; the tests of the switch start from off and empty.
  own.db.exec(`UPDATE "feature_flags" SET "enabled" = 0, "value" = '{}' WHERE "key" = 'site.materials'`);
  own.db.exec(`UPDATE "feature_flags" SET "enabled" = 0, "value" = '{"live":[]}' WHERE "key" = 'site.calculators'`);
  const db = new D1Db(createEngine({ driver: own.driver, now: () => NOW }));
  const ports = agentPorts({ db: db as never });
  ports.clock.set(NOW);
  const env = opsEnv(agentBindings());
  const handlers = createAgentAdminHandlers(() => ports);
  const row = async (key = KEY) => (await db.select<{ rev: number; enabled: boolean; value: Record<string, unknown> }>('feature_flags', { filters: [['key', 'eq', key]] }))[0];
  const edit = async (change: Record<string, unknown>, key = KEY) => {
    const a = new Hono<OpsHono>();
    a.use('*', async (c, next) => {
      c.set('call', opsCall({ endpoint: 'agent', functionUrl: '/api/agent/flag', action: 'flag', principal: ADMIN }) as OpsCall);
      await next();
    });
    a.all('*', (c) => handlers.handleFlag(c));
    const res = await a.request('https://x/api/agent/flag', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ v: 1, key, expected_rev: Number((await row(key)).rev), enabled: true, ...change }) }, env);
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return { env, db, row, edit, sql: (s: string) => own.db.exec(s) };
}

describe('site.calculators', () => {
  it('off with an empty list no tool is live, and the rates table is empty', async () => {
    const s = setup();
    expect(await s.row()).toMatchObject({ enabled: false, value: { live: [] } });
    expect(await s.db.select('public_estimate_rules', { limit: 1 })).toEqual([]);
    expect(await liveTools(s.env, s.db)).toEqual([]);
  });

  it('needs a tool; the laser estimate needs rates, also when it is added to a running switch', async () => {
    const s = setup();
    expect((await s.edit({})).body).toMatchObject({ error: 'needs_first', needs: ['Choose at least one calculator that visitors may use.'] });
    expect(await s.edit({ settings: { live: ['sheet-weight', 'laser-cutting-cost'] } })).toMatchObject({ status: 409, body: { needs: [RATES_FIRST] } });
    expect((await s.edit({ settings: { live: ['no-such-tool'] } })).status).toBe(400);
    expect((await s.edit({ settings: { live: ['sheet-weight'] } })).status).toBe(200);
    expect(await liveTools(s.env, s.db)).toEqual(['sheet-weight']);
    expect(await s.edit({ settings: { live: ['sheet-weight', 'laser-cutting-cost'] } })).toMatchObject({ status: 409, body: { needs: [RATES_FIRST] } });
    // a rate the page cannot use is no rate
    s.sql(RATE.replace("'steel'", "'aluminium'"));
    expect(await s.edit({ settings: { live: ['sheet-weight', 'laser-cutting-cost'] } })).toMatchObject({ status: 409, body: { needs: [RATES_FIRST] } });
    s.sql(RATE);
    expect((await s.edit({ settings: { live: ['sheet-weight', 'laser-cutting-cost'] } })).status).toBe(200);
    expect(await liveTools(s.env, s.db)).toEqual(['sheet-weight', 'laser-cutting-cost']);
    s.sql('UPDATE "public_estimate_rules" SET "is_active" = 0');
    expect(await liveTools(s.env, s.db)).toEqual(['sheet-weight']);
  });

  it('the materials table needs nothing; the price range needs a rate it can use', async () => {
    const s = setup();
    for (const key of ['site.materials', 'site.price_range']) expect(await s.row(key)).toMatchObject({ enabled: false, value: {} });
    expect((await s.edit({}, 'site.materials')).status).toBe(200);
    expect(await liveTools(s.env, s.db)).toEqual(['materials-table']);
    const first = { status: 409, body: { needs: ['Enter your rates for the price range: at least one process with one material.'] } };
    const rate = (tool: string, material: string) => `INSERT INTO "public_estimate_rules" ("tool", "material", "unit", "thickness_to_mm", "low_eur_per_unit", "high_eur_per_unit", "setup_low_eur", "setup_high_eur") VALUES ('${tool}', '${material}', 'kg', 1, 10, 20, 100, 200)`;
    expect(await s.edit({}, 'site.price_range')).toMatchObject(first);
    // the laser rate, a finish alone and an unknown material are no price range
    s.sql(RATE);
    s.sql(rate('price-range:finish:anodizing', '*'));
    s.sql(rate('price-range:cnc-milling', 'aluminium'));
    expect(await s.edit({}, 'site.price_range')).toMatchObject(first);
    s.sql(rate('price-range:cnc-milling', '6082'));
    expect((await s.edit({}, 'site.price_range')).status).toBe(200);
    expect(await liveTools(s.env, s.db)).toEqual(['materials-table', 'price-range']);
    s.sql('UPDATE "public_estimate_rules" SET "is_active" = 0');
    expect(await liveTools(s.env, s.db)).toEqual(['materials-table']);
  });

  it('the rates table refuses a rate without a price or with an empty range', () => {
    const s = setup();
    expect(() => s.sql(RATE.replace('100, 200', '0, 200'))).toThrow(/public_estimate_rules_price_check/);
    expect(() => s.sql(RATE.replace('100, 200', '300, 200'))).toThrow(/public_estimate_rules_price_check/);
    expect(() => s.sql(RATE.replace("'steel', 6", "'steel', 0"))).toThrow(/public_estimate_rules_range_check/);
  });
});

describe('sitemap', () => {
  const base = { siteUrl: 'https://www.micronshub.eu', today: '2026-12-24' };
  it('is unchanged without a live tool and lists the index and each live tool in 14 languages', () => {
    const none = buildSitemapXml([], base);
    expect(buildSitemapXml([], { ...base, tools: [] }).xml).toBe(none.xml);
    expect(none.xml).not.toContain('/tools');
    const two = buildSitemapXml([], { ...base, tools: ['sheet-weight', 'thread-chart'] });
    expect(two.urls - none.urls).toBe(42);
    // the drop guard of the sitemap job must not count them as articles
    expect(two.materialUrls - none.materialUrls).toBe(42);
    expect(two.xml).toContain('<loc>https://www.micronshub.eu/de/tools/blechgewicht-berechnen</loc>');
    expect(two.xml).not.toContain('laser-cutting-cost');
  });

  it('the free drawing check (roadmap WP 10.1) is listed in 14 languages while its own switch is on, without the index of the calculators', async () => {
    const s = setup();
    expect(await s.db.select('feature_flags', { columns: 'enabled', filters: [['key', 'eq', 'site.drawing_check']] })).toEqual([{ enabled: false }]);
    const mirror = new FakeKV();
    mirror.setJson('site.drawing_check', { enabled: true, mode: 'auto', value: {}, rev: 2 });
    const env = opsEnv(agentBindings({ FLAGS: mirror as unknown as KVNamespace }));
    const live = await liveTools(env, s.db);
    expect(live).toEqual(['drawing-check']);
    const none = buildSitemapXml([], base);
    const one = buildSitemapXml([], { ...base, tools: live });
    expect([one.urls - none.urls, one.materialUrls - none.materialUrls]).toEqual([14, 14]);
    expect(one.xml).toContain('<loc>https://www.micronshub.eu/de/tools/zeichnung-pruefen</loc>');
    expect(one.xml).not.toContain('/de/tools</loc>');
    expect(none.xml).not.toContain('zeichnung-pruefen');
  });

  it('"Part no longer available?" (roadmap WP 10.7) is listed in 14 languages while its own switch is on', async () => {
    const s = setup();
    expect(await s.row('site.replacement_parts')).toMatchObject({ enabled: false, value: {} });
    expect((await s.edit({}, 'site.replacement_parts')).status).toBe(200);
    const live = await liveTools(s.env, s.db);
    expect(live).toEqual(['replacement-parts']);
    const none = buildSitemapXml([], base);
    const one = buildSitemapXml([], { ...base, tools: live });
    expect([one.urls - none.urls, one.materialUrls - none.materialUrls]).toEqual([14, 14]);
    expect(one.xml).toContain('<loc>https://www.micronshub.eu/de/ersatzteile-fertigen</loc>');
    expect(one.xml).toContain('hreflang="x-default" href="https://www.micronshub.eu/en/replacement-parts"');
    expect(none.xml).not.toContain('ersatzteile-fertigen');
  });
});
