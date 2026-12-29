// /api/emails in the site (src/api/emails.ts): the unchanged api/emails.js through the shared shim, imported lazily
// so that a module-scope failure (no RESEND_API_KEY: `new Resend(undefined)` throws) fails this route only.
// Resend is reached through a stubbed global fetch; nothing leaves the process.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { customerText } from '../../shared/src/mail/customer-messages.js';
import type { Env } from '../src/env';
import type { LocalInput } from '../src/api/emails';
import { MemoryKV, TestContext } from './helpers/kv';

const SITE = 'https://microns-site.example.workers.dev';
const DUMMY = 'dummy-not-a-secret';
const FUNCTION_CORS = {
  'access-control-allow-credentials': 'true',
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,OPTIONS,PATCH,DELETE,POST,PUT',
  'access-control-allow-headers': 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version',
};

let outbound: Array<{ url: string; method: string; authorization: string | null; body: string }>;
let ctx: TestContext;

function makeEnv(over: Partial<Env> = {}): Env {
  return {
    ASSETS: {} as Fetcher,
    SEO_CACHE: new MemoryKV().asBinding(),
    FLAGS: new MemoryKV().asBinding(),
    SUPABASE_URL: 'https://supabase.invalid',
    SUPABASE_ANON_KEY: DUMMY,
    SITE_ORIGIN: 'https://www.micronshub.eu',
    PREVIEW_HOSTNAMES: '',
    SEO_STRICT_404: 'false',
    API_FORWARD_ORIGIN: 'https://upstream.example',
    DIRECTORY_INDEX_EMULATION: 'true',
    SUPABASE_SERVICE_ROLE_KEY: DUMMY,
    ...over,
  };
}

function input(method: string, path: string, body?: string, env = makeEnv({ RESEND_API_KEY: DUMMY })): LocalInput {
  const bytes = body === undefined ? null : new TextEncoder().encode(body);
  const request = new Request(new URL(path, SITE), { method, headers: body === undefined ? undefined : { 'content-type': 'application/json' }, body: bytes ?? undefined });
  return { request, env, ctx: ctx.asContext(), functionUrl: path, body: bytes, principal: { class: 'ANON' } };
}

function headersOf(res: Response): Record<string, string> {
  return Object.fromEntries(res.headers);
}

