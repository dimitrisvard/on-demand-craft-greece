// Shared by the tests of src/case-studies/: a delivered order on the migrated schema, an approved text, the flag and the
// answer page. Synthetic data only; the text is no legal text.

import { Hono } from 'hono';
import { CASE_STUDY_PATH, CASE_STUDY_SIZE_HEADER } from '../../../shared/src/business/case-studies';
import { decide } from '../../src/agents/decision';
import { createCaseStudyHandler } from '../../src/case-studies/page';
import type { OpsEnv, OpsHono } from '../../src/env';
import type { LlmCall, LlmFailure, LlmResult } from '../../src/ports/index';
import { FakeQueue, type FakeKV } from '../helpers/agent-env';
import { sample } from '../../../shared/test/helpers/pictures';
import { BASE, DAY, ORDER, RFQ, world, type World } from '../orders/helpers';

export * from '../orders/helpers';

/** A real picture with a position, a maker and a comment (HIDDEN...) in it. */
export const PICTURE = sample('jpeg');
export const TEXT_ID = 'case_study_test';
export const LINK_RE = new RegExp(`${BASE}${CASE_STUDY_PATH}[0-9a-f-]{36}\\.\\d{10}\\.[A-Za-z0-9_-]{43}`);
export const GOOD = {
  title: 'Turned and milled aluminium parts',
  text: 'A customer asked us for parts made of aluminium EN AW-6082. We made them by CNC milling in our usual way of working with metal.\n\nThe list below gives the facts of this order as the customer allowed us to show them.',
};

export interface CaseWorld extends World {
  translations: FakeQueue<unknown>;
  sitemaps: string[];
  calls: Array<LlmCall<unknown>>;
  answers: unknown[];
}

export function caseFlag(w: World, value: Record<string, unknown> = {}, enabled = true): void {
  (w.env.FLAGS as unknown as FakeKV).setJson('agent.case_studies', { enabled, mode: 'auto', value: { days: 21, text_id: TEXT_ID, ...value } });
}

export async function caseWorld(o: { deliveredDaysAgo?: number; text?: boolean } = {}): Promise<CaseWorld> {
  const w = await world();
  const translations = new FakeQueue<unknown>();
  const sitemaps: string[] = [];
  Object.assign(w.env, { TRANSLATIONS: translations, SITEMAP: { create: async (i: { id: string }) => void sitemaps.push(i.id) } });
  if (o.text !== false) {
    for (const language of ['en', 'fr']) await w.db.insert('case_study_texts', { id: `${TEXT_ID}.${language}`, text_id: TEXT_ID, language, title: `Conditions ${language}`, body: '# Part one\n\nTest <b>text</b>.', accept_label: `Accept ${language}`, rights_label: `Rights ${language}`, approved_at: '2026-12-01T00:00:00+00:00' });
  }
  await w.db.update('rfqs', { parts_details: [{ product_name: 'Bracket for Example GmbH', quantity: 5, original_values: { language: 'fr', process: 'cnc-milling', material: 'aluminium', materialLabel: 'Aluminium', materialSubtypeLabel: 'EN AW-6082 erika@example.test' } }] }, { filters: [['id', 'eq', RFQ]] });
  const now = w.clock.now().getTime();
  const delivered = new Date(now - (o.deliveredDaysAgo ?? 22) * DAY);
  await w.db.update('orders', { shipping_status: 'delivered', delivered_at: delivered.toISOString(), created_at: new Date(delivered.getTime() - 18 * DAY).toISOString() }, { filters: [['id', 'eq', ORDER]] });
  const out: CaseWorld = { ...w, translations, sitemaps, calls: [], answers: [GOOD] };
  w.ports.llm = {
    call: async <T,>(c: LlmCall<T>): Promise<LlmResult<T> | LlmFailure> => {
      out.calls.push(c as LlmCall<unknown>);
      const value = out.answers.length > 1 ? out.answers.shift() : out.answers[0];
      return { ok: true, value: value as T, usage: { input_tokens: 500, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost_usd: 0.004, model: 'm' }, model: 'm', stop: 'end_turn' } as LlmResult<T>;
    },
  } as never;
  caseFlag(w);
  return out;
}

export const studies = (w: World) => w.sqlite.rows('SELECT * FROM case_studies ORDER BY rowid') as Array<Record<string, unknown>>;
export const study = (w: World) => studies(w)[0];
export const drafts = (w: World, channel: string) => w.sqlite.rows(`SELECT * FROM drafts WHERE channel = '${channel}' ORDER BY rowid`) as Array<Record<string, unknown>>;
export const consents = (w: World) => w.sqlite.rows("SELECT email, purpose, granted, source, text_version FROM consents WHERE purpose = 'case_study' ORDER BY rowid");

/** Presses the button of the last card, then lets the consumer send what was approved. */
export async function press(w: World, code: 'ok' | 'rej', drain: (w: World) => Promise<void>): Promise<void> {
  const { token } = w.ports.telegram.cards.at(-1) as { token: string };
  const r = await decide(w.env as unknown as OpsEnv, w.ports, { channel: 'telegram', actor: 'telegram:4242', token, code });
  if (!r.ok) throw new Error(`not decided: ${JSON.stringify(r)}`);
  await drain(w);
}

export const linkOf = (w: World): string => LINK_RE.exec(w.ports.mailer.sent.at(-1)?.text ?? '')?.[0] ?? '';

export interface Form { [name: string]: string | File[] }
/** Opens the page, or posts a form to it as the site Worker would. */
export async function visit(w: World, url: string, form?: Form, headers: Record<string, string> = {}): Promise<{ status: number; html: string; headers: Headers }> {
  const app = new Hono<OpsHono>();
  app.all(`${CASE_STUDY_PATH}*`, createCaseStudyHandler(() => w.ports));
  let init: RequestInit = { headers };
  if (form) {
    const data = new FormData();
    for (const [k, v] of Object.entries(form)) if (Array.isArray(v)) for (const f of v) data.append(k, f); else data.append(k, v);
    const encoded = new Response(data);
    const bytes = await encoded.arrayBuffer();
    init = { method: 'POST', body: bytes, headers: { 'content-type': encoded.headers.get('content-type') ?? '', [CASE_STUDY_SIZE_HEADER]: String(bytes.byteLength), ...headers } };
  }
  const res = await app.request(new Request(url, init), undefined, w.env as unknown as OpsEnv);
  return { status: res.status, html: await res.text(), headers: res.headers };
}

export const photo = (bytes: Uint8Array, name = 'IMG_1.jpg'): File => new File([bytes as never], name, { type: 'image/jpeg' });
