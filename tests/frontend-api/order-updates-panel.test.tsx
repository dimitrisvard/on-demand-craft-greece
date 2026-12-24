// "Delivery updates" (src/components/shared/OrderUpdatesPanel.tsx, roadmap WP 4.4): nothing while the flag is off,
// what staff and what a partner see, and the requests of the buttons. The function is a stub.
import { createElement } from 'react';
import OrderUpdatesPanel from '@/components/shared/OrderUpdatesPanel';
import { act, flush, render, typeInto, type Mounted } from './helpers';

const ORDER = '50000000-0000-4000-8000-000000000001';
const base = { enabled: true, role: 'partner', production_status: 'ready', shipping_status: null, carrier: null, tracking_number: null, shipped_at: null, delivered_at: null, photos: [] };
let mounted: Mounted | null = null;
let reported: Array<string | null>;
let calls: Array<{ url: string; method: string; body: unknown }>;
let answers: Array<{ status?: number; body: unknown }>;

beforeEach(() => {
  calls = [];
  reported = [];
  answers = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method ?? 'GET', body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
    const a = answers.shift() ?? { body: { enabled: false } };
    return new Response(JSON.stringify(a.body), { status: a.status ?? 200 });
  });
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});

async function open(...list: typeof answers) {
  answers = list;
  mounted = await render(createElement(OrderUpdatesPanel, { orderId: ORDER, productionStatus: 'pending', onProductionStatus: (s) => { reported.push(s); } }));
  await flush(20);
  return mounted.container;
}
const button = (c: HTMLElement, text: string) => Array.from(c.querySelectorAll('button')).find((b) => b.textContent === text);
const click = async (el: Element | undefined) => {
  await act(async () => (el as HTMLElement).click());
  await flush(20);
};

describe('OrderUpdatesPanel', () => {
  it('renders nothing while the function says off, refuses or fails', async () => {
    expect((await open({ body: { enabled: false } })).innerHTML).toBe('');
    await mounted?.unmount();
    expect((await open({ status: 404, body: { error: 'not_found' } })).innerHTML).toBe('');
  });

  it('partner: ships with carrier and number, and sees neither mails nor staff buttons', async () => {
    const c = await open({ body: base }, { body: { ...base, shipping_status: 'shipped', carrier: 'DHL', tracking_number: '123', shipped_at: '2026-12-20T10:00:00Z' } });
    expect(c.textContent).not.toContain('Mails to the customer');
    await typeInto(c.querySelector<HTMLInputElement>('#order-carrier')!, 'DHL');
    await typeInto(c.querySelector<HTMLInputElement>('#order-tracking')!, '123');
    await click(button(c, 'Mark as shipped'));
    expect(calls[1]).toEqual({ url: '/functions/v1/order-updates', method: 'POST', body: { order_id: ORDER, action: 'shipped', carrier: 'DHL', tracking_number: '123' } });
    expect(button(c, 'Mark as delivered')).toBeTruthy();
    expect(button(c, 'Mark as shipped')).toBeUndefined();
    expect(button(c, 'Not shipped yet')).toBeUndefined();
  });

  it.each(['staff', 'partner'])('%s: in production, then ready, and the page hears of it', async (role) => {
    const c = await open({ body: { ...base, role, production_status: 'pending' } }, { body: { ...base, role, production_status: 'in_production' } }, { body: { ...base, role } });
    await typeInto(c.querySelector<HTMLInputElement>('#order-tracking')!, '123');
    expect(button(c, 'Mark as ready to ship')).toBeUndefined();
    await click(button(c, 'Set to "In production"'));
    expect(calls.at(-1)?.body).toEqual({ order_id: ORDER, action: 'in_production' });
    expect(Boolean(button(c, 'Not in production yet'))).toBe(role === 'staff');
    await click(button(c, 'Mark as ready to ship'));
    expect(calls.at(-1)?.body).toEqual({ order_id: ORDER, action: 'ready' });
    expect([reported, calls.length]).toEqual([['in_production', 'ready'], 3]);
    expect(c.querySelector<HTMLInputElement>('#order-tracking')?.value).toBe('123');
  });

  it('staff: "no more requests" asks first', async () => {
    const staff = { ...base, role: 'staff', mails: [], review: null };
    const c = await open({ body: { ...staff, no_requests: false } }, { body: { ...staff, no_requests: true } });
    const ask = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    vi.stubGlobal('confirm', ask);
    await click(button(c, 'Customer wants no more requests'));
    expect(calls).toHaveLength(1);
    await click(button(c, 'Customer wants no more requests'));
    expect(calls.at(-1)?.body).toEqual({ order_id: ORDER, action: 'no_requests' });
    expect(c.textContent).toContain('This customer wants no requests for a rating');
  });

  it('staff: mails with their state, the rating, a photo to approve; a refusal is shown', async () => {
    const c = await open(
      { body: { ...base, role: 'staff', shipping_status: 'delivered', delivered_at: '2026-12-20T10:00:00Z', photos: [{ id: 'p1', created_at: '2026-12-19T10:00:00Z', approved: false, by: 'partner' }], mails: [{ kind: 'order_shipped', status: 'waiting', error: null, run_id: 'r', at: '2026-12-20T10:00:00Z' }, { kind: 'order_delivered', status: 'skipped', error: 'no_recipient', run_id: null, at: '2026-12-20T10:00:00Z' }], review: { rating: 2, comment: '<b>rough</b>', at: '2026-12-20T10:00:00Z' } } },
      { status: 404, body: {} },
      { status: 409, body: { error: 'conflict' } },
    );
    expect(c.textContent).toContain('Waits for your approval');
    expect(c.textContent).toContain('Not sent (no recipient)');
    expect(c.textContent).toContain('Rating: 2 of 5');
    expect(c.querySelector('b')).toBeNull();
    await click(button(c, 'Approve'));
    expect(calls.at(-1)?.body).toEqual({ order_id: ORDER, action: 'approve_photo', photo_id: 'p1' });
    expect(c.querySelector('[role=alert]')?.textContent).toBe('That did not work. Please try again.');
  });
});
