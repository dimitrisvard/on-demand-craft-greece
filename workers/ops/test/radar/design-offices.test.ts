// The radar source design_offices (roadmap WP 10.8): the request it makes, what it takes from the answer, what it may cost,
// what happens without a key, and the way of an office into the shortlist. The company data service is a fake; a request to
// any other address fails the test.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APOLLO_SEARCH_URL } from '../../src/enrichment/search';
import { collectAdditions } from '../../src/digest/additions';
import { reportWindow } from '../../src/digest/collect';
import { ENOUGH, officeReason, PER_PAGE, ROUND_DAYS, searchDesignOffices, SEARCHES } from '../../src/radar/design-offices';
import { briefOf, putAside } from '../../src/radar/staging';
import { runLeadRadar } from '../../src/workflows/lead-radar';
import { FakeStep } from '../helpers/fake-step';
import { bodyOf, outreachHarness, PAGE, type Harness } from '../outreach/harness';

// Many runs, pages or languages in one test: a slow machine needs longer than the default of five seconds.
vi.setConfig({ testTimeout: 60_000 });

interface Org { name?: unknown; website_url?: unknown; primary_domain?: unknown; phone?: string; city?: string }
let h: Harness;
let searches: Array<{ url: URL; init: RequestInit }>;
let enriched: string[];
let pages: Record<string, Org[]>;
let search: ((url: URL) => Response) | null;

const setRadar = (o: Record<string, unknown> = {}) => h.flags.setJson('agent.lead_radar', { enabled: true, mode: 'assist', rev: 1, value: { sources: ['design_offices'] }, ...o });
const enrichment = (enabled = true, value: Record<string, unknown> = {}) => h.flags.setJson('agent.enrichment', { enabled, mode: 'assist', rev: 1, value });
const fetchImpl = (async (input: string, init: RequestInit) => {
  const url = new URL(input);
  if (`${url.origin}${url.pathname}` === APOLLO_SEARCH_URL) {
    searches.push({ url, init });
    if (search) return search(url);
    return Response.json({ organizations: pages[`${url.searchParams.get('organization_locations[]')} ${url.searchParams.get('page')}`] ?? [], pagination: { page: 1 } });
  }
  if (url.hostname === 'api.apollo.io') {
    enriched.push(url.searchParams.get('domain')!);
    return Response.json({ organization: { name: 'x', website_url: `https://${enriched.at(-1)}`, industry: 'mechanical or industrial engineering', estimated_num_employees: 60, country: 'France' } });
  }
  throw new Error(`no request to ${url.hostname} in this test`);
}) as unknown as typeof fetch;
const go = (iso_week = '2027-W01', step = new FakeStep()) => runLeadRadar({ iso_week, trigger: 'cron' }, `lead-radar-${iso_week}`, {
  env: h.env, ports: h.ports, p5: { telegramText: { send: async (t: string) => { h.texts.push(t); return { ok: true, status: 200 }; } } } as never, step, fetch: fetchImpl,
});
const rows = () => h.rows('SELECT * FROM radar_companies ORDER BY company_name');
const output = (week = '2027-W01') => (JSON.parse(String(h.rows('SELECT output FROM agent_runs WHERE idempotency_key = ?', `lead_radar:${week}`)[0].output)) as { sources: Record<string, Record<string, unknown>> }).sources.design_offices;
const asked = () => searches.map(({ url }) => [url.searchParams.get('organization_locations[]'), url.searchParams.get('page')]);
const paid = () => Number(h.rows('SELECT count(*) AS n FROM company_lookups')[0].n);
const next = async (week: string) => { h.clock.advance(7 * 86_400_000); return go(week); };

beforeEach(async () => {
  h = await outreachHarness('2027-01-04T04:50:00Z');
  for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  [searches, enriched, pages, search] = [[], [], {}, null];
  h.env.APOLLO_API_KEY = 'apollo-test-value';
  h.setFlag({ value: { countries: ['FR', 'SE'] } });
  setRadar();
  enrichment();
});
afterEach(() => {
  vi.restoreAllMocks();
  h.sqlite.close();
});

