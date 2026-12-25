// The page "Radar" (src/pages/dashboard/RadarPage.tsx, roadmap WP 10.2 and 10.3): the list, its filters, and words of a public
// notice as text only; trade fairs with their import. The database client is a fake.
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fileText } from '@/components/radar/FairsPanel';
import { RadarContent, RadarList } from '@/pages/dashboard/RadarPage';
import type { FairsAnswer } from '../../workers/shared/src/business/fairs';
import { act, flush, render, typeInto, type Mounted } from './helpers';

const fake = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>>, error: null as unknown, reads: [] as unknown[], fairs: [] as Array<Record<string, unknown>>, deleted: [] as unknown[], api: { saveFair: vi.fn(), importExhibitors: vi.fn() } }));
vi.mock('@/utils/agentApi', async (original) => ({ ...(await original<object>()), useAgentApi: () => ({ data: { available: true, client: fake.api } }) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      let rows = table === 'radar_fairs' ? fake.fairs : fake.rows;
      let gone = false;
      const q: Record<string, unknown> = {
        in: (c: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[c]))), q),
        eq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] === v)), gone && fake.deleted.push([table, c, v]), q),
        // The one or() of the page: exhibitors of fairs only when they were proposed.
        or: (v: string) => {
          expect(v).toBe('source.neq.fairs,status.in.(shortlisted,drafted,dropped)');
          rows = rows.filter((r) => r.source !== 'fairs' || ['shortlisted', 'drafted', 'dropped'].includes(String(r.status)));
          return q;
        },
        limit: (n: number) => ((rows = rows.slice(0, n)), q),
        delete: () => ((gone = true), q),
        then: (ok: (a: unknown) => unknown) => Promise.resolve(fake.error ? { data: null, error: fake.error } : { data: rows, error: null }).then(ok),
      };
      fake.reads.push(table);
      for (const m of ['select', 'order']) q[m] = () => q;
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
  Object.assign(fake, { rows: [], error: null, reads: [], fairs: [], deleted: [] });
  vi.clearAllMocks();
});
async function open(page = RadarList) {
  mounted = await render(createElement(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, createElement(page)));
  await flush(20);
  return mounted.container;
}
const cards = (c: HTMLElement) => [...c.querySelectorAll('[data-testid=radar-company] h3')].map((x) => x.textContent);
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

  it('a long list of exhibitors hides no other company: filters are part of the query', async () => {
    fake.rows = [...Array.from({ length: 400 }, (_, i) => row(`f${i}`, { source: 'fairs', source_url: null, country: 'IT', status: 'new', is_builder: i === 0 ? true : null })), row('9', { source: 'fairs' }), row('1', { source: 'grants', country: 'SE' }), row('2')];
    const c = await open();
    expect(cards(c)).toEqual(['Maker 9', 'Maker 1', 'Maker 2']);
    await choose(c, 'radar-source', 'grants');
    expect(cards(c)).toEqual(['Maker 1']);
    await choose(c, 'radar-source', 'fairs');
    expect(cards(c)).toHaveLength(300);
    expect(c.textContent).toContain('Builds machines or equipment');
    await choose(c, 'radar-country', 'FR');
    expect(cards(c)).toEqual(['Maker 9']);
    await choose(c, 'radar-country', 'FI');
    expect(c.textContent).toContain('No company with this source and country.');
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

describe('Trade fairs', () => {
  const FAIR = { id: '0a000000-0000-4000-8000-000000000001', name: 'MECSPE', place: 'Bologna', country: 'IT', starts_on: '2027-03-03', ends_on: '2027-03-05' };
  const button = (c: HTMLElement, text: string) => [...c.querySelectorAll('button')].find((b) => b.textContent === text)!;
  const click = async (c: HTMLElement, text: string) => {
    await act(async () => button(c, text).click());
    await flush(20);
  };
  const answer = (o: Partial<FairsAnswer> = {}): FairsAnswer => ({ v: 1, ok: true, fair_id: FAIR.id, added: 0, completed: 0, duplicates: 0, persons: [], unusable: 0, competitors: 0, ...o });
  const paste = async (c: HTMLElement, text: string) => {
    const area = c.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, text);
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(c, 'Import list');
  };

  it('MECSPE is only a suggestion: a click fills the form, and nothing is stored before "Save fair"', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-25T10:00:00Z') });
    const c = await open(RadarContent);
    expect(c.querySelectorAll('[data-testid=radar-fair]')).toHaveLength(0);
    await click(c, 'Add a fair');
    await click(c, 'Save fair');
    expect(c.querySelector('[role=alert]')?.textContent).toBe('Enter the name of the fair.');
    await click(c, 'Fill in MECSPE');
    expect([...c.querySelectorAll('form input, form select')].map((x) => (x as HTMLInputElement).value)).toEqual(['MECSPE', 'Bologna', 'IT', '2027-03-03', '2027-03-05']);
    expect(fake.api.saveFair).not.toHaveBeenCalled();
    fake.api.saveFair.mockResolvedValue(FAIR.id);
    await act(async () => typeInto(c.querySelector('form input') as HTMLInputElement, 'MECSPE 2027'));
    await click(c, 'Save fair');
    expect(fake.api.saveFair).toHaveBeenCalledWith({ name: 'MECSPE 2027', place: 'Bologna', country: 'IT', starts_on: '2027-03-03', ends_on: '2027-03-05' });
    vi.useRealTimers();
  });

  it('says that Italian companies get no draft; a French fair has no such note', async () => {
    fake.fairs = [FAIR, { ...FAIR, id: 'x', name: 'Midest', place: 'Lyon', country: 'FR' }];
    const [italy, france] = [...(await open(RadarContent)).querySelectorAll('[data-testid=radar-fair]')].map((x) => x.textContent);
    expect(italy).toContain('For your own visits. Companies from Italy get no draft: Italian law asks for consent before an advertising e-mail, also from companies. This stays so unless a lawyer clears it.');
    expect(france).not.toContain('own visits');
  });

  it('imports a pasted list in parts and shows what was counted; a failure says that it can be repeated', async () => {
    fake.fairs = [FAIR];
    const c = await open(RadarContent);
    await click(c, 'Import exhibitors');
    fake.api.importExhibitors.mockResolvedValueOnce(answer({ added: 140, duplicates: 10 })).mockResolvedValueOnce(answer({ added: 47, duplicates: 1, persons: [0, 49], competitors: 3 }));
    await paste(c, Array.from({ length: 200 }, (_, i) => `Company ${i} SRL`).join('\n'));
    expect(fake.api.importExhibitors.mock.calls.map((x) => [x[0], x[1], x[2].length])).toEqual([[FAIR.id, 'IT', 150], [FAIR.id, 'IT', 50]]);
    expect([...c.querySelectorAll('[data-testid=fair-result] li')].map((x) => x.textContent)).toEqual([
      '187 companies added.', '11 duplicates left out.', '3 of them are marked as competitor and never proposed.',
      '2 names not stored yet: possibly a person.',
    ]);
    expect([...c.querySelectorAll('[data-testid=fair-asked] li')].map((x) => x.textContent)).toEqual(['Company 150 SRL', 'Company 199 SRL']);
    await act(async () => c.querySelectorAll<HTMLInputElement>('[data-testid=fair-asked] input')[1].click());
    fake.api.importExhibitors.mockResolvedValueOnce(answer({ added: 1 }));
    await click(c, 'Add the ticked companies');
    expect(fake.api.importExhibitors).toHaveBeenLastCalledWith(FAIR.id, 'IT', [{ name: 'Company 199 SRL', company: true }]);
    expect([...c.querySelectorAll('[data-testid=fair-asked] li')].map((x) => x.textContent)).toEqual(['Company 150 SRL']);
    expect(c.querySelector('textarea')!.value).toBe('');
    fake.api.importExhibitors.mockRejectedValueOnce(new Error('raw'));
    await paste(c, 'Alfa SRL');
    expect(c.querySelector('[role=alert]')?.textContent).toBe('That did not work. Try again. You can import the same list again: nothing is added twice.');
    expect(c.querySelector('textarea')!.value).toBe('Alfa SRL');
    await paste(c, 'PK\u0003\u0004 workbook');
    expect(c.querySelector('[role=alert]')?.textContent).toContain('Save the table as CSV first');
  });

  it('shows the list of a fair with everything in it, and deletes a fair after a second click', async () => {
    fake.fairs = [FAIR];
    fake.rows = [row('1'), row('2', { source: 'fairs', source_ref: FAIR.id, source_url: null, event_name: 'MECSPE', status: 'filtered', status_reason: 'competitor', what: null })];
    const c = await open(RadarContent);
    expect(cards(c)).toEqual(['Maker 1']);
    await click(c, 'Show its list');
    expect(cards(c)).toEqual(['Maker 2']);
    expect(c.textContent).toContain('Exhibitors of MECSPE');
    expect(c.textContent).toContain('Left out: competitor');
    await choose(c, 'radar-builders', 'yes');
    expect(c.textContent).toContain('No exhibitor with this choice.');
    await click(c, 'Delete');
    expect(fake.deleted).toEqual([]);
    await click(c, 'Yes, delete the fair and its list');
    expect(fake.deleted).toEqual([['radar_fairs', 'id', FAIR.id]]);
    expect(c.textContent).not.toContain('Exhibitors of MECSPE');
  });

  it('reads files in UTF-8 and in the encoding of spreadsheets', async () => {
    const file = (bytes: number[]) => ({ arrayBuffer: async () => new Uint8Array(bytes).buffer }) as Blob;
    expect(await fileText(file([0xc3, 0xa9]))).toBe('\u00e9');
    expect(await fileText(file([0xe9]))).toBe('\u00e9');
  });
});
