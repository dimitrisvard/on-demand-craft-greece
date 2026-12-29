// When a quote request counts for Google Analytics and Google Ads (browser test of 29 Dec 2026, remark 1): at the first stored
// file, or at once when no file was attached; never without a stored file, never twice and never for the team. The whole form
// is used; the upload, the database and Google are fakes, and every value is synthetic.
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, jsonResponse, render, stubFetch, type Mounted } from './helpers';

const fake = vi.hoisted(() => ({
  number: 'RFQ-0', role: undefined as string | undefined, uploads: [] as Array<{ name: string; ok: () => void; fail: () => void }>, insertFails: false,
  events: [] as Array<{ name: string; params: Record<string, unknown> }>, told: [] as unknown[], rows: [] as Array<Record<string, unknown>>,
}));
const t = (_k: string, d?: string, o?: Record<string, unknown>) => (d ?? _k).replace(/\{\{(\w+)\}\}/g, (_m, k) => String(o?.[k] ?? ''));
vi.mock('react-i18next', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-i18next')>()), useTranslation: () => ({ i18n: { language: 'en' }, t }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: fake.role ? { id: 'u1', email: 'a@example.test', role: fake.role } : null }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => p }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc: async () => ({ data: [{ id: 'r1', rfq_number: fake.number }], error: null }),
  from: () => ({ insert: async (row: Record<string, unknown>) => (fake.rows.push(row), { error: fake.insertFails ? { message: 'refused' } : null }) }),
  functions: { invoke: async (name: string, o: { body: unknown }) => { fake.told.push([name, o.body]); throw new Error('no answer'); } },
} }));
vi.mock('@/utils/awsS3Storage', () => ({
  uploadRfqFile: (f: File) => new Promise<string>((ok, no) => { fake.uploads.push({ name: f.name, ok: () => ok(`key/${f.name}`), fail: () => no(new Error('x')) }); }),
}));
vi.mock('@/lib/googleTag', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/googleTag')>()),
  googleEvent: (name: string, params: Record<string, unknown>) => { fake.events.push({ name, params }); },
}));

import MultiStepQuoteForm from '@/components/quote-form/MultiStepQuoteForm';
import { emptyPart, serializeDraft } from '@/components/quote-form/quoteOptions';
import type { FormValues } from '@/components/quote-form/types';
import { resetSiteFlags } from '@/lib/siteFlags';

Element.prototype.scrollIntoView ??= () => undefined;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

let mounted: Mounted | null = null;
let n = 0;
beforeEach(() => {
  resetSiteFlags();
  localStorage.clear();
  Object.assign(fake, { number: `RFQ-${++n}`, role: undefined, uploads: [], insertFails: false, events: [], told: [], rows: [] });
  stubFetch((c) => (c.url === '/api/site-flags' ? jsonResponse(200, { v: 1, flags: {} }) : jsonResponse(404, {})));
});
afterEach(async () => { await mounted?.unmount(); mounted = null; });

const wait = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
const page = () => mounted!.container;
const until = async (done: () => boolean, what: string) => { for (let i = 0; i < 400 && !done(); i++) await wait(25); expect(done(), what).toBe(true); };
const button = (label: string) => [...page().querySelectorAll('button')].find((b) => b.textContent?.includes(label));
const press = async (label: string) => { expect(button(label), label).toBeTruthy(); await act(async () => button(label)!.click()); };
const counted = () => fake.events.filter((e) => e.name !== 'form_submit_error').map((e) => e.name);
const ONCE = ['quote_request', 'form_submit_success', 'conversion'];
const settleUpload = async (i: number, how: 'ok' | 'fail') => { await until(() => fake.uploads.length > i, `upload ${i}`); await act(async () => fake.uploads[i][how]()); await wait(20); };

