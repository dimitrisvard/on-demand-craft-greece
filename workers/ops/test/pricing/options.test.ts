// Quotes with choices in the calculator (flag quote.options, roadmap WP 2.4) and the pure rules of
// shared/src/business/quote-options.ts. Every rule, cost and price is synthetic; expected numbers are worked out by hand.
import { describe, expect, it } from 'vitest';
import type { PartnerLineCost } from '../../../shared/src/business/partner-cost';
import { addWorkingDays, carriesOffer, choiceDeliveryDate, editedOptions, expressPrice, hasChoices, isLineOptionsEdit, isQuoteChoice, lineOffer, offerDay, offerMinimum, optionProblem, partsWithChoice, pricedChoice, quoteSums, roundMoney, surchargePartOf, validUntilDay, type LineOptions, type LineOptionsEdit, type OptionPricing } from '../../../shared/src/business/quote-options';
import { attachPartnerCosts, calculateQuote, reprice, samePrices, type CalcInput } from '../../src/pricing/calc';
import { ruleProblem, ruleValue } from '../../src/pricing/rules';
import type { LineInput, PricingRuleRow, PricingV1 } from '../../src/pricing/types';

let n = 0;
const rule = (process: PricingRuleRow['process'], rule_key: string, value: number, unit: string, extra: Partial<PricingRuleRow> = {}): PricingRuleRow => ({
  id: `rule-${++n}`, process, rule_key, material_match: null, qty_min: null, qty_max: null, value, unit, currency: 'EUR', version: 1, valid_from: '2026-01-01', valid_to: null, is_active: true, ...extra,
});
const sheet = [
  rule('sheet_metal', 'sheet_scrap_factor', 1, 'factor'), rule('sheet_metal', 'laser_cut_speed_mm_min', 3000, 'mm/min'), rule('sheet_metal', 'laser_pierce_s', 0, 's'),
  rule('sheet_metal', 'laser_rate_per_h', 120, 'EUR/h'), rule('sheet_metal', 'setup_fixed', 100, 'EUR'), rule('sheet_metal', 'margin_pct', 0, 'pct'),
  rule('shipping', 'shipping_flat', 35, 'EUR'),
];
const express = [rule('global', 'express_factor', 1.25, 'factor'), rule('global', 'express_lead_days', 8, 'days')];
const margin = rule('global', 'margin_on_partner_cost', 30, 'pct');
const catalog = [{ id: 'cat', material_grade: 'S235JR', form_factor: 'sheet', dimensions: { thickness_mm: 2 }, weight_per_unit: null, stock_unit: 'sheet', price_per_unit: null, price_per_kg: 1, currency: 'EUR', is_available: true }];
/** 200 x 100 x 2 mm S235JR: material 0.314, cut 1.40 (2100 mm at 3000 mm/min, 120 EUR/h), setup 100 per order. */
const line = (over: Partial<LineInput> = {}): LineInput => ({
  line_no: 1, part_id: 'p1', product_name: 'Bracket', description: 'x', qty: 10, process: 'sheet_metal', material_text: 'S235JR', grade: 'S235JR', family: 'steel', thickness_mm: 2, finish_code: null, tolerance: null,
  geometry: { v: 1, kind: 'step', source: 'unfold-service', units: 'mm', thickness_mm: 2, flat: { width_mm: 200, height_mm: 100, area_mm2: 20000, cut_length_mm: 2100, pierces: 0 }, bends: { count: 0, items: [] }, bbox_mm: null, volume_mm3: null, warnings: [], versions: {}, duration_ms: 1 },
  cad_job_id: null, geometry_problem: null, files: [], ...over,
});
const bare = (over: Partial<LineInput> = {}): LineInput => line({ process: 'other', grade: null, family: null, geometry: null, ...over });
const cost = (at: Array<[number, number]>, line_no = 1, part_id = 'p1'): PartnerLineCost => ({ request_id: 'r1', partner_id: 'x1', submitted_at: '2026-10-05T10:00:00.000Z', line_no, part_id, cannot_make: false, lead_time_days: 6, note: null, costs: at.map(([quantity, unit_cost]) => ({ quantity, unit_cost })) }) as unknown as PartnerLineCost;
const quote = (o: Partial<CalcInput>): PricingV1 => calculateQuote({ lines: [line()], rules: sheet, catalog, rules_version: 'x', country: 'DE', options: true, ...o });
const offers = (p: PricingV1, i = 0) => lineOffer(p.lines[i]).options.map((x) => [x.qty, x.speed, x.unit_price, x.days]);
const edit = (over: Partial<LineOptionsEdit> = {}): LineOptionsEdit => ({ line_no: 1, offered: true, breaks: [], express: { offered: false, days: null, prices: [] }, ...over });

