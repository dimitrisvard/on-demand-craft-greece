// A marketplace mail on the RFQ inbox and the cost button of its card (roadmap WP 6.1). Invented values.
import { createElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/integrations/supabase/client', () => import('./mocks/supabase-client'));

import { DraftCard } from '@/pages/dashboard/agent/DraftCard';
import { MarketplaceReading } from '@/pages/dashboard/agent/MarketplaceReading';
import { platformReading } from '../../workers/shared/src/business/marketplaces';
import { flush, render, type Mounted } from './helpers';

let mounted: Mounted | null = null;
afterEach(async () => { await mounted?.unmount(); mounted = null; });

const parsed = (o: Record<string, unknown> = {}) => platformReading({ marketplace: 'techpilot', inbound_email_id: 'm', unread: [], requests: [{ number: 'TP-1', title: 'Example <b>part</b>', facts: { material: 'S235', deadline: '05/06/2026' }, deadline: null, url: 'https://www.techpilot.com/r/1' }], ...o })!;

it('shows the requests as text, what could not be read in words, and the link', async () => {
  mounted = await render(createElement(MarketplaceReading, { reading: parsed({ unread: [{ entry: 2, reason: 'number_not_readable' }] }) }));
  const c = mounted.container;
  expect(c.textContent).toContain('Example <b>part</b>');
  expect(c.textContent).toContain('05/06/2026 (not read as a date)');
  expect(c.textContent).toContain('Entry 2: the request number does not look like one');
  expect(c.querySelector('a')!.getAttribute('href')).toBe('https://www.techpilot.com/r/1');
});

it('an unreadable mail says why; other parsed values are not a reading', async () => {
  mounted = await render(createElement(MarketplaceReading, { reading: parsed({ requests: [], problem: 'unknown_layout' }) }));
  expect(mounted.container.textContent).toContain('This mail could not be read');
  expect(mounted.container.textContent).toContain('the layout is not the one we know');
  expect([platformReading({ notices: [] }), platformReading(null), platformReading({ marketplace: 'toString', requests: [], unread: [] })]).toEqual([null, null, null]);
});

it('only a marketplace card has the cost button; it opens the request', async () => {
  const started: unknown[] = [];
  const api = { start: async (b: unknown) => { started.push(b); return { v: 1, ok: true, instance_id: 'rfq-1', created: true }; } };
  const card = (channel: string) => createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, createElement(Routes, null,
    createElement(Route, { path: '/', element: createElement(DraftCard, {
      run: { id: 'r', approval_token_sha256: 'x', output: { allowed_verbs: ['approve', 'edit', 'reject'] } }, api, onChanged: () => {},
      draft: { id: 'd-1', channel, title: 'T', subject: null, body: 'B', details: [], target: null, target_url: null, language: null, version: 1, expires_at: '2027-01-01T00:00:00Z' },
    } as never) }),
    createElement(Route, { path: '/dashboard/requests/:id', element: createElement('p', null, 'the request') }))));
  mounted = await render(card('reddit_reply'));
  expect(mounted.container.querySelector('[data-testid=ask-cost]')).toBeNull();
  await mounted.unmount();
  mounted = await render(card('techpilot_offer'));
  (mounted.container.querySelector('[data-testid=ask-cost]') as HTMLButtonElement).click();
  await flush(30);
  await flush(30);
  expect(started).toEqual([{ v: 1, kind: 'marketplace_request', draft_id: 'd-1' }]);
  expect(mounted.container.textContent).toContain('the request');
});
