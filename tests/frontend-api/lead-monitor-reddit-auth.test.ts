// /dashboard/leads (src/pages/dashboard/LeadMonitorPage.tsx, PHASE7_SPEC.md §4.15.2, F7-24): the single-subreddit
// scan needs a staff session, so its reddit-collector call sends the signed-in user's access token through
// leadsApiHeaders() like the leads-api calls, never the public anon key as the Bearer. The three pinned leads-api
// call sites keep their exact shape (tests/frontend-api/leads-api-callers.test.ts).
// Globals: describe/it/expect/vi (tests/frontend-api/vitest.config.mjs).
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createElement, type ReactNode } from 'react';
import { act, flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

const BUILD_URL = 'https://build-data.example.test';
const BUILD_ANON = ['build', 'anon', 'key'].join('-');

function repoRoot(): string {
  const testPath = expect.getState().testPath;
  if (!testPath) throw new Error('test path unknown');
  return resolve(testPath, '../../..');
}

function pageSource(): string {
  return readFileSync(join(repoRoot(), 'src/pages/dashboard/LeadMonitorPage.tsx'), 'utf8');
}

describe('LeadMonitorPage source', () => {
  it('the reddit-collector fetch sends leadsApiHeaders(), never the anon key as Bearer', () => {
    const calls = [...pageSource().matchAll(/fetch\(\s*`\$\{supabaseUrl\}\/functions\/v1\/reddit-collector[\s\S]*?\n\s*\);/g)].map((m) => m[0]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/\{ headers: await leadsApiHeaders\(\) \}/);
    expect(calls[0]).not.toMatch(/supabaseKey/);
    expect(pageSource()).not.toMatch(/Bearer \$\{supabaseKey\}/);
  });

  it('the three pinned leads-api calls are unchanged', () => {
    const page = pageSource();
    const calls = [...page.matchAll(/fetch\(\s*`\$\{supabaseUrl\}\/functions\/v1\/leads-api[\s\S]*?\n\s*\);/g)].map((m) => m[0]);
    expect(calls).toHaveLength(3);
    expect(calls[0]).toContain('`${supabaseUrl}/functions/v1/leads-api/stats?days_back=7`,\n        { headers: await leadsApiHeaders() }');
    expect(calls[1]).toContain('headers: await leadsApiHeaders({ "Content-Type": "application/json" }),');
    expect(calls[2]).toContain('`${supabaseUrl}/functions/v1/leads-api/collect?source=all`');
    expect(calls[2]).toContain('headers: await leadsApiHeaders(),');
    expect(page).toMatch(/async function leadsApiHeaders\([^)]*\)[^{]*\{\n\s+return \{ apikey: import\.meta\.env\.VITE_SUPABASE_ANON_KEY, \.\.\.\(await apiAuthHeaders\(\)\), \.\.\.extra \};/);
  });
});

// ----- the page at run time -----

const leads = vi.hoisted(() => ({
  // Built at run time: a made-up session token, never valid anywhere.
  token: ['staff', 'session', 'token'].join('-') as string | null,
  rows: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/integrations/supabase/client', () => {
  function query(table: string): Record<string, unknown> {
    const chain: Record<string, unknown> = {};
    for (const name of ['select', 'eq', 'gte', 'or', 'contains', 'order', 'range', 'insert', 'update', 'delete']) chain[name] = () => chain;
    const rows = table === 'monitored_subreddits' ? [{ id: 1, subreddit: 'hobbycnc', tier: 1, is_active: true }] : table === 'leads' ? leads.rows : [];
    chain.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) =>
      Promise.resolve({ data: rows, error: null, count: rows.length }).then(ok, ko);
    return chain;
  }
  return {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: leads.token ? { access_token: leads.token } : null }, error: null }),
      },
      from: (table: string) => query(table),
    },
  };
});

vi.mock('@/components/dashboard/PersistentDashboardLayout', async () => {
  const react = await import('react');
  return { default: ({ children }: { children: ReactNode }) => react.createElement('div', null, children) };
});
for (const path of ['LeadFilters', 'LeadStatsBar', 'KeywordManager', 'SubredditManager']) {
  vi.doMock(`@/components/leads/${path}`, () => ({ default: () => null }));
}
// These two need a QueryClient and have tests of their own (chat-contacts.test.tsx, directory-list.test.tsx).
vi.mock('@/components/leads/ChatContactList', () => ({ default: () => null }));
vi.mock('@/components/leads/DirectoryList', () => ({ default: () => null }));

// A native <select> stands in for the Radix select, so a test can pick a subreddit with a change event.
vi.mock('@/components/ui/select', async () => {
  const react = await import('react');
  return {
    Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children?: ReactNode }) =>
      react.createElement(
        'select',
        { value, 'data-subreddit-select': '', onChange: (e: { target: { value: string } }) => onValueChange(e.target.value) },
        react.createElement('option', { value: '' }, '-'),
        children,
      ),
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: ({ children }: { children?: ReactNode }) => react.createElement(react.Fragment, null, children),
    SelectItem: ({ value, children }: { value: string; children?: ReactNode }) => react.createElement('option', { value }, children),
  };
});

