// Parts without a price and the VAT line of an order (QA report of 28 Dec 2026, P1-4 and P1-5), and the one place that shows
// messages (P1-2).
import { createElement } from 'react';
import { unpricedParts, UnpricedPartsNotice } from '@/components/quotes/unpricedParts';
import { OrderAmounts, vatLabel, withNet } from '@/components/dashboard/orders/orderAmounts';
import { act, flush, render, type Mounted } from './helpers';

let mounted: Mounted | null = null;
afterEach(async () => { await mounted?.unmount(); mounted = null; });
const show = async (el: Parameters<typeof render>[0]) => (mounted = await render(el)).container;

describe('parts without a price', () => {
  it('names each one; a price of 0 or no text for the name counts too', () => {
    expect(unpricedParts([{ product_name: 'A', unit_price: 5 }, { product_name: 'B', unit_price: 0 }, { product_name: 'C' }, { unit_price: '' }, { product_name: 'E', unit_price: '2.50' }])).toEqual(['B', 'C', 'Part 4']);
    expect([unpricedParts(null), unpricedParts('x')]).toEqual([[], []]);
  });
  it('the notice lists them, and is not there when all have a price', async () => {
    const c = await show(createElement(UnpricedPartsNotice, { names: ['B', 'C'], what: 'order' }));
    expect(c.querySelector('[role="alert"]')?.textContent).toContain('2 parts have no price');
    expect(Array.from(c.querySelectorAll('li')).map((l) => l.textContent)).toEqual(['B', 'C']);
    await mounted?.unmount();
    expect((await show(createElement(UnpricedPartsNotice, { names: [], what: 'quote' }))).innerHTML).toBe('');
  });
});

describe('the amounts of an order', () => {
  const money = (n: number) => `EUR ${n.toFixed(2)}`;
  const greek = { sale_net: 250, sale_vat_rule: 'greek', sale_vat_rate: 0.24, sale_vat_amount: 60, total_amount: 310 };
  it('net, VAT and total are three labelled lines', async () => {
    const text = (await show(createElement(OrderAmounts, { order: greek, money }))).textContent;
    expect(text).toBe('Net amount (parts and delivery)EUR 250.00VAT 24%EUR 60.00Total incl. VATEUR 310.00');
  });
  it('reverse charge and VAT on the invoice add nothing to the net amount', async () => {
    const rc = { sale_net: 250, sale_vat_rule: 'reverse_charge', sale_vat_amount: 0, total_amount: 250 };
    expect(vatLabel(rc)).toContain('reverse charge');
    expect((await show(createElement(OrderAmounts, { order: { ...rc, sale_vat_rule: 'on_invoice', sale_vat_amount: null }, money }))).textContent).toContain('VATset on the invoiceTotalEUR 250.00');
  });
  it('an order from before says that its total can contain VAT', async () => {
    expect((await show(createElement(OrderAmounts, { order: { total_amount: 310 }, money }))).textContent).toContain('can contain 24% VAT');
  });
  it('a changed net amount gives a new VAT amount and total', () => {
    expect(withNet(greek, 99.99)).toEqual({ sale_net: 99.99, sale_vat_amount: 24, total_amount: 123.99 });
    expect(withNet({ sale_vat_rule: 'on_invoice' }, 100)).toEqual({ sale_net: 100, sale_vat_amount: null, total_amount: 100 });
  });
});

describe('messages', () => {
  it('one host shows the messages of both ways to send one', async () => {
    const [{ ToastHost }, { toast }, { toast: short }] = await Promise.all([import('@/components/ToastHost'), import('@/hooks/use-toast'), import('@/lib/toast')]);
    const c = await show(createElement(ToastHost));
    expect(c.textContent).toBe('');
    await act(async () => { toast({ title: 'Email Error', description: 'Not sent' }); short.success('Saved'); });
    for (let i = 0; i < 20 && !document.body.textContent?.includes('Saved'); i++) await flush();
    await vi.waitFor(() => { expect(document.body.textContent).toContain('Email Error'); expect(document.body.textContent).toContain('Saved'); });
  });
});
