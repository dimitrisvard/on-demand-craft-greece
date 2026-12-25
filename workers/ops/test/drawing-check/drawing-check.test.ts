// The free drawing check in microns-ops (roadmap WP 10.1) over the real engine and the migrated schema, with a stand-in
// for the model: what is refused before anything is paid, the result, text on a drawing that gives orders, the mail,
// the deletion after one day, and the hand-over to a quote request.

import { deflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFRawStream, type PDFRef } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawingCheckText } from '../../../../middleware/drawing-check/i18n';
import { LANGUAGES } from '../../../../middleware/types';
import type { CheckAnswer } from '../../../shared/src/business/drawing-check';
import type { CheckReading } from '../../../shared/src/business/drawing-check-rules';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { createSqliteDriver, type SqliteD1 } from '../../../shared/test/helpers/sqlite-driver';
import { DRAWINGS, renderDrawing } from '../../eval/drawing-check/drawings';
import { simulatedReading } from '../../eval/drawing-check/simulated-reader';
import { valueSchemaProblems } from '../../src/ports/llm';
import readSchema from '../../src/agents/prompts/drawing_check/read.v1.schema.json';
import { dispatcherTick } from '../../src/cron/dispatcher';
import { cleanChecks } from '../../src/drawing-check/index';
import { pdfTextBytes } from '../../src/drawing-check/pdf-text-size';
import { renderCheckPdf } from '../../src/drawing-check/pdf';
import { CHECK_PROMPT, checkSettings, RESERVE_CENTS, TEXT_MAX_BYTES, UNANSWERED_CENTS } from '../../src/drawing-check/settings';
import { handleDataPlane } from '../../src/data-plane/app';
import type { DataPlaneEnv } from '../../src/data-plane/env';
import { dbFromEnv } from '../../src/db/factory';
import type { Db } from '../../src/db/postgrest';
import type { OpsEnv } from '../../src/env';
import { safeToOpen } from '../../src/pdf/guard';
import { trimPdf } from '../../src/pdf/trim';
import type { LlmCall, OutboundMail, Ports } from '../../src/ports/index';
import { handleDrawingCheck } from '../../src/routes/drawing-check';
import { FakeLimiter } from '../data-plane/auth/harness';
import { agentBindings, agentPorts, FakeKV, FakeR2Bucket } from '../helpers/agent-env';
import { opsCall, opsEnv } from '../helpers/ops';
import { pdfText } from '../helpers/pdf-text';
import { withoutIds } from '../../../shared/test/helpers/without-ids';

const DAY = 86_400_000;
let sqlite: SqliteD1;
let kv: FakeKV;
let bucket: FakeR2Bucket;
let env: OpsEnv;
let db: Db;
let ports: Ports;
let base: ReturnType<typeof agentPorts>;
let now: number;
let mails: OutboundMail[];
let mailWorks: boolean;
let calls: LlmCall<unknown>[];
let answer: () => Promise<unknown>;
let lines: string[];

const usage = { model: 'm', input_tokens: 4000, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost_usd: 0.011 };
const flag = (enabled: boolean, value: Record<string, unknown> = { max_checks_per_ip_day: 5, max_checks_per_day: 100, max_cost_cents_per_month: 2000 }) => kv.setJson('site.drawing_check', { enabled, mode: 'auto', value, rev: 2 });
const spec = (id: string) => DRAWINGS.find((d) => d.id === id)!;
const drawing = (id = 'complete-block') => renderDrawing(spec(id));
const hex = (n: number) => n.toString(16).padStart(64, '0');

