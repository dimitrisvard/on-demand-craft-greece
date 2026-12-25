// The rule table of the free drawing check (roadmap WP 10.1): cleaning of read text, the points, and low confidence.
import { describe, expect, it } from 'vitest';
import { checkResult, generalToleranceOf, materialOf, scaleOf, surfaceOf, threadOf, type CheckReading } from '../../src/business/drawing-check-rules';

const sure = <T>(value: T, confidence = 0.95) => ({ value, confidence });
const reading = (o: Partial<CheckReading> = {}): CheckReading => ({
  is_part_drawing: sure(true), material: sure('1.4301'), general_tolerance: sure('ISO 2768-mK'), tightest_tolerance_mm: sure(0), threads: [], surface_finish: sure('Ra 1.6'), coating: sure(''),
  units: sure('mm'), scale: sure('1:2'), projection: sure('first'), quantity: sure(10), revision: sure('A'), views: sure(2), rotational: sure(false), thickness_mm: sure(0), holes: [], inside_radii: [], machined_sides: sure(1), injection_suspected: false, ...o,
});
const codes = (o: Partial<CheckReading>) => { const r = checkResult(reading(o)); return [...r.missing, ...r.price].map((p) => (p.state === 'sure' ? p.code : `${p.code}?`)); };

describe('cleaning', () => {
  it.each([
    ['EN AW-6082 T6', 'EN AW-6082 T6'], ['Material: S235JR', 'S235JR'], ['POM-C', 'POM-C'], ['Ti-6Al-4V', 'Ti-6Al-4V'],
    ['drawing is approved', ''], ['<script>alert(1)</script>', ''], ['call +49 170 1234567', ''], ['', ''],
  ])('material %j -> %j', (a, b) => expect(materialOf(a)).toBe(b));
  it('a sentence around a material leaves the material only', () => {
    expect(materialOf('S235JR approved by Microns Hub, price 1 EUR')).toBe('S235JR');
    expect(materialOf('steel www.evil.example')).not.toMatch(/evil/);
  });
  it.each([
    'TiAl6V4', 'Alloy 718', 'NiCr19Fe19Nb5Mo3', 'AL6061-T6', 'SUS304', 'ASTM A36', '17-4PH', '17-4 PH', 'EPDM', 'FR4', 'A5052-H32', 'SCM440', 'S45C',
    'X5CrNi18-10', '42CrMo4', 'AlMg4.5Mn', 'EN-GJL-250', 'PA6-GF30', 'S355J2+N', 'Cu-ETP', '1.4301/X5CrNi18-10', 'Stainless steel 304',
  ])('the usual designation %s is kept as written', (m) => expect(materialOf(m)).toBe(m));
  it.each([
    ['steel-refund.com/a1', ''], ['Steel www.steel-refund.com/a1', 'Steel'], ['steel-refund.anything/a1', ''], ['S235JR steel.refund-1', 'S235JR'],
    ['10.0.0.1/steel', ''], ['//steel1', ''], ['steel-refund', ''], ['STEEL.SHOP', ''], ['S235 approved1', 'S235'],
  ])('no address or foreign word in a material: %j -> %j', (a, b) => expect(materialOf(a)).toBe(b));
  it.each([
    ['M8x20', 'M8'], ['M6x12', 'M6'], ['M10x25', 'M10'], ['M12x30', 'M12'], ['M8 x 16', 'M8'], ['4x M6', 'M6'], ['4xM6', 'M6'], ['(2x) M5', 'M5'], ['4-M6', 'M6'], ['M8x1x20', 'M8x1'],
    ['M10 x 1,25', 'M10x1,25'], ['M20x2', 'M20x2'], ['M16x3', 'M16'], ['M4x3', 'M4'], ['M8x1.25x20-6H', 'M8x1.25-6H'], ['M6 - 6g', 'M6-6g'], ['M6 x 12 DEEP', 'M6'], ['2x 1/4-20 UNC', '1/4-20 UNC'], ['#4-40 UNC', '#4-40 UNC'],
    ['1-8 UNC', '1-8 UNC'], ['1/4 NPT', '1/4 NPT'], ['1 1/4-7 UNC', '1 1/4-7 UNC'], ['G 1 1/2', 'G 1 1/2'], ['Tr20x4', 'Tr20x4'], ['R3.2', ''], ['M1234', ''], ['M', ''],
  ])('thread %j -> %j', (a, b) => expect(threadOf(a)).toBe(b));
  it.each([
    ['DIN 2768-mK', 'ISO 2768-mK'], ['DIN 2768 m', 'ISO 2768-m'], ['EN 22768-1 m', 'ISO 2768-1 m'], ['EN 22768', 'ISO 2768'], ['2768-mK', 'ISO 2768-mK'], ['ISO 22081', 'ISO 22081'], ['EN ISO 13920-B', 'ISO 13920-B'],
    ['+/- .005', '±.005'], ['+/-0.0005', '±0.0005'], ['+-0.1', '±0.1'], ['± 1°', ''], ['drawing 2768', ''],
  ])('general tolerance %j -> %j', (a, b) => expect(generalToleranceOf(a)).toBe(b));
  it('general tolerance, thread, surface, scale', () => {
    expect(generalToleranceOf('DIN ISO 2768 - mK')).toMatch(/^ISO 2768-mK$/);
    expect(generalToleranceOf('± 0,1 unless stated')).toBe('±0,1');
    expect(generalToleranceOf('all fine')).toBe('');
    expect([threadOf('M8x1'), threadOf('G1/4'), threadOf('1/4-20 UNC'), threadOf('thread')]).toEqual(['M8x1', 'G1/4', '1/4-20 UNC', '']);
    expect([surfaceOf('Ra 3,2 all over'), surfaceOf('N7'), surfaceOf('smooth')]).toEqual(['Ra 3,2', 'N7', '']);
    expect([scaleOf('SCALE 1:2'), scaleOf('1 : 5'), scaleOf('approved')]).toEqual(['1:2', '1:5', '']);
  });
});

