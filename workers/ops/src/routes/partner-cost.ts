// Partner cost link (roadmap WP 4.1) in microns-ops.
//
//   POST /api/agent/partner-cost      staff session (gate AG-8): PartnerCostBody
//        load     what can be asked for a request, and what was asked and answered
//        ask      stores the request and mails the partner (the button "Send" of the dialog)
//        cancel   closes the link; a cost that came no longer counts
//        sample   ADMIN: the address of the page with invented data
//        margin, save_margin   ADMIN: the margin on a partner's cost and the minimum order value (partner-cost/margin.ts)
//   /partner-cost-page/<token>[/file/<n>]   the page itself. The site hands /partner/cost/<token> over as principal
//        ANON (workers/site/src/partner-cost.ts); nothing else routes here.
//        GET, HEAD   the form (?lang=<language>), or a file of it
//        POST        the answer; 303 back to the page, 422 with the values kept when a field is wrong
//
// Rules
//   - A wrong token answers 404 without a body text: the site then serves what it served there before.
//   - Flag off, withdrawn, expired, or the partner no longer active: 410 and a page that says so, without the request. The sample works with the flag
//     off, reads no row and stores nothing.
//   - A photo leaves without position, device and time data, whatever way it came in, with the type its bytes say
//     (shared/src/storage/pictures.ts). One that cannot be read is not shown.
//   - A file is named by its number on the page, never by a key; only pictures and PDFs open in the browser.
//   - Nothing here logs a token, an address, a file or a value.

import type { Context, Hono } from 'hono';
import { isPartnerCostBody, PARTNER_COST_ADMIN_OPS, PARTNER_LANGUAGES, PARTNER_LINK_DAYS, type PartnerFile } from '../../../shared/src/business/partner-cost';
import type { AgentApiError } from '../../../shared/src/agent-api';
import { configError } from '../../../shared/src/http/env-check';
import { jsonResponse } from '../../../shared/src/http/json';
import { cleanPicture, isPictureName, MAX_PICTURE_BYTES, pictureBody } from '../../../shared/src/storage/pictures';
import { ConfigMissingError } from '../agents/config';
import { DEFAULT_TENANT_ID } from '../agents/flags';
import { isUncheckedUnfold } from '../cad/result';
import type { CadResultV1 } from '../cad/types';
import { getPartnerCost } from '../db/repos/partner-costs';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { formValues, readAnswers, valuesOf, type FormErrors, type FormValues } from '../partner-cost/form';
import { closedPage, costPage, PAGE_HEADERS, pageFiles, type PageInput } from '../partner-cost/page';
import { loadMargin, saveMargin } from '../partner-cost/margin';
import { SAMPLE_CONTENT, sampleFile } from '../partner-cost/sample';
import { ask, cancel, isOpen, linkEnabled, loadState, partnerActive, submit } from '../partner-cost/service';
import { linkExpiry, pageLanguage } from '../partner-cost/texts';
import { PARTNER_COST_PATH, partnerUrl, readPartnerToken } from '../partner-cost/token';
import { makePorts, type Ports } from '../ports/index';

export const PARTNER_PAGE_ROUTE = '/partner-cost-page/*';
export const PARTNER_PAGE_ACTION = 'partner-page';
const BODY_MAX_BYTES = 262_144;

const answer = (status: number, body: unknown) => jsonResponse(status, body, { 'Cache-Control': 'no-store' });
const refuse = (status: number, error: AgentApiError, needs?: string[]) => answer(status, needs ? { error, needs } : { error });

// ----- staff -----

export async function handlePartnerCost(c: Context<OpsHono>, ports: Ports): Promise<Response> {
  const principal = c.var.call.principal;
  if (principal.class !== 'STAFF' && principal.class !== 'ADMIN') return refuse(403, 'forbidden');
  const text = await c.req.text();
  if (new TextEncoder().encode(text).length > BODY_MAX_BYTES) return refuse(413, 'payload_too_large');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return refuse(400, 'bad_request');
  }
  if (!isPartnerCostBody(body)) return refuse(400, 'bad_request');
  if (PARTNER_COST_ADMIN_OPS.includes(body.op) && principal.class !== 'ADMIN') return refuse(403, 'forbidden');
  try {
    switch (body.op) {
      case 'load': {
        const state = await loadState(c.env, ports, body.rfq_id);
        return state ? answer(200, state) : refuse(404, 'not_found');
      }
      case 'sample':
        return answer(200, { v: 1, ok: true, url: await partnerUrl(c.env, { kind: 'sample' }) });
      case 'margin':
        return answer(200, await loadMargin(ports, c.env.AGENT_TENANT_ID || DEFAULT_TENANT_ID));
      case 'save_margin': {
        const saved = await saveMargin(ports, c.env.AGENT_TENANT_ID || DEFAULT_TENANT_ID, principal.uid ?? null, body);
        return saved === 'stale' ? refuse(409, 'stale') : answer(200, saved);
      }
      case 'cancel': {
        const done = await cancel(ports, body.id);
        return done ? answer(200, done) : refuse(404, 'not_found');
      }
      case 'ask': {
        const r = await ask(c.env, ports, body, principal.uid ?? null);
        if (r.ok) return answer(200, r.done);
        if (r.error === 'needs_first') return refuse(409, 'needs_first', r.needs);
        return refuse(r.error === 'not_found' ? 404 : r.error === 'flag_off' ? 409 : 400, r.error);
      }
    }
  } catch (error) {
    if (error instanceof ConfigMissingError) return configError(LOG_PREFIX, error.names);
    throw error;
  }
}