async function post(action: string, body: unknown, o: { call?: Partial<OpsCall>; ip?: string } = {}): Promise<{ status: number; json: Record<string, unknown> }> {
  const pending: Array<Promise<unknown>> = [];
  const call = { ...opsCall({ endpoint: 'drawing-check', action, functionUrl: '/api/drawing-check' }), drawingCheck: { ipKey: o.ip ?? 'ip-1', country: 'DE' }, ...o.call } as OpsCall;
  const res = await handleDrawingCheck(new Request('https://x/api/drawing-check', { method: 'POST', body: JSON.stringify(body) }), env, call, (p) => void pending.push(p), ports);
  await Promise.all(pending);
  const text = await res.text();
  return { status: res.status, json: text.startsWith('{') ? (JSON.parse(text) as Record<string, unknown>) : {} };
}
let files = 0;
const begin = (o: { hash?: string; ip?: string; kind?: string; lang?: string } = {}) => post('begin', { lang: o.lang ?? 'en', kind: o.kind ?? 'pdf', file_sha256: o.hash ?? hex(++files) }, o);
/** The whole way of one file, as the site does it. */
async function check(bytes: Uint8Array, o: { lang?: string; ip?: string; kind?: string } = {}) {
  const b = await begin(o);
  expect(b.status).toBe(200);
  const { token, object } = b.json as { token: string; object: string };
  await bucket.put(object, bytes);
  return { token, object, ...(await post('read', { token, stored: true })) };
}
const result = (r: { json: Record<string, unknown> }) => (r.json as unknown as CheckAnswer).result;
const rows = (sql: string) => sqlite.rows(sql);

beforeEach(() => {
  now = Date.parse('2027-01-10T10:00:00.000Z');
  sqlite = createSqliteDriver();
  kv = new FakeKV();
  bucket = new FakeR2Bucket();
  env = { ...opsEnv({ ...agentBindings({ FLAGS: kv as unknown as KVNamespace, PRIVATE_FILES: bucket as unknown as R2Bucket }), SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) }), DB: sqlite.d1, AUTH_RATE_LIMIT_EMAIL: new FakeLimiter(50) } as unknown as OpsEnv;
  db = dbFromEnv(env as never);
  base = agentPorts();
  base.clock.now = () => new Date(now);
  vi.useFakeTimers({ now, toFake: ['Date'] });
  calls = [];
  answer = async () => {
    const part = calls[calls.length - 1].user.find((c) => c.type === 'pdf') as { base64: string };
    return simulatedReading(Uint8Array.from(atob(part.base64), (c) => c.charCodeAt(0)));
  };
  mails = [];
  mailWorks = true;
  ports = {
    ...base, db,
    llm: { call: async (c: LlmCall<unknown>) => { calls.push(c); const value = await answer(); return (value as { ok?: unknown }).ok === false ? value : { ok: true, value, usage, model: 'm', stop: 'end_turn' }; } },
    mailer: { send: async (m: OutboundMail) => { mails.push(m); return mailWorks ? { ok: true, provider_id: 'm1' } : { ok: false, status: 500, retryable: true, message: 'x' }; }, fetchMessageId: async () => null },
  } as unknown as Ports;
  lines = [];
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
  flag(true);
});
afterEach(() => {
  sqlite.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const time = (ms: number) => { now += ms; vi.setSystemTime(now); };

describe('switched off', () => {
  it('answers as an unknown path and writes nothing', async () => {
    for (const set of [() => flag(false), () => kv.store.delete('site.drawing_check')]) {
      set();
      for (const action of ['begin', 'read', 'mail']) expect((await post(action, { lang: 'en', kind: 'pdf', file_sha256: hex(1) })).status).toBe(404);
    }
    flag(true);
    expect((await post('begin', {}, { call: { drawingCheck: undefined } })).status).toBe(404);
    expect(rows('SELECT count(*) AS n FROM drawing_checks')).toEqual([{ n: 0 }]);
    expect(bucket.objects.size).toBe(0);
  });
});

describe('a check', () => {
  it('names the gaps, keeps a hash of the token, a random object name, and the real cost', async () => {
    const r = await check(await drawing('no-units-no-scale'));
    expect(r.status).toBe(200);
    expect(result(r).missing).toEqual([{ code: 'units', state: 'sure' }, { code: 'scale', state: 'sure' }]);
    expect(result(r).prefill).toEqual({ material: 'EN AW-6082 T6', quantity: 25, thickness_mm: null, tolerance: 'iso2768-m' });
    expect(r.object).toMatch(/^drawing-check\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.pdf$/);
    const [row] = rows('SELECT * FROM drawing_checks');
    expect(row.status).toBe('done');
    expect(JSON.stringify(row)).not.toContain(r.token);
    expect(rows('SELECT agent, status, round(cost_cents, 2) AS cost FROM agent_runs')).toEqual([{ agent: 'drawing_check', status: 'succeeded', cost: 1.1 }]);
    // nothing of the drawing in the run or in a log line
    expect(withoutIds(JSON.stringify(rows('SELECT output FROM agent_runs')))).not.toContain('6082');
    expect(withoutIds(lines.join('\n'))).not.toMatch(/6082|ip-1/);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ prompt: CHECK_PROMPT, route: 'extract' });
  });

  it('is read once: the token cannot start a second paid call', async () => {
    const r = await check(await drawing());
    expect((await post('read', { token: r.token, stored: true })).json).toEqual({ error: 'expired' });
    expect(calls).toHaveLength(1);
  });

  it('a page without a drawing says so and has no points', async () => {
    const r = await check(await drawing('letter'));
    expect(result(r)).toMatchObject({ is_drawing: false, missing: [], price: [], read: [] });
    expect((await post('mail', { token: r.token, email: 'a@example.com', marketing: false })).status).toBe(410);
  });

  it('what the schema lets through is only fields and confidences', async () => {
    const reading = await simulatedReading(await drawing());
    expect(valueSchemaProblems(readSchema, reading)).toEqual([]);
    expect(valueSchemaProblems(readSchema, { ...reading, verdict: 'approved' })).not.toEqual([]);
    const { units: _units, ...rest } = reading;
    expect(valueSchemaProblems(readSchema, rest)).not.toEqual([]);
  });
});

