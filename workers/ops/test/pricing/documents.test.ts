// Quality documents on a quote (roadmap WP 4.5, pricing/calc.ts): where the price comes from, one minimum and one rounding
// for the whole quote, what an approval may change, and that a quote without them is the one of before.
import { describe, expect, it } from 'vitest';
import { lineOffer } from '../../../shared/src/business/quote-options';
import { attachPartnerCosts, calculateQuote, reprice, samePrices, type CalcInput } from '../../src/pricing/calc';
import type { LineInput, PricingRuleRow, PricingV1 } from '../../src/pricing/types';

const rule = (process: string, rule_key: string, value: number, unit: string): PricingRuleRow => ({
  id: `r-${rule_key}`, process, rule_key, material_match: null, qty_min: null, qty_max: null, value, unit, currency: 'EUR', version: 1, valid_from: '2026-01-01', valid_to: null, is_active: true,
}) as PricingRuleRow;
const RULES = [rule('global', 'min_order_value', 200, 'EUR'), rule('shipping', 'shipping_flat', 35, 'EUR')];
const REPORT_RULE = rule('global', 'document_dimensional_report', 40.004, 'EUR/order');
const part = (line_no = 1): LineInput => ({
  line_no, part_id: `p${line_no}`, product_name: 'Bracket', description: 'x', qty: 10, process: 'other', material_text: '', grade: null, family: null, thickness_mm: null, finish_code: null, tolerance: null,
  geometry: null, cad_job_id: null, geometry_problem: null, files: [],
});
const BOTH = ['dimensional_report', 'material_certificate'] as const;
const quote = (o: Partial<CalcInput> = {}): PricingV1 => calculateQuote({ lines: [part()], rules: [...RULES, REPORT_RULE], catalog: [], rules_version: 'x', country: 'DE', overrides: [{ line_no: 1, unit_price: 10 }], documents: { confirmed: BOTH, requested: ['dimensional_report'] }, ...o });
const docs = (p: PricingV1) => p.lines.filter((l) => l.document).map((l) => [l.line_no, l.document, l.qty, l.unit_price, l.line_total]);

describe('a new draft', () => {
  it('without the flag nothing is different, field by field, even with a document rule', () => {
    const off = quote({ documents: undefined });
    expect(off).not.toHaveProperty('documents');
    expect(JSON.stringify(off.lines)).not.toContain('document');
    const none = quote({ documents: { confirmed: BOTH, requested: [] } });
    const { documents: _d, ...rest } = none;
    expect(rest).toEqual(off);
  });

  it('the price of the rule, rounded like every price; the minimum order value counts it once', () => {
    const p = quote();
    expect(docs(p)).toEqual([[2, 'dimensional_report', 1, 40, 40]]);
    // 100 + 40 = 140, raised to 200, plus 35
    expect(p).toMatchObject({ subtotal: 140, min_order_surcharge: 60, shipping: 35, total_net: 235, complete: true });
    expect(p.documents).toEqual({ available: [{ kind: 'dimensional_report', unit_price: 40, rule_id: 'r-document_dimensional_report' }, { kind: 'material_certificate', unit_price: null, rule_id: null }], requested: ['dimensional_report'] });
  });

  it('without a rule there is no price: the line is open and so is the quote', () => {
    const p = quote({ documents: { confirmed: BOTH, requested: ['material_certificate'] } });
    expect(docs(p)).toEqual([[2, 'material_certificate', 1, null, null]]);
    expect(p).toMatchObject({ complete: false, manual_lines: [2] });
    expect(p.lines[1].manual_reasons).toEqual(['rule_missing:document_material_certificate']);
  });

  it('a kind that is not confirmed gets no line; documents alone are no quote', () => {
    expect(docs(quote({ documents: { confirmed: ['material_certificate'], requested: ['dimensional_report'] } }))).toEqual([]);
    expect(quote({ lines: [], overrides: [] }).complete).toBe(false);
  });

  it('with choices: one fixed line without working days, the parts keep theirs', () => {
    const p = quote({ options: true });
    expect(p.lines[1]).not.toHaveProperty('options');
    expect(lineOffer(p.lines[1])).toMatchObject({ document: 'dimensional_report', options: [{ qty: 1, speed: 'standard', unit_price: 40, days: 0 }] });
  });

  it("a partner's costs leave it alone", () => {
    const before = quote();
    expect(attachPartnerCosts(before, [], RULES)?.lines[1] ?? before.lines[1]).toEqual(before.lines[1]);
  });
});

describe('the approval', () => {
  it('the edit is the full list: added, typed, taken off; the parts and their prices stay', () => {
    const p = quote();
    const more = reprice(p, { documents: [{ kind: 'dimensional_report', unit_price: 55.5 }, { kind: 'material_certificate', unit_price: 12 }] });
    expect(docs(more)).toEqual([[2, 'dimensional_report', 1, 55.5, 55.5], [3, 'material_certificate', 1, 12, 12]]);
    expect(more).toMatchObject({ subtotal: 167.5, min_order_surcharge: 32.5, total_net: 235 });
    expect(more.lines[0]).toEqual(p.lines[0]);
    // the typed price of the kind that moved up does not stay with the one taken off
    const swapped = reprice(more, { documents: [{ kind: 'material_certificate', unit_price: 12 }] });
    expect(docs(swapped)).toEqual([[2, 'material_certificate', 1, 12, 12]]);
    expect(docs(reprice(more, { documents: [{ kind: 'dimensional_report', unit_price: null }] }))).toEqual([[2, 'dimensional_report', 1, 40, 40]]);
    const none = reprice(more, { documents: [] });
    expect([docs(none), none.lines.length, none.overrides]).toEqual([[], 1, [{ line_no: 1, unit_price: 10 }]]);
    expect(samePrices(p, more)).toBe(false);
  });

  it('other edits keep the documents; free of charge is a price; an open one stays open', () => {
    const p = quote();
    expect(docs(reprice(p, { overrides: [{ line_no: 1, unit_price: 30 }], shipping: 5 }))).toEqual(docs(p));
    expect(reprice(p, { documents: [{ kind: 'material_certificate', unit_price: 0 }] })).toMatchObject({ complete: true, subtotal: 100 });
    expect(reprice(p, { documents: [{ kind: 'material_certificate', unit_price: null }] })).toMatchObject({ complete: false });
  });

  it('a draft of before the flag ignores the edit and stays as it was', () => {
    const old = quote({ documents: undefined });
    const again = reprice(old, { documents: [{ kind: 'dimensional_report', unit_price: 55 }] });
    expect(again).toEqual(old);
  });
});
