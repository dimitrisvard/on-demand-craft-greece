// The weekly job of the supplier directories end to end (roadmap WP 6.3) on the migrated schema: the scheduler, the
// cards, the text, what the owner decides, the look at listed entries and the weekly report. The model is a fake.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DIRECT_MANUFACTURER_TEXT } from '../../../../middleware/labels/directManufacturer';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { decide } from '../../src/agents/decision';
import { runSchedule } from '../../src/cron/run-schedule';
import { dbFromEnv } from '../../src/db/factory';
import { collectAdditions } from '../../src/digest/additions';
import { reportWindow } from '../../src/digest/collect';
import { additionRows } from '../../src/digest/render';
import { directorySettings } from '../../src/directories/index';
import { checkLinks } from '../../src/directories/link-check';
import { DIRECTORIES } from '../../src/directories/list';
import { allListings, listListings, markListing, settleListings, type ListingRow } from '../../src/directories/store';
import { expireDrafts } from '../../src/drafts/index';
import type { DraftRow } from '../../src/drafts/store';
import type { OpsEnv } from '../../src/env';
import type { LlmCall } from '../../src/ports/index';
import { HostPauses } from '../../src/scrapers/context';
import { agentBindings, agentPorts, FakeClock, FakeKV, FakeQueue, type AgentTestPorts } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';

const ACTOR = 'user:0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const MONDAY = '2026-12-28';
const USAGE = { input_tokens: 1000, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, model: 'test', cost_usd: 0.01 };
const GOOD = 'Microns Hub makes parts itself in Heraklion, Greece. We offer CNC milling, sheet metal parts and 3D printing in plastics. You send your drawing on the website and ask for a quote, and you can add notes about the material and the finish that you need for your part in the same place.';
const LONG = `${GOOD}\n\n${GOOD.slice(53)}\n\n${GOOD.slice(53)}`;

let sqlite: SqliteD1;
let env: OpsEnv;
let ports: AgentTestPorts;
let kv: FakeKV;
let queue: FakeQueue<unknown>;
let calls: Array<LlmCall<unknown>>;
let answer: (c: LlmCall<unknown>) => unknown;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  sqlite = createSqliteDriver();
  kv = new FakeKV();
  queue = new FakeQueue();
  env = opsEnv({ ...agentBindings({ FLAGS: kv as unknown as KVNamespace }), AGENT_APPROVAL_SECRET: 'approval-test-value', AGENT_EVENTS: queue as never, DB: sqlite.d1, SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) } as never);
  ports = agentPorts({ db: dbFromEnv(env) as never, clock: new FakeClock() });
  setNow(MONDAY);
  calls = [];
  answer = (c) => ({ ok: true, value: { listing: lengthOf(c).min > 600 ? LONG : GOOD, english: 'The same in English.' }, usage: USAGE });
  (ports as { llm: unknown }).llm = { call: async (c: LlmCall<unknown>) => (calls.push(c), answer(c)) };
  // The network is not there: nothing in the job may open a directory.
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('no network'); }));
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
  flag({ countries: ['SE', 'FR'] });
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  expect(ports.mailer.sent).toEqual([]);
  expect(queue.sent).toEqual([]);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  sqlite.close();
});