beforeEach(() => {
  outbound = [];
  ctx = new TestContext();
  vi.resetModules();
  // Neither the developer's shell nor an earlier test may provide the key.
  vi.stubEnv('RESEND_API_KEY', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    outbound.push({ url: request.url, method: request.method, authorization: request.headers.get('authorization'), body: await request.text() });
    return Response.json({ id: `email-${outbound.length}` });
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock('../../../api/emails.js');
  vi.doUnmock('../../../api/marketing.js');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('lazy import', () => {
  it('loading the Worker evaluates neither api/emails.js nor api/marketing.js; the first request does', async () => {
    const evaluated: string[] = [];
    vi.doMock('../../../api/emails.js', () => {
      evaluated.push('emails');
      return { default: (_req: unknown, res: { status(n: number): { json(v: unknown): void } }) => res.status(200).json({ stand_in: 'emails' }) };
    });
    vi.doMock('../../../api/marketing.js', () => {
      evaluated.push('marketing');
      return { default: (_req: unknown, res: { status(n: number): { json(v: unknown): void } }) => res.status(200).json({ stand_in: 'marketing' }) };
    });
    await import('../src/index');
    await import('../src/api/router');
    const { handleEmails } = await import('../src/api/emails');
    const { handleTrack } = await import('../src/api/track');
    expect(evaluated).toEqual([]);

    const res = await handleEmails(input('POST', '/api/emails', '{}'));
    expect(await res.json()).toEqual({ stand_in: 'emails' });
    expect(evaluated).toEqual(['emails']);
    await handleTrack(input('GET', '/api/marketing?action=track&type=open'));
    expect(evaluated).toEqual(['emails', 'marketing']);
  });

  it('without RESEND_API_KEY the Worker still loads, and the real module fails only when /api/emails is called', async () => {
    const worker = (await import('../src/index')).default;
    expect(typeof worker.fetch).toBe('function');
    const { handleEmails } = await import('../src/api/emails');
    await expect(handleEmails(input('POST', '/api/emails', '{}', makeEnv()))).rejects.toThrow(/Missing API key/);
    // The failed module is not evaluated again in this isolate: the next request fails the same way.
    await expect(handleEmails(input('OPTIONS', '/api/emails', undefined, makeEnv()))).rejects.toThrow(/Missing API key/);
  });
});

describe('deadline: 30 s from the call to res.end()', () => {
  // Stand-in handler: ends after ?ms= milliseconds, or never when ms is absent.
  function delayedHandler() {
    return {
      default: (req: { url: string }, res: { status(n: number): { json(v: unknown): void } }) => {
        const ms = new URL(req.url, 'http://localhost').searchParams.get('ms');
        if (ms !== null) setTimeout(() => res.status(200).json({ endedAfter: Number(ms) }), Number(ms));
      },
    };
  }

  function settle(promise: Promise<Response>): { done(): Response | undefined } {
    let settled: Response | undefined;
    void promise.then((r) => (settled = r));
    return { done: () => settled };
  }

  it('a handler that ends at 29,999 ms keeps its own answer', async () => {
    vi.doMock('../../../api/emails.js', delayedHandler);
    const { handleEmails } = await import('../src/api/emails');
    await handleEmails(input('POST', '/api/emails?ms=0', '{}'));
    vi.useFakeTimers();
    const run = settle(handleEmails(input('POST', '/api/emails?ms=29999', '{}')));
    await vi.advanceTimersByTimeAsync(29_998);
    expect(run.done()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(run.done()?.status).toBe(200);
    expect(await run.done()!.json()).toEqual({ endedAfter: 29_999 });
  });

  it('a handler that has not ended after 30,000 ms gets 504 "Gateway Timeout", not earlier', async () => {
    vi.doMock('../../../api/emails.js', delayedHandler);
    const { handleEmails } = await import('../src/api/emails');
    await handleEmails(input('POST', '/api/emails?ms=0', '{}'));
    vi.useFakeTimers();
    const run = settle(handleEmails(input('POST', '/api/emails', '{}')));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(run.done()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(run.done()?.status).toBe(504);
    expect(run.done()!.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(await run.done()!.text()).toBe('Gateway Timeout');
  });
});

describe('the unchanged handler through the shim (RESEND_API_KEY from env)', () => {
  it('copies RESEND_API_KEY from env into process.env before the module is evaluated', async () => {
    const { handleEmails } = await import('../src/api/emails');
    const res = await handleEmails(input('OPTIONS', '/api/emails'));
    expect(res.status).toBe(200);
    expect(process.env.RESEND_API_KEY).toBe(DUMMY);
  });

  it('OPTIONS -> 200 empty with the function CORS headers', async () => {
    const { handleEmails } = await import('../src/api/emails');
    const res = await handleEmails(input('OPTIONS', '/api/emails'));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
    expect(headersOf(res)).toMatchObject(FUNCTION_CORS);
  });

  it('GET -> 405 {"error":"Method not allowed"}', async () => {
    const { handleEmails } = await import('../src/api/emails');
    const res = await handleEmails(input('GET', '/api/emails'));
    expect(res.status).toBe(405);
    expect(res.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await res.json()).toEqual({ error: 'Method not allowed' });
  });

  it('invalid JSON -> the handler\'s own 500', async () => {
    const { handleEmails } = await import('../src/api/emails');
    const res = await handleEmails(input('POST', '/api/emails', '{bad'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Failed to process email request', details: 'Invalid JSON', success: false });
    expect(outbound).toEqual([]);
  });

  it('missing fields -> 400 before any Resend call', async () => {
    const { handleEmails } = await import('../src/api/emails');
    const res = await handleEmails(input('POST', '/api/emails', JSON.stringify({ name: 'N', email: 'n@example.test' })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Missing required fields: name, email, and message are required' });
    expect(outbound).toEqual([]);
  });

  it('contact -> two Resend calls with the env key, then the handler\'s 200 body', async () => {
    const { handleEmails } = await import('../src/api/emails');
    const body = JSON.stringify({ action: 'contact', name: 'N', email: 'n@example.test', message: 'hello' });
    const res = await handleEmails(input('POST', '/api/emails', body));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, message: 'Contact form received successfully', companyEmailId: 'email-1', customerEmailId: 'email-2' });
    expect(outbound.map((o) => `${o.method} ${new URL(o.url).host}`)).toEqual(['POST api.resend.com', 'POST api.resend.com']);
    expect(outbound.every((o) => o.authorization === `Bearer ${DUMMY}`)).toBe(true);
  });
});

describe('customer e-mails in the customer\'s language (step i18n-emails)', () => {
  const sentTo = (to: string) => outbound.map((o) => JSON.parse(o.body) as { to: string[]; subject: string; html: string }).find((m) => m.to.includes(to))!;

  it('contact form (action email) with language de -> German auto-reply, English staff alert', async () => {
    const { handleEmails } = await import('../src/api/emails');
    const body = JSON.stringify({ action: 'email', name: 'Ada', email: 'n@example.test', message: 'Bitte um Rückruf', language: 'de' });
    const res = await handleEmails(input('POST', '/api/emails', body));
    expect(res.status).toBe(200);
    const reply = sentTo('n@example.test');
    expect(reply.subject).toBe('Vielen Dank für Ihre Nachricht an Microns Hub');
    expect(reply.html).toContain('Guten Tag Ada,');
    expect(reply.html).toContain('Wir antworten Ihnen per E-Mail.');
    expect(reply.html).not.toMatch(/Thank you|What happens next/);
    expect(sentTo('info@micronshub.eu').subject).toMatch(/^New Contact Form Submission/);
  });

  it('an unknown language falls back to English', async () => {
    const { handleEmails } = await import('../src/api/emails');
    await handleEmails(input('POST', '/api/emails', JSON.stringify({ action: 'contact', name: 'N', email: 'n@example.test', message: 'm', language: 'el' })));
    expect(sentTo('n@example.test').subject).toBe('Thank you for contacting Microns Hub');
  });

  it('quote sent from the dashboard (rfq-pdf): stored language, else country; no reply-time promise', async () => {
    const { handleEmails } = await import('../src/api/emails');
    const base = { action: 'rfq-pdf', customerName: 'Ada', companyName: 'C', rfqNumber: 'RFQ-1', pdfBase64: 'JVBERi0=' };
    await handleEmails(input('POST', '/api/emails', JSON.stringify({ ...base, customerEmail: 'a@example.test', language: 'pl', country: 'Germany' })));
    await handleEmails(input('POST', '/api/emails', JSON.stringify({ ...base, customerEmail: 'b@example.test', country: 'Germany' })));
    const pl = sentTo('a@example.test');
    expect(pl.subject).toBe('Oferta RFQ-1 od Microns Hub');
    expect(pl.html).toContain('W załączniku przesyłamy naszą ofertę RFQ-1 w formacie PDF.');
    expect(sentTo('b@example.test').subject).toBe('Ihr Angebot RFQ-1 von Microns Hub');
    // A customer without a name (roadmap WP 2.1): the blank name of the dashboard gives the greeting without one.
    await handleEmails(input('POST', '/api/emails', JSON.stringify({ ...base, customerName: ' ', customerEmail: 'c@example.test', language: 'en' })));
    expect(sentTo('c@example.test').html).toContain('>Hello,</h2>');
    for (const m of [pl, sentTo('b@example.test')]) expect(m.html).not.toMatch(/\b(24|48)\s*(h|hours)\b|Stunden|godzin/);
  });
});

describe('the portal link in the quote mail (rfq-pdf)', () => {
  const LINK = `https://www.micronshub.eu/auth/v1/access?token=${'t'.repeat(42)}1&lang=de`;
  const quote = { action: 'rfq-pdf', customerName: 'Ada', customerEmail: 'a@example.test', companyName: 'C', rfqNumber: 'RFQ-1', pdfBase64: 'JVBERi0=', country: 'Germany' };
  type Ask = (i: unknown) => Promise<unknown>;
  const send = async (body: object, quoteLink?: Ask, cls: 'STAFF' | 'ADMIN' | 'CUSTOMER' | 'ANON' = 'STAFF') => {
    const { handleEmails } = await import('../src/api/emails');
    const i = input('POST', '/api/emails', JSON.stringify(body), makeEnv({ RESEND_API_KEY: DUMMY, ...(quoteLink ? { OPS: { quoteLink } as never } : {}) }));
    const res = await handleEmails({ ...i, principal: { class: cls } });
    const answer = await res.text();
    return { status: res.status, answer, html: (JSON.parse(outbound.at(-1)!.body) as { html: string }).html };
  };
  const hrefs = (html: string) => [...html.matchAll(/href="([^"]*\/auth\/v1\/access[^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&'));

  it('has the link to this quote with the words of the language; the answer to the browser and the log do not have it', async () => {
    const asked: unknown[] = [];
    const sent = await send(quote, async (x) => { asked.push(x); return LINK; });
    expect(asked).toEqual([{ rfq_number: 'RFQ-1', email: 'a@example.test', language: 'de' }]);
    expect(hrefs(sent.html)).toEqual([LINK]);
    expect(sent.html).toContain(customerText('de', 'quote_sent', 'portal'));
    expect(sent.html).toContain(`>${customerText('de', 'quote_sent', 'portal_button')}</a>`);
    expect(sent.html).toContain(customerText('de', 'quote_sent', 'accept'));
    expect(sent.status).toBe(200);
    const said = [...vi.mocked(console.log).mock.calls, ...vi.mocked(console.error).mock.calls].flat().join(' ');
    for (const place of [sent.answer, said]) expect(place).not.toMatch(/auth\/v1\/access|t{20}/);
  });

  it('without a link the mail goes out as before: none possible, an error, no answer in time, no binding', async () => {
    const plain = (await send(quote)).html;
    expect(plain).not.toMatch(/auth\/v1|undefined|null/);
    expect(plain).not.toContain(customerText('de', 'quote_sent', 'portal'));
    for (const ask of [async () => null, async () => { throw new TypeError('no such method'); }] as Ask[]) expect((await send(quote, ask)).html).toBe(plain);
    const { LINK_TIMEOUT_MS } = await import('../src/api/emails');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const late = send(quote, () => new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(LINK_TIMEOUT_MS);
    expect((await late).html).toBe(plain);
  });

  it('a link a caller sends is dropped, and only staff cause one to be made', async () => {
    const mine = { ...quote, quoteLink: 'https://evil.example/auth/v1/access?token=x' };
    expect(hrefs((await send(mine, async () => null)).html)).toEqual([]);
    expect(hrefs((await send({ ...quote, quoteLink: LINK })).html)).toEqual([]);
    const ask = vi.fn(async () => LINK);
    for (const cls of ['CUSTOMER', 'ANON'] as const) expect(hrefs((await send(mine, ask, cls)).html)).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
    // The handler itself, as it runs without this Worker, takes an address of our site only.
    expect(hrefs((await send(quote, async () => 'https://micronshub.eu.evil.example/auth/v1/access?token=x')).html)).toEqual([]);
  });

  it('nothing is asked for the other mails', async () => {
    const ask = vi.fn(async () => LINK);
    await send({ action: 'contact', name: 'N', email: 'n@example.test', message: 'm', rfqNumber: 'RFQ-1', customerEmail: 'a@example.test' }, ask);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('a mail the provider does not accept (QA report of 28 Dec 2026, P0-2)', () => {
  const refuse = (which: (to: string) => boolean) => vi.stubGlobal('fetch', vi.fn(async (i: RequestInfo | URL, init?: RequestInit) => {
    const mail = JSON.parse(await new Request(i, init).text()) as { to: string[] };
    return which(mail.to[0]) ? Response.json({ statusCode: 422, name: 'validation_error', message: 'Invalid `to` field' }, { status: 422 }) : Response.json({ id: 'ok' });
  }));
  const send = async (body: object) => {
    const { handleEmails } = await import('../src/api/emails');
    const res = await handleEmails(input('POST', '/api/emails', JSON.stringify(body)));
    return [res.status, await res.json()] as [number, Record<string, unknown>];
  };
  const quote = { action: 'rfq-pdf', customerName: 'Ada', customerEmail: 'a@example.test', companyName: 'C', rfqNumber: 'RFQ-1', pdfBase64: 'JVBERi0=' };

  it('the quote mail: refused is an error with the reason, never "sent"', async () => {
    refuse(() => true);
    const [status, body] = await send(quote);
    expect([status, body.success]).toEqual([500, false]);
    expect(body.details).toContain('did not accept the message: Invalid `to` field');
  });

  it('the quote mail: a file that is no PDF or is too large is refused before anything is sent', async () => {
    expect((await send({ ...quote, pdfBase64: 'cGRm' }))[0]).toBe(400);
    const [status, body] = await send({ ...quote, pdfBase64: Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(6 * 1024 * 1024)]).toString('base64') });
    expect([status, String(body.error)]).toEqual([413, expect.stringContaining('too large')]);
    expect(outbound).toHaveLength(0);
  });

  it('the contact form: the message to us must arrive; a refused copy does not fail the visitor', async () => {
    const contact = { name: 'N', email: 'n@example.test', message: 'm' };
    refuse((to) => to === 'n@example.test');
    expect((await send(contact))[0]).toBe(200);
    refuse((to) => to !== 'n@example.test');
    expect((await send(contact))[0]).toBe(500);
  });
});

describe('routing: a missing RESEND_API_KEY fails /api/emails only', () => {
  it('/api/emails -> 500 (names of its target), tracking and the SEO paths unaffected', async () => {
    const worker = (await import('../src/index')).default;
    const env = makeEnv({
      API_RATE_LIMIT: { limit: async () => ({ success: true }) } as unknown as RateLimit,
      ASSETS: { fetch: async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }) } as unknown as Fetcher,
    });
    const emails = await worker.fetch(new Request(`${SITE}/api/emails`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }), env, ctx.asContext());
    expect(emails.status).toBe(500);
    expect(await emails.text()).toBe('Internal Server Error');
    const track = await worker.fetch(new Request(`${SITE}/api/marketing?action=track&type=open`), env, ctx.asContext());
    expect(track.status).toBe(200);
    expect(track.headers.get('content-type')).toBe('image/png');
    const asset = await worker.fetch(new Request(`${SITE}/robots.txt`), env, ctx.asContext());
    expect(asset.status).toBe(200);
  });
});
