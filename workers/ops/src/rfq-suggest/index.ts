// Suggestions for web requests (roadmap WP 2.2): when a visitor left the material, the quantity or the tolerance of a
// part open and attached a drawing or a photo, the model reads the files and staff see its reading on the request page.
//
//   queueSuggestions()   job of the 10-minute dispatcher: finds such requests, sends agent-events 'rfq-suggest'
//   handleRfqSuggest()   the consumer: one run per request (agent 'rfq_suggest', key = RFQ id), one model call
//
// Rules
//   - Behind its own flag agent.rfq_suggest (seeded off) with its own monthly cap (value.max_cost_cents_per_month) and
//     daily cap (value.max_runs_per_day). Off = nothing is read, not even the request.
//   - It writes the suggestion only, to rfq_file_readings: one row per request, read by staff, deleted with the request and
//     after 90 days; a new reading replaces the old one. The request, its parts and its files are never changed, and nobody
//     gets a message.
//   - agent_runs and log lines carry ids, counts and codes, never a word the model read (PLAN rule 12).
//   - Nothing is paid twice: the run is marked ASKED right before the request leaves (LlmCall.beforeSend), and the mark goes only
//     when the provider refused without a cost. An error before that leaves no mark, so the next attempt asks. A retry that finds the reading closes the run with it; one that finds the mark alone closes it
//     'failed' (answer_lost). A call that ran into the time limit may have been billed, so it is not repeated.
//   - While the monthly cap is reached no run is opened, so the request is read once the cap allows it, as long as it is
//     younger than WINDOW_MS. A request above the daily cap stays without a suggestion.
//   - A retry that finds the flag off, the cap reached or nothing open any more closes the run of the first attempt
//     'skipped' with that reason. The first two (PAUSED) are taken up again under the same conditions as a new request.
//   - "Open" = empty, "Not sure", or the tolerance "as on the drawing" (openFields()). Only parts of the quote form count
//     (they carry original_values): rfqs.source is 'web' for requests and parts typed in by staff as well.
//   - Never for a replacement part that needs a person's check (business/replacement.ts).
//   - One message per tick: agent-events also carries the owner's decisions, and one reading can take minutes.
//   - Files: the visitor names file_path, so a path counts only under the prefix of this request (ownPath(), the rule of
//     the insert policy); nothing else in the storage can be read through it. How files are read: read.ts.
//   - The run waits until the files the form announced are stored, at most FILES_WAIT_MS.

import { UUID_RE } from '../../../shared/src/agent-api';
import { isAddedPart } from '../../../shared/src/business/quality-docs';
import { DEFAULT_TENANT_ID, readFlag } from '../agents/flags';
import { monthlyCapReached } from '../agents/monthly-cap';
import { selectPrompt } from '../agents/prompts/registry';
import { addUsage, applyDailyCap, checkpointRun, closeRun, EMPTY_USAGE, isFinal, openRun, usageFromRow } from '../agents/runs';
import { isPersonOnly, personOnly } from '../business/replacement';
import type { Db } from '../db/postgrest';
import { getRun, patchRun, type AgentRunRow } from '../db/repos/agent-runs';
import type { OpsEnv } from '../env';
import type { Ports } from '../ports/index';
import type { AgentEventV1 } from '../queues/messages';
import { MAX_FILE_BYTES, readDrawings, type DrawingFile, type DrawingReading, type EnteredPart } from './read';

export const SUGGEST_FLAG = 'agent.rfq_suggest' as const;
export const SUGGEST_AGENT = 'rfq_suggest' as const;
/** Requests younger than this are looked at. */
export const WINDOW_MS = 48 * 60 * 60_000;
export const MIN_AGE_MS = 3 * 60_000;
/** How long a request may wait for files the form announced. */
export const FILES_WAIT_MS = 15 * 60_000;
/** Messages per tick (144 a day; the daily cap is the lower limit). */
export const BATCH = 1;
/** Attempts of one message (queues/agent-events.ts). */
const LAST_ATTEMPT = 4;
const PAGE = 50;
const SCAN_PAGES = 10;
/** agent_runs.output.state while the model may have been asked and its answer is not stored. */
const ASKED = 'asked';
/** Reasons of a skipped run that is taken up again. */
const PAUSED: ReadonlySet<string> = new Set(['flag_off', 'monthly_cap']);
const READABLE = /\.(pdf|png|jpe?g|webp)$/i;

