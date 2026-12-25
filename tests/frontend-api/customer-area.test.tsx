// Pages of the customer area (roadmap WP 8.1): unknown addresses while the flag is off, the sign-in that leads back, the
// steps, "Reorder" with one request per double click, the parts library, and what staff see. The server is a stub.
import { createElement } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AreaPage from '@/components/customer-portal/AreaPage';
import OrderUpdatesPanel from '@/components/shared/OrderUpdatesPanel';
import ReorderCard from '@/components/rfq/ReorderCard';
import MyProjectsPage from '@/pages/customer/MyProjectsPage';
import OrderPage from '@/pages/customer/OrderPage';
import PartsPage from '@/pages/customer/PartsPage';
import { resetSiteFlags } from '@/lib/siteFlags';
import type { AreaOrderDetail, PartsAnswer } from '../../workers/shared/src/business/customer-area';
import { act, flush, jsonResponse, render, stubFetch, typeInto, type Mounted, type RecordedCall } from './helpers';

const who = vi.hoisted(() => ({ user: null as null | { id: string; email: string }, reorder: null as unknown, files: [] as string[] }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: who.user, loading: false, signOut: () => undefined }) }));
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ tenant: null }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', setLanguage: () => undefined, getLocalizedPath: (p: string) => p }) }));
vi.mock('@/components/LanguageSwitcher', () => ({ default: () => null }));
vi.mock('@/pages/NotFound', () => ({ default: () => 'NOT FOUND' }));
vi.mock('@/utils/myCustomer', () => ({ getMyCustomerIds: async () => [] }));
vi.mock('@/utils/awsS3Storage', () => ({ getSignedUrl: async (p: string) => { who.files.push(p); return null; } }));
vi.mock('@/lib/agentDb', () => ({ agentRetry: false, agentQueries: { rfqReorder: async () => who.reorder } }));

const ORDER = '50000000-0000-4000-8000-000000000001';
const FN = '/functions/v1/customer-area';
const detail: AreaOrderDetail = {
  id: ORDER, number: 'PO-1', rfq_id: 'r1', rfq_number: 'RFQ-1', cancelled: false, created_at: '2026-11-01T00:00:00Z',
  timeline: [
    { step: 'confirmed', done: true, at: '2026-11-01T08:00:00Z', mailed_at: '2026-11-02T08:00:00Z' },
    { step: 'in_production', done: true, at: null, mailed_at: null },
    { step: 'shipped', done: false, at: null, mailed_at: null },
    { step: 'delivered', done: false, at: null, mailed_at: null },
  ],
  carrier: null, tracking_number: null, photos: [], parts: [{ name: 'bracket.step', detail: 'CNC', quantity: 8 }], purchase: null, can_reorder: true, open_reorder: null,
};
const library: PartsAnswer = {
  pending: 1, unavailable: 0,
  parts: [
    { file: { id: 'f1', name: 'bracket.step', path: 'RFQ-1/p/bracket.step' }, other_files: [{ id: 'f2', name: 'drawing.pdf', path: 'RFQ-1/p/drawing.pdf', rfq_number: 'RFQ-1' }, { id: 'f8', name: 'plan.pdf', path: 'RFQ-1/p/plan.pdf', rfq_number: 'RFQ-1' }, { id: 'f9', name: 'plan.pdf', path: 'RFQ-0/p/plan.pdf', rfq_number: 'RFQ-0' }], last_price: { unit_price: 9.5, quantity: 8, currency: 'EUR', day: '2026-11-01', source: 'order' }, uses: [{ rfq_id: 'r1', rfq_number: 'RFQ-1', order_id: ORDER, order_number: 'PO-1', quantity: 8, day: '2026-11-01' }] },
    { file: { id: 'f3', name: 'cover.step', path: 'RFQ-2/p/cover.step' }, other_files: [], last_price: null, uses: [{ rfq_id: 'r2', rfq_number: 'RFQ-2', order_id: null, order_number: null, quantity: null, day: null }] },
  ],
};

let mounted: Mounted | null = null;
let calls: RecordedCall[];
let on: boolean;
let answers: Record<string, () => Response | Promise<Response>>;
beforeEach(() => {
  resetSiteFlags();
  on = true;
  who.user = { id: 'u1', email: 'anna@example.test' };
  who.reorder = null;
  who.files = [];
  answers = { [`GET ${FN}/order?id=${ORDER}`]: () => jsonResponse(200, detail), [`GET ${FN}/parts`]: () => jsonResponse(200, library) };
  calls = stubFetch((c) => (c.url === '/api/site-flags' ? jsonResponse(200, { v: 1, flags: on ? { 'portal.customer_area': {} } : {} }) : (answers[`${c.method} ${c.url}`]?.() ?? jsonResponse(404, { error: 'not_found' })))).calls;
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});
const Where = () => { const l = useLocation(); return createElement('output', null, l.pathname + l.search); };
async function show(at: string) {
  mounted = await render(createElement(MemoryRouter, { initialEntries: [at] }, createElement(Where), createElement(Routes, null,
    createElement(Route, { path: '/customer/orders/:id', element: createElement(AreaPage, null, createElement(OrderPage)) }),
    createElement(Route, { path: '/customer/parts', element: createElement(AreaPage, null, createElement(PartsPage)) }),
    createElement(Route, { path: '/customer/projects', element: createElement(MyProjectsPage) }),
    createElement(Route, { path: '*', element: null }))));
  await act(async () => { await flush(20); });
  return mounted.container;
}
const area = () => calls.filter((c) => c.url.startsWith(FN));
const button = (text: string) => Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent === text)!;

