// Manufacturing drawing PDF ("bending shop drawing"): the A4 landscape pdf-lib layout of the
// generate-manufacturing-pdf edge function (supabase/functions/generate-manufacturing-pdf/pdf-builder.ts), ported to
// microns-ops for /functions/v1/generate-manufacturing-pdf (PHASE7_SPEC.md §4.11 row 10). The geometry comes from the
// inline parsers (src/cad/inline/*). For STEP the flat pattern comes with the request of the browser (cad/flat-pattern.ts),
// or from the CAD Container when the browser sent none.
//
// Layout (unchanged from the edge function)
//   header bar - isometric view | part information - flat pattern with dimensions and bend lines, front view and
//   specs - bend table - title block
//
// Rules
//   - Same positions, sizes, colours and texts as the edge function, with these corrections: the note in the title block has
//     its line to itself (it was printed over another text); bend lines without unfold
//     data are projected exactly as the view they are drawn on (so they land on the part, also for a DXF drawing),
//     and the bend table shows at most MAX_TABLE_ROWS rows (the rest summed up in its last row), so a part with many
//     bends keeps the title block on the page.
//   - A pattern of the browser is drawn with its true contours, the K-factor behind its size is printed, and when it has
//     more bends than the table holds, all of them follow on further sheets: the shop cannot bend "+5 more".
//   - A part without a flat pattern never gets a "flat size": its view is titled as what it is, the folded part.
//   - Numbers read like on the screen of the flat pattern (shared/src/business/measure.ts).
//   - The numbers and labels in the flat view stand on white, above all lines, and beside each other: in a chain of short
//     steps they move into further rows (rowsOf, MAX_ROWS); the label of a bend goes to the side of its line where it
//     hides least, and is only its number (B3) when the line is shorter than the text or another label is in the way. The
//     bend table has the rest.
//   - The text font is Liberation Sans (SIL OFL 1.1, embedded as a subset by pdf/fonts.ts), which has the advance
//     widths of Helvetica, so every computed position is the same as with the standard font, and Greek or Polish
//     part names render instead of failing the request.
//   - Every text is drawn through pdfSafe() on one line (control characters and line breaks become spaces).
//   - Deterministic: the "Generated" stamp and the document dates are the `now` passed in (UTC), the subset font
//     names are fixed and numbers are formatted with a fixed locale, so the same input gives the same bytes.

