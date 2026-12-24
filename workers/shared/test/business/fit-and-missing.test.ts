// The fit rules, the missing-information rules and the facts they read (roadmap WP 4.3).

import { describe, expect, it } from 'vitest';
import { countries } from '../../../../src/components/quote-form/countries';
import { factsOfMail, factsOfRequest, OFFERED_PROCESSES, toleranceMm, type PartFacts, type RequestFacts } from '../../src/business/request-facts';
import { countryKey, fitScore, limitsOf, NO_LIMITS, type FitLimits } from '../../src/business/fit-score';
import { missingPoints, missingState, missingText } from '../../src/business/missing-info';

const part = (o: Partial<PartFacts> = {}): PartFacts => ({ no: 1, name: 'Bracket', process: 'sheet-metal', material: 'S235', material_known: true, material_open: false, quantity: 10, thickness_mm: 2, size_mm: null, tolerance_mm: null, drawing: true, model_3d: false, ...o });
const facts = (parts: PartFacts[], country: string | null = 'Germany'): RequestFacts => ({ parts: parts.map((p, i) => ({ ...p, no: i + 1 })), country });
const limits = (o: Partial<FitLimits>): FitLimits => ({ ...NO_LIMITS, ...o });
const rule = (f: RequestFacts, l: FitLimits, r: string) => fitScore(f, l).rules.find((x) => x.rule === r)!;

describe('fit score', () => {
  it('without a confirmed limit the four limit rules are not checked and lower nothing', () => {
    const huge = facts([part({ quantity: 9_000_000, size_mm: [90_000, 1, 1], tolerance_mm: 0.0001 })], 'Atlantis');
    const s = fitScore(huge);
    expect(s).toMatchObject({ score: 100, checked: 3 });
    expect(s.rules.filter((r) => r.result === 'not_checked').map((r) => r.rule)).toEqual(['size', 'quantity', 'tolerance', 'country']);
    expect(s.rules.every((r) => r.reason.length > 1)).toBe(true);
  });

  it.each<[string, Partial<FitLimits>, Partial<PartFacts>, string]>([
    ['size', { max_size_sheet_mm: 100 }, { size_mm: [100, 5, 2] }, 'yes'],
    ['size', { max_size_sheet_mm: 100 }, { size_mm: [2, 100.1, 2] }, 'no'],
    ['size', { max_size_cnc_mm: 100 }, { size_mm: [500, 5, 2] }, 'not_checked'],
    ['size', { max_size_cnc_mm: 100 }, { size_mm: [500, 5, 2], process: 'turning' }, 'no'],
    ['size', { max_size_sheet_mm: 100 }, {}, 'not_checked'],
    ['quantity', { min_quantity: 10, max_quantity: 20 }, { quantity: 10 }, 'yes'],
    ['quantity', { min_quantity: 10 }, { quantity: 9 }, 'no'],
    ['quantity', { max_quantity: 20 }, { quantity: 21 }, 'no'],
    ['quantity', { max_quantity: 20 }, { quantity: null }, 'not_checked'],
    ['tolerance', { min_tolerance_mm: 0.05 }, { tolerance_mm: 0.05 }, 'yes'],
    ['tolerance', { min_tolerance_mm: 0.05 }, { tolerance_mm: 0.01 }, 'no'],
    ['tolerance', { min_tolerance_mm: 0.05 }, {}, 'not_checked'],
    ['country', { countries: ['de', 'France'] }, {}, 'yes'],
    ['country', { countries: ['FR'] }, {}, 'no'],
    ['process', {}, { process: 'casting' }, 'no'],
    ['process', {}, { process: '3d-printing-metal' }, 'not_checked'],
    ['process', {}, { process: null }, 'not_checked'],
    ['material', {}, { material_known: false }, 'no'],
    ['drawing', {}, { drawing: false }, 'no'],
  ])('%s with %j and %j: %s', (name, l, p, result) => {
    expect(rule(facts([part(p)]), limits(l), name).result).toBe(result);
  });

  it('several parts count by their share; the average explains the score', () => {
    const s = fitScore(facts([part(), part({ drawing: false }), part(), part()]));
    expect(s.rules.find((r) => r.rule === 'drawing')).toMatchObject({ result: 'partly', share: 0.75, reason: 'no drawing or CAD file (3 of 4 parts)' });
    expect(s.score).toBe(Math.round(((1 + 1 + 0.75) / 3) * 100));
    expect(fitScore({ parts: [], country: null })).toMatchObject({ score: null, checked: 0 });
  });

  it('reads the limits of the switch; a broken value is no limit', () => {
    expect(limitsOf({ max_quantity: 5, min_quantity: '1', max_size_cnc_mm: -1, min_tolerance_mm: Number.NaN, countries: [' ', 3] })).toEqual(limits({ max_quantity: 5 }));
    expect([limitsOf(null), limitsOf({})]).toEqual([NO_LIMITS, NO_LIMITS]);
  });

  it('knows every country of the form and the offered processes of the form', async () => {
    for (const c of countries) expect(countryKey(c.name), c.name).toBe(c.code);
    const { readFileSync } = await import('node:fs');
    const form = readFileSync(new URL('../../../../src/components/quote-form/quoteOptions.ts', import.meta.url), 'utf8');
    const values = /PROCESS_VALUES = \[([^\]]*)\]/.exec(form)![1].match(/'[^']+'/g)!.map((x) => x.slice(1, -1));
    expect(values.filter((v) => v !== 'not-sure')).toEqual([...OFFERED_PROCESSES]);
  });
});