// ----- the page -----

const html = (status: number, body: string) => new Response(body, { status, headers: PAGE_HEADERS });
const gone = () => new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });

const INLINE: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' };

/** Headers of a file. The type comes from our own name of it, never from what the uploader claimed. */
function fileHeaders(file: PartnerFile, type?: string): Record<string, string> {
  const inline = file.kind === 'other' ? undefined : (type ?? INLINE[file.name.slice(file.name.lastIndexOf('.') + 1)]);
  return {
    'Content-Type': inline ?? 'application/octet-stream',
    'Content-Disposition': inline ? 'inline' : `attachment; filename="${file.name}"`,
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    // The page itself shows a PDF in a frame. A sandbox would stop the PDF viewer, so only pictures get one.
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'${file.kind === 'pdf' ? '' : '; sandbox'}`,
  };
}

async function serveFile(ports: Ports, files: readonly PartnerFile[], n: number, sample: boolean): Promise<Response> {
  const file = files[n - 1];
  if (!file) return gone();
  if (sample) {
    const s = sampleFile(file.key);
    return s ? new Response(s.body, { headers: fileHeaders(file, s.type) }) : gone();
  }
  // The list of a request is kept as it was asked: a pattern nobody checked may be on one from before (cad/result.ts).
  const job = /^cad\/([0-9a-f-]{36})\/output\//.exec(file.key)?.[1];
  if (job) {
    const [row] = await ports.db.select<{ result: CadResultV1 | null }>('cad_jobs', { columns: 'result', filters: [['id', 'eq', job]], limit: 1 });
    if (!row || isUncheckedUnfold(row.result)) return gone();
  }
  const object = await ports.blob.get(file.key);
  if (!object) return gone();
  if (isPictureName(file.name)) {
    const picture = object.size <= MAX_PICTURE_BYTES ? cleanPicture(new Uint8Array(await new Response(object.body).arrayBuffer())) : null;
    if (!picture?.ok) return gone();
    const headers = picture.kind === 'heic' ? fileHeaders({ ...file, kind: 'other' }) : fileHeaders({ ...file, kind: 'image' }, picture.type);
    return new Response(pictureBody(picture.chunks), { headers: { ...headers, 'Content-Length': String(picture.size) } });
  }
  return new Response(object.body, { headers: { ...fileHeaders(file), 'Content-Length': String(object.size) } });
}

export async function partnerPage(request: Request, env: OpsEnv, ports: Ports): Promise<Response> {
  const url = new URL(request.url);
  const m = /^\/partner-cost-page\/([^/]+)(?:\/file\/(\d{1,3}))?$/.exec(url.pathname);
  const method = request.method;
  if (!m || !env.AGENT_APPROVAL_SECRET || !['GET', 'HEAD', 'POST'].includes(method)) return gone();
  const link = await readPartnerToken(env.AGENT_APPROVAL_SECRET, m[1]);
  if (!link) return gone();
  const now = ports.clock.now();
  const row = link.kind === 'request' ? await getPartnerCost(ports.db, link.id) : null;
  const asked = url.searchParams.get('lang');
  const page: PageInput = {
    path: `${PARTNER_COST_PATH}${m[1]}`,
    language: pageLanguage(asked && PARTNER_LANGUAGES.includes(asked) ? asked : row?.language),
    sample: link.kind === 'sample',
  };
  if (link.kind === 'request' && (!row || !isOpen(row, now) || !(await linkEnabled(env, row.tenant_id)) || !(await partnerActive(ports, row)))) return html(410, closedPage(page));
  const content = row ? row.content : SAMPLE_CONTENT;
  if (m[2] !== undefined) return method === 'POST' ? gone() : serveFile(ports, pageFiles(content), Number(m[2]), page.sample);

  const show = (status: number, state: 'open' | 'thanks' | 'answered' | 'again', values: FormValues, errors: FormErrors = {}) =>
    html(status, costPage({ ...page, content, expires_at: row ? new Date(row.expires_at) : linkExpiry(now, PARTNER_LINK_DAYS), values, errors, state }));

  if (method === 'POST') {
    const text = await request.text();
    if (text.length > BODY_MAX_BYTES) return show(413, 'again', {});
    const values = formValues(new URLSearchParams(text));
    const { answers, errors } = readAnswers(content.lines, values);
    if (Object.keys(errors).length > 0) return show(422, row?.status === 'answered' ? 'answered' : 'open', values, errors);
    if (!row) return show(200, 'thanks', values);
    if (!(await submit(env, ports, row, answers))) return show(409, 'again', values);
    // Back to a GET, so that a reload does not send the form again.
    return new Response(null, { status: 303, headers: { Location: `${page.path}?lang=${page.language}&sent=1`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' } });
  }
  const answered = row?.status === 'answered';
  const decimal = page.language === 'en' ? '.' : ',';
  return show(200, !answered ? 'open' : url.searchParams.get('sent') === '1' ? 'thanks' : 'answered', answered && row ? valuesOf(content.lines, row.answers, decimal) : {});
}

export function createPartnerPageHandler(portsFor: (env: OpsEnv) => Ports = (env) => makePorts(env)) {
  return async (c: Context<OpsHono>): Promise<Response> => {
    const { endpoint, action } = c.var.call;
    if (endpoint !== 'agent' || action !== PARTNER_PAGE_ACTION) return gone();
    return partnerPage(c.req.raw, c.env, portsFor(c.env));
  };
}

export function register(app: Hono<OpsHono>): void {
  app.all(PARTNER_PAGE_ROUTE, createPartnerPageHandler());
}
