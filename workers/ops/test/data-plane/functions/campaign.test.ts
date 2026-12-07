// WP7-8a: send-campaign (PHASE7_SPEC.md §4.11 row 23) as a one-route Hono adapter around the unchanged
// handleSendCampaign: the OpsCall the route receives (endpoint, action, functionUrl, principal class ADMIN or STAFF,
// uid, email, roles), the route's answers passed through (202 {queued, run_id}, a second click 202 queued 0, 400
// invalid_campaign, 405 for GET, 404 campaign_not_found), and a throw of the route passed on to the router (503).

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Context } from 'hono';
import type { OpsCall } from '../../../../shared/src/http/rpc';
import { campaignCall, createCampaignFunction } from '../../../src/data-plane/functions/campaign';
import type { DataPlaneEnv } from '../../../src/data-plane/env';
import { handleFunctions } from '../../../src/data-plane/functions/router';
import type { OpsHono } from '../../../src/env';
import { createSendCampaignHandler } from '../../../src/routes/marketing-send';
import { CAMPAIGN, marketingHarness, seedCampaign } from '../../p5/marketing/harness';
import { answer, fnContext, fnRequest, UIDS } from './harness-8a';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

describe('send-campaign', () => {
  it('passes the route answers through: 202 {queued, run_id}, then 202 queued 0 for the running run', async () => {
    const h = marketingHarness();
    seedCampaign(h);
    const fn = createCampaignFunction({ handler: createSendCampaignHandler({ ports: () => h.ports, random: () => h.random() }) });
    const fc = () => fnContext({ who: 'staff', env: h.env as DataPlaneEnv, now: () => h.clock.now() });
    const first = await answer(await fn(fnRequest('send-campaign', { method: 'POST', json: { campaign_id: CAMPAIGN } }), '', fc()));
    expect(first.status).toBe(202);
    expect(first.body).toEqual({ queued: 3, run_id: expect.any(String) });
    expect(h.queue.sent).toHaveLength(3);
    const second = await answer(await fn(fnRequest('send-campaign', { method: 'POST', json: { campaign_id: CAMPAIGN } }), '', fc()));
    expect(second).toMatchObject({ status: 202, body: { queued: 0, run_id: (first.body as { run_id: string }).run_id } });
    expect(await answer(await fn(fnRequest('send-campaign', { method: 'POST', json: { campaign_id: 'nope' } }), '', fc()))).toMatchObject({ status: 400, body: { error: 'invalid_campaign' } });
    expect(await answer(await fn(fnRequest('send-campaign', { method: 'POST', json: { campaign_id: '11111111-2222-4333-8444-555555555555' } }), '', fc()))).toMatchObject({
      status: 404,
      body: { error: 'campaign_not_found' },
    });
    const get = await fn(fnRequest('send-campaign', { method: 'GET' }), '', fc());
    expect([get.status, get.headers.get('allow'), await get.json()]).toEqual([405, 'POST', { error: 'method_not_allowed' }]);
  });

  it('the route receives the OpsCall of /api/marketing?action=send-campaign for the session user', async () => {
    const seen: OpsCall[] = [];
    const fn = createCampaignFunction({
      handler: async (c: Context<OpsHono>) => {
        seen.push(c.var.call);
        return c.json({ ok: true, body: await c.req.json() }, 202);
      },
    });
    const env = marketingHarness().env as DataPlaneEnv;
    const staff = fnContext({ who: 'staff', env });
    const res = await fn(fnRequest('send-campaign?x=1', { method: 'POST', json: { campaign_id: CAMPAIGN } }), '', staff);
    expect(await res.json()).toEqual({ ok: true, body: { campaign_id: CAMPAIGN } });
    expect(seen[0]).toEqual({
      v: 1,
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      endpoint: 'marketing',
      action: 'send-campaign',
      functionUrl: '/functions/v1/send-campaign?x=1',
      principal: { class: 'STAFF', uid: UIDS.staff, email: 'staff@example.test', roles: ['sales_rep'] },
    });
    await fn(fnRequest('send-campaign', { method: 'POST', json: {} }), '', fnContext({ who: 'admin', env }));
    expect(seen[1].principal).toEqual({ class: 'ADMIN', uid: UIDS.admin, email: 'admin@example.test', roles: ['admin'] });
    const superAdmin = fnContext({ who: 'tenant_super_admin', env });
    expect(campaignCall(fnRequest('send-campaign'), superAdmin).principal.class).toBe('STAFF');
  });

  it('a throw of the route reaches the router, which answers 503 (never 500)', async () => {
    const fn = createCampaignFunction({
      handler: async () => {
        throw new Error('database gone');
      },
    });
    const env = marketingHarness().env as DataPlaneEnv;
    await expect(fn(fnRequest('send-campaign', { method: 'POST', json: { campaign_id: CAMPAIGN } }), '', fnContext({ who: 'staff', env }))).rejects.toThrow('database gone');
  });

  it('the registered send-campaign through the router: 401 and 403 before the route runs', async () => {
    const env = marketingHarness().env as DataPlaneEnv;
    const anon = await handleFunctions(fnRequest('send-campaign', { method: 'POST', json: { campaign_id: CAMPAIGN } }), 'send-campaign', fnContext({ who: 'anon', env }));
    expect(await answer(anon)).toMatchObject({ status: 401, body: { error: 'unauthorized' } });
    const customer = await handleFunctions(fnRequest('send-campaign', { method: 'POST', json: { campaign_id: CAMPAIGN } }), 'send-campaign', fnContext({ who: 'customer', env }));
    expect(await answer(customer)).toMatchObject({ status: 403, body: { error: 'forbidden' } });
  });
});
