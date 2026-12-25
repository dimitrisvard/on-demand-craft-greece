// GET /api/agent/calls (roadmap WP 5.1).
import { Hono } from 'hono';
import { afterEach, describe, expect, it } from 'vitest';
import { isPhoneCalls, type PhoneCalls } from '../../../shared/src/agent-api';
import type { Principal } from '../../../shared/src/http/rpc';
import type { OpsHono } from '../../src/env';
import { CALLS_SHOWN } from '../../src/phone/list';
import type { Ports } from '../../src/ports/index';
import { createAgentAdminHandlers, staffFileKeyOf } from '../../src/routes/agent-admin';
import { FLAG, NUMBERS, phoneWorld, type World } from './helpers';

let w: World;
afterEach(() => w?.close());
const uid = '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const get = async (principal: Principal): Promise<Response> => {
  const a = new Hono<OpsHono>();
  a.use('*', async (c, next) => {
    c.set('call', { v: 1, requestId: 'r', endpoint: 'agent', action: 'calls', functionUrl: '/api/agent/calls', principal });
    await next();
  });
  a.all('*', createAgentAdminHandlers(() => w.ports as unknown as Ports).handleCalls);
  return a.request('/api/agent/calls', {}, w.env);
};

describe('the calls for staff', () => {
  it('newest first, with the files staff may open; also with the switch off', async () => {
    w = phoneWorld();
    const call = await w.dial(NUMBERS.en);
    for (const x of ['Yes', 'quote', 'Jane Miller']) await call.say(x);
    await call.hangUp();
    w.flag({ ...FLAG, enabled: false });
    const res = await get({ class: 'STAFF', uid });
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as PhoneCalls;
    expect(isPhoneCalls(body)).toBe(true);
    expect(body.calls).toMatchObject([{ id: call.id, state: 'done', caller: NUMBERS.en, name: 'Jane Miller', email: null, link: null, recording: `phone-recordings/${call.id}.mp3`, notes: `phone-transcripts/${call.id}.txt` }]);
    for (const k of [body.calls[0].recording, body.calls[0].notes]) expect(staffFileKeyOf(`?k=${k}`)).toBe(k);
    expect(body.more).toBe(false);
    expect(CALLS_SHOWN).toBeGreaterThan(10);
  });

  it('answers 403 to everybody else', async () => {
    w = phoneWorld();
    for (const p of [{ class: 'ANON' }, { class: 'USER', uid }]) expect((await get(p as Principal)).status).toBe(403);
  });
});
