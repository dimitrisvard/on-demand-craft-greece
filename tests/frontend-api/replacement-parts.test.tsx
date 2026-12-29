// "Part no longer available?" in React (roadmap WP 10.7): the 404 page while off, what must be answered before anything is
// sent, the request with only photos and an e-mail address, a refusal that keeps the entries, the menu link, and the marks
// on the staff pages.
import { createElement } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, jsonResponse, render, stubFetch, typeInto, type Mounted } from './helpers';

const upload = vi.hoisted(() => ({ calls: [] as Array<{ name: string; prefix: string }>, fail: false }));
const staff = vi.hoisted(() => ({ row: null as unknown }));
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ i18n: { language: 'en' }, t: (_k: string, d?: string) => d ?? _k }),
}));
vi.mock('@/pages/NotFound', () => ({ default: () => createElement('p', { id: 'nf' }, 'not found') }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => `/en${p}`, getEnglishPath: (p: string) => p }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/utils/awsS3Storage', () => ({ uploadRfqFile: async (f: File, prefix: string) => { upload.calls.push({ name: f.name, prefix }); if (upload.fail) throw new Error('x'); return `${prefix}/${f.name}`; } }));
vi.mock('@/lib/agentDb', () => ({ agentRetry: false, agentQueries: { rfqReplacement: async () => { if (staff.row instanceof Error) throw staff.row; return staff.row; } } }));

import ReplacementBadges from '@/components/rfq/ReplacementBadges';
import ReplacementCard from '@/components/rfq/ReplacementCard';
import TranslatedRouteMatcher from '@/components/TranslatedRouteMatcher';
import { supabase } from '@/integrations/supabase/client';
import { resetSiteFlags } from '@/lib/siteFlags';
import { toolLinks } from '@/lib/tools';
import { replacementText } from '../../middleware/replacement-parts/i18n';
import { replacementPath } from '../../middleware/replacement-parts/slugs';
import { hasReplacementPart, keepSource } from '../../workers/shared/src/business/replacement-part';
import { sample } from '../../workers/shared/test/helpers/pictures';

const { ui, errors } = replacementText('en');
let mounted: Mounted | null = null;
let rpc: Array<Record<string, any>>;
let rows: unknown[];
let refusal: { code: string } | null;

beforeEach(() => {
  resetSiteFlags();
  Object.assign(upload, { calls: [], fail: false });
  staff.row = null;
  rpc = [];
  rows = [];
  refusal = null;
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined }));
  const client = supabase as unknown as Record<string, unknown>;
  client.rpc = async (_name: string, args: { p_payload: Record<string, any> }) => { rpc.push(args.p_payload); return refusal ? { data: null, error: refusal } : { data: [{ id: 'r1', rfq_number: 'RFQ-1' }], error: null }; };
  client.from = () => ({ insert: async (row: unknown) => { rows.push(row); return { error: null }; } });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  document.querySelectorAll('meta[name^="mh-"]').forEach((m) => m.remove());
  vi.unstubAllGlobals();
});
const settle = async () => { for (let i = 0; i < 800 && (i < 10 || document.querySelector('main[aria-busy]')); i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); }); };
async function open(on = true, path = '/en/replacement-parts'): Promise<HTMLElement> {
  stubFetch((call) => jsonResponse(200, call.url === '/api/site-flags' ? { v: 1, flags: on ? { 'site.replacement_parts': {} } : {} } : {}));
  const Where = () => { const l = useLocation(); return createElement('pre', { id: 'next' }, JSON.stringify([l.pathname, l.state])); };
  mounted = await render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [path] }, createElement(Routes, null,
    createElement(Route, { path: '/:lang/:slug', element: createElement(TranslatedRouteMatcher) }), createElement(Route, { path: '*', element: createElement(Where) })))));
  await settle();
  return mounted.container;
}
const photo = (name = 'image.jpg') => new File([sample('jpeg') as BlobPart], name, { type: 'image/jpeg' });
async function choose(c: HTMLElement, files: File[], which = 'rp-files') {
  const input = c.querySelector(`[data-testid="${which}"]`) as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
  await settle();
}
const click = async (el: Element | null | undefined) => { await act(async () => { (el as HTMLElement).click(); }); await settle(); };
const type = async (c: HTMLElement, id: string, value: string) => act(async () => typeInto(c.querySelector(`#${id}`) as HTMLInputElement, value));
const submit = (c: HTMLElement) => click(c.querySelector('button[type="submit"]'));
const fill = async (c: HTMLElement, safety = 'yes') => {
  await choose(c, [photo()]);
  await click(c.querySelector(`#rp-safety-${safety}`));
  await click(c.querySelector('#rp-rights'));
  await type(c, 'rp-email', 'ada@example.test');
};

