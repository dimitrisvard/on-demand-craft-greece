// /functions/v1/extract-flat-pattern and /functions/v1/generate-manufacturing-pdf (PHASE7_SPEC.md §4.11 rows 6 and
// 10): staff or partner only; inputs only from CAD_INPUT_HOSTS (redirects re-checked); inline caps; STL and DXF
// analysed inline; STEP unfolded through the CAD compat path; a drawing PDF with the live `analysis` keys.

import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { OpsCall } from '../../../../shared/src/http/rpc';
import {
  analyzeStlForFlatPattern,
  extractFlatPattern,
  generateManufacturingPdf,
  handleExtractFlatPattern,
  handleGenerateManufacturingPdf,
  normaliseUnfold,
  partInfoOf,
  type CadFnDeps,
  type CompatCall,
  UNCHECKED_PATTERN,
} from '../../../src/data-plane/functions/cad';
import { parseSTL } from '../../../src/cad/inline/stl-parser';
import { RecordingLogger, assertNoSecretsLogged } from '../../helpers/recorders';
import { ANON, customerCaller, harness, partnerCaller, post, SITE, staffCaller, type Caller, type Harness } from './helpers-8b';

const fixture = (name: string) => readFileSync(new URL(`../../fixtures/cad/${name}`, import.meta.url));
const FILES = 'https://files.example.test';
const SIGNED = '?X-Amz-Signature=sig-value-not-logged';

let h: Harness;
let logger: RecordingLogger;
let restore: () => void;
let downloads: string[];

/** Serves the fixtures under FILES; '/redirect-*' answer 302. */
const fetchFiles = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input));
  downloads.push(url.toString());
  expect(init?.redirect).toBe('manual');
  if (url.pathname === '/redirect-out') return new Response(null, { status: 302, headers: { location: 'https://elsewhere.example.test/cube.stl' } });
  if (url.pathname === '/redirect-in') return new Response(null, { status: 302, headers: { location: `${FILES}/cad/cube-10x20x30.stl` } });
  if (url.pathname === '/big.stl') return new Response(new Uint8Array(800 * 1024), { headers: { 'content-length': String(800 * 1024) } });
  if (url.pathname === '/big-chunked.stl') {
    const chunk = new Uint8Array(256 * 1024);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent >= 4) c.close();
        else {
          sent += 1;
          c.enqueue(chunk);
        }
      },
    });
    return new Response(stream);
  }
  if (url.pathname.startsWith('/cad/')) {
    try {
      return new Response(fixture(url.pathname.slice(5)));
    } catch {
      return new Response('missing', { status: 404 });
    }
  }
  return new Response('missing', { status: 404 });
}) as typeof fetch;

/** A compat path fake: records the calls, answers `answer`. */
function compat(answer: () => Response): { calls: Array<{ body: Record<string, unknown>; call: OpsCall }>; fn: CompatCall } {
  const calls: Array<{ body: Record<string, unknown>; call: OpsCall }> = [];
  return {
    calls,
    fn: async (request, _env, call) => {
      calls.push({ body: (await request.json()) as Record<string, unknown>, call });
      return answer();
    },
  };
}

const UNFOLD_ANSWER = {
  status: 'completed',
  source: 'cadquery',
  file_name: 'bracket.step',
  part_name: 'bracket',
  thickness_mm: 2,
  unfold_method: 'occ_direct',
  flat_pattern: {
    dimensions: { width: 180, height: 120, thickness: 2 },
    area_mm2: 21287.86,
    bends: [
      { id: 'B1', index: 1, angle: 90, angle_deg: 90, radius: 2, inner_radius_mm: 2, direction: 'UP', length: 120, length_mm: 120, k_factor: 0.44, bend_allowance_mm: 4.5, bend_deduction_mm: 3.2, bend_line_on_flat: { start: [60, 0], end: [60, 120] }, distance_from_left_edge_mm: 60 },
      { id: 'B2', index: 2, angle_deg: 90, inner_radius_mm: 0.5, direction: 'DOWN', length_mm: 120, k_factor: 0.44, bend_allowance_mm: 4.5, bend_deduction_mm: 3.2, bend_line_on_flat: { start: [999, 0], end: [999, 120] }, distance_from_left_edge_mm: 999 },
    ],
    bend_count: 2,
    outline_edges: [
      { start: [0, 0], end: [180, 0] },
      { start: [180, 0], end: [180, 120] },
      { start: [180, 120], end: [0, 120] },
      { start: [0, 120], end: [0, 0] },
    ],
  },
  analysis: { dimensions: { x: 60, y: 120, z: 62 } },
  dxf_base64: 'AAAA',
  validation: { ok: true, problems: [] as string[] },
};

