// Purchase order and VAT check in the browser (roadmap WP 8.2): the acceptance step of the portal, the staff card and the
// lines of the order PDF. The browser never decides the terms: it sends what the customer was shown. Every value is synthetic.
import { createElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast } from 'sonner';
import { portalErrorText } from '@/components/customer-portal/portalQuote';
import PurchaseCard from '@/components/shared/PurchaseCard';
import { resetSiteFlags } from '@/lib/siteFlags';
import QuoteDetailPage from '@/pages/customer/QuoteDetailPage';
import { purchasePdfLines } from '@/utils/purchasePdf';
import type { StaffPurchase } from '../../workers/shared/src/business/purchase-terms';
import { act, flush, jsonResponse, render, stubFetch, typeInto, type Mounted } from './helpers';

const db = vi.hoisted(() => ({ rfq: null as unknown, calls: [] as Array<[string, Record<string, unknown>]>, error: null as unknown }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    supabaseKey: 'public-key',
    auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
    from: (table: string) => ({ select: () => ({ eq: () => (table === 'rfqs' ? { single: async () => ({ data: db.rfq, error: null }), maybeSingle: async () => ({ data: db.rfq, error: null }) } : Promise.resolve({ data: [], error: null })) }) }),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.calls.push([fn, args]);
      if (fn !== 'quote_accept') return { data: [], error: null };
      return db.error ? { data: null, error: db.error } : { data: [{ order_id: 'o1', po_number: 'PO-1', created: true }], error: null };
    },
  },
}));

const ID = 'e2000000-0000-4000-8000-000000000001';
const FN = '/functions/v1/purchase-terms';
let mounted: Mounted | null = null;
let hits: ReturnType<typeof stubFetch>['calls'];
const answers = { vat: 'ok' as string | null, po: null as unknown, file: 200, staff: null as StaffPurchase | null };

function serve(on: Record<string, unknown>) {
  resetSiteFlags();
  hits = stubFetch((c) => {
    if (c.url === '/api/site-flags') return jsonResponse(200, { v: 1, flags: on });
    if (c.url.startsWith(`${FN}/file`)) return c.method === 'POST' ? jsonResponse(answers.file, { id: 'f1', name: 'po-1.pdf' }) : new Response('x');
    if (c.url.startsWith(FN) && c.method === 'POST') {
      if (answers.staff) return jsonResponse(200, answers.staff);
      if (answers.vat === null) throw new TypeError('offline');
      return jsonResponse(200, { state: answers.vat });
    }
    if (c.url.startsWith(FN)) return answers.staff ? jsonResponse(200, answers.staff) : jsonResponse(200, { po: answers.po });
    return jsonResponse(404, {});
  }).calls;
}
async function show(node: React.ReactElement) {
  mounted = await render(createElement(MemoryRouter, { initialEntries: [`/customer/quotes/${ID}`] }, createElement(QueryClientProvider, { client: new QueryClient() }, node)));
  await flush(20);
}
const portal = () => show(createElement(Routes, null, createElement(Route, { path: '/customer/quotes/:id', element: createElement(QuoteDetailPage) })));
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
  await flush(20);
};
const button = (text: string) => Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)!;
const box = () => document.body.querySelector<HTMLInputElement>('input[type=checkbox]');
const accepts = () => db.calls.filter(([fn]) => fn === 'quote_accept').map(([, args]) => args);
const accept = () => click(button('Accept quote and order'));
const ours = () => hits.filter((c) => c.url.startsWith(FN));

