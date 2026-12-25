// The browser's part of the non-disclosure agreement (roadmap WP 2.5): nothing while the flag is off, the dialog, what
// it sends, a text that changed meanwhile, the success page, and the card on the staff request page.
import { createElement, type ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, flush, jsonResponse, render, stubFetch, typeInto, type Mounted } from './helpers';

const nda = vi.hoisted(() => ({ row: null as unknown }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'de', getLocalizedPath: (p: string) => `/de${p}` }) }));
vi.mock('@/lib/agentDb', () => ({ agentRetry: false, agentQueries: { rfqNda: async () => nda.row } }));
vi.mock('@/utils/agentApi', () => ({ useAgentApi: () => ({ data: { available: true, client: { openFile: vi.fn() } } }) }));

import { resetSiteFlags } from '@/lib/siteFlags';
import NdaBox from '@/components/quote-form/NdaBox';
import { acceptedNda, setAcceptedNda } from '@/components/quote-form/ndaVisit';
import NdaCard from '@/components/rfq/NdaCard';
import QuoteSuccess from '@/pages/QuoteSuccess';

const TEXT = { v: 1, text_version: 'test_v1.en', language: 'en', title: 'Agreement', body: 'First.\n\n# Head\n\n<b>Second</b>', accept_label: 'I accept it.' };
const FLAGS = { 'quote.nda': { confidential_line: false } };
let mounted: Mounted | null = null;
beforeEach(() => { resetSiteFlags(); setAcceptedNda(null); });
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});
const page = async (el: ReactElement, state?: unknown): Promise<HTMLElement> => {
  mounted = await render(createElement(HelmetProvider, null, createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, { initialEntries: [{ pathname: '/', state }] }, el))));
  await flush();
  return mounted.container;
};
const button = (text: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === text) as HTMLButtonElement;
const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); await flush(); };
const field = (name: string) => document.querySelector(`[role="dialog"] input[id$="-${name}"]`) as HTMLInputElement;

/** The box inside the form of the quote page, as there. */
const outerSubmit = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
const accepted = vi.fn();
const box = (prefill = { name: 'Ada Example', company: '', email: '' }) => createElement('form', { onSubmit: outerSubmit as never }, createElement(NdaBox, { prefill, onAccepted: accepted }));
const serve = (flags: Record<string, unknown>, post: () => Response = () => jsonResponse(200, {})) => stubFetch((call) => {
  if (call.url === '/api/site-flags') return jsonResponse(200, { v: 1, flags });
  return call.url.startsWith('/api/nda?') ? jsonResponse(200, TEXT) : post();
});

