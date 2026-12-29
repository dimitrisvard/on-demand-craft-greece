// Fit score and missing information in the dashboard (src/components/rfq/FitBlock.tsx, roadmap WP 4.3): limits come
// from the switch's settings; reads are mocked.
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MailFitBlock, RequestFitCard } from '@/components/rfq/FitBlock';
import SubmittedDetailsCard from '@/components/rfq/SubmittedDetailsCard';
import { refreshStoredFiles } from '@/components/rfq/storedFiles';
import { act, flush, render, type Mounted } from './helpers';

const db = vi.hoisted(() => ({ flags: [] as unknown[] | Error, files: [] as unknown[], jobs: [] as unknown[], tables: [] as string[] }));
vi.mock('@/lib/agentDb', () => ({
  agentQueries: { listFlags: async () => { if (db.flags instanceof Error) throw db.flags; return db.flags; } },
  agentRetry: false,
  agentDb: { from: (table: string) => { db.tables.push(table); const answer = { data: table === 'rfq_files' ? db.files : db.jobs, error: null }; return { select: () => ({ eq: () => Object.assign(Promise.resolve(answer), { limit: async () => answer }) }) }; } },
}));

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

let mounted: Mounted | null = null;
let client: QueryClient;
beforeEach(() => { Object.assign(db, { flags: [], files: [], jobs: [], tables: [] }); });
afterEach(async () => { await mounted?.unmount(); mounted = null; });
async function show(el: ReturnType<typeof createElement>) {
  mounted = await render(createElement(QueryClientProvider, { client: (client = new QueryClient()) }, createElement(MemoryRouter, null, el)));
  await flush(30);
  await flush(30);
  return mounted.container;
}
const rfq = { id: 'r1', country: 'Germany', parts_details: [{ id: 'p1', quantity: 5, original_values: { process: 'sheet-metal', material: 'steel' } }] };

it('a request without confirmed limits: four rules not checked, the gaps listed, no sizes read', async () => {
  db.files = [{ id: 'f1', file_name: 'a.pdf', part_id: 'p1' }];
  const c = await show(createElement(RequestFitCard, { rfq }));
  expect(c.querySelector('[data-testid=fit-score]')!.textContent).toBe('100');
  expect(c.textContent).toContain('3 of 7 rules checked');
  expect(c.querySelector('[data-testid=fit-missing]')!.textContent).toBe('Sheet thickness');
  expect(db.tables).toEqual(['rfq_files']);
});

it('with limits: the size of the analysed file counts', async () => {
  db.flags = [{ key: 'agent.missing_info', enabled: false, value: { max_size_sheet_mm: 100, countries: ['FR'] } }];
  db.files = [{ id: 'f1', file_name: 'a.step', part_id: 'p1' }];
  db.jobs = [{ rfq_file_id: 'f1', result: { bbox_mm: { x: 250, y: 10, z: 2 } } }];
  const c = await show(createElement(RequestFitCard, { rfq }));
  expect(c.textContent).toContain('over the limit: sheet 100 mm');
  expect(c.textContent).toContain('not on the list');
  expect(c.querySelector('[data-testid=fit-score]')!.textContent).toBe('60');
});

describe('files the visitor attached (browser test, F3)', () => {
  const part = (id: string, files: string[]) => ({ id, quantity: 5, original_values: { process: 'cnc-milling', material: 'steel', files } });
  const both = (created_at: string) => {
    const request = { ...rfq, created_at, parts_details: [part('p1', ['a.step']), part('p2', ['b.pdf'])] };
    return createElement('div', null, createElement(RequestFitCard, { rfq: request }), createElement(SubmittedDetailsCard, { rfq: request, customer: null }));
  };
  const missing = (c: HTMLElement) => c.querySelector('[data-testid=fit-missing]')?.textContent ?? null;

  it('none stored: no drawing, asked for by name, and the page says the same in both cards; right as soon as they are stored', async () => {
    const c = await show(both('2026-12-01T10:00:00Z'));
    expect(c.textContent).toContain('no drawing or CAD file (2 of 2 parts)');
    expect(c.textContent).not.toContain('file attached');
    expect(missing(c)).toBe('Files that did not arrive: a.step, b.pdf (all parts)');
    expect(c.querySelector('[role=alert]')!.textContent).toContain('The visitor attached a.step, b.pdf, but they were not stored.');
    // "Try again" of the visitor, or an upload of staff on this page.
    db.files = [{ id: 'f1', file_name: 'a.step', part_id: 'p1' }, { id: 'f2', file_name: 'b.pdf', part_id: 'p2' }];
    await act(async () => refreshStoredFiles(client, 'r1'));
    await flush(30);
    expect(c.textContent).toContain('file attached (2 of 2 parts)');
    expect([missing(c), c.querySelector('[role=alert]')]).toEqual([null, null]);
  });

  it('a request of this minute: the files may still be on their way, no alarm yet', async () => {
    const c = await show(both(new Date().toISOString()));
    expect(c.querySelector('[role=alert]')).toBeNull();
    expect(c.textContent).toContain('Not stored yet: a.step, b.pdf.');
    expect(c.textContent).toContain('files may still be on their way');
  });
});

it('a mail; unreadable limits are named', async () => {
  db.flags = new Error('x');
  const c = await show(createElement(MailFitBlock, { parsed: { parts: [{ process_hint: 'cnc' }], country: { value: null } }, attachments: [], process: 'cnc' }));
  expect(c.textContent).toContain('Your limits could not be read');
  expect(Array.from(c.querySelectorAll('[data-testid=fit-missing] li')).map((l) => l.textContent)).toEqual(['Drawing or CAD file', 'Material', 'Quantity', 'Delivery country']);
  expect(await show(createElement(MailFitBlock, { parsed: { count: 1 }, attachments: [], process: null })).then((x) => x.textContent)).toBe('');
});
