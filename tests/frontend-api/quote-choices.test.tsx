// Quotes with choices in the browser (roadmap WP 2.4): the grid of the approval editor, the picker on the portal quote page
// and "Create Order". The page computes totals with the shared functions, and sends quantities and speeds, never a price.
// Rows and clients are fakes; every value is synthetic.
import { createElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { choiceOf, choiceNet, createOrder, offerWithChoices, orderFromList } from '@/components/quotes/OrderChoice';
import { pickedLines, portalErrorText, quoteTotals, withPicks, type PortalRfq, type QuoteOffer } from '@/components/customer-portal/portalQuote';
import QuoteDetailPage from '@/pages/customer/QuoteDetailPage';
import { choiceDraft, choiceEdit } from '@/pages/dashboard/agent/QuoteChoices';
import { QuoteApprovalEditor } from '@/pages/dashboard/agent/QuoteApprovalEditor';
import type { AgentRunRow, QuotePricingLine } from '@/types/agent';
import { validateQuoteEdits, type AgentApiClient } from '@/utils/agentApi';
import { resetSiteFlags } from '@/lib/siteFlags';
import { act, flush, jsonResponse, render, stubFetch, typeInto, type Mounted } from './helpers';

const db = vi.hoisted(() => ({ row: null as unknown, rfq: null as unknown, offer: null as unknown, offerError: false, calls: [] as Array<[string, Record<string, unknown>]>, answer: null as unknown }));
vi.mock('@/lib/agentDb', () => ({ agentQueries: { listFlags: async () => [], getQuoteWorkflow: async () => db.row }, agentRetry: false, isNotInstalled: () => false }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({ select: () => ({ eq: () => (table === 'rfqs' ? { single: async () => ({ data: db.rfq, error: null }) } : Promise.resolve({ data: [], error: null })) }) }),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.calls.push([fn, args]);
      return fn === 'my_quote_offer' ? db.offerError ? { data: null, error: { message: 'timeout' } } : { data: db.offer ? [db.offer] : [], error: null } : (db.answer ?? { data: [{ order_id: 'o1', po_number: 'PO-1', created: true }], error: null });
    },
  },
}));