describe('beside the upload box', () => {
  it('flag off: nothing is rendered or asked', async () => {
    const { calls } = serve({});
    const c = await page(box());
    expect(c.querySelector('form')?.innerHTML).toBe('');
    expect(calls.map((x) => x.url)).toEqual(['/api/site-flags']);
  });

  it('the confidentiality sentence only when it is confirmed', async () => {
    serve(FLAGS);
    expect((await page(box())).textContent).not.toMatch(/as confidential|vertraulich\b/);
    await mounted?.unmount();
    resetSiteFlags();
    serve({ 'quote.nda': { confidential_line: true } });
    expect((await page(box())).querySelectorAll('[data-testid="nda-box"] > p')).toHaveLength(2);
  });

  it('checks the entries, sends one acceptance and keeps it for the visit; the quote request is not sent', async () => {
    let fail = true;
    const { calls } = serve(FLAGS, () => (fail ? jsonResponse(503, { error: 'unavailable' }) : jsonResponse(200, { v: 1, ok: true, id: JSON.parse(calls.at(-1)?.body as string).id, text_version: 'test_v1.en', accepted_at: 'x' })));
    const posts = () => calls.filter((x) => x.url === '/api/nda').map((x) => JSON.parse(x.body as string));
    const c = await page(box());
    await click(c.querySelector('button') as HTMLButtonElement);
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.querySelector('b')).toBeNull();
    expect(dialog.textContent).toContain('<b>Second</b>');
    expect(dialog.querySelector('h4')?.textContent).toBe('Head');
    const submit = dialog.querySelector('button[type="submit"]') as HTMLButtonElement;

    await click(submit);
    expect(posts()).toEqual([]);
    expect(dialog.querySelectorAll('[aria-invalid="true"]')).toHaveLength(3);

    await typeInto(field('company'), 'Muster GmbH');
    await typeInto(field('email'), 'Ada@Customer.test');
    await click(field('tick'));
    await click(submit);
    expect(dialog.querySelector('[role="alert"]')).not.toBeNull();
    fail = false;
    await click(submit);
    const [a, b] = posts();
    expect(a).toEqual({ id: b.id, name: 'Ada Example', company: 'Muster GmbH', email: 'ada@customer.test', text_version: 'test_v1.en', accepted: true });
    expect(b).toEqual(a);
    expect(acceptedNda()).toEqual({ id: a.id, version: 'test_v1.en', email: 'ada@customer.test' });
    expect(accepted).toHaveBeenCalledWith({ name: 'Ada Example', company: 'Muster GmbH', email: 'ada@customer.test' });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(c.querySelector('[role="status"]')?.textContent).toContain('Agreement accepted');
    expect(outerSubmit).not.toHaveBeenCalled();
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
  });

  it('closing the dialog after a lost answer keeps the id: the same entries are the same acceptance', async () => {
    const { calls } = serve(FLAGS, () => jsonResponse(503, { error: 'unavailable' }));
    const c = await page(box({ name: 'Ada', company: 'Muster', email: 'ada@customer.test' }));
    const attempt = async (company?: string) => {
      await click(c.querySelector('button') as HTMLButtonElement);
      if (company) await typeInto(field('company'), company);
      await click(field('tick'));
      await click(document.querySelector('[role="dialog"] button[type="submit"]') as HTMLButtonElement);
      await click(button('Close') ?? document.querySelector('[role="dialog"] > button') as HTMLButtonElement);
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      return JSON.parse(calls.filter((x) => x.url === '/api/nda').at(-1)?.body as string).id as string;
    };
    const first = await attempt();
    expect(await attempt()).toBe(first);
    expect(await attempt('Other')).not.toBe(first);
    expect(await attempt()).toBe(first);
  });

  it('a text that changed is loaded again and has to be ticked again', async () => {
    const { calls } = serve(FLAGS, () => jsonResponse(409, { error: 'changed' }));
    const c = await page(box({ name: 'Ada', company: 'Muster', email: 'ada@customer.test' }));
    await click(c.querySelector('button') as HTMLButtonElement);
    await click(field('tick'));
    await click(document.querySelector('[role="dialog"] button[type="submit"]') as HTMLButtonElement);
    expect(calls.filter((x) => x.url.startsWith('/api/nda?'))).toHaveLength(2);
    expect(field('tick').checked).toBe(false);
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(acceptedNda()).toBeNull();
  });
});

describe('afterwards', () => {
  it('the success page names the agreement only with the flag on and an accepted one', async () => {
    for (const [flags, state, shown] of [[FLAGS, { ndaVersion: 'test_v1.en' }, true], [FLAGS, {}, false], [{}, { ndaVersion: 'test_v1.en' }, false]] as const) {
      resetSiteFlags();
      serve(flags);
      const c = await page(createElement(QuoteSuccess), { rfqNumber: 'RFQ-1', ...state });
      expect(c.querySelector('[data-testid="nda-success"]') !== null).toBe(shown);
      await mounted?.unmount();
      mounted = null;
    }
  });

  it('the staff card shows who accepted what and warns when the address differs', async () => {
    expect((await page(createElement(NdaCard, { rfqId: 'r1' }))).textContent).toBe('');
    await mounted?.unmount();
    nda.row = { id: 'a1', text_version: 'test_v1.en', name: 'Ada <i>', company: 'Muster', email: 'ada@customer.test', accepted_at: '2026-12-24T10:00:00+00:00', pdf_key: 'nda/a1.pdf', visitor_mail: 'sent', owner_mail: 'failed' };
    const c = await page(createElement(NdaCard, { rfqId: 'r2', contactEmail: 'bob@customer.test' }));
    for (const s of ['Ada <i>', 'Muster', 'test_v1.en', '2026-12-24 10:00 UTC', 'could not be sent', 'another e-mail address']) expect(c.textContent).toContain(s);
    expect(button('Open the PDF')).toBeTruthy();
    await mounted?.unmount();
    expect((await page(createElement(NdaCard, { rfqId: 'r3', contactEmail: 'Ada@Customer.test' }))).textContent).not.toContain('another e-mail address');
  });
});
