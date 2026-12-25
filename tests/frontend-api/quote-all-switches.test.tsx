// The whole quote form with every switch that adds something to it (roadmap WP 2.1, 2.5, 2.6, 4.5, 7.6, 9.4, 10.1 and 10.6): together
// each thing stands in its place once and arrives in one request; with all of them off nothing of it is there or sent.
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, jsonResponse, render, stubFetch } from './helpers';

const sent = vi.hoisted(() => ({ payload: null as Record<string, unknown> | null }));
const t = (_k: string, d?: string) => d ?? _k;
vi.mock('react-i18next', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-i18next')>()), useTranslation: () => ({ i18n: { language: 'en' }, t }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => p }) }));
// The request is refused after it was read: this test is about what is sent.
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: async (_name: string, a: { p_payload: Record<string, unknown> }) => { sent.payload = a.p_payload; return { data: null, error: { code: 'PT503' } }; } } }));

import MultiStepQuoteForm from '@/components/quote-form/MultiStepQuoteForm';
import { dropAddin } from '@/components/quote-form/addinVisit';
import { dropCheckedDrawing, setCheckedDrawing } from '@/components/quote-form/drawingVisit';
import { setAcceptedNda } from '@/components/quote-form/ndaVisit';
import { serializeDraft } from '@/components/quote-form/quoteOptions';
import type { FormValues } from '@/components/quote-form/types';
import { resetSiteFlags } from '@/lib/siteFlags';
import { encodeFiles, FILES_HEADER } from '../../workers/shared/src/business/addin-handover';

const ON = { 'quote.no_account': { marketing_box: true }, 'quote.nda': { confidential_line: false }, 'quote.sketch_upload': {}, 'quote.target_price': {}, 'quote.quality_docs': { documents: ['dimensional_report', 'material_certificate'] } };
const NDA_ID = 'e6000000-0000-4000-8000-000000000001';
const TOKEN = 'T'.repeat(43);
const PAIR = `${'A'.repeat(43)}.${'K'.repeat(43)}`;
// jsdom has none; the form scrolls to a field with an error.
Element.prototype.scrollIntoView ??= () => undefined;
// The small picture of a STEP file asks for it; without a size it draws nothing.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
const wait = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };

const choose = async (el: HTMLSelectElement) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, [...el.options].map((o) => o.value).find((v) => v !== '')!);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await wait(20);
};

/** Fills the form through its three steps; answers the text of each step. */
async function walk(on: boolean): Promise<string[]> {
  resetSiteFlags();
  localStorage.clear();
  sent.payload = null;
  stubFetch((c) => (c.url === '/api/site-flags' ? jsonResponse(200, { v: 1, flags: on ? ON : {} }) : c.url === '/api/addin-handover/open' ? new Response('STEP', { status: 200, headers: { [FILES_HEADER]: encodeFiles([{ name: 'fusion.step', size: 4 }]) } }) : c.url === '/api/tools' ? jsonResponse(200, { v: 1, live: on ? ['sheet-weight'] : [], rates: [] }) : jsonResponse(404, {})));
  const draft = {
    companyName: 'Example', vatId: '', address: { street: '', city: '', zipCode: '', country: 'DE' }, contact: { firstName: 'Ada', lastName: 'Example', position: '', email: 'ada@example.test', phone: '1', mobile: '' },
    delivery: { speed: 'standard', maxDeliveryDate: '', latestOfferDate: '' }, parts: [], generalNotes: 'x', qualityDocs: ['dimensional_report'], targetPrice: '1,250', targetBasis: 'total',
  } as unknown as FormValues;
  localStorage.setItem('mh_quote_draft_v1', serializeDraft(draft, Date.now()));
  setAcceptedNda(on ? ({ id: NDA_ID } as never) : null);
  setCheckedDrawing({ file: new File(['%PDF-1.7'], 'checked.pdf', { type: 'application/pdf' }), check: on ? { token: TOKEN, prefill: { material: null, quantity: 12, thickness_mm: null, tolerance: null }, comment: 'Threads: M8' } : null });
  window.history.replaceState(on ? { mhAddin: PAIR } : null, '', on ? '/en/quote?calc=sheet-weight&material=structural-steel-s235-s355&length_mm=1000&width_mm=500&thickness_mm=2.5&quantity_pcs=3' : '/en/quote');
  const m = await render(createElement(MemoryRouter, null, createElement(MultiStepQuoteForm)));
  const text = () => m.container.textContent ?? '';
  const until = async (done: () => boolean) => { for (let i = 0; i < 600 && !done(); i++) await wait(50); expect(done()).toBe(true); };
  const press = async (label: string) => { const b = [...m.container.querySelectorAll('button')].find((x) => x.textContent?.includes(label)); expect(b, label).toBeTruthy(); await act(async () => b!.click()); };
  await until(() => text().includes('checked.pdf') && (!on || (text().includes('fusion.step') && !window.location.search.includes('calc'))));
  const steps = [text()];
  // The parts of the drawing and of the add-in have no process and material yet; the grade appears with the material.
  for (let i = 0; i < 4 && !text().includes('Anything else we should know?'); i++) {
    for (const field of ['process', 'material', 'materialSubtype']) {
      for (const el of m.container.querySelectorAll<HTMLSelectElement>(`select[name$=".${field}"]`)) if (el.value === '') await choose(el);
    }
    await press('Continue to delivery and contact');
    await wait(100);
  }
  await until(() => text().includes('Anything else we should know?'));
  steps.push(text());
  await press('Continue to check and send');
  await until(() => m.container.querySelector('input[type="checkbox"]') !== null);
  steps.push(text());
  await act(async () => m.container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click());
  await press('Send request');
  await until(() => sent.payload !== null);
  await m.unmount();
  dropCheckedDrawing();
  dropAddin();
  return steps;
}

it('all on: the documents stand once, before the notes, and one request carries the agreement, the drawing, the files of the add-in, all three parts and the documents', async () => {
  const [, contact, review] = await walk(true);
  expect(contact.split('Quality documents')).toHaveLength(2);
  expect(contact.indexOf('Quality documents')).toBeLessThan(contact.indexOf('Anything else we should know?'));
  expect(contact.split('Do you have a target price?')).toHaveLength(2);
  expect(review).toContain('€1,250.00, for the whole request');
  expect(review).toContain('Dimensional report with photos');
  expect(review).not.toContain('Material document from the material supplier');
  expect(sent.payload).toMatchObject({ nda_acceptance: NDA_ID, drawing_check: TOKEN, addin_handover: PAIR, quality_docs: ['dimensional_report'], target_price: { amount: 1250, basis: 'total' } });
  expect((sent.payload!.parts as Array<{ quantity: number }>).map((p) => p.quantity).sort((a, b) => a - b)).toEqual([1, 3, 12]);
}, 60_000);

it('all off: nothing of it is shown or sent, also with an old draft that has a document and a target price', async () => {
  const steps = await walk(false);
  expect(steps.join(' ')).not.toMatch(/Quality documents|target price|1,250|Dimensional report|non-disclosure/i);
  for (const key of ['nda_acceptance', 'drawing_check', 'addin_handover', 'quality_docs', 'target_price', 'marketing_opt_in']) expect(sent.payload).not.toHaveProperty(key);
  expect(sent.payload!.parts).toHaveLength(1);
}, 60_000);
