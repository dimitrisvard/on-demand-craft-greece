// CAD functions of the function router (PHASE7_SPEC.md §4.11 rows 6 and 10): extract-flat-pattern and
// generate-manufacturing-pdf, with the request and answer JSON of the edge functions they replace
// (supabase/functions/extract-flat-pattern, supabase/functions/generate-manufacturing-pdf).
//
// Steps (both functions)
//   1 Method   POST only (405 {"error":"Method not allowed"}).
//   2 Caller   staff or partner (roleGate 'STAFF_OR_PARTNER'): 401 {"error":"Authentication required"}, 403
//              {"error":"Staff or partner access required"}.
//   3 Body     a JSON object of at most MAX_BODY_BYTES (for the PDF, which may carry a flat pattern, MAX_PDF_BODY_BYTES;
//              413 / 400 {"error":"Invalid JSON body"}); file_url and
//              file_name required (400, the edge functions' text); file_name a plain file name (400 {"error":
//              "Invalid file_name"}); file_url an https: URL without credentials whose host is in CAD_INPUT_HOSTS (400
//              {"error":"file_url host not allowed"}).
//   4 Input    inline work downloads the file with fetch(redirect 'manual'); a redirect is followed only to another
//              allowed https: URL, at most MAX_INPUT_REDIRECTS times (any other redirect answers 400 {"error":
//              "file_url host not allowed"}); the input caps of the inline backend apply (INLINE_CAPS: STEP 5 MB, DXF 3 MB, STL 0.75 MB;
//              413 above them, checked on the declared length and again while reading).
//   5 Parse    the copied parsers (src/cad/inline/*) run one at a time per isolate (withInlineLock) with their
//              console output off (quietly).
//   6 STEP     the dashboard unfolds in the browser and sends the result with the request for the PDF (flat_pattern,
//              cad/flat-pattern.ts); the container is then not asked. Without it
//              unfolding goes through the CAD compat path of Phase 5 (handleCadCompat: CadRouter lease with priority
//              'interactive', the CAD Container's /flat-pattern, input fetched through the container's input proxy
//              under the same CAD_INPUT_HOSTS rule). The function router has already checked the caller, so the
//              compat path is called in-process with its machine principal; nothing else can reach it this way.
//              The CAD Container is the only STEP unfold route: the unfold service of CAD_UNFOLD_URL serves a
//              different API (multipart /api/v1/unfold, flat DXF) and is stopped once the Container is confirmed
//              (D7-16). Without a configured Container, extract-flat-pattern answers 422 'unavailable' and the PDF is
//              the 'basic' drawing with unfold_debug set.
//
//   7 Check    a flat pattern is offered for cutting only when the service has checked it (answer field
//              validation.ok, sheet-metal-service/core/flat_check.py). Otherwise the DXF is withheld and the drawing is
//              marked as a preview; an image from before the check sends no validation and counts as unchecked
//              (reviewUnfold; QA report of 28 Dec 2026, P1-1). A pattern of the browser is checked here once more.
//
// extract-flat-pattern {file_url, file_name, order_id?, rfq_id?, part_info? {material, thickness}}
//   STEP -> 200 {status: 'completed', source: 'sheet-metal-service', file_name, order_id, rfq_id, ...service answer,
//           validation {ok, problems}, warnings}
//           or 422 {status: 'unavailable', error, detail, file_name, order_id, rfq_id}
//   STL  -> 200 {status: 'completed', source: 'mesh_analysis', file_name, order_id, rfq_id, flat_pattern, analysis}
//           (the edge function's mesh analysis: bends are edges between faces at 15-160 degrees longer than 5 % of the
//           largest dimension)
//   other -> 422 {error: 'Unsupported file type. Supported: STL, STEP/STP', file_name}
//
// generate-manufacturing-pdf {file_url, file_name, part_info?, flat_pattern?, folded_box?}
//   -> 200 {pdf_base64, content_type: 'application/pdf', file_name: '<name>_Bending_Drawing.pdf', analysis: {...}}
//   STL: mesh analysis; DXF: 2D entities; STEP: text geometry plus the flat pattern of the browser or the unfold data of
//   the container when it answers (analysis.unfold_status 'enhanced'), else 'basic' with unfold_debug.
//   flat_pattern (STEP only): the result of the unfolding in the browser, a pattern or a refusal; 400 {"error":"Invalid
//   flat_pattern"} when it has not the exact shape. folded_box: [x, y, z] of the bent part in mm. With a flat pattern a
//   STEP file above the cap, or one the text parser cannot read, only costs the two views of the folded part.
//   Every failure is a non-2xx answer; the page shows its text.
//
// Rules
//   - Unexpected failures answer 503 {"error":"Temporarily unavailable"} (never 500).
//   - Log lines carry the function, the CAD kind, sizes and statuses only: never a URL (signed URLs carry
//     signatures), a file name or a request body.

