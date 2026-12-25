// The link "Chat on WhatsApp" (roadmap WP 9.1): src/components/WhatsappLink.tsx, src/lib/whatsapp.ts. The number is made up.
import { readFileSync } from 'node:fs';
import { MemoryRouter } from 'react-router-dom';
import { WhatsappLink } from '@/components/WhatsappLink';
import { parseWhatsapp, resetWhatsapp } from '@/lib/whatsapp';
import { jsonResponse, render, stubFetch, type Mounted } from './helpers';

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
  resetWhatsapp();
});

it('nothing without the tag or with a broken one', async () => {
  for (const bad of [null, undefined, '', '+441632960011', '441632960011/x', '12']) expect(parseWhatsapp(bad)).toBeNull();
  expect((await show('/en')).innerHTML).toBe('');
  expect((await show('/en/contact', 'contact')).innerHTML).toBe('');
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

it('the article page itself does not know the link', () => {
  expect(readFileSync('src/pages/BlogPost.tsx', 'utf8')).not.toMatch(/whatsappOfPage|WhatsappLink/);
});