/** Goes through the three steps with one part that holds these files, and sends the request. */
async function send(files: string[]): Promise<void> {
  const part = { ...emptyPart('Part 1'), process: 'cnc-milling', material: 'aluminum', materialSubtype: 'not-sure' };
  const values = {
    companyName: '', vatId: '', address: { street: '', city: '', zipCode: '', country: 'Greece' }, contact: { firstName: 'Ada', lastName: 'Example', position: '', email: 'ada@example.test', phone: '', mobile: '' },
    delivery: { speed: 'standard', maxDeliveryDate: '', latestOfferDate: '' }, parts: [part], generalNotes: '', internalRequestNumber: '', termsAccepted: false, captchaToken: '',
  } as unknown as FormValues;
  localStorage.setItem('mh_quote_draft_v1', serializeDraft(values, Date.now()));
  mounted = await render(createElement(MemoryRouter, null, createElement(MultiStepQuoteForm)));
  await until(() => !!button('Continue to delivery and contact'), 'step 1');
  if (files.length) {
    const input = [...page().querySelectorAll<HTMLInputElement>('input[type="file"]')].at(-1)!;
    Object.defineProperty(input, 'files', { value: files.map((name) => new File(['%PDF-1.7'], name, { type: 'application/pdf' })), configurable: true });
    await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
    await until(() => files.every((f) => page().textContent!.includes(f)), 'the files are in the form');
  }
  await press('Continue to delivery and contact');
  await until(() => !!button('Continue to check and send'), 'step 2');
  await press('Continue to check and send');
  await until(() => !!button('Send request'), 'step 3');
  await act(async () => page().querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await press('Send request');
}

// Some computers call a DXF 'application/dxf', the type our own old patterns have: such a file would be hidden from everybody.
it('stores a DXF with a type that does not look like one of our own old patterns', async () => {
  const known = File;
  vi.stubGlobal('File', class extends known { constructor(bits: BlobPart[], name: string, o?: FilePropertyBag) { super(bits, name, /\.dxf$/i.test(name) ? { ...o, type: 'application/dxf' } : o); } });
  await send(['plate.DXF', 'plan.pdf']);
  await settleUpload(0, 'ok');
  await settleUpload(1, 'ok');
  await until(() => fake.rows.filter((r) => r.file_name).length === 2, 'two rows');
  vi.unstubAllGlobals();
  expect(fake.rows.filter((r) => r.file_name).map((r) => [r.file_name, r.file_type])).toEqual([['plate.DXF', 'image/vnd.dxf'], ['plan.pdf', 'application/pdf']]);
}, 60_000);

describe('a quote request counts once, when it holds what the visitor wanted to send', () => {
  it('without files: at once, with its number and plain parameters', async () => {
    await send([]);
    await until(() => fake.events.length > 0, 'counted');
    expect(counted()).toEqual(ONCE);
    for (const { params } of fake.events) {
      expect(params).toMatchObject({ transaction_id: fake.number, part_count: 1 });
      expect(Object.values(params).filter((v) => typeof v === 'object')).toEqual([]);
    }
    expect(fake.events[0].params).toMatchObject({ industry: 'general', send_to: 'G-G6T5PMFLRH' });
    expect(fake.events[1].params).toMatchObject({ event_label: 'quote_request_form' });
    expect(fake.events[2].params).toMatchObject({ send_to: expect.stringMatching(/^AW-17760727501\/\w/) });
    expect(fake.events[2].params).not.toHaveProperty('value');
  }, 60_000);

  it('with files: not before the first one is stored, and not again for the next', async () => {
    await send(['a.pdf', 'b.pdf', 'c.pdf']);
    await until(() => fake.uploads.length === 1, 'first upload');
    expect(counted()).toEqual([]);
    await settleUpload(0, 'fail');
    expect(counted()).toEqual([]);
    await settleUpload(1, 'ok');
    expect(counted()).toEqual(ONCE);
    await settleUpload(2, 'ok');
    await press('Try again');
    await settleUpload(3, 'ok');
    expect(counted()).toEqual(ONCE);
    // All files are there: the server has seen it and is told nothing.
    await press('Continue');
    await wait(20);
    expect(fake.told).toEqual([]);
  }, 60_000);

  it('no file stored: nothing, also after "Continue without the failed files"; stored but not written to the request is not stored', async () => {
    fake.insertFails = true;
    await send(['a.pdf', 'b.pdf']);
    await settleUpload(0, 'fail');
    await settleUpload(1, 'ok');
    expect(fake.told).toEqual([]);
    await press('Continue without the failed files');
    await wait(50);
    expect(counted()).toEqual([]);
    // The mails of the request need not wait for them any more (src/lib/uploadsEnded.ts).
    expect(fake.told).toEqual([['rfq-uploads', { rfq_id: 'r1' }]]);
  }, 60_000);

  it('"Try again" for two files that arrive at the same moment counts then, once', async () => {
    await send(['a.pdf', 'b.pdf']);
    await settleUpload(0, 'fail');
    await settleUpload(1, 'fail');
    expect(counted()).toEqual([]);
    const again = [...page().querySelectorAll('button')].filter((b) => b.textContent?.startsWith('Try again'));
    expect(again).toHaveLength(2);
    await act(async () => again.forEach((b) => b.click()));
    await until(() => fake.uploads.length === 4, 'both again');
    await act(async () => { fake.uploads[2].ok(); fake.uploads[3].ok(); });
    await wait(20);
    expect(counted()).toEqual(ONCE);
  }, 60_000);

  it('the team is never counted; a signed-in customer is', async () => {
    fake.role = 'admin';
    await send(['a.pdf']);
    await settleUpload(0, 'ok');
    expect(fake.events).toEqual([]);
    await mounted?.unmount();
    Object.assign(fake, { role: 'customer', uploads: [] });
    await send(['a.pdf']);
    await settleUpload(0, 'ok');
    expect(counted()).toEqual(ONCE);
  }, 60_000);

  it('after a reload the form and the success page count nothing', async () => {
    await send(['a.pdf']);
    await settleUpload(0, 'ok');
    expect(counted()).toEqual(ONCE);
    await mounted?.unmount();
    fake.events = [];
    vi.resetModules(); // a page load starts with empty modules
    const [{ default: Form }, { default: Success }, { HelmetProvider }] = await Promise.all([import('@/components/quote-form/MultiStepQuoteForm'), import('@/pages/QuoteSuccess'), import('react-helmet-async')]);
    for (const Page of [Form, Success]) {
      mounted = await render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [{ pathname: '/', state: { rfqNumber: fake.number, partCount: 1, stored: ['a.pdf'], missing: [] } }] }, createElement(Page as never))));
      await wait(100);
      await mounted.unmount();
    }
    mounted = null;
    expect(fake.events).toEqual([]);
  }, 60_000);
});
