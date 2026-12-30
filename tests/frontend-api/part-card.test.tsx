// The parts of a request on the dashboard, on the order page, in the partner portal and in the customer portal (browser test
// of 29 December 2026, remark 10): every quantity is shown, 1 as well; a DXF is a 2D drawing, so it is downloaded and has no
// 3D button; the material reads "Aluminium", also when it is stored as "Aluminum". Rows are fakes; every value is synthetic.
import { createElement, type ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const db = vi.hoisted(() => ({ tables: {} as Record<string, Array<Record<string, unknown>>> }));
const store = vi.hoisted(() => ({ download: vi.fn(async (_path: string, _name: string) => undefined), upload: vi.fn(async (_file: File, _rfq: string, _part?: string) => ({ path: 'x', success: true })) }));
const query = vi.hoisted(() => (table: string) => {
  let rows = db.tables[table] ?? [];
  const q: Record<string, unknown> = {};
  for (const same of ['select', 'order', 'limit', 'or', 'not', 'neq', 'gte', 'lt', 'lte', 'gt', 'ilike', 'range', 'update', 'is', 'insert']) q[same] = () => q;
  q.eq = (key: string, value: unknown) => { rows = rows.filter((r) => !(key in r) || r[key] === value); return q; };
  q.in = (key: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[key])); return q; };
  q.single = async () => (rows[0] ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } });
  q.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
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
vi.mock('@/utils/awsS3Storage', () => ({ getSignedUrl: async (path: string) => `https://files.example/${path}?signed` }));
vi.mock('@/utils/rfqFileStorage', () => ({ downloadAndSaveRfqFile: store.download, uploadRfqFile: store.upload, deleteRfqFile: async () => true, downloadAllRfqFiles: async () => 0, getRfqFiles: async () => db.tables.rfq_files ?? [] }));
// WebGL is not here; the address each of them was given is.
vi.mock('@/components/ThreeDViewerModal', () => ({ default: (p: { open: boolean; fileUrl: string }) => (p.open ? createElement('div', { 'data-viewer': p.fileUrl }) : null) }));
vi.mock('@/components/shared/PartThumbnail3D', () => ({ default: (p: { fileName: string; fileUrl: string }) => createElement('div', { 'data-thumb': p.fileName, 'data-url': p.fileUrl }) }));

