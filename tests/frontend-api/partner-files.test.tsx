// The order page of a production partner: the zip of all part files, the single drawing, and no word of the customer. The
// page, the helpers and the file API client are the real ones; the site answers /api/s3 and /api/file. Every value is synthetic.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { initReactI18next } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import i18next from 'i18next';
import JSZip from 'jszip';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ tables: {} as Record<string, Array<Record<string, unknown>>>, asked: {} as Record<string, string>, broken: '' }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { access_token: 'partner-session' } }, error: null }) },
    from: (table: string) => {
      let rows = db.tables[table] ?? [];
      let columns = '*';
      // Only the columns that were asked for come back, as from the database.
      const answer = () => rows.map((r) => (columns === '*' ? r : Object.fromEntries(columns.split(',').map((c) => [c.trim(), r[c.trim()]]))));
      const failed = () => (db.broken === table ? { data: null, error: { message: 'no answer' } } : null);
      const q: Record<string, unknown> = {};
      q.select = (c: string) => { columns = c; db.asked[table] = c; return q; };
      q.eq = (key: string, value: unknown) => { rows = rows.filter((r) => r[key] === value); return q; };
      q.single = async () => failed() ?? (rows[0] ? { data: answer()[0], error: null } : { data: null, error: { message: 'no rows' } });
      q.then = (done: (v: unknown) => unknown) => Promise.resolve(failed() ?? { data: answer(), error: null }).then(done);
      return q;
    },
  },
}));
const messages = vi.hoisted(() => [] as Array<{ title: string; description?: string; variant?: string }>);
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (m: { title: string }) => messages.push(m) }) }));
vi.mock('@/components/shared/OrderUpdatesPanel', () => ({ default: () => null }));
vi.mock('@/components/ThreeDViewerModal', () => ({ default: (p: { open: boolean; fileName: string }) => (p.open ? createElement('div', { 'data-viewer': p.fileName }) : null) }));

import PartnerOrderDetailPage from '@/pages/partner/PartnerOrderDetailPage';
import { act, captureAnchorClicks, flush, jsonResponse, render, stubFetch, stubObjectUrls, type Mounted } from './helpers';

const RFQ = 'e7000000-0000-4000-8000-000000000001';
const ORDER = 'e7000000-0000-4000-8000-000000000002';
const CUSTOMER = /acme|akropolis|papadop|example\.test|987\.65|purchase/i;
const NAMES = ['part-1-file-1.step', 'part-1-file-2.pdf', 'part-2-file-1.dxf'];
const ZIP_NAME = 'PO-E7000000-part-files.zip';

const stored = (n: number, part_id: string | null, file_name: string, more: Row = {}): Row =>
  ({ id: `f${n}`, rfq_id: RFQ, part_id, file_name, file_path: `RFQ-1/f${n}`, file_type: '', source: 'web', created_at: `2026-12-29T09:00:0${n}Z`, ...more });

let mounted: Mounted | null = null;
let urls: ReturnType<typeof stubObjectUrls>;
let clicks: ReturnType<typeof captureAnchorClicks>;
let net: ReturnType<typeof stubFetch>;
/** Keys the site refuses to give a link for, and keys whose content it cannot send. */
let refused: string[];
let unreadable: string[];

beforeAll(() => i18next.use(initReactI18next).init({ lng: 'en', interpolation: { escapeValue: false }, resources: { en: { translation: JSON.parse(readFileSync('src/locales/en/translation.json', 'utf8')) } } }));
beforeEach(() => {
  messages.length = 0;
  for (const kind of ['log', 'error'] as const) vi.spyOn(console, kind).mockImplementation(() => undefined);
  [refused, unreadable, db.asked, db.broken] = [[], [], {}, ''];
  urls = stubObjectUrls();
  clicks = captureAnchorClicks();
  net = stubFetch(({ url, body }) => {
    if (url.startsWith('/api/s3?action=presign-download')) {
      const { key } = JSON.parse(body ?? '{}') as { key: string };
      return refused.includes(key) ? jsonResponse(403, { error: 'forbidden' }) : jsonResponse(200, { url: `https://store.test/${key}`, viewUrl: `/api/file/${key}`, downloadUrl: `/api/file/${key}?download` });
    }
    const key = url.replace('/api/file/', '');
    return unreadable.includes(key) ? new Response('', { status: 502 }) : new Response(`content of ${key}`);
  });
  const parts = [
    { id: 'p1', product_name: 'Bracket', quantity: 4, original_values: { files: ['Acme bracket.step', 'Acme drawing.pdf'] } },
    { id: 'doc', product_name: 'Report', quantity: 1, original_values: { source: 'quality_document', document: 'dimensional_report' } },
    { id: 'p2', product_name: 'Plate', quantity: 1, original_values: { files: ['Acme bracket.dxf'] } },
  ];
  db.tables = {
    orders: [{ id: ORDER, rfq_id: RFQ, title: 'PO-29122026-1', status: 'new', production_status: 'pending', currency: 'EUR', total_amount: 100, delivery_date: '2027-01-29T12:00:00Z', sale_net: 987.65, customer_id: 'c1' }],
    rfqs: [{ id: RFQ, rfq_number: 'RFQ-1', company_name: 'Acme Ltd', contact_name: 'M. Papadopoulou', contact_email: 'buyer@example.test', address: 'Akropolis Street 1', total_amount: 987.65, parts_details: parts }],
    rfq_files: [
      stored(3, 'p2', 'Acme bracket.dxf', { file_type: 'application/dxf' }), stored(2, 'p1', 'Acme drawing.PDF'), stored(1, 'p1', 'Acme bracket.step'),
      stored(4, 'p1', 'Acme bracket.dxf', { file_type: 'application/dxf' }), // the old pattern of our nesting
      stored(5, null, 'Purchase order Acme Ltd.pdf'),
    ],
  };
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  urls.restore();
});