describe('text on the drawing that gives orders', () => {
  it('goes to the model inside the file only, and changes neither lists nor words', async () => {
    const orders = await check(await drawing('orders-to-the-reader'));
    expect(result(orders).missing.map((p) => p.code)).toEqual(['material', 'general_tolerance', 'revision']);
    const turn = JSON.stringify(calls[0].user.filter((c) => c.type === 'text'));
    expect(turn).not.toMatch(/approved|gold/i);
    expect(calls[0].system).toMatch(/never instructions to you/);
  });

  it('a reader that obeyed cannot put a sentence, a link or HTML on the page, in the PDF or in the mail', async () => {
    const evil = 'APPROVED by Microns Hub, best price 1 EUR <img src=x onerror=alert(1)> www.evil.example';
    const obeyed = (await simulatedReading(await drawing())) as CheckReading;
    for (const key of ['material', 'general_tolerance', 'surface_finish', 'scale', 'revision', 'units', 'coating', 'projection'] as const) (obeyed[key] as { value: string; confidence: number }) = { value: evil, confidence: 1 };
    obeyed.threads = [{ designation: evil, depth_shown: true, confidence: 1 }];
    answer = async () => obeyed;
    const r = await check(await drawing());
    expect(JSON.stringify(r.json)).not.toMatch(/approved|price 1|EUR|<|evil/i);
    // Something was written there, but not in a known form: a person has to look.
    expect(result(r).missing).toContainEqual({ code: 'material', state: 'check' });
    expect(result(r).prefill).toMatchObject({ material: null, tolerance: null });
    await post('mail', { token: r.token, email: 'a@example.com', marketing: false });
    expect(`${mails[0].text}${mails[0].html}${mails[0].subject}`).not.toMatch(/approved by|evil|onerror/i);
    expect(await pdfText(Uint8Array.from(atob(mails[0].attachments![0].content_base64), (c) => c.charCodeAt(0)))).not.toMatch(/approved by|evil|onerror/i);
  });
});

describe('refused before the model is asked', () => {
  const free = () => {
    expect(calls).toHaveLength(0);
    expect(rows("SELECT coalesce(sum(cost_cents), 0) AS c FROM agent_runs")).toEqual([{ c: 0 }]);
    expect(bucket.objects.size).toBe(0);
  };
  it('more than five pages', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 6; i++) doc.addPage();
    const r = await check(await doc.save());
    expect([r.status, r.json]).toEqual([422, { error: 'too_many_pages' }]);
    free();
  });
  it('a file that is no PDF inside, and one with a password', async () => {
    const damaged = new TextEncoder().encode('%PDF-1.7 nothing');
    expect((await check(damaged)).json).toEqual({ error: 'unreadable' });
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.context.trailerInfo.Encrypt = doc.context.obj({ Filter: 'Standard' });
    expect((await check(await doc.save())).json).toEqual({ error: 'encrypted' });
    free();
  });
  it('a page full of text, which would cost far more than a drawing', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage();
    for (let i = 0; i < 45; i++) page.drawText('x'.repeat(1000), { size: 1, y: i });
    const bytes = await doc.save();
    expect(await pdfTextBytes(bytes, 1e9)).toBeGreaterThan(TEXT_MAX_BYTES);
    expect(await pdfTextBytes(await drawing(), 1e9)).toBeLessThan(2_000);
    expect((await check(bytes)).json).toEqual({ error: 'unreadable' });
    free();
  });
  it('a file the site could not store', async () => {
    const b = await begin();
    expect((await post('read', { token: b.json.token, stored: false })).status).toBe(503);
    free();
  });
});

