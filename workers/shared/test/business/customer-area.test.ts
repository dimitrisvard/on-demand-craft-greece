// Rules of the customer area (roadmap WP 8.1): the steps of an order, and which file is a part with which price.
import { describe, expect, it } from 'vitest';
import { orderOfPath, orderPath, orderTimeline, partsLibrary, SENT_TOLERANCE_MS, sentPrices, type LibraryRows } from '../../src/business/customer-area';

const ID = '50000000-0000-4000-8000-000000000001';

describe('orderTimeline', () => {
  const steps = (o: Parameters<typeof orderTimeline>[0], events: Parameters<typeof orderTimeline>[1] = []) => orderTimeline(o, events, [{ kind: 'order_shipped', sent_at: '2026-12-05' }]).map((s) => [s.done, s.at, s.mailed_at]);
  it('a step that was taken back is open again, whatever events and mails say', () => {
    const started = [{ payload: { production_status: 'in_production' }, created_at: '2026-12-02' }, { payload: { production_status: 'in_production' }, created_at: '2026-12-03' }, { payload: 'x', created_at: '2026-12-09' }];
    expect(steps({ production_status: 'pending', created_at: '2026-12-01' }, started)).toEqual([[true, '2026-12-01', null], [false, null, null], [false, null, null], [false, null, null]]);
    expect(steps({ production_status: 'ready', created_at: '2026-12-01' }, started)[1]).toEqual([true, '2026-12-03', null]);
  });
  it('a step without a recorded time has no date', () => {
    expect(steps({ shipping_status: 'delivered', created_at: '2026-12-01', delivered_at: '2026-12-06' })).toEqual([[true, '2026-12-01', null], [true, null, null], [true, null, '2026-12-05'], [true, '2026-12-06', null]]);
  });
});