describe('a new draft', () => {
  it('without the flag it is the pricing of before, field by field', () => {
    const off = quote({ options: false });
    expect(off.v).toBe(1);
    expect(off.lines[0]).not.toHaveProperty('options');
    const { lines, v: _v, ...rest } = quote({});
    const { lines: offLines, v: _o, ...offRest } = off;
    expect(rest).toEqual(offRest);
    expect(lines.map(({ options: _x, ...l }) => l)).toEqual(offLines);
  });

  it('proposes 2 and 5 times the quantity at the calculator price, and no express without a rule', () => {
    const p = quote({});
    // 0.314 + 1.40 = 1.714 and 100 / quantity
    expect(p.v).toBe(2);
    expect(offers(p)).toEqual([[10, 'standard', 11.71, 21], [20, 'standard', 6.71, 21], [50, 'standard', 3.71, 21]]);
    expect(p.lines[0].options?.express).toEqual({ offered: false, factor: null, rule_id: null, days: null, typed: [] });
    expect(p).toMatchObject({ subtotal: 117.1, total_net: 152.1, complete: true });
  });

  it('express needs both rules: a factor without a lead time is not on offer', () => {
    expect(offers(quote({ rules: [...sheet, express[0]] }))).toHaveLength(3);
    expect(offers(quote({ rules: [...sheet, express[1]] }))).toHaveLength(3);
    expect(offers(quote({ rules: [...sheet, ...express] })).slice(3)).toEqual([[10, 'express', 14.64, 8], [20, 'express', 8.39, 8], [50, 'express', 4.64, 8]]);
  });

  it('a partner who was asked for quantities: those, at his cost with the margin; a dearer one is left out', () => {
    const p = quote({ lines: [bare()], rules: [...sheet, margin], partner_costs: [cost([[10, 7], [25, 5.6], [40, 5.9], [100, 4.2]])] });
    expect(offers(p)).toEqual([[10, 'standard', 10, 21], [25, 'standard', 8, 21], [100, 'standard', 6, 21]]);
  });

  it('a line nothing prices: the quantities are suggested without a price, and nothing is on offer', () => {
    const suggested = (p: PricingV1) => p.lines[0].options?.breaks.map((b) => [b.qty, b.unit_price, b.partner_cost?.unit_cost ?? null]);
    const p = quote({ lines: [bare()] });
    expect(suggested(p)).toEqual([[20, null, null], [50, null, null]]);
    expect(offers(p)).toEqual([]);
    // Without a margin rule the partner's quantities and costs are what a person prices by.
    const costs = [cost([[10, 7], [50, 5.6], [100, 4.2]])];
    const costed = quote({ lines: [bare()], partner_costs: costs });
    expect(suggested(costed)).toEqual([[50, null, 5.6], [100, null, 4.2]]);
    expect(attachPartnerCosts(p, costs, sheet).lines[0].options?.breaks).toEqual(costed.lines[0].options?.breaks);
    expect(attachPartnerCosts(costed, costs, sheet)).toBe(costed);
    // The line's own price alone completes the quote; a suggestion is on offer once it has a price.
    const own = reprice(costed, { overrides: [{ line_no: 1, unit_price: 12 }] });
    expect(own).toMatchObject({ complete: true, total_net: 155 });
    expect(optionProblem(own.lines[0])).toBeNull();
    expect(hasChoices(own)).toBe(false);
    const priced = reprice(costed, { overrides: [{ line_no: 1, unit_price: 12 }], options: [edit({ breaks: [{ qty: 50, unit_price: 9 }] })] });
    expect(offers(priced)).toEqual([[10, 'standard', 12, 21], [50, 'standard', 9, 21]]);
    expect(priced.lines[0].options?.breaks[0].partner_cost?.unit_cost).toBe(5.6);
  });

  it('a price for larger quantities only is not on offer before the line has its own', () => {
    const p = quote({ lines: [bare()], rules: [...sheet, { ...margin, qty_min: 50 }, ...express], partner_costs: [cost([[10, 7], [50, 5.6], [100, 4.2]])] });
    expect(p.lines[0].options?.breaks.map((b) => [b.qty, b.unit_price])).toEqual([[50, 8], [100, 6]]);
    expect(offers(p)).toEqual([]);
    expect(offers(reprice(p, { overrides: [{ line_no: 1, unit_price: 7.5 }] })).slice(0, 2)).toEqual([[10, 'standard', 7.5, 21], [100, 'standard', 6, 21]]);
  });

  it('nothing to propose is no choice: no price, a shared part', () => {
    const p = quote({ lines: [bare(), line({ line_no: 2, part_id: 'same' }), line({ line_no: 3, part_id: 'same' })] });
    expect(p.lines[1]).not.toHaveProperty('options');
    expect(hasChoices(p)).toBe(false);
  });
});

