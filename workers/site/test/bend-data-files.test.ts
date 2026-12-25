// The bend data (roadmap WP 10.5): what counts as an impossible value, and the downloads. Every file is read back and
// compared with the source and with the calculator of WP 7.6. The numbers are examples (workers/shared/test/helpers).
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { bendFile, bendFileNames, INVENTOR_ANGLES_DEG, SOLIDWORKS_ANGLES_DEG } from '../../../middleware/bend-data/files';
import { BEND_ANGLE_DEG, BEND_DATA_PAGE, bendDataProblems, byMaterial, kFromDeduction, STATED_DIFFERENCE_MM, usableBendData, type BendData, type BendRule } from '../../../middleware/bend-data/rules';
import { bendDataPath } from '../../../middleware/bend-data/slugs';
import { cellText, columnName, sheetFile } from '../../../middleware/bend-data/xlsx';
import { bendAllowance } from '../../../middleware/tools/compute/bendAllowance';
import { TOOLS } from '../../../middleware/tools/registry';
import source from '../../../data/bend-rules.json';
import { testBendData, testRule } from '../../shared/test/helpers/bend-data';

const data = testBendData();
const LEG_A = 500;
const LEG_B = 1700;
const flat = (r: BendRule, bend_angle_deg = 90): number => bendAllowance({ ...r, bend_angle_deg, leg_a_mm: LEG_A, leg_b_mm: LEG_B })!.flat_length_mm;
const text = (name: string, d: BendData = data): string => bendFile(d, name)!.body as string;
const book = (name: string, d: BendData = data): XLSX.WorkBook => XLSX.read(bendFile(d, name)!.body, { type: 'array', cellFormula: true });
const grid = (s: XLSX.WorkSheet): unknown[][] => XLSX.utils.sheet_to_json(s, { header: 1, raw: true, defval: null, blankrows: true });
const csv = (s: string): unknown[][] => grid(XLSX.read(s.replace(/^\uFEFF/, ''), { type: 'string', raw: true }).Sheets.Sheet1);
const rulesOf = (material: string, thickness: number) => byMaterial(data).find((m) => m.material === material)!.sheets.find((s) => s.thickness_mm === thickness)!.rules;

describe('the source file', () => {
  it('is an example without a problem, in every row, and is never usable', () => {
    if (source.status === 'example') {
      expect(bendDataProblems(source)).toEqual([]);
      for (const r of source.rules) expect(`${r.material} ${r.tool}`).toMatch(/^EXAMPLE .* EXAMPLE /);
      expect(usableBendData(source)).toBeNull();
    } else expect(usableBendData(source)).not.toBeNull();
  });
  it('names the page as the website addresses it', () => expect(BEND_DATA_PAGE).toBe(`https://www.micronshub.eu${bendDataPath('en')}`));
});

