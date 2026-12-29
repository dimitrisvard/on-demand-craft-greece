// The fit rules, the missing-information rules and the facts they read (roadmap WP 4.3).

import { describe, expect, it } from 'vitest';
import { countries } from '../../../../src/components/quote-form/countries';
import { gradeLabel, gradesFor, MATERIAL_FAMILIES } from '../../../../src/components/quote-form/quoteOptions';
import { recogniseMaterial } from '../../src/business/material-names';
import { factsOfMail, factsOfRequest, filesNotStored, OFFERED_PROCESSES, toleranceMm, type PartFacts, type RequestFacts } from '../../src/business/request-facts';
import { countryKey, fitScore, limitsOf, NO_LIMITS, type FitLimits } from '../../src/business/fit-score';
import { missingPoints, missingState, missingText, openChoices } from '../../src/business/missing-info';

const part = (o: Partial<PartFacts> = {}): PartFacts => ({ no: 1, name: 'Bracket', process: 'sheet-metal', material: 'S235', material_known: true, material_named: true, material_open: false, quantity: 10, thickness_mm: 2, size_mm: null, tolerance_mm: null, drawing: true, model_3d: false, ...o });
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
    expect(s.rules.find((r) => r.rule === 'drawing')).toMatchObject({ result: 'partly', share: 0.75, reason: 'no drawing or CAD file (1 of 4 parts)' });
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
  it('what the customer left to us is no missing point, but is named for the dashboard', () => {
    const f = facts([part(), part({ process: null }), part({ process: null, material_open: true, material_known: false })]);
    expect(missingPoints(f)).toEqual([]);
    expect(openChoices(f)).toEqual([{ label: 'Process', parts: [2, 3] }, { label: 'Material', parts: [3] }]);
    expect(openChoices(facts([part()]))).toEqual([]);
  });

  it('nothing for a complete request; every gap once, in fixed order, with the parts', () => {
    expect(missingPoints(facts([part()]))).toEqual([]);
    const f = facts([part({ drawing: false, thickness_mm: null }), part({ quantity: null, material_known: false, material_named: false, thickness_mm: null, model_3d: true })], null);
    const m = missingPoints(f);
    expect(missingState(m)).toBe('drawing:1;material:2;thickness:1;quantity:2;country');
    expect(missingText(m, 2)).toBe('Drawing or CAD file (part 1), Material (part 2), Sheet thickness (part 1), Quantity (part 2), Delivery country');
  });
  it('does not ask for a material the customer wants advice on, nor for the thickness of a milled part', () => {
    expect(missingPoints(facts([part({ material_known: false, material_named: false, material_open: true, process: 'cnc-milling', thickness_mm: null })]))).toEqual([]);
  });
});

