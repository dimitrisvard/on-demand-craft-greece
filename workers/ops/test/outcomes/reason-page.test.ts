// The answer links of the closing question (roadmap WP 2.3) on the migrated schema: a GET never writes (mail scanners
// open every link), the button records once per quote whichever link is used, and a link that is forged, expired or whose
// quote is still open shows one page that says nothing. Also the data migration of the follow-up days.
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LINK_REASONS, REASON_PATH } from '../../../shared/src/business/quote-outcomes';
import { createSqliteDriver, opsMigrations, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { dbFromEnv } from '../../src/db/factory';
import type { OpsEnv, OpsHono } from '../../src/env';
import { readReasonToken, REASON_LINK_DAYS, reasonLinks } from '../../src/outcomes/links';
import { createReasonHandler } from '../../src/outcomes/page';
import { agentBindings, agentPorts, FakeClock } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';
import { RecordingLogger } from '../helpers/recorders';

const TENANT = '00000000-0000-0000-0000-000000000001';
const RFQ = '0a000000-0000-4000-8000-00000000000a';
const QW = '1a000000-0000-4000-8000-00000000000a';
const SECRET = 'approval-test-value';
const ENDED = '2026-10-20T09:00:00+00:00';
const SENT = new Date('2026-10-05T09:00:00.000Z');

let sqlite: SqliteD1;
let env: OpsEnv;
let clock: FakeClock;
let app: Hono<OpsHono>;
let logger: RecordingLogger;
let stop: () => void;

beforeEach(() => {
  sqlite = createSqliteDriver();
  env = opsEnv({ ...agentBindings(), AGENT_APPROVAL_SECRET: SECRET, DB: sqlite.d1, SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) } as never);
  clock = new FakeClock(SENT.getTime() + 20 * 86_400_000);
  const ports = agentPorts({ db: dbFromEnv(env) as never, clock });
  app = new Hono<OpsHono>();
  app.all(`${REASON_PATH}*`, createReasonHandler(() => ports));
  sqlite.exec(`INSERT INTO rfqs (id, tenant_id, rfq_number, company_name, status) VALUES ('${RFQ}', '${TENANT}', 'RFQ-05102026-1', 'Example GmbH', 'sent')`);
  sqlite.exec(`INSERT INTO quote_workflows (id, workflow_instance_id, tenant_id, rfq_id, quote_version, status, drafts, sent_at, last_event_at) VALUES ('${QW}', 'quote-${RFQ}-v1', '${TENANT}', '${RFQ}', 1, 'expired', '{"language":"de"}', '${SENT.toISOString()}', '${ENDED}')`);
  logger = new RecordingLogger();
  stop = logger.start();
});
afterEach(() => {
  stop();
  sqlite.close();
  for (const line of logger.lines) expect(JSON.stringify(line)).not.toMatch(new RegExp(`${QW}|quote-reason/`));
});

const rows = () => sqlite.rows('SELECT rfq_id, quote_version, quote_workflow_id, reason, free_text, source, ended_at FROM quote_outcomes');
const open = (url: string, method = 'GET', headers: Record<string, string> = {}) => app.request(new Request(url, { method, headers }), undefined, env);