beforeEach(() => {
  h = harness({ env: { CAD_INPUT_HOSTS: 'files.example.test, www.micronshub.eu' } });
  downloads = [];
  logger = new RecordingLogger();
  restore = logger.start();
});

afterEach(() => {
  restore();
  assertNoSecretsLogged(logger.lines, ['sig-value-not-logged', 'files.example.test/cad']);
  h.db.close();
});

function pdf(body: unknown, caller: Caller = staffCaller(), deps: CadFnDeps = {}) {
  return handleGenerateManufacturingPdf(post('generate-manufacturing-pdf', body), h.fc(caller), { fetch: fetchFiles, ...deps });
}

function flat(body: unknown, caller: Caller = staffCaller(), deps: CadFnDeps = {}) {
  return handleExtractFlatPattern(post('extract-flat-pattern', body), h.fc(caller), { fetch: fetchFiles, ...deps });
}

const ANALYSIS_KEYS = ['dimensions', 'volume_mm3', 'surface_area_mm2', 'triangle_count', 'feature_edge_count', 'bend_count', 'bends', 'unfold_status', 'unfold_method'];

async function pdfBytes(res: Response): Promise<{ bytes: Uint8Array; body: Record<string, unknown> }> {
  const body = (await res.json()) as Record<string, unknown>;
  const bytes = Uint8Array.from(atob(String(body.pdf_base64)), (c) => c.charCodeAt(0));
  return { bytes, body };
}

/** The drawing operators of a PDF (its texts are glyph numbers of an embedded font, so they are not searched). */
function drawing(bytes: Uint8Array): string {
  const raw = Buffer.from(bytes);
  let out = '';
  for (let at = raw.indexOf('\nstream\n'); at >= 0; at = raw.indexOf('\nstream\n', at + 8)) {
    try {
      out += Buffer.from(inflateSync(raw.subarray(at + 8, raw.indexOf('endstream', at)))).toString('latin1');
    } catch {
      // not a compressed stream
    }
  }
  return out;
}

