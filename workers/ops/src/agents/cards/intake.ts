// Intake cards of the rfq-intake Workflow: the confirmation card (verbs confirm_sheet_metal, confirm_cnc,
// confirm_mixed, not_rfq), its reminder, the follow-up card (kind reply_pick: attach_1 = attach to the matched RFQ,
// new_rfq = handle it as a new RFQ, ignore), and the notices without buttons (shadow result, mail not classified as
// an RFQ, follow-up attached to an RFQ, reply held while the quote agent is off, RFQ created).
//
// Rules
//   - Business fields only: RFQ number, company, country, language, masked sender, number of parts, file kinds,
//     process and confidence, customer status, flags. Never the e-mail body, a full address, the model's notes or a
//     token.
//   - Roadmap WP 2.2: the card shows what the model read, field by field with its confidence; a field below the threshold
//     says "check". Company, country and deadline have a line each; the contact and the VAT number are named without their value
//     when they are to be checked. One part has a line per field, several parts have a line each (READING_PARTS at most). These values
//     come from the mail: they are cut, and one that holds an address or a link is not shown. "Open drawing" leads to
//     the drawing beside the reading (/dashboard/rfq-inbox?email=<id>&file=<n>).
//   - The "Open" link of an intake card goes to the inbox row (/dashboard/rfq-inbox?email=<id>); the RFQ-created
//     notice links the RFQ page (/rfq/<rfq_id>).

import { INTAKE_ROUTES, type IntakeRoute } from '../../../../shared/src/business/intake-routes';
import { cardOpenUrl, maskEmail, type CardFlag, type CardV1 } from './index';

export const INTAKE_VERBS = ['confirm_sheet_metal', 'confirm_cnc', 'confirm_mixed', 'not_rfq'] as const;

/** Process chosen by a confirmation verb. */
export const VERB_PROCESS: Readonly<Record<string, 'sheet_metal' | 'cnc' | 'mixed'>> = Object.freeze({
  confirm_sheet_metal: 'sheet_metal',
  confirm_cnc: 'cnc',
  confirm_mixed: 'mixed',
});

const PROCESS_TEXT: Readonly<Record<string, string>> = { sheet_metal: 'sheet metal', cnc: 'CNC machining', mixed: 'sheet metal and CNC', other: 'other / unclear' };

const REASON_TEXT: Readonly<Record<string, string>> = {
  mode_shadow: 'shadow mode',
  mode_assist: 'assist mode',
  low_confidence: 'low confidence',
  process_uncertain: 'process uncertain',
  sender_not_authenticated: 'sender not authenticated',
  forwarded: 'forwarded by another mailbox',
  injection_suspected: 'instructions in the e-mail',
  no_customer_no_company: 'no customer and no company',
};

/** One value as the model read it. */
export interface ReadField {
  value: string | null;
  confidence: number;
}

/** What the model read of one part (every value short plain text). */
export interface PartReading {
  quantity: ReadField;
  material: ReadField;
  thickness: ReadField;
  finish: ReadField;
  tolerance: ReadField;
}

/** What the model read of the request as a whole. */
export interface RequestReading {
  company: ReadField;
  country: ReadField;
  deadline: ReadField;
  /** Contact fields and VAT number that were found: the name of the field and its confidence, never the value. */
  others: Array<{ label: string; confidence: number }>;
}

export const READING_PARTS = 5;

export interface IntakeCardInput {
  run_id: string;
  site_origin: string;
  inbound_email_id: string;
  /** 'rfq' or 'techpilot' (platform notification). */
  kind: 'rfq' | 'techpilot';
  company: string | null;
  country: string | null;
  language: string | null;
  /** maskEmail() of the From address (never the full address). */
  sender_masked: string | null;
  parts: number;
  file_kinds: string[];
  process: string;
  process_confidence: number;
  confidence: number;
  customer: 'existing' | 'new' | 'suggested';
  reasons: string[];
  dmarc_pass: boolean;
  injection_suspected: boolean;
  /** The mail comes from a supplier directory; the customer is the contact named in its text. */
  directory?: boolean;
  /** What the model read, part by part, and the threshold below which a value is marked. */
  reading?: PartReading[];
  request?: RequestReading;
  min_confidence?: number;
  /** Number of the attachment to open beside the reading (the first PDF or image), or null. */
  drawing?: number | null;
  /** Attachments that could not be read (encrypted or broken PDFs, rejected archive entries). */
  unreadable: number;
  /** Fit score and missing points (./fit.ts, roadmap WP 4.3). */
  fit?: CardV1['lines'];
}

