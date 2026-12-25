// "Contacts from the chat" on the lead page (src/components/leads/ChatContactList.tsx, roadmap WP 3.2).
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ChatContactList from '@/components/leads/ChatContactList';
import { flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

const CONTACT = { id: '0b9f0c1e-8a53-4c0a-9d57-3a0f4a1c2b3d', email: 'jane@example.test', at: '2026-12-24T10:00:00+00:00', language: 'en', page: '/en/blog/walls', questions: ['How thin can aluminium walls be?', 'And in steel?'] };
let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});

async function open(contacts: () => Response): Promise<HTMLElement> {
  stubFetch((call) => (call.url.endsWith('/status') ? jsonResponse(200, { v: 1, ok: true, actions: ['decision', 'start', 'file'], principal: 'STAFF' }) : contacts()));
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  mounted = await render(createElement(QueryClientProvider, { client }, createElement(ChatContactList)));
  for (let i = 0; i < 5; i++) await flush(20);
  return mounted.container;
}

describe('ChatContactList', () => {
  it('shows address, page and questions', async () => {
    const c = await open(() => jsonResponse(200, { v: 1, ok: true, contacts: [CONTACT], more: false }));
    expect(c.querySelector('a[href="mailto:jane@example.test"]')?.textContent).toBe('jane@example.test');
    expect(c.querySelector('a[href="/en/blog/walls"]')).not.toBeNull();
    expect(c.textContent).toContain('And in steel?');
  });

  it('links a page of this site only', async () => {
    const c = await open(() => jsonResponse(200, { v: 1, ok: true, contacts: [{ ...CONTACT, page: '/\\evil.example/login' }], more: false }));
    expect([...c.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['mailto:jane@example.test']);
  });

  it('shows nothing without a contact, and says so when the list cannot be read', async () => {
    expect((await open(() => jsonResponse(200, { v: 1, ok: true, contacts: [], more: false }))).textContent).toBe('');
    await mounted!.unmount();
    expect((await open(() => jsonResponse(500, { error: 'server_error' }))).querySelector('[role=alert]')).not.toBeNull();
  });
});