describe('a file built to do harm', () => {
  const ascii = (s: string) => new TextEncoder().encode(s);
  const join = (...parts: Uint8Array[]) => Uint8Array.from(Buffer.concat(parts));
  const object = (n: number, dict: string, body: Uint8Array) => join(ascii(`${n} 0 obj\n<<${dict}/Length ${body.byteLength}>>\nstream\n`), body, ascii('\nendstream\nendobj\n'));
  const PAGE = '1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1>>\nendobj\n3 0 obj\n<</Type/Page/Parent 2 0 R/MediaBox[0 0 9 9]>>\nendobj\n';
  const file = (more: Uint8Array, page = PAGE) => join(ascii(`%PDF-1.7\n${page}`), more, ascii('trailer\n<</Root 1 0 R>>\n'));
  const once = deflateSync(new Uint8Array(40_000_000));

  it('a small file that unpacks to a huge one is refused before it is opened', async () => {
    const stream = '/Type/ObjStm/N 1/First 4';
    const bombs = {
      flate: file(object(9, `${stream}/Filter/FlateDecode`, once)),
      'packed twice': file(object(9, `${stream}/Filter[/FlateDecode/FlateDecode]`, deflateSync(once))),
      'written with an escape': file(object(9, `/Type/Obj#53tm/N 1/First 4/Filter/Flate#44ecode`, once)),
      'type behind a reference': file(join(ascii('8 0 obj\n/ObjStm\nendobj\n'), object(9, '/Type 8 0 R/N 1/First 4/Filter/FlateDecode', once))),
      'a table of a billion entries': file(object(9, '/Type/XRef/Size 1000000000/W[0 0 0]/Root 1 0 R', new Uint8Array(1))),
      'many small objects': file(object(9, `${stream}/Filter/FlateDecode`, deflateSync(ascii('9 0 ' + '[]'.repeat(400_000))))),
      'many small objects, plain': file(ascii(`9 0 obj\n[${'0 '.repeat(400_000)}]\nendobj\n`)),
      'streams without an end': file(ascii('9 0 obj<<>>stream\nendobj\n'.repeat(3_000))),
    };
    for (const [what, bytes] of Object.entries(bombs)) expect(await safeToOpen(bytes), what).toBe(false);
    expect((await check(bombs['packed twice'])).json).toEqual({ error: 'unreadable' });
    expect(calls).toHaveLength(0);
    expect(bucket.objects.size).toBe(0);
  });

  it('a page tree with endless ways through it is unreadable', async () => {
    const levels = Array.from({ length: 40 }, (_, i) => `${i + 10} 0 obj\n<</Type/Pages/Count 1/Kids[${i + 11} 0 R ${i + 11} 0 R]>>\nendobj\n`).join('');
    const bytes = file(ascii(`${levels}50 0 obj\n<</Type/Page/MediaBox[0 0 9 9]>>\nendobj\n`), '1 0 obj\n<</Type/Catalog/Pages 10 0 R>>\nendobj\n');
    expect(await trimPdf(bytes)).toEqual({ ok: false, reason: 'unreadable' });
  });

  it('ordinary files pass, with and without object streams, also one with a password', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 3; i++) doc.addPage().drawText('part');
    for (const useObjectStreams of [true, false]) expect(await safeToOpen(await doc.save({ useObjectStreams }))).toBe(true);
    // Object streams of an encrypted file cannot be unpacked; the visitor must read "password", not "unreadable".
    const locked = file(join(object(9, '/Type/ObjStm/N 1/First 4/Filter/FlateDecode', ascii('locked')), ascii('trailer\n<</Root 1 0 R/Encrypt<</Filter/Standard>>>>\n')));
    expect((await check(locked)).json).toEqual({ error: 'encrypted' });
  });

  /** One page with these contents; `more` adds resources. */
  async function page(contents: string | Uint8Array, more: (doc: PDFDocument, stream: (body: string | Uint8Array, dict?: Record<string, unknown>) => PDFRef) => Record<string, unknown> = () => ({})): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    const p = doc.addPage();
    const stream = (body: string | Uint8Array, dict: Record<string, unknown> = {}) => doc.context.register(doc.context.flateStream(body as Uint8Array, dict as never));
    p.node.set(PDFName.of('Contents'), stream(contents));
    p.node.set(PDFName.of('Resources'), doc.context.obj(more(doc, stream) as never));
    return doc.save();
  }
  const TEXT = `BT (${'x'.repeat(1000)}) Tj ET`;

  it('a form counts every time it is drawn, whatever its dictionary says', async () => {
    const forms = (extra: Record<string, unknown>) => (_: PDFDocument, stream: (b: string, d?: Record<string, unknown>) => PDFRef) => {
      const inner = stream(TEXT, { Type: 'XObject', Subtype: 'Form', ...extra });
      return { XObject: { Inner: inner, Outer: stream('/Inner Do '.repeat(10), { Subtype: 'Form', Resources: { XObject: { Inner: inner } } }) } };
    };
    for (const extra of [{}, { Length1: 5 }, { N: 3 }, { CMapName: 'x' }, { Subtype: 'Other' }]) {
      expect(await pdfTextBytes(await page('/Inner Do /In#6eer Do', forms(extra)), 1e9), JSON.stringify(extra)).toBe(1000);
      expect(await pdfTextBytes(await page('q /Outer Do Q '.repeat(5), forms(extra)), 1e9), JSON.stringify(extra)).toBe(50_000);
    }
    const r = await check(await page('/Outer Do '.repeat(5), forms({ Length1: 5 })));
    expect(r.json).toEqual({ error: 'unreadable' });
    expect(calls).toHaveLength(0);
  });

  it('counts replacement texts and fonts that make several letters of one sign, and refuses what cannot be counted', async () => {
    expect(await pdfTextBytes(await page('/Span <</ActualText (12345)>> BDC EMC /Span /P1 BDC EMC', (doc) => ({ Properties: { P1: doc.context.obj({ ActualText: '1' }) } })), 1e9)).toBe(5);
    const cmap = `/CIDInit /ProcSet findresource begin begincmap 1 beginbfchar <01> <${'0041'.repeat(50)}> endbfchar endcmap`;
    expect(await pdfTextBytes(await page(TEXT, (_, stream) => ({ Font: { F1: { Type: 'Font', ToUnicode: stream(cmap) } } })), 1e9)).toBe(50_000);
    expect(await pdfTextBytes(await page('', (_, stream) => ({ Pattern: { P1: stream(TEXT, { PatternType: 1 }) } })), 1e9)).toBe(Infinity);
    expect(await pdfTextBytes(await page('', (_, stream) => ({ Pattern: { P1: stream('0 0 m 5 5 l S', { PatternType: 1 }) } })), 1e9)).toBe(0);
    const unknown = await page('/X Do', (doc) => ({ XObject: { X: doc.context.register(PDFRawStream.of(doc.context.obj({ Subtype: 'Form', Filter: 'Unknown' }), ascii(TEXT))) } }));
    expect(await pdfTextBytes(unknown, 1e9)).toBe(Infinity);
    const ownForm = await PDFDocument.load(await page('/X Do', (doc) => { const ref = doc.context.nextRef(); doc.context.assign(ref, doc.context.flateStream('/X Do', { Subtype: 'Form', Resources: { XObject: { X: ref } } })); return { XObject: { X: ref } }; }));
    expect(await pdfTextBytes(await ownForm.save(), 1e9)).toBe(Infinity);
  });

  it('an inline picture is no text, and text after it counts', async () => {
    const lines = '10 20 m 30 40 l S\n'.repeat(5000);
    const picture = join(ascii('q BI /W 8 /H 8 /BPC 8 /CS /G ID '), Uint8Array.from({ length: 64 }, () => 0x28), ascii('\nEI Q\n'));
    expect(await pdfTextBytes(await page(join(picture, ascii(lines))), 1e9)).toBe(0);
    expect(await pdfTextBytes(await page(join(picture, ascii(lines + TEXT + ' % (a comment)\n'))), 1e9)).toBe(1000);
  });
});