const lengthOf = (c: LlmCall<unknown>) => (JSON.parse((c.user[0] as { text: string }).text) as { length: { min: number; max: number } }).length;
const flag = (value: Record<string, unknown>, enabled = true) => kv.setJson('agent.directories', { enabled, mode: 'auto', value, rev: 2 });
const setNow = (day: string, time = '05:50') => {
  vi.setSystemTime(new Date(`${day}T${time}:00Z`));
  (ports.clock as FakeClock).set(Date.now());
};
const monday = async (day = MONDAY) => {
  setNow(day);
  return (await runSchedule(env, Date.now(), { ports: ports as never, memo: new Set() })).fired.find((f) => f.job === 'directories')?.outcome;
};
const outputs = () => sqlite.rows("SELECT output FROM agent_runs WHERE agent = 'directories' AND idempotency_key NOT LIKE 'directories:%:%' ORDER BY started_at").map((r) => JSON.parse(String(r.output)));
const drafts = () => ports.db.select<DraftRow & Record<string, unknown>>('drafts', { order: [{ column: 'created_at' }], limit: 50 });
const listings = () => allListings(ports.db);
const detail = (d: DraftRow, label: string) => d.details.find((x) => x.label === label)?.value;
const byId = async (id: string) => (await listings()).find((r) => r.directory === id) as ListingRow;
const press = async (id: string, verb: string) => {
  const run = sqlite.rows(`SELECT r.id, r.approval_token_sha256 AS sha FROM agent_runs r JOIN drafts d ON d.agent_run_id = r.id WHERE d.dedupe_key = '${id}'`)[0];
  return decide(env, ports as never, { run_id: String(run.id), verb, actor: ACTOR, channel: 'dashboard', token_sha256: String(run.sha) } as never);
};