it('asks for the industry, one country and the sizes of the shortlist, and takes only name and website', async () => {
  pages = { 'france 1': [{ name: 'Bureau d’Études Exemple', website_url: 'http://www.exemple-etudes.example/', primary_domain: 'exemple-etudes.example', phone: '+33 1 23', city: 'Lyon' }] };
  expect(await go()).toMatchObject({ outcome: 'done' });
  expect(asked()).toEqual([['france', '1'], ['sweden', '1'], ['france', '2']]);
  const { url, init } = searches[0];
  expect([...url.searchParams.keys()].sort()).toEqual(['organization_industries[]', 'organization_locations[]', 'organization_num_employees_ranges[]', 'page', 'per_page']);
  expect(url.searchParams.get('organization_industries[]')).toBe('mechanical or industrial engineering');
  expect(url.searchParams.get('organization_num_employees_ranges[]')).toMatch(/^\d+,\d+$/);
  expect(init).toMatchObject({ method: 'POST', redirect: 'manual', headers: { 'x-api-key': 'apollo-test-value' } });
  expect(init.body).toBeUndefined();
  expect(rows()).toHaveLength(1);
  expect(rows()[0]).toMatchObject({ source: 'design_offices', source_ref: 'exemple-etudes.example', country: 'FR', website: 'https://exemple-etudes.example/', status: 'shortlisted', reason: 'engineering or design office in France, by its industry' });
  expect(JSON.stringify(rows())).not.toMatch(/\+33|Lyon/);
  // Three searches and one headcount, each one counted on the same caps.
  expect(enriched).toEqual(['exemple-etudes.example']);
  expect(h.rows('SELECT purpose, outcome FROM company_lookups')).toEqual(Array.from({ length: SEARCHES + 1 }, () => ({ purpose: 'prospecting', outcome: 'found' })));
  expect(JSON.stringify(h.rows('SELECT output FROM agent_runs'))).not.toMatch(/Exemple|exemple/);
});

it('the way through the same shortlist: a draft for the owner, no mail by itself, and the mail does not say where the office stood', async () => {
  pages = { 'france 1': [{ name: 'Bureau d’Études Exemple', website_url: 'https://exemple-etudes.example/' }] };
  await go();
  for (const host of ['exemple-etudes.example', 'www.exemple-etudes.example']) h.pages.set(`${host}/`, PAGE().replaceAll('DOMAIN', 'exemple-etudes.example'));
  h.clock.advance(30 * 60_000);
  await h.go();
  expect(h.mailbox.drafts.map((d) => d.to)).toEqual(['info@exemple-etudes.example']);
  expect(bodyOf(h.mailbox.drafts[0].raw)).not.toMatch(/Apollo|industry|design_offices|partner|commission|discount/i);
  expect(String(h.rows('SELECT details FROM drafts')[0].details)).toContain('engineering or design office in France');
  expect(h.mailbox.sent).toEqual([]);
});

