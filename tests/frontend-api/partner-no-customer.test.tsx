// The pages a production partner opens, with the rows the server gives one: no customer in them (policy/partner-columns.ts).
// The pages work without it, ask for what they show only, and do not call the customer unassigned. Every value is synthetic.
import { createElement, type ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const db = vi.hoisted(() => ({ tables: {} as Record<string, Array<Record<string, unknown>>>, asked: [] as string[] }));
// One object per role, as the real context gives: the pages load again when the user changes.
const who = vi.hoisted(() => ({ role: 'partner_seller', users: {} as Record<string, object> }));
const query = vi.hoisted(() => (table: string) => {
  let rows = db.tables[table] ?? [];
  const q: Record<string, unknown> = {};
  for (const same of ['order', 'limit', 'or', 'not', 'neq', 'gte', 'lt', 'lte', 'gt', 'ilike', 'range', 'update', 'is', 'insert']) q[same] = () => q;
  q.select = (columns = '*') => { db.asked.push(`${table}: ${columns}`); return q; };
  q.eq = (key: string, value: unknown) => { rows = rows.filter((r) => !(key in r) || r[key] === value); return q; };
  q.in = (key: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[key])); return q; };
  q.single = async () => (rows[0] ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } });
  q.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
  q.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(done);
  return q;
});
const pdf = vi.hoisted(() => vi.fn(async (_input: { buyer: unknown }) => new Uint8Array([1])));
vi.mock('@/utils/offerPdf', async (original) => ({ ...(await original<object>()), renderOrderPdf: pdf }));
const notify = vi.hoisted(() => vi.fn(async (..._told: unknown[]) => true));
vi.mock('@/utils/partnerNotificationUtils', () => ({ notifyPartnerOfOrderAssignment: notify }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: query, rpc: async () => ({ data: [], error: null }), auth: { getSession: async () => ({ data: { session: null }, error: null }) }, functions: { invoke: async () => ({ data: null, error: null }) } },
}));
vi.mock('@/lib/agentDb', () => ({ agentDb: { from: query }, agentQueries: new Proxy({}, { get: () => async () => null }), agentRetry: false, isNotInstalled: () => false }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: (who.users[who.role] ??= { id: 'u', role: who.role, email: 'partner@example.test' }), isAdmin: () => who.role === 'admin' }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => p }) }));
vi.mock('@/utils/awsS3Storage', () => ({ getSignedUrl: async (path: string) => `https://files.example/${path}` }));
vi.mock('@/utils/rfqFileStorage', () => ({ downloadAndSaveRfqFile: async () => undefined, uploadRfqFile: async () => null, deleteRfqFile: async () => true, downloadAllRfqFiles: async () => 0, getRfqFiles: async () => db.tables.rfq_files }));
vi.mock('@/components/ThreeDViewerModal', () => ({ default: () => null }));
vi.mock('@/components/shared/PartThumbnail3D', () => ({ default: () => null }));

import OrderDetailsPage from '@/pages/OrderDetailsPage';
import PartnerJobBoard from '@/pages/partner/PartnerJobBoard';
import PartnerOrdersPage from '@/pages/partner/PartnerOrdersPage';
import RfqDetails from '@/pages/RfqDetails';
import RfqManagement from '@/pages/RfqManagement';
import { act, captureAnchorClicks, flush, jsonResponse, render, stubFetch, stubObjectUrls, type Mounted } from './helpers';

const RFQ = 'e8000000-0000-4000-8000-000000000001';
const ORDER = 'e8000000-0000-4000-8000-000000000002';
const PART = 'e8000000-0000-4000-8000-000000000003';
const day = '2026-12-29T09:00:00Z';

