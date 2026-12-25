// The requests of the telephone service (roadmap WP 5.1): switched off, signatures, replay, limits.
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../../src/index';
import { isVoiceRequest } from '../../src/phone/handler';
import { languageOfNumber, maskNumber, phoneNumber, voiceSettings } from '../../src/phone/number';
import { isSigned, signatureOf, signedText } from '../../src/phone/signature';
import { PHONE_TEXTS } from '../../src/phone/texts';
import { ACCOUNT, FLAG, HOST, NUMBER, NUMBERS, phoneWorld, TOKEN, type World } from './helpers';

let w: World;
afterEach(() => { (w as World | undefined)?.close(); w = undefined as never; vi.restoreAllMocks(); });
const FORM = { AccountSid: ACCOUNT, CallSid: 'CA00000000000000000000000000000042', From: NUMBERS.en, To: NUMBER, Direction: 'inbound' };
const relayOf = (xml: string): string => /<ConversationRelay url="([^"]+)"/.exec(xml)?.[1] as string;

describe('switched off', () => {
  it.each([['off', { ...FLAG, enabled: false }], ['without a number', { enabled: true, value: { ...FLAG.value, number: '' } }], ['without an approved opening sentence', { enabled: true, value: { ...FLAG.value, opening_text: '' } }], ['with the id of another sentence', { enabled: true, value: { ...FLAG.value, opening_text: 'opening_v0' } }], ['unreadable', 'x']])('%s: like an unknown address, nothing written, no object', async (_n, flag) => {
    w = phoneWorld(undefined, flag);
    const res = await w.post('/voice/incoming', FORM);
    expect([res.status, await res.text()]).toEqual([404, '']);
    const socket = await w.upgrade(`wss://${HOST}/voice/relay/00000000-0000-4000-8000-000000000001/abc`);
    expect(socket.status).toBe(404);
    expect(w.created).toEqual([]);
    expect(w.rows('SELECT id FROM phone_calls')).toEqual([]);
  });

  it('without the account: the same', async () => {
    w = phoneWorld();
    delete (w.env as { TWILIO_AUTH_TOKEN?: string }).TWILIO_AUTH_TOKEN;
    expect((await w.post('/voice/incoming', FORM)).status).toBe(404);
  });

  it('switched off between webhook and connection: no object', async () => {
    w = phoneWorld();
    const { xml } = await w.ring(NUMBERS.en);
    w.flag({ ...FLAG, enabled: false });
    expect((await w.upgrade(relayOf(xml))).status).toBe(404);
    expect(w.created).toEqual([]);
  });

  it('only on its own host, and on none while the host is not set', async () => {
    w = phoneWorld();
    const request = (host: string) => new Request(`https://${host}/voice/incoming`, { method: 'POST' });
    expect(isVoiceRequest(request(HOST), w.env)).toBe(true);
    expect(isVoiceRequest(request('ops.example.com'), w.env)).toBe(false);
    expect(isVoiceRequest(request(HOST), {})).toBe(false);
    const res = await (worker as unknown as { fetch(r: Request, e: unknown, c: unknown): Promise<Response> }).fetch(request('other.example.com'), w.env, { waitUntil: () => undefined });
    expect(res.status).toBe(404);
  });
});