describe('PLAN rule 12: no name in a step result', () => {
  const offices = { 'france 1': [{ name: 'Bureau d’Études Exemple', website_url: 'https://exemple-etudes.example/' }, { name: 'Jean Dupont', website_url: 'https://dupont.example' }], 'sweden 1': [{ name: 'Nordisk Konstruktion AB', website_url: 'https://nordisk.example' }] };
  const NAMES = /exemple|[eé]tudes|nordisk|konstruktion|dupont|https?:|www\./i;
  const staged = () => h.rows('SELECT source, found FROM radar_staging');
  const breakTable = (name: string, times = Infinity) => {
    const { db } = h.ports;
    const insert = db.insert.bind(db);
    let left = times;
    return vi.spyOn(db, 'insert').mockImplementation(((table: string, ...rest: unknown[]) => {
      if (table === name && left-- > 0) throw new Error('down');
      return (insert as (...a: unknown[]) => unknown)(table, ...rest);
    }) as never);
  };

  it('all results of a run hold counts, the next page and codes; the offices wait in our own table and are gone after the import', async () => {
    pages = offices;
    const step = new FakeStep();
    const waiting: string[] = [];
    const { db } = h.ports;
    const insert = db.insert.bind(db);
    vi.spyOn(db, 'insert').mockImplementation(((table: string, ...rest: unknown[]) => {
      if (table === 'radar_companies') waiting.push(JSON.stringify(staged()));
      return (insert as (...a: unknown[]) => unknown)(table, ...rest);
    }) as never);
    expect(await go('2027-W01', step)).toMatchObject({ outcome: 'done' });
    expect(rows().map((r) => r.company_name)).toEqual(['Bureau d’Études Exemple', 'Nordisk Konstruktion AB']);
    expect(waiting[0]).toMatch(/Nordisk Konstruktion AB/);
    expect(staged()).toEqual([{ source: 'design_offices', found: null }]);
    expect(step.trace()).toEqual(['open-run:ok', 'settings:ok', 'read-design_offices:ok', 'find-design_offices:ok', 'clear-design_offices:ok', 'pick:ok', 'close-run:ok']);
    expect(step.cache.get('read-design_offices#1')).toEqual({ finds: 2, entries: 3, without_company: 0, persons: 1, more: true, file: expect.stringMatching(/\|3\|1\|$/) });
    expect(JSON.stringify([...step.cache])).not.toMatch(NAMES);
    expect(JSON.stringify(h.rows('SELECT output, error FROM agent_runs'))).not.toMatch(NAMES);
  });

  it('nor when the import fails for good; nothing stays behind', async () => {
    pages = offices;
    const step = new FakeStep();
    breakTable('radar_companies');
    expect(await go('2027-W01', step)).toMatchObject({ outcome: 'failed' });
    expect(searches).toHaveLength(SEARCHES);
    expect(JSON.stringify([...step.cache])).not.toMatch(NAMES);
    expect(staged()).toEqual([{ source: 'design_offices', found: null }]);
  });

  it('an import that works at the second try has paid once', async () => {
    pages = offices;
    breakTable('radar_companies', 1);
    const step = new FakeStep();
    expect(await go('2027-W01', step)).toMatchObject({ outcome: 'done' });
    expect(step.calls.find((c) => c.name === 'find-design_offices')?.attempts).toBe(2);
    expect([searches.length, rows().length]).toEqual([SEARCHES, 2]);
  });

  it('a search that was kept is not paid again when its step runs again; one that cannot be kept neither, and the run says so', async () => {
    pages = offices;
    breakTable('radar_staging', 2);
    expect(await go()).toMatchObject({ outcome: 'done' });
    expect([searches.length, rows().length]).toEqual([SEARCHES, 2]);
    const id = String(h.rows('SELECT run_id FROM radar_staging')[0].run_id);
    h.sqlite.exec(`UPDATE radar_staging SET found = '{"finds":[],"entries":7}'`);
    const ask = vi.fn();
    expect(await putAside(h.ports.db, id, 'design_offices', ask, () => h.clock.now())).toEqual({ finds: 0, entries: 7 });
    expect(ask).not.toHaveBeenCalled();
    vi.mocked(h.ports.db.insert).mockRestore();
    breakTable('radar_staging');
    searches = [];
    expect(await next('2027-W02')).toMatchObject({ outcome: 'failed' });
    // The second empty page in a row ends the round: one search, and no second one for it.
    expect(asked()).toEqual([['sweden', '2']]);
    expect(output('2027-W02')).toMatchObject({ error: 'radar_not_kept' });
  });

  it('only numbers, yes or no and the known words come into a step result', () => {
    expect(briefOf({ finds: [{ company_name: 'x' }], projects: null, note: 'Nordisk Konstruktion AB', best: { name: 'x' }, file: 'f', state: 'ok', more: false, read: 2 })).toEqual({ finds: 1, file: 'f', state: 'ok', more: false, read: 2 });
  });
});