import { PDFDocument, degrees, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import { embedFonts, pdfSafe } from '../pdf/fonts';
import { fixed, rounded } from '../../../shared/src/business/measure';
import { pointsOf, type Segment } from '../../../shared/src/unfold';
import type { BendDetail, Edge2D, MeshAnalysis, UnfoldData } from './inline/mesh-analyzer';
import type { Vec3 } from './inline/stl-parser';

// ----- Types -----

/** Part fields the drawing prints (the `part_info` of the request, src/utils/serverManufacturingPdf.ts). */
export interface PartInfo {
  name: string;
  material?: string;
  process?: string;
  thickness?: string;
  tolerance?: string;
  surfaceRoughness?: string;
  surfaceTreatment?: string;
  quantity?: number;
  needsBending?: boolean;
}

export interface BuildOptions {
  /** Time of the "Generated" stamp and of the document dates (default: now). */
  now?: Date;
  /** The analysis is a 2D drawing (DXF): its top view is the drawing itself, in the frame of its bend lines. */
  planar?: boolean;
}

/** A4 landscape in points. */
export const PAGE_SIZE: readonly [number, number] = [841.89, 595.28];

// ----- Colours -----

const DARK_BLUE = rgb(27 / 255, 42 / 255, 74 / 255);
const ACCENT_BLUE = rgb(46 / 255, 110 / 255, 166 / 255);
const RED = rgb(192 / 255, 57 / 255, 43 / 255);
const WHITE = rgb(1, 1, 1);
const LIGHT_GRAY = rgb(240 / 255, 242 / 255, 245 / 255);
const MEDIUM_GRAY = rgb(0.55, 0.55, 0.55);
const DARK_GRAY = rgb(0.12, 0.12, 0.12);
const EDGE_COLOR = rgb(0.1, 0.14, 0.27);
const BORDER_GRAY = rgb(0.78, 0.78, 0.78);
const MUTED = rgb(0.7, 0.7, 0.8);

const EM_DASH = '\u2014';
const TIMES = '\u00d7';
const DEGREE = '\u00b0';

// ----- Material density lookup (subset, g/cm3) -----

const DENSITIES: Readonly<Record<string, number>> = Object.freeze({
  aluminum: 2.7, aluminium: 2.7, '6061': 2.7, '6082': 2.7, '5052': 2.68, '7075': 2.81,
  stainless: 8.0, '304': 8.0, '316': 8.0, '316l': 8.0, // before steel: the first key found decides
  steel: 7.85, 'mild steel': 7.85, 'carbon steel': 7.85,
  copper: 8.96, brass: 8.5, bronze: 8.8,
  titanium: 4.51, 'ti-6al-4v': 4.43,
  zinc: 7.13, nickel: 8.9, inconel: 8.44,
  abs: 1.04, pla: 1.24, nylon: 1.14, peek: 1.3, ptfe: 2.2, pom: 1.41,
});

/** Weight of the part from its volume (mm3) and the first density key the material name contains; null if none. A key made of
 *  letters counts as a whole word only: "plastic" is no PLA. */
export function estimateWeight(volumeMm3: number, material?: string): string | null {
  if (!material) return null;
  const lower = material.toLowerCase();
  for (const [key, density] of Object.entries(DENSITIES)) {
    if (/^[a-z]+$/.test(key) ? new RegExp(`(^|[^a-z])${key}(?![a-z])`).test(lower) : lower.includes(key)) {
      const grams = (volumeMm3 / 1000) * density;
      return grams >= 1000 ? `${(grams / 1000).toFixed(2)} kg` : `${grams.toFixed(1)} g`;
    }
  }
  return null;
}

// ----- Drawing helpers -----

/** One drawable line of text. */
function line(text: unknown): string {
  return pdfSafe(text).replace(/\n/g, ' ');
}

function count(n: number): string {
  return n.toLocaleString('en-US');
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

function edges2DBounds(edges: readonly Edge2D[]): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const e of edges) {
    minX = Math.min(minX, e.x1, e.x2);
    minY = Math.min(minY, e.y1, e.y2);
    maxX = Math.max(maxX, e.x1, e.x2);
    maxY = Math.max(maxY, e.y1, e.y2);
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/** Scale and offset that fit `bounds` into `rect` with an 8 pt padding, centred (the fit of every view). */
function fit(bounds: Bounds, rect: Rect): { scale: number; ox: number; oy: number; drawW: number; drawH: number } {
  const padding = 8;
  const availW = rect.w - 2 * padding;
  const availH = rect.h - 2 * padding;
  const scale = Math.min(availW / (bounds.width || 1), availH / (bounds.height || 1));
  const drawW = bounds.width * scale;
  const drawH = bounds.height * scale;
  return { scale, drawW, drawH, ox: rect.x + padding + (availW - drawW) / 2, oy: rect.y + padding + (availH - drawH) / 2 };
}

/**
 * The unfold service's flat outline edges ({start: [x, y], end: [x, y]}) as Edge2D. The flat pattern is already in a
 * +Y-up frame, as pdf-lib and the projections of the folded part.
 */
export function outlineEdgesToEdge2D(edges: ReadonlyArray<{ start: number[]; end: number[] }>): Edge2D[] {
  const out: Edge2D[] = [];
  for (const e of edges) {
    if (!e?.start || !e?.end || e.start.length < 2 || e.end.length < 2) continue;
    out.push({ x1: e.start[0], y1: e.start[1], x2: e.end[0], y2: e.end[1] });
  }
  return out;
}

/** Greedy word wrap of a string to maxWidth at the given size. */
function wrapText(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawWireframe(page: PDFPage, edges: readonly Edge2D[], rect: Rect, color: RGB = EDGE_COLOR, lineWidth = 0.4): void {
  if (edges.length === 0) return;
  const bounds = edges2DBounds(edges);
  if (bounds.width === 0 && bounds.height === 0) return;
  const { scale, ox, oy } = fit(bounds, rect);
  for (const e of edges) {
    page.drawLine({
      start: { x: ox + (e.x1 - bounds.minX) * scale, y: oy + (e.y1 - bounds.minY) * scale },
      end: { x: ox + (e.x2 - bounds.minX) * scale, y: oy + (e.y2 - bounds.minY) * scale },
      thickness: lineWidth,
      color,
    });
  }
}

/** Closed contours in the frame of a view whose box is `bounds`; round ones with steps nobody sees at any zoom of a print. */
function drawContours(page: PDFPage, contours: readonly (readonly Segment[])[], bounds: Bounds, rect: Rect, color: RGB, lineWidth: number): void {
  const { scale, ox, oy } = fit(bounds, rect);
  // drawSvgPath counts downwards from its origin.
  const xy = (p: readonly number[]) => `${(ox + (p[0] - bounds.minX) * scale).toFixed(3)} ${(-(oy + (p[1] - bounds.minY) * scale)).toFixed(3)}`;
  for (const c of contours) {
    page.drawSvgPath(`M ${pointsOf(c, 0.02 / scale).map(xy).join(' L ')} Z`, { x: 0, y: 0, borderColor: color, borderWidth: lineWidth });
  }
}

/** A text of the flat view, drawn after all lines. `x`, `y`: the start of its base line; `turn` in radians. */
interface Label {
  text: string;
  x: number;
  y: number;
  size: number;
  font: PDFFont;
  turn?: number;
}

/** White around a label, and the height of its capitals and figures as a share of the size. */
const LABEL_EDGE = 0.6;
const CAPITAL = 0.73;

function drawLabels(page: PDFPage, labels: readonly Label[]): void {
  for (const { text, x, y, size, font, turn = 0 } of labels) {
    page.drawRectangle({
      x: x - LABEL_EDGE * (Math.cos(turn) - Math.sin(turn)), y: y - LABEL_EDGE * (Math.sin(turn) + Math.cos(turn)),
      width: font.widthOfTextAtSize(text, size) + 2 * LABEL_EDGE, height: CAPITAL * size + 2 * LABEL_EDGE, rotate: degrees((turn * 180) / Math.PI), color: WHITE,
    });
  }
  for (const { text, x, y, size, font, turn = 0 } of labels) page.drawText(text, { x, y, size, font, color: RED, rotate: degrees((turn * 180) / Math.PI) });
}

/** Size of the numbers of the dimensions. */
const NUMBER = 7;
const ARROW = 3;

/** One dimension from (x1, y1) to (x2, y2), its line moved away by `offset`. The number goes to `labels`. */
function drawDimension(page: PDFPage, labels: Label[], font: PDFFont, x1: number, y1: number, x2: number, y2: number, label: string, offset: number, horizontal: boolean): void {
  const stroke = (thickness: number, ax: number, ay: number, bx: number, by: number): void => page.drawLine({ start: { x: ax, y: ay }, end: { x: bx, y: by }, thickness, color: RED });
  // In a short step the arrows point at its ends from outside, where there is room for them.
  const arrow = (horizontal ? x2 - x1 : y2 - y1) < 2 * ARROW + 2 ? -ARROW : ARROW;
  if (horizontal) {
    const lineY = y1 + offset;
    stroke(0.2, x1, y1, x1, lineY);
    stroke(0.2, x2, y1, x2, lineY);
    stroke(0.35, x1, lineY, x2, lineY);
    for (const [x, tip] of [[x1, arrow], [x2, -arrow]]) for (const side of [1.2, -1.2]) stroke(0.3, x, lineY, x + tip, lineY + side);
    labels.push({ text: label, x: (x1 + x2) / 2 - font.widthOfTextAtSize(label, NUMBER) / 2, y: lineY + 2, size: NUMBER, font });
  } else {
    const lineX = x1 + offset;
    stroke(0.2, x1, y1, lineX, y1);
    stroke(0.2, x1, y2, lineX, y2);
    stroke(0.35, lineX, y1, lineX, y2);
    for (const [y, tip] of [[y1, arrow], [y2, -arrow]]) for (const side of [1.2, -1.2]) stroke(0.3, lineX, y, lineX + side, y + tip);
    labels.push({ text: label, x: lineX + 3, y: (y1 + y2) / 2 - (CAPITAL * NUMBER) / 2, size: NUMBER, font });
  }
}

/** Most rows of the numbers of one chain. */
const MAX_ROWS = 5;

/** The row of each number of a chain, 0 beside the part: the first one where it does not touch the number before it. */
export function rowsOf(numbers: ReadonlyArray<{ at: number; room: number }>): number[] {
  const end: number[] = [];
  return numbers.map(({ at, room }) => {
    let row = 0;
    while (row < MAX_ROWS - 1 && at - room / 2 < (end[row] ?? -Infinity)) row++;
    end[row] = at + room / 2;
    return row;
  });
}

/** A bend line in the same 2D frame as its reference edges. */
interface BendSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  /** The label along the middle of the line, not at its end: a tray has the ends of its bends side by side. */
  along?: boolean;
}

/** A line on the page that a label should not hide, and how much a point of its length counts. */
type Obstacle = readonly [ax: number, ay: number, bx: number, by: number, weight: number];

/** The length of the line from a to b that lies inside the box. */
function lengthInside(ax: number, ay: number, bx: number, by: number, x0: number, y0: number, x1: number, y1: number): number {
  let from = 0;
  let to = 1;
  for (const [step, room] of [[ax - bx, ax - x0], [bx - ax, x1 - ax], [ay - by, ay - y0], [by - ay, y1 - ay]]) {
    if (step === 0) {
      if (room < 0) return 0;
    } else if (step < 0) from = Math.max(from, room / step);
    else to = Math.min(to, room / step);
  }
  return Math.max(0, to - from) * Math.hypot(bx - ax, by - ay);
}

const BEND_LABEL = 5.5;
/** Between the line of a bend and its label. */
const BESIDE = 1.6;
/** Kept free around a label: its white ground and half the width of a line, which would lose its edge otherwise. */
const CLEAR = LABEL_EDGE + 0.5;
/** No label reaches further from its line. */
const REACH = BESIDE + BEND_LABEL;
/** What hiding a point of another label counts: more than any length of lines under one label. */
const OTHER_LABEL = 1000;

/**
 * The label of a bend beside its line, readable from below or from the right, where it hides least. Its first word, the
 * number of the bend in the table, is enough where the whole text is longer than the line or would touch another label.
 */
function besideLine(text: string, font: PDFFont, x1: number, y1: number, x2: number, y2: number, obstacles: Obstacle[]): Label {
  let turn = Math.atan2(y2 - y1, x2 - x1);
  if (turn > Math.PI / 2 + 1e-6 || turn <= -Math.PI / 2 + 1e-6) turn -= Math.sign(turn) * Math.PI;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const long = Math.hypot(x2 - x1, y2 - y1);
  const high = CAPITAL * BEND_LABEL;
  // Of a perforated sheet with many bends only what is close is looked at.
  const close = obstacles.filter(([ax, ay, bx, by]) => Math.max(ax, bx) > Math.min(x1, x2) - REACH && Math.min(ax, bx) < Math.max(x1, x2) + REACH && Math.max(ay, by) > Math.min(y1, y2) - REACH && Math.min(ay, by) < Math.max(y1, y2) + REACH);
  const place = (words: string): Label & { hides: number; wide: number } => {
    const wide = font.widthOfTextAtSize(words, BEND_LABEL);
    const places: Array<Label & { hides: number; wide: number }> = [];
    // The middle first, then towards the ends of the line; up to the ends only where it is short.
    for (const along of [0, -1, 1, -2, 2, -3, 3, ...(long < 2 * wide ? [-4, 4] : [])].map((eighths) => (eighths / 8) * Math.max(0, long - wide))) {
      // Above the line first, then below it.
      for (const off of [BESIDE, -BESIDE - high]) {
        const x = (x1 + x2) / 2 + cos * (along - wide / 2) - sin * off;
        const y = (y1 + y2) / 2 + sin * (along - wide / 2) + cos * off;
        // Seen from the label: its box is upright then.
        const near = (px: number, py: number): [number, number] => [cos * (px - x) + sin * (py - y), cos * (py - y) - sin * (px - x)];
        const hides = close.reduce((sum, [ax, ay, bx, by, weight]) => sum + weight * lengthInside(...near(ax, ay), ...near(bx, by), -CLEAR, -CLEAR, wide + CLEAR, high + CLEAR), 0);
        places.push({ text: words, x, y, size: BEND_LABEL, font, turn, hides, wide });
      }
    }
    return places.reduce((a, b) => (b.hides < a.hides ? b : a));
  };
  const whole = place(text);
  const best = whole.wide <= long && whole.hides < OTHER_LABEL ? whole : place(text.split(' ')[0]);
  // The next label must not touch this one, on either of its long sides.
  for (const up of [0, high]) obstacles.push([best.x - sin * up, best.y + cos * up, best.x - sin * up + cos * best.wide, best.y + cos * up + sin * best.wide, OTHER_LABEL]);
  return best;
}

/**
 * Bend lines over the flat view, scaled with the fit of drawWireframe so they land on their outline. With the guard
 * on (unfold frame), a segment with an end outside the outline's box plus a 5 % margin is left off the drawing (it
 * stays in the bend table). `outline`: the other lines of the view, in the frame of the reference edges.
 */
function drawBendLines(page: PDFPage, labels: Label[], font: PDFFont, segments: readonly BendSegment[], refEdges: readonly Edge2D[], rect: Rect, guardOutOfBounds = false, outline: readonly Edge2D[] = []): void {
  if (segments.length === 0 || refEdges.length === 0) return;
  const bounds = edges2DBounds(refEdges);
  if (bounds.width === 0 && bounds.height === 0) return;
  const { scale, ox, oy } = fit(bounds, rect);
  const margin = Math.max(bounds.width, bounds.height) * 0.05 + 1e-3;
  const inBounds = (x: number, y: number) => x >= bounds.minX - margin && x <= bounds.maxX + margin && y >= bounds.minY - margin && y <= bounds.maxY + margin;
  const onPage = (e: Edge2D) => ({ x1: ox + (e.x1 - bounds.minX) * scale, y1: oy + (e.y1 - bounds.minY) * scale, x2: ox + (e.x2 - bounds.minX) * scale, y2: oy + (e.y2 - bounds.minY) * scale });
  const shown = segments.filter((s) => !guardOutOfBounds || (inBounds(s.x1, s.y1) && inBounds(s.x2, s.y2))).map((s) => ({ ...s, ...onPage(s) }));
  const obstacles = [...outline.map(onPage), ...shown].map(({ x1, y1, x2, y2 }): Obstacle => [x1, y1, x2, y2, 1]);
  for (const { x1, y1, x2, y2, label, along } of shown) {
    page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.6, color: RED, dashArray: [4, 2.5] });
    if (!label) continue;
    const text = line(label);
    if (!along) labels.push({ text, x: Math.min(x1, x2) - 2, y: Math.max(y1, y2) + 4, size: BEND_LABEL, font });
    else labels.push(besideLine(text, font, x1, y1, x2, y2, obstacles));
  }
}

