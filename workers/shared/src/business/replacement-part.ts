// "Part no longer available?" (roadmap WP 10.7): what the page sends, checked on the server, and what it means for staff
// and for the agents. Pure: the RPC, microns-ops, the page and the dashboard use it.
//
//   create_public_rfq with p_payload.replacement = { safety, rights, machine, quantity, urgency, can_post, note, files }
//     -> replacementOf() -> one part of the request and one row of replacement_requests
//
// Rules
//   - The safety question has no default: without 'yes', 'no' or 'unsure' the request is refused, and so is one without
//     the ticked confirmation about brand marks and protected parts. Nothing else is required beyond the e-mail address.
//   - 'yes' and 'unsure' mean needsPerson(): the request needs a drawing and a person's check, and no agent makes a
//     suggestion, a quote or a price for it (workers/ops/src/business/replacement.ts blocks them).
//   - Machine and note are free text of a visitor: control characters out, cut, shown as text; a model sees them only in
//     the delimited block every reader of requests already uses.
//   - The part carries original_values.source = REPLACEMENT_SOURCE; the ordinary form cannot set it (withoutSource()).
//   - A copy of the request (customer portal: a copy or a reorder) carries the mark but has no row of answers: the safety
//     answer is unknown there, so it needs a person. An edit of the part in the portal keeps the mark (keepSource()). When
//     only the items of an order are left, its text tells (isReplacementText()).

export const REPLACEMENT_FLAG = 'site.replacement_parts';
export const REPLACEMENT_SOURCE = 'replacement_part';
/** First line of the part's text; an order item keeps it. */
const PART_TITLE = 'Replacement part';
/** Second folder of the storage path of the page's photos: '<request number>/replacement-part/<file>'. */
export const REPLACEMENT_FOLDER = 'replacement-part';
/** The confirmation the visitor ticks (middleware/replacement-parts/i18n, `rights`). A new wording gets a new id. */
export const RIGHTS_VERSION = 'replacement_rights_v1';

/** Can a failure of this part hurt somebody? */
export const SAFETY_ANSWERS = { yes: 'Yes', no: 'No', unsure: 'Not sure' } as const;
export type SafetyAnswer = keyof typeof SAFETY_ANSWERS;

export const URGENCIES = { stopped: 'The machine stands still', soon: 'The part will fail soon', spare: 'As a spare' } as const;
export type Urgency = keyof typeof URGENCIES;

export const MACHINE_MAX = 200;
export const NOTE_MAX = 2000;
export const QUANTITY_MAX = 1_000_000;
/** Photos and files of one request. */
export const FILES_MAX = 10;

/** Sentences for staff (request page, mail, Telegram). */
export const URGENT_LABEL = 'Urgent: replacement part';
export const PERSON_LABEL = 'Needs a drawing and a person\'s check';
export const RIGHTS_LINE = 'Never copy brand marks, logos or protected parts: check the photos before you quote. The visitor confirmed that nothing protected is to be copied.';

