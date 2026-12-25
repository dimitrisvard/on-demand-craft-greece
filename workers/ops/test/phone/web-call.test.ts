// The call button's calls from the browser in microns-ops (roadmap WP 5.2): the token and what it allows, every check
// before it, and the webhook of WP 5.1 with a caller who has no number. No call is placed.
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpsCall } from '../../../shared/src/http/rpc';
import type { OpsEnv } from '../../src/env';
import { listCalls } from '../../src/phone/list';
import { browserToken, newIdentity, tokenSeconds, webAccount, webIdentity, webLanguage, webLimits } from '../../src/phone/web-call';
import { handleCall } from '../../src/routes/call';
import { opsCall } from '../helpers/ops';
import { ACCOUNT, FLAG, NUMBER, phoneWorld, type World } from './helpers';

const APP = `AP${'0'.repeat(31)}1`;
const ACCESS = { TWILIO_API_KEY_SID: `SK${'0'.repeat(31)}1`, TWILIO_API_KEY_SECRET: ['made', 'up', 'value'].join('-'), TWILIO_APP_SID: APP };
const BUTTON = { enabled: true, value: { number: '+441632960011', answered_by: 'person', ways: ['browser'], max_calls_per_visitor_per_day: 3, max_browser_calls_per_day: 30 } };

let w: World;
let logs: string[];
beforeEach(() => {
  logs = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
  w = phoneWorld();
  Object.assign(w.env, ACCESS);
  w.setFlag('site.call_button', BUTTON);
});
afterEach(() => {
  w.close();
  vi.restoreAllMocks();
});

const visitor = (n: number): string => n.toString(16).padStart(64, '0');
const ask = async (o: { who?: number; call?: Partial<OpsCall>; method?: string } = {}) => {
  const call: OpsCall = { ...opsCall({ endpoint: 'call', functionUrl: '/api/call', action: 'post', chat: { ipKey: visitor(o.who ?? 1), verified: true } }), ...o.call };
  const res = await handleCall(new Request('https://www.micronshub.eu/api/call', { method: o.method ?? 'POST' }), w.env, call, { ports: w.ports as never });
  const text = await res.text();
  return { status: res.status, cache: res.headers.get('cache-control'), body: text.startsWith('{') ? (JSON.parse(text) as { token?: string; error?: string }) : text };
};
type Claims = { iat: number; exp: number; iss: string; sub: string; jti: string; grants: { identity: string; voice: unknown } };
const claimsOf = (token: string): Claims => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as Claims;
const token = async (who = 1): Promise<Claims> => claimsOf(((await ask({ who })).body as { token: string }).token);
let n = 0;
const ring = async (from: string, more: Record<string, string> = {}) => {
  const sid = more.CallSid ?? `CA${String(++n).padStart(32, '7')}`;
  const res = await w.post('/voice/incoming', { AccountSid: ACCOUNT, From: from, To: '', Direction: 'inbound', ApplicationSid: APP, ...more, CallSid: sid });
  return { sid, status: res.status, xml: await res.text() };
};
const connected = (r: { xml: string }): boolean => r.xml.includes('<ConversationRelay ');

