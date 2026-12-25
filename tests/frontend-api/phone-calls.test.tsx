// "Phone calls" in the RFQ inbox (src/components/rfq/PhoneCallList.tsx, roadmap WP 5.1).
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import PhoneCallList from '@/components/rfq/PhoneCallList';
import two from '../../workers/shared/test/fixtures/agent-api/PhoneCalls.two.json';
import { flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});

async function open(calls: () => Response): Promise<HTMLElement> {
  stubFetch((call) => (call.url.endsWith('/status') ? jsonResponse(200, { v: 1, ok: true, actions: ['decision', 'start', 'file'], principal: 'STAFF' }) : calls()));
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  mounted = await render(createElement(QueryClientProvider, { client }, createElement(PhoneCallList)));
  for (let i = 0; i < 5; i++) await flush(20);
  return mounted.container;
}

describe('PhoneCallList', () => {
  it('shows what the caller said, the number to call back and the stored files', async () => {
    const c = await open(() => jsonResponse(200, two));
    const rows = c.querySelectorAll('[data-testid=phone-call]');
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('a[href="tel:+302105550011"]')).not.toBeNull();
    expect(rows[0].querySelector('a[href="mailto:jane@example.test"]')).not.toBeNull();
    for (const t of ['Answered', 'Greek', '2 min', 'Example Works', 'Bracket', '200', 'Upload link sent', 'Which aluminium?', 'Listen', 'Read the notes']) expect(rows[0].textContent).toContain(t);
    expect(rows[1].textContent).toContain('Missed');
    expect(rows[1].textContent).toContain('Hidden number');
    expect(rows[1].querySelector('button')).toBeNull();
  });

  it('shows nothing without a call, and says so when the list cannot be read', async () => {
    expect((await open(() => jsonResponse(200, { v: 1, ok: true, calls: [], more: false }))).textContent).toBe('');
    await mounted!.unmount();
    expect((await open(() => jsonResponse(500, { error: 'server_error' }))).querySelector('[role=alert]')).not.toBeNull();
  });
});