describe('impossible values', () => {
  const problems = (r: Partial<BendRule>) => bendDataProblems(testBendData({ rules: [testRule(r)] })).join(' ');
  it('accepts the test data', () => expect(bendDataProblems(data)).toEqual([]));
  it.each<[string, Partial<BendRule>, RegExp]>([
    ['K-factor 0', { k_factor: 0, bend_deduction_mm: 3 }, /Row 1, k_factor: 0 is outside/],
    ['K-factor above 0.5', { k_factor: 0.51, bend_deduction_mm: 3 }, /k_factor: 0.51 is outside/],
    ['a deduction that does not fit', { bend_deduction_mm: 4.2 }, /4.2 does not fit.*give 3.57 mm.*K-factor of 0.2/],
    ['a flange shorter than the bend', { die_opening_mm: null, min_flange_mm: 3.9 }, /3.9 is impossible; the bend alone needs 4 mm/],
    ['a flange that falls into the die', { min_flange_mm: 9.5 }, /9.5 is too short for a die of 16 mm.*less than 9.6 mm is not accepted/],
    ['a material number without its last zero', { material: '1.431' }, /"1.431" is not a complete material number.*1.4310/],
    ['the same with a decimal comma', { material: '1,43' }, /"1,43" is not a complete.*1.4300/],
    ['a die narrower than the bend', { die_opening_mm: 5 }, /die_opening_mm: 5 is too small/],
    ['a thickness the calculator refuses', { thickness_mm: 25, bend_deduction_mm: 30 }, /thickness_mm: 25 is outside 0.3 to 20/],
    ['no number', { thickness_mm: null as never, bend_deduction_mm: 3 }, /thickness_mm: a number is missing/],
    ['a formula as a name', { material: '=1+1' }, /material: enter a name/],
    ['a line break in a name', { tool: 'V8\nx' }, /tool: enter a name/],
    ['a row left from the template', { material: 'EXAMPLE STEEL' }, /still an example/],
  ])('%s', (_, r, message) => {
    expect(problems(r)).toMatch(message);
    expect(usableBendData(testBendData({ rules: [testRule(r)] }))).toBeNull();
  });
  it('accepts the shortest legs of the usual charts, about 0.7 times the opening', () => {
    for (const [die_opening_mm, min_flange_mm] of [[6, 4], [8, 5.5], [10, 7], [12, 8.5], [16, 11], [20, 14], [25, 17.5], [32, 22]]) {
      expect(problems({ thickness_mm: 1, inside_radius_mm: 1, die_opening_mm, min_flange_mm }), `V${die_opening_mm}`).toBe('');
    }
  });
  it('accepts complete material numbers and other names with digits', () => {
    for (const material of ['1.4301', '1.4310', '3.3535', '304', 'S355', 'AlMg3 1.5']) expect(problems({ material }), material).toBe('');
  });
  it('rows that contradict each other', () => {
    const of = (...rules: BendRule[]) => bendDataProblems(testBendData({ rules })).join(' ');
    expect(of(testRule(), testRule())).toMatch(/Row 2 repeats row 1/);
    expect(of(testRule(), testRule({ inside_radius_mm: 3, die_opening_mm: 20, min_flange_mm: 15 }))).toMatch(/exactly one inside radius as standard \(2 are marked\)/);
    expect(of(testRule({ standard: false }))).toMatch(/\(0 are marked\)/);
    expect(of(testRule(), testRule({ material: 'TEST steel-1', thickness_mm: 3 }))).toMatch(/look like the same material/);
  });
  it('the head of the file', () => {
    for (const o of [{ schema: 2 }, { status: 'ready' }, { version: 1.5 }, { date: '2026-02-30' }, { page: 'https://example.com' }, { rules: [] }, { name: '=x' }]) expect(bendDataProblems({ ...data, ...o }), JSON.stringify(o)).toHaveLength(1);
    for (const x of [null, [], 'x', 3]) expect(bendDataProblems(x)).toHaveLength(1);
  });
  it('the ranges are those of the calculator', () => {
    const range = (id: string) => TOOLS['bend-allowance'].inputs.find((i) => i.id === id) as { min: number; max: number };
    expect([range('thickness_mm'), range('inside_radius_mm'), range('k_factor')]).toMatchObject([{ min: 0.3, max: 20 }, { min: 0, max: 200 }, { min: 0, max: 0.5 }]);
  });
  it('K-factor and deduction lead to each other', () => {
    for (const r of data.rules) expect(Math.abs(kFromDeduction(r.thickness_mm, r.inside_radius_mm, r.bend_deduction_mm) - r.k_factor)).toBeLessThan(0.0051 / (r.thickness_mm * Math.PI / 2));
  });
});

