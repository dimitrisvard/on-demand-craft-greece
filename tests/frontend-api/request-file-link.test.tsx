// The links of the new-request mail (workers/ops/src/data-plane/rfq-notify.ts) open one file of the request in the dashboard:
// by its name, or by its id when two files have the same name. Rows are fakes; every value is synthetic.
import { createElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const db = vi.hoisted(() => ({ tables: {} as Record<string, Array<Record<string, unknown>>> }));
const store = vi.hoisted(() => ({ download: vi.fn(async (_path: string, _name: string) => undefined) }));
const query = vi.hoisted(() => (table: string) => {
  const rows = db.tables[table] ?? [];
  const q: Record<string, unknown> = {};
  for (const same of ['select', 'order', 'limit', 'or', 'not', 'neq', 'gte', 'lt', 'lte', 'gt', 'ilike', 'range', 'update', 'is', 'insert', 'eq', 'in']) q[same] = () => q;
  q.single = q.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
  q.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(done);
  return q;
});
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: query, rpc: async () => ({ data: [], error: null }), auth: { getSession: async () => ({ data: { session: null }, error: null }) }, functions: { invoke: async () => ({ data: null, error: null }) } },
}));
vi.mock('@/lib/agentDb', () => ({ agentDb: { from: query }, agentQueries: new Proxy({}, { get: () => async () => null }), agentRetry: false, isNotInstalled: () => false }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u', role: 'admin' }, isAdmin: () => true }) }));
vi.mock('@/components/dashboard/PersistentDashboardLayout', () => ({ default: (p: { children: unknown }) => p.children }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => p }) }));
vi.mock('@/utils/awsS3Storage', () => ({ getSignedUrl: async (path: string) => `https://files.example/${path}?signed`, getStorageUrl: async (path: string) => path }));
vi.mock('@/utils/rfqFileStorage', () => ({ downloadAndSaveRfqFile: store.download, uploadRfqFile: async () => ({}), deleteRfqFile: async () => true, downloadAllRfqFiles: async () => 0, getRfqFiles: async () => db.tables.rfq_files ?? [] }));
vi.mock('@/components/ThreeDViewerModal', () => ({ default: () => null }));
vi.mock('@/components/shared/PartThumbnail3D', () => ({ default: () => null }));

import RfqDetails from '@/pages/RfqDetails';
import { flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

const RFQ = 'e7000000-0000-4000-8000-000000000001';
const id = (n: number) => `e7000000-0000-4000-8000-0000000000${n}`;
const file = (n: number, part: string, name: string) => ({ id: id(n), rfq_id: RFQ, part_id: part, file_name: name, file_path: `${RFQ}/${n}-${name}`, file_type: 'application/pdf', file_size: 1, created_at: '2026-12-29T09:00:00Z' });

let mounted: Mounted | null = null;
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  stubFetch(() => jsonResponse(200, { v: 1, flags: {}, data: [], items: [] }));
  store.download.mockClear();
  db.tables = {
    rfqs: [{ id: RFQ, rfq_number: 'RFQ-29122026-1', status: 'received', currency: 'EUR', created_at: '2026-12-29T09:00:00Z', due_date: '2027-01-05T09:00:00Z', parts_details: [11, 12].map((n) => ({ id: id(n), product_name: `Part ${n}`, quantity: 1, unit_price: 0, total_price: 0, original_values: {} })), shipping_cost: 0, total_amount: 0 }],
    rfq_files: [file(21, id(11), 'drawing.pdf'), file(22, id(12), 'drawing.pdf'), file(23, id(12), 'plan.pdf')],
  };
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});

it.each([['a name', 'plan.pdf', 23], ['the id of the second of two files with one name', id(22), 22]])('?file=<%s> opens that file', async (_, asked, n) => {
  mounted = await render(createElement(MemoryRouter, { initialEntries: [`/r/${RFQ}?file=${encodeURIComponent(asked)}`] }, createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
    createElement(Routes, null, createElement(Route, { path: '/r/:id', element: createElement(RfqDetails) })))));
  await flush(60);
  const { file_path, file_name } = db.tables.rfq_files.find((f) => f.id === id(n))!;
  expect(store.download.mock.calls).toEqual([[file_path, file_name]]);
});
