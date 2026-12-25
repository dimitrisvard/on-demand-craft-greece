// The supplier enquiry form on microns-site (roadmap WP 9.5): off = every page and address as before; on = a page that is
// never indexed, linked from the footer only; the texts of 14 languages; POST /api/supplier-enquiry before microns-ops.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DIRECT_MANUFACTURER_TEXT } from '../../../middleware/labels/directManufacturer';
import { hasUnconfirmedClaim } from '../../../middleware/labels/claimFilter';
import { localizedPath } from '../../../middleware/slugs';
import { supplierFormText } from '../../../middleware/supplier-form/i18n';
import { supplierFormPath, translateSupplierFormPath } from '../../../middleware/supplier-form/slugs';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import type { OpsCall } from '../../shared/src/http/rpc';
import { ipKeyOf } from '../src/api/chat';
import type { Env } from '../src/env';
import worker from '../src/index';
import { parseRoute } from '../src/seo/handler';
import { supplierFormOn } from '../src/supplier-form';
import { installUpstream, type Upstream } from './gate-support';
import { MemoryKV, TestContext } from './helpers/kv';
import { firstDiff, runMiddleware, runWorker } from './helpers/seo-harness';

const flags = (enabled = true) => {
  const kv = new MemoryKV();
  kv.store.set('site.supplier_form', JSON.stringify({ enabled, value: { max_per_visitor_per_day: 3 } }));
  return kv;
};
let logs: string[];
beforeEach(() => {
  logs = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map(String).join(' ')); });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const failing = () => { const f = flags(); f.failGet = true; return f; };
const plainOf = (html: string) => html.replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

it('has an address of its own in every language', () => {
  for (const lang of LANGUAGES) {
    expect(supplierFormPath(lang)).toMatch(/^\/[a-z]{2}\/[a-z-]+$/);
    expect(supplierFormPath(lang)).not.toContain('partner');
    expect(parseRoute(supplierFormPath(lang))).toMatchObject({ lang, type: 'supplier-form' });
    expect(localizedPath(lang, 'supplier-form')).toBe(supplierFormPath(lang));
    expect(translateSupplierFormPath(supplierFormPath('de'), lang)).toBe(supplierFormPath(lang));
  }
  expect(parseRoute('/en/lieferantenanfrage')?.type).not.toBe('supplier-form');
  expect(parseRoute(`${supplierFormPath('en')}/x`)?.type).not.toBe('supplier-form');
  expect(translateSupplierFormPath('/en/contact', 'de')).toBeNull();
});

describe('off', () => {
  it.each([...LANGUAGES])('%s: 404 with noindex, as before', async (lang) => {
    for (const o of [{}, { flags: flags(false) }]) {
      const { outcome } = await runWorker(supplierFormPath(lang), { emptyForUnknown: true, ...o });
      expect(outcome?.status).toBe(404);
      expect(outcome?.body).toContain('content="noindex"');
      expect(outcome?.body).not.toContain(supplierFormText(lang).ui.lead);
    }
    const old = (await runMiddleware(supplierFormPath(lang), { emptyForUnknown: true })).outcome;
    expect(old === null || old.status === 404).toBe(true);
  });

  it('other pages are the same byte for byte, also after a failed read', async () => {
    for (const path of ['/en', '/de/materials', '/fr/contact', '/en/blog']) {
      const plain = (await runWorker(path)).outcome!;
      for (const f of [flags(false), failing()]) expect(firstDiff((await runWorker(path, { flags: f })).outcome!.body, plain.body)).toBeNull();
      for (const l of LANGUAGES) expect(plain.body).not.toContain(supplierFormPath(l));
      expect(plain.body).not.toContain('mh-supplier-form');
    }
  });

  it('a failed flag read answers 503, not 404', async () => {
    expect((await runWorker(supplierFormPath('en'), { flags: failing() })).result?.status).toBe(503);
  });
});