describe('the token', () => {
  it('is signed with our key, short, and allows one thing: a call to our own application', async () => {
    const r = await ask();
    expect([r.status, r.cache]).toEqual([200, 'no-store']);
    const [head, body, signature] = (r.body as { token: string }).token.split('.');
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'HS256', cty: 'twilio-fpa;v=1' });
    expect(signature).toBe(createHmac('sha256', ACCESS.TWILIO_API_KEY_SECRET).update(`${head}.${body}`).digest('base64url'));
    const c = claimsOf(`${head}.${body}`);
    expect(c).toMatchObject({ iss: ACCESS.TWILIO_API_KEY_SID, sub: ACCOUNT });
    expect(c.jti.startsWith(`${ACCESS.TWILIO_API_KEY_SID}-`)).toBe(true);
    expect(c.exp - c.iat).toBe(12 * 60);
    expect(c.grants).toEqual({ identity: expect.stringMatching(/^web_[0-9a-f]{32}$/), voice: { incoming: { allow: false }, outgoing: { application_sid: APP } } });
  });

  it('another key or application makes another token, and no two are alike', async () => {
    const web = webAccount(w.env as OpsEnv);
    const make = () => browserToken({ sid: ACCOUNT, token: 'x' } as never, web as never, newIdentity(), new Date(), tokenSeconds({ call_minutes: 10 }));
    expect(await make()).not.toBe(await make());
    expect(webAccount({ ...ACCESS, TWILIO_APP_SID: '+441632960011' })).toBeNull();
    expect(webAccount({ ...ACCESS, TWILIO_API_KEY_SECRET: undefined })).toBeNull();
  });

  it('is never logged, nor is the name in it', async () => {
    const c = await token();
    await ring(`client:${c.grants.identity}`);
    expect(logs.join('\n')).not.toMatch(/web_[0-9a-f]{8}|eyJ/);
  });
});

describe('the checks before a token', () => {
  it('switch off or no call from the browser offered: as an unknown path', async () => {
    for (const flag of [null, { ...BUTTON, enabled: false }, { ...BUTTON, value: { ...BUTTON.value, ways: [] } }]) {
      w.setFlag('site.call_button', flag);
      expect(await ask()).toMatchObject({ status: 404, body: 'Not Found' });
    }
    w.setFlag('site.call_button', BUTTON);
    expect((await ask({ method: 'GET' })).status).toBe(404);
    expect((await ask({ call: { chat: undefined } })).status).toBe(404);
    expect(w.rows('SELECT * FROM phone_web_grants')).toEqual([]);
  });

  it('the assistant off or not ready, or the access not stored: none', async () => {
    for (const v of [{ ...FLAG, enabled: false }, { ...FLAG, value: { ...FLAG.value, opening_text: '' } }, { ...FLAG, value: { ...FLAG.value, number: '' } }]) {
      w.flag(v);
      expect(await ask()).toMatchObject({ status: 503, body: { error: 'unavailable' } });
    }
    w.flag(FLAG);
    for (const name of [...Object.keys(ACCESS), 'TWILIO_ACCOUNT_SID', 'VOICE_HOSTNAME'] as Array<keyof OpsEnv>) {
      const value = w.env[name];
      delete (w.env as unknown as Record<string, unknown>)[name];
      expect((await ask()).status, name).toBe(503);
      Object.assign(w.env, { [name]: value });
    }
    expect((await ask({ call: { chat: { ipKey: visitor(1), verified: false } } })).status).toBe(403);
    expect(w.rows('SELECT * FROM phone_web_grants')).toEqual([]);
  });

  it('the monthly cap of the assistant reached: none', async () => {
    w.flag({ ...FLAG, value: { ...FLAG.value, max_cost_cents_per_month: 0 } });
    expect(await ask()).toMatchObject({ status: 503, body: { error: 'unavailable' } });
    expect(w.rows('SELECT * FROM phone_web_grants')).toEqual([]);
  });

  it('limits per visitor and day, and half of the calls of an hour', async () => {
    for (let i = 0; i < 3; i++) expect((await ask()).status).toBe(200);
    expect(await ask()).toMatchObject({ status: 429, body: { error: 'visitor_limit' } });
    for (let i = 2; i < 5; i++) expect((await ask({ who: i })).status).toBe(200);
    expect(await ask({ who: 9 })).toMatchObject({ status: 503, body: { error: 'unavailable' } });
    expect(webLimits({}, { calls_per_hour: 12 })).toEqual({ per_visitor: 5, per_day: 30, per_hour: 6 });
  });

  it('a database that does not answer: none', async () => {
    vi.spyOn(w.ports.db, 'rpc').mockRejectedValue(new Error('down'));
    expect(await ask()).toMatchObject({ status: 503, body: { error: 'unavailable' } });
  });
});

