// The facts of a quote request that the fit rules (fit-score.ts) and the missing-information rules (missing-info.ts)
// look at, read from a stored request, from a mail the intake has read, or from any later source (Techpilot, drawing
// check) that builds a RequestFacts itself. Pure: no database, no model; the dashboard uses it as well.
//
// Rules
//   - null means "the customer did not say it" (or it could not be read); nothing is guessed.
//   - The intake stores a missing quantity as 1 with confidence 0; that is read as "not said".
//   - A size comes from the request or from the CAD analysis (bounding box), a tolerance only from a written value such
//     as "±0.1"; the name of a general tolerance standard is no number.
//   - A file that belongs to no part may belong to any of them, so it counts for each part without a file of its own.

import { recogniseMaterial } from './material-names';

/** Process codes of the quote form (src/components/quote-form/quoteOptions.ts; a test compares them). */
export const OFFERED_PROCESSES = ['cnc-milling', 'turning', 'sheet-metal', 'laser-cutting', '3d-printing', 'injection-molding'] as const;
/** Named by a customer, but the owner has not confirmed that it is offered. */
export const UNCONFIRMED_PROCESSES = ['3d-printing-metal'] as const;
export const SHEET_PROCESSES = ['sheet-metal', 'laser-cutting'] as const;
export const MACHINING_PROCESSES = ['cnc-milling', 'turning'] as const;

export interface PartFacts {
  /** 1 for the first part. */
  no: number;
  /** As the customer wrote it (untrusted); '' when there is none. */
  name: string;
  /** A process code of the form, any other word for a process that is not in the list, null = not said. */
  process: string | null;
  /** The material as written; null = not said. */
  material: string | null;
  /** The material text names a grade or a family we recognise. */
  material_known: boolean;
  /** The customer asked for advice ("not sure"): not known, but no question to ask again. */
  material_open: boolean;
  quantity: number | null;
  thickness_mm: number | null;
  /** Outer dimensions in mm, any order. */
  size_mm: readonly number[] | null;
  /** Tightest written tolerance, +/- mm. */
  tolerance_mm: number | null;
  /** A drawing, picture or CAD file belongs (or may belong) to the part. */
  drawing: boolean;
  /** One of them is a 3D file, which carries the thickness and the size. */
  model_3d: boolean;
}

export interface RequestFacts {
  parts: PartFacts[];
  /** As stored: a name or a two-letter code; null = not said. */
  country: string | null;
}

export interface FactFile {
  id?: string | null;
  name: string;
  part_id?: string | null;
}

/** Bounding box of an analysed file (cad_jobs.result.bbox_mm). */
export interface FileSize {
  file_id: string | null;
  size_mm: readonly number[];
}

export const PARTS_MAX = 100;