describe('partsLibrary', () => {
  const rows = (o: Partial<LibraryRows> = {}): LibraryRows => ({
    rfqs: [{ id: 'r', rfq_number: 'RFQ-1', status: 'sent', currency: 'EUR', created_at: '2026-12-01', updated_at: '2026-12-02T10:00:00Z', parts_details: [{ id: 'p', product_name: 'A', quantity: 10, unit_price: 3 }] }],
    files: [{ id: 'f', rfq_id: 'r', part_id: 'p', file_name: 'a.step', file_path: 'r/a.step', sha256: 'h1' }], orders: [], items: [], offers: [], sent: [], ...o,
  });
  const only = (o: Partial<LibraryRows>) => { const l = partsLibrary(rows(o)).parts; expect(l).toHaveLength(1); return l[0]; };
  const sent = [{ rfq_id: 'r', created_at: '2026-12-02T10:00:00Z' }];

  it('a price that was typed but never sent is not shown; a sent one is, with day and quantity', () => {
    expect(only({}).last_price).toBeNull();
    expect(only({ sent }).last_price).toEqual({ unit_price: 3, quantity: 10, currency: 'EUR', day: '2026-12-02', source: 'quote' });
  });
  it('changed after the sending: nobody knows which price the quote had', () => {
    const at = (ms: number) => [{ ...rows().rfqs[0], updated_at: new Date(Date.parse(sent[0].created_at) + ms).toISOString() }];
    expect(only({ sent, rfqs: at(SENT_TOLERANCE_MS) }).last_price).not.toBeNull();
    expect(only({ sent, rfqs: at(SENT_TOLERANCE_MS + 1) }).last_price).toBeNull();
  });
  it('prices kept at the sending stay, whatever becomes of the request; the e-mailed offer still comes first', () => {
    const later = [{ ...rows().rfqs[0], status: 'rejected', updated_at: '2027-01-01T00:00:00Z', parts_details: [{ id: 'p', product_name: 'A', quantity: 99, unit_price: 8 }] }];
    const kept = (prices: unknown) => [...sent, { rfq_id: 'r', created_at: '2026-12-03T10:00:00Z', currency: 'USD', prices }];
    const price = { unit_price: 3, quantity: 10, currency: 'USD', day: '2026-12-03', source: 'quote' };
    const prices = sentPrices(rows().rfqs[0].parts_details);
    expect(prices).toEqual([{ part_id: 'p', quantity: 10, unit_price: 3 }]);
    expect(only({ rfqs: later, sent: kept(JSON.stringify(prices)) }).last_price).toEqual(price);
    expect(only({ rfqs: later, sent: kept(prices).reverse() }).last_price).toEqual(price);
    // A part added afterwards had no price in that quote, and the current one is not taken for it.
    for (const other of [[], [{ part_id: 'x', quantity: 1, unit_price: 1 }], 'x', null]) expect(only({ sent: kept(other) }).last_price).toBeNull();
    const offers = [{ rfq_id: 'r', offer_date: '2026-12-02', created_at: '2026-12-01', pricing: { lines: [{ part_id: 'p', qty: 20, unit_price: 2.5 }] } }];
    expect(only({ offers, sent: kept(prices) }).last_price?.unit_price).toBe(2.5);
    expect(sentPrices([{ id: 'a', quantity: 1, unit_price: 0 }, { quantity: 2, unit_price: 5 }, { id: 's', quantity: 1, unit_price: 9, original_values: { source: 'quality_document' } }])).toEqual([{ part_id: null, quantity: 2, unit_price: 5 }]);
  });
  it('two drawings of one name are both listed when their content differs or is not known, each with its request; the same one once', () => {
    const f = rows().files[0];
    const old = { ...rows().rfqs[0], id: 'q', rfq_number: 'RFQ-0', created_at: '2026-11-01' };
    const names = (a: string | null, b: string | null) => {
      const l = partsLibrary(rows({ sent, rfqs: [rows().rfqs[0], old], files: [f, { ...f, id: 'd', file_name: 'd.pdf', sha256: a }, { ...f, id: 'f0', rfq_id: 'q' }, { ...f, id: 'd0', rfq_id: 'q', file_name: 'd.pdf', sha256: b }] })).parts;
      expect(l).toHaveLength(1);
      return l[0].other_files.map((x) => [x.name, x.rfq_number]);
    };
    expect(names('v2', 'v1')).toEqual([['d.pdf', 'RFQ-1'], ['d.pdf', 'RFQ-0']]);
    expect(names('v2', null)).toHaveLength(2);
    expect(names('v1', 'v1')).toEqual([['d.pdf', 'RFQ-1']]);
  });
  it('the e-mailed offer counts with its own numbers, not the request as it is now', () => {
    const offers = [{ rfq_id: 'r', offer_date: '2026-12-02', created_at: '2026-12-01', pricing: JSON.stringify({ lines: [{ part_id: 'p', qty: 20, unit_price: 2.5, cost: 1 }] }) }];
    expect(only({ offers, sent }).last_price).toEqual({ unit_price: 2.5, quantity: 20, currency: 'EUR', day: '2026-12-02', source: 'quote' });
  });
  it('a line with two part files: both are listed, without a price; a drawing comes with them', () => {
    const f = rows().files[0];
    const l = partsLibrary(rows({ sent, files: [f, { ...f, id: 'g', file_name: 'b.step', sha256: 'h2' }, { ...f, id: 'd', file_name: 'b.pdf', sha256: null }] }));
    expect(l.parts.map((p) => [p.sha256, p.last_price, p.other_files.map((x) => x.name)])).toEqual([['h1', null, ['b.pdf']], ['h2', null, ['b.pdf']]]);
    expect(l.pending).toBe(0);
  });
  it('a cancelled order gives no price, and a draft nobody priced is not listed', () => {
    const orders = [{ id: 'o', rfq_id: 'r', po_number: 'PO-1', status: 'cancelled', currency: 'EUR', created_at: '2026-12-03' }];
    const items = [{ order_id: 'o', product_name: 'A', quantity: 10, unit_price: 3 }];
    const draft = [{ ...rows().rfqs[0], status: 'draft' }];
    expect(partsLibrary(rows({ rfqs: draft, orders, items })).parts).toEqual([]);
    expect(only({ rfqs: draft, orders: [{ ...orders[0], status: 'new' }], items }).last_price?.source).toBe('order');
  });
});

describe('orderOfPath', () => {
  it('knows the page of an order and nothing else', () => {
    expect(orderOfPath(orderPath(ID))).toBe(ID);
    for (const p of [null, '', '/customer/orders/', `${orderPath(ID)}/x`, `//evil.test${orderPath(ID)}`, '/customer/orders/../../dashboard']) expect(orderOfPath(p)).toBeNull();
  });
});
