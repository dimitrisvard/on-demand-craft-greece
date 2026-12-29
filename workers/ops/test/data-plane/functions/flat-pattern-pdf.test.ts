// The shop drawing with the flat pattern the browser sent (src/cad/flat-pattern.ts, generate-manufacturing-pdf): the numbers
// of the pattern are on the paper, the CAD Container is not asked, nothing malformed gets in, and a pattern that is not fit
// to cut is stamped as a preview. The patterns come from the engine itself and from real STEP files.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument, PDFPage } from 'pdf-lib';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bendAllowance, unfoldFile, type FlatPattern, type UnfoldResult } from '../../../../shared/src/unfold';
import { readStep } from '../../../../shared/test/unfold/step';
import { MAX_CONTOURS, readFlatPattern, readFoldedBox, unfoldOf } from '../../../src/cad/flat-pattern';
import { rowsOf } from '../../../src/cad/pdf-builder';
import { handleGenerateManufacturingPdf, MAX_PDF_BODY_BYTES, type CompatCall } from '../../../src/data-plane/functions/cad';
import { RecordingLogger } from '../../helpers/recorders';
import { pdfText } from '../../helpers/pdf-text';
import { harness, post, staffCaller, type Harness } from './helpers-8b';

const NEW = new URL('../../../../shared/test/fixtures/unfold/', import.meta.url);
const OLD = new URL('../../../../../sheet-metal-service/tests/fixtures/unfold/', import.meta.url);
const FILES = 'https://files.example.test';
const STAMP = 'PREVIEW ONLY, NOT FOR PRODUCTION';

let h: Harness;
let restore: () => void;
let asked: number;
/** Bytes the file store answers with; the test says which. */
let stored: Uint8Array<ArrayBuffer>;

const compat: CompatCall = async () => { asked++; return Response.json({ detail: 'off' }, { status: 503 }); };
const store = (async () => new Response(stored)) as typeof fetch;

async function ask(body: Record<string, unknown>) {
  return handleGenerateManufacturingPdf(
    post('generate-manufacturing-pdf', { file_url: `${FILES}/a.step`, file_name: 'a.step', part_info: { name: 'Bracket 7', material: 'Aluminium 5754', thickness: '2' }, ...body }),
    h.fc(staffCaller()), { fetch: store, compat },
  );
}
async function drawn(body: Record<string, unknown>, keep?: string) {
  const res = await ask(body);
  expect(res.status).toBe(200);
  const answer = (await res.json()) as { pdf_base64: string; analysis: Record<string, unknown> };
  const bytes = Uint8Array.from(atob(answer.pdf_base64), (c) => c.charCodeAt(0));
  if (keep && process.env.KEEP_PDF) { mkdirSync(process.env.KEEP_PDF, { recursive: true }); writeFileSync(`${process.env.KEEP_PDF}/${keep}.pdf`, bytes); }
  return { text: await pdfText(bytes), pages: (await PDFDocument.load(bytes)).getPageCount(), analysis: answer.analysis };
}
const patternOf = async (url: URL, kFactor = 0.4, expectedThickness?: number): Promise<UnfoldResult> =>
  JSON.parse(JSON.stringify(unfoldFile(await readStep(url), { kFactor, expectedThickness }))) as UnfoldResult;

let bracket: FlatPattern;
beforeAll(async () => { bracket = (await patternOf(new URL('qa_bracket.step', OLD))) as FlatPattern; }, 60_000);

beforeEach(() => {
  h = harness({ env: { CAD_INPUT_HOSTS: 'files.example.test' } });
  restore = new RecordingLogger().start();
  asked = 0;
  stored = new Uint8Array(readFileSync(new URL('qa_bracket.step', OLD)));
});
afterEach(() => { restore(); h.db.close(); });

