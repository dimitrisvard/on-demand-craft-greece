// Manufacturing drawing PDF ("bending shop drawing"): the A4 landscape pdf-lib layout of the
// generate-manufacturing-pdf edge function (supabase/functions/generate-manufacturing-pdf/pdf-builder.ts), ported to
// microns-ops for /functions/v1/generate-manufacturing-pdf (PHASE7_SPEC.md §4.11 row 10). The geometry comes from the
// inline parsers (src/cad/inline/*) and, for STEP, the unfold data of the CAD Container.
//
// Layout (unchanged from the edge function)
//   header bar - isometric view | part information - flat pattern with dimensions and bend lines, front view and
//   specs - bend table - title block
//
// Rules
//   - Same positions, sizes, colours and texts as the edge function, with two corrections: bend lines without unfold
//     data are projected exactly as the view they are drawn on (so they land on the part, also for a DXF drawing),
//     and the bend table shows at most MAX_TABLE_ROWS rows (the rest summed up in its last row), so a part with many
//     bends keeps the title block on the page.
//   - The text font is Liberation Sans (SIL OFL 1.1, embedded as a subset by pdf/fonts.ts), which has the advance
//     widths of Helvetica, so every computed position is the same as with the standard font, and Greek or Polish
//     part names render instead of failing the request.
//   - Every text is drawn through pdfSafe() on one line (control characters and line breaks become spaces).
//   - Deterministic: the "Generated" stamp and the document dates are the `now` passed in (UTC), the subset font
//     names are fixed and numbers are formatted with a fixed locale, so the same input gives the same bytes.

import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib';
import { embedFonts, pdfSafe } from '../pdf/fonts';
import type { Edge2D, MeshAnalysis, UnfoldData } from './inline/mesh-analyzer';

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
 * +Y-up frame (as pdf-lib), so Y is not negated (unlike the folded top and isometric projections).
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

function drawDashedLine(page: PDFPage, x1: number, y1: number, x2: number, y2: number, dashLen: number, gapLen: number, color: RGB = RED, thickness = 0.5): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const totalLen = Math.sqrt(dx * dx + dy * dy);
  if (totalLen < 0.1) return;
  const ux = dx / totalLen;
  const uy = dy / totalLen;
  let pos = 0;
  while (pos < totalLen) {
    const end = Math.min(pos + dashLen, totalLen);
    page.drawLine({ start: { x: x1 + ux * pos, y: y1 + uy * pos }, end: { x: x1 + ux * end, y: y1 + uy * end }, thickness, color });
    pos = end + gapLen;
  }
}

function drawDimension(page: PDFPage, font: PDFFont, x1: number, y1: number, x2: number, y2: number, label: string, offset: number, horizontal: boolean): void {
  const arrowSize = 3;
  if (horizontal) {
    const lineY = y1 + offset;
    page.drawLine({ start: { x: x1, y: y1 }, end: { x: x1, y: lineY }, thickness: 0.2, color: RED });
    page.drawLine({ start: { x: x2, y: y1 }, end: { x: x2, y: lineY }, thickness: 0.2, color: RED });
    page.drawLine({ start: { x: x1, y: lineY }, end: { x: x2, y: lineY }, thickness: 0.35, color: RED });
    page.drawLine({ start: { x: x1, y: lineY }, end: { x: x1 + arrowSize, y: lineY + 1.2 }, thickness: 0.3, color: RED });
    page.drawLine({ start: { x: x1, y: lineY }, end: { x: x1 + arrowSize, y: lineY - 1.2 }, thickness: 0.3, color: RED });
    page.drawLine({ start: { x: x2, y: lineY }, end: { x: x2 - arrowSize, y: lineY + 1.2 }, thickness: 0.3, color: RED });
    page.drawLine({ start: { x: x2, y: lineY }, end: { x: x2 - arrowSize, y: lineY - 1.2 }, thickness: 0.3, color: RED });
    const textW = font.widthOfTextAtSize(label, 7);
    page.drawText(label, { x: (x1 + x2) / 2 - textW / 2, y: lineY + 2, size: 7, font, color: RED });
  } else {
    const lineX = x1 + offset;
    page.drawLine({ start: { x: x1, y: y1 }, end: { x: lineX, y: y1 }, thickness: 0.2, color: RED });
    page.drawLine({ start: { x: x1, y: y2 }, end: { x: lineX, y: y2 }, thickness: 0.2, color: RED });
    page.drawLine({ start: { x: lineX, y: y1 }, end: { x: lineX, y: y2 }, thickness: 0.35, color: RED });
    page.drawLine({ start: { x: lineX, y: y1 }, end: { x: lineX + 1.2, y: y1 + arrowSize }, thickness: 0.3, color: RED });
    page.drawLine({ start: { x: lineX, y: y1 }, end: { x: lineX - 1.2, y: y1 + arrowSize }, thickness: 0.3, color: RED });
    page.drawLine({ start: { x: lineX, y: y2 }, end: { x: lineX + 1.2, y: y2 - arrowSize }, thickness: 0.3, color: RED });
    page.drawLine({ start: { x: lineX, y: y2 }, end: { x: lineX - 1.2, y: y2 - arrowSize }, thickness: 0.3, color: RED });
    page.drawText(label, { x: lineX + 3, y: (y1 + y2) / 2 - 3, size: 7, font, color: RED });
  }
}