it('off: the 404 page', async () => {
  expect((await open(false)).querySelector('#nf')).not.toBeNull();
});

it('the page in another language opens at its own slug', async () => {
  expect((await open(true, replacementPath('de'))).querySelector('h1')?.textContent).toBe(replacementText('de').ui.h1);
});

it('nothing is preset, and nothing is sent before photo, safety question, confirmation and address are there', async () => {
  const c = await open();
  expect([...c.querySelectorAll<HTMLInputElement>('input[type=radio], input[type=checkbox]')].some((i) => i.checked)).toBe(false);
  await submit(c);
  for (const e of [errors.photos, errors.safety, errors.rights, errors.email]) expect(c.textContent).toContain(e);
  expect(document.activeElement?.id).toBe('rp-choose');
  await fill(c, 'unsure');
  expect(c.textContent).toContain(ui.safetyMarked);
  expect(c.textContent).not.toContain(errors.safety);
  expect(rpc).toEqual([]);
});

it('only photos and an e-mail address: the request, then the photos in its folder, then the confirmation page', async () => {
  const c = await open();
  await fill(c);
  // A phone names every new photo the same.
  await choose(c, [photo()], 'rp-camera');
  await submit(c);
  expect(rpc).toHaveLength(1);
  expect(rpc[0]).toMatchObject({ contact_email: 'ada@example.test', language: 'en', replacement: { safety: 'yes', rights: true, machine: '', note: '', quantity: 1, urgency: null, can_post: null, files: ['image.jpg', 'image-2.jpg'] } });
  expect(upload.calls).toEqual([{ name: 'image.jpg', prefix: 'RFQ-1/replacement-part' }, { name: 'image-2.jpg', prefix: 'RFQ-1/replacement-part' }]);
  expect(rows).toMatchObject([{ rfq_id: 'r1', part_id: rpc[0].replacement.part_id, file_name: 'image.jpg' }, { file_name: 'image-2.jpg' }]);
  await click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Continue'));
  expect(JSON.parse(c.querySelector('#next')!.textContent!)).toMatchObject(['/en/quote/success', { rfqNumber: 'RFQ-1', stored: ['image.jpg', 'image-2.jpg'], missing: [] }]);
});

it('goes on without a photo that failed: the server is told, so the mails do not wait for it', async () => {
  const told: unknown[] = [];
  Object.defineProperty(supabase, 'functions', { configurable: true, value: { invoke: async (name: string, o: { body: unknown }) => { told.push([name, o.body]); } } });
  const c = await open();
  await fill(c);
  upload.fail = true;
  await submit(c);
  expect(told).toEqual([]);
  await click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Continue without the failed files'));
  expect(JSON.parse(c.querySelector('#next')!.textContent!)[1]).toMatchObject({ stored: [], missing: ['image.jpg'] });
  expect(told).toEqual([['rfq-uploads', { rfq_id: 'r1' }]]);
  delete (supabase as unknown as Record<string, unknown>).functions;
});

it('camera on phones, a page named like a photo is refused, a photo can be taken out', async () => {
  const c = await open();
  expect(c.querySelector('[data-testid="rp-camera"]')?.getAttribute('capture')).toBe('environment');
  await choose(c, [photo('a.jpg'), new File(['<html>'], 'b$&.jpg'), new File(['x'], 'c.svg')]);
  expect(c.textContent).toContain(errors.file_type.replace('{name}', () => 'b$&.jpg'));
  expect(c.textContent).toContain(errors.file_type.replace('{name}', 'c.svg'));
  await click(c.querySelector('button[aria-label="Remove a.jpg"]'));
  await submit(c);
  expect(c.textContent).toContain(errors.photos);
});

