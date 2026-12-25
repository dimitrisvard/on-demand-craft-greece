// The TED search of the tender monitor (lib/connectors/ted.js), repaired with roadmap WP 10.2, and the bounds of what the
// monitor does with it. The answers have the shape the live service gave on 25 Dec 2026.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runNodeHandler, type VercelHandler } from '../../shared/src/compat/vercel-node';
import { createWorld, SERVICE_KEY, type World } from './compat/world';

vi.mock('../../../lib/utils.js', async (original) => ({ ...(await original<Record<string, unknown>>()), delay: async () => {} }));

const DATA = 'https://data.microns.internal';
const TED = 'https://api.ted.europa.eu/v3/notices/search';
/** Scores over 70: right goods, right words, a large value, months to go. */
const notice = (n: number, o: Record<string, unknown> = {}): Record<string, unknown> => ({
  'publication-number': `${100000 + n}-2026`,
  'notice-title': { deu: `Deutschland – Maschinen – Bauteil ${n}`, eng: `Germany – Industrial machinery – CNC machined steel components, precision machining and milling ${n}` },
  'description-proc': { deu: 'CNC machining, milling, turning, sheet metal, laser cutting, welding, prototype parts, ISO 9001' },
  'buyer-name': { deu: ['Stadtwerke Beispiel'] }, 'buyer-country': ['DEU'], 'classification-cpv': ['42000000', '44000000'], 'publication-date': '2026-12-24+01:00',
  'deadline-receipt-request': ['2099-02-02T00:59:00+02:00', '2099-03-02T00:59:00+02:00'], 'estimated-value-proc': '250000', 'estimated-value-cur-proc': 'EUR',
  'procedure-type': 'open', 'notice-type': 'cn-standard', 'contract-nature': ['supplies'], ...o,
});

let handler: VercelHandler;
let scan: { ALERTS_PER_DAY: number };
let fetchTed: (c: string) => Promise<{ tenders: Array<Record<string, unknown>>; errors: string[] }>;
let w: World;
let answer: () => Response;
let asked: Array<Record<string, unknown>>;
let messages: string[];

beforeAll(async () => {
  vi.stubEnv('SUPABASE_URL', DATA);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY);
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test-bot');
  vi.stubEnv('TELEGRAM_CHAT_ID', '1');
  vi.resetModules();
  const m = (await import('../../../api/tender-scan.js')) as unknown as { default: VercelHandler; ALERTS_PER_DAY: number };
  handler = m.default;
  scan = m;
  ({ fetchTed } = (await import('../../../lib/connectors/ted.js')) as unknown as { fetchTed: typeof fetchTed });
});
afterAll(() => vi.unstubAllEnvs());
beforeEach(async () => {
  w = await createWorld();
  asked = [];
  messages = [];
  for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DATA)) return w.serviceFetch(input, init);
    if (url === TED) {
      asked.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return answer();
    }
    if (url.includes('api.telegram.org')) {
      messages.push(String(init?.body));
      return Response.json({ ok: true, result: { message_id: messages.length } });
    }
    return new Response('', { status: 404 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  w.close();
});
const run = async (country_code: string): Promise<Record<string, unknown>> => {
  const body = JSON.stringify({ country_code });
  const request = new Request('https://ops.example/api/tender-scan', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  return (await (await runNodeHandler(handler, { request, functionUrl: '/api/tender-scan', body: new TextEncoder().encode(body), logPrefix: '[test]' })).json()) as Record<string, unknown>;
};

describe('the request', () => {
  it('uses the fields the service knows, open calls only, and is bounded', async () => {
    answer = () => Response.json({ notices: [notice(1)] });
    await fetchTed('DE');
    const [b] = asked;
    expect(Object.keys(b).sort()).toEqual(['fields', 'limit', 'page', 'paginationMode', 'query', 'scope']);
    expect([b.page, b.limit, b.scope, b.paginationMode]).toEqual([1, 50, 'ACTIVE', 'PAGE_NUMBER']);
    expect(b.query).toContain('buyer-country = DEU');
    expect(b.query).toMatch(/publication-date >= today\(-14\)/);
    expect(b.query).not.toMatch(/cpv-code|\*|can-/);
    await fetchTed('EU');
    expect(asked[1].query).not.toContain('buyer-country');
  });

  it('reads the texts by language, lists and dates of the answer', async () => {
    answer = () => Response.json({ notices: [notice(1)] });
    const { tenders } = await fetchTed('DE');
    expect(tenders).toHaveLength(1);
    expect(tenders[0]).toMatchObject({
      countryCode: 'DE', tenderReference: 'ted-100001-2026', portalUrl: 'https://ted.europa.eu/en/notice/-/detail/100001-2026', buyerName: 'Stadtwerke Beispiel',
      cpvCodes: ['42000000', '44000000'], natureOfContract: 'supplies', estimatedValueEur: 250000, publicationDate: '2026-12-24T00:00:00.000Z', submissionDeadline: '2099-02-01T22:59:00.000Z',
    });
    expect(tenders[0].title).toMatch(/^Germany – Industrial machinery – CNC machined/);
  });

  it('a value in another currency is not taken for euro, and a value is no CPV code', async () => {
    answer = () => Response.json({ notices: [notice(1, { 'estimated-value-proc': '45432000', 'estimated-value-cur-proc': 'SEK', 'classification-cpv': ['34630000'] })] });
    expect((await fetchTed('SE')).tenders[0]).toMatchObject({ estimatedValueEur: undefined, cpvCodes: ['34630000'] });
  });

  it('no more than 50 tenders, whatever the service answers', async () => {
    answer = () => Response.json({ notices: Array.from({ length: 200 }, (_, i) => notice(i)) });
    expect((await fetchTed('DE')).tenders).toHaveLength(50);
  });

  it('refused by the service: the news feed is asked, as before', async () => {
    answer = () => Response.json({ message: 'no' }, { status: 400 });
    const seen: string[] = [];
    const before = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(String(input));
      return before(input, init);
    });
    expect((await fetchTed('DE')).tenders).toEqual([]);
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.slice(1).every((u) => u.startsWith('https://ted.europa.eu/'))).toBe(true);
  });
});