describe('the flag and the sign-in', () => {
  it('off: both addresses are unknown, the orders list is the old one, and nothing is asked', async () => {
    on = false;
    expect((await show(`/customer/orders/${ORDER}`)).textContent).toContain('NOT FOUND');
    await mounted?.unmount();
    expect((await show('/customer/parts')).textContent).toContain('NOT FOUND');
    await mounted?.unmount();
    expect((await show('/customer/projects?tab=orders')).textContent).toContain('Every quote you accepted.');
    expect(area()).toEqual([]);
  });
  it('signed out: to the sign-in, with the way back', async () => {
    who.user = null;
    expect((await show(`/customer/orders/${ORDER}`)).querySelector('output')?.textContent).toBe(`/login?returnTo=${encodeURIComponent(`/customer/orders/${ORDER}`)}`);
    expect(area()).toEqual([]);
  });
});

describe('the page of an order', () => {
  it('shows the steps with their dates, the parts and "Parts" in the bar', async () => {
    const c = await show(`/customer/orders/${ORDER}`);
    const steps = Array.from(c.querySelectorAll('ol li')).filter((li) => /confirmed|production|Shipped|Delivered/.test(li.textContent ?? ''));
    expect(steps.map((s) => s.textContent)).toEqual(['Order confirmed (done)November 1, 2026E-mail sent to you on November 2, 2026', 'In production (done)', 'Shipped', 'Delivered']);
    expect(steps.map((s) => s.getAttribute('aria-current'))).toEqual([null, 'step', null, null]);
    expect(c.textContent).toContain('bracket.step');
    expect(c.textContent).not.toContain('Photos from production');
    expect(c.querySelector('nav a[href="/customer/parts"]')).not.toBeNull();
  });
  it('his purchase order stands there only when he accepted with one; its file opens through the function that checks him', async () => {
    expect((await show(`/customer/orders/${ORDER}`)).textContent).not.toContain('purchase order');
    await mounted?.unmount();
    answers[`GET ${FN}/order?id=${ORDER}`] = () => jsonResponse(200, { ...detail, purchase: { po_number: '4500/A-7', payment_days: 30, file: { id: 'p1', name: 'po.pdf' } } });
    const c = await show(`/customer/orders/${ORDER}`);
    expect(c.textContent).toContain('Your purchase order number: 4500/A-7');
    expect(c.textContent).toContain('Payable within 30 days of the invoice.');
    await act(async () => { button('Purchase order as a file: po.pdf').click(); await flush(20); });
    expect(calls.at(-1)?.url).toBe('/functions/v1/purchase-terms/file?file=p1');
  });
  it('an order that is not there, and a failure that can be tried again', async () => {
    answers = {};
    expect((await show(`/customer/orders/${ORDER}`)).textContent).toContain('We could not find this order');
    await mounted?.unmount();
    answers = { [`GET ${FN}/order?id=${ORDER}`]: () => jsonResponse(503, {}) };
    const c = await show(`/customer/orders/${ORDER}`);
    expect(c.querySelector('[role=alert]')?.textContent).toContain('This could not be loaded');
    answers = { [`GET ${FN}/order?id=${ORDER}`]: () => jsonResponse(200, detail) };
    await act(async () => { button('Try again').click(); await flush(20); });
    expect(c.textContent).toContain('Order PO-1');
  });
  it('Reorder: a double click sends one request, then the page of the request opens', async () => {
    let let_go: (r: Response) => void = () => undefined;
    answers[`POST ${FN}/reorder`] = () => new Promise((r) => { let_go = r; });
    const c = await show(`/customer/orders/${ORDER}`);
    expect(c.textContent).toContain('This is not an order yet');
    await act(async () => { button('Reorder').click(); button('Reorder').click(); await flush(20); });
    const posts = area().filter((x) => x.method === 'POST');
    expect(posts.map((p) => JSON.parse(p.body as string))).toEqual([{ order_id: ORDER, language: 'en' }]);
    expect(button('Reorder').disabled).toBe(true);
    await act(async () => { let_go(jsonResponse(200, { rfq_id: 'new', rfq_number: 'RFQ-9', created: true })); await flush(20); });
    expect(c.querySelector('output')?.textContent).toBe('/customer/quotes/new');
  });
  it('an open request takes the place of the button; a refusal leaves the page usable', async () => {
    answers[`POST ${FN}/reorder`] = () => jsonResponse(429, { error: 'too_many' });
    await show(`/customer/orders/${ORDER}`);
    await act(async () => { button('Reorder').click(); await flush(20); });
    expect(button('Reorder').disabled).toBe(false);
    await mounted?.unmount();
    answers[`GET ${FN}/order?id=${ORDER}`] = () => jsonResponse(200, { ...detail, open_reorder: { rfq_id: 'r9', rfq_number: 'RFQ-9' } });
    const c = await show(`/customer/orders/${ORDER}`);
    expect(button('Reorder')).toBeUndefined();
    expect(c.querySelector('a[href="/customer/quotes/r9"]')).not.toBeNull();
  });
});