describe('what it may cost', () => {
  it('the caps of the look-ups hold for it: at the cap it stops, says so, and goes on there the next time', async () => {
    enrichment(true, { max_per_day: 1 });
    pages = { 'france 1': [{ name: 'Alpha Design', website_url: 'https://alpha.example' }] };
    expect(await go()).toMatchObject({ outcome: 'done' });
    expect(asked()).toEqual([['france', '1']]);
    expect(output()).toMatchObject({ state: 'capped', companies: 1 });
    enrichment();
    await next('2027-W02');
    expect(asked()[1]).toEqual(['sweden', '1']);
    expect(h.texts).toEqual([]);
  });

  it('three searches a run, no page twice; after a whole round it rests, then starts again; another country starts at once', async () => {
    await go();
    expect(asked()).toEqual([['france', '1'], ['sweden', '1']]);
    await next('2027-W02');
    expect(asked()).toHaveLength(2);
    expect(output('2027-W02')).toMatchObject({ state: 'round_done', more: false });
    h.clock.advance((ROUND_DAYS - 14) * 86_400_000);
    pages = Object.fromEntries([1, 2, 3, 4].map((p) => [`france ${p}`, [{ name: `Office ${p} Design`, website_url: `https://o${p}.example` }]]));
    await next('2027-W03');
    await next('2027-W04');
    expect(asked().slice(2)).toEqual([['france', '1'], ['sweden', '1'], ['france', '2'], ['sweden', '2'], ['france', '3'], ['sweden', '3']]);
    // Another country in the switch: from the beginning.
    h.setFlag({ value: { countries: ['FI'] } });
    await next('2027-W05');
    expect(asked().slice(8)).toEqual([['finland', '1']]);
  });

  it('no new search while enough offices wait; none is lost by waiting, and the round is paid for once', async () => {
    h.setFlag({ value: { countries: ['FR'] } });
    const total = 4 * PER_PAGE;
    pages = Object.fromEntries([1, 2, 3, 4].map((p) => [`france ${p}`, Array.from({ length: PER_PAGE }, (_, i) => ({ name: `Office ${p}x${i} Design`, website_url: `https://office${p}x${i}.example` }))]));
    await go('2027-W01');
    await next('2027-W02');
    expect(asked()).toHaveLength(SEARCHES);
    expect(output('2027-W02')).toMatchObject({ state: 'enough_waiting', companies: 0 });
    for (let w = 3; w <= 24; w++) await next(`2027-W${String(w).padStart(2, '0')}`);
    expect(asked()).toHaveLength(SEARCHES);
    expect(rows()).toHaveLength(SEARCHES * PER_PAGE);
    // Nobody is too old, and an office on the shortlist that got no draft (outreach never ran) waits again.
    expect(new Set(rows().map((r) => r.status))).toEqual(new Set(['new', 'shortlisted']));
    expect(rows().filter((r) => r.status === 'new').length).toBeGreaterThanOrEqual(ENOUGH);
    // With drafts the stock runs down: page 4 and the empty one that ends the round, then nothing more is paid for.
    for (let w = 25; w <= 44; w++) {
      h.sqlite.exec("UPDATE radar_companies SET status = 'drafted' WHERE status = 'shortlisted'");
      await next(`2027-W${w}`);
    }
    expect(asked().map(([, p]) => p)).toEqual(['1', '2', '3', '4', '5']);
    expect(rows()).toHaveLength(total);
    expect(rows().filter((r) => !['new', 'shortlisted', 'drafted'].includes(String(r.status)))).toEqual([]);
  });

  it('a failed import is repeated without paying again, and the next run looks from the same place', async () => {
    h.setFlag({ value: { countries: ['FR'] } });
    pages = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((p) => [`france ${p}`, [{ name: `Office ${p} Design`, website_url: `https://o${p}.example` }]]));
    await go();
    // A second source that works, so that the run ends as done.
    setRadar({ value: { sources: ['design_offices', 'fairs'] } });
    const { db } = h.ports;
    const insert = db.insert.bind(db);
    const broken = vi.spyOn(db, 'insert').mockImplementation(((table: string, ...rest: unknown[]) => {
      if (table === 'radar_companies') throw new Error('down');
      return (insert as (...a: unknown[]) => unknown)(table, ...rest);
    }) as never);
    expect(await next('2027-W02')).toMatchObject({ outcome: 'done' });
    expect(broken.mock.calls.filter(([t]) => t === 'radar_companies')).toHaveLength(4);
    expect(asked().slice(3).map(([, p]) => p)).toEqual(['4', '5', '6']);
    expect(output('2027-W02')).toMatchObject({ error: 'error', file: output('2027-W01').file });
    broken.mockRestore();
    // A trial week does not lose the place either.
    setRadar({ mode: 'shadow' });
    await next('2027-W03');
    setRadar();
    await next('2027-W04');
    expect(asked().slice(6).map(([, p]) => p)).toEqual(['4', '5', '6']);
    expect(rows()).toHaveLength(6);
  });

  it('the trial mode, a switched-off source and a missing country pay for nothing', async () => {
    setRadar({ mode: 'shadow' });
    await go();
    expect(output()).toMatchObject({ state: 'shadow', companies: 0 });
    setRadar({ enabled: false });
    await next('2027-W02');
    setRadar({ value: { sources: ['fairs'] } });
    await next('2027-W03');
    setRadar();
    h.setFlag({ value: { countries: [] } });
    await next('2027-W04');
    expect([searches, enriched, paid()]).toEqual([[], [], 0]);
  });
});