beforeEach(() => {
  db.rfq = { id: ID, rfq_number: 'RFQ-1', status: 'sent', customer_id: 'c1', created_at: '2026-10-01T00:00:00Z', parts_details: [{ product_name: 'Bracket', quantity: 5, unit_price: 10, total_price: 50 }] };
  db.calls = [];
  db.error = null;
  Object.assign(answers, { vat: 'ok', po: null, file: 200, staff: null });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

describe('accepting in the portal', () => {
  it('flags off: nothing is asked, nothing is shown, and the call is the one of before', async () => {
    serve({});
    answers.po = { payment_days: 30 };
    await portal();
    const before = mounted!.container.innerHTML;
    expect([box(), before.includes('VIES')]).toEqual([null, false]);
    await accept();
    expect(ours()).toEqual([]);
    expect(accepts()).toEqual([{ p_rfq_id: ID }]);
  });

  it('a number that is not in the register: one kind message, and the second click goes on', async () => {
    serve({ 'portal.vat_check': {} });
    answers.vat = 'check';
    await portal();
    await accept();
    expect(accepts()).toEqual([]);
    const alert = document.body.querySelector('[role=alert]')!;
    expect(alert.textContent).toContain('Please check it. If it is correct, accept again');
    expect(document.activeElement).toBe(alert);
    await accept();
    expect(accepts()).toEqual([{ p_rfq_id: ID }]);
  });

  it('right, not checkable or no answer at all: no word about it', async () => {
    for (const vat of ['ok', 'skip', null]) {
      serve({ 'portal.vat_check': {} });
      answers.vat = vat;
      db.calls = [];
      await portal();
      await accept();
      expect([accepts().length, JSON.parse(ours()[0].body!)]).toEqual([1, { action: 'check_vat', rfq_id: ID }]);
      expect(document.body.textContent).not.toContain('VIES');
      await mounted!.unmount();
      mounted = null;
    }
  });

  it('the option only for a customer the server names; unticked it sends no terms', async () => {
    serve({ 'portal.po_terms': {} });
    await portal();
    expect(box()).toBeNull();
    await mounted!.unmount();
    answers.po = { payment_days: 30 };
    serve({ 'portal.po_terms': {} });
    await portal();
    expect(box()).not.toBeNull();
    await accept();
    expect(accepts()).toEqual([{ p_rfq_id: ID }]);
  });

  it('number, term as shown, and the file', async () => {
    serve({ 'portal.po_terms': {} });
    answers.po = { payment_days: 30 };
    await portal();
    await click(box()!);
    await accept();
    const number = document.getElementById('accept-po-number') as HTMLInputElement;
    expect([accepts().length, number.getAttribute('aria-invalid'), document.activeElement === number, number.maxLength]).toEqual([0, 'true', true, 40]);
    await typeInto(number, '<b>1</b>');
    await accept();
    expect(accepts()).toEqual([]);
    await typeInto(number, ' 4500/A-7 ');
    const file = document.getElementById('accept-po-file') as HTMLInputElement;
    const pick = async (f: File) => {
      Object.defineProperty(file, 'files', { value: [f], configurable: true });
      await act(async () => { file.dispatchEvent(new Event('change', { bubbles: true })); });
      await flush(20);
    };
    answers.file = 415;
    await pick(new File(['x'], 'po.exe'));
    expect(document.body.textContent).toContain('This file could not be stored.');
    answers.file = 200;
    await pick(new File(['%PDF-1.4'], 'po-1.pdf'));
    expect(document.body.textContent).toContain('po-1.pdf');
    await accept();
    expect(accepts()).toEqual([{ p_rfq_id: ID, p_terms: { po_number: '4500/A-7', payment_days: 30, file_id: 'f1' } }]);
  });

  it('every refusal of the server has its own sentence', () => {
    const t = (_k: string, fallback: string) => fallback;
    const said = ['Payment by purchase order is not available for this account.', 'Please enter a valid purchase order number.', 'The purchase order file is no longer there. Please upload it again.', 'The payment term has changed. Please check it again.', 'This quote is already accepted with other payment terms.']
      .map((message) => portalErrorText(new Error(message), t as never));
    expect(new Set(said).size).toBe(5);
    expect(said[0]).toContain('no longer available');
    expect(said[3]).toContain('have changed');
  });
});

describe('for staff', () => {
  const state = (o: Partial<StaffPurchase> = {}): StaffPurchase => ({
    vat_check: true, po_terms: true, order_id: 'o1',
    vat: { state: 'invalid', given: 'DE1<b>', number: 'DE123456789', country: 'DE', checked_at: '2026-10-01T10:00:00Z', consultation_number: null, attempts: 1, reviewed_at: null, register: null },
    terms: { po_number: '4500<img src=x>', payment_days: 30, accepted_at: '2026-10-01T10:00:00Z', file: { id: 'f1', name: 'po-1.pdf' } },
    customer: { id: 'c1', allowed: false, changed_at: null, orders: 2 }, ...o,
  });

  it('result, purchase order as text, and what can be done', async () => {
    answers.staff = state();
    serve({});
    await show(createElement(PurchaseCard, { orderId: 'o1' }));
    const c = mounted!.container;
    expect(c.textContent).toContain('Not valid in the EU register (VIES)');
    expect(c.textContent).toContain('4500<img src=x>');
    expect(c.querySelector('img,b')).toBeNull();
    expect(box()).toBeNull(); // the switch is on the request page
    answers.staff = state({ vat: { ...state().vat!, reviewed_at: '2026-10-02T10:00:00Z' } });
    await click(button('I have looked at it'));
    expect(JSON.parse(ours().at(-1)!.body!)).toEqual({ action: 'reviewed', order_id: 'o1' });
    expect(button('I have looked at it')).toBeUndefined();
  });

  it('a register that is silent: marked after the first question, and "Check again" says so', async () => {
    const pending = (attempts: number) => state({ vat: { ...state().vat!, state: 'pending', checked_at: null, attempts } });
    answers.staff = pending(0);
    serve({});
    await show(createElement(PurchaseCard, { orderId: 'o1' }));
    expect(mounted!.container.textContent).not.toContain('before the invoice');
    answers.staff = { ...pending(1), no_answer: true };
    const [info, success] = [vi.spyOn(toast, 'info'), vi.spyOn(toast, 'success')];
    await click(button('Check again'));
    expect([info.mock.calls.length, success.mock.calls.length]).toEqual([1, 0]);
    expect(mounted!.container.textContent).toContain('Look at the VAT number before the invoice is written.');
  });

  it('a customer without an order cannot be allowed', async () => {
    answers.staff = state({ customer: { id: 'c1', allowed: false, changed_at: null, orders: 0 } });
    serve({});
    await show(createElement(PurchaseCard, { rfqId: ID }));
    expect([box()!.disabled, mounted!.container.textContent!.includes('A first order is paid as usual.')]).toEqual([true, true]);
  });

  it('the switch per customer; nothing at all while both flags are off and nothing is recorded', async () => {
    answers.staff = state({ vat: null, terms: null, order_id: null });
    serve({});
    await show(createElement(PurchaseCard, { rfqId: ID }));
    expect(mounted!.container.textContent).toContain('Orders of this customer: 2.');
    await click(box()!);
    expect(JSON.parse(ours().at(-1)!.body!)).toEqual({ action: 'allow', rfq_id: ID, allowed: true });
    await mounted!.unmount();
    answers.staff = state({ vat_check: false, po_terms: false, vat: null, terms: null });
    await show(createElement(PurchaseCard, { rfqId: ID }));
    expect(mounted!.container.innerHTML).toBe('');
  });

  it('the order PDF: escaped, and the usual terms without a purchase order', () => {
    expect(purchasePdfLines(null)).toBeNull();
    expect(purchasePdfLines(state().terms)).toEqual({ number: '4500&lt;img src=x&gt;', payment: 'By invoice within 30 days, purchase order 4500&lt;img src=x&gt;' });
  });
});