function pct(n: number): string {
  return `${Math.round(Math.min(1, Math.max(0, n)) * 100)} %`;
}

function titleOf(prefix: string, i: Pick<IntakeCardInput, 'company' | 'country' | 'sender_masked'>): string {
  const who = i.company?.trim() || (i.sender_masked ? maskEmail(i.sender_masked) : 'unknown sender');
  return `${prefix} · ${who}${i.country ? ` (${i.country})` : ''}`;
}

function flagsOf(i: Pick<IntakeCardInput, 'dmarc_pass' | 'injection_suspected' | 'confidence' | 'reasons'>): CardFlag[] {
  const flags: CardFlag[] = [];
  if (!i.dmarc_pass) flags.push('dmarc_fail');
  if (i.injection_suspected) flags.push('injection_suspected');
  if (i.reasons.includes('low_confidence') || i.reasons.includes('process_uncertain')) flags.push('low_confidence');
  return flags;
}

const READ_FIELDS: ReadonlyArray<[keyof PartReading, string]> = [['quantity', 'Quantity'], ['material', 'Material'], ['thickness', 'Thickness'], ['finish', 'Finish'], ['tolerance', 'Tolerance']];

/** A value of the mail as the card may show it. */
function shown(value: string, max: number): string {
  if (/@|:\/\/|www\./i.test(value)) return 'see the inbox';
  return value.length > max ? `${value.slice(0, max - 1)}\u2026` : value;
}

/** 'S235JR (62 %, check)' */
function readText(f: ReadField, max: number, threshold: number): string {
  return `${shown(f.value ?? '', max)} (${pct(f.confidence)}${f.confidence < threshold ? ', check' : ''})`;
}

function requestLines(r: RequestReading, threshold: number): CardV1['lines'] {
  const line = (label: string, f: ReadField) => ({ label, value: f.value === null ? 'not found' : readText(f, 120, threshold) });
  const low = r.others.filter((o) => o.confidence < threshold);
  return [
    line('Company', r.company),
    line('Country', r.country),
    line('Deadline', r.deadline),
    ...(low.length ? [{ label: 'Check in the inbox', value: low.map((o) => `${o.label} (${pct(o.confidence)})`).join(', ') }] : []),
  ];
}

function readingLines(reading: readonly PartReading[], parts: number, threshold: number): CardV1['lines'] {
  const text = (f: ReadField, max: number): string => readText(f, max, threshold);
  if (reading.length === 0) return [{ label: 'Reading', value: 'no part found' }];
  if (reading.length === 1) return READ_FIELDS.map(([key, label]) => ({ label, value: reading[0][key].value === null ? 'not found' : text(reading[0][key], 120) }));
  const lines = reading.slice(0, READING_PARTS).map((p, n) => {
    const missing = READ_FIELDS.filter(([key]) => p[key].value === null).map(([, label]) => label.toLowerCase());
    const found = READ_FIELDS.filter(([key]) => p[key].value !== null).map(([key]) => `${key === 'quantity' ? 'qty ' : ''}${text(p[key], 24)}`);
    return { label: `Part ${n + 1}`, value: [found.join(', '), missing.length ? `not found: ${missing.join(', ')}` : ''].filter(Boolean).join('; ') };
  });
  if (parts > READING_PARTS) lines.push({ label: 'More parts', value: `${parts - READING_PARTS}, see the inbox` });
  return lines;
}