describe('the call arrives', () => {
  it('is answered by the assistant, without a number, in the language of the page', async () => {
    const c = await token();
    const r = await ring(`client:${c.grants.identity}`, { lang: 'de' });
    expect(connected(r)).toBe(true);
    expect(w.rows('SELECT caller, language, source FROM phone_calls')).toEqual([{ caller: null, language: 'de', source: 'web' }]);
  });

  it('the language only chooses from a fixed list', () => {
    expect(['de', 'it', 'en', 'fr', 'cs', 'el', 'xx', '"/><Dial>', '', null, undefined].map(webLanguage)).toEqual(['de', 'it', 'en', 'en', 'en', 'en', 'en', 'en', 'en', 'en', 'en']);
  });

  it('a stolen token calls nobody: whatever it asks for, no answer contains a number or dials', async () => {
    const c = await token();
    const r = await ring(`client:${c.grants.identity}`, { To: '+441632960099', lang: '+441632960099', Called: '+441632960099', number: '+441632960099' });
    expect(connected(r)).toBe(true);
    expect(r.xml).not.toMatch(/441632960099|<Dial|<Number|<Sip|<Client|<Refer|<Redirect/);
    // and it is used up
    const again = await ring(`client:${c.grants.identity}`, { To: '+441632960099' });
    expect(again.xml).toContain('<Reject');
    expect(w.rows('SELECT id FROM phone_calls')).toHaveLength(1);
  });

  it('an invented, late or foreign one hears the busy signal', async () => {
    expect((await ring(`client:web_${'0'.repeat(32)}`)).xml).toContain('<Reject');
    const a = await token();
    expect((await ring(`client:${a.grants.identity}`, { ApplicationSid: `AP${'9'.repeat(32)}` })).xml).toContain('<Reject');
    w.setFlag('site.call_button', { ...BUTTON, enabled: false });
    expect((await ring(`client:${a.grants.identity}`)).xml).toContain('<Reject');
    w.setFlag('site.call_button', BUTTON);
    w.rows("UPDATE phone_web_grants SET expires_at = '2020-01-01T00:00:00.000Z' RETURNING identity");
    expect((await ring(`client:${a.grants.identity}`)).xml).toContain('<Reject');
    expect(w.rows('SELECT id FROM phone_calls')).toEqual([]);
  });

  it('one call at a time: no second token, no second call', async () => {
    const [a, b] = [await token(), await token()];
    expect(connected(await ring(`client:${a.grants.identity}`))).toBe(true);
    expect((await ring(`client:${b.grants.identity}`)).xml).toContain('<Reject');
    expect(await ask()).toMatchObject({ status: 409, body: { error: 'busy' } });
  });

  it('staff read that it came from the website: in the list and on Telegram', async () => {
    const c = await token();
    const { sid } = await ring(`client:${c.grants.identity}`);
    await w.post('/voice/ended', { AccountSid: ACCOUNT, CallSid: sid, From: `client:${c.grants.identity}`, SessionStatus: 'failed' });
    expect((await listCalls(w.ports.db as never)).calls).toMatchObject([{ caller: 'website', state: 'missed' }]);
    expect(w.ports.telegram.texts.map((t) => t.text)).toEqual([expect.stringContaining('From the website (browser call), English')]);
  });

  it('calls with a telephone are as before; another name of a client is not ours', async () => {
    expect(connected(await w.ring('+4930555001122'))).toBe(true);
    expect((await w.ring('+4930555001122', { to: '+441632960099' })).status).toBe(404);
    expect((await ring('client:someone')).status).toBe(404);
    expect(webIdentity('client:web_1')).toBeNull();
    expect(w.rows('SELECT source FROM phone_calls')).toEqual([{ source: null }]);
    expect(NUMBER).toBe(FLAG.value.number);
  });
});
