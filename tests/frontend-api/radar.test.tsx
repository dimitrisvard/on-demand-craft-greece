// The page "Radar" (src/pages/dashboard/RadarPage.tsx, roadmap WP 10.2): the list, its filters, and words of a public
// notice as text only. The database client is a fake.
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RadarList } from '@/pages/dashboard/RadarPage';
import { act, flush, render, type Mounted } from './helpers';

const fake = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, error: null as unknown, reads: [] as unknown[] }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      let rows = fake.rows;
      const q: Record<string, unknown> = {
        in: (c: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[c]))), q),
        then: (ok: (a: unknown) => unknown) => Promise.resolve(fake.error ? { data: null, error: fake.error } : { data: rows, error: null }).then(ok),
      };
      fake.reads.push(table);
      for (const m of ['select', 'order', 'limit']) q[m] = () => q;
      return q;
    },
  },
}));

const row = (id: string, o: Record<string, unknown> = {}) => ({
  id, source: 'ted_awards', source_url: 'https://ted.europa.eu/en/notice/-/detail/1-2027', company_name: `Maker ${id}`, country: 'FR', website: 'https://maker.example/', what: { en: 'Hospital beds' }, title: 'Lits',
  place: 'Lyon', event_on: '2027-01-12', published_on: '2027-01-20', value_amount: '1250000', value_currency: 'EUR', status: 'shortlisted', status_reason: null, ...o,
});
let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  Object.assign(fake, { rows: [], error: null, reads: [] });
});
async function open() {
  mounted = await render(createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, createElement(RadarList)));
  await flush(20);
  return mounted.container;
}
const cards = (c: HTMLElement) => [...c.querySelectorAll('[data-testid=radar-company] h2')].map((x) => x.textContent);
async function choose(c: HTMLElement, id: string, value: string) {
  const s = c.querySelector<HTMLSelectElement>(`#${id}`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(s, value);
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await flush(20);
}

describe('Radar', () => {
  it('shows company, country, what was won, date, value, status and the link to the notice', async () => {
    fake.rows = [row('1')];
    const c = await open();
    expect(fake.reads).toEqual(['radar_companies']);
    for (const t of ['Maker 1', 'France', 'Public contracts won', 'Hospital beds, Lyon, 12 January 2027', 'Value: 1,250,000 EUR', 'On the shortlist', 'Source: TED']) expect(c.textContent).toContain(t);
    expect([...c.querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Open the notice', 'https://ted.europa.eu/en/notice/-/detail/1-2027'], ['Website', 'https://maker.example/']]);
  });

  it('filters by country and source, and shows on request what was left out, with the reason', async () => {
    fake.rows = [row('1'), row('2', { country: 'SE' }), row('3', { status: 'filtered', status_reason: 'trader' })];
    const c = await open();
    expect(cards(c)).toEqual(['Maker 1', 'Maker 2']);
    await choose(c, 'radar-country', 'SE');
    expect(cards(c)).toEqual(['Maker 2']);
    await choose(c, 'radar-country', '');
    await choose(c, 'radar-source', 'ted_awards');
    expect(cards(c)).toHaveLength(2);
    await choose(c, 'radar-show', 'all');
    expect(cards(c)).toHaveLength(3);
    expect(c.textContent).toContain('Left out: sells, rents or services goods of others');
  });

  it('hostile values stay text, and only https addresses become links', async () => {
    fake.rows = [row('1', { title: '<img src=x onerror=alert(1)>', website: 'javascript:alert(1)', source_url: 'http://x.example' })];
    const c = await open();
    expect(c.querySelector('img')).toBeNull();
    expect(c.querySelectorAll('a')).toHaveLength(0);
  });

  it('says so when the list is empty or cannot be read', async () => {
    expect((await open()).textContent).toContain('No company yet');
    await mounted!.unmount();
    fake.error = { message: 'secret detail' };
    const c = await open();
    expect(c.querySelector('[role=alert]')?.textContent).toContain('could not be read');
    expect(c.textContent).not.toContain('secret');
  });
});