export type OpenField = 'material' | 'quantity' | 'tolerance';

/** What rfq_file_readings.reading holds (the request page reads it: src/components/rfq/SuggestionCard.tsx). */
export interface StoredSuggestion {
  v: 1;
  /** The open fields per part of the request (part = 1-based number). */
  open: Array<{ part: number; fields: OpenField[] }>;
  /** attachment_refs replaced by ids of rfq_files. */
  parts: Array<Omit<DrawingReading['parts'][number], 'attachment_refs'> & { file_ids: string[] }>;
  notes: string;
  injection_suspected: boolean;
  files_read: number;
  files_total: number;
}

interface RfqRow {
  id: string;
  tenant_id: string | null;
  rfq_number: string | null;
  source: string | null;
  parts_details: unknown;
  created_at: string;
}

interface FileRow {
  id: string;
  rfq_id: string;
  file_name: string | null;
  file_path: string | null;
  part_id: string | null;
  created_at: string;
}

type Raw = Record<string, unknown>;

function records(raw: unknown): Raw[] {
  let v = raw;
  if (typeof v === 'string') {
    try {
      v = JSON.parse(v);
    } catch {
      return [];
    }
  }
  return Array.isArray(v) ? v.map((p) => (p && typeof p === 'object' ? (p as Raw) : {})) : [];
}

/** True for a part of the quote form; a part typed in by staff has no original_values (attribution.ts channelOfRequest), and
 *  what a quote added (a quality document, the minimum order surcharge) is no part the visitor described. */
