// QA report of 28 December 2026: "Download All" gives every file or names the missing one (P0-1), and "Start quote" is off
// with a way to the switch while automatic quotes are off (P1-6). 3D printing is offered in plastics and resins only (P1-9).
import { readdirSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import JSZip from 'jszip';
import { flush, render, type Mounted } from './helpers';

const db = vi.hoisted(() => ({ flags: [] as { key: string; enabled: boolean }[] }));
vi.mock('@/utils/awsS3Storage', () => ({ getSignedUrl: async (path: string) => `https://site.test/api/file/${path}` }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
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