describe('generate-manufacturing-pdf', () => {
  it('STL sample: a one-page A4 landscape PDF with the live analysis keys', async () => {
    const res = await pdf({ file_url: `${FILES}/cad/cube-10x20x30.stl${SIGNED}`, file_name: 'cube-10x20x30.stl', part_info: { name: 'Cube 10', material: 'Aluminium 6061', quantity: 4, needsBending: false } });
    expect(res.status).toBe(200);
    const { bytes, body } = await pdfBytes(res);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect(body.content_type).toBe('application/pdf');
    expect(body.file_name).toBe('Cube_10_Bending_Drawing.pdf');
    const analysis = body.analysis as Record<string, unknown>;
    expect(Object.keys(analysis).sort()).toEqual([...ANALYSIS_KEYS].sort());
    expect(analysis.dimensions).toEqual({ x: 10, y: 20, z: 30 });
    expect(analysis.volume_mm3).toBeCloseTo(6000, 3);
    expect(analysis.triangle_count).toBe(12);
    expect(analysis.unfold_status).toBe('basic');
    expect(analysis.unfold_method).toBe('none');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const { width, height } = doc.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([842, 595]);
  });

  it('DXF sample: the 2D drawing with its bend line', async () => {
    const res = await pdf({ file_url: `${FILES}/cad/plate-holes.dxf`, file_name: 'plate-holes.dxf' });
    expect(res.status).toBe(200);
    const { bytes, body } = await pdfBytes(res);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect(body.file_name).toBe('plate-holes_Bending_Drawing.pdf');
    const analysis = body.analysis as Record<string, unknown>;
    expect(Object.keys(analysis).sort()).toEqual([...ANALYSIS_KEYS].sort());
    expect(analysis.bend_count).toBe(1);
    expect((analysis.dimensions as { x: number }).x).toBeCloseTo(200, 1);
  });

  it('the same input and clock give the same bytes', async () => {
    const a = await pdfBytes(await pdf({ file_url: `${FILES}/cad/plate-holes.dxf`, file_name: 'plate-holes.dxf' }));
    const b = await pdfBytes(await pdf({ file_url: `${FILES}/cad/plate-holes.dxf`, file_name: 'plate-holes.dxf' }));
    expect(a.body.pdf_base64).toBe(b.body.pdf_base64);
  });

  it('STEP with the unfold service answering: enhanced drawing from the service data, material and thickness sent', async () => {
    const c = compat(() => Response.json(UNFOLD_ANSWER));
    const res = await pdf({ file_url: `${FILES}/cad/block-cnc.step`, file_name: 'block-cnc.step', part_info: { name: 'Bracket', material: 'Steel', thickness: '2' } }, staffCaller(), { compat: c.fn });
    expect(res.status).toBe(200);
    expect(c.calls).toHaveLength(1);
    expect(c.calls[0].body).toEqual({ file_url: `${FILES}/cad/block-cnc.step`, file_name: 'block-cnc.step', part_info: { material: 'Steel', thickness: 2 } });
    expect(c.calls[0].call).toMatchObject({ v: 1, endpoint: 'cad-compat', functionUrl: '/api/cad/flat-pattern', principal: { class: 'MACHINE', machine: 'cad-compat' } });
    const { bytes, body } = await pdfBytes(res);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const analysis = body.analysis as Record<string, unknown>;
    expect(analysis.unfold_status).toBe('enhanced');
    expect(analysis.unfold_method).toBe('occ_direct');
    expect(analysis.bend_count).toBe(2);
    expect(analysis.dimensions).toEqual({ x: 60, y: 120, z: 62 });
    expect(analysis.volume_mm3).toBeCloseTo(21287.86 * 2, 2);
  });

  it('STEP without the unfold service: the basic drawing with the reason', async () => {
    const res = await pdf({ file_url: `${FILES}/cad/block-cnc.step`, file_name: 'block-cnc.step' });
    expect(res.status).toBe(200);
    const analysis = ((await res.json()) as { analysis: Record<string, unknown> }).analysis;
    expect(analysis.unfold_status).toBe('basic');
    expect(analysis.unfold_method).toBe('unavailable');
    expect(analysis.unfold_debug).toBe('unfold service not configured');
  });

  it('a type outside STL, STEP and DXF answers 422 with the supported formats; a part that does not parse 422', async () => {
    const res = await pdf({ file_url: `${FILES}/cad/x.obj`, file_name: 'part.obj' });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'Unsupported file type: part.obj. Supported formats: STL, STEP/STP, DXF', supported_formats: ['STL', 'STEP', 'STP', 'DXF'] });
    expect(downloads).toHaveLength(0);
  });

  it('inputs above the inline cap answer 413 (declared or streamed); a missing file 502', async () => {
    const declared = await pdf({ file_url: `${FILES}/big.stl`, file_name: 'big.stl' });
    expect(declared.status).toBe(413);
    expect(await declared.json()).toEqual({ error: 'File too large (0.8 MB). Maximum: 0.75 MB.' });
    const streamed = await pdf({ file_url: `${FILES}/big-chunked.stl`, file_name: 'big.stl' });
    expect(streamed.status).toBe(413);
    expect(await streamed.json()).toEqual({ error: 'File too large. Maximum: 0.75 MB.' });
    const missing = await pdf({ file_url: `${FILES}/cad/none.stl`, file_name: 'none.stl' });
    expect(missing.status).toBe(502);
    expect(await missing.json()).toEqual({ error: 'Failed to download file: HTTP 404' });
  });
});

