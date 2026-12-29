// The facts of a quote request that the fit rules (fit-score.ts) and the missing-information rules (missing-info.ts)
// look at, read from a stored request, from a mail the intake has read, or from any later source (Techpilot, drawing
// check) that builds a RequestFacts itself. Pure: no database, no model; the dashboard uses it as well.
//
// Rules
//   - null means "the customer did not say it" (or it could not be read); nothing is guessed.
//   - The intake stores a missing quantity as 1 with confidence 0; that is read as "not said".
//   - A size comes from the request or from the CAD analysis (bounding box), a tolerance only from a written value such
//     as "±0.1"; the name of a general tolerance standard is no number.
//   - One file may belong to several parts (an assembly drawing). The number of the mail's attachment says so; without
//     it (the dashboard), a part shares the files of an earlier part that names the same attachment, because the stored
//     row holds the first part only. A size is never taken from a file that is shared on that assumption.
//   - A replacement part (roadmap WP 10.7) comes without a drawing because there is none: `drawing` is then null, and its
//     material and quantity were asked for or left to us on the page, so they count as open.
//   - A file that belongs to no part may belong to any of them, so it counts for each part without a file of its own.
//   - Only a stored file is a file. The names the visitor attached (original_values.files) are written when the request is
//     created, before a single upload has ended, so they prove nothing: they say which part a stored file belongs to, and
//     which files never arrived (`files_missing`). A file added later under another name takes the place of a lost one,
//     but not a flat pattern of our own (isOwnFlatPattern): nobody sent that one.

import { docOfPart } from './quality-docs';
import { isReplacementPart } from './replacement-part';
import { isMetalName, isVagueMaterial } from './material-names';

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
  /** A material is written that says more than "metal", recognised or not. */
  material_named: boolean;
  /** The customer asked for advice ("not sure"): not known, but no question to ask again. */
  material_open: boolean;
  quantity: number | null;
  /** The page asked for the quantity and the visitor left it open: no question to ask again. */
  quantity_open?: true;
  thickness_mm: number | null;
  /** Outer dimensions in mm, any order. */
  size_mm: readonly number[] | null;
  /** Tightest written tolerance, +/- mm. */
  tolerance_mm: number | null;
  /** A drawing, picture or CAD file belongs (or may belong) to the part; null = the source cannot tell (marketplace mail). */
  drawing: boolean | null;
  /** One of them is a 3D file, which carries the thickness and the size. */
  model_3d: boolean;
  /** Names of files the visitor attached to the part that were never stored (untrusted text); absent when all arrived. */
  files_missing?: string[];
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
  /** Numbers of the mail's attachments it is; absent when that is not known. */
  refs?: readonly number[];
}

/** Bounding box of an analysed file (cad_jobs.result.bbox_mm). */
export interface FileSize {
  file_id: string | null;
  size_mm: readonly number[];
}

export const PARTS_MAX = 100;

