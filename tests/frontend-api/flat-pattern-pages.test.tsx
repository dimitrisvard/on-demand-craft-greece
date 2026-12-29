// Who may use which flat pattern (QA report of 28 December 2026, P1-1). The nesting of the dashboard once stored the pattern
// of the old service as a DXF next to the STEP file; some of those are wrong. The nesting unfolds again, in the browser, and
// the partner who makes the parts never sees the old ones. Rows are fakes; every value is synthetic.
import { createElement, type ReactElement } from 'react';
import { pathToFileURL } from 'node:url';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const db = vi.hoisted(() => ({ tables: {} as Record<string, Array<Record<string, unknown>>>, written: [] as string[] }));
const query = vi.hoisted(() => (table: string) => {
  let rows = db.tables[table] ?? [];
  const q: Record<string, unknown> = {};
  for (const same of ['select', 'order', 'limit', 'or', 'not', 'neq', 'gte', 'lt', 'lte', 'gt', 'ilike', 'range', 'is']) q[same] = () => q;
  for (const write of ['insert', 'update', 'upsert', 'delete']) q[write] = () => { db.written.push(`${write} ${table}`); return q; };
  q.eq = (key: string, value: unknown) => { rows = rows.filter((r) => !(key in r) || r[key] === value); return q; };
  q.in = (key: string, values: unknown[]) => { rows = rows.filter((r) => values.includes(r[key])); return q; };
  q.single = async () => (rows[0] ? { data: rows[0], error: null } : { data: null, error: { code: 'PGRST116', message: 'no rows' } });
  q.maybeSingle = async () => ({ data: rows[0] ?? null, error: null });
  q.then = (done: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null, count: rows.length }).then(done);
  return q;
});
const invoke = vi.hoisted(() => vi.fn(async () => ({ data: null, error: null })));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: query, rpc: async () => ({ data: [], error: null }), auth: { getSession: async () => ({ data: { session: null }, error: null }) }, functions: { invoke } },
}));
vi.mock('@/lib/agentDb', () => ({ agentDb: { from: query }, agentQueries: new Proxy({}, { get: () => async () => null }), agentRetry: false, isNotInstalled: () => false }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u', role: 'admin' }, isAdmin: () => true }) }));
vi.mock('@/components/dashboard/PersistentDashboardLayout', () => ({ default: (p: { children: unknown }) => p.children }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => p }) }));
vi.mock('@/utils/awsS3Storage', () => ({ getSignedUrl: async (path: string) => `/files/${path}`, getFileLinks: async (path: string) => ({ viewUrl: path, storageUrl: path }) }));
vi.mock('@/utils/rfqFileStorage', () => ({ downloadAndSaveRfqFile: async () => undefined, uploadRfqFile: async () => ({ success: true }), deleteRfqFile: async () => true, downloadAllRfqFiles: async () => 0, getRfqFiles: async () => db.tables.rfq_files ?? [] }));
vi.mock('@/components/ThreeDViewerModal', () => ({ default: () => null }));
vi.mock('@/components/shared/PartThumbnail3D', () => ({ default: () => null }));
vi.mock('@/lib/occt', async () => {
  const { readStep } = await import('../../workers/shared/test/unfold/step');
  return { readStep: async (bytes: ArrayBuffer) => readStep(pathToFileURL(new TextDecoder().decode(bytes))) };
});

import OrderDetailsPage from '@/pages/OrderDetailsPage';
import PartnerOrderDetailPage from '@/pages/partner/PartnerOrderDetailPage';
import RfqDetails from '@/pages/RfqDetails';
import { nestOrder } from '../../lib/nesting/index.js';
import { act, flush, jsonResponse, render, stubFetch, type Mounted, type RecordedCall } from './helpers';

