// The browser side of the request source (src/lib/attribution.ts) and the channel label of the Requests list.
// Synthetic data only.
import { requestChannelLabel } from '@/components/dashboard/orders/requestChannels';

const load = async () => {
  vi.resetModules();
  return import('@/lib/attribution');
};

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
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

  it('after consent the first page of the session wins, also after a reload', async () => {
    localStorage.setItem('cookie_consent_choice', 'accepted');
    window.history.replaceState({}, '', '/de/first?utm_source=news');
    const a = await load();
    a.captureFirstVisit();
    window.history.replaceState({}, '', '/en/quote');
    expect(a.firstVisit()).toMatchObject({ landing_path: '/de/first', utm_source: 'news' });
    const b = await load();
    b.captureFirstVisit();
    expect(b.firstVisit()).toMatchObject({ landing_path: '/de/first', utm_source: 'news' });
  });

  it('without consent nothing is stored and neither campaign values nor the click id are sent', async () => {
    window.history.replaceState({}, '', '/de/first?utm_source=news&gclid=abc_1');
    const a = await load();
    a.captureFirstVisit();
    for (const choice of [null, 'declined']) {
      if (choice) localStorage.setItem('cookie_consent_choice', choice);
      a.applyVisitConsent();
      expect(sessionStorage.length).toBe(0);
      expect(a.firstVisit()).toEqual({ landing_path: '/de/first', first_seen_at: expect.any(String) });
    }
  });

  it('accepting on a later page keeps the first page; declining afterwards removes it again', async () => {
    window.history.replaceState({}, '', '/de/first?gclid=abc_1');
    const a = await load();
    a.captureFirstVisit();
    window.history.replaceState({}, '', '/en/quote');
    localStorage.setItem('cookie_consent_choice', 'accepted');
    a.applyVisitConsent();
    expect(a.firstVisit()).toMatchObject({ landing_path: '/de/first', gclid: 'abc_1' });
    expect(sessionStorage.getItem('mh_first_visit')).toContain('abc_1');
    localStorage.setItem('cookie_consent_choice', 'declined');
    expect(a.firstVisit()).not.toHaveProperty('gclid');
    const b = await load(); // a page load with a leftover entry
    b.captureFirstVisit();
    expect([b.firstVisit()?.landing_path, sessionStorage.length]).toEqual(['/en/quote', 0]);
  });

  it('a click id that only the referrer of our own site still holds counts after consent, and is stored only then', async () => {
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(`${window.location.origin}/de?gclid=abc_1&utm_source=google`);
    window.history.replaceState({}, '', '/en/quote');
    const a = await load();
    a.captureFirstVisit();
    expect([a.firstVisit(), sessionStorage.length]).toEqual([{ landing_path: '/en/quote', first_seen_at: expect.any(String) }, 0]);
    localStorage.setItem('cookie_consent_choice', 'accepted');
    a.applyVisitConsent();
    expect(a.firstVisit()).toMatchObject({ landing_path: '/en/quote', gclid: 'abc_1', utm_source: 'google' });
  });

  it('blocked or broken storage never throws', async () => {
    localStorage.setItem('cookie_consent_choice', 'accepted');
    sessionStorage.setItem('mh_first_visit', '{broken');
    window.history.replaceState({}, '', '/en/a');
    const a = await load();
    expect(a.firstVisit()).toBeUndefined();
    a.captureFirstVisit();
    expect(a.firstVisit()).toMatchObject({ landing_path: '/en/a' });
    const blocked = () => { throw new Error('blocked'); };
    for (const name of ['sessionStorage', 'localStorage']) vi.stubGlobal(name, { getItem: blocked, setItem: blocked, removeItem: blocked });
    const b = await load();
    b.captureFirstVisit();
    expect(b.firstVisit()).toMatchObject({ landing_path: '/en/a' });
    vi.unstubAllGlobals();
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