import { jsonResponse } from '../../../../shared/src/http/json';
import { formatLogLine } from '../../../../shared/src/http/log';
import type { OpsCall } from '../../../../shared/src/http/rpc';
import { withInlineLock } from '../../cad/backends/inline';
import { dxfToMeshAnalysis, parseDXF } from '../../cad/inline/dxf-parser';
import { analyzeMesh, type BendDetail, type MeshAnalysis, type UnfoldData } from '../../cad/inline/mesh-analyzer';
import { parseSTEP } from '../../cad/inline/step-parser';
import { parseSTL, type Triangle, type Vec3 } from '../../cad/inline/stl-parser';
import { readFlatPattern, readFoldedBox, unfoldOf } from '../../cad/flat-pattern';
import { buildManufacturingPDF, type PartInfo } from '../../cad/pdf-builder';
import { quietly } from '../../cad/quiet';
import { INLINE_CAPS, MB } from '../../cad/types';
import { isAllowedInputUrl, MAX_INPUT_REDIRECTS } from '../../cad-container/input-proxy';
import { COMPAT_ENDPOINT, COMPAT_MACHINE, COMPAT_PATH, handleCadCompat, isPlainFileName, missingCompatConfig } from '../../routes/cad-compat';
import { bytesToBase64 } from '../../pdf/trim';
import { LOG_PREFIX, type OpsEnv } from '../../env';
import { roleGate } from './auth-gate';
import type { FnContext } from './registry';

/** Largest request body (the JSON carries a URL, a name, ids and part fields). */
export const MAX_BODY_BYTES = 64 * 1024;
/** Same for generate-manufacturing-pdf: a flat pattern with 5000 holes has about 700 KB. */
export const MAX_PDF_BODY_BYTES = 1024 * 1024;
/** Upper bound of one input download, redirects included. */
export const INPUT_DOWNLOAD_TIMEOUT_MS = 60_000;

const ROLE_BODIES = Object.freeze({
  unauthenticated: { error: 'Authentication required' },
  forbidden: { error: 'Staff or partner access required' },
});

/** Answer texts shared by both functions. */
export const CAD_FN_ERRORS = Object.freeze({
  method: 'Method not allowed',
  invalidJson: 'Invalid JSON body',
  tooLarge: 'Request body too large',
  required: 'file_url and file_name are required',
  invalidFileName: 'Invalid file_name',
  hostNotAllowed: 'file_url host not allowed',
  invalidPattern: 'Invalid flat_pattern',
  unavailable: 'Temporarily unavailable',
});

type InlineKind = 'stl' | 'step' | 'dxf';

/** The CAD compat call (default handleCadCompat of routes/cad-compat.ts). */
export type CompatCall = (request: Request, env: OpsEnv, call: OpsCall) => Promise<Response>;

export interface CadFnDeps {
  /** fetch of the input download (default the global fetch). */
  fetch?: typeof fetch;
  /** STEP unfolding through the CAD compat path. */
  compat?: CompatCall;
}

const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

function json(status: number, body: unknown): Response {
  return jsonResponse(status, body);
}

function log(event: string, fields: Record<string, string | number | boolean | undefined>): void {
  console.log(formatLogLine(LOG_PREFIX, event, fields));
}

// ----- Request reading -----

/** Reads at most max bytes of a body; null when it is longer. */
async function readCapped(body: ReadableStream<Uint8Array> | null, declared: string | null, max: number): Promise<Uint8Array | null> {
  const length = Number(declared ?? '');
  if (declared !== null && Number.isFinite(length) && length > max) {
    await body?.cancel().catch(() => undefined);
    return null;
  }
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return all;
}

type Checked = { ok: true; body: Record<string, unknown>; fileUrl: string; fileName: string } | { ok: false; response: Response };