describe('the files', () => {
  it('every one carries name, version, date and address; unknown names give nothing', () => {
    expect(bendFileNames(data)).toEqual([
      'microns-hub-bend-data.json', 'microns-hub-bend-data.csv',
      'microns-hub-solidworks-test-steel-1.xlsx', 'microns-hub-inventor-test-steel-1.csv', 'microns-hub-freecad-test-steel-1.csv',
      'microns-hub-solidworks-alu-grosse-2.xlsx', 'microns-hub-inventor-alu-grosse-2.csv', 'microns-hub-freecad-alu-grosse-2.csv',
    ]);
    for (const name of bendFileNames(data)) {
      const { body } = bendFile(data, name)!;
      const plain = typeof body === 'string' ? body : new TextDecoder().decode(body);
      for (const s of [data.name, data.date, data.page]) expect(plain, name).toContain(s);
      expect(plain, name).toMatch(/version 3|"version": 3/);
      expect(bendFile(data, name)).toEqual(bendFile(data, name));
    }
    for (const name of ['', 'x', 'microns-hub-solidworks-.xlsx', '../bend-rules.json', 'toString']) expect(bendFile(data, name)).toBeNull();
  });

  it('JSON: the source itself', () => expect(JSON.parse(text('microns-hub-bend-data.json'))).toEqual(data));

  it('CSV: every row of the source, and the flat length of the calculator within the stated rounding', () => {
    const [, head, ...rows] = csv(text('microns-hub-bend-data.csv')).filter((r) => r.some((c) => c !== null));
    expect(head).toHaveLength(9);
    expect(rows.map((r) => r.map((c) => (c === null || c === '' ? null : c)))).toEqual(data.rules.map((r) => [r.material, r.thickness_mm, r.tool, r.die_opening_mm, r.inside_radius_mm, r.k_factor, r.bend_deduction_mm, r.min_flange_mm, r.standard ? 'yes' : 'no'].map((c) => (c === null ? null : String(c)))));
    rows.forEach((r, i) => expect(Math.abs(LEG_A + LEG_B - Number(r[6]) - flat(data.rules[i]))).toBeLessThanOrEqual(STATED_DIFFERENCE_MM));
  });

  it('SolidWorks: the cells of the gauge/bend table in its help; allowance gives the flat length of the calculator', () => {
    const wb = book('microns-hub-solidworks-test-steel-1.xlsx');
    expect(wb.SheetNames).toEqual(['Bend table', 'About']);
    const sheet = wb.Sheets['Bend table'];
    const g = grid(sheet);
    expect(g.slice(0, 5).map((r) => r.slice(0, 2))).toEqual([['Type:', 'Microns Hub bend data Test steel 1'], ['Process', 'Sheet metal bending'], ['Bend Type:', 'Bend Allowance'], ['Unit:', 'millimeters'], ['Material:', 'Test steel 1']]);
    const starts = g.flatMap((r, i) => (r[0] === 'Gauge No.' ? [i] : []));
    expect(starts[0]).toBe(7); // row 8
    const thicknesses = starts.map((s) => Number(g[s + 1][1]));
    expect(thicknesses).toEqual([1, 2, 20]);
    for (const s of starts) {
      expect([g[s + 1][0], g[s + 2][0], g[s + 2][1], g[s + 3][0]]).toEqual(['Thickness:', 'Angle', 'Radius', null]);
      const rules = rulesOf('Test steel 1', Number(g[s + 1][1]));
      expect(g[s + 3].slice(1).filter((c) => c !== null)).toEqual(rules.map((r) => r.inside_radius_mm));
      const angles = SOLIDWORKS_ANGLES_DEG.map((_, k) => g[s + 4 + k]);
      expect(angles.map((r) => r[0])).toEqual([...SOLIDWORKS_ANGLES_DEG]);
      for (const row of angles) {
        rules.forEach((r, k) => {
          const c = bendAllowance({ ...r, bend_angle_deg: Number(row[0]), leg_a_mm: LEG_A, leg_b_mm: LEG_B })!;
          // Lt = A + B + BA with the legs up to the bend
          expect(Math.abs(LEG_A + LEG_B - 2 * c.outside_setback_mm + Number(row[k + 1]) - c.flat_length_mm)).toBeLessThan(0.0001);
        });
      }
    }
    expect(sheet['!merges']!.map((m) => XLSX.utils.encode_range(m))).toEqual(['A10:A11', 'A26:A27', 'B26:C26', 'A42:A43']);
    const core = grid(wb.Sheets.About).flat();
    for (const s of [data.name, 'version 3', data.date, data.page]) expect(core).toContain(s);
    expect(wb.Props?.Title).toBe('Microns Hub bend data Test steel 1');
  });

  it('Inventor: a block per thickness without empty cells, 0 to 90 degrees; deduction gives the flat length of the calculator', () => {
    const g = csv(text('microns-hub-inventor-test-steel-1.csv'));
    const starts = g.flatMap((r, i) => (r[0] === 'Thickness' ? [i] : []));
    expect(starts.map((s) => Number(g[s][1]))).toEqual([1, 2, 20]);
    for (const s of starts) {
      const rules = rulesOf('Test steel 1', Number(g[s][1]));
      expect(g[s + 1].slice(1, rules.length + 1).map(Number)).toEqual(rules.map((r) => r.inside_radius_mm));
      INVENTOR_ANGLES_DEG.forEach((a, k) => {
        const row = g[s + 2 + k];
        expect(Number(row[0])).toBe(a);
        rules.forEach((r, i) => {
          expect(row[i + 1]).toMatch(/^\d+(\.\d{1,4})?$/);
          expect(Math.abs(LEG_A + LEG_B - Number(row[i + 1]) - (a === 0 ? LEG_A + LEG_B : flat(r, a)))).toBeLessThan(0.0001);
        });
      });
    }
    expect(INVENTOR_ANGLES_DEG.at(-1)).toBe(BEND_ANGLE_DEG);
  });

  it('FreeCAD: one skipped line, then thickness and K-factor of the standard radius, each thickness once', () => {
    const lines = text('microns-hub-freecad-test-steel-1.csv').trimEnd().split('\r\n');
    expect(lines[0]).toMatch(/^Thickness,KFactor,/);
    // as SheetMetalLookup.py reads it: float() of the first two cells
    expect(lines.slice(1).map((l) => l.split(',').slice(0, 2).map(Number))).toEqual([[1, 0.383], [2, 0.41], [20, 0.4]]);
    for (const [t, k] of lines.slice(1).map((l) => l.split(',').map(Number))) {
      const r = rulesOf('Test steel 1', t).find((x) => x.standard)!;
      expect(flat({ ...r, k_factor: k })).toBe(flat(r));
    }
  });
});