let mounted: Mounted | null = null;
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  stubFetch(() => jsonResponse(200, { v: 1, flags: {}, data: [], items: [] }));
  stubObjectUrls();
  captureAnchorClicks();
  pdf.mockClear();
  notify.mockClear();
  who.role = 'partner_seller';
  db.asked = [];
  db.tables = {
    rfqs: [{ id: RFQ, rfq_number: 'RFQ-29122026-1', title: 'RFQ-29122026-1', company_name: null, contact_email: null, contact_first_name: null, address: null, customer_id: null, customers: null, general_notes: null, description: null, status: 'approved', currency: 'EUR', created_at: day, due_date: day, parts_details: [{ id: PART, product_name: 'Bracket', quantity: 4, original_values: {} }] }],
    rfq_files: [],
    orders: [{ id: ORDER, rfq_id: RFQ, title: 'PO-29122026-1', status: 'new', production_status: 'pending', partner_id: 'pp', customer_id: null, customers: null, rfqs: { customer_id: null, rfq_number: 'RFQ-29122026-1', parts_details: [], customers: null }, currency: 'EUR', total_amount: 100, created_at: day, start_date: day, delivery_date: day }],
    order_items: [{ id: 'i1', order_id: ORDER, product_name: 'Bracket', description: '', quantity: 4, unit_price: 0, total_price: 0 }],
    production_partners: [{ id: 'pp', company_name: 'Own Works', email: 'partner@example.test', active: true }],
  };
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});
async function show(node: ReactElement, at = '/', path = '/'): Promise<HTMLElement> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mounted = await render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, { initialEntries: [at] }, createElement(Routes, null, createElement(Route, { path, element: node })))));
  await flush();
  await flush();
  return mounted.container;
}

it('the order page still makes the PDF, without a buyer; staff need the customer for it', async () => {
  const press = async (page: HTMLElement) => {
    const button = [...page.querySelectorAll('button')].find((b) => /Download PDF/.test(`${b.textContent} ${b.title}`));
    await act(async () => { button!.click(); });
    await flush();
  };
  await press(await show(createElement(OrderDetailsPage), `/o/${ORDER}`, '/o/:id'));
  expect(pdf).toHaveBeenCalledTimes(1);
  expect(pdf.mock.calls[0][0].buyer).toBeNull();
  await mounted!.unmount();
  pdf.mockClear();
  who.role = 'admin';
  await press(await show(createElement(OrderDetailsPage), `/o/${ORDER}`, '/o/:id'));
  expect(pdf).not.toHaveBeenCalled();
});

it('a partner that gets an order is told its number, not the title staff see', async () => {
  who.role = 'admin';
  Object.assign(db.tables.orders[0], { title: 'RFQ-29122026-1 - Acme Ltd', partner_id: null });
  const page = await show(createElement(OrderDetailsPage), `/o/${ORDER}`, '/o/:id');
  const press = async (name: RegExp) => {
    const button = [...page.querySelectorAll('button')].find((b) => name.test(b.textContent ?? ''));
    await act(async () => { button!.click(); });
    await flush();
  };
  await press(/Edit Order/);
  const partners = page.querySelector<HTMLSelectElement>('#edit_partner')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(partners, 'pp');
    partners.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await press(/Save Changes/);
  await act(async () => { await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1)); });
  expect(notify.mock.calls[0].slice(0, 3)).toEqual([ORDER, 'pp', 'RFQ-29122026-1']);
});

it.each([['requests', 'RFQ-29122026-1'], ['orders', 'PO-29122026-1']] as const)('the list of %s names no customer to a partner and does not call it unassigned', async (section, number) => {
  const page = await show(createElement(RfqManagement, { section }));
  expect(page.textContent).toContain(number);
  expect(page.textContent).not.toContain('Unassigned');
  await mounted!.unmount();
  who.role = 'admin';
  expect((await show(createElement(RfqManagement, { section }))).textContent).toContain('Unassigned');
});

it('the page of a request has no customer cards for a partner', async () => {
  const page = await show(createElement(RfqDetails), `/r/${RFQ}`, '/r/:id');
  expect(page.textContent).toContain('RFQ-29122026-1');
  expect(page.textContent).not.toMatch(/Customer Information|No customer assigned|Not assigned/);
  await mounted!.unmount();
  who.role = 'admin';
  expect((await show(createElement(RfqDetails), `/r/${RFQ}`, '/r/:id')).textContent).toMatch(/Customer Information/);
});

it('the job board and the list of orders ask for the columns they show', async () => {
  expect((await show(createElement(PartnerJobBoard))).textContent).toContain('PO-29122026-1');
  await mounted!.unmount();
  expect((await show(createElement(PartnerOrdersPage))).textContent).toContain('PO-29122026-1');
  expect(db.asked).toEqual([
    'orders: id, title, status, total_amount, currency, created_at, delivery_date, rfq_id', 'rfqs: id, parts_details',
    'production_partners: id', 'orders: id, title, status, total_amount, currency, created_at, delivery_date',
  ]);
});