describe('extract-flat-pattern', () => {
  it('STL: the edge function mesh analysis', async () => {
    const res = await flat({ file_url: `${FILES}/cad/cube-10x20x30.stl`, file_name: 'cube-10x20x30.stl', order_id: 'o-1', rfq_id: 'r-1' });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, any>;
    expect(body).toMatchObject({ status: 'completed', source: 'mesh_analysis', file_name: 'cube-10x20x30.stl', order_id: 'o-1', rfq_id: 'r-1' });
    expect(body.flat_pattern.dimensions).toEqual({ width: 10, height: 30, thickness: 20 });
    expect(body.flat_pattern.bend_count).toBe(body.flat_pattern.bends.length);
    expect(body.flat_pattern.bends[0]).toEqual({ id: 'B1', angle: 90, length: expect.any(Number) });
    expect(Object.keys(body.analysis).sort()).toEqual(['dimensions', 'surface_area_mm2', 'triangle_count', 'volume_mm3']);
    expect(body.analysis.triangle_count).toBe(12);
    expect(body.analysis.surface_area_mm2).toBeCloseTo(2200, 6);
  });

  it('STEP: the unfold answer spread over the request fields', async () => {
    const c = compat(() => Response.json(UNFOLD_ANSWER));
    const res = await flat({ file_url: `${FILES}/cad/bracket-sheet.step`, file_name: 'bracket.step', order_id: 'o-2' }, partnerCaller(), { compat: c.fn });
    expect(res.status).toBe(200);
    expect(c.calls[0].body).toEqual({ file_url: `${FILES}/cad/bracket-sheet.step`, file_name: 'bracket.step' });
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ status: 'completed', source: 'cadquery', file_name: 'bracket.step', order_id: 'o-2', unfold_method: 'occ_direct', dxf_base64: 'AAAA' });
    expect(downloads).toHaveLength(0);
  });

  it('STEP: material goes to the service; a model thinner than the entry is named', async () => {
    const c = compat(() => Response.json(UNFOLD_ANSWER));
    const res = await flat({ file_url: `${FILES}/cad/bracket-sheet.step`, file_name: 'bracket.step', part_info: { material: 'Aluminium 5754', thickness: '3' } }, staffCaller(), { compat: c.fn });
    expect(c.calls[0].body.part_info).toEqual({ material: 'Aluminium 5754', thickness: 0 });
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.warnings).toEqual(['The model is 2 mm thick, but 3 mm was entered.']);
    expect(body.dxf_base64).toBe('AAAA');
  });

  it('STEP: no DXF for a pattern that failed the check, nor for one that was never checked', async () => {
    const step = { file_url: `${FILES}/cad/bracket-sheet.step`, file_name: 'bracket.step' };
    const failed = { ...UNFOLD_ANSWER, validation: { ok: false, problems: ['The outer contour crosses itself.'] } };
    const { validation: _none, ...unchecked } = UNFOLD_ANSWER;
    for (const [answer, reason] of [[failed, 'The outer contour crosses itself.'], [unchecked, UNCHECKED_PATTERN]] as const) {
      const body = (await (await flat(step, staffCaller(), { compat: compat(() => Response.json(answer)).fn })).json()) as Record<string, unknown>;
      expect(body.status).toBe('completed');
      expect(body).not.toHaveProperty('dxf_base64');
      expect(body.validation).toEqual({ ok: false, problems: [reason] });
    }
  });

  it('STEP: the PDF of an unchecked pattern is stamped as a preview', async () => {
    const step = { file_url: `${FILES}/cad/block-cnc.step`, file_name: 'block-cnc.step' };
    const { validation: _none, ...unchecked } = UNFOLD_ANSWER;
    const drawn = async (answer: unknown) => drawing((await pdfBytes(await pdf(step, staffCaller(), { compat: compat(() => Response.json(answer)).fn }))).bytes);
    const stamp = /0\.75 0\.22 0\.17 rg/; // the red box behind PREVIEW ONLY, NOT FOR PRODUCTION
    expect(await drawn(unchecked)).toMatch(stamp);
    const checked = await drawn(UNFOLD_ANSWER);
    expect(checked).toContain(' rg');
    expect(checked).not.toMatch(stamp);
  });

  it('STEP: an unavailable unfold answers 422 unavailable with the reason (also through the real compat path)', async () => {
    const c = compat(() => Response.json({ detail: 'CAD busy' }, { status: 503 }));
    const busy = await flat({ file_url: `${FILES}/cad/bracket-sheet.step`, file_name: 'bracket.stp', rfq_id: 'r-9' }, staffCaller(), { compat: c.fn });
    expect(busy.status).toBe(422);
    expect(await busy.json()).toEqual({ status: 'unavailable', error: 'Unfold service returned HTTP 503', detail: 'CAD busy', file_name: 'bracket.stp', rfq_id: 'r-9' });

    const real = await extractFlatPattern(post('extract-flat-pattern', { file_url: `${FILES}/cad/bracket-sheet.step`, file_name: 'bracket.step' }), '', h.fc(staffCaller()));
    expect(real.status).toBe(422);
    expect(await real.json()).toMatchObject({ status: 'unavailable', error: 'Unfold service returned HTTP 502', detail: 'CAD unavailable' });
  });

  it('other types answer 422 as the edge function did', async () => {
    const res = await flat({ file_url: `${FILES}/cad/plate-holes.dxf`, file_name: 'plate-holes.dxf' });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: 'Unsupported file type. Supported: STL, STEP/STP', file_name: 'plate-holes.dxf' });
  });
});