describe('the parts library', () => {
  it('last price with day, quantity and the note that it is no offer; search; files through the checked download', async () => {
    const c = await show('/customer/parts');
    expect(c.textContent).toContain('Last order, November 1, 2026: €9.50 each, quantity 8');
    expect(c.textContent).toContain('are not an offer');
    expect(c.textContent).toContain('No single price for this file');
    expect(c.textContent).toContain('Some files are still being added');
    expect(c.querySelector(`a[href="/customer/orders/${ORDER}"]`)?.textContent).toBe('PO-1');
    vi.spyOn(window, 'open').mockReturnValue(null);
    // Two files of one name: each with its request.
    expect([button('plan.pdf (RFQ-1)'), button('plan.pdf (RFQ-0)')].every(Boolean)).toBe(true);
    await act(async () => { button('drawing.pdf').click(); await flush(20); });
    expect(who.files).toEqual(['RFQ-1/p/drawing.pdf']);
    await act(async () => { typeInto(c.querySelector<HTMLInputElement>('input[type=search]')!, 'COVER'); });
    expect(Array.from(c.querySelectorAll('main h2')).map((h) => h.textContent)).toEqual(['cover.step', 'Need help with a project?']);
  });
});

describe('the orders list', () => {
  it('lists the orders themselves, also one without a request', async () => {
    answers[`GET ${FN}/orders`] = () => jsonResponse(200, { orders: [{ id: ORDER, number: 'PO-1', rfq_id: null, rfq_number: null, cancelled: true, created_at: '2026-11-01T00:00:00Z' }] });
    const c = await show('/customer/projects?tab=orders');
    expect(c.querySelector(`a[href="/customer/orders/${ORDER}"]`)?.textContent).toBe('PO-1');
    expect(c.textContent).toContain('Cancelled');
  });
});

describe('staff', () => {
  it('a photo is shown in the portal by its own button, only after it was agreed to and only while the area is on', async () => {
    const photo = (more: object) => ({ id: 'p1', created_at: '2026-12-19T10:00:00Z', approved: true, by: 'partner', ...more });
    const state = (more: object) => ({ enabled: true, role: 'staff', production_status: 'ready', shipping_status: null, carrier: null, tracking_number: null, shipped_at: null, delivered_at: null, mails: [], review: null, photos: [photo(more)] });
    const url = '/functions/v1/order-updates';
    const open = async (more: object) => {
      await mounted?.unmount();
      answers[`GET ${url}?order=${ORDER}`] = () => jsonResponse(200, state(more));
      mounted = await render(createElement(OrderUpdatesPanel, { orderId: ORDER, productionStatus: 'ready', onProductionStatus: () => undefined }));
      await act(async () => { await flush(20); });
    };
    await open({});
    expect(button('Show in portal')).toBeUndefined();
    await open({ approved: false, released: false });
    expect(button('Show in portal')).toBeUndefined();
    await open({ released: false });
    answers[`POST ${url}`] = () => jsonResponse(200, state({ released: true }));
    await act(async () => { button('Show in portal').click(); await flush(20); });
    expect(JSON.parse(calls.at(-1)?.method === 'POST' ? (calls.at(-1)?.body as string) : (calls.filter((x) => x.method === 'POST').at(-1)?.body as string))).toEqual({ order_id: ORDER, action: 'release_photo', photo_id: 'p1' });
    expect(button('Hide from portal')).toBeTruthy();
  });

  it('a request made with Reorder says so, others show nothing', async () => {
    const card = async () => {
      await mounted?.unmount();
      mounted = await render(createElement(MemoryRouter, null, createElement(QueryClientProvider, { client: new QueryClient() }, createElement(ReorderCard, { rfqId: 'r9' }))));
      await act(async () => { await flush(20); });
      return mounted.container;
    };
    expect((await card()).textContent).toBe('');
    who.reorder = { order_id: ORDER, order_number: 'PO-1', from_rfq_id: 'r1', files_state: 'done', files_missing: 1 };
    const c = await card();
    expect(c.textContent).toContain('Reorder: quote fast');
    expect(c.textContent).toContain('1 file could not be copied');
    expect(c.querySelector(`a[href="/dashboard/orders/${ORDER}"]`)).not.toBeNull();
  });
});