export interface Replacement {
  safety: SafetyAnswer;
  machine: string;
  note: string;
  quantity: number | null;
  urgency: Urgency | null;
  can_post: boolean | null;
  files: string[];
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => v !== null && typeof v === 'object' && !Array.isArray(v);
const known = <T extends object>(list: T, v: unknown): v is keyof T & string => typeof v === 'string' && Object.prototype.hasOwnProperty.call(list, v);

/** Text of a visitor on one line, or with line breaks kept; cut by code point. */
function clean(v: unknown, max: number, lines = false): string {
  if (typeof v !== 'string') return '';
  // Control, zero-width and direction characters.
  const bad = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]+/g;
  const s = v.slice(0, max * 4).replace(/\r\n?/g, '\n').replace(bad, ' ');
  const text = (lines ? s.replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ')).trim();
  return [...text].slice(0, max).join('').trim();
}

/** The checked answers, or why the request is refused. */
export function replacementOf(raw: unknown): { ok: true; value: Replacement } | { ok: false; error: string } {
  if (!isRec(raw)) return { ok: false, error: 'replacement is not an object' };
  if (!known(SAFETY_ANSWERS, raw.safety)) return { ok: false, error: 'the safety question is not answered' };
  if (raw.rights !== true) return { ok: false, error: 'the confirmation about protected parts is missing' };
  const q = raw.quantity;
  return {
    ok: true,
    value: {
      safety: raw.safety,
      machine: clean(raw.machine, MACHINE_MAX),
      note: clean(raw.note, NOTE_MAX, true),
      quantity: typeof q === 'number' && Number.isInteger(q) && q > 0 && q <= QUANTITY_MAX ? q : null,
      urgency: known(URGENCIES, raw.urgency) ? raw.urgency : null,
      can_post: typeof raw.can_post === 'boolean' ? raw.can_post : null,
      files: (Array.isArray(raw.files) ? raw.files : []).slice(0, FILES_MAX).map((f) => clean(f, 200)).filter(Boolean),
    },
  };
}

/** The one part of the request. `id` comes from the browser so that it can link the files; anything else gets a new one. */
export function replacementPart(r: Replacement, o: { id: string; language: string | null; now: string }): Rec {
  const comments = [r.machine ? `Machine: ${r.machine}` : '', r.note].filter(Boolean).join('\n');
  return {
    id: o.id,
    description: [PART_TITLE, comments].filter(Boolean).join('\n'),
    quantity: r.quantity,
    unit_price: 0,
    total_price: 0,
    created_at: o.now,
    updated_at: o.now,
    original_values: { source: REPLACEMENT_SOURCE, comments, files: r.files, ...(o.language ? { language: o.language } : {}) },
  };
}

/** A failure may hurt somebody, or nobody knows: a drawing and a person first, no agent. */
export const needsPerson = (safety: unknown): boolean => safety !== 'no';

export const isReplacementPart = (part: unknown): boolean => isRec(part) && isRec(part.original_values) && part.original_values.source === REPLACEMENT_SOURCE;

/** Does the text of an order item come from a part of this page? */
export const isReplacementText = (text: unknown): boolean => typeof text === 'string' && text.trimStart().split(/\r?\n/)[0].trim() === PART_TITLE;

/** Is a part of this page among a stored parts_details value? Text that cannot be read counts when it names the mark. */
export function hasReplacementPart(parts: unknown): boolean {
  if (typeof parts === 'string') {
    try {
      return hasReplacementPart(JSON.parse(parts) ?? []);
    } catch {
      return parts.includes(REPLACEMENT_SOURCE);
    }
  }
  return Array.isArray(parts) && parts.some(isReplacementPart);
}

/** New original_values of an edited part, with the mark of the old one. */
export const keepSource = <T extends object>(old: unknown, values: T): T => (isReplacementPart(old) ? { ...values, source: REPLACEMENT_SOURCE } : values);

/** The parts of an ordinary payload without the mark of this page. */
export function withoutSource(parts: unknown): unknown {
  if (!Array.isArray(parts)) return parts;
  return parts.map((p) => {
    if (!isReplacementPart(p)) return p;
    const { source: _source, ...rest } = (p as { original_values: Rec }).original_values;
    return { ...(p as Rec), original_values: rest };
  });
}

/** One line of a stored row for staff: 'Safety question: Yes'. Unknown codes count as not answered. */
export function answerLines(row: { safety?: unknown; urgency?: unknown; can_post?: unknown }): Array<[string, string]> {
  const post = row.can_post === true || row.can_post === 1 ? 'Yes' : row.can_post === false || row.can_post === 0 ? 'No' : 'Not said';
  return [
    ['Can a failure of the part hurt somebody?', known(SAFETY_ANSWERS, row.safety) ? SAFETY_ANSWERS[row.safety] : 'Not answered'],
    ['How urgent', known(URGENCIES, row.urgency) ? URGENCIES[row.urgency] : 'Not said'],
    ['Old part can be posted', post],
  ];
}