/** Steps 1-3 of the header. */
async function checkRequest(request: Request, fc: FnContext, maxBytes = MAX_BODY_BYTES): Promise<Checked> {
  if (request.method !== 'POST') return { ok: false, response: json(405, { error: CAD_FN_ERRORS.method }) };
  const refused = roleGate(fc, 'STAFF_OR_PARTNER', ROLE_BODIES);
  if (refused) return { ok: false, response: refused };
  const bytes = await readCapped(request.body, request.headers.get('content-length'), maxBytes);
  if (bytes === null) return { ok: false, response: json(413, { error: CAD_FN_ERRORS.tooLarge }) };
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { ok: false, response: json(400, { error: CAD_FN_ERRORS.invalidJson }) };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ok: false, response: json(400, { error: CAD_FN_ERRORS.invalidJson }) };
  const body = parsed as Record<string, unknown>;
  const { file_url: fileUrl, file_name: fileName } = body;
  if (typeof fileUrl !== 'string' || fileUrl === '' || typeof fileName !== 'string' || fileName === '') {
    return { ok: false, response: json(400, { error: CAD_FN_ERRORS.required }) };
  }
  if (!isPlainFileName(fileName)) return { ok: false, response: json(400, { error: CAD_FN_ERRORS.invalidFileName }) };
  if (!allowedUrl(fileUrl, fc.env.CAD_INPUT_HOSTS)) return { ok: false, response: json(400, { error: CAD_FN_ERRORS.hostNotAllowed }) };
  return { ok: true, body, fileUrl, fileName };
}

function allowedUrl(raw: string, hosts: string | undefined): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return isAllowedInputUrl(url, hosts);
}

/** CAD kind by extension (the edge functions' rule). */
export function inputKind(fileName: string): InlineKind | null {
  if (/\.stl$/i.test(fileName)) return 'stl';
  if (/\.(step|stp)$/i.test(fileName)) return 'step';
  if (/\.dxf$/i.test(fileName)) return 'dxf';
  return null;
}

// ----- Input download (step 4) -----

export type Download =
  | { ok: true; bytes: ArrayBuffer }
  | { ok: false; reason: 'status'; status: number }
  | { ok: false; reason: 'too_large'; declared: number | null }
  | { ok: false; reason: 'not_allowed' }
  | { ok: false; reason: 'network' };

/** Downloads an allowed input URL within `max` bytes; redirects are re-checked against CAD_INPUT_HOSTS. */
export async function downloadInput(rawUrl: string, hosts: string | undefined, max: number, fetchImpl: typeof fetch): Promise<Download> {
  let target: URL;
  try {
    target = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'not_allowed' };
  }
  if (!isAllowedInputUrl(target, hosts)) return { ok: false, reason: 'not_allowed' };
  const signal = AbortSignal.timeout(INPUT_DOWNLOAD_TIMEOUT_MS);
  for (let hop = 0; ; hop++) {
    let response: Response;
    try {
      response = await fetchImpl(target.toString(), { method: 'GET', redirect: 'manual', signal });
    } catch {
      return { ok: false, reason: 'network' };
    }
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => undefined);
      if (!location || hop >= MAX_INPUT_REDIRECTS) return { ok: false, reason: 'not_allowed' };
      let next: URL;
      try {
        next = new URL(location, target);
      } catch {
        return { ok: false, reason: 'not_allowed' };
      }
      if (!isAllowedInputUrl(next, hosts)) return { ok: false, reason: 'not_allowed' };
      target = next;
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: false, reason: 'status', status: response.status };
    }
    const declaredText = response.headers.get('content-length');
    const declared = declaredText !== null && /^\d+$/.test(declaredText) ? Number(declaredText) : null;
    let bytes: Uint8Array | null;
    try {
      bytes = await readCapped(response.body, declaredText, max);
    } catch {
      return { ok: false, reason: 'network' };
    }
    if (bytes === null) return { ok: false, reason: 'too_large', declared };
    return { ok: true, bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
  }
}

// ----- STEP unfolding through the compat path (step 6) -----

type Unfolded = { ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string; detail?: string };