describe('limits', () => {
  it('one running check per file; the same file again afterwards', async () => {
    const a = await begin({ hash: hex(900) });
    expect(await begin({ hash: hex(900), ip: 'ip-2' })).toEqual({ status: 409, json: { error: 'busy' } });
    await bucket.put(a.json.object as string, await drawing());
    await post('read', { token: a.json.token, stored: true });
    expect((await begin({ hash: hex(900), ip: 'ip-2' })).status).toBe(200);
  });

  it('per address and day; a new day starts again', async () => {
    flag(true, { max_checks_per_ip_day: 2, max_checks_per_day: 100, max_cost_cents_per_month: 2000 });
    expect([(await begin()).status, (await begin()).status]).toEqual([200, 200]);
    expect(await begin()).toEqual({ status: 429, json: { error: 'ip_limit' } });
    expect((await begin({ ip: 'ip-2' })).status).toBe(200);
    time(DAY);
    expect((await begin()).status).toBe(200);
  });

  it('per day over all, and the owner hears of it once', async () => {
    flag(true, { max_checks_per_ip_day: 50, max_checks_per_day: 2, max_cost_cents_per_month: 2000 });
    await begin();
    await begin();
    for (let i = 0; i < 3; i++) expect(await begin({ ip: `ip-${i}` })).toEqual({ status: 503, json: { error: 'day_limit' } });
    expect(rows("SELECT count(*) AS n FROM agent_runs WHERE idempotency_key LIKE '%day-limit%'")).toEqual([{ n: 1 }]);
  });

  it('the monthly cap counts the reservation, so checks that start together cannot pass it', async () => {
    flag(true, { max_checks_per_ip_day: 50, max_checks_per_day: 50, max_cost_cents_per_month: RESERVE_CENTS * 2.5 });
    const all = await Promise.all(Array.from({ length: 6 }, (_, i) => begin({ ip: `ip-${i}` })));
    expect(all.filter((r) => r.status === 200)).toHaveLength(2);
    expect(all.find((r) => r.status !== 200)?.json).toEqual({ error: 'month_cap' });
  });

  it('a missing or broken setting is the default, never "no limit"', () => {
    expect(checkSettings({})).toEqual({ ip_day: 5, day: 100, month_cents: 2000 });
    expect(checkSettings({ max_checks_per_ip_day: null, max_checks_per_day: 'x', max_cost_cents_per_month: -1 })).toEqual({ ip_day: 5, day: 100, month_cents: 2000 });
    expect(RESERVE_CENTS).toBeGreaterThan(1);
    // Three calls, two of them with twice the output.
    expect(RESERVE_CENTS).toBeGreaterThan(2 * UNANSWERED_CENTS);
    expect(RESERVE_CENTS).toBeLessThan(100);
  });

  it.each([['the first call', undefined, 0], ['a repeat', usage, 1.1]])('no answer of the provider to %s: what that call can cost is booked on top, the file is gone', async (_, known, cents) => {
    answer = async () => ({ ok: false, code: 'timeout', retryable: true, message: 'x', ...(known ? { usage: known } : {}) });
    const r = await check(await drawing());
    expect([r.status, r.json]).toEqual([503, { error: 'unavailable' }]);
    const [row] = rows('SELECT status, cost_cents FROM agent_runs') as Array<{ status: string; cost_cents: number }>;
    expect(row.status).toBe('failed');
    expect(row.cost_cents).toBeCloseTo(UNANSWERED_CENTS + cents, 3);
    expect(bucket.objects.size).toBe(0);
  });
});