/** "Open drawing": the inbox row with the drawing open beside the reading. */
function drawingLink(i: IntakeCardInput): Pick<CardV1, 'link'> {
  return i.drawing ? { link: { label: 'Open drawing', url: `${cardOpenUrl(i.site_origin, i.run_id, i.inbound_email_id)}&file=${i.drawing}` } } : {};
}

function linesOf(i: IntakeCardInput): CardV1['lines'] {
  const lines: CardV1['lines'] = [
    { label: 'Source', value: i.directory ? 'directory enquiry' : i.kind === 'techpilot' ? 'platform notification' : 'e-mail' },
    { label: 'Sender', value: i.sender_masked ? maskEmail(i.sender_masked) : 'unknown' },
    { label: 'Language', value: i.language || 'unknown' },
    { label: 'Parts', value: String(i.parts) },
    { label: 'Files', value: i.file_kinds.length ? i.file_kinds.join(', ') : 'none' },
    { label: 'Process', value: `${PROCESS_TEXT[i.process] ?? i.process} (${pct(i.process_confidence)})` },
    { label: 'Confidence', value: pct(i.confidence) },
    { label: 'Customer', value: i.customer === 'existing' ? 'existing customer' : i.customer === 'suggested' ? 'new (similar customers found)' : 'new customer' },
  ];
  if (i.request) lines.push(...requestLines(i.request, i.min_confidence ?? 1));
  if (i.reading) lines.push(...readingLines(i.reading, i.parts, i.min_confidence ?? 1));
  if (i.fit) lines.push(...i.fit);
  if (i.unreadable > 0) lines.push({ label: 'Unreadable files', value: String(i.unreadable) });
  if (i.reasons.length) lines.push({ label: 'Why a check', value: i.reasons.map((r) => REASON_TEXT[r] ?? r).join(', ') });
  return lines;
}

/** The confirmation card (or its reminder). */
export function intakeCard(i: IntakeCardInput, o: { reminder?: boolean } = {}): CardV1 {
  return {
    v: 1,
    kind: 'intake',
    run_id: i.run_id,
    title: titleOf(o.reminder ? 'Reminder: new RFQ e-mail' : 'New RFQ e-mail', i),
    lines: linesOf(i),
    flags: flagsOf(i),
    allowed_verbs: [...INTAKE_VERBS],
    open_url: cardOpenUrl(i.site_origin, i.run_id, i.inbound_email_id),
    ...drawingLink(i),
  };
}

/** Shadow mode: what the agent would have done; no buttons. */
export function shadowCard(i: IntakeCardInput, needsCard: boolean): CardV1 {
  const lines = linesOf(i);
  lines.push({ label: 'Shadow result', value: needsCard ? 'would ask for confirmation' : 'would create the RFQ' });
  return { v: 1, kind: 'intake', run_id: i.run_id, title: titleOf('Shadow: RFQ e-mail', i), lines, flags: flagsOf(i), allowed_verbs: [], open_url: cardOpenUrl(i.site_origin, i.run_id, i.inbound_email_id), ...drawingLink(i) };
}

/** A mail the triage did not classify as an RFQ ('other'); no buttons. */
export function notRfqCard(i: { run_id: string; site_origin: string; inbound_email_id: string; sender_email: string | null; language: string | null; file_kinds: string[] }): CardV1 {
  return {
    v: 1,
    kind: 'intake',
    run_id: i.run_id,
    title: `E-mail in the RFQ mailbox, not an RFQ · ${i.sender_email ? maskEmail(i.sender_email) : 'unknown sender'}`,
    lines: [
      { label: 'Language', value: i.language || 'unknown' },
      { label: 'Files', value: i.file_kinds.length ? i.file_kinds.join(', ') : 'none' },
      { label: 'Next', value: 'check it in the inbox; choose "Quote request" there to handle it as one' },
    ],
    flags: [],
    allowed_verbs: [],
    open_url: cardOpenUrl(i.site_origin, i.run_id, i.inbound_email_id),
  };
}