const { default: LeadMonitorPage } = await import('@/pages/dashboard/LeadMonitorPage');

/** Moves the jsdom page to `url` (vitest exposes the JSDOM instance as the global `jsdom`). */
function servePageAt(url: string): void {
  (globalThis as unknown as { jsdom: { reconfigure(o: { url: string }): void } }).jsdom.reconfigure({ url });
}

let mounted: Mounted | null = null;

beforeEach(() => {
  leads.token = ['staff', 'session', 'token'].join('-');
  vi.stubEnv('VITE_SUPABASE_URL', BUILD_URL);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', BUILD_ANON);
  vi.stubEnv('VITE_DATA_PREVIEW_HOSTS', '');
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  servePageAt('http://localhost:3000/');
});

async function scan(subreddit: string) {
  const fetched = stubFetch((call) =>
    call.url.includes('/functions/v1/reddit-collector') ? jsonResponse(200, { totalNewLeads: 2 }) : jsonResponse(200, {}),
  );
  mounted = await render(createElement(LeadMonitorPage));
  await act(async () => {
    await flush();
  });
  const select = mounted.container.querySelector<HTMLSelectElement>('select[data-subreddit-select]');
  if (!select) throw new Error('no subreddit select');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
    setter?.call(select, subreddit);
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
  });
  const button = Array.from(mounted.container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Scan');
  if (!button) throw new Error('no Scan button');
  await act(async () => {
    button.click();
    await flush();
  });
  return fetched.calls.filter((c) => c.url.includes('/functions/v1/reddit-collector'));
}

describe('LeadMonitorPage lead texts', () => {
  it('a lead stored with HTML entities is shown as text: no codes, and no HTML from it', async () => {
    leads.rows = [{
      id: 'l1', source: 'hackernews', source_url: 'https://news.example.test/1', author: 'a&amp;b', auto_score: 'high', manual_score: null, status: 'new', notes: null, suggested_response: null,
      title: 'I&#x27;m looking for a CNC shop &amp; a quote', body: 'Files: https:&#x2F;&#x2F;example.test, twice &amp;quot;encoded&amp;quot; &lt;img src=x onerror=alert(1)&gt;',
      matched_keywords: ['CNC'], matched_categories: [], discovered_at: '2026-12-01T10:00:00Z', post_created_at: '2026-12-01T10:00:00Z',
    }];
    stubFetch(() => jsonResponse(200, {}));
    mounted = await render(createElement(LeadMonitorPage));
    await act(async () => {
      await flush();
    });
    leads.rows = [];
    const text = mounted.container.textContent ?? '';
    expect(text).toContain("I'm looking for a CNC shop & a quote");
    expect(text).toContain('Files: https://example.test, twice "encoded" <img src=x onerror=alert(1)>');
    expect(text).not.toMatch(/&(?:#x?[0-9a-f]+|amp|quot|lt|gt);/i);
    expect(mounted.container.querySelector('img')).toBeNull();
  });
});

describe('LeadMonitorPage subreddit scan', () => {
  it('same-origin build on www: the scan goes to the page origin with the session token and the public apikey', async () => {
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '1');
    servePageAt('https://www.micronshub.eu/dashboard/leads');
    const calls = await scan('hobbycnc');
    expect(calls.map((c) => c.url)).toEqual(['https://www.micronshub.eu/functions/v1/reddit-collector?subreddit=hobbycnc']);
    expect(calls[0].headers.get('authorization')).toBe(`Bearer ${leads.token}`);
    expect(calls[0].headers.get('apikey')).toBe(BUILD_ANON);
    expect(mounted?.container.textContent).toContain('r/hobbycnc: 2 new leads found');
  });

  it('build without the flag (Vercel): VITE_SUPABASE_URL as before, and the session token instead of the anon key', async () => {
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '');
    servePageAt('https://www.micronshub.eu/dashboard/leads');
    const calls = await scan('hobbycnc');
    expect(calls.map((c) => c.url)).toEqual([`${BUILD_URL}/functions/v1/reddit-collector?subreddit=hobbycnc`]);
    expect(calls[0].headers.get('authorization')).toBe(`Bearer ${leads.token}`);
    expect(calls[0].headers.get('authorization')).not.toBe(`Bearer ${BUILD_ANON}`);
  });

  it('signed out: no Bearer at all (the route answers 401), never the anon key as Bearer', async () => {
    leads.token = null;
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '1');
    servePageAt('https://www.micronshub.eu/dashboard/leads');
    const calls = await scan('hobbycnc');
    expect(calls).toHaveLength(1);
    expect(calls[0].headers.get('authorization')).toBeNull();
    expect(calls[0].headers.get('apikey')).toBe(BUILD_ANON);
  });
});