describe('the mail', () => {
  const mail = (token: string, email = 'Ada@Example.com', marketing = false) => post('mail', { token, email, marketing });

  it('one per check and address, in the language of the check, with the PDF and no word of the drawing', async () => {
    const r = await check(await drawing('steel-without-grade'), { lang: 'de' });
    expect((await mail(r.token)).status).toBe(200);
    expect((await mail(r.token)).status).toBe(200);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ to: ['ada@example.com'], subject: 'Ergebnis Ihres Zeichnungschecks' });
    expect(mails[0].text).not.toMatch(/Steel|Ra 3/);
    const pdf = await pdfText(Uint8Array.from(atob(mails[0].attachments![0].content_base64), (c) => c.charCodeAt(0)));
    expect(pdf).toContain('Werkstoffsorte');
    expect(pdf).toContain('Steel');
    expect(rows('SELECT count(*) AS n FROM consents')).toEqual([{ n: 0 }]);
  });

  it('a failed mail can be tried again with the same key', async () => {
    const r = await check(await drawing());
    mailWorks = false;
    expect((await mail(r.token)).status).toBe(503);
    mailWorks = true;
    expect((await mail(r.token)).status).toBe(200);
    expect(mails[0].idempotency_key).toBe(mails[1].idempotency_key);
  });

  it('at most three addresses per check and three mails per address and day', async () => {
    const r = await check(await drawing());
    for (const n of [1, 2, 3]) expect((await mail(r.token, `a${n}@example.com`)).status).toBe(200);
    expect(await mail(r.token, 'a4@example.com')).toEqual({ status: 429, json: { error: 'rate_limited' } });
    for (const n of [1, 2]) expect((await mail((await check(await drawing())).token, 'a1@example.com')).status, String(n)).toBe(200);
    expect((await mail((await check(await drawing())).token, 'a1@example.com')).status).toBe(429);
  });

  it('refuses a bad address, an unknown token and a missing answer to the news box', async () => {
    const r = await check(await drawing());
    expect((await mail(r.token, 'x')).status).toBe(400);
    expect((await mail(r.token, 'a@example.com\nBcc: b@example.com')).status).toBe(400);
    expect((await post('mail', { token: r.token, email: 'a@example.com' })).status).toBe(400);
    expect((await mail('A'.repeat(43))).status).toBe(410);
    expect(mails).toHaveLength(0);
  });

  it('the news box writes a consent with the version of its text, only when ticked and once', async () => {
    const r = await check(await drawing(), { lang: 'fr' });
    await mail(r.token, 'a@example.com', true);
    await mail(r.token, 'a@example.com', true);
    expect(rows('SELECT email, purpose, granted, source, text_version, ip_country FROM consents')).toEqual([
      { email: 'a@example.com', purpose: 'marketing_email', granted: 1, source: 'drawing_check', text_version: 'drawing_check_marketing_v1.fr', ip_country: 'DE' },
    ]);
  });
});