describe('both functions', () => {
  const handlers = [
    ['generate-manufacturing-pdf', generateManufacturingPdf],
    ['extract-flat-pattern', extractFlatPattern],
  ] as const;

  it('staff or partner only: 401 without a session, 403 for a customer; POST only', async () => {
    for (const [name, handler] of handlers) {
      const body = { file_url: `${FILES}/cad/cube-10x20x30.stl`, file_name: 'cube.stl' };
      const anon = await handler(post(name, body), '', h.fc(ANON));
      expect(anon.status).toBe(401);
      expect(await anon.json()).toEqual({ error: 'Authentication required' });
      const customer = await handler(post(name, body), '', h.fc(customerCaller()));
      expect(customer.status).toBe(403);
      expect(await customer.json()).toEqual({ error: 'Staff or partner access required' });
      const get = await handler(new Request(`${SITE}/functions/v1/${name}`), '', h.fc(staffCaller()));
      expect(get.status).toBe(405);
    }
    expect(downloads).toHaveLength(0);
    expect((await pdf({ file_url: `${FILES}/cad/cube-10x20x30.stl`, file_name: 'cube.stl' }, partnerCaller())).status).toBe(200);
  });

  it('file_url must be an https URL of CAD_INPUT_HOSTS without credentials; redirects are re-checked', async () => {
    for (const fileUrl of ['https://evil.example.test/cube.stl', 'http://files.example.test/cad/cube-10x20x30.stl', 'https://user:pw@files.example.test/cad/cube-10x20x30.stl', 'file:///etc/passwd', 'not a url']) {
      const res = await pdf({ file_url: fileUrl, file_name: 'cube.stl' });
      expect(res.status, fileUrl).toBe(400);
      expect(await res.json()).toEqual({ error: 'file_url host not allowed' });
    }
    expect(downloads).toHaveLength(0);
    const out = await pdf({ file_url: `${FILES}/redirect-out`, file_name: 'cube.stl' });
    expect(out.status).toBe(400);
    expect(downloads).toEqual([`${FILES}/redirect-out`]);
    const inside = await pdf({ file_url: `${FILES}/redirect-in`, file_name: 'cube-10x20x30.stl' });
    expect(inside.status).toBe(200);
  });

  it('validates the body: required fields, a plain file name, JSON', async () => {
    const missing = await pdf({ file_url: `${FILES}/cad/cube-10x20x30.stl` });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: 'file_url and file_name are required' });
    const traversal = await flat({ file_url: `${FILES}/cad/cube-10x20x30.stl`, file_name: '../cube.stl' });
    expect(traversal.status).toBe(400);
    expect(await traversal.json()).toEqual({ error: 'Invalid file_name' });
    const notJson = await handleGenerateManufacturingPdf(post('generate-manufacturing-pdf', '[1,2'), h.fc(staffCaller()), { fetch: fetchFiles });
    expect(notJson.status).toBe(400);
  });
});

describe('helpers', () => {
  it('normaliseUnfold keeps the edge function defaults and clamps bend distances into the blank', () => {
    const u = normaliseUnfold(UNFOLD_ANSWER, 'bracket.step');
    expect(u).toMatchObject({ success: true, part_name: 'bracket', thickness_mm: 2, unfold_method: 'occ_direct', bounding_box_mm: { x: 60, y: 120, z: 62 } });
    expect(u?.flat_pattern).toMatchObject({ width_mm: 180, height_mm: 120, area_mm2: 21287.86 });
    expect(u?.bends?.[1]).toMatchObject({ index: 2, direction: 'DOWN', distance_from_left_edge_mm: 180 });
    expect(normaliseUnfold({ status: 'x' }, 'a.step')).toBeNull();
    expect(normaliseUnfold({ flat_pattern: { bends: [{}] } }, 'a.step')?.bends?.[0]).toMatchObject({ index: 1, angle_deg: 90, direction: 'UP', k_factor: 0.44 });
  });

  it('partInfoOf keeps the typed fields only', () => {
    expect(partInfoOf({ name: 'P', thickness: 2, quantity: '3', needsBending: 'yes', material: { x: 1 } }, 'f.stl')).toEqual({ name: 'P', thickness: '2' });
    expect(partInfoOf(null, 'part.step')).toEqual({ name: 'part' });
  });

  it('analyzeStlForFlatPattern finds the 12 box edges of the cube', () => {
    const b = fixture('cube-10x20x30.stl');
    const r = analyzeStlForFlatPattern(parseSTL(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer).triangles);
    expect(r.bends).toHaveLength(12);
    expect(r.volume).toBeCloseTo(6000, 6);
  });
});
