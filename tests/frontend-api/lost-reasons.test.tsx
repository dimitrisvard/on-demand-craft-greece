// "Lost reasons by month" (src/components/dashboard/LostReasonsCard.tsx, roadmap WP 2.3): sums by month, the quotes that
// ended without an order, and the one write: an upsert of the team's own row. The database client is a fake.
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LostReasonsCard } from '@/components/dashboard/LostReasonsCard';
import { act, flush, render, type Mounted } from './helpers';

const fake = vi.hoisted(() => ({ tables: {} as Record<string, Array<Record<string, unknown>>>, error: null as unknown, upserts: [] as unknown[] }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      let rows = fake.tables[table] ?? [];
      const q: Record<string, unknown> = {
        eq: (c: string, v: unknown) => ((rows = rows.filter((r) => r[c] === v)), q),
        in: (c: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[c]))), q),
        upsert: async (row: unknown, o: unknown) => (fake.upserts.push([table, row, o]), { error: null }),
        then: (ok: (a: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(fake.error ? { data: null, error: fake.error, status: 404 } : { data: rows, error: null, status: 200 }).then(ok, no),
      };
      for (const m of ['select', 'gte', 'order', 'limit']) q[m] = () => q;
      return q;
    },
  },
}));

let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  Object.assign(fake, { tables: {}, error: null, upserts: [] });
});
async function open() {
  mounted = await render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(LostReasonsCard)));
  await flush(20);
  return mounted.container;
}

describe('LostReasonsCard', () => {
  it('shows the months and the ended quotes, those without a reason first, and saves the choice of the team', async () => {
    fake.tables = {
      quote_outcomes: [
        { rfq_id: 'r1', quote_version: 1, reason: 'price', source: 'link', created_at: '2026-11-03T10:00:00Z' },
        { rfq_id: 'r9', quote_version: 1, reason: 'delivery_time', source: 'reply', created_at: '2026-10-03T10:00:00Z' },
      ],
      quote_workflows: [
        { id: 'q1', rfq_id: 'r1', quote_version: 1, status: 'lost', updated_at: '2026-11-03T10:00:00Z' },
        { id: 'q2', rfq_id: 'r2', quote_version: 2, status: 'expired', updated_at: '2026-10-01T10:00:00Z' },
        { id: 'q4', rfq_id: 'r4', quote_version: 1, status: 'expired', updated_at: '2026-10-01T10:00:00Z' },
      ],
      rfqs: [
        { id: 'r1', rfq_number: 'RFQ-1', company_name: 'Example A', status: 'sent' },
        { id: 'r2', rfq_number: 'RFQ-2', company_name: 'Example B', status: 'sent' },
        { id: 'r3', rfq_number: 'RFQ-3', company_name: 'Example C', status: 'rejected', updated_at: '2026-09-01T10:00:00Z' },
        { id: 'r4', rfq_number: 'RFQ-4', company_name: 'Example D', status: 'approved' },
      ],
    };
    const c = await open();
    expect([...c.querySelectorAll('[data-testid=lost-month]')].map((m) => m.textContent)).toEqual(['November 20261Price 1', 'October 20261Delivery time 1']);
    const items = () => [...c.querySelectorAll<HTMLElement>('[data-testid=ended-quote]')];
    // ordered after all (r4) is not listed; without a reason first
    expect(items().map((i) => [i.querySelector('.font-mono')!.textContent, i.querySelector('select')!.value])).toEqual([['RFQ-2 v2', ''], ['RFQ-3', ''], ['RFQ-1', 'price']]);

    const pick = async (n: number, value: string) => {
      const select = items()[n].querySelector('select')!;
      await act(async () => {
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await flush(20);
    };
    await pick(0, 'project_stopped');
    await pick(1, 'other');
    expect(fake.upserts).toEqual([
      ['quote_outcomes', { rfq_id: 'r2', quote_version: 2, quote_workflow_id: 'q2', reason: 'project_stopped', source: 'staff' }, { onConflict: 'rfq_id,quote_version,source' }],
      ['quote_outcomes', { rfq_id: 'r3', quote_version: 0, quote_workflow_id: null, reason: 'other', source: 'staff' }, { onConflict: 'rfq_id,quote_version,source' }],
    ]);
  });

  it('nothing yet, and a database without the table', async () => {
    expect((await open()).textContent).toContain('No reason recorded yet.');
    await mounted?.unmount();
    fake.error = { code: '42P01', message: 'x' };
    expect((await open()).textContent).toContain('Not set up yet (database).');
  });
});