/** The steps along one side of the blank, from its one end over every bend that is not on an end (each once) to the other. */
function chain(distances: readonly (number | undefined)[], length: number): Array<{ from: number; to: number }> {
  const inside = new Map(distances.filter((d): d is number => d !== undefined && d > 0.5 && d < length - 0.5).map((d) => [Math.round(d * 100), d]));
  if (inside.size === 0) return [];
  const at = [0, ...[...inside.values()].sort((a, b) => a - b), length];
  return at.slice(1).map((to, i) => ({ from: at[i], to })).filter(({ from, to }) => to - from >= 0.5);
}

/** Lines of warnings in the information box. */
const MAX_WARNING_LINES = 4;

/** Most rows of the bend table: with more, the title block would sit lower than it does under a short table. */
const MAX_TABLE_ROWS = 7;

/** Rows of a sheet that holds nothing but bends. */
const ROWS_PER_SHEET = 32;

/** The last table row when bends are left out: '...' and '+<n> more'. */
function moreRow(n: number, columns: number, where = ''): string[] {
  return ['...', `+${n} more`, where, ...Array.from({ length: columns - 3 }, () => '')];
}

/** One bend with everything the press brake needs. */
function bendRow(bend: BendDetail): string[] {
  return [
    String(bend.index),
    fixed(bend.angle_deg, 1),
    fixed(bend.inner_radius_mm),
    line(bend.direction),
    fixed(bend.length_mm, 1),
    fixed(bend.k_factor),
    fixed(bend.bend_allowance_mm),
    bend.bend_deduction_mm === null ? EM_DASH : fixed(bend.bend_deduction_mm),
  ];
}

