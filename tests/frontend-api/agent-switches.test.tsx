// "Agent switches" (src/pages/dashboard/agent/AgentSwitches.tsx, roadmap WP 1.3): sentence, "needs first", cost and
// cap, and the bodies the switch and the cap form send. Rows come from a mocked listFlags(), the API client is a fake.
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AgentSwitches, centsOf, dollars } from '@/pages/dashboard/agent/AgentSwitches';
import type { FeatureFlagRow } from '@/types/agent';
import type { AgentApiClient } from '@/utils/agentApi';
import { act, flush, render, typeInto, type Mounted } from './helpers';

const row = (key: string, more: Record<string, unknown> = {}) => ({ key, enabled: false, value: { mode: 'assist' }, description: null, rev: 7, kv_synced_rev: 7, kv_seed_pending: false, updated_at: null, ...more }) as unknown as FeatureFlagRow;
const db = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('@/lib/agentDb', () => ({ agentQueries: { listFlags: async () => db.rows }, agentRetry: false, isNotInstalled: () => false }));

let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});

async function open(api: Partial<AgentApiClient>) {
  const client = new QueryClient();
  mounted = await render(createElement(QueryClientProvider, { client }, createElement(AgentSwitches, { api: { canEditFlags: true, ...api } as AgentApiClient })));
  await flush(20);
  return mounted.container;
}
const card = (c: HTMLElement, key: string) => c.querySelector<HTMLElement>(`[data-flag="${key}"]`)!;
const click = async (el: Element | null | undefined) => {
  await act(async () => (el as HTMLElement).click());
  await flush();
};
const button = (el: HTMLElement, text: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent === text);

describe('AgentSwitches', () => {
  it('shows what is missing, the cost and the cap; the switch and the cap form send one edit each', async () => {
    db.rows = [row('agent.quote'), row('agent.content_daily', { enabled: true }), row('seo.strict_404')];
    const editFlag = vi.fn(async (b: { key: string }) => ({ v: 1, ok: true, key: b.key, rev: 8, kv: 'written' }));
    const flagStates = async () => ({ v: 1, ok: true, month: '2026-12', flags: [
      { key: 'agent.quote', missing: ['Enter your price rules.'], cost: { spent_cents: 2000, unpriced_runs: 0, cap_cents: 2000 } },
      { key: 'agent.content_daily', missing: [], cost: { spent_cents: 250, unpriced_runs: 2, cap_cents: null } },
    ] });
    const c = await open({ editFlag, flagStates } as unknown as Partial<AgentApiClient>);
    expect(card(c, 'agent.quote').textContent).toContain('Needs first');
    expect(card(c, 'agent.quote').textContent).toContain('Enter your price rules.');
    expect(card(c, 'agent.quote').textContent).toContain('cap reached');
    const daily = card(c, 'agent.content_daily');
    expect(daily.textContent).toContain('Monthly cap: no cap');
    expect(daily.textContent).toContain('2 runs used a model without a known price');
    expect(card(c, 'seo.strict_404').querySelector<HTMLButtonElement>('[role=switch]')!.disabled).toBe(true);

    await click(card(c, 'agent.quote').querySelector('[role=switch]'));
    expect(editFlag).toHaveBeenLastCalledWith({ v: 1, key: 'agent.quote', expected_rev: 7, enabled: true });
    await click(button(daily, 'Change cap'));
    // The form of the flag's own cap stands below its settings (topics and fact check have a limit of their own).
    await act(async () => typeInto([...daily.querySelectorAll('input')].at(-1)!, '12,50'));
    await click(Array.from(daily.querySelectorAll('button')).filter((b) => b.textContent === 'Save').at(-1));
    expect(editFlag).toHaveBeenLastCalledWith({ v: 1, key: 'agent.content_daily', expected_rev: 7, enabled: true, settings: { max_cost_cents_per_month: 1250 } });
  });

  it('works without the states (older server)', async () => {
    db.rows = [row('agent.quote')];
    const c = await open({ flagStates: async () => { throw new Error('404'); } });
    expect(c.textContent).toContain('The switches still work');
    expect(card(c, 'agent.quote').textContent).toContain('AI cost this month: not known');
  });

  it('amounts', () => {
    expect(['20', '12,50', '$3.5', '0', '10000', '10001', '-1', 'x', '1.234', ''].map(centsOf)).toEqual([2000, 1250, 350, 0, 1_000_000, null, null, null, null, null]);
    expect([0, 0.4, 1250, 123456].map(dollars)).toEqual(['$0.00', '< $0.01', '$12.50', '$1,234.56']);
  });
});