import RfqFileList from '@/components/rfq/RfqFileList';
import { drawingOf, modelOf, specsOfPart, thumbOf } from '@/components/shared/partFiles';
import { specOfPart } from '@/components/rfq/partSpec';
import { customerFiles } from '@/components/customer-portal/portalQuote';
import PartSpecsCard from '@/components/shared/PartSpecsCard';
import PartConfigurationPage from '@/pages/customer/PartConfigurationPage';
import OrderDetailsPage from '@/pages/OrderDetailsPage';
import PartnerJobBoard from '@/pages/partner/PartnerJobBoard';
import PartnerOrderDetailPage from '@/pages/partner/PartnerOrderDetailPage';
import RfqDetails from '@/pages/RfqDetails';
import RfqManagement from '@/pages/RfqManagement';
import { calculateWeight, formatVolume, getMaterialDensity } from '@/utils/materialDensity';
import { act, flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

const RFQ = 'e6000000-0000-4000-8000-000000000001';
const ORDER = 'e6000000-0000-4000-8000-000000000002';
const id = (n: number) => `e6000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const notSure = { process: 'laser-cutting', processLabel: 'Laser Cutting', material: 'not-sure', materialLabel: 'Not sure, recommend one', thickness: '' };
const PARTS = [
  { id: id(1), product_name: 'Bracket', quantity: 4, unit_price: 0, total_price: 0, description: 'Material: Aluminum 6082', original_values: { process: 'cnc-milling', processLabel: 'CNC Milling', material: 'aluminum', materialLabel: 'Aluminum', materialSubtype: '6082', materialSubtypeLabel: '6082', files: ['bracket.step'] } },
  { id: id(2), product_name: 'Plate', quantity: 1, unit_price: 0, total_price: 0, description: 'Process: Laser Cutting', original_values: { ...notSure, files: ['plate.dxf'] } },
];
const file = (n: number, part: string | null, name: string) => ({ id: id(20 + n), rfq_id: RFQ, part_id: part, file_name: name, file_path: `${RFQ}/${name}`, file_type: 'application/octet-stream', file_size: 2048, created_at: '2026-12-29T09:00:00Z' });

let mounted: Mounted | null = null;
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  stubFetch(() => jsonResponse(200, { v: 1, flags: {}, data: [], items: [] }));
  store.download.mockClear();
  store.upload.mockClear();
  db.tables = {
    rfqs: [{ id: RFQ, rfq_number: 'RFQ-29122026-1', status: 'received', currency: 'EUR', created_at: '2026-12-29T09:00:00Z', due_date: '2027-01-05T09:00:00Z', parts_details: PARTS, shipping_cost: 0, total_amount: 0 }],
    rfq_files: [file(1, id(1), 'bracket.step'), file(2, id(2), 'plate.dxf')],
    orders: [{ id: ORDER, rfq_id: RFQ, title: 'Order', status: 'new', production_status: 'pending', currency: 'EUR', created_at: '2026-12-29T09:00:00Z', start_date: '2026-12-29T09:00:00Z', delivery_date: '2027-01-29T12:00:00Z', total_amount: 0 }],
    order_items: PARTS.map((p, i) => ({ id: id(40 + i), order_id: ORDER, product_name: p.product_name, description: p.description, quantity: p.quantity, unit_price: 0, total_price: 0 })),
  };
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});
async function show(node: ReactElement, at = '/', path = '/'): Promise<HTMLElement> {
  mounted = await render(createElement(MemoryRouter, { initialEntries: [at] }, createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
    createElement(Routes, null, createElement(Route, { path, element: node })))));
  await flush(60);
  return mounted.container;
}
const buttons = (root: ParentNode, text: string) => Array.from(root.querySelectorAll('button')).filter((b) => b.textContent?.trim() === text);
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
  await flush(20);
};
/** The smallest box with the name of a part and its buttons. */
const cardOf = (root: HTMLElement, name: string): HTMLElement => {
  let el = Array.from(root.querySelectorAll('h3')).find((h) => h.textContent === name) as HTMLElement | undefined;
  expect(el, name).toBeDefined();
  while (el!.parentElement && !el!.querySelector('button')) el = el!.parentElement as HTMLElement;
  return el!;
};

describe('the part card', () => {
  it('shows every quantity, 1 as well, and none when it is not known', async () => {
    for (const [quantity, shown] of [[1, 'Qty: 1'], [25, 'Qty: 25']] as const) {
      expect((await show(createElement(PartSpecsCard, { index: 0, part: { quantity } }))).textContent).toContain(shown);
      await mounted!.unmount();
    }
    for (const quantity of [undefined, 0]) {
      expect((await show(createElement(PartSpecsCard, { index: 0, part: { product_name: 'Plate', quantity }, showPricing: false }))).textContent).toBe('Plate');
      await mounted!.unmount();
    }
    mounted = null;
  });

  it('writes Aluminium for a stored "Aluminum", in the material and in the material line of the notes', async () => {
    const text = (await show(createElement(PartSpecsCard, { index: 0, part: { material: 'Aluminum 6082', description: 'Material: Aluminum 6082', volume: 1000 } }))).textContent ?? '';
    expect(text).toContain('Material: Aluminium 6082');
    expect(text).not.toMatch(/aluminum/i);
    expect(text).toContain('2.7 g'); // the weight is found in both spellings
  });
});

describe('the files of a part', () => {
  const f = (...names: string[]) => names.map((file_name, i) => ({ id: String(i), file_name }));

  it('a DXF, a DWG and a PDF are drawings, never a 3D model', () => {
    expect(modelOf(f('plate.dxf', 'plan.pdf', 'old.DWG', 'photo.jpg'))).toBeUndefined();
    expect(modelOf(f('plate.dxf', 'part.STP'))?.file_name).toBe('part.STP');
    expect([drawingOf(f('plan.pdf', 'plate.DXF')), drawingOf(f('plan.pdf', 'a.dwg')), drawingOf(f('a.step', 'plan.pdf')), drawingOf(f('a.step'))].map((x) => x?.file_name)).toEqual(['plate.DXF', 'a.dwg', 'plan.pdf', undefined]);
    expect([thumbOf(f('plate.dxf'), {}), thumbOf(f('a.step', 'plate.dxf'), {}), thumbOf(f('a.step'), { 0: 'u' }), thumbOf(f('plan.pdf'), {})]).toEqual([{ url: '', name: 'plate.dxf' }, null, { url: 'u', name: 'a.step' }, null]);
  });

  it('the flat pattern our own nesting stored is never offered, a DXF the customer sent first', () => {
    // The pages leave out what is ours before they ask for the drawing: only the parts tell the two apart.
    const drawing = (files: Array<{ file_name: string; file_type?: string }>, sent: string[] = ['a.step']) => drawingOf(customerFiles(files, [{ original_values: { files: sent } }] as never))?.file_name;
    const own = { ...f('a.dxf')[0], file_type: 'application/dxf' };
    expect(drawing([own, ...f('a.step', 'plan.pdf')])).toBe('plan.pdf');
    expect(drawing([own, ...f('a.step')])).toBeUndefined();
    // The same name, but sent: a browser writes another type or none. Some computers write the type of ours; the part names it then.
    for (const file_type of ['image/vnd.dxf', 'application/octet-stream', '']) expect(drawing([{ ...own, file_type }, ...f('a.step', 'plan.pdf')]), file_type).toBe('a.dxf');
    expect(drawing([own, ...f('a.step', 'plan.pdf')], ['a.step', 'a.dxf'])).toBe('a.dxf');
  });

  it('the specification comes from the form values, else from the lines of the description', () => {
    expect(specsOfPart(PARTS[0])).toMatchObject({ process: 'CNC Milling', material: 'Aluminium 6082' });
    // Not the code of the grade, which the partner page printed.
    expect(specsOfPart(PARTS[1])).toMatchObject({ process: 'Laser Cutting', material: 'Not sure, recommend one', thickness: undefined, needsBending: false });
    expect(specsOfPart({ description: 'Process: Turning\nMaterial: Aluminum 7075\nThickness: 3 mm\nBending: Yes\nNotes: Material: brass was too heavy' })).toEqual({ process: 'Turning', material: 'Aluminium 7075', thickness: '3', needsBending: true });
    expect(specsOfPart(null)).toEqual({});
  });

  it('the list of files: the 3D button only at the model', async () => {
    const view = await show(createElement(RfqFileList, { rfqId: RFQ }));
    const row = (name: string) => Array.from(view.querySelectorAll('li')).find((li) => li.textContent?.includes(name))!;
    expect([row('bracket.step').querySelectorAll('button[title="View 3D"]').length, row('plate.dxf').querySelectorAll('button[title="View 3D"]').length]).toEqual([1, 0]);
  });
});

describe('a request with a STEP part and a DXF part of 1 piece', () => {
  const PAGES: Array<[string, ReactElement, string, string]> = [
    ['request', createElement(RfqDetails), `/r/${RFQ}`, '/r/:id'],
    ['order', createElement(OrderDetailsPage), `/o/${ORDER}`, '/o/:id'],
    ['partner', createElement(PartnerOrderDetailPage), `/p/${ORDER}`, '/p/:id'],
  ];
  // A partner never gets the customer's file name (partner-files.test.tsx).
  const savedAs = (page: string, name: string) => (page === 'partner' ? 'part-2-file-1.dxf' : name);
  it.each(PAGES)('%s page: the drawing is downloaded, the model is shown in 3D', async (name, page, at, path) => {
    const view = await show(page, at, path);
    const plate = cardOf(view, 'Plate');
    expect(plate.textContent).toContain('Qty: 1');
    expect(plate.textContent).toContain('Not sure, recommend one');
    expect(buttons(plate, 'View the 3D model')).toHaveLength(0);
    await click(buttons(plate, 'Download the drawing')[0]);
    expect(store.download).toHaveBeenCalledWith(`${RFQ}/plate.dxf`, savedAs(name, 'plate.dxf'));

    const bracket = cardOf(view, 'Bracket');
    expect(bracket.textContent).toContain('Aluminium 6082');
    expect(bracket.textContent).not.toMatch(/aluminum/i);
    expect(buttons(bracket, 'Download the drawing')).toHaveLength(0);
    await click(buttons(bracket, 'View the 3D model')[0]);
    // A signed address: the partner page handed over the key of the file store, which opens nothing.
    expect(document.querySelector('[data-viewer]')?.getAttribute('data-viewer')).toBe(`https://files.example/${RFQ}/bracket.step?signed`);
  });

  it.each(PAGES)('%s page: the old DXF of our nesting is no file of its part, the DXF of the same name sent for another part is its drawing', async (name, page, at, path) => {
    // Our nesting stored "bracket.dxf" beside the STEP file of the bracket. For the plate the customer sent a file that is
    // called the same, from a computer that calls it application/dxf too.
    const dxf = 'application/dxf';
    db.tables.rfq_files = [file(1, id(1), 'bracket.step'), { ...file(3, id(1), 'bracket.dxf'), file_type: dxf, file_path: `${RFQ}/ours.dxf` }, { ...file(2, id(2), 'bracket.dxf'), file_type: dxf, file_path: `${RFQ}/sent.dxf` }];
    db.tables.rfqs[0].parts_details = [PARTS[0], { ...PARTS[1], original_values: { ...PARTS[1].original_values, files: ['bracket.dxf'] } }];
    const view = await show(page, at, path);
    const [bracket, plate] = [cardOf(view, 'Bracket'), cardOf(view, 'Plate')];
    expect(buttons(bracket, 'Download the drawing')).toHaveLength(0);
    expect(buttons(plate, 'Download the drawing')).toHaveLength(1);
    await click(buttons(plate, 'Download the drawing')[0]);
    expect(store.download.mock.calls).toEqual([[`${RFQ}/sent.dxf`, savedAs(name, 'bracket.dxf')]]);
    // The request page counts every stored file: its list at the end shows the old pattern too, where staff can delete it.
    expect([bracket.textContent!.match(/Files: \d/g), plate.textContent!.match(/Files: \d/g)]).toEqual([[name === 'request' ? 'Files: 2' : 'Files: 1'], ['Files: 1']]);
  });

  it('list of requests: the opened card shows 1 piece as well', async () => {
    const view = await show(createElement(RfqManagement));
    await click(buttons(view, 'Parts')[0]);
    expect(view.textContent).toContain('Qty: 4');
    await click(view.querySelector<HTMLElement>('.lucide-chevron-right')!.closest('button')!);
    expect(view.textContent).toContain('Plate');
    expect(view.textContent).toContain('Qty: 1');
  });

  it('a file that arrives while the request page is open appears in the part card, without a reload', async () => {
    const [step, dxf] = db.tables.rfq_files;
    db.tables.rfq_files = [step];
    const view = await show(createElement(RfqDetails), `/r/${RFQ}`, '/r/:id');
    expect(buttons(cardOf(view, 'Plate'), 'Download the drawing')).toHaveLength(0);
    expect(view.textContent).toContain('The visitor attached plate.dxf, but it was not stored.');
    db.tables.rfq_files = [step, dxf];
    // The list of stored files is read again when the window gets the focus.
    await act(async () => { window.dispatchEvent(new Event('visibilitychange')); });
    await flush(60);
    expect(view.textContent).not.toContain('not stored');
    expect(buttons(cardOf(view, 'Plate'), 'Download the drawing')).toHaveLength(1);
  });

  it('partner job board: the material of the quote form', async () => {
    db.tables.orders = [{ ...db.tables.orders[0], partner_id: null }];
    const text = (await show(createElement(PartnerJobBoard))).textContent ?? '';
    expect(text).toContain('MaterialAluminium 6082');
  });

  it('customer portal, page of the DXF part: its own files, the drawing to download, no 3D viewer', async () => {
    const view = await show(createElement(PartConfigurationPage), `/c/${RFQ}/1`, '/c/:quoteId/:partIndex');
    expect(view.textContent).toContain('plate.dxf');
    expect(view.textContent).not.toContain('bracket.step');
    expect(view.querySelector('[data-thumb]')?.getAttribute('data-thumb')).toBe('plate.dxf');
    expect(buttons(view, 'Open the 3D viewer')).toHaveLength(0);
    await click(buttons(view, 'Download the drawing')[0]);
    expect(store.download).toHaveBeenCalledWith(`${RFQ}/plate.dxf`, 'plate.dxf');
  });

  it('customer portal: a working file of ours is not in the list, a file with the same name that the customer added is', async () => {
    db.tables.rfq_files.push({ ...file(3, id(1), 'bracket.dxf'), file_type: 'application/dxf' });
    let view = await show(createElement(PartConfigurationPage), `/c/${RFQ}/0`, '/c/:quoteId/:partIndex');
    expect(view.textContent).toContain('bracket.step');
    expect(view.textContent).not.toContain('bracket.dxf');
    await mounted!.unmount();
    db.tables.rfq_files.at(-1)!.file_type = 'application/octet-stream';
    view = await show(createElement(PartConfigurationPage), `/c/${RFQ}/0`, '/c/:quoteId/:partIndex');
    expect(view.textContent).toContain('bracket.dxf');
  });

  it('customer portal, page of the STEP part: the 3D viewer; a file added there is stored with the part', async () => {
    const view = await show(createElement(PartConfigurationPage), `/c/${RFQ}/0`, '/c/:quoteId/:partIndex');
    expect(buttons(view, 'Open the 3D viewer').map((b) => b.disabled)).toEqual([false]);
    expect(buttons(view, 'Download the drawing')).toHaveLength(0);
    const input = view.querySelector<HTMLInputElement>('#part-file-input')!;
    const plan = new File(['x'], 'plan.pdf');
    Object.defineProperty(input, 'files', { value: [plan], configurable: true });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await flush(20);
    expect(store.upload).toHaveBeenCalledWith(plan, RFQ, id(1));
  });
});