/** A bend line in the same 2D frame as its reference edges. */
interface BendSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
}

/**
 * Bend lines over the flat view, scaled with the fit of drawWireframe so they land on their outline. With the guard
 * on (unfold frame), a segment with an end outside the outline's box plus a 5 % margin is left off the drawing (it
 * stays in the bend table).
 */
function drawBendLines(page: PDFPage, font: PDFFont, segments: readonly BendSegment[], refEdges: readonly Edge2D[], rect: Rect, guardOutOfBounds = false): void {
  if (segments.length === 0 || refEdges.length === 0) return;
  const bounds = edges2DBounds(refEdges);
  if (bounds.width === 0 && bounds.height === 0) return;
  const { scale, ox, oy } = fit(bounds, rect);
  const margin = Math.max(bounds.width, bounds.height) * 0.05 + 1e-3;
  const inBounds = (x: number, y: number) => x >= bounds.minX - margin && x <= bounds.maxX + margin && y >= bounds.minY - margin && y <= bounds.maxY + margin;
  for (const seg of segments) {
    if (guardOutOfBounds && (!inBounds(seg.x1, seg.y1) || !inBounds(seg.x2, seg.y2))) continue;
    const x1 = ox + (seg.x1 - bounds.minX) * scale;
    const y1 = oy + (seg.y1 - bounds.minY) * scale;
    const x2 = ox + (seg.x2 - bounds.minX) * scale;
    const y2 = oy + (seg.y2 - bounds.minY) * scale;
    drawDashedLine(page, x1, y1, x2, y2, 4, 2.5, RED, 0.6);
    page.drawText(line(seg.label), { x: Math.min(x1, x2) - 2, y: Math.max(y1, y2) + 4, size: 5.5, font, color: RED });
  }
}

/** Most rows of the bend table: with more, the title block would sit lower than it does under a short table. */
const MAX_TABLE_ROWS = 7;