/** One /flat-pattern call through the CAD compat path; the answer body when it is a 2xx JSON object. */
async function unfoldStep(fc: FnContext, deps: CadFnDeps, body: Record<string, unknown>): Promise<Unfolded> {
  const call: OpsCall = {
    v: 1,
    requestId: fc.uuid(),
    endpoint: COMPAT_ENDPOINT,
    action: 'flat-pattern',
    functionUrl: COMPAT_PATH,
    principal: { class: 'MACHINE', machine: COMPAT_MACHINE },
  };
  const request = new Request(`https://ops.internal${COMPAT_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const compat = deps.compat ?? ((req: Request, env: OpsEnv, c: OpsCall) => handleCadCompat(req, env, c));
  const answer = await compat(request, fc.env, call);
  const text = await answer.text();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  if (answer.status >= 200 && answer.status < 300 && typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
    return { ok: true, data: parsed as Record<string, unknown> };
  }
  const detail =
    typeof parsed === 'object' && parsed !== null && typeof (parsed as { detail?: unknown }).detail === 'string'
      ? ((parsed as { detail: string }).detail as string)
      : text.slice(0, 500);
  return { ok: false, status: answer.status, error: `Unfold service returned HTTP ${answer.status}`, detail: detail || undefined };
}

// ----- Is the pattern fit to cut? (step 7) -----

export const UNCHECKED_PATTERN = 'The installed version of the unfold service does not check its patterns, and it can draw them wrong.';

/** The verdict of the service on its own pattern, plus a warning when the model is not as thick as the entry. */
export function reviewUnfold(data: Record<string, unknown>, enteredThickness?: number): { ok: boolean; problems: string[]; warnings: string[] } {
  const v = data.validation as { ok?: unknown; problems?: unknown } | undefined;
  const checked = typeof v === 'object' && v !== null && typeof v.ok === 'boolean';
  const problems = checked ? (Array.isArray(v.problems) ? v.problems.filter((p): p is string => typeof p === 'string') : []) : [UNCHECKED_PATTERN];
  const warnings = (Array.isArray(data.warnings) ? data.warnings : []).filter((w): w is string => typeof w === 'string');
  const measured = num(data.thickness_mm);
  if (enteredThickness && measured > 0 && Math.abs(measured - enteredThickness) > Math.max(0.05, enteredThickness * 0.03)) {
    const text = `The model is ${parseFloat(measured.toFixed(2))} mm thick, but ${enteredThickness} mm was entered.`;
    if (!warnings.some((w) => w.startsWith('The model is '))) warnings.unshift(text);
  }
  return { ok: checked && v.ok === true, problems, warnings };
}

// ----- STL flat pattern (the edge function's mesh analysis) -----

interface StlBend {
  angle: number;
  length: number;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function len(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}
function normalize(v: Vec3): Vec3 {
  const l = len(v);
  return l < 1e-10 ? { x: 0, y: 0, z: 0 } : { x: v.x / l, y: v.y / l, z: v.z / l };
}

const HASH_PREC = 1e4;
function hashV(v: Vec3): string {
  return `${Math.round(v.x * HASH_PREC)},${Math.round(v.y * HASH_PREC)},${Math.round(v.z * HASH_PREC)}`;
}
function edgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Bounding box, volume, surface area and bend edges of a triangle mesh (extract-flat-pattern's analysis). */
export function analyzeStlForFlatPattern(triangles: readonly Triangle[]): { dimensions: Vec3; volume: number; surfaceArea: number; bends: StlBend[] } {
  const mn: Vec3 = { x: Infinity, y: Infinity, z: Infinity };
  const mx: Vec3 = { x: -Infinity, y: -Infinity, z: -Infinity };
  let volume = 0;
  let surfaceArea = 0;
  for (const t of triangles) {
    for (const v of [t.v0, t.v1, t.v2]) {
      mn.x = Math.min(mn.x, v.x);
      mn.y = Math.min(mn.y, v.y);
      mn.z = Math.min(mn.z, v.z);
      mx.x = Math.max(mx.x, v.x);
      mx.y = Math.max(mx.y, v.y);
      mx.z = Math.max(mx.z, v.z);
    }
    const { v0, v1, v2 } = t;
    volume += (v0.x * (v1.y * v2.z - v1.z * v2.y) + v0.y * (v1.z * v2.x - v1.x * v2.z) + v0.z * (v1.x * v2.y - v1.y * v2.x)) / 6.0;
    surfaceArea += len(cross(sub(v1, v0), sub(v2, v0))) * 0.5;
  }
  const edgeMap = new Map<string, number[]>();
  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i];
    const hs = [t.v0, t.v1, t.v2].map(hashV);
    for (let j = 0; j < 3; j++) {
      const k = edgeKey(hs[j], hs[(j + 1) % 3]);
      const arr = edgeMap.get(k);
      if (arr) arr.push(i);
      else edgeMap.set(k, [i]);
    }
  }
  const bends: StlBend[] = [];
  const maxDim = Math.max(mx.x - mn.x, mx.y - mn.y, mx.z - mn.z);
  for (const [key, tris] of edgeMap) {
    if (tris.length !== 2) continue;
    const t0 = triangles[tris[0]];
    const t1 = triangles[tris[1]];
    const n0 = normalize(cross(sub(t0.v1, t0.v0), sub(t0.v2, t0.v0)));
    const n1 = normalize(cross(sub(t1.v1, t1.v0), sub(t1.v2, t1.v0)));
    const angle = (Math.acos(Math.max(-1, Math.min(1, dot(n0, n1)))) * 180) / Math.PI;
    if (angle >= 15 && angle <= 160) {
      const [h1, h2] = key.split('|');
      const [x1, y1, z1] = h1.split(',').map(Number);
      const [x2, y2, z2] = h2.split(',').map(Number);
      const start: Vec3 = { x: x1 / HASH_PREC, y: y1 / HASH_PREC, z: z1 / HASH_PREC };
      const end: Vec3 = { x: x2 / HASH_PREC, y: y2 / HASH_PREC, z: z2 / HASH_PREC };
      const l = len(sub(end, start));
      if (l > maxDim * 0.05) bends.push({ angle, length: l });
    }
  }
  return { dimensions: { x: mx.x - mn.x, y: mx.y - mn.y, z: mx.z - mn.z }, volume: Math.abs(volume), surfaceArea, bends };
}

// ----- Unfold normalisation (generate-manufacturing-pdf) -----

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function point(v: unknown): number[] | undefined {
  return Array.isArray(v) && v.length >= 2 && v.every((x) => typeof x === 'number' && Number.isFinite(x)) ? (v as number[]) : undefined;
}

/** The unfold service answer as UnfoldData (the edge function's normalisation); null without a flat_pattern. */
export function normaliseUnfold(data: Record<string, unknown>, fileName: string): UnfoldData | null {
  const fp = data.flat_pattern as Record<string, unknown> | undefined;
  if (!fp || typeof fp !== 'object') return null;
  const fpDims = (fp.dimensions ?? {}) as Record<string, unknown>;
  const widthMm = num(fpDims.width) || num(fp.width_mm);
  const heightMm = num(fpDims.height) || num(fp.height_mm);
  const rawBends = (Array.isArray(fp.bends) ? fp.bends : Array.isArray(data.bends) ? data.bends : []) as unknown[];
  const bends: BendDetail[] = rawBends.map((raw, i) => {
    const b = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
    // The service may report a bend distance outside the flat outline: clamp it into [0, width].
    const rawDist = num(b.distance_from_left_edge_mm);
    const dist = widthMm > 0 ? Math.max(0, Math.min(widthMm, rawDist)) : Math.max(0, rawDist);
    const line = b.bend_line_on_flat as Record<string, unknown> | null | undefined;
    const start = point(line?.start);
    const end = point(line?.end);
    return {
      index: num(b.index) || i + 1,
      angle_deg: num(b.angle_deg) || num(b.angle) || 90,
      inner_radius_mm: num(b.inner_radius_mm) || num(b.radius) || 0,
      direction: typeof b.direction === 'string' && b.direction !== '' ? b.direction : 'UP',
      length_mm: num(b.length_mm) || num(b.length) || 0,
      k_factor: num(b.k_factor) || 0.44,
      bend_allowance_mm: num(b.bend_allowance_mm) || 0,
      bend_deduction_mm: num(b.bend_deduction_mm) || 0,
      bend_line_on_flat: start && end ? { start, end } : undefined,
      distance_from_left_edge_mm: dist,
    };
  });
  const outline = (Array.isArray(fp.outline_edges) ? fp.outline_edges : [])
    .map((e) => {
      const edge = (typeof e === 'object' && e !== null ? e : {}) as Record<string, unknown>;
      const start = point(edge.start);
      const end = point(edge.end);
      return start && end ? { start, end } : null;
    })
    .filter((e): e is { start: number[]; end: number[] } => e !== null);
  const analysisDims = ((data.analysis as Record<string, unknown> | undefined)?.dimensions ?? null) as Record<string, unknown> | null;
  const bbox = analysisDims ? { x: num(analysisDims.x), y: num(analysisDims.y), z: num(analysisDims.z) } : undefined;
  return {
    success: true,
    part_name: typeof data.part_name === 'string' && data.part_name !== '' ? data.part_name : fileName.replace(/\.[^.]+$/, ''),
    thickness_mm: num(fpDims.thickness) || num(data.thickness_mm) || 0,
    flat_pattern: { width_mm: widthMm, height_mm: heightMm, area_mm2: num(fp.area_mm2) || 0, outline_edges: outline },
    bends,
    linear_dimensions: [],
    unfold_method: typeof data.unfold_method === 'string' && data.unfold_method !== '' ? data.unfold_method : typeof fp.source === 'string' && fp.source !== '' ? fp.source : 'unknown',
    bounding_box_mm: bbox,
  };
}

/** The edge function's STEP merge: service bend lines, folded bounding box and the sheet-metal volume. */
export function mergeUnfold(analysis: MeshAnalysis, unfold: UnfoldData): void {
  const bends = unfold.bends ?? [];
  if (bends.length > 0) {
    analysis.bendLines = bends.map((b) => ({
      start: { x: b.bend_line_on_flat?.start?.[0] ?? 0, y: 0, z: b.bend_line_on_flat?.start?.[1] ?? 0 },
      end: { x: b.bend_line_on_flat?.end?.[0] ?? 0, y: 0, z: b.bend_line_on_flat?.end?.[1] ?? 0 },
      angle: b.angle_deg,
    }));
  }
  const box = unfold.bounding_box_mm;
  if (box && (box.x > 0 || box.y > 0 || box.z > 0)) analysis.dimensions = { x: box.x, y: box.y, z: box.z };
  const thickness = unfold.thickness_mm && unfold.thickness_mm > 0 ? unfold.thickness_mm : analysis.dimensions.y;
  if (thickness > 0 && unfold.flat_pattern) {
    const area = unfold.flat_pattern.area_mm2 || 0;
    if (area > 0) analysis.volume = area * thickness;
    else if (unfold.flat_pattern.width_mm > 0 && unfold.flat_pattern.height_mm > 0) analysis.volume = unfold.flat_pattern.width_mm * unfold.flat_pattern.height_mm * thickness;
  }
}

/** part_info of the request as PartInfo (fields of the wrong type are dropped). */
export function partInfoOf(raw: unknown, fileName: string): PartInfo {
  const fallback = fileName.replace(/\.[^.]+$/, '');
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { name: fallback };
  const p = raw as Record<string, unknown>;
  const text = (v: unknown): string | undefined => (typeof v === 'string' ? v.slice(0, 200) : typeof v === 'number' && Number.isFinite(v) ? String(v) : undefined);
  const info: PartInfo = { name: typeof p.name === 'string' ? p.name.slice(0, 200) : fallback };
  const material = text(p.material);
  const process = text(p.process);
  const thickness = text(p.thickness);
  const tolerance = text(p.tolerance);
  const roughness = text(p.surfaceRoughness);
  const treatment = text(p.surfaceTreatment);
  if (material !== undefined) info.material = material;
  if (process !== undefined) info.process = process;
  if (thickness !== undefined) info.thickness = thickness;
  if (tolerance !== undefined) info.tolerance = tolerance;
  if (roughness !== undefined) info.surfaceRoughness = roughness;
  if (treatment !== undefined) info.surfaceTreatment = treatment;
  if (typeof p.quantity === 'number' && Number.isFinite(p.quantity)) info.quantity = p.quantity;
  if (typeof p.needsBending === 'boolean') info.needsBending = p.needsBending;
  return info;
}

/** The analysis of a file that gave none: no views, no sizes. */
function noAnalysis(): MeshAnalysis {
  const zero = { x: 0, y: 0, z: 0 };
  return { ...analyzeMesh([]), boundingBox: { min: zero, max: zero }, dimensions: zero, center: zero };
}

function capText(bytes: number): string {
  return String(bytes / MB);
}

// ----- extract-flat-pattern -----

export async function handleExtractFlatPattern(request: Request, fc: FnContext, deps: CadFnDeps = {}): Promise<Response> {
  try {
    const checked = await checkRequest(request, fc);
    if (!checked.ok) return checked.response;
    const { body, fileUrl, fileName } = checked;
    const orderId = body.order_id;
    const rfqId = body.rfq_id;
    const kind = inputKind(fileName);

    if (kind === 'step') {
      const info = partInfoOf(body.part_info, fileName);
      const unfolded = await unfoldStep(fc, deps, { file_url: fileUrl, file_name: fileName, ...(info.material ? { part_info: { material: info.material, thickness: 0 } } : {}) });
      if (unfolded.ok) {
        const { ok, problems, warnings } = reviewUnfold(unfolded.data, parseFloat(info.thickness ?? '') || 0);
        log('fn cad flat pattern', { kind, status: 200, fit_to_cut: ok });
        const answer: Record<string, unknown> = { status: 'completed', source: 'sheet-metal-service', file_name: fileName, order_id: orderId, rfq_id: rfqId, ...unfolded.data, validation: { ok, problems }, warnings };
        if (!ok) delete answer.dxf_base64;
        return json(200, answer);
      }
      log('fn cad flat pattern unavailable', { kind, upstream: unfolded.status });
      return json(422, { status: 'unavailable', error: unfolded.error, detail: unfolded.detail, file_name: fileName, order_id: orderId, rfq_id: rfqId });
    }
    if (kind !== 'stl') return json(422, { error: 'Unsupported file type. Supported: STL, STEP/STP', file_name: fileName });

    const download = await downloadInput(fileUrl, fc.env.CAD_INPUT_HOSTS, INLINE_CAPS.stl, deps.fetch ?? ((input, init) => fetch(input, init)));
    if (!download.ok) {
      if (download.reason === 'too_large') return json(413, { error: 'File too large' });
      if (download.reason === 'not_allowed') return json(400, { error: CAD_FN_ERRORS.hostNotAllowed });
      if (download.reason === 'status') return json(502, { error: `Failed to fetch file: ${download.status}` });
      return json(502, { error: 'Failed to fetch file' });
    }
    let result: ReturnType<typeof analyzeStlForFlatPattern> & { triangleCount: number };
    try {
      result = await withInlineLock(async () =>
        quietly(() => {
          const triangles = parseSTL(download.bytes).triangles;
          return { ...analyzeStlForFlatPattern(triangles), triangleCount: triangles.length };
        }),
      );
    } catch {
      return json(422, { error: 'STL could not be parsed', file_name: fileName });
    }
    log('fn cad flat pattern', { kind, status: 200, bytes: download.bytes.byteLength });
    return json(200, {
      status: 'completed',
      source: 'mesh_analysis',
      file_name: fileName,
      order_id: orderId,
      rfq_id: rfqId,
      flat_pattern: {
        dimensions: { width: result.dimensions.x, height: result.dimensions.z, thickness: result.dimensions.y },
        bends: result.bends.map((b, i) => ({ id: `B${i + 1}`, angle: parseFloat(b.angle.toFixed(1)), length: parseFloat(b.length.toFixed(2)) })),
        bend_count: result.bends.length,
      },
      analysis: {
        dimensions: result.dimensions,
        volume_mm3: result.volume,
        surface_area_mm2: result.surfaceArea,
        triangle_count: result.triangleCount,
      },
    });
  } catch (error) {
    log('fn cad failed', { fn: 'extract-flat-pattern', error: error instanceof Error ? error.name : 'error' });
    return json(503, { error: CAD_FN_ERRORS.unavailable });
  }
}

// ----- generate-manufacturing-pdf -----

export async function handleGenerateManufacturingPdf(request: Request, fc: FnContext, deps: CadFnDeps = {}): Promise<Response> {
  try {
    const checked = await checkRequest(request, fc, MAX_PDF_BODY_BYTES);
    if (!checked.ok) return checked.response;
    const { body, fileUrl, fileName } = checked;
    const info = partInfoOf(body.part_info, fileName);
    const kind = inputKind(fileName);
    if (!kind) {
      return json(422, { error: `Unsupported file type: ${fileName}. Supported formats: STL, STEP/STP, DXF`, supported_formats: ['STL', 'STEP', 'STP', 'DXF'] });
    }

    const sent = kind === 'step' && body.flat_pattern !== undefined ? readFlatPattern(body.flat_pattern) : undefined;
    if (sent === null) return json(400, { error: CAD_FN_ERRORS.invalidPattern });

    const cap = INLINE_CAPS[kind];
    const download = await downloadInput(fileUrl, fc.env.CAD_INPUT_HOSTS, cap, deps.fetch ?? ((input, init) => fetch(input, init)));
    if (!download.ok && !(sent?.ok && download.reason === 'too_large')) {
      if (download.reason === 'too_large') {
        const size = download.declared !== null ? ` (${(download.declared / MB).toFixed(1)} MB)` : '';
        return json(413, { error: `File too large${size}. Maximum: ${capText(cap)} MB.` });
      }
      if (download.reason === 'not_allowed') return json(400, { error: CAD_FN_ERRORS.hostNotAllowed });
      if (download.reason === 'status') return json(502, { error: `Failed to download file: HTTP ${download.status}` });
      return json(502, { error: 'Failed to download file' });
    }

    let analysis: MeshAnalysis;
    try {
      analysis = await withInlineLock(async () => {
        if (!download.ok) return noAnalysis();
        if (kind === 'dxf') return quietly(() => dxfToMeshAnalysis(parseDXF(download.bytes)));
        if (kind === 'step') return await quietly(() => parseSTEP(download.bytes));
        return quietly(() => analyzeMesh(parseSTL(download.bytes).triangles));
      });
    } catch {
      if (!sent?.ok) return json(422, { error: `${kind.toUpperCase()} file could not be parsed` });
      analysis = noAnalysis();
    }

    let unfold: UnfoldData | null = null;
    let unfoldDebug: string | undefined;
    if (sent) {
      unfold = unfoldOf(sent, fileName, readFoldedBox(body.folded_box));
      if (!sent.ok) unfoldDebug = 'refused in the browser';
      // The text parser guesses bends from the round faces it finds, also in a flat plate.
      analysis.bendLines = [];
      mergeUnfold(analysis, unfold);
    } else if (kind === 'step') {
      const unfolded = await unfoldStep(fc, deps, {
        file_url: fileUrl,
        file_name: fileName,
        part_info: { material: info.material || 'Steel', thickness: info.thickness ? parseFloat(info.thickness) || 0 : 0 },
      });
      unfold = unfolded.ok ? normaliseUnfold(unfolded.data, fileName) : null;
      if (unfolded.ok && unfold) {
        const { ok, problems } = reviewUnfold(unfolded.data);
        if (!ok) unfold.preview_note = problems[0] ?? UNCHECKED_PATTERN;
        mergeUnfold(analysis, unfold);
      } else {
        unfoldDebug = missingCompatConfig(fc.env).length > 0 ? 'unfold service not configured' : 'unfold service returned an error or timed out';
        unfold = {
          success: false,
          part_name: fileName,
          thickness_mm: 0,
          flat_pattern: { width_mm: 0, height_mm: 0, outline_edges: [] },
          bends: [],
          linear_dimensions: [],
          unfold_method: 'unavailable',
          preview_note: 'The flat pattern could not be calculated: this view shows the folded part.',
        };
      }
    }

    const pdf = await buildManufacturingPDF(analysis, info, fileName, unfold, { now: fc.now(), planar: kind === 'dxf' });
    log('fn cad pdf', { kind, status: 200, bytes: download.ok ? download.bytes.byteLength : undefined, pdf_bytes: pdf.byteLength, unfold: kind === 'step' ? (unfold?.success ? 'enhanced' : 'basic') : undefined });
    return json(200, {
      pdf_base64: bytesToBase64(pdf),
      content_type: 'application/pdf',
      file_name: `${(info.name || fileName).replace(/[^a-zA-Z0-9_-]/g, '_')}_Bending_Drawing.pdf`,
      analysis: {
        dimensions: { x: analysis.dimensions.x, y: analysis.dimensions.y, z: analysis.dimensions.z },
        volume_mm3: analysis.volume,
        surface_area_mm2: analysis.surfaceArea,
        triangle_count: analysis.triangleCount,
        feature_edge_count: analysis.featureEdges.length,
        bend_count: analysis.bendLines.length,
        bends: analysis.bendLines.map((bl, i) => ({ id: `B${i + 1}`, angle: bl.angle })),
        unfold_status: unfold?.success ? 'enhanced' : 'basic',
        unfold_method: unfold?.unfold_method || 'none',
        unfold_debug: unfoldDebug,
      },
    });
  } catch (error) {
    log('fn cad failed', { fn: 'generate-manufacturing-pdf', error: error instanceof Error ? error.name : 'error' });
    return json(503, { error: CAD_FN_ERRORS.unavailable });
  }
}

/** /functions/v1/extract-flat-pattern (STAFF, partner). */
export async function extractFlatPattern(request: Request, rest: string, fc: FnContext): Promise<Response> {
  void rest;
  return handleExtractFlatPattern(request, fc);
}

/** /functions/v1/generate-manufacturing-pdf (STAFF, partner). */
export async function generateManufacturingPdf(request: Request, rest: string, fc: FnContext): Promise<Response> {
  void rest;
  return handleGenerateManufacturingPdf(request, fc);
}
