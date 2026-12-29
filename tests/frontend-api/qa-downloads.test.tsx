// QA report of 28 December 2026: "Download All" gives every file or names the missing one (P0-1), and "Start quote" is off
// with a way to the switch while automatic quotes are off (P1-6). 3D printing is offered in plastics and resins only (P1-9).
import { readdirSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import JSZip from 'jszip';
import { captureAnchorClicks, flush, render, stubObjectUrls, type Mounted } from './helpers';

const db = vi.hoisted(() => ({ files: [] as Record<string, string>[], stored: [] as Record<string, unknown>[], flags: [] as { key: string; enabled: boolean }[] }));
vi.mock('@/utils/awsS3Storage', () => ({ getSignedUrl: async (path: string) => `https://site.test/api/file/${path}`, uploadFileToS3: async (file: File, folder: string) => `${folder}/${file.name}` }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => ({ insert: async (row: Record<string, unknown>) => { db.stored.push(row); return { error: null }; }, select: (columns: string) => ({ eq: async () => ({ data: db.files.map((f) => Object.fromEntries(columns.split(', ').map((c) => [c, f[c]]))), error: null }) }) }) } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u' }, loading: false, isAdmin: () => true }) }));
vi.mock('@/components/dashboard/PersistentDashboardLayout', () => ({ default: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/utils/agentApi', async (original) => ({ ...(await original<object>()), useAgentApi: () => ({ data: { available: true, client: { status: { principal: 'STAFF' } } } }) }));
vi.mock('@/lib/agentDb', async (original) => ({
  ...(await original<object>()),
  agentQueries: {
    listPendingApprovals: async () => [],
    listRfqsWithoutQuote: async () => [{ id: 'r1', rfq_number: 'RFQ-1', company_name: 'Example', status: 'draft' }],
    listFlags: async () => db.flags,
  },
}));

import ApprovalsPage from '@/pages/dashboard/ApprovalsPage';
import { downloadAllRfqFiles, uploadRfqFile } from '@/utils/rfqFileStorage';
import { zipStoredFiles } from '@/utils/zipFiles';
import { METAL_3D_PRINTING } from '@/components/quote-form/quoteOptions';

let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

describe('Download All (P0-1)', () => {
  const files = ['a.step', 'b.stl', 'c.dxf', 'd.pdf', 'e.png', 'f.step'].map((name) => ({ path: `p-${name}`, name }));

  it('six files give six readable files', async () => {
    vi.stubGlobal('fetch', async (url: string) => new Response(`content of ${url}`));
    const zip = await JSZip.loadAsync(await (await zipStoredFiles(files)).arrayBuffer());
    expect(Object.keys(zip.files)).toEqual(files.map((f) => f.name));
    for (const f of files) expect(await zip.file(f.name)!.async('string')).toBe(`content of https://site.test/api/file/${f.path}`);
  });

  it('a file that cannot be read is named and no zip is made', async () => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('b.stl')) throw new TypeError('Failed to fetch');
      return new Response('x', { status: url.endsWith('d.pdf') ? 404 : 200 });
    });
    await expect(zipStoredFiles(files)).rejects.toMatchObject({ names: ['b.stl', 'd.pdf'], message: expect.stringContaining('b.stl, d.pdf') });
  });

  it('the zip of a request or an order holds what the customer sent, not a flat pattern our own nesting once stored', async () => {
    vi.stubGlobal('fetch', async () => new Response('x'));
    const [urls, clicks] = [stubObjectUrls(), captureAnchorClicks()];
    const row = (file_name: string, file_type = '', source = 'web') => ({ file_name, file_type, source, file_path: `R/RFQ-1/${file_name}` });
    db.files = [row('a.step'), row('a.dxf', 'application/dxf'), row('b.stp'), row('b.dxf', 'application/dxf', 'email'), row('c.step'), row('c.dxf', 'application/dxf')];
    expect(await downloadAllRfqFiles('r', 'RFQ-1', [{ original_values: { files: ['c.step', 'c.dxf'] } }])).toBe(5);
    const zip = await JSZip.loadAsync(await (urls.create.mock.calls.at(-1) as unknown as [Blob])[0].arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual(['a.step', 'b.dxf', 'b.stp', 'c.dxf', 'c.step']);
    expect(clicks[0].download).toBe('RFQ-1-Files.zip');
    urls.restore();
  });

  it('a DXF of the same name sent for another part does not bring the old pattern back into the zip', async () => {
    const read: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => { read.push(url.slice(url.lastIndexOf('/') + 1)); return new Response('x'); });
    const urls = stubObjectUrls();
    captureAnchorClicks();
    const row = (part_id: string, file_name: string, path: string) => ({ part_id, file_name, file_path: path, file_type: 'application/dxf', source: 'web' });
    db.files = [row('p1', 'bracket.step', 'model'), row('p1', 'bracket.dxf', 'ours'), row('p2', 'bracket.dxf', 'sent')];
    expect(await downloadAllRfqFiles('r', 'RFQ-1', [{ id: 'p1', original_values: { files: ['bracket.step'] } }, { id: 'p2', original_values: { files: ['bracket.dxf'] } }])).toBe(2);
    expect(read.sort()).toEqual(['model', 'sent']);
    urls.restore();
  });
});

it('a DXF is stored with a type that no old pattern of ours has, whatever the computer calls it', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  db.stored = [];
  for (const [name, type] of [['bracket.dxf', 'application/dxf'], ['PLATE.DXF', ''], ['bracket.step', ''], ['plan.pdf', 'application/pdf']]) {
    expect(await uploadRfqFile(new File(['x'], name, { type }), 'r', 'p1')).toMatchObject({ success: true });
  }
  expect(db.stored.map((row) => [row.file_name, row.part_id, row.file_type])).toEqual([
    ['bracket.dxf', 'p1', 'image/vnd.dxf'], ['PLATE.DXF', 'p1', 'image/vnd.dxf'], ['bracket.step', 'p1', 'application/octet-stream'], ['plan.pdf', 'p1', 'application/pdf'],
  ]);
});