describe('signatures', () => {
  // https://www.twilio.com/docs/usage/security: URL and fields of the published example.
  const params = { CallSid: 'CA1234567890ABCDE', Caller: '+12349013030', Digits: '1234', From: '+12349013030', To: '+18005551212' };
  it('the signed text is the URL and the sorted fields', () => {
    expect(signedText('https://example.com/myapp.php?foo=1&bar=2', Object.entries({ ...params }).reverse()))
      .toBe('https://example.com/myapp.php?foo=1&bar=2CallSidCA1234567890ABCDECaller+12349013030Digits1234From+12349013030To+18005551212');
  });

  it('the value equals one computed by another implementation', async () => {
    const { createHmac } = await import('node:crypto');
    const text = signedText('https://example.com/a', Object.entries(params));
    expect(await signatureOf('12345', 'https://example.com/a', Object.entries(params))).toBe(createHmac('sha1', '12345').update(text, 'utf8').digest('base64'));
  });

  it('with and without the port; a handshake as wss or https; no other host, path, field, key or algorithm', async () => {
    const url = 'https://voice.example.com/voice/incoming';
    const fields = Object.entries(params);
    const request = (signature: string, headers: Record<string, string> = {}, at = url) => new Request(at, { headers: { 'X-Twilio-Signature': signature, ...headers } });
    const good = await signatureOf(TOKEN, url, fields);
    expect(await isSigned(request(good), TOKEN, fields)).toBe(true);
    expect(await isSigned(request(await signatureOf(TOKEN, 'https://voice.example.com:443/voice/incoming', fields)), TOKEN, fields)).toBe(true);
    for (const scheme of ['wss', 'https']) expect(await isSigned(request(await signatureOf(TOKEN, `${scheme}://voice.example.com/voice/incoming`)), TOKEN, [], true)).toBe(true);
    expect(await isSigned(request(await signatureOf(TOKEN, 'wss://voice.example.com/voice/incoming', fields)), TOKEN, fields)).toBe(false);
    expect(await isSigned(request(good, { 'X-Twilio-Webhooks-Signature-Settings': 'key=AuthToken,algorithm=HMAC-SHA1' }), TOKEN, fields)).toBe(true);
    const bad: Array<Promise<boolean>> = [
      isSigned(request(good), 'other', fields), isSigned(request(good), undefined, fields), isSigned(request(good), TOKEN, [...fields, ['x', '1']]),
      isSigned(request(good, {}, 'https://voice.example.com/voice/ended'), TOKEN, fields), isSigned(request(good, {}, 'https://evil.example.com/voice/incoming'), TOKEN, fields),
      isSigned(request('x'), TOKEN, fields), isSigned(new Request(url), TOKEN, fields), isSigned(request(good, { 'X-Twilio-Webhooks-Signature-Settings': 'key=other,algorithm=HMAC-SHA256' }), TOKEN, fields),
    ];
    expect(await Promise.all(bad)).toEqual(bad.map(() => false));
  });

  it.each(['/voice/incoming', '/voice/ended', '/voice/recording'])('%s: no, a wrong or a foreign signature is 404 and writes nothing', async (path) => {
    w = phoneWorld();
    const form = { ...FORM, RecordingSid: 'RE00000000000000000000000000000001', RecordingStatus: 'completed', SessionStatus: 'failed' };
    expect((await w.post(path, form, { signature: null })).status).toBe(404);
    expect((await w.post(path, form, { signature: await signatureOf('other', `https://${HOST}${path}`, Object.entries(form)) })).status).toBe(404);
    expect((await w.post(path, { ...form, AccountSid: 'AC00000000000000000000000000000099' })).status).toBe(404);
    expect(w.rows('SELECT id FROM phone_calls')).toEqual([]);
    expect(w.api.requests).toEqual([]);
    expect(w.ports.telegram.texts).toEqual([]);
  });

  it('another method, path or called number: 404', async () => {
    w = phoneWorld();
    expect((await w.handle(new Request(`https://${HOST}/voice/incoming`))).status).toBe(404);
    expect((await w.post('/voice/other', FORM)).status).toBe(404);
    expect((await w.post('/', FORM)).status).toBe(404);
    expect((await w.post('/voice/incoming', { ...FORM, To: '+302100000001' })).status).toBe(404);
    expect((await w.post('/voice/incoming', { ...FORM, Direction: 'outbound-api' })).status).toBe(404);
    expect(w.rows('SELECT id FROM phone_calls')).toEqual([]);
  });
});