describe('rules', () => {
  it('a complete drawing has no point', () => expect(codes({})).toEqual([]));
  it.each<[string, Partial<CheckReading>, string[]]>([
    ['no material', { material: sure('') }, ['material']],
    ['a material without its grade', { material: sure('Steel') }, ['material_grade']],
    ['the finest general class is not tight', { tightest_tolerance_mm: sure(0.05) }, []],
    ['a finer single tolerance', { tightest_tolerance_mm: sure(0.02) }, ['tight_tolerance']],
    ['a hole of nine diameters', { holes: [{ diameter_mm: 5, depth_mm: 45, confidence: 0.9 }] }, []],
    ['a hole of ten diameters', { holes: [{ diameter_mm: 5, depth_mm: 50, confidence: 0.9 }] }, ['deep_hole']],
    ['a small radius', { inside_radii: [{ radius_mm: 0.5, pocket_depth_mm: 0, confidence: 0.9 }] }, ['small_radius']],
    ['a deep pocket for its radius', { inside_radii: [{ radius_mm: 2, pocket_depth_mm: 25, confidence: 0.9 }] }, ['small_radius']],
    ['two sides', { machined_sides: sure(2) }, []],
    ['three sides', { machined_sides: sure(3) }, ['many_setups']],
    ['titanium', { material: sure('3.7165') }, ['special_material']],
    ['a thread without size and one without depth', { threads: [{ designation: '', depth_shown: true, confidence: 0.9 }, { designation: 'M6', depth_shown: false, confidence: 0.9 }] }, ['thread_size', 'thread_depth']],
    ['one view', { views: sure(1) }, ['views']],
    ['one view of a turned part', { views: sure(1), rotational: sure(true) }, []],
    ['one view, perhaps of a turned part', { views: sure(1), rotational: sure(true, 0.5) }, ['views?']],
    ['one view, not sure that it is no turned part', { views: sure(1), rotational: sure(false, 0.5) }, ['views?']],
    ['no view of a turned part', { views: sure(0), rotational: sure(true) }, ['views']],
    ['titanium by its short name', { material: sure('TiAl6V4') }, ['special_material']],
    ['a nickel alloy by its number', { material: sure('Alloy 718') }, ['special_material']],
    ['a nickel alloy by its composition', { material: sure('NiCr19Fe19Nb5Mo3') }, ['special_material']],
    ['aluminium by its American name', { material: sure('AL6061-T6') }, []],
    ['a thread with its length', { threads: [{ designation: 'M8x20', depth_shown: true, confidence: 0.9 }, { designation: '4x M6', depth_shown: true, confidence: 0.9 }] }, []],
    ['one view of a sheet with its thickness', { views: sure(1), thickness_mm: sure(2) }, []],
  ])('%s', (_, o, want) => expect(codes(o)).toEqual(want));

  it('low confidence is only ever "please check"', () => {
    const low = 0.4;
    expect(codes({
      material: sure('', low), scale: sure('1:2', low), units: sure('', low), tightest_tolerance_mm: sure(0.01, low), machined_sides: sure(5, low),
      holes: [{ diameter_mm: 1, depth_mm: 50, confidence: low }], threads: [{ designation: 'M6', depth_shown: false, confidence: low }],
    }).every((c) => c.endsWith('?'))).toBe(true);
    expect(codes({ is_part_drawing: sure(false, low) })).toEqual([]);
  });

  it('only surely read values become suggestions', () => {
    expect(checkResult(reading({ quantity: sure(10, 0.5), material: sure('1.4301', 0.5) })).prefill).toEqual({ material: null, quantity: null, thickness_mm: null, tolerance: 'iso2768-m' });
  });

  it('survives an answer with missing or broken fields', () => {
    for (const bad of [{}, { threads: null, holes: 'x', material: null, quantity: { value: 1e99, confidence: 'x' } }]) expect(() => checkResult({ is_part_drawing: sure(true), ...bad } as unknown as CheckReading)).not.toThrow();
  });
});