describe('when it cannot ask', () => {
  it.each([
    ['no_key', () => { delete (h.env as { APOLLO_API_KEY?: string }).APOLLO_API_KEY; }, 'Store the access key of the company data service in Settings, Integrations: the radar cannot search for design offices without it'],
    ['off', () => enrichment(false), 'Switch on "Look up companies and score leads": the radar cannot search for design offices without it'],
  ] as const)('%s: no request, no failure, and the run and the weekly report say why', async (state, prepare, words) => {
    prepare();
    expect(await go()).toMatchObject({ outcome: 'done' });
    expect([searches, enriched, paid(), h.texts, rows()]).toEqual([[], [], 0, [], []]);
    expect(output()).toMatchObject({ state, companies: 0 });
    // The report reads the switches from the table.
    h.sqlite.exec("UPDATE feature_flags SET enabled = (key = 'agent.lead_radar')");
    const a = await collectAdditions(h.env, h.ports.db, reportWindow('2027-W01')!, h.clock.now());
    expect(JSON.stringify(a)).toContain(JSON.stringify(words).slice(1, -1));
  });

  it.each([[401, 'refused'], [402, 'no_credit'], [429, 'rate_limited'], [500, 'error'], [302, 'error']] as const)('answer %i: %s, no word of the service; refused and no credit also stop the look-ups for a while', async (status, state) => {
    search = () => new Response(status === 402 ? 'secret credits' : 'secret', { status });
    pages = {};
    expect(await go()).toMatchObject({ outcome: 'done' });
    expect(searches).toHaveLength(1);
    expect(output()).toMatchObject({ state });
    expect(JSON.stringify(h.rows('SELECT * FROM company_lookups')) + JSON.stringify(h.rows('SELECT output FROM agent_runs'))).not.toContain('secret');
    await go('2027-W02');
    expect(searches).toHaveLength(state === 'refused' || state === 'no_credit' ? 1 : 2);
  });

  it('an answer that is no list of companies is an error', async () => {
    search = () => Response.json({ organizations: 'x' });
    await go();
    expect(output()).toMatchObject({ state: 'error', companies: 0 });
  });
});

describe('which names', () => {
  const find = async (orgs: Org[]) => {
    const list = orgs.map((o) => ({ name: String(o.name ?? ''), website: (o.website_url as string) ?? null }));
    let first = true;
    return searchDesignOffices(fetchImpl, { waiting: async () => 0, countries: ['FR'], from: '', now: new Date(), seen: null, employees: { min: 20, max: 500 }, search: async (q) => { expect(q.per_page).toBe(PER_PAGE); const companies = first ? list : []; first = false; return { state: 'ok', companies }; } });
  };
  it('a person is dropped and counted, a maker of parts for others is a competitor, the words of offices are no traders', async () => {
    const r = await find([
      { name: 'Jean Dupont', website_url: 'https://dupont.example' }, { name: '<b></b>' }, { name: 'ACME Conseil', website_url: 'https://acme-conseil.example' }, { name: 'ACME Conseil', website_url: 'https://acme-conseil.example' },
      { name: 'Nordic Engineering Services', website_url: 'https://nordic.example' }, { name: 'Atelier Usinage Sous-Traitance SAS', website_url: 'https://usinage.example' },
    ]);
    expect(r).toMatchObject({ entries: 6, persons: 1, without_company: 1 });
    expect(r.finds.map((f) => [f.company_name, f.problem ?? null])).toEqual([['ACME Conseil', null], ['Nordic Engineering Services', null], ['Atelier Usinage Sous-Traitance SAS', 'competitor']]);
  });

  it('a free mailbox or no website is no domain', async () => {
    const r = await find([{ name: 'Alpha Design' }, { name: 'Beta Design', website_url: 'https://www.facebook.com/beta' }]);
    expect(r.finds.map((f) => [f.domain, f.source_ref])).toEqual([[null, expect.stringMatching(/^FR:/)], [null, expect.stringMatching(/^FR:/)]]);
  });

  it('the reason names the country and no person', () => expect(officeReason({ country: 'SE' })).toBe('engineering or design office in Sweden, by its industry'));
});
