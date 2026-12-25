// The link "Chat on WhatsApp" (roadmap WP 9.1): src/components/WhatsappLink.tsx, src/lib/whatsapp.ts. The number is made up.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { Link, MemoryRouter } from 'react-router-dom';
import { WhatsappLink } from '@/components/WhatsappLink';
import { resetSiteFlags, SITE_FLAGS_URL } from '@/lib/siteFlags';
import { parseWhatsapp, resetWhatsapp } from '@/lib/whatsapp';
import * as tenant from '@/contexts/TenantContext';
import { flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

const mounted: Mounted[] = [];
const show = async (path: string, place: 'header' | 'contact' = 'header') => {
  const m = await render(<MemoryRouter initialEntries={[path]}><WhatsappLink place={place} /></MemoryRouter>);
  mounted.push(m);
  return m.container;
};
const tag = (content: string) => { document.head.insertAdjacentHTML('beforeend', `<meta name="mh-whatsapp" content="${content}">`); };
afterEach(() => {
  for (const m of mounted.splice(0)) m.unmount();
  document.querySelector('meta[name="mh-whatsapp"]')?.remove();
  document.getElementById('seo-content')?.remove();
  resetWhatsapp();
  resetSiteFlags();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
/** The page came from the SEO handler of the Worker. */
const rendered = () => document.body.insertAdjacentHTML('beforeend', '<article id="seo-content"><h1>x</h1></article>');
const flagsAnswer = (flags: unknown) => stubFetch(() => jsonResponse(200, { v: 1, flags }));

it('nothing without the tag or with a broken one, and a page of the Worker without the tag asks for nothing', async () => {
  rendered();
  const { calls } = flagsAnswer({ 'site.whatsapp_link': { number: '+44 1632 960011' } });
  for (const bad of [null, undefined, '', '+441632960011', '441632960011/x', '12']) expect(parseWhatsapp(bad)).toBeNull();
  expect((await show('/en')).innerHTML).toBe('');
  expect((await show('/en/contact', 'contact')).innerHTML).toBe('');
  expect(calls).toEqual([]);
});

it('a visit that began on a page without the number (sign-in, portal) asks once on the first public page', async () => {
  const { calls } = flagsAnswer({ 'site.whatsapp_link': { number: '+44 1632 960011' } });
  const m = await render(<MemoryRouter initialEntries={['/en/login']}><Link to="/en/contact">go</Link><WhatsappLink place="header" /><WhatsappLink place="contact" /></MemoryRouter>);
  mounted.push(m);
  await flush();
  expect([calls.length, m.container.querySelectorAll('a[href*="wa.me"]').length]).toEqual([0, 0]);
  await act(async () => { m.container.querySelector('a')!.click(); });
  await flush();
  expect(calls.map((c) => c.url)).toEqual([SITE_FLAGS_URL]);
  expect([...m.container.querySelectorAll('a[href*="wa.me"]')].map((a) => a.getAttribute('href')!.split('?')[0])).toEqual(Array(2).fill('https://wa.me/441632960011'));
});

it.each([{}, { 'site.whatsapp_link': {} }, { 'site.whatsapp_link': { number: '01632 960011' } }])('asked, but off or without a valid number: nothing (%j)', async (flags) => {
  const { calls } = flagsAnswer(flags);
  const box = await show('/en/contact', 'contact');
  await flush();
  expect([calls.length, box.innerHTML]).toEqual([1, '']);
});

it.each(['header', 'contact'] as const)('%s: a plain link in a new tab that says who runs WhatsApp; nothing is requested', async (place) => {
  tag('441632960011');
  const { calls } = stubFetch(() => jsonResponse(500, {}));
  const box = await show('/en/contact?token=secret#x', place);
  const a = box.querySelector('a')!;
  expect(a.getAttribute('href')).toBe('https://wa.me/441632960011?text=Hello%20Microns%20Hub%2C%20I%20have%20a%20question%20about%20a%20part.');
  expect([a.target, a.rel]).toEqual(['_blank', 'noopener noreferrer']);
  expect(a.getAttribute('aria-label') ?? box.textContent).toMatch(/Chat on WhatsApp.*run by Meta/);
  expect(a.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  expect(box.querySelector('script, iframe, img')).toBeNull();
  expect(calls).toEqual([]);
});

it.each(['/dashboard', '/partner/jobs', '/customer/projects', '/reset-password', '/login', '/en/login', '/partner/rfq/abc', '/'])('not on %s, although the tag is still in the document', async (path) => {
  tag('441632960011');
  expect((await show(path)).innerHTML).toBe('');
});

it("not on a tenant's domain, and nothing is asked there", async () => {
  vi.spyOn(tenant, 'useTenant').mockReturnValue({ tenant: null, loading: false, error: null, isTenantSubdomain: true, isCustomDomain: false, tenantSlug: 'x' });
  const { calls } = flagsAnswer({ 'site.whatsapp_link': { number: '+44 1632 960011' } });
  expect((await show('/en/contact', 'contact')).innerHTML).toBe('');
  expect(calls).toEqual([]);
});

it('the article page itself does not know the link', () => {
  expect(readFileSync('src/pages/BlogPost.tsx', 'utf8')).not.toMatch(/useWhatsappNumber|WhatsappLink/);
});