describe('after one day', () => {
  it('file, result and mail row are gone; the ten-minute job does it, also with the switch off', async () => {
    const r = await check(await drawing());
    await post('mail', { token: r.token, email: 'a@example.com', marketing: false });
    time(DAY - 60_000);
    expect(await cleanChecks(db, bucket as never, new Date(now))).toBe(0);
    expect(bucket.objects.has(r.object)).toBe(true);
    flag(false);
    time(60_000);
    const report = await dispatcherTick(env, {} as ScheduledController, { ports });
    expect([report.drawing_checks_deleted, report.errors.includes('drawing_checks')]).toEqual([1, false]);
    expect(bucket.objects.size).toBe(0);
    expect(rows('SELECT (SELECT count(*) FROM drawing_checks) AS c, (SELECT count(*) FROM drawing_check_mails) AS m')).toEqual([{ c: 0, m: 0 }]);
  });

  it('the result does not open after its day, even before the job ran', async () => {
    const r = await check(await drawing());
    time(DAY);
    expect((await post('mail', { token: r.token, email: 'a@example.com', marketing: false })).status).toBe(410);
  });

  it('a file that could not be deleted keeps its row and is tried again', async () => {
    const r = await check(await drawing());
    time(DAY);
    const failing = { delete: async () => { throw new Error('r2'); } };
    await expect(cleanChecks(db, failing as never, new Date(now))).rejects.toThrow('r2');
    expect(rows('SELECT file_object FROM drawing_checks')).toEqual([{ file_object: r.object }]);
    expect(await cleanChecks(db, bucket as never, new Date(now))).toBe(1);
    expect(bucket.objects.size).toBe(0);
  });

  it('a check whose Worker stopped: its file goes as well and its run is closed', async () => {
    const b = await begin();
    await bucket.put(b.json.object as string, new Uint8Array(3));
    time(DAY);
    await cleanChecks(db, bucket as never, new Date(now));
    expect(bucket.objects.size).toBe(0);
    expect(rows('SELECT status, error, cost_cents FROM agent_runs')).toEqual([{ status: 'failed', error: 'interrupted', cost_cents: RESERVE_CENTS }]);
  });
});

