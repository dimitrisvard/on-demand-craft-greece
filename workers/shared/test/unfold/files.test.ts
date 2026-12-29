// The files that leave the house: DXF for the cutting program, SVG for the screen. The DXF is read back here with a small
// reader of its own; the tables and blocks were also checked with ezdxf (readfile and audit without findings).
import { beforeAll, describe, expect, it } from 'vitest';
import { areaOf, flatPatternDxf, flatPatternSvg, unfold, type FlatPattern, type Pt, type Segment } from '../../src/unfold';
import { bulges } from '../../src/unfold/dxf';
import { box } from './meshes';
import { readStep } from './step';

const NAMES = ['l_090', 'hat_profile', 'tray_with_returns', 'plate_mixed_outline', 'plate_countersunk', 'l_engraved', 'cone_half', 'window_splits_bend', 'plate_spline_ellipse', 'enclosure_large'] as const;
const patterns = new Map<string, FlatPattern>();
beforeAll(async () => {
  for (const name of NAMES) {
    const [m] = await readStep(new URL(`../fixtures/unfold/${name}.step`, import.meta.url));
    const p = unfold({ ...m, name }, { kFactor: 0.4 });
    if (!p.ok) throw new Error(`${name}: ${p.message}`);
    patterns.set(name, p);
  }
}, 60_000);
const pattern = (name: string): FlatPattern => patterns.get(name) as FlatPattern;

type Pair = [code: number, value: string];
interface Entity { kind: string; layer: string; pairs: Pair[] }
function readDxf(text: string): { header: Map<string, string>; layers: string[]; entities: Entity[]; handles: string[]; sections: string[] } {
  const lines = text.split('\r\n');
  expect(lines.pop()).toBe('');
  expect(lines.length % 2).toBe(0);
  const pairs: Pair[] = [];
  for (let i = 0; i < lines.length; i += 2) { expect(lines[i]).toMatch(/^\d+$/); pairs.push([Number(lines[i]), lines[i + 1]]); }
  const header = new Map<string, string>(), layers: string[] = [], entities: Entity[] = [], handles: string[] = [], sections: string[] = [];
  let section = '', table = '', name = '';
  pairs.forEach(([c, v], i) => {
    if (c === 2 && pairs[i - 1][1] === 'SECTION') { section = v; sections.push(v); }
    if (c === 5 && section !== 'HEADER' || c === 105) handles.push(v);
    if (section === 'HEADER') { if (c === 9) name = v; else if (name && !header.has(name)) header.set(name, v); }
    if (section === 'TABLES') { if (c === 2 && pairs[i - 1][1] === 'TABLE') table = v; else if (c === 2 && table === 'LAYER') layers.push(v); }
    if (section === 'ENTITIES' && i > 0 && pairs[i - 1][1] !== 'SECTION') {
      if (c === 0 && v === 'ENDSEC') section = ''; else if (c === 0) entities.push({ kind: v, layer: '', pairs: [] }); else if (entities.length) { const e = entities[entities.length - 1]; if (c === 8) e.layer = v; e.pairs.push([c, v]); }
    }
  });
  return { header, layers, entities, handles, sections };
}
const all = (e: Entity, code: number): number[] => e.pairs.filter(([c]) => c === code).map(([, v]) => Number(v));

/** Area inside a closed polyline with bulges, from the pairs of the file alone. */
function polylineArea(e: Entity): number {
  const at: { p: Pt; b: number }[] = [];
  for (const [c, v] of e.pairs) {
    if (c === 10) at.push({ p: [Number(v), 0], b: 0 });
    if (c === 20) at[at.length - 1].p = [at[at.length - 1].p[0], Number(v)];
    if (c === 42) at[at.length - 1].b = Number(v);
  }
  expect(at).toHaveLength(all(e, 90)[0]);
  let twice = 0;
  at.forEach(({ p, b }, i) => {
    const q = at[(i + 1) % at.length].p;
    twice += p[0] * q[1] - p[1] * q[0];
    if (b === 0) return;
    const sweep = 4 * Math.atan(b), radius = Math.hypot(q[0] - p[0], q[1] - p[1]) / 2 / Math.sin(Math.abs(sweep) / 2);
    twice += radius * radius * (sweep - Math.sin(sweep));
  });
  return Math.abs(twice / 2);
}