describe('edits and later costs', () => {
  it('typed prices, own quantities, express days and an opt-out', () => {
    const p = reprice(quote({}), { options: [edit({ breaks: [{ qty: 20, unit_price: null }, { qty: 100, unit_price: 3 }], express: { offered: true, days: 5, prices: [{ qty: 10, unit_price: 20 }] } })] });
    expect(p.complete).toBe(true);
    expect(offers(p)).toEqual([[10, 'standard', 11.71, 21], [20, 'standard', 6.71, 21], [100, 'standard', 3, 21], [10, 'express', 20, 5]]);
    const out = reprice(p, { options: [edit({ offered: false })] });
    expect(offers(out)).toEqual([[10, 'standard', 11.71, 21]]);
    expect(hasChoices(out)).toBe(false);
  });

  it('a line priced by hand takes a typed price per quantity', () => {
    const p = reprice(quote({ lines: [bare()] }), { overrides: [{ line_no: 1, unit_price: 12 }], options: [edit({ breaks: [{ qty: 30, unit_price: 9.5 }] })] });
    expect(offers(p)).toEqual([[10, 'standard', 12, 21], [30, 'standard', 9.5, 21]]);
    expect(p).toMatchObject({ complete: true, total_net: 155 });
  });

  it.each([
    [{ breaks: [{ qty: 33, unit_price: null }] }, 'enter a price for 33 pieces'],
    [{ breaks: [{ qty: 20, unit_price: 12 }] }, 'the price for 20 pieces is above the price for fewer'],
    [{ breaks: [{ qty: 10, unit_price: 5 }] }, 'the quantities must be different whole numbers'],
    [{ express: { offered: true, days: null, prices: [{ qty: 10, unit_price: 20 }] } }, 'enter the working days of express delivery'],
    [{ express: { offered: true, days: 21, prices: [{ qty: 10, unit_price: 20 }] } }, 'express must take fewer than the standard 21 working days'],
    [{ express: { offered: true, days: 5, prices: [{ qty: 10, unit_price: 4 }] } }, 'express for 10 pieces is cheaper than standard'],
  ])('%j cannot be approved', (e, problem) => {
    const p = reprice(quote({}), { options: [edit(e as Partial<LineOptionsEdit>)] });
    expect(optionProblem(p.lines[0])).toBe(problem);
    expect(p).toMatchObject({ complete: false, total_net: null });
  });

  it('a price below a proposed quantity drops that proposal', () => {
    expect(offers(reprice(quote({}), { overrides: [{ line_no: 1, unit_price: 5 }] }))).toEqual([[10, 'standard', 5, 21], [50, 'standard', 3.71, 21]]);
  });

  it('a cost that comes prices every quantity again, a typed price stays, and its withdrawal brings the draft back', () => {
    const rules = [...sheet, margin];
    const before = quote({ rules });
    const costs = [cost([[10, 7], [20, 4.2]])];
    const after = attachPartnerCosts(before, costs, rules);
    expect(offers(after)).toEqual([[10, 'standard', 10, 21], [20, 'standard', 6, 21]]);
    expect(samePrices(before, after)).toBe(false);
    expect(attachPartnerCosts(after, costs, rules)).toBe(after);
    expect(offers(attachPartnerCosts(after, [], rules))).toEqual(offers(before));
    const typed = reprice(before, { options: [edit({ breaks: [{ qty: 20, unit_price: 6.5 }] })] });
    expect(offers(attachPartnerCosts(typed, costs, rules))).toEqual([[10, 'standard', 10, 21], [20, 'standard', 6.5, 21]]);
  });

  it('a pricing without options stays version 1 through every change', () => {
    const v1 = quote({ options: false, rules: [...sheet, margin] });
    expect(reprice(v1, { options: [edit({ breaks: [{ qty: 20, unit_price: 1 }] })] })).toEqual(v1);
    const costed = attachPartnerCosts(v1, [cost([[10, 7], [20, 4.2]])], [...sheet, margin]);
    expect(costed.v).toBe(1);
    expect(costed.lines[0]).not.toHaveProperty('options');
  });
});