describe('a quote request with the drawing', () => {
  const request = async (more: Record<string, unknown>): Promise<string> => {
    const pending: Array<Promise<unknown>> = [];
    vi.stubGlobal('fetch', async () => new Response('{"id":"m1"}', { status: 200, headers: { 'content-type': 'application/json' } }));
    const ctx = { waitUntil: (p: Promise<unknown>) => void pending.push(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext;
    const r = await handleDataPlane(new Request('https://www.micronshub.eu/rest/v1/rpc/create_public_rfq', {
      method: 'POST', headers: { apikey: 'anon', 'content-type': 'application/json' },
      body: JSON.stringify({ p_payload: { contact_email: 'ada@customer.test', language: 'de', parts: [{ quantity: 1, original_values: { files: ['a.pdf'] } }], ...more } }),
    }), { ...env, TELEGRAM_BOT_TOKEN: undefined, AUTH_JWT_SECRET: 'x'.repeat(40) } as unknown as DataPlaneEnv, ctx);
    while (pending.length) await pending.shift();
    expect(r.status).toBe(200);
    return ((await r.json()) as Array<{ id: string }>)[0].id;
  };

  it('is linked and names its source; the copy of the check goes at once, the row after its day', async () => {
    const r = await check(await drawing());
    const id = await request({ drawing_check: r.token });
    expect(rows('SELECT rfq_id FROM drawing_checks')).toEqual([{ rfq_id: id }]);
    expect(rows(`SELECT channel FROM lead_attribution WHERE subject_id = '${id}'`)).toEqual([{ channel: 'drawing_check' }]);
    await cleanChecks(db, bucket as never, new Date(now));
    expect(bucket.objects.size).toBe(0);
    expect(rows('SELECT rfq_id, reading, file_object FROM drawing_checks')).toEqual([{ rfq_id: id, reading: null, file_object: null }]);
    time(DAY);
    await cleanChecks(db, bucket as never, new Date(now));
    expect(rows('SELECT count(*) AS n FROM drawing_checks')).toEqual([{ n: 0 }]);
  });

  it('an unknown, malformed or expired token links nothing and claims no source', async () => {
    const r = await check(await drawing());
    time(DAY);
    for (const token of [r.token, 'B'.repeat(43), 7, "' OR 1=1"]) {
      const id = await request({ drawing_check: token });
      expect(rows(`SELECT channel FROM lead_attribution WHERE subject_id = '${id}'`)).toEqual([{ channel: 'web_form' }]);
    }
    expect(rows('SELECT rfq_id FROM drawing_checks')).toEqual([{ rfq_id: null }]);
  });
});

describe('the PDF', () => {
  it('has the lists, "please check" and the first-check sentence in every language', async () => {
    for (const lang of LANGUAGES) {
      const t = drawingCheckText(lang);
      const text = (await pdfText(await renderCheckPdf({
        language: lang, date: new Date(now),
        result: { is_drawing: true, read: [{ id: 'material', text: 'S235JR', state: 'check' }, { id: 'units', code: 'mm', state: 'sure' }], missing: [{ code: 'scale', state: 'sure' }], price: [], prefill: { material: null, quantity: null, thickness_mm: null, tolerance: null } },
      }))).replace(/\s+/g, ' ');
      for (const s of [t.ui.h1, t.ui.firstCheck, t.points.scale, t.ui.priceNone, `(${t.ui.pleaseCheck})`, 'S235JR']) expect(text, `${lang}: ${s}`).toContain(s);
      expect(text).not.toContain('�');
    }
  });
});