describe('on', () => {
  it.each([...LANGUAGES])('%s: noindex, no other language named, H1, every sentence', async (lang) => {
    const { outcome } = await runWorker(supplierFormPath(lang), { flags: flags() });
    expect(outcome?.status).toBe(200);
    const html = outcome!.body;
    const { ui } = supplierFormText(lang);
    expect(html).toMatch(/<meta name="robots" content="noindex,\s?follow"/);
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).not.toContain('hreflang="');
    for (const l of LANGUAGES) if (l !== lang) expect(html).not.toContain(supplierFormPath(l));
    for (const s of [ui.h1, ui.lead, ui.note, ui.once, ui.privacy, DIRECT_MANUFACTURER_TEXT[lang]]) expect(plainOf(html)).toContain(s);
    expect(html).toContain('<meta name="mh-supplier-form" content="on" />');
  });

  it('another page gets the head tag and one footer link, nothing else', async () => {
    const plain = (await runWorker('/de/materials')).outcome!.body;
    const on = (await runWorker('/de/materials', { flags: flags() })).outcome!.body;
    const links = on.match(new RegExp(`[^\\n]*href="${supplierFormPath('de')}"[^\\n]*`, 'g'));
    expect(links).toHaveLength(1);
    expect(links![0]).toContain('Für Lieferanten');
    expect(on.replace(/ *<meta name="mh-supplier-form" content="on" \/>\n?/, '').split(`href="${supplierFormPath('de')}"`)[0].length).toBeGreaterThan(plain.length / 2);
    expect(on.length - plain.length).toBeLessThan(250);
  });

  it("only on the site's own host and on previews", () => {
    const env = { SITE_ORIGIN: 'https://www.micronshub.eu', PREVIEW_HOSTNAMES: '' } as never;
    expect(supplierFormOn(true, env, new URL('https://www.micronshub.eu/en'))).toBe(true);
    expect(supplierFormOn(true, env, new URL('https://parts.example.com/en'))).toBe(false);
    expect(supplierFormOn(false, env, new URL('https://www.micronshub.eu/en'))).toBe(false);
  });
});

describe('texts', () => {
  // The site says "direct manufacturer" (docs/roadmap/PLAN.md, D-2): no partner, no network, no marketplace, no promise.
  const NEVER = /partn|network|netzwerk|r[ée]seau|\bred\b|\brete\b|netwerk|sieć|\brede\b|nätverk|netværk|verkosto|nettverk|hálózat|\bsíť|marketplace|marktplatz|Micron/i;
  const NEVER_EITHER = /\bISO\b|€|\bEUR\b/;
  it.each([...LANGUAGES])('%s has every text, in its own words', (lang: Lang) => {
    const t = supplierFormText(lang);
    const en = supplierFormText('en');
    expect([Object.keys(t.ui), Object.keys(t.errors)]).toEqual([Object.keys(en.ui), Object.keys(en.errors)]);
    const all = [...Object.values(t.ui), ...Object.values(t.errors)];
    for (const s of all) {
      expect(s.trim()).toBe(s);
      expect(s).not.toBe('');
      expect(s).not.toMatch(NEVER);
      expect(s).not.toMatch(NEVER_EITHER);
    }
    // The claim filter of the site finds nothing but the field for the certificates the visitor names.
    expect(Object.entries(t.ui).filter(([, s]) => hasUnconfirmedClaim(s)).map(([k]) => k).filter((k) => !k.startsWith('certificates'))).toEqual([]);
    expect(t.ui.title.length).toBeLessThanOrEqual(52);
    expect(t.ui.description.length).toBeLessThanOrEqual(160);
    expect(t.ui.privacy.match(/12/g)).toHaveLength(2);
    if (lang !== 'en') expect(all.filter((s) => s.length > 20 && [...Object.values(en.ui), ...Object.values(en.errors)].includes(s))).toEqual([]);
  });
});