/** A mail with its own route (roadmap WP 1.5); no buttons. next = one fixed sentence, never text of the mail. */
export function routedMailCard(i: { run_id: string; site_origin: string; inbound_email_id: string; route: IntakeRoute; sender_email: string | null; next: string }): CardV1 {
  return {
    v: 1,
    kind: 'intake',
    run_id: i.run_id,
    title: `${INTAKE_ROUTES[i.route]} · ${i.sender_email ? maskEmail(i.sender_email) : 'unknown sender'}`,
    lines: [{ label: 'Next', value: i.next }],
    flags: [],
    allowed_verbs: [],
    open_url: cardOpenUrl(i.site_origin, i.run_id, i.inbound_email_id),
  };
}

export interface RouteItemsCardInput {
  run_id: string;
  site_origin: string;
  inbound_email_id: string;
  route: IntakeRoute;
  sender_masked: string;
  count: number;
  /** Plural noun, e.g. 'tender notices'. */
  what: string;
  dmarc_pass: boolean;
  shadow?: boolean;
}

/** An alert mail whose entries wait for a yes before they are stored; in shadow mode without buttons. */
export function routeItemsCard(i: RouteItemsCardInput, o: { reminder?: boolean } = {}): CardV1 {
  return {
    v: 1,
    kind: 'intake',
    run_id: i.run_id,
    title: `${i.shadow ? 'Shadow: ' : o.reminder ? 'Reminder: ' : ''}${INTAKE_ROUTES[i.route]} · ${i.count} ${i.what}`,
    lines: [
      { label: 'Sender', value: i.sender_masked },
      i.shadow ? { label: 'Shadow result', value: 'nothing stored' } : { label: 'Next', value: 'open the mail to see them, then add them or ignore the mail' },
    ],
    flags: i.dmarc_pass ? [] : ['dmarc_fail'],
    allowed_verbs: i.shadow ? [] : ['add_items', 'ignore'],
    open_url: cardOpenUrl(i.site_origin, i.run_id, i.inbound_email_id),
  };
}

/** A follow-up mail attached to an existing RFQ; no buttons. */
export function attachedCard(i: { run_id: string; site_origin: string; inbound_email_id: string; rfq_number: string | null; sender_email: string | null; files: number; cad_jobs: number }): CardV1 {
  return {
    v: 1,
    kind: 'intake',
    run_id: i.run_id,
    title: `Follow-up mail attached to ${i.rfq_number ?? 'an RFQ'}`,
    lines: [
      { label: 'Sender', value: i.sender_email ? maskEmail(i.sender_email) : 'unknown' },
      { label: 'Files added', value: String(i.files) },
      { label: 'CAD jobs', value: String(i.cad_jobs) },
    ],
    flags: [],
    allowed_verbs: [],
    open_url: cardOpenUrl(i.site_origin, i.run_id, i.inbound_email_id),
  };
}

/** Verbs of the follow-up card; attach_1 is the matched RFQ (output.candidates[0]). */
export const FOLLOW_UP_VERBS = ['attach_1', 'new_rfq', 'ignore'] as const;

const RULE_TEXT: Readonly<Record<number, string>> = { 1: 'reply to our quote mail', 2: 'reply headers of the RFQ thread', 3: 'RFQ number in the subject' };

export interface FollowUpCardInput {
  run_id: string;
  site_origin: string;
  inbound_email_id: string;
  rfq_number: string | null;
  sender_masked: string | null;
  /** Reply attribution rule that matched (1-3). */
  rule: number;
  file_kinds: string[];
  /** RFQ-file attachments (CAD, PDF, images) the attach would add. */
  files: number;
  reasons: string[];
  dmarc_pass: boolean;
  injection_suspected: boolean;
}

function followUpLines(i: FollowUpCardInput): CardV1['lines'] {
  const lines: CardV1['lines'] = [
    { label: 'Sender', value: i.sender_masked ? maskEmail(i.sender_masked) : 'unknown' },
    { label: 'RFQ', value: i.rfq_number ?? 'RFQ without number' },
    { label: 'Matched by', value: RULE_TEXT[i.rule] ?? `rule ${i.rule}` },
    { label: 'Files', value: i.file_kinds.length ? `${i.files} (${i.file_kinds.join(', ')})` : 'none' },
  ];
  if (i.reasons.length) lines.push({ label: 'Why a check', value: i.reasons.map((r) => REASON_TEXT[r] ?? r).join(', ') });
  return lines;
}

