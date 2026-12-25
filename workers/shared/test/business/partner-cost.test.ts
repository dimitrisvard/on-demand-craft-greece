// Rules of the partner cost link (src/business/partner-cost.ts, roadmap WP 4.1): which cost counts for a line, what may
// not go to a partner, and the body of the staff API. Names and numbers are invented.

import { describe, expect, it } from 'vitest';
import { areQuantities, costForQuantity, customerDataIn, customerNames, isPartnerCostBody, lineCostOf, marginOf, PARTNER_LANGUAGES, percentText, PRICE_MAX, priceFromCost, withoutCustomerData, type PartnerLineCost } from '../../src/business/partner-cost';

const ID = 'a1000000-0000-4000-8000-000000000001';
const cost = (o: Partial<PartnerLineCost>): PartnerLineCost => ({ line_no: 1, part_id: 'p1', cannot_make: false, costs: [{ quantity: 10, unit_cost: 5 }], lead_time_days: 7, note: '', request_id: 'r1', partner_id: 'x', submitted_at: '2026-12-24T10:00:00Z', ...o });

describe('which cost counts', () => {
  it('the asked quantity, else the next smaller one, never a larger one', () => {
    const costs = [{ quantity: 100, unit_cost: 2 }, { quantity: 10, unit_cost: 5 }];
    expect([9, 10, 99, 100, 5000].map((q) => costForQuantity(costs, q)?.unit_cost ?? null)).toEqual([null, 5, 5, 2, 2]);
  });

  it('the cheapest partner, the newer answer when equal; not one who cannot make it', () => {
    const line = { line_no: 1, part_id: 'p1', qty: 10 };
    const all = [cost({}), cost({ request_id: 'r2', partner_id: 'y', costs: [{ quantity: 10, unit_cost: 4 }] }), cost({ request_id: 'r3', partner_id: 'z', costs: [{ quantity: 10, unit_cost: 4 }], submitted_at: '2026-12-24T11:00:00Z' }), cost({ request_id: 'r4', partner_id: 'w', cannot_make: true, costs: [] })];
    expect(lineCostOf(line, all)).toEqual({ request_id: 'r3', partner_id: 'z', currency: 'EUR', quantity: 10, unit_cost: 4, lead_time_days: 7, note: '' });
    expect(lineCostOf(line, [all[3]])).toBeNull();
  });

  it('a partner asked twice counts with his newest answer about the quantity, dearer or not', () => {
    const line = { line_no: 1, part_id: 'p1', qty: 50 };
    const at = (h: number) => `2026-12-24T${h}:00:00Z`;
    const first = cost({ costs: [{ quantity: 50, unit_cost: 3.2 }] });
    const second = (o: Partial<PartnerLineCost>) => cost({ request_id: 'r2', submitted_at: at(12), costs: [{ quantity: 50, unit_cost: 5 }], ...o });
    for (const all of [[first, second({})], [second({}), first]]) expect(lineCostOf(line, all)).toMatchObject({ request_id: 'r2', unit_cost: 5 });
    expect(lineCostOf(line, [first, second({ cannot_make: true, costs: [] })])).toBeNull();
    expect(lineCostOf(line, [first, second({ costs: [{ quantity: 500, unit_cost: 2 }] })])).toMatchObject({ request_id: 'r1', unit_cost: 3.2 });
    expect(lineCostOf(line, [first, second({}), cost({ request_id: 'r3', partner_id: 'y', costs: [{ quantity: 50, unit_cost: 4 }] })])).toMatchObject({ request_id: 'r3' });
    expect(lineCostOf(line, [{ ...first, partner_id: null }, second({ partner_id: null })])).toMatchObject({ request_id: 'r1' });
  });

  it('a line is found by its part, by its number only without one', () => {
    expect(lineCostOf({ line_no: 1, part_id: 'p2', qty: 10 }, [cost({})])).toBeNull();
    expect(lineCostOf({ line_no: 9, part_id: 'p1', qty: 10 }, [cost({})])).not.toBeNull();
    expect(lineCostOf({ line_no: 1, part_id: null, qty: 10 }, [cost({})])).not.toBeNull();
  });
});

describe('what may not go to a partner', () => {
  const names = customerNames({ company: 'Muster Maschinenbau GmbH', first_name: 'Ada', last_name: 'Example' });
  it.each([
    ['for MUSTER maschinenbau, rev. B', 'name'],
    ['ask Ada Example', 'name'],
    ['write to a.b@example.test', 'contact'],
    ['see https://example.test/x', 'contact'],
    ['see www.example.test', 'contact'],
    ['call +49 30 1234567', 'contact'],
    ['call 0049 (30) 123-4567', 'contact'],
    ['Mr Example approves', 'name'],
    ['Tel. 0171 2345678', 'contact'],
    ['call 030-12345678', 'contact'],
    ['01712345678', 'contact'],
    ['01.23.45.67.89', 'contact'],
    ['see acme-parts.de', 'contact'],
    ['ACME.COM', 'contact'],
    ['tolerance 0.12345678, 0,05 to 0,10', null],
    ['drawing 01234567 of 01.02.2026', null],
    ['break edges.It must be flat, see part.step', null],
    ['tolerance +0.1/-0.05 on 40.000 mm', null],
    ['+1.5/-0.5, 4 x M6, DIN EN 10025-2', null],
    ['Copper E-Cu57 / E-Cu58 / Cu-ETP / 2.0060 / 2.0065 / CW004A', null],
    ['Tel.0049 30 1234567', 'contact'],
    ['see 3d-parts-24.example-shop.de', 'contact'],
    ['4-5.de 24.de', null],
    ['Ada', null],
  ])('%s', (text, found) => expect(customerDataIn(text, names)).toBe(found));

  it('a short company name is refused with its legal form only: it may be an ordinary word', () => {
    expect(customerNames({ company: 'Stahl GmbH' })).toEqual(['Stahl GmbH']);
    expect(customerNames({ company: '', first_name: 'A', last_name: null })).toEqual([]);
  });

  it('a last name counts alone, unless it is short or a word of part texts', () => {
    expect(customerNames({ company: null, last_name: 'Papadakis' })).toEqual(['Papadakis']);
    expect(customerNames({ last_name: 'Ek' })).toEqual([]);
    expect(customerDataIn('RAL 9005 schwarz', customerNames({ first_name: 'Eva', last_name: 'Schwarz' }))).toBeNull();
  });

  it('prefilled texts lose the lines with such data', () => {
    expect(withoutCustomerData('Edges free of burr\nContact: a@example.test', names)).toBe('Edges free of burr');
  });
});