export const PLASTIC = /pl[aá]sti|\bplast\b|kunststof|plastov|muovi|m[uű]anyag|tworzyw|acetal|polystyr|\b(ps|san|ppsu|pps|pvdf|pbt|pei|ultem|abs|asa|pla|petg?|pa ?6(6|\.6)?|pa ?1[12]|nylon|polyamid[e]?|pom|delrin|peek|pc|polycarbonate?|pmma|acryl\w*|plexiglas|pp|polypropylen\w*|pe|hdpe|pe-?hd|pvc|ptfe|teflon|tpu|resin)\b/i;
const NOT_SAID = new Set(['', 'not-sure', 'not sure', 'unknown', 'other', 'n/a', '-', '?', 'tbd', 'tba', 'any', 'none', 'unbekannt', 'egal']);
const MODEL_3D = /\.(step|stp|stl|iges|igs|obj|3mf|x_t|x_b|sldprt|ipt|prt|catpart|f3d|jt)$/i;
const DRAWING = /\.(pdf|dxf|dwg|png|jpe?g|webp|tiff?|bmp|heic|zip)$/i;

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** A positive number of a stored value ('2', '1,5 mm', 3), else null. */
export function positive(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  // Cut first: the public form has no length limit per field.
  const m = /^(\d{1,7}(?:[.,]\d{1,4})?)\s*(?:mm)?$/i.exec(text(v).slice(0, 40));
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

/**
 * A DXF that looks like one our own nesting made from a STEP file and stored with the request, as it did until December
 * 2026: it has the name of that file and the type that code wrote. Most browsers give a DXF another type or an empty one,
 * but some computers call a customer's DXF 'application/dxf' too, so this alone proves nothing where the parts of the
 * request are known (withoutOwnFlatPatterns). Where the type was not read (null) the name decides.
 */
export function isOwnFlatPattern(name: string, type: string | null | undefined, names: readonly string[]): boolean {
  if (!/\.dxf$/i.test(name) || (type != null && type !== 'application/dxf')) return false;
  const stem = (n: string): string => n.replace(/\.[^.]+$/, '');
  return names.some((n) => /\.(step|stp)$/i.test(n) && stem(n) === stem(name));
}

const UUID_FOLDER = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\//i;

/** The names of files a stored part gives (original_values.files). */
function namesOf(p: Rec): string[] {
  const f = rec(p.original_values).files;
  return Array.isArray(f) ? f.filter((x): x is string => typeof x === 'string') : [];
}

/**
 * The files of a request without the patterns our own nesting once stored (isOwnFlatPattern): older ones can be wrong, and
 * nobody but us needs them. `parts`: the parts of the same request as stored; their ids are the ones the files carry.
 *   - A file a part names was sent with the form, and one that came by mail is known by its source.
 *   - A name counts for its own part only. The quote form makes one part per dropped file, so bracket.step and bracket.dxf
 *     are two parts, and the pattern our nesting stored with the first has the name of the second. A file without a part,
 *     or whose part is gone, is judged by the names of all parts.
 *   - The names of a part count as models too: a STEP file that was replaced since is no longer stored, its old pattern may
 *     be. So does a stored STEP file without a part: it may belong to any.
 *   - Our nesting stored its pattern in the folder of the STEP file. A DXF in another folder came from the customer,
 *     whatever type his computer gave it. The folder of the quote form (RFQ-1/part-x) held the STEP files its part names,
 *     also when they were deleted since; the folders of the portal and the dashboard begin with the id of the request, and
 *     there only a STEP file that is still stored counts. Files of a mail lie in the folder of the request itself; a DXF of
 *     a part that did not come by mail can only be ours there. Rows without file_path are judged by the names alone.
 */
export function withoutOwnFlatPatterns<T extends { file_name: string; file_type?: string | null; source?: string | null; part_id?: string | null; file_path?: string | null }>(files: readonly T[], parts: readonly unknown[]): T[] {
  const list = parts.map(rec);
  const partOf = (f: T): number => (f.part_id ? list.findIndex((p) => p.id === f.part_id) : -1);
  const folder = (f: T): string | null => (f.file_path ? f.file_path.slice(0, f.file_path.lastIndexOf('/') + 1) : null);
  return files.filter((f) => {
    const at = partOf(f);
    const named = at < 0 ? list.flatMap(namesOf) : namesOf(list[at]);
    const near = at < 0 ? files : files.filter((x) => [at, -1].includes(partOf(x)));
    if (named.includes(f.file_name) || f.source === 'email' || f.source === 'techpilot' || !isOwnFlatPattern(f.file_name, f.file_type, [...near.map((x) => x.file_name), ...named])) return true;
    const here = folder(f), added = here !== null && UUID_FOLDER.test(here);
    if (here === null || (at >= 0 && here.replace(UUID_FOLDER, '') === '')) return false;
    const models = near.filter((x) => isOwnFlatPattern(f.file_name, f.file_type, [x.file_name]));
    if (!added && at >= 0 && (named.length === 0 ? models.length > 0 : isOwnFlatPattern(f.file_name, f.file_type, named))) return false;
    if (models.length === 0) return added && !near.some((x) => /\.(step|stp)$/i.test(x.file_name) && folder(x) === here);
    return models.every((m) => folder(m) !== null && folder(m) !== here);
  });
}

function materialOf(words: readonly unknown[]): Pick<PartFacts, 'material' | 'material_known' | 'material_named' | 'material_open'> {
  const all = words.map(text).filter(Boolean);
  // The form's own code comes first; its label is in the visitor's language.
  const open = /^not[- ]sure$/i.test(all[0] ?? '');
  const said = open ? [] : all.filter((w) => !NOT_SAID.has(w.toLowerCase()));
  const material = said.join(' ').slice(0, 200) || null;
  const known = material !== null && (isMetalName(material) || PLASTIC.test(material));
  return { material, material_known: known, material_named: known || (material !== null && !isVagueMaterial(material)), material_open: open };
}

function processOf(code: string, material: string | null, materialCode: string): string | null {
  const p = code.toLowerCase();
  if (NOT_SAID.has(p) || p === 'mixed') return null;
  if (p === 'sheet_metal') return 'sheet-metal';
  if (p === 'cnc') return 'cnc-milling';
  if (p === '3d-printing' && (materialCode === '3dp-metal' || (material !== null && isMetalName(material) && !PLASTIC.test(material)))) return '3d-printing-metal';
  return p;
}

function sizeOf(v: unknown): number[] | null {
  const d = rec(v);
  const size = [d.x, d.y, d.z].map(positive);
  return size.every((n): n is number => n !== null) ? size : null;
}

/** Attachment numbers a part names (original_values of a stored part, or a part of the extract). */
function refsOf(v: Rec): number[] {
  return Array.isArray(v.attachment_refs) ? v.attachment_refs.slice(0, 100).filter((n): n is number => typeof n === 'number') : [];
}

function filesOf(own: readonly string[], loose: readonly string[]): Pick<PartFacts, 'drawing' | 'model_3d'> {
  const names = own.some(isDrawingFile) ? own : [...own, ...loose];
  return { drawing: names.some(isDrawingFile), model_3d: names.some(isModel3d) };
}

/** The parts of a stored request; quality documents are no parts. */
function partsOf(raw: unknown): Rec[] {
  let list: unknown = raw;
  if (typeof list === 'string') {
    try {
      list = JSON.parse(list);
    } catch {
      list = [];
    }
  }
  return (Array.isArray(list) ? list : []).slice(0, PARTS_MAX).map(rec).filter((p) => docOfPart(p) === null);
}

/** Which stored file belongs to which part, by the names the visitor attached to each. */
function namedFiles(list: readonly Rec[]) {
  const names = list.map((p) => new Set(namesOf(p)));
  const partOf = (f: FactFile): number => (f.part_id ? list.findIndex((p) => p.id === f.part_id) : -1);
  /** The stored file is the one part `i` names. Two parts may name different files alike: each has its own then. */
  const isNamed = (f: FactFile, i: number): boolean => {
    if (!names[i].has(f.name)) return false;
    const at = partOf(f);
    return at < 0 || at === i || !names[at].has(f.name);
  };
  return { names, partOf, isNamed };
}

/** Per part the names of the files that were attached but never stored. */
function lostFiles(list: readonly Rec[], files: readonly FactFile[]): string[][] {
  const { names, partOf, isNamed } = namedFiles(list);
  const stored = files.map((f) => f.name);
  const extra = files.filter((f) => !list.some((_, i) => isNamed(f, i)) && !isOwnFlatPattern(f.name, null, stored));
  const lost = names.map((own, i) => {
    const gone = [...own].filter((n) => !files.some((f) => f.name === n && isNamed(f, i)));
    return extra.filter((f) => partOf(f) === i).length >= gone.length ? [] : gone;
  });
  const loose = extra.filter((f) => partOf(f) < 0).length;
  return loose > 0 && loose >= lost.flat().length ? lost.map(() => []) : lost;
}

/** Names of all files that were attached to a request but never stored, each once. */
export function filesNotStored(partsDetails: unknown, files: readonly FactFile[]): string[] {
  return [...new Set(lostFiles(partsOf(partsDetails), files).flat())];
}

/** Facts of a stored request (rfqs row, all its rfq_files, sizes from the CAD analysis when they are known). */
export function factsOfRequest(rfq: { country?: unknown; parts_details?: unknown }, files: readonly FactFile[] = [], sizes: readonly FileSize[] = []): RequestFacts {
  const list = partsOf(rfq.parts_details);
  const { isNamed } = namedFiles(list);
  const lost = lostFiles(list, files);
  const refs = list.map((p) => refsOf(rec(p.original_values)));
  const belongs = (f: FactFile, i: number): boolean =>
    (Boolean(f.part_id) && f.part_id === list[i].id) || isNamed(f, i) || Boolean(f.refs?.some((n) => refs[i].includes(n)));
  const shares = (f: FactFile, i: number): boolean => {
    if (!f.part_id || f.refs || refs[i].length === 0) return false;
    const first = list.findIndex((p) => p.id === f.part_id);
    return first >= 0 && first < i && refs[first].some((n) => refs[i].includes(n));
  };
  const loose = files.filter((f) => !list.some((_, i) => belongs(f, i))).map((f) => f.name);
  const country = text(rfq.country);
  return {
    country: NOT_SAID.has(country.toLowerCase()) ? null : country,
    parts: list.map((p, i) => {
      const ov = rec(p.original_values);
      const own = files.filter((f) => belongs(f, i));
      const shared = files.filter((f) => shares(f, i));
      const material = materialOf([ov.material, ov.materialLabel, ov.materialSubtypeLabel ?? ov.materialSubtype]);
      const quantity = positive(p.quantity);
      const old = isReplacementPart(p);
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
        ...filesOf([...own, ...shared].map((f) => f.name), loose),
        ...(lost[i].length ? { files_missing: lost[i] } : {}),
        ...(old ? { drawing: null, material_open: !material.material_named, ...(quantity === null ? { quantity_open: true as const } : {}) } : {}),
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
  const taken = new Set(list.flatMap(refsOf));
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
        ...filesOf(files.filter((f) => refsOf(p).includes(f.n)).map((f) => f.filename), loose),
      };
    }),
  };
}
