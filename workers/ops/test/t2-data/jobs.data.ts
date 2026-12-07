// T2 profile 'data' (PHASE7_SPEC.md §5.5): the background paths on local D1.
//   - a schedule tick with agent.growth.hn on (reddit, tenders and xometry off): the dispatcher opens the hn run, the
//     collector reads the keywords from D1, calls the Algolia stub of the stub server and writes its leads to D1; the
//     run closes succeeded with its counts
//   - an e-mail through microns-mail (Local Explorer e-mail routing) lands in inbound_emails on D1

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixture, type AlgoliaFixture, type FixtureKeyword } from '../p5/collectors/fixtures';
import { call, flagValue, JSON_HEADERS, restoreFlag, sendMail, setFlag, TENANT, until, type Row } from '../quote/t2-helpers';
import { dataRows, ENABLED, t2Data, urls } from './helpers';

/** Tuesday 2033-02-15 06:00 UTC: a slot no other T2 file uses. */
const TICK = Date.UTC(2033, 1, 15, 6, 0);
const SLOT = '2033-02-15T06:00Z';
const FLAG_KEYS = ['agent.growth.reddit', 'agent.growth.hn', 'agent.growth.tenders', 'agent.growth.xometry', 'agent.rfq_intake'] as const;

describe.skipIf(!ENABLED)('background paths on local D1 (T2, profile data)', () => {
  const u = urls();
  const saved = new Map<string, string | null>();
  const created = Math.floor(Date.now() / 1000) - 3 * 3600;
  const algolia = fixture<AlgoliaFixture>('algolia.json');
  const hits = (list: Row[] | undefined): Row[] => (list ?? []).map((h): Row => ({ ...h, created_at_i: created, created_at: new Date(created * 1000).toISOString() }));

  beforeAll(async () => {
    for (const key of FLAG_KEYS) saved.set(key, await flagValue(u, key));
    await t2Data(u, {
      op: 'seed',
      tables: { lead_keywords: fixture<FixtureKeyword[]>('keywords.json').map((k, i) => ({ id: `0f000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, ...k })) },
      ignoreDuplicates: true,
    });
    const script = {
      queries: {
        'CNC machining': { hits: hits(algolia.queries['CNC machining'].hits) },
        manufacturing: { hits: hits(algolia.queries.manufacturing.hits) },
        Protolabs: { hits: [] },
        show_hn: { hits: hits(algolia.show_hn.hits) },
      },
    };
    await call(`${u.stub}/__stub/hn/script`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(script) });
    await setFlag(u, 'agent.growth.hn', { enabled: true, mode: 'assist', value: { mode: 'assist' }, rev: 701 });
    await setFlag(u, 'agent.growth.reddit', { enabled: false, mode: 'shadow', value: {}, rev: 701 });
    await setFlag(u, 'agent.growth.tenders', { enabled: false, mode: 'shadow', value: {}, rev: 701 });
    await setFlag(u, 'agent.growth.xometry', { enabled: false, mode: 'shadow', value: {}, rev: 701 });
    await setFlag(u, 'agent.rfq_intake', null);
  }, 120_000);

  afterAll(async () => {
    for (const [key, raw] of saved) await restoreFlag(u, key, raw);
  });

  it('a schedule tick with agent.growth.hn on: the hn run reads D1, calls the HN stub and writes its leads to D1', async () => {
    const before = (await dataRows(u, 'leads')).filter((r) => r.source === 'hackernews').length;
    const res = await call(`${u.explorer}/local/scheduled?worker=microns-ops`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ cron: '* * * * *', scheduled_time: TICK }) });
    expect(res.status).toBe(200);
    const run = await until('the hn run settled', async () => {
      const r = (await dataRows(u, 'agent_runs')).find((x) => x.idempotency_key === `growth.hn:${SLOT}`);
      return r && r.status !== 'running' ? r : null;
    }, 90_000);
    expect(run).toMatchObject({ status: 'succeeded', trigger: 'cron', agent: 'growth.hn' });
    const output = run.output as Row;
    expect(Number(output.leads_new)).toBeGreaterThan(0);
    expect(output.errors).toBe(0);
    const leads = (await dataRows(u, 'leads')).filter((r) => r.source === 'hackernews');
    expect(leads.length - before).toBe(Number(output.leads_new));
    expect((await dataRows(u, 'agent_runs')).filter((x) => String(x.idempotency_key).startsWith(`growth.reddit:`) && String(x.idempotency_key).endsWith(SLOT))).toEqual([]);
  });

  it('an e-mail through microns-mail lands in inbound_emails on D1', async () => {
    const sent = await sendMail(u, { from: 'sender.t2data@example.com', to: 'rfq@rfq.micronshub.eu', subject: 'T2 data profile mail', text: 'Please quote 20 brackets.' });
    expect(sent.outcome).toBe('ok');
    const row = await until('the inbound_emails row', async () => (await dataRows(u, 'inbound_emails')).find((r) => r.message_id_sha256 === sent.sha), 30_000);
    expect(row).toMatchObject({ tenant_id: TENANT, message_id: sent.messageId, mailbox: 'rfq', subject: 'T2 data profile mail' });
  });
});