describe('price from a cost', () => {
  it.each([
    [10, 0.3, 14.29], // 14.2857: up
    [100, 0.4, 166.67],
    [10, 0.25, 13.34], // 13.3333: up, so the margin is never below the one entered
    [7, 0.3, 10], // 10.000000000000002 in binary
    [69.93, 0.3, 99.9],
    [3.2, 0, 3.2],
    [0.004, 0.2, 0.01], // never free
    [1, 0.99, 100],
    [1, 0.9999, 10_000],
    [999.9999, 0.9999, 9_999_999],
  ])('cost %d, margin %d -> %d', (cost_, margin, price) => {
    expect(priceFromCost(cost_, margin)).toBe(price);
    expect(marginOf(price, cost_)).toBeGreaterThanOrEqual(margin - 1e-9);
  });

  it('gives no price for a cost of zero, a margin of 100 percent or more, and above the highest price', () => {
    for (const [c, m] of [[0, 0.3], [-1, 0.3], [NaN, 0.3], [10, 1], [10, 1.2], [10, -0.1], [10, NaN], [1_000_000, 0.95]]) expect(priceFromCost(c, m), `${c} ${m}`).toBeNull();
    expect(priceFromCost(PRICE_MAX / 2, 0.5)).toBe(PRICE_MAX);
  });

  it('the margin of a typed price; negative below the cost', () => {
    expect([marginOf(20, 10), marginOf(8, 10), marginOf(0, 10)]).toEqual([0.5, -0.25, null]);
    expect([0.3, 0.125, -0.25].map(percentText)).toEqual(['30 %', '12.5 %', '-25 %']);
  });
});

describe('PartnerCostBody', () => {
  it('margin rules: 0 to below 100 percent, an amount above 0, EUR; empty is allowed', () => {
    const save = (margin_percent: unknown, min_order_value: unknown, currency: unknown = 'EUR') => isPartnerCostBody({ v: 1, op: 'save_margin', margin_percent, min_order_value, currency });
    expect(isPartnerCostBody({ v: 1, op: 'margin' })).toBe(true);
    expect([save(0, null), save(99.99, 0.01), save(32.5, 150), save(null, null)]).toEqual([true, true, true, true]);
    const bad = [save(100, null), save(-1, null), save(12.345, null), save('30', null), save(NaN, null), save(30, 0), save(30, -5), save(30, 10.001), save(30, Infinity), save(30, 150, 'USD'), save(30, 150, 'eur'), save(undefined, 150)];
    expect(bad.some(Boolean)).toBe(false);
  });

  const line = { line_no: 1, name: 'Part 1', material: '', thickness: '', finish: '', tolerance: '', note: '', quantities: [10, 50], files: ['f1'] };
  const ask = { v: 1, op: 'ask', id: ID, rfq_id: ID, partner_id: ID, language: 'el', remind: true, files_checked: true, lines: [line], files: [] };
  it('accepts the four actions', () => {
    for (const b of [{ v: 1, op: 'load', rfq_id: ID }, { v: 1, op: 'sample' }, { v: 1, op: 'cancel', id: ID }, ask]) expect(isPartnerCostBody(b), JSON.stringify(b)).toBe(true);
    expect(PARTNER_LANGUAGES).toHaveLength(15);
  });
  it('refuses unknown keys, languages, quantities, double lines and files', () => {
    const bad = [{ v: 1, op: 'sample', x: 1 }, { ...ask, language: 'xx' }, { ...ask, price: 1 }, { ...ask, lines: [] }, { ...ask, lines: [line, line] }, { ...ask, lines: [{ ...line, target_price: 3 }] }, { ...ask, lines: [{ ...line, name: ' ' }] }, { ...ask, lines: [{ ...line, quantities: [50, 10] }] }, { ...ask, files: ['a', 'a'] }, { ...ask, id: 'x' }, null, []];
    for (const b of bad) expect(isPartnerCostBody(b), JSON.stringify(b)).toBe(false);
    expect([[1], [1, 2, 3, 4, 5]].every(areQuantities)).toBe(true);
    expect([[], [0], [1.5], [2, 2], [1, 2, 3, 4, 5, 6]].some(areQuantities)).toBe(false);
  });
});