const id = (n: number) => `e2000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  db.calls = [];
  db.answer = null;
  db.offerError = false;
});
async function show(node: React.ReactElement, at = '/') {
  mounted = await render(createElement(MemoryRouter, { initialEntries: [at] }, createElement(QueryClientProvider, { client: new QueryClient() }, node)));
  await flush(20);
}
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
  await flush(20);
};
const button = (text: string) => Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent === text)!;
const t = (_k: string, fallback: string) => fallback;

const line: QuotePricingLine = {
  line_no: 1, part_id: 'p1', product_name: 'Bracket', qty: 10, unit_price: 10, manual: false,
  options: { offered: true, edited: false, calculator: [{ qty: 20, unit_price: 8 }], breaks: [{ qty: 20, unit_price: 8, typed: false, calculator: 8, partner_cost: { unit_cost: 5.55 } as never }], express: { offered: true, factor: 1.5, rule_id: 'r', days: 7, typed: [] } },
};
const pricing = { v: 2, currency: 'EUR', shipping: 20, basis: { min_order_value: 150, shipping_flat: 20 }, lines: [line, { line_no: 2, part_id: 'p2', product_name: 'Cover', qty: 1, unit_price: 60, manual: false }] };

describe('the grid of the approval editor', () => {
  const run = { id: id(1), agent: 'quote', status: 'waiting_human', approval_token_sha256: 'a'.repeat(64), output: { quote_workflow_id: id(2), line_count: 2 } } as unknown as AgentRunRow;
  const open = async (p: unknown = pricing) => {
    db.row = { id: id(2), rfq_id: id(3), quote_version: 1, status: 'awaiting_approval', pricing: p, drafts: null, quote_pdf_r2_key: null };
    const decide = vi.fn(async (_body: Record<string, unknown>) => ({ v: 1, ok: true, label: 'Approved' }));
    await show(createElement(QuoteApprovalEditor, { run, api: { decide } as unknown as AgentApiClient, open: true, onOpenChange: () => {}, onDecided: () => {} }));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    return decide;
  };
  const field = (label: string) => document.body.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
  const type = async (label: string, value: string) => {
    await act(async () => typeInto(field(label), value));
  };
  const problem = () => document.body.querySelector('[data-testid=quote-edit-problem]')?.textContent ?? null;

  it('a quote without options looks and is approved as before', async () => {
    const decide = await open({ ...pricing, v: 1, lines: pricing.lines.map(({ options: _o, ...l }: QuotePricingLine) => l) });
    expect(document.body.querySelector('[data-testid=quote-choices-editor]')).toBeNull();
    expect(document.body.textContent).toContain('Net total (display only)');
    await click(button('Approve and send'));
    expect(decide.mock.calls[0][0]).not.toHaveProperty('edits');
  });

  it('shows the proposed prices as hints; an untouched grid sends nothing', async () => {
    const decide = await open();
    expect(document.body.querySelector('[data-testid=choices-2]')).toBeNull();
    expect(field('Line 1, standard price of quantity 2').placeholder).toBe('8.00');
    expect(field('Line 1, express price of quantity 2').placeholder).toBe('12.00');
    expect(document.body.querySelector('[data-testid=choice-row-1-1]')!.textContent).toContain('cost EUR 5.55');
    await click(button('Approve and send'));
    expect(decide.mock.calls[0][0]).not.toHaveProperty('edits');
  });

  it('quantities, typed prices and express days go out as one edit; what cannot go out stops the approval', async () => {
    const decide = await open();
    await click(button('Add a quantity'));
    expect(problem()).toBe('Line 1: enter a whole number of pieces');
    await type('Line 1, quantity 3', '100');
    expect(problem()).toBe('Line 1: enter a price for 100 pieces');
    expect(button('Approve and send').disabled).toBe(true);
    await type('Line 1, standard price of quantity 3', '9');
    expect(problem()).toBe('Line 1: the price for 100 pieces is above the price for fewer');
    await type('Line 1, standard price of quantity 3', '6,50');
    expect(problem()).toBeNull();
    await type('Line 1, working days of express delivery', '30');
    expect(problem()).toContain('fewer than the standard 21 working days');
    await type('Line 1, working days of express delivery', '5');
    await type('Line 1, express price of 10 pieces', '18');
    await click(button('Approve and send'));
    expect(decide.mock.calls[0][0]).toMatchObject({
      edits: { options: [{ line_no: 1, offered: true, breaks: [{ qty: 20, unit_price: null }, { qty: 100, unit_price: 6.5 }], express: { offered: true, days: 5, prices: [{ qty: 10, unit_price: 18 }] } }] },
    });
  });

  it('a suggested quantity without a price stops nothing and is not sent; with a price it is on offer', async () => {
    const open10 = { ...line, options: { ...line.options!, calculator: [], breaks: [50, 100].map((qty) => ({ qty, unit_price: null, typed: false, calculator: null, partner_cost: { unit_cost: qty / 10 } as never })), express: { ...line.options!.express, offered: false } } };
    const decide = await open({ ...pricing, lines: [open10] });
    expect(field('Line 1, quantity 2').value).toBe('50');
    expect(document.body.querySelector('[data-testid=choice-row-1-1]')!.textContent).toContain('cost EUR 5.00');
    expect(document.body.querySelector('[data-testid=choice-row-1-1]')!.textContent).toContain('Not on offer without a price');
    expect(problem()).toBeNull();
    await type('Line 1, standard price of quantity 3', '9');
    expect(problem()).toBeNull();
    await click(button('Approve and send'));
    expect(decide.mock.calls[0][0]).toMatchObject({ edits: { options: [{ line_no: 1, breaks: [{ qty: 100, unit_price: 9 }] }] } });
  });

  it('a line can opt out', async () => {
    const decide = await open();
    await click(document.body.querySelector<HTMLInputElement>('[data-testid=choices-1] input[type=checkbox]')!);
    expect(document.body.querySelector('[data-testid=choice-row-1-0]')).toBeNull();
    await click(button('Approve and send'));
    expect(decide.mock.calls[0][0]).toMatchObject({ edits: { options: [{ line_no: 1, offered: false }] } });
  });

  it('a form put back to its start is no edit; an unknown line is refused', () => {
    expect(choiceEdit(line, choiceDraft(line)!, Number)).toEqual({ edit: null, invalid: null });
    const edit = { line_no: 9, offered: false, breaks: [], express: { offered: false, days: null, prices: [] } };
    expect(validateQuoteEdits({ options: [edit] }, 2)).toBe('Choices: unknown line');
  });
});

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const option = (qty: number, speed: 'standard' | 'express', unit_price: number, days: number) => ({ qty, speed, unit_price, line_total: Math.round(qty * unit_price * 100) / 100, days });
const offer: QuoteOffer = {
  quote_version: 3, offer_date: day(0), valid_until: day(14), sent_at: `${day(0)}T10:00:00Z`, pdf_emailed: true,
  options: {
    min_order_value: 200, shipping: 35,
    lines: [
      { line_no: 1, part_id: 'p1', qty: 10, options: [option(10, 'standard', 10, 21), option(20, 'standard', 9.01, 21), option(10, 'express', 12.5, 7), option(20, 'express', 11.26, 7)] },
      { line_no: 2, part_id: 'p2', qty: 2, options: [option(2, 'standard', 20, 21)] },
    ],
  },
};
const rfq: PortalRfq = {
  id: id(3), rfq_number: 'RFQ-1', status: 'sent', currency: 'EUR', country: 'DE', vat_id: 'DE123456789', shipping_cost: 35,
  parts_details: [
    { id: 'p1', product_name: 'Bracket', quantity: 10, unit_price: 10, total_price: 100 },
    { id: 'p2', product_name: 'Cover', quantity: 2, unit_price: 20, total_price: 40 },
    { id: 's', product_name: 'Minimum order surcharge', quantity: 1, unit_price: 60, total_price: 60, original_values: { source: 'quote_surcharge' } },
  ],
};

describe('picks', () => {
  const net = (picks: Parameters<typeof withPicks>[2]) => quoteTotals(withPicks(rfq, offer.options!, picks).rfq).net;
  it('the totals are those the server stores: chosen lines, minimum once, shipping', () => {
    expect(net({})).toBe(235);
    expect(net({})).toBe(quoteTotals(rfq).net);
    expect(net({ 1: { qty: 20, speed: 'express' } })).toBe(300.2);
    expect(net({ 1: { qty: 10, speed: 'express' } })).toBe(235); // 165 up to 200
    expect(withPicks(rfq, offer.options!, { 1: { qty: 20, speed: 'express' } }).days).toBe(21);
  });
  it('a pick that is no longer on offer falls back to what was requested', () => {
    expect(pickedLines(offer.options!, { 1: { qty: 50, speed: 'standard' } })[0]).toEqual({ line_no: 1, qty: 10, speed: 'standard' });
  });
  it('Create Order sends a choice only when staff picked one', () => {
    expect(choiceOf(offer, {})).toBeNull();
    expect(choiceOf({ ...offer, options: undefined }, { 1: { qty: 20, speed: 'express' } })).toBeNull();
    expect(choiceOf(offer, { 1: { qty: 20, speed: 'express' } })).toEqual({ quote_version: 3, lines: [{ line_no: 1, qty: 20, speed: 'express' }, { line_no: 2, qty: 2, speed: 'standard' }] });
    expect(choiceNet(rfq, offer, { 1: { qty: 20, speed: 'express' } })).toBe(300.2);
    expect(choiceNet(rfq, null, {})).toBeNull();
  });
  it.each([
    ['This choice is not part of the quote.', 'This choice is not part of the quote. Please choose again.'],
    ['This quote has changed. Please reload the page.', 'The quote has changed. Please check it and choose again.'],
    ['This quote is already accepted with another choice.', 'This quote is already accepted with another choice. You find the order under Orders.'],
    ['This quote has expired.', 'This quote has expired. Ask us for an updated quote.'],
  ])('%s', (server, shown) => expect(portalErrorText(new Error(server), t)).toBe(shown));
});

describe('an order made by staff', () => {
  const { options: _o, ...plain } = offer;
  const written = () => db.calls.filter(([fn]) => fn === 'order_create_from_rfq');
  it('from the request list: a quote with choices is asked for, any other one is ordered on the server', async () => {
    db.offer = offer;
    expect(await orderFromList(rfq.id)).toBe('choose');
    expect(written()).toEqual([]);
    for (const o of [plain, null]) {
      db.offer = o;
      expect(await orderFromList(rfq.id)).toEqual({ orderId: 'o1', poNumber: 'PO-1', created: true });
    }
    expect(written().map(([, args]) => args)).toEqual([{ p_rfq_id: rfq.id }, { p_rfq_id: rfq.id }]);
  });
  it('an offer that could not be read is not a quote without choices', async () => {
    db.offerError = true;
    await expect(offerWithChoices(rfq.id)).rejects.toThrow('timeout');
    await expect(orderFromList(rfq.id)).rejects.toThrow('no order was created');
    expect(written()).toEqual([]);
  });
  it('an order that is already there, and a refusal', async () => {
    db.answer = { data: [{ order_id: 'o1', po_number: 'PO-1', created: false }], error: null };
    expect((await createOrder(rfq.id, null)).created).toBe(false);
    db.answer = { data: null, error: { message: 'A declined request cannot become an order.' } };
    await expect(createOrder(rfq.id, null)).rejects.toThrow('declined');
  });
});

describe('the portal quote page', () => {
  const page = async (o: unknown, more: Record<string, unknown> = {}) => {
    db.rfq = { ...rfq, ...more };
    db.offer = o;
    await show(createElement(Routes, null, createElement(Route, { path: '/customer/quotes/:id', element: createElement(QuoteDetailPage) }), createElement(Route, { path: '*', element: createElement('p', null, 'elsewhere') })), `/customer/quotes/${rfq.id}`);
  };
  const accept = () => click(button('Accept quote and order'));
  const accepted = () => db.calls.find(([fn]) => fn === 'quote_accept')?.[1];

  it('a quote without options has no picker and sends the request id alone', async () => {
    const { options: _o, ...plain } = offer;
    await page(plain);
    expect(document.body.querySelector('[data-testid=quote-choices]')).toBeNull();
    await accept();
    expect(accepted()).toEqual({ p_rfq_id: rfq.id });
  });

  it('the total follows the pick, and only quantities and speeds are sent', async () => {
    await page(offer);
    const radios = Array.from(document.body.querySelectorAll<HTMLInputElement>('[data-testid=quote-choices] input[type=radio]'));
    expect(radios.map((r) => r.checked)).toEqual([true, false, false, false]);
    const side = () => document.body.querySelector('aside')!.textContent!;
    expect(side()).toContain('235.00');
    await click(radios[3]);
    expect(side()).toContain('300.20');
    expect(document.body.textContent).not.toContain('Minimum order surcharge');
    await accept();
    expect(accepted()).toEqual({ p_rfq_id: rfq.id, p_choice: { quote_version: 3, lines: [{ line_no: 1, qty: 20, speed: 'express' }, { line_no: 2, qty: 2, speed: 'standard' }] } });
    expect(JSON.stringify(accepted())).not.toMatch(/price|total/);
  });

  it('while quote.no_account is on, the pick goes along with the details of the order', async () => {
    resetSiteFlags();
    stubFetch(() => jsonResponse(200, { v: 1, flags: { 'quote.no_account': {} } }));
    const known = { company_name: 'Buyer', vat_id: 'DE123456789', address: 'Street 1', city: 'Town', zip_code: '12345', country: 'Germany' };
    try {
      await page(offer, known);
      await click(Array.from(document.body.querySelectorAll<HTMLInputElement>('[data-testid=quote-choices] input[type=radio]'))[3]);
      await accept();
      expect(accepted()).toMatchObject({ p_rfq_id: rfq.id, p_details: { company_name: 'Buyer', vat_id: 'DE123456789' }, p_choice: { quote_version: 3 } });
    } finally {
      resetSiteFlags();
      vi.unstubAllGlobals();
    }
  });

  it('a refusal reads the offer again and keeps the page', async () => {
    db.answer = { data: null, error: { message: 'This quote has changed. Please reload the page.' } };
    await page(offer);
    await accept();
    expect(db.calls.filter(([fn]) => fn === 'my_quote_offer')).toHaveLength(2);
    expect(document.body.querySelector('[data-testid=quote-choices]')).not.toBeNull();
  });
});