describe('missing information', () => {
  it('nothing for a complete request; every gap once, in fixed order, with the parts', () => {
    expect(missingPoints(facts([part()]))).toEqual([]);
    const f = facts([part({ drawing: false, thickness_mm: null }), part({ quantity: null, material_known: false, thickness_mm: null, model_3d: true })], null);
    const m = missingPoints(f);
    expect(missingState(m)).toBe('drawing:1;material:2;thickness:1;quantity:2;country');
    expect(missingText(m, 2)).toBe('Drawing or CAD file (part 1), Material (part 2), Sheet thickness (part 1), Quantity (part 2), Delivery country');
  });
  it('does not ask for a material the customer wants advice on, nor for the thickness of a milled part', () => {
    expect(missingPoints(facts([part({ material_known: false, material_open: true, process: 'cnc-milling', thickness_mm: null })]))).toEqual([]);
  });
});

describe('facts', () => {
  const web = (ov: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ country: 'Germany', parts_details: [{ id: 'p1', product_name: 'Plate', quantity: 5, original_values: { process: 'laser-cutting', material: 'steel', thickness: '2', tolerance: 'iso2768-m', files: ['a.step'], ...ov }, ...more }] });

  it('a request of the form', () => {
    expect(factsOfRequest(web({ dimensions: { x: 10, y: 20, z: 2 } })).parts[0]).toEqual({ no: 1, name: 'Plate', process: 'laser-cutting', material: 'steel', material_known: true, material_open: false, quantity: 5, thickness_mm: 2, size_mm: [10, 20, 2], tolerance_mm: null, drawing: true, model_3d: true });
    expect(factsOfRequest({ ...web({}), parts_details: JSON.stringify(web({}).parts_details) }).parts).toHaveLength(1);
    for (const m of ['aluminum', 'stainless-steel', 'copper', 'brass', 'titanium', 'plastic', 'pom', '3dp-plastic']) expect(factsOfRequest(web({ material: m })).parts[0].material_known, m).toBe(true);
    expect(factsOfRequest(web({ material: 'not-sure', materialLabel: 'Nicht sicher', process: 'not-sure' })).parts[0]).toMatchObject({ material: null, material_known: false, material_open: true, process: null });
    expect(factsOfRequest(web({ process: '3d-printing', material: 'titanium' })).parts[0].process).toBe('3d-printing-metal');
    expect(factsOfRequest({ country: '', parts_details: 'broken' })).toEqual({ country: null, parts: [] });
  });

  it('files by part, loose files for any part, the largest analysed size', () => {
    const rfq = { country: null, parts_details: [{ id: 'p1', original_values: {} }, { id: 'p2', original_values: {} }] };
    const one = factsOfRequest(rfq, [{ id: 'f1', name: 'a.pdf', part_id: 'p1' }], [{ file_id: 'f1', size_mm: [5, 6, 7] }]).parts;
    expect(one.map((p) => [p.drawing, p.size_mm])).toEqual([[true, [5, 6, 7]], [false, null]]);
    expect(factsOfRequest(rfq, [{ id: 'f1', name: 'a.stp', part_id: null }]).parts.map((p) => p.model_3d)).toEqual([true, true]);
    expect(factsOfRequest(rfq, [{ id: 'f1', name: 'terms.docx', part_id: null }]).parts.map((p) => p.drawing)).toEqual([false, false]);
  });

  it('a quantity the intake filled in counts as not said', () => {
    expect(factsOfRequest(web({ confidence: { quantity: 0 } }, { quantity: 1 })).parts[0].quantity).toBeNull();
    expect(factsOfRequest(web({ confidence: { quantity: 0.01 } }, { quantity: 1 })).parts[0].quantity).toBe(1);
  });

  it('a mail before the request exists', () => {
    const v = (value: unknown) => ({ value, confidence: 0.9 });
    const parsed = { country: v('DE'), parts: [{ name: 'Winkel', quantity: v(null), material: v('1.4301'), thickness_mm: v(1.5), tolerance: v('± 0,1 mm'), process_hint: 'unknown', attachment_refs: [1] }, { name: 'Welle', quantity: v(3), material: v(null), thickness_mm: v(null), tolerance: v(null), process_hint: 'cnc', attachment_refs: [] }] };
    const f = factsOfMail(parsed, [{ n: 1, filename: 'w.pdf' }, { n: 2, filename: 'logo.png', inline: true }], 'sheet_metal');
    expect(f.parts.map((p) => [p.process, p.quantity, p.tolerance_mm, p.drawing])).toEqual([['sheet-metal', null, 0.1, true], ['cnc-milling', 3, null, false]]);
    expect(missingState(missingPoints(f))).toBe('drawing:2;material:2;quantity:1');
    expect(factsOfMail(null, [], 'other').parts).toHaveLength(1);
  });

  it('tolerances only as written numbers', () => {
    expect(['±0.05 / ±0.1 mm', '+/- 0,2', 'ISO 2768-m', '0.1', '±1°', '±10 µm', null].map(toleranceMm)).toEqual([0.05, 0.2, null, null, null, null, null]);
  });
});
