// Connect Google in Settings and the weekly report in the SEO Console (roadmap WP 7.2): only administrators see the card, it
// names every permission, a result counts from our own origins only, and a search is shown as text. The API is a fake.
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import GoogleConnectionCard, { resultLines } from '@/components/dashboard/GoogleConnectionCard';
import { ReportView, type ReportRow } from '@/components/seo-console/WeeklyReport';
import { permissionsOf, requestedScopes, type GoogleStatus } from '../../workers/shared/src/google/permissions';
import { act, flush, render, type Mounted } from './helpers';

const api = vi.hoisted(() => ({ status: 200, body: null as unknown, asked: [] as string[], opened: [] as string[] }));
vi.mock('@/utils/apiAuth', () => ({
  fetchWithAuth: async (url: string) => { api.asked.push(url); return new Response(JSON.stringify(api.body), { status: api.status }); },
  isTrustedMessageOrigin: (o: string) => o === 'https://www.micronshub.eu',
  openAuthorizedPopup: (url: string) => { api.opened.push(url); return {}; },
}));

const STATUS: GoogleStatus = {
  ready: true,
  mailboxes: [{ email: 'box@example.test', active: false, connected: true, permissions: permissionsOf('gmail', 'https://www.googleapis.com/auth/gmail.send') }],
  search_console: { connected: true, site: 'sc-domain:micronshub.eu', account: null, changed_at: '2026-12-01T00:00:00+00:00', permissions: null },
  last_report: { iso_week: '2026-W52', state: 'reconnect_needed', at: '2026-12-21T05:31:00+00:00' },
};
let mounted: Mounted | null = null;
beforeEach(() => Object.assign(api, { status: 200, body: STATUS, asked: [], opened: [] }));
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});
const show = async (node: React.ReactElement) => {
  mounted = await render(createElement(MemoryRouter, null, node));
  await flush(20);
};
const text = () => document.body.textContent ?? '';
const button = () => Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent === 'Connect Google') as HTMLButtonElement | undefined;

describe('Connect Google', () => {
  it('is not there for somebody who is no administrator', async () => {
    api.status = 403;
    await show(createElement(GoogleConnectionCard));
    expect(text()).toBe('');
  });

  it('shows allowed and missing permissions, the last report, and opens the sign-in for everything', async () => {
    await show(createElement(GoogleConnectionCard));
    expect(text()).toContain('Send mail: allowed.');
    expect(text()).toContain('Read mail: not allowed.');
    expect(text()).toContain('Connected before permissions were recorded');
    expect(text()).toContain('Last weekly report, 2026-W52: Google asks for a new sign-in.');
    await act(async () => button()!.click());
    expect(api.opened).toEqual(['/api/marketing?action=google-auth&step=authorize&connect=all']);
  });

  it('a result from another origin is ignored; our own is shown and the status read again', async () => {
    await show(createElement(GoogleConnectionCard));
    const post = (origin: string) => act(async () => { window.dispatchEvent(new MessageEvent('message', { origin, data: { type: 'google-oauth-success', email: 'x', search_console: 'connected', mailbox: 'permission_missing' } })); });
    await post('https://evil.example');
    expect([api.asked.length, text().includes('Search Console: connected')]).toEqual([1, false]);
    await post('https://www.micronshub.eu');
    await flush(20);
    expect(api.asked).toHaveLength(2);
    expect(text()).toContain('Search Console: connected');
    expect(text()).toContain('Gmail: A permission was not ticked');
  });

  it('without a Google client the button is off', async () => {
    api.body = { ...STATUS, ready: false };
    await show(createElement(GoogleConnectionCard));
    expect(button()!.disabled).toBe(true);
  });

  it('an error code is shown without anything else in it', () => {
    expect(resultLines({ type: 'google-oauth-error', error: '<img src=x>' })[0].text).toBe('Google could not be connected (imgsrcx).');
    expect(requestedScopes('all').split(' ')).toHaveLength(3);
  });
});

describe('weekly report', () => {
  const row = (o: Partial<ReportRow> = {}): ReportRow => ({
    iso_week: '2026-W52', state: 'ok', period_start: '2026-11-21', period_end: '2026-12-18',
    summary: {
      clicks: 1, impressions: 2000, clicks_before: 0, impressions_before: 900, queries: 1,
      index: { known: 4, indexed: 3, not_indexed: 1, not_checked: 0, checked_now: 1, reasons: [{ reason: 'Crawled - currently not indexed', pages: 1 }], examples: [] },
      rising: [], near: [{ page: '/en/blog/a', impressions: 500, clicks: 1, position: 9.1, query: '<b>https</b>', outcome: 'recent' }],
    },
    ...o,
  });

  it('shows a search as text', async () => {
    await show(createElement(ReportView, { row: row() }));
    expect(text()).toContain('Search: <b>https</b>');
    expect(text()).toContain('Had a proposal in the last 8 weeks');
    expect(text()).toContain('2,000');
    expect(document.body.querySelectorAll('b, a')).toHaveLength(0);
  });

  it('a refused week says what to do', async () => {
    await show(createElement(ReportView, { row: row({ state: 'not_connected', summary: {} }) }));
    expect(text()).toContain('Google is not connected.');
    expect(document.body.querySelector('a')?.getAttribute('href')).toBe('/dashboard/settings?tab=integrations');
  });
});