describe('the drawing', () => {
  it('shows the pattern of the browser and asks no other service', async () => {
    const { text, pages, analysis } = await drawn({ flat_pattern: bracket, folded_box: [60, 40, 62] }, 'bracket');
    // 100 + 50 mm of flats and a quarter turn at 1 + 0.4 * 3 mm.
    expect(text).toContain(`${(150 + (Math.PI / 2) * 2.2).toFixed(2)} \u00d7 60.00 mm`);
    expect(text).toContain('FLAT PATTERN (K-factor 0.4)');
    expect(text).toContain('for K-factor 0.4.');
    expect(text).toContain('60.0 \u00d7 40.0 \u00d7 62.0 mm');
    expect(text).not.toContain(STAMP);
    expect([pages, asked, analysis.unfold_status, analysis.bend_count]).toEqual([1, 0, 'enhanced', bracket.bends.length]);
  });

  it('prints both thicknesses when they differ', async () => {
    const other = await patternOf(new URL('qa_bracket.step', OLD), 0.4, 5);
    expect((await drawn({ flat_pattern: other })).text).toMatch(/The model is .* mm thick, but 5 mm was entered/);
  });

  it('a tray: bends both ways, measured from the left and from below', async () => {
    const tray = (await patternOf(new URL('tray_with_returns.step', NEW))) as FlatPattern;
    const { text, pages } = await drawn({ flat_pattern: tray }, 'tray');
    expect(tray.bends.length).toBeGreaterThan(7);
    // All bends, on a sheet of their own when the table under the drawing cannot hold them.
    expect(pages).toBe(2);
    expect(text).toContain('all on sheet 2');
    expect(text).toContain('ALL BENDS OF Bracket 7, SHEET 2/2');
  });

  it('countersinks are drawn and named', async () => {
    const plate = await patternOf(new URL('plate_countersunk.step', NEW));
    const { text, analysis } = await drawn({ flat_pattern: plate }, 'countersunk');
    expect(text).toContain('countersinks and recesses blue');
    // The STEP file here is the bracket: a bend found in its text must not get onto the drawing of a flat plate.
    expect(text).not.toContain('BEND TABLE');
    expect(analysis.bend_count).toBe(0);
  });

  it('a pattern that failed its check is a preview with the reason', async () => {
    const crossed = (await patternOf(new URL('pattern_overlaps.step', NEW))) as FlatPattern;
    expect(crossed.check.ok).toBe(false);
    const { text } = await drawn({ flat_pattern: crossed }, 'overlap');
    expect(text).toContain(STAMP);
    expect(text).toContain('would overlap itself');
  });

  it('does not believe a verdict the drawing itself speaks against', async () => {
    const lies: [FlatPattern, RegExp][] = [
      [{ ...bracket, width: bracket.width + 5 }, /size of the drawing/],
      [{ ...bracket, contours: [bracket.contours[0], ...bracket.contours.slice(1).map((c) => ({ ...c, segments: [{ kind: 'circle' as const, center: [-3, 10] as [number, number], radius: 2 }] }))] }, /cut-out/],
      [{ ...bracket, bends: bracket.bends.map((b) => ({ ...b, allowance: b.allowance + 1 })) }, /numbers of bend 1/],
    ];
    for (const [lie, reason] of lies) {
      const { text } = await drawn({ flat_pattern: { ...lie, check: { ok: true, problems: [] } } });
      expect(text).toContain(STAMP);
      expect(text).toMatch(reason);
    }
  });

  it('takes the allowance of a cone as it is: it does not follow from the formula of a cylinder', async () => {
    const cone = (await patternOf(new URL('cone_half.step', NEW))) as FlatPattern;
    expect([cone.check.ok, cone.bends.some((b) => b.conical)]).toEqual([true, true]);
    expect((readFlatPattern(cone) as FlatPattern).check).toEqual({ ok: true, problems: [] });
    expect((await drawn({ flat_pattern: cone }, 'cone')).text).not.toContain(STAMP);
  });

  it('a refusal gives its reason and no flat size, and the container is not asked either', async () => {
    const no = await patternOf(new URL('tube_closed.step', NEW));
    const { text, analysis } = await drawn({ flat_pattern: no }, 'refused');
    expect(no.ok).toBe(false);
    expect(text).toContain((no as { message: string }).message.slice(0, 40));
    expect(text).toContain(STAMP);
    expect(text).toContain('NO FLAT PATTERN');
    expect(text).toContain('Flat size: none  |  Weight: \u2014');
    // What the text of the file suggests is no measurement.
    expect(text).not.toMatch(/Volume:|t = |Est\. Weight|BEND TABLE/);
    expect([asked, analysis.unfold_status]).toEqual([0, 'basic']);
  });

  it('a STEP file above the cap costs only the views of the folded part', async () => {
    stored = new Uint8Array(6 * 1024 * 1024);
    expect((await drawn({ flat_pattern: bracket }, 'large')).text).toContain('153.46');
    expect((await ask({})).status).toBe(413);
  });

  it('without a pattern the container is asked, as before', async () => {
    const { analysis } = await drawn({});
    expect([asked, analysis.unfold_status]).toEqual([1, 'basic']);
  });
});

