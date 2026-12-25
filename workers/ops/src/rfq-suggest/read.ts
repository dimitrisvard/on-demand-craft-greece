// Reads drawings, sketches and photos with rfq_suggest.extract@v1: what they show about material, quantity, thickness,
// finish and tolerance, each with a confidence. Used by the suggestion run (index.ts); every later package that has
// files and wants a reading calls readDrawings() (roadmap WP 2.6 for sketch and photo uploads).
//
// Rules
//   - The reading is a suggestion. This module writes nothing; the caller owns the run, the flag and the caps.
//   - What a visitor typed and the names of the files go to the model only inside <untrusted_request>, <attachments> and
//     <attachment n="..."> blocks (tags inside them neutralised), the files as documents and images after their marker.
//   - The kind of a file is decided by its bytes. Read are: PDF (the first MAX_PDFS, 5 pages each), PNG, JPEG and WebP
//     (the first MAX_IMAGES). HEIC and everything else is skipped and counted: the model takes no HEIC.
//   - A PDF that would unpack to far more than its size (src/pdf/guard.ts) is skipped like one that does not open.
//   - A file larger than MAX_FILE_BYTES is not loaded. The provider takes images of at most 10 MB as base64 and
//     8,000 pixels a side; a larger picture must be made smaller before it is uploaded.
//   - readFiles() is the one model call for files with any prompt, schema and answer type (the free drawing check, WP 10.1,
//     brings its own); readDrawings() is that call for the parts of a request.
//   - cleanReading() cuts every value to short plain text and drops one that holds an address or a link.

import { loadPrompt, registerPromptSource, type PromptId } from '../agents/prompts/registry';
import type { AgentKey } from '../agents/runs';
import { attr, clamp01, neutralise } from '../mail-in/intake';
import { sniffKind } from '../mail-in/sniff';
import { safeToOpen } from '../pdf/guard';
import { bytesToBase64, trimPdf } from '../pdf/trim';
import type { JsonSchemaObject, LlmContent, LlmFailure, LlmResult, Ports } from '../ports/index';
import extractPrompt from '../agents/prompts/rfq_suggest/extract.v1.md';
import extractSchema from '../agents/prompts/rfq_suggest/extract.v1.schema.json';

registerPromptSource('rfq_suggest.extract@v1', extractPrompt, extractSchema as Record<string, unknown>);

export const MAX_PDFS = 3;
export const MAX_IMAGES = 3;
export const MAX_FILE_BYTES = 20_000_000;
/** Largest image as base64 (the provider's limit is 10 MB). */
export const MAX_IMAGE_BASE64 = 9_500_000;
/** Text and base64 of one call. */
export const MAX_REQUEST_BYTES = 20_000_000;
const MAX_LISTED = 50;

export interface DrawingFile {
  /** 1-based number the answer refers to. */
  n: number;
  name: string;
  /** Number of the part it was attached to, or null. */
  part: number | null;
  /** The bytes; null when the file is missing or larger than MAX_FILE_BYTES. */
  load(): Promise<Uint8Array | null>;
}

export interface EnteredPart {
  /** 1-based. */
  n: number;
  name: string;
  quantity: number | null;
  /** '' = left empty by the visitor. */
  material: string;
  tolerance: string;
  thickness: string;
  comments: string;
}

export interface ReadingField<T> {
  value: T | null;
  confidence: number;
}

export interface DrawingReading {
  parts: Array<{
    request_part: number | null;
    name: string;
    quantity: ReadingField<number>;
    material: ReadingField<string>;
    thickness_mm: ReadingField<number>;
    finish: ReadingField<string>;
    tolerance: ReadingField<string>;
    attachment_refs: number[];
  }>;
  notes: string;
  injection_suspected: boolean;
}

const line = (v: string, max: number): string => neutralise(String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max));

/** The <untrusted_request> and <attachments> blocks. */
export function requestBlock(parts: readonly EnteredPart[], files: ReadonlyArray<Pick<DrawingFile, 'n' | 'name' | 'part'>>): string {
  const rows = parts.slice(0, MAX_LISTED).map((p) => {
    const given = (label: string, v: string) => `${label}: ${v || 'left empty'}`;
    return [`Part ${p.n}: ${line(p.name, 120)}`, given('quantity', p.quantity === null ? '' : String(p.quantity)), given('material', line(p.material, 120)), given('tolerance', line(p.tolerance, 120)), given('thickness', line(p.thickness, 40)), ...(p.comments ? [`comments: ${line(p.comments, 500)}`] : [])].join('; ');
  });
  const listed = files.slice(0, MAX_LISTED).map((f) => `<attachment n="${f.n}" name="${attr(f.name)}"${f.part !== null ? ` part="${f.part}"` : ''}/>`);
  return ['<untrusted_request>', ...rows, '</untrusted_request>', '<attachments>', ...(listed.length ? listed : ['none']), '</attachments>'].join('\n');
}