describe('DXF', () => {
  it.each(NAMES)('%s: one closed outline, all cut-outs, exact size, nothing outside the blank', (name) => {
    const p = pattern(name), text = flatPatternDxf(p) as string;
    expect(text).toMatch(/^[\x20-\x7e\r\n]*$/);
    const d = readDxf(text);
    expect(d.sections).toEqual(['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS']);
    expect(d.header.get('$ACADVER')).toBe('AC1015');
    expect(d.header.get('$INSUNITS')).toBe('4');
    expect(new Set(d.handles).size).toBe(d.handles.length);
    for (const h of d.handles) expect(parseInt(h, 16)).toBeLessThan(parseInt(d.header.get('$HANDSEED') as string, 16));
    for (const e of d.entities) expect(d.layers).toContain(e.layer);

    const cut = d.entities.filter((e) => e.layer === 'CUT');
    expect(cut).toHaveLength(p.contours.length);
    for (const e of cut) { expect(['LWPOLYLINE', 'CIRCLE']).toContain(e.kind); if (e.kind === 'LWPOLYLINE') expect(all(e, 70)).toEqual([1]); }
    const areas = cut.map((e) => (e.kind === 'CIRCLE' ? Math.PI * all(e, 40)[0] ** 2 : polylineArea(e))).sort((a, b) => b - a);
    expect(areas[0] - areas.slice(1).reduce((s, a) => s + a, 0)).toBeCloseTo(p.area, 1);
    const x = d.entities.flatMap((e) => [...all(e, 10), ...all(e, 11)]), y = d.entities.flatMap((e) => [...all(e, 20), ...all(e, 21)]);
    expect(Math.min(...x)).toBeGreaterThan(-1e-3); expect(Math.max(...x)).toBeLessThan(p.width + 1e-3);
    expect(Math.min(...y)).toBeGreaterThan(-1e-3); expect(Math.max(...y)).toBeLessThan(p.height + 1e-3);

    for (const [layer, direction] of [['BEND_UP', 'up'], ['BEND_DOWN', 'down']] as const) {
      expect(d.entities.filter((e) => e.layer === layer).map((e) => e.kind)).toEqual(p.bends.filter((b) => b.direction === direction).flatMap((b) => b.lines.map(() => 'LINE')));
    }
    for (const b of p.bends) expect(text).toContain(`B${b.number} ${b.direction.toUpperCase()} ${Math.round(b.angle * 10) / 10}%%d R`);
  });

  it('puts countersinks and engravings on their own layers, never on CUT', () => {
    const layers = (name: string): string[] => readDxf(flatPatternDxf(pattern(name)) as string).entities.map((e) => e.layer);
    expect(layers('plate_countersunk').filter((l) => l.startsWith('MARK')).sort()).toEqual(['MARK', 'MARK', 'MARK_BACK']);
    expect(layers('plate_countersunk').filter((l) => l === 'CUT')).toHaveLength(4);
    expect(layers('l_engraved').filter((l) => l === 'CUT')).toHaveLength(3);
    expect(layers('l_engraved').filter((l) => l.startsWith('MARK')).length).toBeGreaterThan(3);
  });

  it('gives no file for a pattern that failed the check', () => {
    expect(flatPatternDxf({ ...pattern('l_090'), check: { ok: false, problems: ['A contour is not closed.'] } })).toBeNull();
  });

  it('writes a plate with more holes than a call takes arguments', () => {
    const p = pattern('l_090'), n = 12_000;
    const text = flatPatternDxf({ ...p, contours: [p.contours[0], ...Array.from({ length: n }, (_, i): FlatPattern['contours'][number] => ({ role: 'hole', area: 3, segments: [{ kind: 'circle', center: [i % 100, Math.floor(i / 100)], radius: 0.4 }] }))] }) as string;
    expect(text.split('AcDbCircle').length - 1).toBe(n);
  });

  it('writes any name in plain characters and cannot be broken by it', () => {
    const p = { ...pattern('l_090'), name: 'Tr\u00e4ger \u03b1\r\n  0\r\nEOF %%u<b>' };
    const text = flatPatternDxf(p) as string;
    expect(text).toContain('Trager ?');
    expect(readDxf(text).entities).toHaveLength(readDxf(flatPatternDxf(pattern('l_090')) as string).entities.length);
  });

  it('turns arcs into bulges, in two parts when longer than a half circle', () => {
    const quarter: Segment = { kind: 'arc', from: [1, 0], to: [0, 1], center: [0, 0], radius: 1, sweep: Math.PI / 2 };
    expect(bulges([quarter])[0].bulge).toBeCloseTo(Math.tan(Math.PI / 8), 12);
    const long: Segment = { kind: 'arc', from: [1, 0], to: [0, 1], center: [0, 0], radius: 1, sweep: -1.5 * Math.PI };
    const b = bulges([long]);
    expect(b).toHaveLength(2);
    expect(b[1].at[0]).toBeCloseTo(-Math.SQRT1_2, 12); expect(b[1].at[1]).toBeCloseTo(-Math.SQRT1_2, 12);
    for (const { bulge } of b) expect(bulge).toBeCloseTo(-Math.tan((1.5 * Math.PI) / 8), 12);
    expect(areaOf([long, { kind: 'line', from: [0, 1], to: [1, 0] }])).toBeCloseTo(-(0.75 * Math.PI + 0.5), 12);
  });
});