const fromForm = (p: Raw): boolean => Boolean(p.original_values) && typeof p.original_values === 'object' && !isAddedPart(p);
const values = (p: Raw): Raw => (fromForm(p) ? (p.original_values as Raw) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const unsure = (v: unknown): boolean => ['', 'not-sure'].includes(str(v).toLowerCase());

function quantityOf(p: Raw): number | null {
  const n = Number(p.quantity);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Pure: the fields a visitor left open, per part (parts without one and parts of staff are left out). */
export function openFields(partsDetails: unknown): StoredSuggestion['open'] {
  return records(partsDetails).flatMap((p, i) => {
    if (!fromForm(p)) return [];
    const ov = values(p);
    const fields: OpenField[] = [];
    if (unsure(ov.material) || ('materialSubtype' in ov && unsure(ov.materialSubtype))) fields.push('material');
    if (quantityOf(p) === null) fields.push('quantity');
    if (unsure(ov.tolerance) || str(ov.tolerance) === 'drawing') fields.push('tolerance');
    return fields.length ? [{ part: i + 1, fields }] : [];
  });
}

/** Pure: the parts as the visitor entered them; a line the quote added comes after them and is left out. */
export function enteredParts(partsDetails: unknown): EnteredPart[] {
  return records(partsDetails).filter((p) => !isAddedPart(p)).map((p, i) => {
    const ov = values(p);
    const label = (key: string): string => (unsure(ov[key]) ? '' : str(ov[`${key}Label`]) || str(ov[key]));
    return {
      n: i + 1,
      name: str(p.product_name) || str(p.name) || `Part ${i + 1}`,
      quantity: quantityOf(p),
      material: [label('material'), label('materialSubtype')].filter(Boolean).join(' '),
      tolerance: str(ov.tolerance) === 'drawing' ? '' : label('tolerance'),
      thickness: str(ov.thickness),
      comments: str(ov.comments),
    };
  });
}

/** Files the form announced (their names are stored with the parts before the uploads start). */
function announced(partsDetails: unknown): number {
  return records(partsDetails).reduce((n, p) => {
    const files = values(p).files;
    return n + (Array.isArray(files) ? files.length : 0);
  }, 0);
}

/** Pure: true when a stored path lies under this request: '<rfq id>/...' or '<rfq number>/...', no '..', no backslash. */
export function ownPath(path: string | null, rfq: { id: string; rfq_number: string | null }, numberIsUnique: boolean): boolean {
  if (!path || path.includes('\\') || path.split('/').some((s) => s === '' || s === '.' || s === '..')) return false;
  if (path.startsWith(`${rfq.id}/`)) return true;
  const number = rfq.rfq_number;
  return Boolean(number) && numberIsUnique && !number!.includes('/') && path.startsWith(`${number}/`);
}

/** True for a run that stopped for a reason that can pass. */
function isPaused(run: { status: string; error: string | null }): boolean {
  return run.status === 'skipped' && PAUSED.has(run.error ?? '');
}

/** The dispatcher job; answers the number of messages sent. */
export async function queueSuggestions(env: OpsEnv, ports: Ports, now: Date): Promise<number> {
  const tenant = env.AGENT_TENANT_ID || DEFAULT_TENANT_ID;
  const flag = await readFlag(env, SUGGEST_FLAG, tenant);
  if (!flag.enabled) return 0;
  const { db } = ports;
  const at = (ms: number) => new Date(now.getTime() - ms).toISOString();
  let sent = 0;
  let since = at(WINDOW_MS);
  const seen = new Set<string>();
  for (let page = 0; page < SCAN_PAGES; page++) {
    const rows = await db.select<RfqRow & Raw>('rfqs', {
      columns: 'id,tenant_id,parts_details,created_at',
      filters: [['source', 'eq', 'web'], ['tenant_id', 'eq', tenant], ['created_at', 'gte', since], ['created_at', 'lt', at(MIN_AGE_MS)]],
      order: [{ column: 'created_at', ascending: true }, { column: 'id', ascending: true }],
      limit: PAGE,
    });
    const fresh = rows.filter((r) => !seen.has(r.id));
    if (fresh.length === 0) return sent;
    for (const r of fresh) seen.add(r.id);
    const candidates = fresh.filter((r) => openFields(r.parts_details).length > 0);
    const blocked = await personOnly(db, candidates.map((r) => r.id));
    const open = candidates.filter((r) => !blocked.has(r.id));
    if (open.length > 0) {
      const ids = open.map((r) => r.id);
      const runs = await db.select<{ idempotency_key: string; status: string; error: string | null }>('agent_runs', { columns: 'idempotency_key,status,error', filters: [['agent', 'eq', SUGGEST_AGENT], ['idempotency_key', 'in', ids]], limit: PAGE });
      const done = new Set(runs.filter((r) => !isPaused(r)).map((r) => r.idempotency_key));
      const files = await db.select<FileRow & Raw>('rfq_files', { columns: 'id,rfq_id,file_name', filters: [['rfq_id', 'in', ids]], limit: 1000 });
      for (const r of open) {
        if (done.has(r.id)) continue;
        const own = files.filter((f) => f.rfq_id === r.id);
        if (!own.some((f) => READABLE.test(String(f.file_name)))) continue;
        if (own.length < announced(r.parts_details) && Date.parse(r.created_at) > now.getTime() - FILES_WAIT_MS) continue;
        // Asked once per tick and only when there is work: the check sends the notice of the month.
        if (sent === 0 && (await monthlyCapReached(env, ports, SUGGEST_FLAG, flag))) return 0;
        if (!env.AGENT_EVENTS) throw new Error('AGENT_EVENTS binding missing');
        await env.AGENT_EVENTS.send({ v: 1, type: 'rfq-suggest', rfq_id: r.id, tenant_id: tenant }, { contentType: 'json' });
        if (++sent >= BATCH) return sent;
      }
    }
    if (rows.length < PAGE) return sent;
    since = rows[rows.length - 1].created_at;
  }
  return sent;
}

type SuggestMessage = Extract<AgentEventV1, { type: 'rfq-suggest' }>;

/** The files of the request that may be read, those of parts with an open field first. */
async function filesOf(ports: Ports, rfq: RfqRow, open: StoredSuggestion['open']): Promise<Array<DrawingFile & { id: string }>> {
  const { db, blob } = ports;
  const rows = await db.select<FileRow & Raw>('rfq_files', { columns: 'id,rfq_id,file_name,file_path,part_id,created_at', filters: [['rfq_id', 'eq', rfq.id]], order: [{ column: 'created_at', ascending: true }, { column: 'id', ascending: true }], limit: 50 });
  const unique = rfq.rfq_number ? (await db.select('rfqs', { columns: 'id', filters: [['rfq_number', 'eq', rfq.rfq_number]], limit: 2 })).length === 1 : false;
  const partIds = records(rfq.parts_details).map((p) => str(p.id));
  const wanted = new Set(open.map((o) => o.part));
  return rows
    .filter((f) => READABLE.test(String(f.file_name)) && ownPath(f.file_path, rfq, unique))
    .map((f) => {
      const index = f.part_id ? partIds.indexOf(f.part_id) : -1;
      return { f, part: index >= 0 ? index + 1 : null };
    })
    .sort((a, b) => Number(b.part === null || wanted.has(b.part)) - Number(a.part === null || wanted.has(a.part)))
    .map(({ f, part }, i) => ({
      id: f.id,
      n: i + 1,
      name: String(f.file_name),
      part,
      load: async () => {
        const key = `rfq/${f.file_path}`;
        const head = await blob.head(key);
        if (!head || head.size > MAX_FILE_BYTES) return null;
        const object = await blob.get(key);
        return object ? new Uint8Array(await new Response(object.body).arrayBuffer()) : null;
      },
    }));
}

/** Pure: the stored form; cleanReading() has limited its parts and texts. */
export function storedSuggestion(reading: DrawingReading, open: StoredSuggestion['open'], files: ReadonlyArray<{ n: number; id: string }>, read: number): StoredSuggestion {
  const ids = new Map(files.map((f) => [f.n, f.id]));
  return {
    v: 1,
    open: open.slice(0, 50),
    parts: reading.parts.map(({ attachment_refs, ...p }) => ({ ...p, file_ids: attachment_refs.flatMap((n) => ids.get(n) ?? []) })),
    notes: reading.notes,
    injection_suspected: reading.injection_suspected,
    files_read: read,
    files_total: files.length,
  };
}

/** Pure: what the run says about a reading. */
const counts = (s: StoredSuggestion) => ({ parts: s.parts.length, open_parts: s.open.length, files_read: s.files_read, files_total: s.files_total, injection_suspected: s.injection_suspected });

async function storedReading(db: Db, rfqId: string): Promise<StoredSuggestion | null> {
  const rows = await db.select<{ reading: StoredSuggestion | null }>('rfq_file_readings', { columns: 'reading', filters: [['rfq_id', 'eq', rfqId]], limit: 1 });
  return rows[0]?.reading ?? null;
}

/** Closes a run whose earlier attempt has asked the model already; null = it has not, so the caller goes on. */
async function settleAsked(db: Db, row: AgentRunRow, rfqId: string): Promise<'suggested' | 'failed' | null> {
  if (row.output?.state !== ASKED) return null;
  const reading = await storedReading(db, rfqId);
  await closeRun(db, row.id, reading ? { status: 'succeeded', output: counts(reading) } : { status: 'failed', error: 'answer_lost', output: null }, usageFromRow(row));
  return reading ? 'suggested' : 'failed';
}

async function loadRfq(db: Db, id: string): Promise<RfqRow | null> {
  const rows = await db.select<RfqRow & Raw>('rfqs', { columns: 'id,tenant_id,rfq_number,source,parts_details,created_at', filters: [['id', 'eq', id]], limit: 1 });
  return rows[0] ?? null;
}

/** One message of the queue; a thrown error is tried again. */
export async function handleRfqSuggest(env: OpsEnv, ports: Ports, m: SuggestMessage, attempts: number): Promise<string> {
  if (!UUID_RE.test(m.rfq_id ?? '') || !UUID_RE.test(m.tenant_id ?? '')) return 'bad_input';
  const { db } = ports;
  const flag = await readFlag(env, SUGGEST_FLAG, m.tenant_id);
  // Nothing to do (any more): a retry also closes the run its first attempt opened.
  const stop = async (reason: 'flag_off' | 'not_needed' | 'monthly_cap'): Promise<string> => {
    if (attempts > 1) await closeOpenRun(db, m.rfq_id, { status: 'skipped', error: reason });
    return reason;
  };
  if (!flag.enabled) return stop('flag_off');
  const rfq = await loadRfq(db, m.rfq_id);
  const open = rfq?.source === 'web' ? openFields(rfq.parts_details) : [];
  if (!rfq || open.length === 0 || (await isPersonOnly(db, rfq.id))) return stop('not_needed');
  if (await monthlyCapReached(env, ports, SUGGEST_FLAG, flag)) return stop('monthly_cap');

  const prompt = selectPrompt('rfq_suggest.extract', flag);
  const run = await openRun(db, { agent: SUGGEST_AGENT, trigger: 'queue', idempotency_key: rfq.id, subject_type: 'rfq', subject_id: rfq.id, prompt_version: prompt, tenant_id: m.tenant_id });
  const row = run.created ? null : await getRun(db, run.run_id);
  const paused = row !== null && isPaused(row);
  if (isFinal(run.status) && !paused) return 'exists';
  // A second message of the same request while the first is being read.
  if (!run.created && !paused && attempts === 1) return 'running';
  if (row && !paused) {
    const settled = await settleAsked(db, row, rfq.id);
    if (settled) return settled;
  }
  if (paused) {
    // A run that has spent nothing counts in the day and month it is taken up again.
    const spent = Number(row.llm_calls) > 0;
    await patchRun(db, run.run_id, { status: 'running', error: null, finished_at: null, prompt_version: prompt, ...(spent ? {} : { started_at: ports.clock.now().toISOString() }) });
  }
  if ((run.created || paused) && (await applyDailyCap(env, ports, { run_id: run.run_id, agent: SUGGEST_AGENT, flag }))) return 'daily_cap';
  let acc = row ? usageFromRow(row) : { ...EMPTY_USAGE, by_step: {} };

  const files = await filesOf(ports, rfq, open);
  // Written right before the first request: a file that cannot be loaded or a gateway without an address leaves no mark.
  let marked = false;
  const beforeSend = async (): Promise<void> => {
    if (marked) return;
    await checkpointRun(db, run.run_id, acc, { output: { state: ASKED } });
    marked = true;
  };
  const llm: Ports['llm'] = { call: (c) => ports.llm.call({ ...c, beforeSend }) };
  const r = await readDrawings({ llm }, { parts: enteredParts(rfq.parts_details), files, prompt, meta: { agent: SUGGEST_AGENT, run_id: run.run_id, tenant_id: m.tenant_id, step: 'extract' } });
  if (r.status === 'nothing_readable') {
    await closeRun(db, run.run_id, { status: 'skipped', error: 'no_readable_file', output: { files_total: files.length } }, acc);
    return 'no_readable_file';
  }
  if (r.status === 'failed') {
    const paid = r.failure.usage !== undefined || r.failure.code === 'timeout';
    if (r.failure.usage) acc = addUsage(acc, r.failure.usage, 'extract');
    if (!paid && (r.failure.retryable || r.failure.code === 'budget') && attempts < LAST_ATTEMPT) {
      await checkpointRun(db, run.run_id, acc, { output: null });
      throw new Error(`llm_unavailable: ${r.failure.code}`);
    }
    await closeRun(db, run.run_id, { status: 'failed', error: `llm_${r.failure.code}`, output: null }, acc);
    return 'failed';
  }
  acc = addUsage(acc, r.result.usage, 'extract');
  const reading = storedSuggestion(r.reading, open, files, r.read.length);
  // The cost first, so that it is kept when one of the next two writes fails. The answer is paid for: a second try to store it.
  await checkpointRun(db, run.run_id, acc).catch(() => {});
  const store = () => db.insert('rfq_file_readings', { rfq_id: rfq.id, reading, created_at: ports.clock.now().toISOString() }, { onConflict: ['rfq_id'], ignoreDuplicates: false });
  // A fixed error: that of a database may repeat the row, and the consumer logs it.
  await store().catch(store).catch(() => { throw new Error('reading_not_stored'); });
  await closeRun(db, run.run_id, { status: 'succeeded', output: counts(reading) }, acc);
  return 'suggested';
}

/** Closes the run of a request when it is still 'running'; its cost stays on the row. Once the model was asked, the run is
 *  settled instead, so that it is never taken up again; for a request that needs no reading any more the outcome stands. */
async function closeOpenRun(db: Db, rfqId: string, outcome: { status: 'skipped' | 'failed'; error: string }): Promise<void> {
  const rows = await db.select<{ id: string; status: string }>('agent_runs', { columns: 'id,status', filters: [['agent', 'eq', SUGGEST_AGENT], ['idempotency_key', 'eq', rfqId]], limit: 1 });
  if (rows[0]?.status !== 'running') return;
  const row = await getRun(db, rows[0].id);
  if (row && outcome.error !== 'not_needed' && (await settleAsked(db, row, rfqId))) return;
  await closeRun(db, rows[0].id, { ...outcome, output: null }, row ? usageFromRow(row) : { ...EMPTY_USAGE, by_step: {} });
}

/** The last attempt threw: the run does not stay 'running'. */
export async function failRfqSuggest(ports: Ports, m: SuggestMessage): Promise<void> {
  await closeOpenRun(ports.db, m.rfq_id, { status: 'failed', error: 'suggest_failed' });
}
