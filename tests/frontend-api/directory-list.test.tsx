// "Supplier directories" on the lead page (src/components/leads/DirectoryList.tsx, roadmap WP 6.3).
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DirectoryList from '@/components/leads/DirectoryList';
import { flush, jsonResponse, render, stubFetch, type RecordedCall, type Mounted } from './helpers';

const ENTRY = {
  id: '0b9f0c1e-8a53-4c0a-9d57-3a0f4a1c2b3d', name: 'Example directory', country: 'SE', language: 'sv', status: 'submitted', url: 'https://directory.example.com/register',
  site_url: 'https://www.micronshub.eu/sv?utm_source=example', text: 'Microns Hub', submitted_at: '2026-12-24T10:00:00+00:00', listing_url: null, link_state: null, link_checked_at: null, created_at: '2026-12-23T10:00:00+00:00',
};
let mounted: Mounted | null = null;
let calls: RecordedCall[] = [];
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});

async function open(listings: unknown[]): Promise<HTMLElement> {
  calls = [];
  stubFetch((call) => {
    calls.push(call);
    if (call.url.endsWith('/status')) return jsonResponse(200, { v: 1, ok: true, actions: ['decision', 'start', 'file'], principal: 'STAFF' });
    if (call.url.endsWith('/start')) return jsonResponse(200, { v: 1, ok: true, instance_id: ENTRY.id, created: false });
    return jsonResponse(200, { v: 1, ok: true, listings });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  mounted = await render(createElement(QueryClientProvider, { client }, createElement(DirectoryList)));
  for (let i = 0; i < 5; i++) await flush(20);
  return mounted.container;
}
const button = (c: HTMLElement, text: string) => [...c.querySelectorAll('button')].find((b) => b.textContent === text);

describe('DirectoryList', () => {
  it('shows nothing without an entry', async () => {
    expect((await open([])).textContent).toBe('');
  });

  it('a submitted entry: its page, and an address before it can be marked as listed', async () => {
    const c = await open([ENTRY]);
    expect(c.querySelector('a[href="https://directory.example.com/register"]')?.textContent).toBe('Open the directory');
    expect(button(c, 'Mark as listed')?.disabled).toBe(true);
    button(c, 'Not listed')!.click();
    await flush(20);
    const sent = calls.find((x) => x.url.endsWith('/start'))!;
    expect(JSON.parse(String(sent.body))).toEqual({ v: 1, kind: 'directory_listing', listing_id: ENTRY.id, status: 'declined' });
  });

  it('a waiting one has no buttons here: its card decides; a script address is no link', async () => {
    const c = await open([{ ...ENTRY, status: 'proposed', submitted_at: null, url: 'javascript:alert(1)' }]);
    expect(c.querySelectorAll('button')).toHaveLength(0);
    expect([...c.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/dashboard/approvals']);
  });

  it('a listed one says what the last look found', async () => {
    const c = await open([{ ...ENTRY, status: 'listed', listing_url: 'https://directory.example.com/us', link_state: 'gone', link_checked_at: '2026-12-28T05:50:00+00:00' }]);
    expect(c.textContent).toContain('page no longer there');
    expect(c.querySelector('a[href="https://directory.example.com/us"]')?.textContent).toBe('Our entry');
  });

  it('an entry that is there without our address, as the free form has it, is no problem', async () => {
    const c = await open([{ ...ENTRY, status: 'listed', listing_url: 'https://directory.example.com/us', link_state: 'named', link_checked_at: '2026-12-28T05:50:00+00:00' }]);
    expect(c.textContent).toContain('entry found; a free entry shows no address here');
    expect(c.querySelector('.text-mh-problem')).toBeNull();
  });
});
