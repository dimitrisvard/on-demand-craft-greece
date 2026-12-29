// Manufacturing drawing PDF (src/cad/pdf-builder.ts, PHASE7_SPEC.md §4.11 row 10): one A4 landscape page with the
// edge function's layout; any part text renders (Greek, control characters); deterministic for a given clock.

import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { analyzeMesh, type MeshAnalysis, type UnfoldData } from '../../../src/cad/inline/mesh-analyzer';
import type { Triangle } from '../../../src/cad/inline/stl-parser';
import { buildManufacturingPDF, estimateWeight, outlineEdgesToEdge2D, PAGE_SIZE } from '../../../src/cad/pdf-builder';

const NOW = new Date('2026-12-07T10:30:00Z');

/** A closed box mesh of w x h x d mm. */
function box(w: number, h: number, d: number): Triangle[] {
  const v = (x: number, y: number, z: number) => ({ x, y, z });
  const p = [v(0, 0, 0), v(w, 0, 0), v(w, h, 0), v(0, h, 0), v(0, 0, d), v(w, 0, d), v(w, h, d), v(0, h, d)];
  const faces = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
  ];
  return faces.map(([a, b, c]) => ({ normal: v(0, 0, 0), v0: p[a], v1: p[b], v2: p[c] }));
}

function mesh(): MeshAnalysis {
  return analyzeMesh(box(120, 2, 80));
}

const UNFOLD: UnfoldData = {
  success: true,
  part_name: 'bracket',
  thickness_mm: 2,
  flat_pattern: {
    width_mm: 180,
    height_mm: 120,
    area_mm2: 21000,
    outline_edges: [
      { start: [0, 0], end: [180, 0] },
      { start: [180, 0], end: [180, 120] },
      { start: [180, 120], end: [0, 120] },
      { start: [0, 120], end: [0, 0] },
    ],
  },
  bends: [
    { index: 1, angle_deg: 90, inner_radius_mm: 0.5, direction: 'UP', length_mm: 120, k_factor: 0.44, bend_allowance_mm: 4.5, bend_deduction_mm: 3.2, bend_line_on_flat: { start: [60, 0], end: [60, 120] }, distance_from_left_edge_mm: 60 },
    { index: 2, angle_deg: 45, inner_radius_mm: 2, direction: 'DOWN', length_mm: 120, k_factor: 0.44, bend_allowance_mm: 2.1, bend_deduction_mm: 1.0, bend_line_on_flat: { start: [5000, 0], end: [5000, 120] }, distance_from_left_edge_mm: 120 },
  ],
  linear_dimensions: [],
  unfold_method: 'occ_direct',
  bounding_box_mm: { x: 60, y: 120, z: 62 },
};

async function load(bytes: Uint8Array) {
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
  return PDFDocument.load(bytes);
}

describe('buildManufacturingPDF', () => {
  it('draws one A4 landscape page for mesh data', async () => {
    const doc = await load(await buildManufacturingPDF(mesh(), { name: 'Plate', material: 'Stainless 304', quantity: 10, needsBending: true, tolerance: 'ISO 2768-m' }, 'plate.stl', null, { now: NOW }));
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect(width).toBeCloseTo(PAGE_SIZE[0], 1);
    expect(height).toBeCloseTo(PAGE_SIZE[1], 1);
    expect(doc.getCreationDate()?.toISOString()).toBe(NOW.toISOString());
  });

  it('draws the unfold outline, the guarded bend lines, the warnings and the detailed bend table', async () => {
    const bytes = await buildManufacturingPDF(mesh(), { name: 'Bracket', material: 'Steel', thickness: '3' }, 'bracket.step', UNFOLD, { now: NOW });
    const doc = await load(bytes);
    expect(doc.getPageCount()).toBe(1);
  });

  it('renders any part text: Greek, Polish, control characters and very long names never fail the drawing', async () => {
    const name = '\u0392\u03ac\u03c3\u03b7 \u03c3\u03c4\u03ae\u03c1\u03b9\u03be\u03b7\u03c2 \u017c\u00f3\u0142w\n\t\u0000' + 'x'.repeat(400);
    const doc = await load(await buildManufacturingPDF(mesh(), { name, material: '\u0391\u03bb\u03bf\u03c5\u03bc\u03af\u03bd\u03b9\u03bf', process: 'laser\r\ncut', surfaceTreatment: 'anodised' }, `${name}.stl`, null, { now: NOW }));
    expect(doc.getPageCount()).toBe(1);
  });

  it('is deterministic for the same input and clock', async () => {
    const a = await buildManufacturingPDF(mesh(), { name: 'Same' }, 'same.stl', UNFOLD, { now: NOW });
    const b = await buildManufacturingPDF(mesh(), { name: 'Same' }, 'same.stl', UNFOLD, { now: NOW });
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('copes with an empty analysis (no edges, no bends)', async () => {
    const empty = analyzeMesh([]);
    const doc = await load(await buildManufacturingPDF(empty, { name: '' }, 'empty.dxf', null, { now: NOW }));
    expect(doc.getPageCount()).toBe(1);
  });
});

describe('helpers', () => {
  it('estimateWeight uses the first density key the material contains', () => {
    expect(estimateWeight(1_000_000, 'Aluminium 6061')).toBe('2.70 kg');
    expect(estimateWeight(1000, 'ABS')).toBe('1.0 g');
    expect(estimateWeight(1000, 'Unobtainium')).toBeNull();
    expect(estimateWeight(1000, 'Plastic for 3D printing')).toBeNull();
    expect(estimateWeight(1000)).toBeNull();
  });

  it('outlineEdgesToEdge2D keeps the flat frame and drops malformed edges', () => {
    expect(outlineEdgesToEdge2D([{ start: [0, 1], end: [2, 3] }, { start: [1], end: [2, 2] }])).toEqual([{ x1: 0, y1: 1, x2: 2, y2: 3 }]);
  });
});