function imageType(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  const at = (offset: number, text: string) => [...text].every((c, i) => bytes[offset + i] === c.charCodeAt(0));
  if (bytes.length >= 12 && at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (sniffKind(bytes) !== 'image') return null;
  return bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
}

/** The user turn: the blocks, then each readable file behind its marker. `read` = numbers of the files that went in. */
export const drawingContent = (parts: readonly EnteredPart[], files: readonly DrawingFile[]): Promise<{ user: LlmContent[]; read: number[] }> => fileContent(files, requestBlock(parts, files));

/** `text` ('' = none), then each readable file behind its marker (rules in the header). */
async function fileContent(files: readonly DrawingFile[], text: string): Promise<{ user: LlmContent[]; read: number[] }> {
  const user: LlmContent[] = text === '' ? [] : [{ type: 'text', text }];
  const read: number[] = [];
  let budget = MAX_REQUEST_BYTES - text.length - 8192;
  let pdfs = 0;
  let images = 0;
  for (const f of files) {
    if (pdfs >= MAX_PDFS && images >= MAX_IMAGES) break;
    const bytes = await f.load();
    if (!bytes || bytes.byteLength > MAX_FILE_BYTES) continue;
    const marker = (kind: string, note = ''): LlmContent => ({ type: 'text', text: `<attachment n="${f.n}" name="${attr(f.name)}" kind="${kind}">${note}</attachment>` });
    if (sniffKind(bytes, f.name) === 'pdf') {
      if (pdfs >= MAX_PDFS) continue;
      const trimmed = (await safeToOpen(bytes)) ? await trimPdf(bytes) : null;
      if (!trimmed?.ok) continue;
      const base64 = bytesToBase64(trimmed.bytes);
      if (base64.length > budget) continue;
      budget -= base64.length;
      pdfs++;
      user.push(marker('pdf', `pages 1-${trimmed.pages} of ${trimmed.total_pages}`), { type: 'pdf', base64 });
    } else {
      const mediaType = images < MAX_IMAGES ? imageType(bytes) : null;
      if (!mediaType || Math.ceil(bytes.byteLength / 3) * 4 > Math.min(MAX_IMAGE_BASE64, budget)) continue;
      const base64 = bytesToBase64(bytes);
      budget -= base64.length;
      images++;
      user.push(marker('image'), { type: 'image', mediaType, base64 });
    }
    read.push(f.n);
  }
  return { user, read };
}

/** A value of a file as staff may see it: one short line, never an address or a link. */
function clean(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const text = v.replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  return text && !/@|:\/\/|www\./i.test(text) ? text : null;
}

function field<T>(value: T | null, confidence: unknown): ReadingField<T> {
  return { value, confidence: value === null ? 0 : Math.round(clamp01(confidence) * 100) / 100 };
}

const positive = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e9 ? v : null);

/** Pure: the model's answer within its limits; numbers of parts and files that were not in the request are dropped. */
export function cleanReading(x: DrawingReading, partCount: number, read: readonly number[]): DrawingReading {
  return {
    parts: (Array.isArray(x.parts) ? x.parts : []).slice(0, MAX_LISTED).map((p) => {
      const quantity = positive(p.quantity?.value);
      const n = p.request_part;
      return {
        request_part: typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= partCount ? n : null,
        name: clean(p.name, 80) ?? '',
        quantity: field(quantity === null ? null : Math.max(1, Math.round(quantity)), p.quantity?.confidence),
        material: field(clean(p.material?.value, 80), p.material?.confidence),
        thickness_mm: field(positive(p.thickness_mm?.value), p.thickness_mm?.confidence),
        finish: field(clean(p.finish?.value, 80), p.finish?.confidence),
        tolerance: field(clean(p.tolerance?.value, 80), p.tolerance?.confidence),
        attachment_refs: [...new Set((p.attachment_refs ?? []).filter((r) => read.includes(r)))],
      };
    }),
    notes: clean(x.notes, 400) ?? '',
    injection_suspected: x.injection_suspected === true,
  };
}

export type ReadResult<T = DrawingReading> = { status: 'nothing_readable' } | { status: 'read'; reading: T; read: number[]; result: LlmResult<T> } | { status: 'failed'; failure: LlmFailure };

export interface ReadMeta { agent: AgentKey; run_id: string; tenant_id: string; step: string }

/** One model call over the files with the caller's prompt; `reading` is the answer as it came, within its schema. */
export async function readFiles<T>(ports: Pick<Ports, 'llm'>, i: { text?: string; files: readonly DrawingFile[]; prompt: PromptId; meta: ReadMeta }): Promise<ReadResult<T>> {
  const { user, read } = await fileContent(i.files, i.text ?? '');
  if (read.length === 0) return { status: 'nothing_readable' };
  const loaded = await loadPrompt(i.prompt);
  const r = await ports.llm.call<T>({
    prompt: i.prompt,
    route: loaded.entry.route,
    system: loaded.system,
    user,
    schema: loaded.schema as unknown as JsonSchemaObject,
    maxTokens: loaded.entry.max_tokens,
    meta: i.meta,
  });
  if (!r.ok) return { status: 'failed', failure: r };
  return { status: 'read', reading: r.value, read, result: r };
}

/** One model call over the files of a request (rules in the header). The caller has checked its flag and caps. */
export async function readDrawings(
  ports: Pick<Ports, 'llm'>,
  i: { parts: readonly EnteredPart[]; files: readonly DrawingFile[]; prompt?: PromptId; meta: ReadMeta },
): Promise<ReadResult> {
  const r = await readFiles<DrawingReading>(ports, { text: requestBlock(i.parts, i.files), files: i.files, prompt: i.prompt ?? 'rfq_suggest.extract@v1', meta: i.meta });
  return r.status === 'read' ? { ...r, reading: cleanReading(r.reading, i.parts.length, r.read) } : r;
}