const PLASTIC = /plastic|kunststoff|plastique|pl[aá]stic|plastica|\b(abs|asa|pla|petg?|pa ?6(6|\.6)?|pa ?1[12]|nylon|polyamid[e]?|pom|delrin|peek|pc|polycarbonate?|pmma|acryl\w*|plexiglas|pp|polypropylen\w*|pe|hdpe|pe-?hd|pvc|ptfe|teflon|tpu|resin)\b/i;
const NOT_SAID = new Set(['', 'not-sure', 'not sure', 'unknown', 'other', 'n/a', '-', '?']);
const MODEL_3D = /\.(step|stp|stl|iges|igs|obj|3mf|x_t|x_b|sldprt|ipt|prt|catpart|f3d|jt)$/i;
const DRAWING = /\.(pdf|dxf|dwg|png|jpe?g|webp|tiff?|bmp|heic|zip)$/i;

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** A positive number of a stored value ('2', '1,5 mm', 3), else null. */
export function positive(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  const m = /^\s*(\d{1,7}(?:[.,]\d{1,4})?)\s*(?:mm)?\s*$/i.exec(typeof v === 'string' ? v : '');
  const n = m ? Number(m[1].replace(',', '.')) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** The tightest "±x" of a text in mm, else null. */
export function toleranceMm(v: unknown): number | null {
  let best: number | null = null;
  for (const m of text(v).slice(0, 500).matchAll(/(?:±|\+\s*\/\s*-)\s*(\d{1,3}(?:[.,]\d{1,4})?)(?![.,]?\d)(?!\s*(?:°|deg|%|µ|μ|um|"|in\b))/gi)) {
    const n = positive(m[1]);
    if (n !== null && (best === null || n < best)) best = n;
  }
  return best;
}

export function isModel3d(name: string): boolean {
  return MODEL_3D.test(name.trim());
}
export function isDrawingFile(name: string): boolean {
  return MODEL_3D.test(name.trim()) || DRAWING.test(name.trim());
}

function materialOf(words: readonly unknown[]): Pick<PartFacts, 'material' | 'material_known' | 'material_open'> {
  const all = words.map(text).filter(Boolean);
  // The form's own code comes first; its label is in the visitor's language.
  const open = /^not[- ]sure$/i.test(all[0] ?? '');
  const said = open ? [] : all.filter((w) => !NOT_SAID.has(w.toLowerCase()));
  const material = said.join(' ').slice(0, 200) || null;
  const known = material !== null && (recogniseMaterial(material).family !== null || PLASTIC.test(material));
  return { material, material_known: known, material_open: open };
}

function processOf(code: string, material: string | null, materialCode: string): string | null {
  const p = code.toLowerCase();
  if (NOT_SAID.has(p) || p === 'mixed') return null;
  if (p === 'sheet_metal') return 'sheet-metal';
  if (p === 'cnc') return 'cnc-milling';
  if (p === '3d-printing' && (materialCode === '3dp-metal' || (material !== null && recogniseMaterial(material).family !== null))) return '3d-printing-metal';
  return p;
}

function sizeOf(v: unknown): number[] | null {
  const d = rec(v);
  const size = [d.x, d.y, d.z].map(positive);
  return size.every((n): n is number => n !== null) ? size : null;
}

function filesOf(own: readonly string[], loose: readonly string[]): Pick<PartFacts, 'drawing' | 'model_3d'> {
  const names = own.some(isDrawingFile) ? own : [...own, ...loose];
  return { drawing: names.some(isDrawingFile), model_3d: names.some(isModel3d) };
}

/** Facts of a stored request (rfqs row, its rfq_files, sizes from the CAD analysis when they are known). */
export function factsOfRequest(rfq: { country?: unknown; parts_details?: unknown }, files: readonly FactFile[] = [], sizes: readonly FileSize[] = []): RequestFacts {
  let raw: unknown = rfq.parts_details;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = [];
    }
  }
  const list = (Array.isArray(raw) ? raw : []).slice(0, PARTS_MAX).map(rec);
  const namesOf = (p: Rec): string[] => {
    const f = rec(p.original_values).files;
    return Array.isArray(f) ? f.filter((x): x is string => typeof x === 'string') : [];
  };
  const listed = new Set(list.flatMap(namesOf));
  const ids = new Set(list.map((p) => text(p.id)).filter(Boolean));
  const belongs = (f: FactFile, p: Rec): boolean => (Boolean(f.part_id) && f.part_id === p.id) || namesOf(p).includes(f.name);
  const loose = files.filter((f) => !(f.part_id && ids.has(f.part_id)) && !listed.has(f.name)).map((f) => f.name);
  const country = text(rfq.country);
  return {
    country: NOT_SAID.has(country.toLowerCase()) ? null : country,
    parts: list.map((p, i) => {
      const ov = rec(p.original_values);
      const own = files.filter((f) => belongs(f, p));
      const material = materialOf([ov.material, ov.materialLabel, ov.materialSubtypeLabel ?? ov.materialSubtype]);
      const quantity = positive(p.quantity);
      const boxes = sizes.filter((s) => s.file_id !== null && own.some((f) => f.id === s.file_id)).map((s) => s.size_mm);
      const single = list.length === 1 && boxes.length === 0 ? sizes.map((s) => s.size_mm) : boxes;
      const box = single.length === 0 ? null : single.reduce((a, b) => (Math.max(...b) > Math.max(...a) ? b : a));
      return {
        no: i + 1,
        // The intake numbers the parts and keeps the customer's name for one in the comments.
        name: (ov.source === 'email' || ov.source === 'techpilot' ? text(ov.comments) : '') || text(p.product_name) || text(p.name),
        process: processOf(text(ov.process), material.material, text(ov.material)),
        ...material,
        quantity: rec(ov.confidence).quantity === 0 && quantity === 1 ? null : quantity,
        thickness_mm: positive(ov.thickness),
        size_mm: sizeOf(ov.dimensions) ?? sizeOf(p.dimensions) ?? box,
        tolerance_mm: toleranceMm(ov.tolerance),
        ...filesOf([...namesOf(p), ...own.map((f) => f.name)], loose),
      };
    }),
  };
}

export interface MailAttachment {
  n: number;
  filename: string;
  inline?: boolean;
}

/** Facts of a mail before a request exists: inbound_emails.parsed (the extract), its attachments and the process that
 *  the intake settled on ('sheet_metal', 'cnc', 'mixed', 'other'). */
export function factsOfMail(parsed: unknown, attachments: readonly MailAttachment[], process: string | null): RequestFacts {
  const x = rec(parsed);
  const value = (f: unknown): unknown => rec(f).value;
  const files = attachments.filter((a) => !a.inline);
  const parts = (Array.isArray(x.parts) ? x.parts : []).slice(0, PARTS_MAX).map(rec);
  // Without a listed part the intake makes one per CAD file, else one.
  const list: Rec[] = parts.length ? parts : files.filter((f) => isModel3d(f.filename) || /\.dxf$/i.test(f.filename)).map((f) => ({ name: f.filename, attachment_refs: [f.n] }));
  if (list.length === 0) list.push({});
  const refs = (p: Rec): number[] => (Array.isArray(p.attachment_refs) ? p.attachment_refs.filter((n): n is number => typeof n === 'number') : []);
  const taken = new Set(list.flatMap(refs));
  const loose = files.filter((f) => !taken.has(f.n)).map((f) => f.filename);
  const country = text(value(x.country));
  return {
    country: NOT_SAID.has(country.toLowerCase()) ? null : country,
    parts: list.slice(0, PARTS_MAX).map((p, i) => {
      const material = materialOf([value(p.material)]);
      const hint = text(p.process_hint);
      return {
        no: i + 1,
        name: text(p.name) || text(value(p.name)),
        process: processOf(NOT_SAID.has(hint) ? text(process) : hint, material.material, ''),
        ...material,
        quantity: positive(value(p.quantity)),
        thickness_mm: positive(value(p.thickness_mm)),
        size_mm: null,
        tolerance_mm: toleranceMm(value(p.tolerance)),
        ...filesOf(files.filter((f) => refs(p).includes(f.n)).map((f) => f.filename), loose),
      };
    }),
  };
}