describe('express rules', () => {
  it('the factor can be a surcharge in percent; one that makes express cheaper is reported', () => {
    expect(ruleValue(rule('global', 'express_factor', 25, 'pct'))).toBe(1.25);
    expect(ruleProblem(rule('global', 'express_factor', 25, 'pct'))).toBeNull();
    expect(ruleProblem(rule('global', 'express_factor', 0.8, 'factor'))).not.toBeNull();
    expect(ruleProblem(rule('global', 'express_lead_days', 21, 'days'))).not.toBeNull();
    expect(ruleProblem(rule('global', 'express_lead_days', 2.5, 'days'))).not.toBeNull();
  });

  it('a quantity range is reported and never applied: the factor counts for every quantity of the line', () => {
    const banded = [rule('global', 'express_factor', 1.5, 'factor', { qty_max: 49 }), rule('global', 'express_factor', 1.2, 'factor', { qty_min: 50 }), rule('global', 'express_lead_days', 5, 'days', { qty_min: 1 })];
    const p = quote({ rules: [...sheet, ...banded] });
    expect(offers(p).filter((o) => o[1] === 'express')).toEqual([]);
    expect(p.rule_warnings).toHaveLength(3);
    expect(p.rule_warnings[0]).toContain('cannot have a quantity range');
    expect(offers(quote({ rules: [...sheet, ...banded, ...express] })).slice(3)).toEqual([[10, 'express', 14.64, 8], [20, 'express', 8.39, 8], [50, 'express', 4.64, 8]]);
  });
});

