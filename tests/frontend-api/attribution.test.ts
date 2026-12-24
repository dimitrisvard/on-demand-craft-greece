// The browser side of the request source (src/lib/attribution.ts) and the channel label of the Requests list.
// Synthetic data only.
import { requestChannelLabel } from '@/components/dashboard/orders/requestChannels';

const load = async () => {
  vi.resetModules();
  return import('@/lib/attribution');
};

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
});

describe('first visit', () => {
  it('keeps the path without the query, the referring host and the campaign values', async () => {
    const { visitOf } = await load();
    const now = new Date('2026-12-24T10:00:00Z');
    expect(visitOf('https://www.micronshub.eu/de/blog/x?utm_source=news&gclid=abc_1&email=a%40b.example#c', 'https://www.google.com/search?q=secret', now))
      .toEqual({ landing_path: '/de/blog/x', referrer_host: 'www.google.com', utm_source: 'news', gclid: 'abc_1', first_seen_at: '2026-12-24T10:00:00.000Z' });
    expect(visitOf('https://www.micronshub.eu/en', 'https://www.micronshub.eu/de', now)).toEqual({ landing_path: '/en', first_seen_at: '2026-12-24T10:00:00.000Z' });
    expect(visitOf('https://www.micronshub.eu/en?gclid=' + 'a'.repeat(600), 'not a url', now)).toEqual({ landing_path: '/en', first_seen_at: '2026-12-24T10:00:00.000Z' });
  });

  it('the first page of the session wins, also after a reload', async () => {
    window.history.replaceState({}, '', '/de/first?utm_source=news');
    const a = await load();
    a.captureFirstVisit();
    window.history.replaceState({}, '', '/en/quote');
    expect(a.firstVisit()).toMatchObject({ landing_path: '/de/first', utm_source: 'news' });
    const b = await load();
    b.captureFirstVisit();
    expect(b.firstVisit()).toMatchObject({ landing_path: '/de/first', utm_source: 'news' });
  });

  it('blocked or broken storage never throws', async () => {
    sessionStorage.setItem('mh_first_visit', '{broken');
    window.history.replaceState({}, '', '/en/a');
    const a = await load();
    expect(a.firstVisit()).toBeUndefined();
    a.captureFirstVisit();
    expect(a.firstVisit()).toMatchObject({ landing_path: '/en/a' });
    vi.stubGlobal('sessionStorage', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
    const b = await load();
    b.captureFirstVisit();
    expect(b.firstVisit()).toMatchObject({ landing_path: '/en/a' });
  });
});

describe('requestChannelLabel', () => {
  it('shows the stored channel, else what the request itself tells', () => {
    expect(requestChannelLabel('techpilot', 'web', [])).toBe('Techpilot');
    expect(requestChannelLabel('new_channel', 'web', [])).toBe('new channel');
    expect(requestChannelLabel(undefined, 'email', [])).toBe('E-mail');
    expect(requestChannelLabel(undefined, 'web', [{ original_values: {} }])).toBe('Web form');
    expect(requestChannelLabel(undefined, 'web', [])).toBe('Manual');
  });
});
