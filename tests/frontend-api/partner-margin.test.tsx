// Price from the partner's cost on the dashboard (roadmap WP 4.2): the form for margin and minimum order value on the
// "Agent switches" card, and cost, margin, price and past quotes in the quote editor. Rows and API client are fakes.
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MarginForm, readMargin } from '@/components/partner-cost/MarginForm';
import { QuoteApprovalEditor } from '@/pages/dashboard/agent/QuoteApprovalEditor';
import type { AgentRunRow } from '@/types/agent';
import { AgentApiRequestError, type AgentApiClient } from '@/utils/agentApi';
import type { MarginRules, MarginRulesState } from '../../workers/shared/src/business/partner-cost';
import { act, flush, render, typeInto, type Mounted } from './helpers';

const db = vi.hoisted(() => ({ row: null as unknown }));
vi.mock('@/lib/agentDb', () => ({ agentQueries: { listFlags: async () => [{ key: 'quote.partner_cost_link', enabled: true }], getQuoteWorkflow: async () => db.row }, agentRetry: false, isNotInstalled: () => false }));

const id = (n: number) => `e2000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});
async function show(node: React.ReactElement) {
  mounted = await render(createElement(MemoryRouter, null, createElement(QueryClientProvider, { client: new QueryClient() }, node)));
  await flush(20);
}
const button = (text: string) => Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent === text)!;
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
  await flush(20);
};
const type = async (el: HTMLInputElement, value: string) => {
  await act(async () => typeInto(el, value));
};

describe('the margin form', () => {
  const state = (o: Partial<MarginRulesState> = {}): MarginRulesState => ({ v: 1, ok: true, margin_percent: null, min_order_value: null, currency: 'EUR', special_rules: 0, ...o });
  const open = async (stored: MarginRulesState, save = vi.fn(async (r: MarginRules) => state(r))) => {
    await show(createElement(MarginForm, { api: { marginRules: async () => stored, saveMarginRules: save } as unknown as AgentApiClient }));
    const [margin, minimum] = Array.from(document.body.querySelectorAll('input'));
    return { save, margin, minimum };
  };

  it.each([
    ['', '', { margin_percent: null, min_order_value: null }],
    ['0', '', { margin_percent: 0, min_order_value: null }],
    ['32,5', '150', { margin_percent: 32.5, min_order_value: 150 }],
    ['99.99', '0.01', { margin_percent: 99.99, min_order_value: 0.01 }],
  ])('accepts %j and %j', (m, o, rules) => expect(readMargin(m, o)).toEqual({ rules: { ...rules, currency: 'EUR' } }));

  it.each([['100', ''], ['120', ''], ['-5', ''], ['30 %', ''], ['1.234', ''], ['abc', '']])('refuses the margin %j', (m, o) => expect(readMargin(m, o)).toEqual({ problem: expect.stringContaining('Margin') }));
  it.each(['0', '-1', '1.500,00', '10.001', 'x'])('refuses the minimum %j', (o) => expect(readMargin('30', o)).toEqual({ problem: expect.stringContaining('Minimum') }));

  it('starts empty and proposes nothing; shows an example, stops a wrong value, saves both values', async () => {
    const { save, margin, minimum } = await open(state());
    expect([margin.value, minimum.value]).toEqual(['', '']);
    expect(document.body.textContent).toContain('you enter the price yourself');
    expect(button('Save').disabled).toBe(true);
    await type(margin, '100');
    expect(document.body.querySelector('[role=alert]')?.textContent).toContain('below 100');
    expect(button('Save').disabled).toBe(true);
    await type(margin, '30');
    await type(minimum, '150');
    expect(document.body.querySelector('[data-testid=margin-example]')?.textContent).toContain('a price of €142.86');
    await click(button('Save'));
    expect(save).toHaveBeenCalledWith({ margin_percent: 30, min_order_value: 150, currency: 'EUR' });
    expect(button('Save').disabled).toBe(true);
  });

  it('shows the stored values and other rules; a save that lost the race keeps the form usable', async () => {
    const save = vi.fn(async () => {
      throw new AgentApiRequestError('stale', 409);
    });
    const { margin, minimum } = await open(state({ margin_percent: 25, min_order_value: 80, special_rules: 2 }), save as never);
    expect([margin.value, minimum.value]).toEqual(['25', '80']);
    expect(document.body.textContent).toContain('2 more rule(s)');
    await type(margin, '');
    await click(button('Save'));
    expect(save).toHaveBeenCalledWith({ margin_percent: null, min_order_value: 80, currency: 'EUR' });
    expect(document.body.querySelector('[data-testid=margin-form]')).not.toBeNull();
  });
});

describe('the quote editor', () => {
  const cost = { request_id: 'r', partner_id: 'p', currency: 'EUR', quantity: 10, unit_cost: 7, lead_time_days: 6, note: 'steel in stock' };
  const hit = (n: number, score: number) => ({ quote_workflow_id: id(n), line_no: 1, score, unit_price_eur: n, outcome: n === 11 ? 'won' : 'lost', rfq_id: id(n), qty: 10 });
  const pricing = {
    currency: 'EUR', revision: 1, shipping: 20, basis: { min_order_value: 150, shipping_flat: 20 },
    lines: [
      { line_no: 1, product_name: 'Bracket', qty: 10, unit_price: 10, suggested_unit_price: 8.5, manual: false, partner_cost: cost, partner_price: { margin: 0.3, rule_id: 'x', unit_price: 10 } },
      { line_no: 2, product_name: 'Cover', qty: 1, unit_price: 12, suggested_unit_price: 12, manual: false },
    ],
    similar: [{ line_no: 1, hits: [hit(11, 0.7), hit(12, 0.95), hit(13, 0.8), hit(14, 0.9)] }],
  };
  const run = { id: id(1), agent: 'quote', status: 'waiting_human', approval_token_sha256: 'a'.repeat(64), output: { quote_workflow_id: id(2), line_count: 2 } } as unknown as AgentRunRow;
  const open = async (p: unknown = pricing, drafts: unknown = null) => {
    db.row = { id: id(2), rfq_id: id(3), quote_version: 1, status: 'awaiting_approval', pricing: p, drafts, quote_pdf_r2_key: null };
    const decide = vi.fn(async (_body: Record<string, unknown>) => ({ v: 1, ok: true, label: 'Approved' }));
    await show(createElement(QuoteApprovalEditor, { run, api: { decide } as unknown as AgentApiClient, open: true, onOpenChange: () => {}, onDecided: () => {} }));
    return decide;
  };
  const price = (n: number) => document.body.querySelector<HTMLInputElement>(`[aria-label="Unit price of line ${n}"]`)!;
  const costBox = () => document.body.querySelector('[data-testid=partner-cost-1]')!.textContent;

  it('shows cost, margin and price, the three past quotes most alike, and the minimum; the margin follows a typed price', async () => {
    const decide = await open();
    const text = document.body.textContent!;
    expect(costBox()).toContain('Margin at this price: 30 %');
    expect(text).toContain('from the cost, 30 % margin');
    expect(text).toContain('calculator EUR 8.50');
    expect(document.body.querySelector('[data-testid=quote-repriced]')).not.toBeNull();
    const past = Array.from(document.body.querySelectorAll<HTMLAnchorElement>('a[href^="/dashboard/requests/"]'));
    expect(past.map((a) => a.textContent)).toEqual(['EUR 12.00 at 10 pcs, lost, 95 % alike', 'EUR 14.00 at 10 pcs, lost, 90 % alike', 'EUR 13.00 at 10 pcs, lost, 80 % alike']);
    expect(text).toContain('EUR 170.00');
    expect(text).toContain('With EUR 38.00 up to the minimum order value of EUR 150.00');
    await type(price(1), '14');
    expect(costBox()).toContain('Margin at this price: 50 %');
    await type(price(1), '5');
    expect(costBox()).toContain('-40 % (below the cost)');
    await click(button('Approve and send'));
    expect(decide.mock.calls[0][0]).toMatchObject({ verb: 'approve', edits: { revision: 1, overrides: [{ line_no: 1, unit_price: 5 }] } });
  });

  it('the mails that follow stand beside new prices, without cost or margin, and the approval still names the revision only', async () => {
    const mail = (n: number) => ({ subject: `Subject ${n}`, body_text: `Text ${n}` });
    const decide = await open(pricing, { subject: 'Offer', body_text: 'Dear customer', language: 'en', followups: [mail(1), mail(2), mail(3)], closing: mail(4) });
    await act(async () => new Promise((r) => setTimeout(r, 0))); // the effect that fills subject and text
    expect(document.body.querySelector<HTMLTextAreaElement>('#agent-quote-body')!.value).toBe('Dear customer');
    const later = document.body.querySelector('[data-testid=quote-later-mails]')!.textContent!;
    expect(later).toContain('Mails that follow when there is no answer (4)');
    expect(later).toContain('Text 4');
    expect(later).not.toMatch(/margin|cost/i);
    expect(document.body.querySelector('[data-testid=quote-repriced]')).not.toBeNull();
    await click(button('Approve and send'));
    expect(decide.mock.calls[0][0]).toMatchObject({ verb: 'approve', edits: { revision: 1 } });
    expect(decide.mock.calls[0][0].edits).toEqual({ revision: 1 });
  });

  it('why a line has no price is said in words, not in codes', async () => {
    await open({ ...pricing, lines: [{ line_no: 1, product_name: 'Bracket', qty: 10, unit_price: null, suggested_unit_price: null, manual: true, manual_reasons: ['flat_unchecked', 'thickness_missing'] }] });
    expect(document.body.textContent).toContain('the flat pattern was not checked: open it on the request page, thickness missing');
  });

  it('a quote no partner changed is approved as before: no revision in the body', async () => {
    const { revision: _r, similar: _s, ...before } = pricing;
    const decide = await open(before);
    await click(button('Approve and send'));
    expect(decide.mock.calls[0][0]).not.toHaveProperty('edits');
    expect(document.body.querySelector('[data-testid=quote-repriced]')).toBeNull();
  });
});