/** The last table row when bends are left out: '...' and '+<n> more'. */
function moreRow(n: number, columns: number): string[] {
  return ['...', `+${n} more`, ...Array.from({ length: columns - 2 }, () => '')];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// ----- Main builder -----

/** The manufacturing drawing of one part as PDF bytes (one A4 landscape page). */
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
  // Folded 3D bounding box: the unfold service's value when present, else the mesh/STEP box (STL and DXF).
  const bbox = unfoldData?.bounding_box_mm ?? { x: dims.x, y: dims.y, z: dims.z };
  const weight = estimateWeight(analysis.volume, partInfo.material);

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
  drawWireframe(page, analysis.isoView, { x: m, y: curY - topRowH, w: isoBoxW, h: topRowH - 16 });
  const isoLabel = 'ISOMETRIC VIEW';
  page.drawText(isoLabel, { x: m + isoBoxW / 2 - fontBold.widthOfTextAtSize(isoLabel, 7) / 2, y: curY - topRowH + 5, size: 7, font: fontBold, color: ACCENT_BLUE });

  const infoX = m + isoBoxW + 8;
  page.drawRectangle({ x: infoX, y: curY - topRowH, width: infoBoxW, height: topRowH, color: WHITE, borderColor: BORDER_GRAY, borderWidth: 0.5 });
  page.drawText('PART INFORMATION', { x: infoX + 12, y: curY - 16, size: 10, font: fontBold, color: ACCENT_BLUE });

  const flatW = unfoldData?.flat_pattern?.width_mm || dims.x;
  const flatHmm = unfoldData?.flat_pattern?.height_mm || dims.z;
  const thicknessMm = unfoldData?.thickness_mm || (partInfo.thickness ? parseFloat(partInfo.thickness) : dims.y);
  const bendCount = unfoldData?.bends?.length || analysis.bendLines.length;

  const infoFields: Array<[string, string]> = [
    ['Part Name:', partInfo.name || 'Untitled'],
    ['Material:', partInfo.material || EM_DASH],
    ['Thickness:', thicknessMm > 0 ? `${thicknessMm.toFixed(2)} mm` : partInfo.thickness ? `${partInfo.thickness} mm` : EM_DASH],
    ['Number of Bends:', bendCount > 0 ? String(bendCount) : '0'],
    ['Flat Pattern:', `${flatW.toFixed(1)} ${TIMES} ${flatHmm.toFixed(1)} mm`],
    ['Bounding Box:', `${bbox.x.toFixed(1)} ${TIMES} ${bbox.y.toFixed(1)} ${TIMES} ${bbox.z.toFixed(1)} mm`],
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
        drawingWarnings.push(`Inner radius below recommended minimum bend radius (0.5 ${TIMES} t = ${minR.toFixed(2)} mm)`);
      }
    }
  }
  const declaredThk = partInfo.thickness ? parseFloat(partInfo.thickness) : 0;
  if (declaredThk > 0 && modelThk > 0 && Math.abs(declaredThk - modelThk) / modelThk > 0.1) {
    drawingWarnings.push(`Declared thickness ${declaredThk.toFixed(2)} mm vs. model thickness ${modelThk.toFixed(2)} mm`);
  }
  if (drawingWarnings.length > 0) {
    const wrapped: string[] = [];
    for (const w of drawingWarnings) wrapped.push(...wrapText(fontBold, `! ${w}`, 6.5, infoBoxW - 24));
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
  const flatLabel = line(unfoldData?.success ? `FLAT PATTERN (${unfoldData.unfold_method || 'unfolded'})` : 'FLAT PATTERN');
  page.drawText(flatLabel, { x: m + 12, y: curY - 14, size: 9, font: fontBold, color: ACCENT_BLUE });
  page.drawText(previewNote ? line(previewNote) : `Bend lines shown as red dashed lines ${EM_DASH} dimensions in mm`, {
    x: m + 12 + fontBold.widthOfTextAtSize(flatLabel, 9) + 8,
    y: curY - 13,
    size: 6,
    font,
    color: MEDIUM_GRAY,
  });

  const flatImgW = contentW * 0.72;
  const flatContentH = flatH - 22;
  const flatPanelRect: Rect = { x: m + 4, y: curY - flatH + 4, w: flatImgW - 8, h: flatContentH };
  // CAD-style margins inside the panel: dimension rows below, the height dimension right, bend labels above.
  const flatRect: Rect = { x: flatPanelRect.x + 4, y: flatPanelRect.y + 44, w: flatPanelRect.w - 4 - 30, h: flatPanelRect.h - 44 - 12 };
  // The real unfolded outline (holes included) when the unfold succeeded; else the folded part's top projection.
  const outlineEdges = unfoldData?.success && (unfoldData.flat_pattern?.outline_edges?.length ?? 0) > 0 ? outlineEdgesToEdge2D(unfoldData.flat_pattern?.outline_edges ?? []) : [];
  const flatEdges = outlineEdges.length > 0 ? outlineEdges : analysis.topView;
  drawWireframe(page, flatEdges, flatRect, EDGE_COLOR, 0.5);

  // Bend segments in the frame of flatEdges: the unfold frame as sent (+Y up, guarded); else the bend lines projected
  // exactly as the top view was (a mesh: centred, (x, -z); a 2D drawing: (x, z), its own frame), so they land on the
  // part.
  const useOutline = outlineEdges.length > 0;
  const bendSegments: BendSegment[] = useOutline
    ? unfoldBends
        .filter((b) => b.bend_line_on_flat?.start && b.bend_line_on_flat?.end)
        .map((b) => {
          const s = b.bend_line_on_flat?.start ?? [0, 0];
          const e = b.bend_line_on_flat?.end ?? [0, 0];
          return { x1: s[0], y1: s[1], x2: e[0], y2: e[1], label: `B${b.index} ${b.angle_deg.toFixed(0)}${DEGREE} ${b.direction || ''}`.trim() };
        })
    : analysis.bendLines.map((bl, i) => {
        const label = `B${i + 1} (${bl.angle.toFixed(0)}${DEGREE})`;
        if (o.planar) return { x1: bl.start.x, y1: bl.start.z, x2: bl.end.x, y2: bl.end.z, label };
        const c = analysis.center;
        return { x1: bl.start.x - c.x, y1: -(bl.start.z - c.z), x2: bl.end.x - c.x, y2: -(bl.end.z - c.z), label };
      });
  drawBendLines(page, fontBold, bendSegments, flatEdges, flatRect, useOutline);

  // Front view reference (right part of the panel).
  const refX = m + flatImgW + 4;
  const refW = contentW - flatImgW - 8;
  const refH = flatContentH * 0.55;
  page.drawRectangle({ x: refX, y: curY - 18 - refH, width: refW, height: refH, borderColor: rgb(0.85, 0.85, 0.85), borderWidth: 0.3 });
  drawWireframe(page, analysis.frontView, { x: refX, y: curY - 18 - refH, w: refW, h: refH - 14 }, EDGE_COLOR, 0.35);
  const fvLabel = 'FRONT VIEW';
  page.drawText(fvLabel, { x: refX + refW / 2 - fontBold.widthOfTextAtSize(fvLabel, 6) / 2, y: curY - 18 - refH + 4, size: 6, font: fontBold, color: ACCENT_BLUE });

  // Specs below the front view. The surface area of the STEP text parser means nothing for a sheet-metal blank, so
  // it is left out once the unfold succeeded (STL and DXF keep it: real triangles).
  const specsY = curY - 22 - refH - 8;
  const specLines = [
    partInfo.tolerance && `Tolerance: ${partInfo.tolerance}`,
    partInfo.surfaceRoughness && `Surface Ra: ${partInfo.surfaceRoughness}`,
    weight && `Weight: ${weight}`,
    `Volume: ${analysis.volume >= 1000 ? `${(analysis.volume / 1000).toFixed(2)} cm\u00b3` : `${analysis.volume.toFixed(1)} mm\u00b3`}`,
    !unfoldData?.success &&
      `Surface Area: ${analysis.surfaceArea >= 100 ? `${(analysis.surfaceArea / 100).toFixed(2)} cm\u00b2` : `${analysis.surfaceArea.toFixed(1)} mm\u00b2`}`,
    analysis.triangleCount > 0 && `Triangles: ${count(analysis.triangleCount)}`,
    `Feature edges: ${count(analysis.featureEdges.length)}`,
    `Detected bends: ${unfoldBends.length || analysis.bendLines.length}`,
    unfoldData?.unfold_method && `Unfold: ${unfoldData.unfold_method}`,
  ].filter((s): s is string => typeof s === 'string' && s !== '');
  for (let i = 0; i < specLines.length; i++) {
    page.drawText(line(specLines[i]), { x: refX + 8, y: specsY - i * 12, size: 6.5, font, color: rgb(0.23, 0.23, 0.23) });
  }

  // Dimensions on the flat pattern.
  if (flatEdges.length > 0) {
    const bounds = edges2DBounds(flatEdges);
    const { ox, oy, drawW, drawH } = fit(bounds, flatRect);
    const flatWidthLabel = unfoldData?.flat_pattern?.width_mm ? unfoldData.flat_pattern.width_mm.toFixed(1) : dims.x.toFixed(1);
    const flatHeightLabel = unfoldData?.flat_pattern?.height_mm ? unfoldData.flat_pattern.height_mm.toFixed(1) : dims.z.toFixed(1);
    drawDimension(page, fontBold, ox, oy - 2, ox + drawW, oy - 2, flatWidthLabel, -14, true);
    drawDimension(page, fontBold, ox + drawW + 2, oy, ox + drawW + 2, oy + drawH, flatHeightLabel, 14, false);

    // Edge-to-bend dimension chain 0 -> B1 -> ... -> width from each bend's distance from the left edge (already
    // clamped to the blank); positions on the blank edges are skipped (they repeat the overall width).
    if (useOutline && unfoldBends.length > 0) {
      const blankW = unfoldData?.flat_pattern?.width_mm || bounds.width;
      if (blankW > 0) {
        const interior = unfoldBends
          .map((b) => b.distance_from_left_edge_mm)
          .filter((d) => d > 0.5 && d < blankW - 0.5)
          .sort((a, b) => a - b);
        if (interior.length > 0) {
          const positions = [0, ...interior, blankW];
          const dimChainY = oy - 26;
          for (let pi = 0; pi < positions.length - 1; pi++) {
            const valueMm = positions[pi + 1] - positions[pi];
            if (valueMm < 0.5) continue;
            const x1Draw = ox + (positions[pi] / blankW) * drawW;
            const x2Draw = ox + (positions[pi + 1] / blankW) * drawW;
            drawDimension(page, font, x1Draw, dimChainY, x2Draw, dimChainY, valueMm.toFixed(1), -10, true);
          }
        }
      }
    }

    const thickVal = unfoldData?.thickness_mm || dims.y;
    if (thickVal > 0.1) {
      page.drawText(`t = ${thickVal.toFixed(1)} mm`, { x: flatPanelRect.x + 8, y: flatPanelRect.y + 6, size: 6, font: fontBold, color: ACCENT_BLUE });
    }
  }
  curY -= flatH + 6;

  // Bend table
  if (hasBendTable) {
    const rowH = 14;
    const tableHeaderH = 16;
    const tableTopY = curY;
    const tableW = contentW;
    page.drawText('BEND TABLE', { x: m + 12, y: curY - 12, size: 9, font: fontBold, color: ACCENT_BLUE });
    curY -= 18;

    const detailed = unfoldBends.length > 0;
    const cols = detailed
      ? ['#', `Angle (${DEGREE})`, 'Inner R (mm)', 'Direction', 'Length (mm)', 'K-Factor', 'BA (mm)', 'BD (mm)']
      : ['#', `Angle (${DEGREE})`, 'Length (mm)'];
    const colWidths = (detailed ? [0.05, 0.12, 0.13, 0.1, 0.13, 0.12, 0.17, 0.18] : [0.1, 0.45, 0.45]).map((w) => w * tableW);

    page.drawRectangle({ x: m, y: curY - tableHeaderH, width: tableW, height: tableHeaderH, color: DARK_BLUE });
    let colX = m;
    for (let i = 0; i < cols.length; i++) {
      const textW = fontBold.widthOfTextAtSize(cols[i], 6.5);
      page.drawText(cols[i], { x: colX + colWidths[i] / 2 - textW / 2, y: curY - tableHeaderH + 5, size: 6.5, font: fontBold, color: WHITE });
      colX += colWidths[i];
    }
    curY -= tableHeaderH;

    const allRows: string[][] = detailed
      ? unfoldBends.map((bend) => [
          String(bend.index),
          bend.angle_deg.toFixed(1),
          bend.inner_radius_mm.toFixed(2),
          line(bend.direction),
          bend.length_mm.toFixed(1),
          bend.k_factor.toFixed(2),
          bend.bend_allowance_mm.toFixed(2),
          bend.bend_deduction_mm.toFixed(2),
        ])
      : analysis.bendLines.map((bl, ri) => {
          const edgeLen = Math.sqrt((bl.end.x - bl.start.x) ** 2 + (bl.end.y - bl.start.y) ** 2 + (bl.end.z - bl.start.z) ** 2);
          return [`B${ri + 1}`, bl.angle.toFixed(1), edgeLen.toFixed(1)];
        });
    // The table keeps to the height reserved above (at most MAX_TABLE_ROWS rows): further bends are summed up in
    // the last row, so the title block always stays on the page.
    const rows = allRows.length <= MAX_TABLE_ROWS ? allRows : [...allRows.slice(0, MAX_TABLE_ROWS - 1), moreRow(allRows.length - MAX_TABLE_ROWS + 1, cols.length)];
    for (let ri = 0; ri < rows.length; ri++) {
      if (ri % 2 === 1) page.drawRectangle({ x: m, y: curY - rowH, width: tableW, height: rowH, color: LIGHT_GRAY });
      colX = m;
      for (let ci = 0; ci < rows[ri].length; ci++) {
        const value = rows[ri][ci];
        const textW = font.widthOfTextAtSize(value, 6.5);
        page.drawText(value, { x: colX + colWidths[ci] / 2 - textW / 2, y: curY - rowH + 4, size: 6.5, font, color: DARK_GRAY });
        colX += colWidths[ci];
      }
      curY -= rowH;
    }

    page.drawRectangle({ x: m, y: curY, width: tableW, height: tableTopY - curY - 18, borderColor: BORDER_GRAY, borderWidth: 0.5 });
    curY -= 6;
  }

  // Title block
  page.drawRectangle({ x: m, y: curY - titleBlockH, width: contentW, height: titleBlockH, color: DARK_BLUE });
  const dateStr = `${pad2(now.getUTCDate())}/${pad2(now.getUTCMonth() + 1)}/${now.getUTCFullYear()}`;
  const timeStr = `${pad2(now.getUTCHours())}:${pad2(now.getUTCMinutes())}`;

  page.drawText(line(`Part: ${partInfo.name || 'Untitled'}`), { x: m + 12, y: curY - 14, size: 7, font, color: WHITE });
  page.drawText(`Generated: ${dateStr} ${timeStr}`, { x: m + 12, y: curY - 26, size: 7, font, color: MUTED });
  page.drawText('Server-side PDF (vector wireframe)', { x: m + 12, y: curY - 38, size: 6, font, color: rgb(0.5, 0.5, 0.6) });

  const footerThickness = unfoldData?.thickness_mm ? unfoldData.thickness_mm.toFixed(2) : partInfo.thickness || EM_DASH;
  const footerBends = unfoldBends.length || analysis.bendLines.length;
  const centerText1 = line(`Thickness: ${footerThickness} mm  |  Material: ${partInfo.material || EM_DASH}  |  Bends: ${footerBends}`);
  const footerFlatW = unfoldData?.flat_pattern?.width_mm || dims.x;
  const footerFlatH = unfoldData?.flat_pattern?.height_mm || dims.z;
  const centerText2 = `Flat size: ${footerFlatW.toFixed(1)} ${TIMES} ${footerFlatH.toFixed(1)} mm  |  Weight: ${weight || EM_DASH}`;
  page.drawText(centerText1, { x: m + contentW / 2 - font.widthOfTextAtSize(centerText1, 7) / 2, y: curY - 14, size: 7, font, color: WHITE });
  page.drawText(centerText2, { x: m + contentW / 2 - font.widthOfTextAtSize(centerText2, 7) / 2, y: curY - 26, size: 7, font, color: MUTED });

  const companyName = 'MICRONS HUB DV E.E.';
  page.drawText(companyName, { x: pageW - m - 12 - fontBold.widthOfTextAtSize(companyName, 8), y: curY - 14, size: 8, font: fontBold, color: WHITE });
  const sheetInfo = line(`Scale: NTS  |  Sheet 1/1  |  File: ${fileName}`);
  page.drawText(sheetInfo, { x: pageW - m - 12 - font.widthOfTextAtSize(sheetInfo, 7), y: curY - 26, size: 7, font, color: MUTED });

  page.drawText('NOTE: Verify all dimensions before production. Bend allowances must be calculated per material K-factor. All dimensions in mm.', {
    x: m + 12,
    y: curY - titleBlockH + 4,
    size: 5,
    font,
    color: rgb(0.5, 0.5, 0.6),
  });

  return doc.save();
}
