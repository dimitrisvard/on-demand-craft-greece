// The link "Chat on WhatsApp" on microns-site (src/whatsapp.ts, roadmap WP 9.1): off = every page as before; on = the head
// tag and the contact page. The number is made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../../middleware/i18n';
import { withWhatsappBlock } from '../../../middleware/renderers/whatsappBlock';
import { localizedPath } from '../../../middleware/slugs';
import { LANGUAGES } from '../../../middleware/types';
import { handleSiteFlags } from '../src/site-flags';
import { readWhatsapp, whatsappHead } from '../src/whatsapp';
import { MemoryKV } from './helpers/kv';
import { firstDiff, runWorker } from './helpers/seo-harness';

const NUMBER = '441632960011';
const TYPED = '+44 1632 960011';
const flagsOf = (record: unknown): MemoryKV => {
  const kv = new MemoryKV();
  kv.store.set('site.whatsapp_link', typeof record === 'string' ? record : JSON.stringify(record));
  return kv;
};
const on = () => flagsOf({ enabled: true, value: { number: TYPED } });
beforeEach(() => { for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });
const headers = (r: { headers: Array<[string, string]> }) => r.headers.filter(([k]) => k !== 'x-seo-ms' && k !== 'server-timing');

describe('pages', () => {
  it.each(['/en/contact', '/de', '/en/materials', '/en/blog'])('%s is the same byte for byte while the switch is off, broken or without a valid number', async (path) => {
    const plain = (await runWorker(path, { flags: new MemoryKV() })).outcome!;
    const failing = on();
    failing.failGet = true;
    for (const flags of [flagsOf({ enabled: false, value: { number: TYPED } }), flagsOf('{'), flagsOf({ enabled: true }), flagsOf({ enabled: true, value: { number: '01632 960011' } }), failing]) {
      const other = (await runWorker(path, { flags })).outcome!;
      expect(firstDiff(other.body, plain.body)).toBeNull();
      expect(headers(other)).toEqual(headers(plain));
    }
    expect(plain.body).not.toMatch(/mh-whatsapp|wa\.me/);
  });

  it('on: another page gets one head tag and nothing else, and no page asks Meta for anything', async () => {
    const plain = (await runWorker('/en/materials', { flags: new MemoryKV() })).outcome!;
    const page = (await runWorker('/en/materials', { flags: on() })).outcome!;
    const tag = whatsappHead(NUMBER);
    expect(page.body.split(tag)).toHaveLength(2);
    expect(firstDiff(page.body.replace(`${tag}  `, ''), plain.body)).toBeNull();
    const contact = (await runWorker('/en/contact', { flags: on() })).outcome!.body;
    expect(contact.match(/wa\.me|whatsapp\.(com|net)|facebook|fbcdn/g)).toEqual(['wa.me']);
  });

  it.each(LANGUAGES)('the contact page in %s has the link with the first line and says who runs WhatsApp', async (lang) => {
    const { body } = (await runWorker(localizedPath(lang, 'contact'), { flags: on() })).outcome!;
    const start = body.indexOf('<section id="direct">');
    const block = body.slice(start, body.indexOf('</section>', start));
    const [, href, attributes] = /<a href="(https:\/\/wa\.me\/[^"]+)"([^>]*)>/.exec(block)!;
    expect(href).toBe(`https://wa.me/${NUMBER}?text=${encodeURIComponent(t(lang, 'mh_wa_text')).replace(/'/g, '&#39;')}`);
    expect(attributes).toBe(' target="_blank" rel="noopener noreferrer"');
    expect(block).toContain('Met');
    for (const [, json] of body.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) expect(json).not.toContain('1632');
  });

  it('a page without "Direct contact" stays as it is', () => expect(withWhatsappBlock('<p>x</p>', 'en', NUMBER)).toBe('<p>x</p>'));

  it('sign-in and portal pages carry no number; /api/site-flags names it while the switch is on, for a visit that began there', async () => {
    for (const path of ['/en/login', '/customer/projects']) expect((await runWorker(path, { flags: on() })).outcome?.body ?? '').not.toContain('mh-whatsapp');
    const flags = async (kv: MemoryKV) => ((await (await handleSiteFlags(new Request('https://www.micronshub.eu/api/site-flags'), { FLAGS: kv.asBinding() })).json()) as { flags: unknown }).flags;
    expect(await flags(on())).toEqual({ 'site.whatsapp_link': { number: TYPED } });
    expect(await flags(flagsOf({ enabled: false, value: { number: TYPED } }))).toEqual({});
  });

  it("not on a tenant's domain", async () => {
    const env = { FLAGS: on().asBinding(), SITE_ORIGIN: 'https://www.micronshub.eu', PREVIEW_HOSTNAMES: '' };
    expect(await readWhatsapp(env, new URL('https://www.micronshub.eu/en'))).toBe(NUMBER);
    expect(await readWhatsapp(env, new URL('https://parts.example.com/en'))).toBeNull();
  });
});