describe('POST /api/supplier-enquiry', () => {
  const ADDRESS = 'https://www.micronshub.eu/api/supplier-enquiry';
  const FORWARD = 'https://forward.example.test';
  const SECRET = ['supplier', 'test', 'value'].join('-');
  const IP = '203.0.113.9';
  const GOOD = { language: 'de', company: 'Muster Metall', country: 'DE', contact: 'Ada', email: 'ada@muster.example', processes: ['turning'], extra_contact: '' };
  let up: Upstream;
  let kv: MemoryKV;
  let calls: Array<{ request: Request; call: OpsCall }>;
  let limited: string[];
  let answer: () => Response;
  const env = (extra: Partial<Env> = {}): Env => ({
    SITE_ORIGIN: 'https://www.micronshub.eu', API_FORWARD_ORIGIN: FORWARD, FLAGS: kv.asBinding(), TURNSTILE_SECRET_KEY: SECRET,
    API_RATE_LIMIT_MAIL: { limit: async ({ key }: { key: string }) => { limited.push(key); return { success: true }; } },
    OPS: { handle: async (request: Request, call: OpsCall) => { calls.push({ request, call }); return answer(); } },
    ...extra,
  } as unknown as Env);
  const post = (body: unknown = GOOD, headers: Record<string, string | null> = {}, method = 'POST', url = ADDRESS): Request => {
    const h = new Headers({ Origin: 'https://www.micronshub.eu', 'Sec-Fetch-Site': 'same-origin', 'CF-Connecting-IP': IP, 'X-Turnstile-Token': 'token', 'Content-Type': 'application/json', Cookie: 'a=b' });
    for (const [k, v] of Object.entries(headers)) if (v === null) h.delete(k); else h.set(k, v);
    return new Request(url, { method, headers: h, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
  };
  const send = (request: Request, e = env()): Promise<Response> => worker.fetch(request, e, new TestContext() as unknown as ExecutionContext);
  const code = async (r: Response): Promise<[number, unknown]> => [r.status, ((await r.json()) as { error?: unknown }).error];

  beforeEach(async () => {
    up = await installUpstream();
    up.siteverify.answer = { success: true, action: 'supplier_enquiry', hostname: 'www.micronshub.eu', challenge_ts: new Date().toISOString() };
    kv = flags();
    calls = [];
    limited = [];
    answer = () => new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  });

  it.each<[string, () => MemoryKV]>([['missing', () => new MemoryKV()], ['off', () => flags(false)]])('%s: the same answer as an unknown address', async (_n, make) => {
    kv = make();
    for (const method of ['POST', 'GET', 'OPTIONS']) {
      const [a, b] = [await send(post(GOOD, {}, method)), await send(post(GOOD, {}, method, 'https://www.micronshub.eu/api/no-such-path'))];
      expect([a.status, [...a.headers], await a.text()]).toEqual([b.status, [...b.headers], await b.text()]);
    }
    expect([calls, up.siteverifyCalls, limited]).toEqual([[], [], []]);
  });

  it('passes on the checked fields and a keyed hash of the address, nothing else of the visitor', async () => {
    const r = await send(post({ ...GOOD, company: '=Muster Metall', more: 'x' }));
    expect([r.status, await r.text(), r.headers.get('cache-control')]).toEqual([200, '{"ok":true}', 'no-store']);
    const [{ request, call }] = calls;
    const body = (await request.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ company: 'Muster Metall', email: 'ada@muster.example' });
    expect(Object.keys(body)).not.toContain('more');
    expect(request.headers.get('cookie')).toBeNull();
    expect(call).toMatchObject({ endpoint: 'supplier-enquiry', principal: { class: 'ANON' }, chat: { verified: true, ipKey: await ipKeyOf(SECRET, IP, new Date().toISOString().slice(0, 10), 'supplier-ip') } });
    expect(JSON.stringify(call) + logs.join('')).not.toContain(IP);
    expect(logs.join('')).not.toMatch(/muster/i);
    expect(limited).toEqual([`supplier:${IP}`]);
  });

  it('a filled honeypot gets the answer of a stored enquiry', async () => {
    const good = await send(post());
    const trapped = await send(post({ ...GOOD, extra_contact: 'x' }));
    expect([trapped.status, await trapped.text()]).toEqual([good.status, await good.text()]);
    expect(calls).toHaveLength(1);
  });

  it('refusals', async () => {
    for (const h of <Array<Record<string, string | null>>>[{ Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' }, { Origin: null }, { 'Sec-Fetch-Site': 'same-site' }]) expect(await code(await send(post(GOOD, h)))).toEqual([403, 'forbidden']);
    expect((await send(post(GOOD, {}, 'GET'))).status).toBe(405);
    expect(await code(await send(post(GOOD), env({ API_RATE_LIMIT_MAIL: { limit: async () => ({ success: false }) } } as unknown as Partial<Env>)))).toEqual([429, 'rate_limited']);
    for (const missing of ['API_RATE_LIMIT_MAIL', 'TURNSTILE_SECRET_KEY', 'OPS'] as const) expect(await code(await send(post(GOOD), env({ [missing]: undefined })))).toEqual([503, 'unavailable']);
    const wrong = await send(post({ ...GOOD, email: 'x', processes: [] }));
    expect([wrong.status, await wrong.json()]).toEqual([422, { error: 'invalid', fields: ['email', 'processes'] }]);
    expect((await send(post('{'))).status).toBe(422);
    expect(await code(await send(post({ ...GOOD, message: 'x'.repeat(17_000) })))).toEqual([413, 'payload_too_large']);
    for (const verdict of [{ success: false }, { success: true, action: 'contact', hostname: 'www.micronshub.eu' }]) {
      up.siteverify.answer = { challenge_ts: new Date().toISOString(), ...verdict };
      expect(await code(await send(post()))).toEqual([403, 'turnstile_failed']);
    }
    up.failures.push({ match: /siteverify/, failure: 'network' });
    expect((await send(post())).status).toBe(503);
    expect(calls).toEqual([]);
  });

  it('microns-ops down: 503; already off there: the answer of an unknown address', async () => {
    answer = () => { throw new Error('down'); };
    expect(await code(await send(post()))).toEqual([503, 'unavailable']);
    answer = () => new Response('Not Found', { status: 404 });
    const siteverify = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => (String(url).startsWith(FORWARD) ? new Response('gone', { status: 404 }) : siteverify(url, init)));
    const r = await send(post());
    expect([r.status, await r.text()]).toEqual([404, 'gone']);
  });
});