describe('facts', () => {
  const web = (ov: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ country: 'Germany', parts_details: [{ id: 'p1', product_name: 'Plate', quantity: 5, original_values: { process: 'laser-cutting', material: 'steel', thickness: '2', tolerance: 'iso2768-m', files: ['a.step'], ...ov }, ...more }] });

  const stored = [{ id: 'f1', name: 'a.step', part_id: 'p1' }];
  it('a request of the form', () => {
    expect(factsOfRequest(web({ dimensions: { x: 10, y: 20, z: 2 } }), stored).parts[0]).toEqual({ no: 1, name: 'Plate', process: 'laser-cutting', material: 'steel', material_known: true, material_named: true, material_open: false, quantity: 5, thickness_mm: 2, size_mm: [10, 20, 2], tolerance_mm: null, drawing: true, model_3d: true });
    expect(factsOfRequest({ ...web({}), parts_details: JSON.stringify(web({}).parts_details) }).parts).toHaveLength(1);
    for (const m of ['aluminum', 'stainless-steel', 'copper', 'brass', 'titanium', 'plastic', 'pom', '3dp-plastic']) expect(factsOfRequest(web({ material: m })).parts[0].material_known, m).toBe(true);
    expect(factsOfRequest(web({ material: 'not-sure', materialLabel: 'Nicht sicher', process: 'not-sure' })).parts[0]).toMatchObject({ material: null, material_known: false, material_open: true, process: null });
    expect(factsOfRequest(web({ process: '3d-printing', material: 'titanium' })).parts[0].process).toBe('3d-printing-metal');
    expect(factsOfRequest({ country: '', parts_details: 'broken' })).toEqual({ country: null, parts: [] });
  });

  it('a file the visitor attached counts only once it is stored; until then it is missing by its name', () => {
    const p = (id: string, files: string[]) => ({ id, quantity: 1, original_values: { process: 'sheet-metal', material: 'steel', files } });
    const rfq = { country: 'DE', parts_details: [p('p1', ['a.step', 'a.pdf']), p('p2', ['b.dxf']), p('p3', [])] };
    const say = (files: Parameters<typeof factsOfRequest>[1]) => {
      const f = factsOfRequest(rfq, files);
      return { drawing: f.parts.map((x) => [x.drawing, x.model_3d]), missing: missingPoints(f), rule: rule(f, NO_LIMITS, 'drawing').reason };
    };
    const none = say([]);
    expect(none.drawing).toEqual([[false, false], [false, false], [false, false]]);
    expect(none.rule).toBe('no drawing or CAD file (3 of 3 parts)');
    // The lost files by name; the drawing only of the part nothing was attached to; the thickness not where a 3D file is asked for.
    expect(none.missing).toEqual([{ code: 'files', parts: [1, 2], files: ['a.step', 'a.pdf', 'b.dxf'] }, { code: 'drawing', parts: [3] }, { code: 'thickness', parts: [2, 3] }]);
    // One upload ended, then all of them ("Try again").
    const a = { id: 'f1', name: 'a.step', part_id: 'p1' };
    expect(say([a]).missing[0]).toEqual({ code: 'files', parts: [1, 2], files: ['a.pdf', 'b.dxf'] });
    const all = say([a, { id: 'f2', name: 'a.pdf', part_id: 'p1' }, { id: 'f3', name: 'b.dxf', part_id: 'p2' }]);
    expect(all.missing).toEqual([{ code: 'drawing', parts: [3] }, { code: 'thickness', parts: [2, 3] }]);
    expect(all.drawing).toEqual([[true, true], [true, false], [false, false]]);
  });

  it('a file added later takes the place of a lost one, whatever its name; without a part it may be any of them', () => {
    const rfq = { country: 'DE', parts_details: [{ id: 'p1', original_values: { files: ['a.step'] } }, { id: 'p2', original_values: { files: ['b.step'] } }] };
    const lost = (files: Parameters<typeof factsOfRequest>[1] = []) => filesNotStored(rfq.parts_details, files);
    expect(lost([])).toEqual(['a.step', 'b.step']);
    expect(lost([{ name: 'a_v2.step', part_id: 'p1' }])).toEqual(['b.step']);
    expect(lost([{ name: 'a.step', part_id: null }])).toEqual(['b.step']);
    expect(lost([{ name: 'x.step', part_id: null }])).toEqual(['a.step', 'b.step']);
    expect(lost([{ name: 'x.step', part_id: null }, { name: 'y.step', part_id: 'gone' }])).toEqual([]);
    expect([filesNotStored(JSON.stringify(rfq.parts_details), []), filesNotStored('broken', []), filesNotStored(null, [])]).toEqual([['a.step', 'b.step'], [], []]);
  });

  it('a DXF our own nesting made from a STEP file takes no place: nobody sent it', () => {
    const parts = [{ id: 'p1', original_values: { files: ['a.step', 'a.pdf'] } }];
    const step = { name: 'a.step', part_id: 'p1' };
    expect(filesNotStored(parts, [step, { name: 'a.dxf', part_id: 'p1' }])).toEqual(['a.pdf']);
    expect(filesNotStored(parts, [step, { name: 'a.dxf', part_id: null }])).toEqual(['a.pdf']);
    // Another DXF is one the customer sent instead, and a DXF without a STEP file beside it is one as well.
    expect(filesNotStored(parts, [step, { name: 'a_v2.dxf', part_id: 'p1' }])).toEqual([]);
    expect(filesNotStored([{ id: 'p1', original_values: { files: ['a.step'] } }], [{ name: 'a.dxf', part_id: 'p1' }])).toEqual([]);
  });

  it('two parts that name different files alike: one stored file is the file of its own part only', () => {
    const rfq = { country: 'DE', parts_details: [{ id: 'p1', original_values: { files: ['part.step'] } }, { id: 'p2', original_values: { files: ['part.step'] } }] };
    const parts = factsOfRequest(rfq, [{ id: 'f1', name: 'part.step', part_id: 'p1' }]).parts;
    expect(parts.map((p) => [p.drawing, p.files_missing])).toEqual([[true, undefined], [false, ['part.step']]]);
  });

  it('files by part, loose files for any part, the largest analysed size', () => {
    const rfq = { country: null, parts_details: [{ id: 'p1', original_values: {} }, { id: 'p2', original_values: {} }] };
    const one = factsOfRequest(rfq, [{ id: 'f1', name: 'a.pdf', part_id: 'p1' }], [{ file_id: 'f1', size_mm: [5, 6, 7] }]).parts;
    expect(one.map((p) => [p.drawing, p.size_mm])).toEqual([[true, [5, 6, 7]], [false, null]]);
    expect(factsOfRequest(rfq, [{ id: 'f1', name: 'a.stp', part_id: null }]).parts.map((p) => p.model_3d)).toEqual([true, true]);
    expect(factsOfRequest(rfq, [{ id: 'f1', name: 'terms.docx', part_id: null }]).parts.map((p) => p.drawing)).toEqual([false, false]);
  });

  it('one file named by several parts belongs to each of them', () => {
    const p = (id: string, attachment_refs: number[]) => ({ id, original_values: { attachment_refs } });
    const rfq = { country: null, parts_details: [p('p1', [1]), p('p2', [1, 2]), p('p3', [3]), p('p4', [])] };
    // With the attachment numbers (ops), and as the dashboard has it: the stored row names the first part only.
    for (const files of [
      [{ id: 'f1', name: 'assembly.pdf', part_id: 'p1', refs: [1] }, { id: 'f2', name: 'b.step', part_id: 'p2', refs: [2] }],
      [{ id: 'f1', name: 'assembly.pdf', part_id: 'p1' }, { id: 'f2', name: 'b.step', part_id: 'p2' }],
      [{ name: 'assembly.pdf', refs: [1] }, { name: 'b.step', refs: [2] }],
    ]) expect(factsOfRequest(rfq, files).parts.map((x) => [x.drawing, x.model_3d]), JSON.stringify(files)).toEqual([[true, false], [true, true], [false, false], [false, false]]);
    // A size is not passed on without the numbers.
    const size = [{ file_id: 'f1', size_mm: [9, 9, 9] }];
    expect(factsOfRequest(rfq, [{ id: 'f1', name: 'a.step', part_id: 'p1' }], size).parts.map((x) => x.size_mm)).toEqual([[9, 9, 9], null, null, null]);
    expect(factsOfRequest(rfq, [{ id: 'f1', name: 'a.step', part_id: 'p1', refs: [1] }], size).parts.map((x) => x.size_mm)).toEqual([[9, 9, 9], [9, 9, 9], null, null]);
  });

  const said = (material: string) => factsOfRequest({ country: 'DE', parts_details: [{ id: 'p1', quantity: 1, original_values: { process: 'cnc-milling', material } }] }, [{ id: 'f1', name: 'a.pdf', part_id: 'p1' }]);
  it('every grade of the quote form is known, by each of its names', () => {
    let n = 0;
    for (const family of MATERIAL_FAMILIES) for (const grade of gradesFor(family, 'not-sure')) {
      if (grade === 'any' || grade === 'not-sure') continue;
      for (const name of gradeLabel((_, fallback) => fallback, family, grade).split(' / ')) {
        expect(said(name).parts[0].material_known, name).toBe(true);
        n++;
      }
    }
    expect(n).toBeGreaterThan(90);
  });

  it.each(['42CrMo4', '16MnCr5', 'C35', '1.4305', 'AISI 303', '1.2379', 'EN AW-6060', 'AlMgSi0,5', 'Hardox 450', 'S700MC', 'EN-GJL-250', 'CuSn8', '100Cr6', '11SMn30', 'bronze', 'alluminio', 'alumínium', 'rustfritt stål', 'staal', 'RVS', 'teräs', 'acél', 'ocel', 'aço inox', 'acier', 'latón', 'mosiądz', 'miedź', 'hliník', 'plástico', 'műanyag', 'muovi', 'kunststof', 'PEEK GF30'])('%s is known and not asked', (m) => {
    expect(said(m).parts[0].material_known).toBe(true);
    expect(missingPoints(said(m))).toEqual([]);
  });

  it('a material off the lists is not asked, an empty phrase is', () => {
    const f = said('Unobtainium X');
    expect(f.parts[0]).toMatchObject({ material_known: false, material_named: true });
    expect(missingPoints(f)).toEqual([]);
    for (const m of ['', 'metal', 'Metall', 'Blech 2 mm', 'tôle', 'fém', '-', 'TBD']) expect(missingState(missingPoints(said(m))), m).toBe('material:1');
    // Pricing keeps its own, narrower list.
    expect(recogniseMaterial('42CrMo4')).toEqual({ grade: null, family: null });
  });

  it('values of any length are read in no time', () => {
    const start = Date.now();
    const long = `1${' '.repeat(250_000)}x`;
    factsOfRequest({ country: long, parts_details: [{ id: long, product_name: long, quantity: long, original_values: { process: long, material: `a${'-a'.repeat(125_000)}`, thickness: long, tolerance: '±'.repeat(250_000), dimensions: { x: long, y: long, z: long } } }] });
    expect(Date.now() - start).toBeLessThan(1500);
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