describe('both spellings are one material', () => {
  it('the edit dialog finds the stored label, old and new', () => {
    for (const label of ['Aluminum', 'Aluminium', 'aluminum']) expect(specOfPart({ description: `Material: ${label}` }).material, label).toBe('aluminum');
    expect(specOfPart({ original_values: { material: 'aluminum', materialSubtypeLabel: 'Any available aluminum grade' } }).grade).toBe('any');
  });

  it('the estimated weight and the volume', () => {
    // Words, not parts of words: "Plastic" is no PLA and "Polypropylene" no PE.
    expect(['Plastic', 'ABS plastic', 'Plastic PLA', 'Nylon6', 'Copper', 'PP', 'Paper', 'Titan Grade 2 / 3.7035', 'Titan Grade 5 / 3.7164', 'Plastic Acrylic / PMMA'].map(getMaterialDensity))
      .toEqual([null, 1.05, 1.24, 1.14, 8.96, 0.91, null, 4.51, 4.43, 1.19]);
    expect(['Aluminium 5754 / 3.3535 / AlMg3', 'Aluminum 5754', 'aluminium', 'Aluminium 7075 / 3.4365'].map(getMaterialDensity)).toEqual([2.7, 2.7, 2.7, 2.81]);
    expect(calculateWeight(1000, 'Aluminium 6082')).toBeCloseTo(2.71);
    expect([formatVolume(2_500_000), formatVolume(999_000), formatVolume(12)]).toEqual(['2.50 dm³', '999.00 cm³', '12.0 mm³']);
  });
});