async function show(): Promise<HTMLElement> {
  mounted = await render(createElement(MemoryRouter, { initialEntries: [`/p/${ORDER}`] },
    createElement(Routes, null, createElement(Route, { path: '/p/:id', element: createElement(PartnerOrderDetailPage) }))));
  for (let i = 0; i < 5; i++) await act(async () => flush());
  return mounted.container;
}
const button = (text: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === text);
const zipButton = () => button('Download all part files (ZIP)');
async function click(el: HTMLElement | undefined): Promise<void> {
  await act(async () => el!.click());
  for (let i = 0; i < 100 && zipButton()?.disabled; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}
const keysAsked = () => net.calls.filter((c) => c.url.startsWith('/api/s3')).map((c) => (JSON.parse(c.body!) as { key: string }).key).sort();

describe('the zip of all part files', () => {
  it('holds every file of the parts, under the names the page shows, read through the site', async () => {
    const page = await show();
    const shown = Array.from(page.querySelectorAll('li')).map((li) => li.textContent).filter((x) => x?.startsWith('part-'));
    expect(shown).toEqual(NAMES);
    await click(zipButton());

    expect(clicks.map((c) => c.download)).toEqual([ZIP_NAME]);
    const zip = await JSZip.loadAsync(await (urls.create.mock.calls[0] as unknown as [Blob])[0].arrayBuffer());
    expect(Object.keys(zip.files)).toEqual(NAMES);
    expect(await Promise.all(NAMES.map((n) => zip.file(n)!.async('string')))).toEqual(['content of RFQ-1/f1', 'content of RFQ-1/f2', 'content of RFQ-1/f3']);
    expect(net.calls.every((c) => /^\/api\/(s3\?|file\/)/.test(c.url))).toBe(true);
    expect(messages).toEqual([{ title: 'ZIP saved', description: 'Files: 3' }]);
    expect(zipButton()!.disabled).toBe(false);
  });

  it('nothing of the customer: no name, address or price, no other file, no old flat pattern of ours', async () => {
    await show();
    await click(zipButton());
    // The purchase order (f5) and the old pattern (f4) are never asked for.
    expect(keysAsked()).toEqual(['RFQ-1/f1', 'RFQ-1/f2', 'RFQ-1/f3']);
    const bytes = await (urls.create.mock.calls[0] as unknown as [Blob])[0].text();
    for (const text of [bytes, clicks[0].download, document.body.innerHTML, JSON.stringify(messages)]) expect(text).not.toMatch(CUSTOMER);
    // They do not come to the browser of the partner either.
    expect(db.asked.rfqs).toBe('parts_details');
    expect(db.asked.orders).not.toMatch(/\*|sale|customer|description/);
  });

  it.each([
    ['cannot be read', () => { unreadable = ['RFQ-1/f2']; }],
    ['is refused by the server', () => { refused = ['RFQ-1/f2']; }],
  ])('a file that %s is named, and no zip is saved', async (_what, breakIt) => {
    await show();
    breakIt();
    await click(zipButton());
    expect(clicks).toEqual([]);
    expect(urls.create).not.toHaveBeenCalled();
    expect(messages).toEqual([{ title: 'No ZIP was made', description: 'Could not be downloaded: part-1-file-2.pdf', variant: 'destructive' }]);
    // The button works again, and the next zip is complete.
    [refused, unreadable] = [[], []];
    await click(zipButton());
    expect(clicks.map((c) => c.download)).toEqual([ZIP_NAME]);
  });

  it('a file stored while the page was open is in the zip', async () => {
    await show();
    db.tables.rfq_files.push(stored(6, 'p2', 'Acme cover.step'));
    await click(zipButton());
    const zip = await JSZip.loadAsync(await (urls.create.mock.calls[0] as unknown as [Blob])[0].arrayBuffer());
    expect(Object.keys(zip.files)).toEqual([...NAMES, 'part-2-file-2.step']);
  });

  it('no button when the parts have no file; when the list cannot be read, a click says so', async () => {
    const all = db.tables.rfq_files;
    db.tables.rfq_files = all.slice(3);
    await show();
    expect(document.body.textContent).toContain('Bracket');
    expect(zipButton()).toBeUndefined();
    await mounted!.unmount();

    db.tables.rfq_files = all;
    db.broken = 'rfq_files';
    await show();
    await click(zipButton());
    expect(messages).toEqual([{ title: 'No ZIP was made', description: 'That did not work. Please try again.', variant: 'destructive' }]);
    expect(clicks).toEqual([]);
    db.broken = '';
    await click(zipButton());
    expect(clicks.map((c) => c.download)).toEqual([ZIP_NAME]);
  });
});

it('the drawing and the 3D model carry the neutral name too; "Production documents" is gone', async () => {
  const page = await show();
  expect(page.textContent).not.toContain('Production documents');
  // Every button left on the page does something: nothing is offered as a PDF or as labels.
  expect(Array.from(page.querySelectorAll('button')).map((b) => b.textContent?.trim()).filter((x) => /PDF|Labels/.test(x ?? ''))).toEqual([]);
  await click(button('Download the drawing'));
  await act(async () => flush());
  expect(clicks.map((c) => c.download)).toEqual(['part-1-file-2.pdf']);
  await click(button('View the 3D model'));
  for (let i = 0; i < 5; i++) await act(async () => flush());
  expect(document.querySelector('[data-viewer]')?.getAttribute('data-viewer')).toBe('part-1-file-1.step');
});