const RFQ = 'e7000000-0000-4000-8000-000000000001';
const ORDER = 'e7000000-0000-4000-8000-000000000002';
const id = (n: number) => `e7000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;
const part = (n: number, name: string, thickness: string) => ({ id: id(n), product_name: name, quantity: 4, unit_price: 0, total_price: 0, description: '', original_values: { process: 'sheet-metal', processLabel: 'Sheet Metal', material: 'steel', materialLabel: 'Steel', thickness } });
const file = (n: number, partId: string, file_name: string, file_type = '') => ({ id: id(20 + n), rfq_id: RFQ, part_id: partId, file_name, file_path: `${RFQ}/${file_name}`, file_type, file_size: 2048, created_at: '2026-12-29T09:00:00Z' });
/** The "file" is the path of a test part of the engine; the fake reader finds it by that. */
const STEP: Record<string, string> = { 'bracket.step': 'sheet-metal-service/tests/fixtures/unfold/qa_bracket.step', 'tube.step': 'workers/shared/test/fixtures/unfold/tube_closed.step' };

let mounted: Mounted | null = null;
let calls: RecordedCall[];
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  db.written = [];
  invoke.mockClear();
  calls = stubFetch(({ url }) => {
    const name = url.slice(url.lastIndexOf('/') + 1);
    if (STEP[name]) return new Response(STEP[name]);
    if (name.endsWith('.dxf')) return new Response(`OLD ${name}`);
    return jsonResponse(200, url.includes('notifications') ? { success: true, sheets: [], summary: {}, warnings: [] } : { v: 1, flags: {}, data: [], items: [] });
  }).calls;
  db.tables = {
    rfqs: [{ id: RFQ, rfq_number: 'RFQ-29122026-2', status: 'received', currency: 'EUR', created_at: '2026-12-29T09:00:00Z', due_date: '2027-01-05T09:00:00Z', parts_details: [part(1, 'Bracket', '2'), part(2, 'Tube', '2'), part(3, 'Cover', '1'), part(4, 'Lid', '1')], shipping_cost: 0, total_amount: 0 }],
    rfq_files: [file(1, id(1), 'bracket.step'), file(2, id(1), 'bracket.dxf', 'application/dxf'), file(3, id(2), 'tube.step'), file(4, id(3), 'cover.dxf', 'image/vnd.dxf'), file(5, id(4), 'lid.pdf', 'application/pdf')],
    orders: [{ id: ORDER, rfq_id: RFQ, title: 'Order', status: 'new', production_status: 'pending', currency: 'EUR', created_at: '2026-12-29T09:00:00Z', start_date: '2026-12-29T09:00:00Z', delivery_date: '2027-01-29T12:00:00Z', total_amount: 0 }],
  };
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});
async function show(node: ReactElement, at: string, path: string): Promise<HTMLElement> {
  mounted = await render(createElement(MemoryRouter, { initialEntries: [at] }, createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
    createElement(Routes, null, createElement(Route, { path, element: node })))));
  await flush(60);
  return mounted.container;
}

it('the nesting unfolds again instead of taking a DXF that an earlier nesting stored, and names what it left out', async () => {
  const view = await show(createElement(RfqDetails), `/r/${RFQ}`, '/r/:id');
  const start = Array.from(view.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Nesting Layout')!;
  await act(async () => start.click());
  const nest = () => calls.find((c) => c.url.includes('notifications') && c.body?.includes('"nest"'));
  for (let i = 0; i < 200 && !nest(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  await flush(40);
  const sent = JSON.parse(nest()!.body!) as { files: string[]; metadata: { parts: Array<{ name: string; thickness: number }> } };
  // the customer's own DXF is taken as it is, the bracket is unfolded, the tube has no flat pattern
  expect(sent.files.map((f) => (f.startsWith('OLD') ? f : f.includes('LWPOLYLINE') ? 'unfolded' : '?')).sort()).toEqual(['OLD cover.dxf', 'unfolded']);
  expect(sent.metadata.parts.map((p) => [p.name, p.thickness]).sort()).toEqual([['Bracket', 3], ['Cover', 1]]);
  const box = document.querySelector('[role="dialog"]')!.textContent!;
  expect(box).toContain('Left out: tube.step. The sheet is closed all round');
  // above the totals, which are too low without that part
  expect(box).toContain('Left out: Lid. It has no DXF and no STEP file.');
  expect(box.indexOf('2 of 4 parts are not in this result')).toBeGreaterThan(0);
  expect(box.indexOf('2 of 4 parts are not in this result')).toBeLessThan(box.indexOf('Material to buy'));
  expect(document.body.textContent).toContain('bracket.step: ');
  expect(db.written.filter((w) => w.endsWith('rfq_files'))).toEqual([]);
  expect(invoke).not.toHaveBeenCalled();
});

it('the partner who makes the parts is never shown such an old DXF; what the customer sent stays', async () => {
  const view = await show(createElement(PartnerOrderDetailPage), `/p/${ORDER}`, '/p/:id');
  // one file each: the STEP files, the DXF of the cover and the PDF of the lid, which are the only drawings to download
  expect(view.textContent!.match(/Files: \d/g)).toEqual(['Files: 1', 'Files: 1', 'Files: 1', 'Files: 1']);
  expect(Array.from(view.querySelectorAll('button')).filter((x) => x.textContent?.trim() === 'Download the drawing')).toHaveLength(2);
});

it('the order page opens the same window as the request page: the shop needs the DXF after the order', async () => {
  db.tables.order_items = [{ id: id(40), order_id: ORDER, product_name: 'Bracket', description: '', quantity: 4, unit_price: 0, total_price: 0 }];
  const view = await show(createElement(OrderDetailsPage), `/o/${ORDER}`, '/o/:id');
  const open = Array.from(view.querySelectorAll('button')).filter((b) => b.textContent?.trim() === 'Flat pattern');
  expect(open.length).toBeGreaterThan(0);
  await act(async () => open[0].click());
  const dxf = () => Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Download DXF');
  for (let i = 0; i < 200 && !dxf(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  expect(document.querySelector('[role="dialog"]')!.textContent).toContain('Flat pattern of bracket.step');
  expect(dxf()!.disabled).toBe(false);
  // The old pattern beside the model is not the drawing of the part; the DXF of the cover is.
  expect(Array.from(view.querySelectorAll('button')).filter((b) => b.textContent?.trim() === 'Download the drawing')).toHaveLength(0);
});

it('the shop drawing names the number of pieces, from the request page and from the order page', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // the fake service sends no PDF
  db.tables.order_items = [{ id: id(40), order_id: ORDER, product_name: 'Bracket', description: '', quantity: 7, unit_price: 0, total_price: 0 }];
  for (const [page, at, path, quantity] of [[createElement(RfqDetails), `/r/${RFQ}`, '/r/:id', 4], [createElement(OrderDetailsPage), `/o/${ORDER}`, '/o/:id', 7]] as const) {
    const view = await show(page, at, path);
    invoke.mockClear();
    await act(async () => Array.from(view.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Shop drawing (PDF)')!.click());
    for (let i = 0; i < 200 && !invoke.mock.calls.length; i++) await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
    expect(invoke).toHaveBeenCalledWith('generate-manufacturing-pdf', { body: expect.objectContaining({ file_name: 'bracket.step', part_info: expect.objectContaining({ name: 'bracket', quantity }) }) });
    await flush(20);
    await mounted!.unmount();
  }
  mounted = null;
});

it('closing the nesting ends it: no request is sent and nothing hangs', async () => {
  const answer = globalThis.fetch;
  let ended = false;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (String(url).endsWith('bracket.step')
    ? new Promise((_ok, no) => init!.signal!.addEventListener('abort', () => { ended = true; no(init!.signal!.reason); }))
    : answer(url, init)));
  const view = await show(createElement(RfqDetails), `/r/${RFQ}`, '/r/:id');
  const start = Array.from(view.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Nesting Layout')!;
  await act(async () => start.click());
  expect(document.querySelector('[role="dialog"]')!.textContent).toMatch(/Unfolding part 1 of 2: bracket\.step/);
  await act(async () => document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
  expect(ended).toBe(true);
  expect(calls.filter((c) => c.url.includes('notifications') && c.body?.includes('"nest"'))).toEqual([]);
  expect([start.disabled, start.textContent?.trim()]).toEqual([false, 'Nesting Layout']);
});

const dxfOf = (sides: Array<[number, number, number, number]>): string => `0\nSECTION\n2\nENTITIES\n${sides.map(([x, y, x1, y1]) => `0\nLINE\n8\n0\n10\n${x}\n20\n${y}\n11\n${x1}\n21\n${y1}\n`).join('')}0\nENDSEC\n0\nEOF\n`;
const plate = (w: number, h: number): string => dxfOf([[0, 0, w, 0], [w, 0, w, h], [w, h, 0, h], [0, h, 0, 0]]);
/** Opens the nesting of the request page; every DXF is what `files` says and the answer is the one of the real nesting. */
async function nesting(files: Record<string, string | null>, done: (text: string) => boolean): Promise<HTMLElement> {
  const answer = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const name = String(url).slice(String(url).lastIndexOf('/') + 1);
    if (files[name] === null) return new Response('', { status: 404 });
    if (files[name]) return new Response(files[name]);
    if (!String(url).includes('notifications') || !String(init?.body).includes('"nest"')) return answer(url, init);
    const { files: sent, metadata } = JSON.parse(String(init!.body)) as { files: string[]; metadata: { parts: unknown[] } };
    return jsonResponse(200, await nestOrder(sent, metadata));
  });
  const view = await show(createElement(RfqDetails), `/r/${RFQ}`, '/r/:id');
  await act(async () => Array.from(view.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Nesting Layout')!.click());
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
  for (let i = 0; i < 200 && !done(dialog().textContent!); i++) await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  return dialog();
}

it('counts a part as missing when the nesting leaves it out, and says when a part has more than one DXF', async () => {
  (db.tables.rfqs[0] as { parts_details: unknown[] }).parts_details = [part(1, 'Strip', '2'), part(2, 'Open', '2'), part(3, 'Cover', '2'), part(4, 'Lid', '2')];
  db.tables.rfq_files = [file(1, id(1), 'strip.dxf'), file(2, id(2), 'open.dxf'), file(3, id(3), 'cover.dxf'), file(4, id(3), 'cover_revB.dxf'), file(5, id(4), 'lid.dxf')];
  const box = await nesting({ 'strip.dxf': plate(3200, 100), 'open.dxf': dxfOf([[0, 0, 100, 0], [100, 0, 100, 50], [100, 50, 0, 50]]), 'cover.dxf': plate(100, 50), 'cover_revB.dxf': plate(110, 50), 'lid.dxf': plate(90, 40) }, (t) => t.includes('Material to buy'));
  const lines = Array.from(box.querySelectorAll('[role="alert"] li')).map((li) => li.textContent);
  expect(box.querySelector('[role="alert"] p')!.textContent).toBe('2 of 4 parts are not in this result: the totals below are too low.');
  expect(lines).toEqual([
    'Cover has 2 DXF files. Both are in the result, 4 of each. If they show the same part, the totals are too high.',
    'Left out: Open. The outline in this DXF is not closed. Ask for a closed contour.',
    'Left out: Strip. It is 3200 x 100 mm. The largest sheet (3000 x 1500 mm) has room for 2990 x 1490 mm.',
  ]);
  // The strip does not decide the sheet of the others.
  expect(box.textContent).toContain('Sheet: 1000 x 500mm');
  expect(box.textContent).toMatch(/12Total Parts/);
});

it('counts a part with one good DXF as present and names the file that is not used', async () => {
  (db.tables.rfqs[0] as { parts_details: unknown[] }).parts_details = [part(3, 'Cover', '2')];
  db.tables.rfq_files = [file(3, id(3), 'cover.dxf'), file(4, id(3), 'cover_revB.dxf')];
  const box = await nesting({ 'cover.dxf': plate(100, 50), 'cover_revB.dxf': dxfOf([[0, 0, 100, 0], [100, 0, 100, 50], [100, 50, 0, 50]]) }, (t) => t.includes('Material to buy'));
  expect(box.textContent).not.toContain('not in this result');
  expect(Array.from(box.querySelectorAll('li')).map((li) => li.textContent)).toContain('Left out: Cover, cover_revB.dxf. The outline in this DXF is not closed. Ask for a closed contour.');
});

it('a DXF that can not be cut from does not stop a part that has a STEP file too', async () => {
  (db.tables.rfqs[0] as { parts_details: unknown[] }).parts_details = [part(1, 'Bracket', '3'), part(2, 'Tube', '2'), part(3, 'Cover', '2')];
  db.tables.rfq_files = [file(1, id(1), 'bracket.step'), file(2, id(1), 'views.dxf'), file(3, id(2), 'tube.step'), file(4, id(2), 'tube_views.dxf'), file(5, id(3), 'cover.dxf')];
  const views = dxfOf([[0, 0, 100, 0], [100, 0, 100, 50], [100, 50, 0, 50], [0, 50, 0, 0], [0, 80, 100, 80], [100, 80, 100, 90], [100, 90, 0, 90], [0, 90, 0, 80]]);
  const box = await nesting({ 'views.dxf': views, 'tube_views.dxf': views, 'cover.dxf': plate(100, 50) }, (t) => t.includes('Material to buy'));
  const lines = Array.from(box.querySelectorAll('li')).map((li) => li.textContent);
  expect(box.textContent).toContain('1 of 3 parts is not in this result');
  expect(lines).toContain('Bracket: the flat pattern of bracket.step is on the sheets, not the DXF. views.dxf: This DXF has 2 separate outlines. Ask for a DXF with only this part.');
  expect(lines).toContain('Left out: Tube. This DXF has 2 separate outlines. Ask for a DXF with only this part.');
  expect(lines.some((l) => l!.startsWith('Left out: tube.step. The sheet is closed all round'))).toBe(true);
  expect(lines.some((l) => l!.startsWith('Left out: Bracket'))).toBe(false);
  expect(box.textContent).toMatch(/8Total Parts/);
});

it('the STEP file is used too when no DXF could be downloaded, and says which file is missing', async () => {
  (db.tables.rfqs[0] as { parts_details: unknown[] }).parts_details = [part(1, 'Bracket', '3')];
  db.tables.rfq_files = [file(1, id(1), 'bracket.step'), file(2, id(1), 'views.dxf')];
  const box = await nesting({ 'views.dxf': null }, (t) => t.includes('Material to buy'));
  const lines = Array.from(box.querySelectorAll('li')).map((li) => li.textContent);
  expect(lines).toEqual(expect.arrayContaining(['Left out: views.dxf. The file could not be downloaded. Please try again.', 'Bracket: the flat pattern of bracket.step is on the sheets, not the DXF.']));
  expect(box.textContent).not.toContain('not in this result');
  expect(box.textContent).toMatch(/4Total Parts/);
});

it('names a part without a process, and a DXF that may be an old pattern of our own', async () => {
  const noProcess = { ...part(2, 'Lid', '2'), original_values: { process: '', material: 'steel' } };
  const certificate = { ...part(5, 'Material certificate', ''), original_values: { source: 'quality_document', document: 'material_certificate' } };
  (db.tables.rfqs[0] as { parts_details: unknown[] }).parts_details = [{ ...part(1, 'Bracket', '3'), original_values: { ...part(1, 'Bracket', '3').original_values, files: ['bracket.step'] } }, noProcess, part(3, 'Cover', '2'), certificate];
  db.tables.rfq_files = [{ ...file(1, id(1), 'bracket.dxf', 'application/dxf'), file_path: 'RFQ-1/part-bracket/bracket.dxf' }, file(2, id(2), 'lid.pdf'), file(3, id(3), 'cover.dxf')];
  const box = await nesting({ 'bracket.dxf': plate(80, 40), 'cover.dxf': plate(100, 50) }, (t) => t.includes('Material to buy'));
  expect(box.textContent).toContain('1 of 2 parts is not in this result');
  const lines = Array.from(box.querySelectorAll('li')).map((li) => li.textContent);
  expect(lines).toContain('Left out: Bracket. bracket.dxf looks like an old flat pattern of our own, and those can be wrong. If the customer sent it, upload it again.');
  expect(lines).toContain('Not in this result: Lid. It has no process, no DXF and no STEP file.');
  expect(lines.some((l) => l!.includes('certificate'))).toBe(false);
  expect(box.textContent).toMatch(/4Total Parts/);
});

it('says so when nothing is on the sheets', async () => {
  (db.tables.rfqs[0] as { parts_details: unknown[] }).parts_details = [part(1, 'Strip', '2')];
  db.tables.rfq_files = [file(1, id(1), 'strip.dxf')];
  const box = await nesting({ 'strip.dxf': plate(3200, 100) }, (t) => t.includes('Left out'));
  expect(box.querySelector('[role="alert"]')!.textContent).toBe('There is nothing on the sheets.Left out: Strip. It is 3200 x 100 mm. The largest sheet (3000 x 1500 mm) has room for 2990 x 1490 mm.');
  expect(box.textContent).not.toContain('Material to buy');
});

it('closing the nesting while a DXF is downloaded ends the download and frees the button', async () => {
  (db.tables.rfqs[0] as { parts_details: unknown[] }).parts_details = [part(3, 'Cover', '1')];
  db.tables.rfq_files = [file(4, id(3), 'cover.dxf')];
  const answer = globalThis.fetch;
  let ended = false;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => (String(url).endsWith('cover.dxf')
    ? new Promise((_ok, no) => init?.signal?.addEventListener('abort', () => { ended = true; no(init.signal!.reason); }))
    : answer(url, init)));
  const view = await show(createElement(RfqDetails), `/r/${RFQ}`, '/r/:id');
  const start = Array.from(view.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Nesting Layout')!;
  await act(async () => start.click());
  await flush(20);
  expect(start.disabled).toBe(true);
  await act(async () => document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
  expect(ended).toBe(true);
  expect(calls.filter((c) => c.url.includes('notifications') && c.body?.includes('"nest"'))).toEqual([]);
  expect([start.disabled, start.textContent?.trim()]).toEqual([false, 'Nesting Layout']);
});