describe('the weekly job', () => {
  it('off, or on without a country (D-8): no card and no model call', async () => {
    flag({ countries: ['SE'] }, false);
    expect(await monday()).toBe('flag_off');
    flag({ countries: [] });
    expect(await monday()).toBe('created');
    expect([calls.length, ports.telegram.cards.length, (await listings()).length]).toEqual([0, 0, 0]);
  });

  it('three cards a week, the next three the week after, none twice; the run of each text has its cost', async () => {
    expect(await monday()).toBe('created');
    expect(await monday()).toBe('exists');
    expect(ports.telegram.cards).toHaveLength(3);
    expect(outputs()).toEqual([{ proposed: 3, waiting: 0, failed: 0, checked: 0, lost: 0 }]);
    expect(sqlite.rows("SELECT count(*) AS n, sum(cost_cents) AS cents FROM agent_runs WHERE agent = 'directories'")[0]).toMatchObject({ n: 4, cents: expect.closeTo(3, 5) });
    for (const day of ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']) await monday(day);
    const proposed = (await listings()).map((r) => r.directory);
    expect(new Set(proposed).size).toBe(proposed.length);
    // Every entry for these countries that is not a paid one.
    expect(proposed.sort()).toEqual(DIRECTORIES.filter((d) => d.cost !== 'paid' && d.countries.some((c) => ['*', 'SE', 'FR'].includes(c))).map((d) => d.id).sort());
  });

  it('the card: the text in the language, our address with parameters, cost, rules, and what nobody has confirmed', async () => {
    await monday();
    const d = (await drafts()).find((x) => x.dedupe_key === 'industritorget') as DraftRow;
    expect(d).toMatchObject({ channel: 'directory_listing', language: 'sv', target_url: 'https://www.industritorget.com/company/register/', body: GOOD });
    expect(detail(d, 'Website')).toBe('https://www.micronshub.eu/sv?utm_source=industritorget&utm_medium=directory&utm_campaign=listing');
    expect(detail(d, 'Fill in yourself')).toMatch(/VAT.*founding year.*employees/);
    expect(detail(d, 'Cost')).toMatch(/^Free basic entry\./);
    expect(detail(d, 'In English')).toBe('The same in English.');
    // Words of the text: on the card, never in agent_runs.
    expect(JSON.stringify(ports.telegram.cards)).toContain('The same in English.');
    expect(JSON.stringify(sqlite.rows('SELECT output FROM agent_runs'))).not.toContain('The same in English.');
    const card = ports.telegram.cards.find((c) => c.card.title.includes('Industritorget'))!.card;
    expect(card).toMatchObject({ allowed_verbs: ['approve', 'edit', 'reject'], link: { label: 'Open the directory', url: d.target_url } });
    expect(await byId('industritorget')).toMatchObject({ status: 'proposed', country: 'SE', draft_id: d.id, submitted_at: null });
  });

  it('a refused text is asked for once more with the reason; refused twice, the sentence of the website stands in and the card says so', async () => {
    answer = (c) => ({ ok: true, value: { listing: c.meta.step === 'listing' ? `${GOOD} We are ISO 9001 certified.` : `${GOOD} Founded in 1990.`, english: 'x' }, usage: USAGE });
    flag({ countries: ['SE'], per_week: 1 });
    await monday();
    expect(calls.map((c) => c.meta.step)).toEqual(['listing', 'listing-2']);
    const { refused } = JSON.parse((calls[1].user[0] as { text: string }).text) as { refused: string[] };
    expect(refused).toEqual([expect.stringMatching(/^it held a number.*: 9001$/), expect.stringMatching(/^it held a claim.*: iso$/)]);
    const [d] = await drafts();
    expect(d.body).toBe(DIRECT_MANUFACTURER_TEXT.en);
    expect(detail(d, 'Text')).toMatch(/No written text passed/);
  });

  it('a provider that does not answer: no row and no card, the same ones a week later', async () => {
    const works = answer;
    answer = () => ({ ok: false, code: 'provider_5xx', retryable: true, message: 'x' });
    await monday();
    expect([(await listings()).length, ports.telegram.cards.length, outputs()[0].waiting]).toEqual([0, 0, 3]);
    answer = works;
    await monday('2027-01-04');
    expect(ports.telegram.cards).toHaveLength(3);
  });

  it('at the monthly cap nothing more is written', async () => {
    flag({ countries: ['SE', 'FR'], max_cost_cents_per_month: 1 });
    await monday();
    expect([calls.length, outputs()[0]]).toEqual([1, { proposed: 1, waiting: 2, failed: 0, checked: 0, lost: 0 }]);
  });

  // The card of europages fails while its token is stored: the row and the draft are there, nothing can be decided.
  const withLostCard = async (day = MONDAY) => {
    const update = ports.db.update.bind(ports.db);
    let failed = false;
    ports.db.update = (async (table: string, patch: Record<string, unknown>, o: never) => {
      if (!failed && table === 'agent_runs' && patch.status === 'waiting_human') {
        failed = true;
        throw new Error('down');
      }
      return update(table, patch, o);
    }) as never;
    await monday(day);
    ports.db.update = update as never;
    expect(failed).toBe(true);
    expect((await byId('europages')).draft_id).toBeNull();
  };

  it.each([['still waits', false], ['has expired meanwhile', true]])('a card that did not get out is shown by the next run with seven days to answer, within the number of the week; its draft %s', async (_name, expired) => {
    await withLostCard();
    if (expired) {
      setNow('2027-01-04', '05:51');
      expect(await expireDrafts(ports as never, new Date())).toBe(3);
    }
    const day = expired ? '2027-01-11' : '2027-01-04';
    await monday(day);
    expect(await listings()).toHaveLength(5);
    setNow(day, '05:52');
    await expireDrafts(ports as never, new Date());
    setNow(expired ? '2027-01-17' : '2027-01-10');
    await expireDrafts(ports as never, new Date());
    expect((await settleListings(ports.db, new Date())).find((r) => r.directory === 'europages')).toMatchObject({ status: 'proposed', draft_id: expect.any(String) });
    await press('europages', 'approve');
    expect(await press('europages', 'posted')).toMatchObject({ ok: true, result: { label: 'Marked as submitted' } });
  });

  it('a card nobody answered for seven days is not shown again, even when its row does not know the draft', async () => {
    await monday();
    sqlite.exec("UPDATE directory_listings SET draft_id = NULL WHERE directory = 'europages'");
    setNow('2027-01-04', '05:51');
    await expireDrafts(ports as never, new Date());
    await monday('2027-01-11');
    expect((await settleListings(ports.db, new Date())).find((r) => r.directory === 'europages')?.status).toBe('expired');
    expect((await drafts()).find((d) => d.dedupe_key === 'europages')?.version).toBe(1);
  });

  it('odd settings count as not set', () => {
    expect(directorySettings({ value: { countries: ['SE', 'SE', 'x', 4], per_week: 99, paid: 'yes' } })).toEqual({ countries: ['SE'], perWeek: 5, paid: false, checkLinks: false });
    expect(directorySettings({ value: {} })).toEqual({ countries: [], perWeek: 3, paid: false, checkLinks: false });
  });
});

describe('what the owner says', () => {
  it('approve, open, submit himself, "Mark as submitted"; or decline; or nothing at all', async () => {
    await monday();
    await press('europages', 'approve');
    expect(ports.telegram.edits.at(-1)?.card).toMatchObject({ allowed_verbs: ['posted', 'reject'], verb_labels: { posted: 'Mark as submitted', reject: 'Decline' }, link: { label: 'Open the directory' } });
    expect((await settleListings(ports.db, new Date())).find((r) => r.directory === 'europages')?.status).toBe('proposed');
    expect(await press('europages', 'posted')).toMatchObject({ ok: true, result: { label: 'Marked as submitted' } });
    expect(await press('metal-interface', 'reject')).toMatchObject({ ok: true, result: { label: 'Declined' } });
    sqlite.exec("UPDATE drafts SET status = 'expired' WHERE dedupe_key = 'industritorget'");
    const list = (await listListings(ports.db, new Date())).listings;
    expect(Object.fromEntries(list.map((l) => [l.name, l.status]))).toEqual({ 'europages and wlw (one profile)': 'submitted', 'Metal-Interface': 'declined', Industritorget: 'expired' });
    expect((await byId('europages')).submitted_at).not.toBeNull();
    // A declined or expired one is not proposed again.
    await monday('2027-01-04');
    expect((await drafts()).map((d) => d.dedupe_key)).toHaveLength(6);
  });
});

describe('the look at listed entries', () => {
  const rowsWith = async (urls: Array<string | null>) => {
    await monday();
    const rows = await listings();
    for (const [i, url] of urls.entries()) await ports.db.update('directory_listings', { status: url ? 'listed' : 'submitted', listing_url: url }, { filters: [['id', 'eq', rows[i].id]] });
    return listings();
  };
  const web = (pages: Record<string, () => Response>) => {
    const seen: string[] = [];
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      seen.push(url);
      return pages[url]?.() ?? new Response('', { status: 404 });
    }) as typeof fetch;
    return { seen, o: { fetch: fetchImpl, pauses: new HostPauses(), robotsCache: new Map() as never } };
  };
  const html = (body: string, status = 200) => () => new Response(body, { status, headers: { 'content-type': 'text/html' } });
  const states = async () => Object.fromEntries((await listings()).map((r) => [r.listing_url, r.link_state]));

  it('reads robots.txt first, opens only what the owner typed in, and says what it found', async () => {
    const [A, B, C] = ['https://a.example.com/us', 'https://b.example.com/us', 'https://c.example.com/us'];
    const w = web({
      'https://a.example.com/robots.txt': () => new Response('User-agent: *\nAllow: /'), [A]: html('<a href="https://www.micronshub.eu/sv">x</a>'),
      'https://b.example.com/robots.txt': () => new Response('User-agent: *\nDisallow: /'), [B]: html('micronshub.eu'),
      'https://c.example.com/robots.txt': () => new Response('User-agent: *\nAllow: /'), [C]: html('<p>micronshub.eu.example.org</p>'),
    });
    expect(await checkLinks(env, ports.db, await rowsWith([A, B, C]), new Date(), w.o)).toEqual({ checked: 3, lost: 1 });
    expect(await states()).toEqual({ [A]: 'linked', [B]: 'not_allowed', [C]: 'no_link' });
    expect(w.seen).not.toContain(B);
    expect(w.seen.every((u) => /^https:\/\/[abc]\.example\.com\/(us|robots\.txt)$/.test(u))).toBe(true);
  });

  it('an entry whose free form shows no address is found by our name; without it, it is lost', async () => {
    const [A, B, C] = ['https://a.example.com/us', 'https://b.example.com/us', 'https://c.example.com/us'];
    const robots = () => new Response('User-agent: *\nAllow: /');
    const w = web({
      'https://a.example.com/robots.txt': robots, 'https://b.example.com/robots.txt': robots, 'https://c.example.com/robots.txt': robots,
      [A]: html('<h1>Microns&nbsp;Hub</h1>'), [B]: html('<h1>Microns Hub</h1>'), [C]: html('<h1>Company not found</h1>'),
    });
    const rows = (await rowsWith([A, B, C])).map((r) => ({ ...r, directory: r.listing_url === B ? 'europages' : 'engnet' }));
    expect(await checkLinks(env, ports.db, rows, new Date(), w.o)).toEqual({ checked: 3, lost: 2 });
    expect(await states()).toEqual({ [A]: 'named', [B]: 'no_link', [C]: 'no_link' });
  });

  it('a refusal says nothing about the entry and is not repeated; a missing page is gone', async () => {
    const [A, B, C] = ['https://a.example.com/1', 'https://a.example.com/2', 'https://c.example.com/us'];
    const robots = () => new Response('User-agent: *\nAllow: /');
    const w = web({ 'https://a.example.com/robots.txt': robots, 'https://c.example.com/robots.txt': robots, [A]: html('no', 403), [B]: html('no', 403) });
    await checkLinks(env, ports.db, await rowsWith([A, B, C]), new Date(), w.o);
    expect(await states()).toEqual({ [A]: 'not_readable', [B]: 'not_readable', [C]: 'gone' });
    expect(w.seen.filter((u) => /\/[12]$/.test(u))).toHaveLength(1);
  });

  it('off without its setting; never for entries that are not listed', async () => {
    const rows = await rowsWith(['https://a.example.com/us', null, null]);
    const w = web({});
    // The real fetch of the scheduler is the stub of afterEach, which must stay untouched.
    await monday('2027-01-04');
    expect(await checkLinks(env, ports.db, rows.filter((r) => r.status !== 'listed'), new Date(), w.o)).toEqual({ checked: 0, lost: 0 });
  });
});