describe('the answer to a call', () => {
  it('connects to the relay with every language declared, and says nothing itself', async () => {
    w = phoneWorld();
    const { xml } = await w.ring(NUMBERS.el);
    expect(xml).toContain('ttsLanguage="el-GR" transcriptionLanguage="el-GR"');
    expect(xml).toContain('dtmfDetection="true"');
    expect(xml).toContain(`<Connect action="https://${HOST}/voice/ended">`);
    for (const code of ['en-GB', 'de-DE', 'it-IT', 'el-GR']) expect(xml).toContain(`<Language code="${code}"`);
    expect(xml).not.toMatch(/welcomeGreeting|<Record|<Dial|record=/);
    expect(relayOf(xml)).toMatch(/^wss:\/\/voice\.example\.com\/voice\/relay\/[0-9a-f-]{36}\/[0-9a-f]{64}$/);
    expect(w.created).toEqual([]);
  });

  it('the address of the relay: one connection, only with token and signature', async () => {
    w = phoneWorld();
    const { xml } = await w.ring(NUMBERS.en);
    const wss = relayOf(xml);
    expect((await w.upgrade(wss, { signed: false })).status).toBe(404);
    expect((await w.upgrade(`${wss.slice(0, -1)}${wss.endsWith('0') ? '1' : '0'}`)).status).toBe(404);
    expect((await w.upgrade(`${wss}/x`)).status).toBe(404);
    expect(w.created).toEqual([]);
    expect((await w.upgrade(wss)).status).toBe(101);
    expect((await w.upgrade(wss)).status).toBe(404);
    expect(w.created).toHaveLength(1);
  });

  it('a repeated webhook gets the same answer until the call is connected; later and old ones are hung up', async () => {
    w = phoneWorld();
    const first = await w.ring(NUMBERS.en);
    expect((await w.ring(NUMBERS.en, { sid: first.sid })).xml).toBe(first.xml);
    expect(w.rows('SELECT id FROM phone_calls')).toHaveLength(1);
    await w.upgrade(relayOf(first.xml));
    expect((await w.ring(NUMBERS.en, { sid: first.sid })).xml).toContain('<Response><Hangup/></Response>');
  });

  it('a number that calls too often hears the busy signal; nobody is alarmed', async () => {
    w = phoneWorld(undefined, { ...FLAG, value: { ...FLAG.value, max_calls_per_number_per_day: 2 } });
    for (let i = 0; i < 2; i++) expect((await w.ring(NUMBERS.en)).xml).toContain('<Connect');
    expect((await w.ring(NUMBERS.en)).xml).toContain('<Reject reason="busy"/>');
    expect((await w.ring(NUMBERS.de)).xml).toContain('<Connect');
    expect(w.ports.telegram.texts).toEqual([]);
  });

  it('too many calls in an hour, hidden numbers too: a fixed sentence and the alert', async () => {
    w = phoneWorld(undefined, { ...FLAG, value: { ...FLAG.value, max_calls_per_hour: 1 } });
    await w.ring('anonymous');
    const { xml } = await w.ring(NUMBERS.de);
    expect(xml).toContain('<Say language="de-DE">');
    expect(xml).toContain('<Hangup/>');
    expect(w.ports.telegram.texts.map((t) => t.text)).toEqual([expect.stringContaining('Missed call: too many calls in this hour.\nFrom +49…22, German.')]);
  });

  it.each([false, true])('over the limit of the hour (digest %s): a row for each, one message an hour, the busy signal for a number that goes on', async (digest) => {
    w = phoneWorld(undefined, { ...FLAG, value: { ...FLAG.value, max_calls_per_hour: 1, max_calls_per_number_per_day: 3 } });
    w.setFlag('agent.daily_digest', { enabled: digest, value: {} });
    await w.ring('anonymous');
    const first = await w.ring(NUMBERS.de);
    expect((await w.ring(NUMBERS.de, { sid: first.sid })).xml).toContain('<Say'); // a repeated webhook
    for (let i = 0; i < 2; i++) expect((await w.ring(NUMBERS.de)).xml).toContain('<Say');
    expect((await w.ring(NUMBERS.de)).xml).toContain('<Reject reason="busy"/>');
    for (let i = 0; i < 4; i++) expect((await w.ring('anonymous')).xml).toContain('<Say');
    expect(w.ports.telegram.texts).toHaveLength(1);
    expect(w.rows("SELECT id FROM phone_calls WHERE state = 'missed' AND reason = 'hour_limit' AND ended_at IS NOT NULL")).toHaveLength(7);
    expect(w.rows("SELECT id FROM business_events WHERE type = 'call_missed'")).toHaveLength(7);
    expect(w.created).toEqual([]);
  });

  it('the database fails: the fixed sentence and the alert', async () => {
    w = phoneWorld();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    (w.ports.db as { rpc: unknown }).rpc = async () => { throw new Error('down'); };
    const { xml, status } = await w.ring(NUMBERS.el);
    expect(status).toBe(200);
    expect(xml).toContain(PHONE_TEXTS.el.failure.slice(0, 30));
    expect(w.ports.telegram.texts[0].text).toContain('Missed call: the assistant was not available.');
  });

  it('a session that never reached the assistant: the fixed sentence and one alert', async () => {
    w = phoneWorld();
    const { sid } = await w.ring(NUMBERS.de);
    const form = { AccountSid: ACCOUNT, CallSid: sid, From: NUMBERS.de, To: NUMBER, SessionStatus: 'failed' };
    for (let i = 0; i < 2; i++) expect(await (await w.post('/voice/ended', form)).text()).toContain('<Say language="de-DE">');
    expect(w.rows('SELECT state, reason FROM phone_calls')).toEqual([{ state: 'missed', reason: 'session_failed' }]);
    expect(w.ports.telegram.texts).toHaveLength(1);
    expect(w.created).toEqual([]);
  });
});

describe('numbers and settings', () => {
  it('the language of a number', () => {
    expect(['+302101234567', '+35722123456', '+4930123456', '+43123456789', '+41441234567', '+390612345678', '+441632960011', '+33155501122', null].map(languageOfNumber)).toEqual(['el', 'el', 'de', 'de', 'de', 'it', 'en', 'en', 'en']);
  });
  it('hidden and invalid numbers are none; masked for people', () => {
    expect(['anonymous', '+266696687', 'client:x', '', null, '12345', '+0123456789'].map(phoneNumber)).toEqual([null, null, null, null, null, null, null]);
    expect(phoneNumber('+30 210 123-4567')).toBe('+302101234567');
    expect(maskNumber('+302101234567')).toBe('+30…67');
  });
  it('a missing or broken limit is the default, never "no limit"', () => {
    const d = voiceSettings({});
    expect(d).toMatchObject({ number: '', approved: false, day_cents: 300, month_cents: 3000, calls_per_hour: 12, calls_per_number: 5, call_minutes: 10 });
    expect(voiceSettings({ max_calls_per_hour: null, max_call_minutes: 999, max_cost_cents_per_month: 'x', max_cost_cents_per_day: -1 })).toEqual(d);
  });
});