describe('Start quote (P1-6)', () => {
  const open = async (enabled: boolean) => {
    db.flags = [{ key: 'agent.quote', enabled }];
    const client = new QueryClient();
    mounted = await render(createElement(QueryClientProvider, { client }, createElement(MemoryRouter, null, createElement(ApprovalsPage))));
    for (let i = 0; i < 5; i++) await flush();
    const button = [...mounted.container.querySelectorAll('button')].find((b) => b.textContent === 'Start quote')!;
    return { button, notice: mounted.container.querySelector('[data-testid="quotes-off"]') };
  };

  it('is disabled with the reason while the switch is off, and works when it is on', async () => {
    const off = await open(false);
    expect(off.button.disabled).toBe(true);
    expect(off.notice?.textContent).toContain('price rules');
    await mounted!.unmount();
    const on = await open(true);
    expect([on.button.disabled, on.notice]).toEqual([false, null]);
  });
});

it('3D printing: no text offers metal while the form does not (P1-9)', () => {
  expect(METAL_3D_PRINTING).toBe(false);
  const metal = /met[aá]l|métal|metaal|\bkov|fém/i;
  const languages = readdirSync('src/locales');
  expect(languages).toHaveLength(14);
  for (const lang of languages) expect(JSON.parse(readFileSync(`src/locales/${lang}/translation.json`, 'utf8')).mh_svc_3dp_desc, lang).not.toMatch(metal);
  const materials = [...readFileSync('middleware/labels/servicePageLabels.ts', 'utf8').matchAll(/'3d-printing': \{ bestFor: "[^"]*", materials: "([^"]*)"/g)].map((m) => m[1]);
  expect(materials).toHaveLength(14);
  for (const text of materials) expect(text).not.toMatch(metal);
});