describe('SVG', () => {
  it.each(NAMES)('%s: outline, bend lines, labels and size', (name) => {
    const p = pattern(name), svg = flatPatternSvg(p);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[-\d. ]+" [^>]*>/);
    expect(svg.slice(0, svg.indexOf('>'))).not.toMatch(/\s(width|height)=/);
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    expect((svg.match(/<line class="bend-/g) ?? []).length).toBe(p.bends.reduce((n, b) => n + b.lines.length, 0));
    expect((svg.match(/<text class="bend"/g) ?? []).length).toBe(p.bends.length);
    for (const b of p.bends) expect(svg).toContain(`${b.number}: ${b.direction} ${Math.round(b.angle * 10) / 10}\u00b0 R`);
    expect(svg.match(/<text class="size"[^>]*>([^<]*)</g)?.map((s) => Number(s.slice(s.indexOf('>') + 1, -1)))).toEqual([p.width, p.height].map((x) => Math.round(x * 100) / 100));
    expect((svg.match(/M/g) ?? []).length).toBeGreaterThanOrEqual(p.contours.length);
  });

  it('keeps text and lines in proportion from 40 mm to 3000 mm', () => {
    const size = (w: number): number => {
      const p = unfold(box(w, w / 2, 1));
      if (!p.ok) throw new Error(p.message);
      const svg = flatPatternSvg(p), box4 = (svg.match(/viewBox="([^"]+)"/) as RegExpMatchArray)[1].split(' ').map(Number);
      return Number((svg.match(/font-size="([^"]+)"/) as RegExpMatchArray)[1]) / box4[2];
    };
    expect(size(40)).toBeCloseTo(size(3000), 3);
    expect(size(40)).toBeGreaterThan(0.018);
  });

  describe('two bends on one line', () => {
    /** A plate of 400 x 200 with a tab at both ends of one bend line, as a back panel has them. */
    const tabs = (upright: boolean): FlatPattern => {
      const p = pattern('l_090'), [b] = p.bends, [w, h] = [400, 200];
      const corners: Pt[] = [[0, 0], [w, 0], [w, h], [0, h]];
      const lines: [Pt, Pt][] = upright ? [[[20, 10], [20, 30]], [[20, 170], [20, 190]]] : [[[10, 20], [40, 20]], [[360, 20], [390, 20]]];
      return {
        ...p, width: w, height: h, marks: [],
        contours: [{ role: 'outer', area: w * h, segments: corners.map((from, i): Segment => ({ kind: 'line', from, to: corners[(i + 1) % 4] })) }],
        bends: lines.map(([start, end], i) => ({ ...b, number: i + 1, start, end, lines: [[start, end]] })),
      };
    };
    const numbers = (svg: string, what: RegExp): number[][] => [...svg.matchAll(what)].map((m) => m.slice(1).map(Number));
    const box4 = (svg: string): number[] => (svg.match(/viewBox="([^"]+)"/) as RegExpMatchArray)[1].split(' ').map(Number);

    it.each([true, false])('each label stands at its own end, no guide line runs through the part (upright: %s)', (upright) => {
      const p = tabs(upright), svg = flatPatternSvg(p);
      const guides = numbers(svg, /<path class="guide" d="M([-\d.]+) ([-\d.]+)L([-\d.]+) ([-\d.]+)"/g);
      expect(guides).toHaveLength(2);
      for (const [x1, y1, x2, y2] of guides) {
        expect(Math.hypot(x2 - x1, y2 - y1)).toBeLessThan(0.1 * p.width);
        // Straight on from the bend: the two labels are no longer in each other's way.
        expect(upright ? x2 - x1 : y2 - y1).toBe(0);
      }
      const at = numbers(svg, upright ? /<text class="bend" transform="translate\(([-\d.]+) ([-\d.]+)\)/g : /<text class="bend" x="([-\d.]+)" y="([-\d.]+)"/g);
      const along = at.map((p) => p[upright ? 1 : 0]).sort((a, b) => a - b);
      expect(along[0]).toBeLessThan(0);
      expect(along[1]).toBeGreaterThan(upright ? p.height : p.width);
    });

    it.each([true, false])('the overall size stands outside the labels and inside the picture (upright: %s)', (upright) => {
      const p = tabs(upright), svg = flatPatternSvg(p), [x0, y0, w, h] = box4(svg);
      const size = Number((svg.match(/font-size="([^"]+)"/) as RegExpMatchArray)[1]);
      const text = `${p.bends[0].number}: ${p.bends[0].direction} 90\u00b0 R1`.length * size * 0.5;
      const [across] = numbers(svg, /<text class="size" x="([-\d.]+)" y="([-\d.]+)"/g), [upward] = numbers(svg, /<text class="size" transform="translate\(([-\d.]+) ([-\d.]+)\)/g);
      expect(across[1]).toBeLessThan(y0 + h);
      expect(upward[0] - size).toBeGreaterThan(x0);
      if (upright) expect(across[1] - size).toBeGreaterThan(p.height + text);
      else expect(upward[0]).toBeLessThan(-text);
    });

    it('a bend that stops a little short of the usual side keeps its label there', () => {
      const p = tabs(true), svg = flatPatternSvg({ ...p, bends: [{ ...p.bends[0], start: [20, 0], end: [20, 195], lines: [[[20, 0], [20, 195]]] }] });
      expect(numbers(svg, /<text class="bend" transform="translate\(([-\d.]+) ([-\d.]+)\)/g)[0][1]).toBeLessThan(0);
    });
  });

  it('escapes the name', () => {
    const svg = flatPatternSvg({ ...pattern('l_090'), name: '<script>"&' });
    expect(svg).toContain('&lt;script&gt;&quot;&amp;');
    expect(svg).not.toContain('<script');
  });
});
