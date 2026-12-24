// One TED notice, one row: the e-mail alert (storeTenders) and the real scan handler (api/tender-scan.js, supabase-js)
// over the same migrated test database, in both orders. The TED API answer is synthetic, every other portal answers 404.

import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { runNodeHandler, type VercelHandler } from '../../../shared/src/compat/vercel-node';
import { createEngine } from '../../../shared/src/data/engine';
import { D1Db } from '../../src/db/d1';
import { storeTenders } from '../../src/intake-routes/tender-alert';
import { createWorld, SERVICE_KEY, type World } from '../compat/world';

// The pauses between portal requests are not part of the test.
vi.mock('../../../../lib/utils.js', async (original) => ({ ...(await original<Record<string, unknown>>()), delay: async () => {} }));

const DATA = 'https://data.microns.internal';
const NOTICE_ID = '11111111-2222-4333-8444-555555555555';
const API_NOTICE = { 'notice-id': NOTICE_ID, 'publication-number': '00123456-2026', 'title-text': { ENG: 'Machined steel parts for pumps' }, 'cpv-code': ['42000000'] };
const NOTICES = [{ number: '123456-2026', title: 'Machined steel parts' }];

let handler: VercelHandler;
let w: World;
let db: D1Db;
let notice: Record<string, unknown>;

beforeAll(async () => {
  vi.stubEnv('SUPABASE_URL', DATA);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SERVICE_KEY);
  vi.stubEnv('TELEGRAM_BOT_TOKEN', '');
  vi.resetModules();
  handler = ((await import('../../../../api/tender-scan.js')) as { default: VercelHandler }).default;
});
afterAll(() => vi.unstubAllEnvs());

beforeEach(async () => {
  w = await createWorld();
  db = new D1Db(createEngine({ driver: w.sqlite.driver }));
  notice = API_NOTICE;
  for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith(DATA)) return w.serviceFetch(input, init);
    if (url.startsWith('https://api.ted.europa.eu/')) return Response.json({ notices: [notice] });
    return new Response('', { status: 404 });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  w.close();
});

async function scan(country_code: string): Promise<void> {
  const body = JSON.stringify({ country_code });
  const request = new Request('https://ops.example/api/tender-scan', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  const r = await runNodeHandler(handler, { request, functionUrl: '/api/tender-scan', body: new TextEncoder().encode(body), logPrefix: '[test]' });
  expect(await r.json()).toMatchObject({ success: true, tenders_found: 1 });
}
const stored = async () => (await w.rows('tenders')).map((t) => [t.country_code, t.tender_reference, t.portal_url, t.title, t.status]);
const URL_ = 'https://ted.europa.eu/en/notice/-/detail/123456-2026';

it.each([['DE', `ted-${NOTICE_ID}`, API_NOTICE], ['EU', `ted-${NOTICE_ID}`, API_NOTICE], ['DE', 'ted-00123456-2026', { ...API_NOTICE, 'notice-id': undefined }]])(
  'alert first, then the scan of %s: the scan takes the row over as %s and keeps its status', async (country, reference, answer) => {
    notice = answer;
    expect(await storeTenders(db, NOTICES)).toEqual({ created: 1, known: 0 });
    await db.update('tenders', { status: 'reviewing' }, { filters: [['tender_reference', 'eq', 'ted-123456-2026']] });
    await scan(country);
    await scan(country);
    expect(await stored()).toEqual([[country, reference, URL_, 'Machined steel parts for pumps', 'reviewing']]);
    expect(await storeTenders(db, NOTICES)).toEqual({ created: 0, known: 1 });
  }, 60_000);

it('scan first, then the alert: the notice is known by its address although the reference is the notice id', async () => {
  await scan('DE');
  expect(await storeTenders(db, NOTICES)).toEqual({ created: 0, known: 1 });
  expect(await stored()).toHaveLength(1);
}, 60_000);

it('both rows exist already: the scan updates its own and leaves the other', async () => {
  await scan('DE');
  await db.update('tenders', { portal_url: 'https://ted.europa.eu/old' }, { filters: [['country_code', 'eq', 'DE']] });
  await storeTenders(db, NOTICES);
  await scan('DE');
  expect((await stored()).map((r) => r[0]).sort()).toEqual(['DE', 'EU']);
}, 60_000);