describe('sums, choice and dates', () => {
  const o = (over: Partial<LineOptions> = {}): LineOptions => ({ offered: true, edited: false, calculator: [], breaks: [{ qty: 20, unit_price: 9, typed: false, calculator: null }], express: { offered: true, factor: 1.25, rule_id: 'r', days: 5, typed: [] }, ...over });
  const two: OptionPricing = { v: 2, shipping: 35, basis: { min_order_value: 200 }, lines: [{ line_no: 1, part_id: 'a', qty: 10, unit_price: 10, options: o() }, { line_no: 2, part_id: 'b', qty: 2, unit_price: 20 }] };
  const offer = (two.lines ?? []).map(lineOffer);

  it('rounds once: half a cent up, the unit price before the line total', () => {
    expect([1.005, 2.675, -1.005, 1.0049].map(roundMoney)).toEqual([1.01, 2.68, -1.01, 1]);
    expect(expressPrice(o().express, 20, 9.01)).toBe(11.26); // 11.2625
    expect(quoteSums([0.1, 0.2], 200, 35)).toEqual({ subtotal: 0.3, min_order_surcharge: 199.7, total_net: 235 });
    expect(quoteSums([250], 200, null)).toEqual({ subtotal: 250, min_order_surcharge: 0, total_net: 250 });
  });

  it('the minimum is told only when a choice can fall below it', () => {
    expect(offerMinimum(offer, 200)).toBe(200);
    expect(offerMinimum(offer, 140)).toBeNull();
    expect(offerMinimum(offer, null)).toBeNull();
  });

  it('a choice names every line once and has no other field', () => {
    const lines = [{ line_no: 1, qty: 20, speed: 'express' as const }, { line_no: 2, qty: 2, speed: 'standard' as const }];
    expect(pricedChoice(offer, lines)?.map((l) => [l.qty, l.unit_price, l.line_total, l.days])).toEqual([[20, 11.25, 225, 5], [2, 20, 40, 21]]);
    expect(pricedChoice(offer, lines.slice(0, 1))).toBeNull();
    expect(pricedChoice(offer, [lines[0], { ...lines[1], speed: 'express' }])).toBeNull();
    expect(isQuoteChoice({ quote_version: 1, lines })).toBe(true);
    expect(isQuoteChoice({ quote_version: 1, lines, total: 1 })).toBe(false);
    expect(isQuoteChoice({ quote_version: 1, lines: [{ ...lines[0], unit_price: 1 }] })).toBe(false);
    expect(isLineOptionsEdit(edit({ breaks: [{ qty: 20, unit_price: 0 }] }))).toBe(false);
  });

  it('the parts of the request carry the choice, the surcharge once', () => {
    const parts: Array<Record<string, unknown>> = [{ id: 'a', quantity: 10, unit_price: 10, total_price: 100 }, { id: 'b', quantity: 2, unit_price: 20, total_price: 40 }, { id: 's', ...surchargePartOf(60) }];
    expect(carriesOffer(two, parts, 35)).toBe(true);
    expect(carriesOffer(two, parts.slice(0, 2), 35)).toBe(false);
    expect(carriesOffer(two, parts, 20)).toBe(false);
    const chosen = pricedChoice(offer, [{ line_no: 1, qty: 20, speed: 'standard' }, { line_no: 2, qty: 2, speed: 'standard' }]) ?? [];
    expect(partsWithChoice(parts, chosen, 0, surchargePartOf).map((p) => [p.id, p.quantity, p.total_price])).toEqual([['a', 20, 180], ['b', 2, 40]]);
    expect(partsWithChoice(parts, chosen, 5, (price, before) => ({ ...before, ...surchargePartOf(price) })).map((p) => p.total_price)).toEqual([180, 40, 5]);
  });

  it('working days leave out the weekend; the slowest line decides; the offer lasts to its 14th day', () => {
    expect(addWorkingDays(new Date('2026-10-09T22:00:00Z'), 1)).toBe('2026-10-12'); // Friday
    expect(addWorkingDays(new Date('2026-10-10T10:00:00Z'), 5)).toBe('2026-10-16'); // Saturday
    const chosen = pricedChoice(offer, [{ line_no: 1, qty: 20, speed: 'express' }, { line_no: 2, qty: 2, speed: 'standard' }]) ?? [];
    expect(choiceDeliveryDate(chosen, new Date('2026-10-05T10:00:00Z'))).toBe('2026-11-03');
    expect(validUntilDay('2026-12-24')).toBe('2027-01-07');
    expect(offerDay({ offer_date: null, created_at: '2026-10-05T23:00:00+00:00' })).toBe('2026-10-05');
  });

  it('an edit keeps what is known about a quantity', () => {
    const base = o({ calculator: [{ qty: 50, unit_price: 7 }] });
    expect(editedOptions(base, edit({ breaks: [{ qty: 50, unit_price: null }] })).breaks).toEqual([{ qty: 50, unit_price: 7, typed: false, calculator: 7 }]);
  });
});