describe('numbers and labels in the flat view', () => {
  interface Box { text: string; x0: number; y0: number; x1: number; y1: number }
  /** The red texts between the last line of the flat view and the bend table, each with the box around its capitals. */
  async function redTexts(pattern: UnfoldResult): Promise<{ texts: Box[]; white: Box[]; bends: number[] }> {
    const calls: { what: string; o: Record<string, any>; text?: string }[] = [];
    const { drawText, drawRectangle, drawLine } = PDFPage.prototype;
    const spies = [
      vi.spyOn(PDFPage.prototype, 'drawText').mockImplementation(function (this: PDFPage, text, o) { calls.push({ what: 'text', text, o: o as object }); drawText.call(this, text, o); }),
      vi.spyOn(PDFPage.prototype, 'drawRectangle').mockImplementation(function (this: PDFPage, o) { calls.push({ what: 'box', o: o as object }); drawRectangle.call(this, o); }),
      vi.spyOn(PDFPage.prototype, 'drawLine').mockImplementation(function (this: PDFPage, o) { calls.push({ what: 'line', o }); drawLine.call(this, o); }),
    ];
    await drawn({ flat_pattern: pattern, part_info: { name: 'Part' } });
    spies.forEach((s) => s.mockRestore());
    // Whatever a number stands on is drawn before it, and no line comes after its white ground.
    const after = calls.slice(calls.findLastIndex((c) => c.what === 'line') + 1, calls.findIndex((c) => c.text === 'BEND TABLE'));
    const box = (o: Record<string, any>, w: number, h: number, text = ''): Box => {
      const turn = ((o.rotate?.angle ?? 0) * Math.PI) / 180, [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      const xs = [0, w * cos, -h * sin, w * cos - h * sin].map((d) => o.x + d), ys = [0, w * sin, h * cos, w * sin + h * cos].map((d) => o.y + d);
      return { text, x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    };
    return {
      texts: after.filter((c) => c.what === 'text' && c.o.size !== 6).map((c) => box(c.o, c.o.font.widthOfTextAtSize(c.text, c.o.size), c.o.size * 0.7, c.text)),
      bends: calls.filter((c) => c.what === 'line' && c.o.dashArray).map((c) => c.o.start.y as number),
      white: after.filter((c) => c.what === 'box' && c.o.color?.red === 1 && c.o.color?.blue === 1).map((c) => box(c.o, c.o.width, c.o.height)),
    };
  }
  const inside = (a: Box, b: Box): boolean => a.x0 >= b.x0 && a.x1 <= b.x1 && a.y0 >= b.y0 && a.y1 <= b.y1;
  const touching = (all: Box[]): string[] => all.flatMap((a, i) => all.slice(i + 1).filter((b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1).map((b) => `${a.text} / ${b.text}`));

  /** A folded plate: bends across it at these heights (or, turned, at these distances from the left). */
  const folded = (at: number[], size: [number, number], upright: boolean): FlatPattern => {
    const [b] = bracket.bends, [w, h] = upright ? [size[1], size[0]] : size;
    const corners: [number, number][] = [[0, 0], [w, 0], [w, h], [0, h]];
    return {
      ...bracket, width: w, height: h, marks: [], contours: [{ role: 'outer', area: w * h, segments: corners.map((from, i) => ({ kind: 'line' as const, from, to: corners[(i + 1) % 4] })) }],
      bends: at.map((d, i) => { const [start, end]: [[number, number], [number, number]] = upright ? [[d, 0], [d, h]] : [[0, d], [w, d]]; return { ...b, number: i + 1, start, end, lines: [[start, end]] }; }),
    };
  };

  it.each(['tray_with_returns', 'enclosure_large', 'cone_half', 'flanges_side_by_side'])('%s: each on white, none on another', async (name) => {
    const { texts, white } = await redTexts(await patternOf(new URL(`${name}.step`, NEW)));
    expect(texts.length).toBeGreaterThan(3);
    expect(texts.filter((t) => !white.some((w) => inside(t, w))).map((t) => t.text)).toEqual([]);
    expect(touching(texts)).toEqual([]);
  });

  it.each([false, true])('short steps one after the other: their numbers move into further rows (upright: %s)', async (upright) => {
    const { texts } = await redTexts(folded([10, 20, 30, 40], [400, 400], upright));
    expect(texts.filter((t) => t.text === '10.00')).toHaveLength(4);
    expect(touching(texts.filter((t) => /^[\d.]+$/.test(t.text)))).toEqual([]);
  });

  it('a chain takes the first row with room, five at most', () => {
    expect(rowsOf([5, 10, 15, 20, 100].map((at) => ({ at, room: 12 })))).toEqual([0, 1, 2, 0, 0]);
    expect(rowsOf([1, 2, 3, 4, 5, 6].map((at) => ({ at, room: 12 })))).toEqual([0, 1, 2, 3, 4, 4]);
    expect(rowsOf([])).toEqual([]);
  });

  it('a bend that is shorter than its text shows its number; the table has the rest', async () => {
    const short = folded([30], [400, 400], false);
    short.bends = [{ ...short.bends[0], start: [0, 30], end: [20, 30], lines: [[[0, 30], [20, 30]]] }];
    expect((await redTexts(short)).texts.map((t) => t.text)).toContain('B1');
    expect((await redTexts(folded([30], [400, 400], false))).texts.map((t) => t.text)).toContain('B1 90\u00b0 UP');
  });

  it.each([false, true])('many bends close together: labels that would touch are cut to the number of the bend (upright: %s)', async (upright) => {
    const { texts } = await redTexts(folded([8, 16, 24, 32, 40, 48], [300, 500], upright));
    const labels = texts.filter((t) => t.text.startsWith('B'));
    expect(labels.map((t) => t.text.split(' ')[0])).toEqual(['B1', 'B2', 'B3', 'B4', 'B5', 'B6']);
    expect(labels.some((t) => /^B\d$/.test(t.text))).toBe(true);
    expect(touching(labels)).toEqual([]);
  });

  it('the label of a bend stands above its line, or below it where it would hide the edge of the part', async () => {
    for (const [at, above] of [[200, true], [392, false]] as const) {
      const { texts, bends } = await redTexts(folded([at], [400, 400], false));
      const label = texts.find((t) => t.text.startsWith('B1'))!;
      expect(bends).toHaveLength(1);
      expect(above ? label.y0 - bends[0] : bends[0] - label.y1, String(at)).toBeGreaterThan(0);
    }
  });

  it('are rounded as on the screen: thickness with two decimals, half of the last one up', async () => {
    const b = { ...bracket.bends[0], innerRadius: 0.965, allowance: bendAllowance(Math.PI / 2, 0.965, 2.032, bracket.kFactor) };
    const { text } = await drawn({ flat_pattern: { ...bracket, thickness: 2.032, bends: [b] } });
    expect(text).toContain('t = 2.03 mm');
    expect(text.split('\n')).toContain('0.97');
    expect(text.split('\n')).not.toContain('0.96');
  });

  it('bend allowances are named only where there may be bends', async () => {
    const note = /allowances/;
    expect((await drawn({ flat_pattern: await patternOf(new URL('plate_countersunk.step', NEW)) })).text).not.toMatch(note);
    expect((await drawn({ flat_pattern: bracket })).text).toContain('The flat size holds the bend allowances for K-factor 0.4.');
    expect((await drawn({ flat_pattern: await patternOf(new URL('tube_closed.step', NEW)) })).text).toContain('Bend allowances must be calculated');
  });
});

describe('what gets in', () => {
  const broken: [string, (p: Record<string, any>) => void][] = [
    ['a width that is no number', (p) => { p.width = '153'; }],
    ['a size no sheet has', (p) => { p.height = 1e6; }],
    ['a missing coordinate', (p) => { p.contours[0].segments[0].from = [0]; }],
    ['null where infinity was', (p) => { p.contours[0].segments[0].from = [null, 0]; }],
    ['an unknown kind of line', (p) => { p.contours[0].segments[0].kind = 'spline'; }],
    // The number of points of an arc follows from the stated size: these would fill the memory of the server.
    ['a size too small for its lines', (p) => { p.width = 1e-12; p.height = 1e-12; }],
    ['a mark far outside the blank', (p) => { p.marks = [{ kind: 'recess', side: 'drawn', segments: [{ kind: 'circle', center: [0, 0], radius: 15_000 }], diameter: null, depth: 1, volume: 1 }]; }],
    ['an empty contour', (p) => { p.contours[0].segments = []; }],
    ['too many contours', (p) => { p.contours = Array(MAX_CONTOURS + 1).fill(p.contours[1]); }],
    ['too many corners', (p) => { p.contours[0].segments = [{ kind: 'polyline', points: Array(60_001).fill([0, 0]) }]; }],
    ['too many bends', (p) => { p.bends = Array(301).fill(p.bends[0]); }],
    ['a K-factor above 1', (p) => { p.kFactor = 44; }],
    ['a thickness that is no sheet', (p) => { p.thickness = 80; }],
    ['a warning that is no text', (p) => { p.warnings = [{}]; }],
    ['no verdict', (p) => { delete p.check; }],
    ['an unknown direction', (p) => { p.bends[0].direction = '<b>'; }],
  ];
  it.each(broken)('refuses %s', async (_name, change) => {
    const p = JSON.parse(JSON.stringify(bracket)) as Record<string, any>;
    change(p);
    expect(readFlatPattern(p)).toBeNull();
    const res = await ask({ flat_pattern: p });
    expect([res.status, await res.json()]).toEqual([400, { error: 'Invalid flat_pattern' }]);
  });

  it('refuses anything that is no pattern, and a body above the limit', async () => {
    for (const no of [null, 5, 'x', [], {}, { ok: 'true' }, { ok: false }]) expect((await ask({ flat_pattern: no })).status).toBe(400);
    expect((await ask({ flat_pattern: bracket, x: 'x'.repeat(MAX_PDF_BODY_BYTES) })).status).toBe(413);
  });

  it('keeps known fields only, works out the area itself and cuts long texts', () => {
    const p = readFlatPattern({ ...bracket, area: 1, extra: 'x', name: 'n'.repeat(5000) }) as FlatPattern;
    expect(p.area).toBeCloseTo(bracket.area, 3);
    expect(Object.keys(p)).not.toContain('extra');
    expect(p.name.length).toBeLessThan(500);
    expect(p.check).toEqual({ ok: true, problems: [] });
  });

  it('reads the size of the bent part, or leaves it out', () => {
    expect(readFoldedBox([1, 2, 3])).toEqual({ x: 1, y: 2, z: 3 });
    for (const no of [undefined, [1, 2], [1, 2, null], [1, 2, -3], [0, 0, 0], 'x']) expect(readFoldedBox(no)).toBeUndefined();
  });

  it('a bend has a distance only from an edge it is square to', () => {
    const [b] = bracket.bends;
    const at = (start: [number, number], end: [number, number]) => {
      const [r] = unfoldOf({ ...bracket, bends: [{ ...b, start, end }] }, 'a.step').bends!;
      return [r.distance_from_left_edge_mm, r.distance_from_bottom_edge_mm];
    };
    expect([at([40, 0], [40, 60]), at([0, 25], [90, 25]), at([10, 0], [50, 60])]).toEqual([[40, 0], [0, 25], [0, 0]]);
  });
});