describe('the weekly report', () => {
  it('has a section once there is a row, for the reported week', async () => {
    const window = reportWindow('2027-W01')!;
    const report = async () => additionRows(await collectAdditions(env, ports.db, window, new Date('2027-01-04T06:30:00Z'))).filter((r) => r.section === 'directories');
    expect(await report()).toEqual([]);
    await monday();
    const row = await byId('europages');
    await press('europages', 'approve');
    await press('europages', 'posted');
    expect(await markListing(ports.db, env.SITE_ORIGIN, { listing_id: row.id, status: 'listed', listing_url: 'https://a.example.com/us' }, new Date())).toBe('marked');
    await ports.db.update('directory_listings', { link_state: 'gone' }, { filters: [['id', 'eq', row.id]] });
    expect((await report()).map((r) => [r.figure, String(r.value)])).toEqual([
      ['proposed in the week', '3'], ['submitted in the week', '1'], ['listed (now)', '1'], ['listed, but gone or without our address (now)', '1'],
    ]);
    // A decision on a card counts although neither the job nor the lead page has read it since.
    await press('metal-interface', 'approve');
    await press('metal-interface', 'posted');
    flag({ countries: ['SE', 'FR'] }, false);
    expect((await report()).find((r) => r.figure === 'submitted in the week')?.value).toEqual('2');
    // The SQL spot check of the report counts the same.
    const sql = readFileSync(new URL('../../../../scripts/roadmap/digest-figures.v2.sql', import.meta.url), 'utf8');
    expect(sqlite.rows(sql.replaceAll("'now'", "'2027-01-04T06:30:00Z'")).filter((r) => r.section === 'directories').map((r) => [r.figure, r.value])).toEqual((await report()).map((r) => [r.figure, String(r.value)]).sort());
  });
});