function followUpFlags(i: FollowUpCardInput): CardFlag[] {
  const flags: CardFlag[] = [];
  if (!i.dmarc_pass) flags.push('dmarc_fail');
  if (i.injection_suspected) flags.push('injection_suspected');
  if (i.reasons.includes('low_confidence')) flags.push('low_confidence');
  return flags;
}

/** A mail that names an existing RFQ: attach it (files, CAD jobs, the open quote) only after a human confirms. */
export function followUpCard(i: FollowUpCardInput, o: { reminder?: boolean } = {}): CardV1 {
  return {
    v: 1,
    kind: 'reply_pick',
    run_id: i.run_id,
    title: `${o.reminder ? 'Reminder: ' : ''}Follow-up for ${i.rfq_number ?? 'an RFQ'}? · ${i.sender_masked ? maskEmail(i.sender_masked) : 'unknown sender'}`,
    lines: followUpLines(i),
    flags: followUpFlags(i),
    allowed_verbs: [...FOLLOW_UP_VERBS],
    open_url: cardOpenUrl(i.site_origin, i.run_id, i.inbound_email_id),
  };
}

/** Shadow mode on the follow-up path: what the agent would have done; no buttons. */
export function followUpShadowCard(i: FollowUpCardInput, needsCard: boolean): CardV1 {
  const lines = followUpLines(i);
  lines.push({ label: 'Shadow result', value: needsCard ? 'would ask before attaching' : 'would attach to the RFQ' });
  return {
    v: 1,
    kind: 'intake',
    run_id: i.run_id,
    title: `Shadow: follow-up for ${i.rfq_number ?? 'an RFQ'} · ${i.sender_masked ? maskEmail(i.sender_masked) : 'unknown sender'}`,
    lines,
    flags: followUpFlags(i),
    allowed_verbs: [],
    open_url: cardOpenUrl(i.site_origin, i.run_id, i.inbound_email_id),
  };
}

/** A reply that reached the RFQ mailbox while the quote agent is off: left for staff in the inbox; no buttons. */
export function replyHeldCard(i: { run_id: string; site_origin: string; inbound_email_id: string; sender_email: string | null }): CardV1 {
  return {
    v: 1,
    kind: 'intake',
    run_id: i.run_id,
    title: `Reply in the RFQ mailbox, quote agent off · ${i.sender_email ? maskEmail(i.sender_email) : 'unknown sender'}`,
    lines: [{ label: 'Next', value: 'check it in the inbox (marked for review)' }],
    flags: ['flag_off'],
    allowed_verbs: [],
    open_url: cardOpenUrl(i.site_origin, i.run_id, i.inbound_email_id),
  };
}

/** The RFQ was created; no buttons, the link opens the RFQ page. */
export function createdCard(i: { run_id: string; site_origin: string; rfq_id: string; rfq_number: string; company: string | null; country: string | null; parts: number; files: number; cad_jobs: number; quote_started: boolean; acknowledgement?: string }): CardV1 {
  const origin = i.site_origin.replace(/\/+$/, '');
  return {
    v: 1,
    kind: 'intake',
    run_id: i.run_id,
    title: `RFQ created · ${i.rfq_number} · ${i.company?.trim() || 'unknown company'}${i.country ? ` (${i.country})` : ''}`,
    lines: [
      { label: 'Parts', value: String(i.parts) },
      { label: 'Files', value: String(i.files) },
      { label: 'CAD jobs', value: String(i.cad_jobs) },
      { label: 'Quote draft', value: i.quote_started ? 'started' : 'not started (quote agent off)' },
      ...(i.acknowledgement ? [{ label: 'Mail to the customer', value: i.acknowledgement }] : []),
    ],
    flags: [],
    allowed_verbs: [],
    open_url: `${origin}/rfq/${encodeURIComponent(i.rfq_id)}`,
  };
}