describe('answer links', () => {
  it('GET and HEAD show one button and write nothing, however often; the button records once, any later link changes nothing', async () => {
    const links = await reasonLinks(env, QW, SENT);
    expect(links.map((l) => l.reason)).toEqual([...LINK_REASONS]);
    for (const l of links) {
      for (const method of ['GET', 'HEAD', 'GET']) {
        const res = await open(l.url, method);
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toContain('no-store');
        expect(res.headers.get('x-robots-tag')).toContain('noindex');
        expect(res.headers.get('referrer-policy')).toBe('no-referrer');
      }
    }
    expect(rows()).toEqual([]);
    const page = await (await open(links[1].url)).text();
    expect(page).toContain('<html lang="de">');
    expect(page).toContain('Lieferzeit');
    expect(page.match(/<button/g)).toHaveLength(1);
    expect(page).not.toMatch(/<script|RFQ-05102026/);

    expect((await open(links[1].url, 'POST')).status).toBe(200);
    const stored = [{ rfq_id: RFQ, quote_version: 1, quote_workflow_id: QW, reason: 'delivery_time', free_text: 0, source: 'link', ended_at: ENDED }];
    expect(rows()).toEqual(stored);
    expect((await open(links[1].url, 'POST')).status).toBe(200);
    expect((await open(links[0].url, 'POST')).status).toBe(200);
    expect(rows()).toEqual(stored);
    // after the answer no link shows a button any more
    expect(await (await open(links[2].url)).text()).not.toContain('<button');
  });

  it('forged, changed, cut and expired links, and a quote that is open or won: one page, nothing written', async () => {
    const [price] = await reasonLinks(env, QW, SENT);
    const token = price.url.split(REASON_PATH)[1];
    const other = (await reasonLinks({ ...env, AGENT_APPROVAL_SECRET: 'other' } as OpsEnv, QW, SENT))[0].url;
    const at = (t: string) => price.url.replace(token, t);
    const bad = [other, at(token.replace('.p.', '.d.')), at(token.slice(0, -1)), at(''), at(`${token}/x`), at(token.replace(QW, RFQ))];
    for (const url of bad) for (const method of ['GET', 'POST']) expect((await open(url, method, { 'accept-language': 'fr-FR,fr;q=0.9' })).status, url).toBe(404);
    const html = await (await open(other, 'GET', { 'accept-language': 'fr-FR,fr;q=0.9' })).text();
    expect(html).toContain('<html lang="fr">');

    for (const status of ['sent', 'won']) {
      sqlite.exec(`UPDATE quote_workflows SET status = '${status}'`);
      expect((await open(price.url, 'POST')).status, status).toBe(404);
    }
    sqlite.exec("UPDATE quote_workflows SET status = 'lost'");
    expect((await open(price.url)).status).toBe(200);
    expect(await readReasonToken(SECRET, token, new Date(SENT.getTime() + REASON_LINK_DAYS * 86_400_000))).toBeNull();
    expect((await open(price.url, 'PUT')).status).toBe(405);
    expect(rows()).toEqual([]);
  });

  it('two presses at the same time write one row', async () => {
    const links = await reasonLinks(env, QW, SENT);
    await Promise.all(links.map((l) => open(l.url, 'POST')));
    expect(rows()).toHaveLength(1);
  });
});

describe('data migration of the follow-up days', () => {
  const sql = opsMigrations().find((m) => m.name.endsWith('_quote_follow_up_days.sql'))!.sql;
  const flag = () => {
    const r = sqlite.rows("SELECT value, enabled, rev FROM feature_flags WHERE key = 'agent.quote'")[0];
    return { value: JSON.parse(String(r.value)) as Record<string, unknown>, enabled: r.enabled, rev: Number(r.rev) };
  };
  const set = (enabled: number, days: string) => sqlite.exec(`UPDATE feature_flags SET enabled = ${enabled}, value = json_set(value, '$.follow_up_days', json('${days}')) WHERE key = 'agent.quote'`);

  it('is applied to the seeded flag, which stays off', () => {
    expect(flag()).toMatchObject({ enabled: 0, value: { follow_up_days: [2, 3, 5] } });
  });

  it('changes only a flag that is off and still holds the old default, and keeps its other settings', () => {
    set(0, '[3,4,7]');
    const before = flag();
    sqlite.exec(sql);
    expect(flag()).toMatchObject({ enabled: 0, value: { ...before.value, follow_up_days: [2, 3, 5] } });
    expect(flag().rev).toBeGreaterThan(before.rev);
    for (const [enabled, days] of [[1, '[3,4,7]'], [0, '[1,2,3]']] as const) {
      set(enabled, days);
      const kept = flag();
      sqlite.exec(sql);
      expect(flag()).toEqual(kept);
    }
  });
});