describe('what the monitor does with it', () => {
  it('ten messages a day over all countries, three a scan', async () => {
    let from = 0;
    answer = () => Response.json({ notices: Array.from({ length: 20 }, (_, i) => notice(from + i)) });
    const counts: number[] = [];
    for (const c of ['DE', 'FR', 'IT', 'ES', 'PL', 'NL']) {
      from += 100;
      await run(c);
      counts.push(messages.length);
    }
    expect((await w.rows('tenders')).filter((t) => Number(t.relevance_score) >= 70).length).toBeGreaterThan(60);
    expect(counts).toEqual([3, 6, 9, 10, 10, 10]);
    expect(scan.ALERTS_PER_DAY).toBe(10);
    // A second scan finds nothing new and says nothing.
    const before = messages.length;
    await run('NL');
    expect(messages).toHaveLength(before);
    expect((await w.rows('tenders')).filter((t) => t.alerted_at)).toHaveLength(10);
  }, 120_000);

  it('the next day has its own ten, however many tenders the day before had', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T06:00:30Z') });
    try {
      let from = 0;
      answer = () => Response.json({ notices: Array.from({ length: 5 }, (_, i) => notice(from + i)) });
      const day = async () => {
        messages = [];
        const counts: number[] = [];
        for (const c of ['DE', 'FR', 'IT', 'ES', 'PL']) {
          from += 100;
          await run(c);
          counts.push(messages.length);
        }
        return counts;
      };
      expect(await day()).toEqual([3, 6, 9, 10, 10]);
      // A minute less than a day later.
      vi.setSystemTime(new Date('2027-01-05T06:00:00Z'));
      expect(await day()).toEqual([3, 6, 9, 10, 10]);
    } finally {
      vi.useRealTimers();
    }
  }, 120_000);

  it('one notice is one row, whichever scan comes first', async () => {
    answer = () => Response.json({ notices: [notice(1)] });
    const rows = async () => (await w.rows('tenders')).map((t) => [t.country_code, t.tender_reference]);
    await run('EU');
    expect(await rows()).toEqual([['EU', 'ted-100001-2026']]);
    await run('DE');
    await run('EU');
    expect(await rows()).toEqual([['DE', 'ted-100001-2026']]);
  }, 60_000);
});