it('a refused request says why and keeps the entries', async () => {
  const c = await open();
  await fill(c, 'no');
  for (const [code, key] of [['PGRST429', 'rate_limited'], ['PT503', 'security'], ['P0001', 'failed']] as const) {
    refusal = { code };
    await submit(c);
    expect(c.querySelector('[role="alert"]')?.textContent).toBe(errors[key]);
  }
  expect((c.querySelector('#rp-email') as HTMLInputElement).value).toBe('ada@example.test');
  expect(upload.calls).toEqual([]);
});

it('counts as a request for Google when the first photo is stored, once, and not before', async () => {
  localStorage.setItem('cookie_consent_choice', 'accepted');
  const events = () => ((window.dataLayer ?? []) as ArrayLike<unknown>[]).filter((e) => e[0] === 'event').map((e) => [e[1], (e[2] as Record<string, unknown>).event_label]);
  // A number of its own: a request counts once per number.
  (supabase as unknown as Record<string, unknown>).rpc = async () => ({ data: [{ id: 'r9', rfq_number: 'RFQ-9' }], error: null });
  const c = await open();
  await fill(c);
  upload.fail = true;
  await submit(c);
  expect([upload.calls.length, events()]).toEqual([1, []]);
  upload.fail = false;
  await click([...c.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Try again')));
  expect(events()).toEqual([['quote_request', undefined], ['form_submit_success', 'replacement_part_form'], ['conversion', undefined]]);
  localStorage.clear();
  delete window.dataLayer;
  delete window.gtag;
});

it('the menu link follows the sign in the page', () => {
  expect(toolLinks('de')).toEqual([]);
  document.head.insertAdjacentHTML('beforeend', '<meta name="mh-replacement-parts" content="on">');
  expect(toolLinks('de')).toMatchObject([{ path: '/ersatzteile-fertigen', key: 'mh_nav_replacement_parts' }]);
});

describe('staff pages', () => {
  const show = async (el: ReturnType<typeof createElement>) => {
    mounted = await render(createElement(QueryClientProvider, { client: new QueryClient() }, el));
    await settle();
    return mounted.container.textContent ?? '';
  };
  const parts = [{ original_values: { source: 'replacement_part' } }];
  it('the card: urgent, the safety answer, the person\'s check, no copying', async () => {
    staff.row = { safety: 'unsure', urgency: 'stopped', can_post: true };
    const text = await show(createElement(ReplacementCard, { rfqId: 'r1', parts }));
    for (const s of ['Urgent: replacement part', 'Needs a drawing and a person\'s check', 'Not sure', 'The machine stands still', 'Never copy brand marks']) expect(text).toContain(s);
  });
  it('"no" has no mark for a check; an ordinary request has no card; a failed read says so', async () => {
    staff.row = { safety: 'no', urgency: null, can_post: null };
    expect(await show(createElement(ReplacementCard, { rfqId: 'r1', parts }))).not.toContain('Needs a drawing');
    await mounted!.unmount();
    staff.row = null;
    expect(await show(createElement(ReplacementCard, { rfqId: 'r2', parts: [{}] }))).toBe('');
    await mounted!.unmount();
    staff.row = new Error('down');
    expect(await show(createElement(ReplacementCard, { rfqId: 'r3', parts }))).toContain('could not be read');
  });
  it('a copy of the request without an answer: the mark for a check and a warning, never silence', async () => {
    staff.row = null;
    const text = await show(createElement(ReplacementCard, { rfqId: 'r4', parts }));
    for (const s of ['Needs a drawing and a person\'s check', 'no answer to the safety question']) expect(text).toContain(s);
    await mounted!.unmount();
    expect(await show(createElement(ReplacementBadges, { parts }))).toContain('Needs a drawing and a person\'s check');
  });
  it('an edit in the portal keeps the mark of the part, and adds it to no other', () => {
    expect(keepSource(parts[0], { process: 'cnc' })).toEqual({ process: 'cnc', source: 'replacement_part' });
    expect(keepSource({ original_values: { process: 'x' } }, { process: 'cnc' })).toEqual({ process: 'cnc' });
    expect([JSON.stringify(parts), 'broken replacement_part', 'null', '[{}]', null].map(hasReplacementPart)).toEqual([true, true, false, false, false]);
  });
  it('the list', async () => {
    expect(await show(createElement(ReplacementBadges, { safety: 'yes', parts }))).toBe('Urgent: replacement partNeeds a drawing and a person\'s check');
    await mounted!.unmount();
    expect(await show(createElement(ReplacementBadges, { parts: [{}] }))).toBe('');
  });
});