/** The table of the bends from `top` downwards; its lower edge. */
function drawBendTable(page: PDFPage, font: PDFFont, fontBold: PDFFont, title: string, rows: readonly string[][], detailed: boolean, at: { x: number; top: number; width: number }): number {
  const rowH = 14;
  const headerH = 16;
  const columns = detailed
    ? ['#', `Angle (${DEGREE})`, 'Inner R (mm)', 'Direction', 'Length (mm)', 'K-Factor', 'BA (mm)', 'BD (mm)']
    : ['#', `Angle (${DEGREE})`, 'Length (mm)'];
  const widths = (detailed ? [0.05, 0.12, 0.13, 0.1, 0.13, 0.12, 0.17, 0.18] : [0.1, 0.45, 0.45]).map((w) => w * at.width);
  const cells = (values: readonly string[], y: number, f: PDFFont, color: RGB): void => {
    let x = at.x;
    values.forEach((value, i) => {
      page.drawText(value, { x: x + widths[i] / 2 - f.widthOfTextAtSize(value, 6.5) / 2, y, size: 6.5, font: f, color });
      x += widths[i];
    });
  };
  page.drawText(title, { x: at.x + 12, y: at.top - 12, size: 9, font: fontBold, color: ACCENT_BLUE });
  let y = at.top - 18;
  page.drawRectangle({ x: at.x, y: y - headerH, width: at.width, height: headerH, color: DARK_BLUE });
  cells(columns, y - headerH + 5, fontBold, WHITE);
  y -= headerH;
  rows.forEach((row, i) => {
    if (i % 2 === 1) page.drawRectangle({ x: at.x, y: y - rowH, width: at.width, height: rowH, color: LIGHT_GRAY });
    cells(row, y - rowH + 4, font, DARK_GRAY);
    y -= rowH;
  });
  page.drawRectangle({ x: at.x, y, width: at.width, height: at.top - y - 18, borderColor: BORDER_GRAY, borderWidth: 0.5 });
  return y;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// ----- Main builder -----

/** The manufacturing drawing of one part as PDF bytes: one A4 landscape page, and more only for a long list of bends. */
export async function buildManufacturingPDF(
  analysis: MeshAnalysis,
  partInfo: PartInfo,
  fileName: string,
  unfoldData?: UnfoldData | null,
  o: BuildOptions = {},
): Promise<Uint8Array> {
  const now = o.now ?? new Date();
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setCreationDate(now);
  doc.setModificationDate(now);
  const fonts = await embedFonts(doc);
  const font = fonts.regular;
  const fontBold = fonts.bold;

  const page = doc.addPage([PAGE_SIZE[0], PAGE_SIZE[1]]);
  const pageW = page.getWidth();
  const pageH = page.getHeight();
  const m = 22;
  const contentW = pageW - 2 * m;
  let curY = pageH - m;

  const dims = analysis.dimensions;
  // Without a flat pattern the part is seen from above: its depth stands in for the height of the blank, and its height for
  // the thickness.
  const [depth, height] = analysis.up === 'z' ? [dims.y, dims.z] : [dims.z, dims.y];
  // Folded 3D bounding box: the unfold service's value when present, else the mesh/STEP box (STL and DXF).
  const bbox = unfoldData?.bounding_box_mm ?? { x: dims.x, y: dims.y, z: dims.z };
  // The text of a STEP file gives no size, volume or thickness to rely on: without a pattern none of them is printed.
  const noPattern = unfoldData?.success === false;
  const weight = noPattern ? null : estimateWeight(analysis.volume, partInfo.material);

  // Header bar
  const headerH = 34;
  page.drawRectangle({ x: m, y: curY - headerH, width: contentW, height: headerH, color: DARK_BLUE });
  page.drawText('MICRONS HUB', { x: m + 14, y: curY - 14, size: 14, font: fontBold, color: WHITE });
  page.drawText('micronshub.eu', { x: m + 14, y: curY - 26, size: 7, font, color: MUTED });
  const headerTitle = 'BENDING SHOP DRAWING';
  page.drawText(headerTitle, { x: pageW - m - 14 - fontBold.widthOfTextAtSize(headerTitle, 13), y: curY - 14, size: 13, font: fontBold, color: WHITE });
  const partLabel = line(`Part: ${partInfo.name || fileName.replace(/\.[^.]+$/, '')}`);
  page.drawText(partLabel, { x: pageW - m - 14 - font.widthOfTextAtSize(partLabel, 7), y: curY - 26, size: 7, font, color: MUTED });
  const previewNote = unfoldData?.preview_note;
  if (previewNote) {
    const stamp = 'PREVIEW ONLY, NOT FOR PRODUCTION';
    const stampW = fontBold.widthOfTextAtSize(stamp, 12) + 20;
    page.drawRectangle({ x: (pageW - stampW) / 2, y: curY - headerH + 7, width: stampW, height: 20, color: rgb(0.75, 0.22, 0.17) });
    page.drawText(stamp, { x: (pageW - stampW) / 2 + 10, y: curY - headerH + 13, size: 12, font: fontBold, color: WHITE });
  }
  curY -= headerH + 6;

  // Top row: isometric view and part information
  const topRowH = 140;
  const isoBoxW = 170;
  const infoBoxW = contentW - isoBoxW - 8;
  page.drawRectangle({ x: m, y: curY - topRowH, width: isoBoxW, height: topRowH, color: LIGHT_GRAY, borderColor: BORDER_GRAY, borderWidth: 0.5 });
  drawWireframe(page, analysis.isoView, { x: m, y: curY - topRowH + 12, w: isoBoxW, h: topRowH - 12 });
  const isoLabel = 'ISOMETRIC VIEW';
  page.drawText(isoLabel, { x: m + isoBoxW / 2 - fontBold.widthOfTextAtSize(isoLabel, 7) / 2, y: curY - topRowH + 5, size: 7, font: fontBold, color: ACCENT_BLUE });

  const infoX = m + isoBoxW + 8;
  page.drawRectangle({ x: infoX, y: curY - topRowH, width: infoBoxW, height: topRowH, color: WHITE, borderColor: BORDER_GRAY, borderWidth: 0.5 });
  page.drawText('PART INFORMATION', { x: infoX + 12, y: curY - 16, size: 10, font: fontBold, color: ACCENT_BLUE });

  // The size of a checked pattern is exact, so it is printed to a hundredth.
  const size = (n: number): string => fixed(n, unfoldData?.flat_pattern?.contours ? 2 : 1);
  const flatW = unfoldData?.flat_pattern?.width_mm || dims.x;
  const flatHmm = unfoldData?.flat_pattern?.height_mm || depth;
  const thicknessMm = unfoldData?.thickness_mm || (partInfo.thickness ? parseFloat(partInfo.thickness) : noPattern ? 0 : height);
  const bendCount = unfoldData?.bends?.length || analysis.bendLines.length;

  const infoFields: Array<[string, string]> = [
    ['Part Name:', partInfo.name || 'Untitled'],
    ['Material:', partInfo.material || EM_DASH],
    ['Thickness:', thicknessMm > 0 ? `${fixed(thicknessMm)} mm` : partInfo.thickness ? `${partInfo.thickness} mm` : EM_DASH],
    ['Number of Bends:', bendCount > 0 ? String(bendCount) : noPattern ? EM_DASH : '0'],
    ['Flat Pattern:', noPattern ? 'none' : `${size(flatW)} ${TIMES} ${size(flatHmm)} mm`],
    ['Bounding Box:', bbox.x + bbox.y + bbox.z > 0 ? `${bbox.x.toFixed(1)} ${TIMES} ${bbox.y.toFixed(1)} ${TIMES} ${bbox.z.toFixed(1)} mm` : EM_DASH],
    ['Process:', partInfo.process || EM_DASH],
    ['Quantity:', partInfo.quantity ? String(partInfo.quantity) : EM_DASH],
  ];
  const infoY = curY - 30;
  const colMid = infoX + infoBoxW / 2;
  for (let i = 0; i < infoFields.length; i++) {
    const [label, value] = infoFields[i];
    const cx = i % 2 === 0 ? infoX + 12 : colMid + 6;
    const cy = infoY - Math.floor(i / 2) * 16;
    page.drawText(label, { x: cx, y: cy, size: 7, font, color: MEDIUM_GRAY });
    page.drawText(line(value), { x: cx + 70, y: cy, size: 7, font: fontBold, color: DARK_GRAY });
  }

  const extraY = infoY - Math.ceil(infoFields.length / 2) * 16;
  if (weight) {
    page.drawText('Est. Weight:', { x: infoX + 12, y: extraY, size: 7, font, color: MEDIUM_GRAY });
    page.drawText(weight, { x: infoX + 82, y: extraY, size: 7, font: fontBold, color: DARK_GRAY });
  }
  if (partInfo.surfaceTreatment && partInfo.surfaceTreatment !== 'none') {
    page.drawText('Finish:', { x: colMid + 6, y: extraY, size: 7, font, color: MEDIUM_GRAY });
    page.drawText(line(partInfo.surfaceTreatment), { x: colMid + 50, y: extraY, size: 7, font: fontBold, color: DARK_GRAY });
  }

  if (partInfo.needsBending) {
    const badgeW = 90;
    const badgeH = 18;
    page.drawRectangle({ x: pageW - m - badgeW - 8, y: curY - 22, width: badgeW, height: badgeH, color: rgb(1, 140 / 255, 0), borderColor: rgb(0.8, 0.4, 0), borderWidth: 0.3 });
    const badgeText = 'BENDING REQUIRED';
    page.drawText(badgeText, { x: pageW - m - badgeW - 8 + (badgeW - fontBold.widthOfTextAtSize(badgeText, 7)) / 2, y: curY - 17, size: 7, font: fontBold, color: WHITE });
  }

  // Sanity warnings, drawn inside the lower edge of the information box.
  const drawingWarnings: string[] = [];
  const modelThk = unfoldData?.thickness_mm || 0;
  const unfoldBends = unfoldData?.bends ?? [];
  if (unfoldData?.success && unfoldBends.length > 0) {
    const refThk = modelThk > 0 ? modelThk : thicknessMm;
    if (refThk > 0) {
      const minR = 0.5 * refThk;
      if (unfoldBends.some((b) => b.inner_radius_mm > 0 && b.inner_radius_mm < minR)) {
        drawingWarnings.push(`Inner radius below recommended minimum bend radius (0.5 ${TIMES} t = ${fixed(minR)} mm)`);
      }
    }
  }
  const declaredThk = partInfo.thickness ? parseFloat(partInfo.thickness) : 0;
  if (unfoldData?.warnings) {
    // The browser compared both thicknesses already.
    drawingWarnings.push(...unfoldData.warnings);
  } else if (declaredThk > 0 && modelThk > 0 && Math.abs(declaredThk - modelThk) / modelThk > 0.1) {
    drawingWarnings.push(`Declared thickness ${fixed(declaredThk)} mm vs. model thickness ${fixed(modelThk)} mm`);
  }
  if (drawingWarnings.length > 0) {
    const wrapped: string[] = [];
    for (const w of drawingWarnings) wrapped.push(...wrapText(fontBold, line(`! ${w}`), 6.5, infoBoxW - 24));
    // There is room for four lines under the part fields.
    if (wrapped.length > MAX_WARNING_LINES) wrapped.splice(MAX_WARNING_LINES - 1, wrapped.length, '! There are more remarks on the screen of the flat pattern.');
    let warnY = curY - topRowH + 8 + (wrapped.length - 1) * 9;
    for (const ln of wrapped) {
      page.drawText(ln, { x: infoX + 12, y: warnY, size: 6.5, font: fontBold, color: RED });
      warnY -= 9;
    }
  }
  curY -= topRowH + 6;

  // Flat pattern view
  const hasBendTable = unfoldBends.length > 0 || analysis.bendLines.length > 0;
  const bendTableRowCount = unfoldBends.length || analysis.bendLines.length;
  const bendTableH = hasBendTable ? Math.min(22 + bendTableRowCount * 14, 120) : 0;
  const titleBlockH = 46;
  const flatH = curY - m - titleBlockH - bendTableH - (hasBendTable ? 12 : 6);

  page.drawRectangle({ x: m, y: curY - flatH, width: contentW, height: flatH, color: WHITE, borderColor: BORDER_GRAY, borderWidth: 0.5 });
  const flatLabel = line(unfoldData?.success ? `FLAT PATTERN (${unfoldData.unfold_method || 'unfolded'})` : noPattern ? 'FOLDED PART FROM ABOVE, NO FLAT PATTERN' : 'FLAT PATTERN');
  page.drawText(flatLabel, { x: m + 12, y: curY - 14, size: 9, font: fontBold, color: ACCENT_BLUE });
  const contours = (unfoldData?.success && unfoldData.flat_pattern?.contours) || [];
  const marks = (unfoldData?.success && unfoldData.flat_pattern?.marks) || [];
  const legend = `Bend lines shown as red dashed lines${marks.length > 0 ? ', countersinks and recesses blue' : ''} ${EM_DASH} dimensions in mm`;
  page.drawText(previewNote ? line(previewNote) : legend, {
    x: m + 12 + fontBold.widthOfTextAtSize(flatLabel, 9) + 8,
    y: curY - 13,
    size: 6,
    font,
    color: MEDIUM_GRAY,
  });

  const flatImgW = contentW * 0.72;
  const flatContentH = flatH - 22;
  const flatPanelRect: Rect = { x: m + 4, y: curY - flatH + 4, w: flatImgW - 8, h: flatContentH };
  // The real unfolded outline (holes included) when the unfold succeeded; else the folded part's top projection.
  const outlineEdges = unfoldData?.success && (unfoldData.flat_pattern?.outline_edges?.length ?? 0) > 0 ? outlineEdgesToEdge2D(unfoldData.flat_pattern?.outline_edges ?? []) : [];
  // A pattern with true contours is measured by its blank.
  const blank: Edge2D[] = contours.length > 0 ? [{ x1: 0, y1: 0, x2: flatW, y2: flatHmm }] : [];
  const flatEdges = blank.length > 0 ? blank : outlineEdges.length > 0 ? outlineEdges : analysis.topView;
  const useOutline = blank.length > 0 || outlineEdges.length > 0;
  const flatBounds = edges2DBounds(flatEdges);

  // The steps from edge to bend to edge: along the width below the part, and on its left along the height for bends that
  // run along the blank. Positions on the edges are skipped (they repeat the overall size).
  const blankW = unfoldData?.flat_pattern?.width_mm || flatBounds.width;
  const across = useOutline ? chain(unfoldBends.map((b) => b.distance_from_left_edge_mm), blankW) : [];
  const level = useOutline ? chain(unfoldBends.map((b) => b.distance_from_bottom_edge_mm), flatHmm) : [];
  const widthOf = (step: { from: number; to: number }): number => font.widthOfTextAtSize(size(step.to - step.from), NUMBER);
  const levelRow = Math.max(0, ...level.map(widthOf)) + 6;
  // CAD-style margins inside the panel: dimension rows below, the height dimension right, bend labels above. A chain that
  // needs a further row takes it from the drawing, which may need more rows then, up to MAX_ROWS.
  const chains = (rowsBelow: number, rowsLeft: number): { rect: Rect; below: number[]; left: number[] } => {
    const [bottom, side] = [44 + (rowsBelow - 2) * 9, level.length > 0 ? 44 + (rowsLeft - 1) * levelRow : 4];
    const rect: Rect = { x: flatPanelRect.x + side, y: flatPanelRect.y + bottom, w: flatPanelRect.w - side - 30, h: flatPanelRect.h - bottom - 12 };
    const { scale } = fit(flatBounds, rect);
    const below = rowsOf(across.map((s) => ({ at: ((s.from + s.to) / 2) * scale, room: widthOf(s) + 4 })));
    const left = rowsOf(level.map((s) => ({ at: ((s.from + s.to) / 2) * scale, room: CAPITAL * NUMBER + 3 })));
    const need = [Math.max(rowsBelow, ...below.map((r) => r + 1)), Math.max(rowsLeft, ...left.map((r) => r + 1))];
    return need[0] > rowsBelow || need[1] > rowsLeft ? chains(need[0], need[1]) : { rect, below, left };
  };
  const { rect: flatRect, below, left: beside } = chains(2, 1);
  const labels: Label[] = [];
  if (blank.length > 0) {
    drawContours(page, marks, edges2DBounds(blank), flatRect, ACCENT_BLUE, 0.3);
    drawContours(page, contours, edges2DBounds(blank), flatRect, EDGE_COLOR, 0.6);
  } else {
    drawWireframe(page, flatEdges, flatRect, EDGE_COLOR, 0.5);
  }

  // Bend segments in the frame of flatEdges: the unfold frame as sent (+Y up, guarded); else the bend lines projected
  // exactly as the top view was (centred, a mesh (x, -z), a STEP file (x, y); a 2D drawing: (x, z), its own frame), so
  // they land on the part.
  const bendSegments: BendSegment[] = useOutline
    ? unfoldBends
        .filter((b) => b.bend_line_on_flat?.start && b.bend_line_on_flat?.end)
        .flatMap((b) => {
          const whole = { start: b.bend_line_on_flat?.start ?? [0, 0], end: b.bend_line_on_flat?.end ?? [0, 0] };
          const label = `B${b.index} ${rounded(b.angle_deg, 1)}${DEGREE} ${b.direction || ''}`.trim();
          // The label once, on the longest stretch of an interrupted line.
          const lines = b.bend_lines_on_flat ?? [whole];
          const long = lines.map(({ start: s, end: e }) => Math.hypot(e[0] - s[0], e[1] - s[1]));
          const first = long.indexOf(Math.max(...long));
          return lines.map(({ start: s, end: e }, i) => ({ x1: s[0], y1: s[1], x2: e[0], y2: e[1], label: i === first ? label : '', along: blank.length > 0 }));
        })
    : analysis.bendLines.map((bl, i) => {
        const label = `B${i + 1} (${bl.angle.toFixed(0)}${DEGREE})`;
        if (o.planar) return { x1: bl.start.x, y1: bl.start.z, x2: bl.end.x, y2: bl.end.z, label };
        const c = analysis.center;
        const y = (v: Vec3): number => (analysis.up === 'z' ? v.y - c.y : c.z - v.z);
        return { x1: bl.start.x - c.x, y1: y(bl.start), x2: bl.end.x - c.x, y2: y(bl.end), label };
      });
  const { scale: flatScale } = fit(flatBounds, flatRect);
  const cuts = [...contours, ...marks].flatMap((c) => {
    const p = pointsOf(c, 0.5 / flatScale);
    return p.map((a, i): Edge2D => ({ x1: a[0], y1: a[1], x2: p[(i + 1) % p.length][0], y2: p[(i + 1) % p.length][1] }));
  });
  drawBendLines(page, labels, fontBold, bendSegments, flatEdges, flatRect, useOutline, cuts);

  // Front view reference (right part of the panel).
  const refX = m + flatImgW + 4;
  const refW = contentW - flatImgW - 8;
  const refH = flatContentH * 0.55;
  page.drawRectangle({ x: refX, y: curY - 18 - refH, width: refW, height: refH, borderColor: rgb(0.85, 0.85, 0.85), borderWidth: 0.3 });
  drawWireframe(page, analysis.frontView, { x: refX, y: curY - 18 - refH + 10, w: refW, h: refH - 10 }, EDGE_COLOR, 0.35);
  const fvLabel = 'FRONT VIEW';
  page.drawText(fvLabel, { x: refX + refW / 2 - fontBold.widthOfTextAtSize(fvLabel, 6) / 2, y: curY - 18 - refH + 4, size: 6, font: fontBold, color: ACCENT_BLUE });

  // Specs below the front view. The surface area of the STEP text parser means nothing for a sheet-metal blank, so
  // it is left out once the unfold succeeded (STL and DXF keep it: real triangles).
  const specsY = curY - 22 - refH - 8;
  const specLines = [
    partInfo.tolerance && `Tolerance: ${partInfo.tolerance}`,
    partInfo.surfaceRoughness && `Surface Ra: ${partInfo.surfaceRoughness}`,
    weight && `Weight: ${weight}`,
    !noPattern && `Volume: ${analysis.volume >= 1000 ? `${(analysis.volume / 1000).toFixed(2)} cm\u00b3` : `${analysis.volume.toFixed(1)} mm\u00b3`}`,
    !unfoldData &&
      `Surface Area: ${analysis.surfaceArea >= 100 ? `${(analysis.surfaceArea / 100).toFixed(2)} cm\u00b2` : `${analysis.surfaceArea.toFixed(1)} mm\u00b2`}`,
    analysis.triangleCount > 0 && `Triangles: ${count(analysis.triangleCount)}`,
    !noPattern && `Detected bends: ${unfoldBends.length || analysis.bendLines.length}`,
    unfoldData?.unfold_method && `Unfold: ${unfoldData.unfold_method}`,
  ].filter((s): s is string => typeof s === 'string' && s !== '');
  for (let i = 0; i < specLines.length; i++) {
    page.drawText(line(specLines[i]), { x: refX + 8, y: specsY - i * 12, size: 6.5, font, color: rgb(0.23, 0.23, 0.23) });
  }

  // Dimensions on the flat pattern.
  if (flatEdges.length > 0) {
    const { ox, oy, drawW, drawH } = fit(flatBounds, flatRect);
    drawDimension(page, labels, fontBold, ox, oy - 2, ox + drawW, oy - 2, size(flatW), -14, true);
    drawDimension(page, labels, fontBold, ox + drawW + 2, oy, ox + drawW + 2, oy + drawH, size(flatHmm), 14, false);
    across.forEach(({ from, to }, i) => drawDimension(page, labels, font, ox + (from / blankW) * drawW, oy - 26, ox + (to / blankW) * drawW, oy - 26, size(to - from), -10 - below[i] * 9, true));
    level.forEach(({ from, to }, i) => drawDimension(page, labels, font, ox - 2, oy + (from / flatHmm) * drawH, ox - 2, oy + (to / flatHmm) * drawH, size(to - from), -30 - beside[i] * levelRow, false));
    drawLabels(page, labels);

    const thickVal = unfoldData?.thickness_mm || (noPattern ? 0 : height);
    if (thickVal > 0.1) {
      page.drawText(`t = ${fixed(thickVal)} mm`, { x: flatPanelRect.x + 8, y: flatPanelRect.y + 6, size: 6, font: fontBold, color: ACCENT_BLUE });
    }
  }
  curY -= flatH + 6;

  // Bend table
  const detailed = unfoldBends.length > 0;
  const rowsOfBends: string[][] = detailed
    ? unfoldBends.map(bendRow)
    : analysis.bendLines.map((bl, ri) => {
        const edgeLen = Math.sqrt((bl.end.x - bl.start.x) ** 2 + (bl.end.y - bl.start.y) ** 2 + (bl.end.z - bl.start.z) ** 2);
        return [`B${ri + 1}`, bl.angle.toFixed(1), edgeLen.toFixed(1)];
      });
  // Further sheets only for a pattern of the browser: the rows of a service or a mesh analysis are not checked.
  const extraSheets = contours.length > 0 && rowsOfBends.length > MAX_TABLE_ROWS ? Math.ceil(rowsOfBends.length / ROWS_PER_SHEET) : 0;
  if (hasBendTable) {
    // The table keeps to the height reserved above (at most MAX_TABLE_ROWS rows): further bends are summed up in
    // the last row, so the title block always stays on the page.
    const left = rowsOfBends.length - MAX_TABLE_ROWS + 1;
    const rows = left <= 1 ? rowsOfBends : [...rowsOfBends.slice(0, MAX_TABLE_ROWS - 1), extraSheets > 0 ? moreRow(left, rowsOfBends[0].length, 'all on sheet 2') : moreRow(left, rowsOfBends[0].length)];
    curY = drawBendTable(page, font, fontBold, 'BEND TABLE', rows, detailed, { x: m, top: curY, width: contentW }) - 6;
  }

  // Title block
  page.drawRectangle({ x: m, y: curY - titleBlockH, width: contentW, height: titleBlockH, color: DARK_BLUE });
  const dateStr = `${pad2(now.getUTCDate())}/${pad2(now.getUTCMonth() + 1)}/${now.getUTCFullYear()}`;
  const timeStr = `${pad2(now.getUTCHours())}:${pad2(now.getUTCMinutes())}`;

  page.drawText(line(`Part: ${partInfo.name || 'Untitled'}`), { x: m + 12, y: curY - 14, size: 7, font, color: WHITE });
  page.drawText(`Generated: ${dateStr} ${timeStr}`, { x: m + 12, y: curY - 26, size: 7, font, color: MUTED });

  const footerThickness = unfoldData?.thickness_mm ? fixed(unfoldData.thickness_mm) : partInfo.thickness || EM_DASH;
  const footerBends = unfoldBends.length || analysis.bendLines.length;
  const centerText1 = line(`Thickness: ${footerThickness} mm  |  Material: ${partInfo.material || EM_DASH}  |  Bends: ${footerBends || (noPattern ? EM_DASH : 0)}`);
  const footerFlatW = unfoldData?.flat_pattern?.width_mm || dims.x;
  const footerFlatH = unfoldData?.flat_pattern?.height_mm || depth;
  const centerText2 = `Flat size: ${noPattern ? 'none' : `${size(footerFlatW)} ${TIMES} ${size(footerFlatH)} mm`}  |  Weight: ${weight || EM_DASH}`;
  page.drawText(centerText1, { x: m + contentW / 2 - font.widthOfTextAtSize(centerText1, 7) / 2, y: curY - 14, size: 7, font, color: WHITE });
  page.drawText(centerText2, { x: m + contentW / 2 - font.widthOfTextAtSize(centerText2, 7) / 2, y: curY - 26, size: 7, font, color: MUTED });

  const companyName = 'MICRONS HUB DV E.E.';
  page.drawText(companyName, { x: pageW - m - 12 - fontBold.widthOfTextAtSize(companyName, 8), y: curY - 14, size: 8, font: fontBold, color: WHITE });
  const sheetInfo = line(`Scale: NTS  |  Sheet 1/${1 + extraSheets}  |  File: ${fileName}`);
  page.drawText(sheetInfo, { x: pageW - m - 12 - font.widthOfTextAtSize(sheetInfo, 7), y: curY - 26, size: 7, font, color: MUTED });

  // Without a pattern nobody knows whether there are bends.
  const allowances = unfoldData?.k_factor
    ? `The flat size holds the bend allowances for K-factor ${parseFloat(unfoldData.k_factor.toFixed(3))}. `
    : footerBends > 0 || noPattern ? 'Bend allowances must be calculated per material K-factor. ' : '';
  page.drawText(`NOTE: Verify all dimensions before production. ${allowances}All dimensions in mm.`, {
    x: m + 12,
    y: curY - 38,
    size: 6,
    font,
    color: MUTED,
  });

  for (let i = 0; i < extraSheets; i++) {
    const sheet = doc.addPage([PAGE_SIZE[0], PAGE_SIZE[1]]);
    const title = line(`ALL BENDS OF ${partInfo.name || fileName}, SHEET ${i + 2}/${1 + extraSheets}${previewNote ? ', PREVIEW ONLY, NOT FOR PRODUCTION' : ''}`);
    drawBendTable(sheet, font, fontBold, title, rowsOfBends.slice(i * ROWS_PER_SHEET, (i + 1) * ROWS_PER_SHEET), detailed, { x: m, top: pageH - m, width: contentW });
  }

  return doc.save();
}