describe('no cell is a formula', () => {
  // The checks refuse such names; the writers must hold without them.
  const bad = ['=HYPERLINK("http://x","y")', '+1', '-1', '@SUM(A1)', '\t=1+1', '\r=1', ' =1'];
  it.each(bad)('%j', (evil) => {
    const d = testBendData({ rules: [testRule({ material: evil, tool: evil })], name: evil, process: evil });
    expect(usableBendData(d)).toBeNull();
    expect(cellText(evil).startsWith("'")).toBe(true);
    for (const name of ['microns-hub-bend-data.csv', ...bendFileNames(d).filter((n) => /inventor|freecad/.test(n))]) {
      for (const cell of csv(text(name, d)).flat()) if (typeof cell === 'string') expect(cell, name).not.toMatch(/^\s*[=+\-@]/);
    }
    const xlsx = bendFileNames(d).find((n) => n.endsWith('.xlsx'))!;
    const raw = new TextDecoder().decode(bendFile(d, xlsx)!.body as Uint8Array);
    expect(raw).not.toMatch(/<f[ >]/);
    for (const s of Object.values(book(xlsx, d).Sheets)) for (const [at, cell] of Object.entries(s)) if (!at.startsWith('!')) expect((cell as XLSX.CellObject).f).toBeUndefined();
  });
});

it('the Excel writer: markup is text, and columns go past Z', () => {
  expect([0, 25, 26, 51, 52, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
  const wb = XLSX.read(sheetFile({ title: 'a & <b>', about: '"', date: '2026-01-02', sheets: [{ name: 'x', rows: [['<&">', null, 1.5]], merges: [] }] }), { type: 'array' });
  expect(grid(wb.Sheets.x)).toEqual([['<&">', null, 1.5]]);
});
