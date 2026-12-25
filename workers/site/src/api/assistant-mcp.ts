// /api/assistants/mcp, /capabilities.json and /llms.txt on microns-site (roadmap WP 9.2): what AI assistants may read and
// the one thing they may do. The tool and its values: shared/src/business/assistant-quote.ts; limits a day, the request
// itself and the notices: microns-ops (workers/ops/src/assistant-quote/index.ts).
//
//   assistantToolEnabled(env)   flag site.ai_quote_tool. Off, missing or unreadable: the router goes on as if this file did
//                               not exist, so the first two are unknown addresses and /llms.txt is the file it always was.
//   handleAssistant(...)        answers the three addresses
//
// The MCP endpoint
//   - Public, no sign-in, no session: the revision 2026-07-28 has none (Streamable HTTP is POST only, every request carries
//     its version), and for the older revisions 2025-11-25 and 2025-06-18 none is given out. Mcp-Session-Id is ignored.
//     GET and DELETE: 405. Every answer is one JSON object, never a stream.
//   - Exactly one tool, request_quote. This file does not import, know or reach the staff MCP (microns-ops src/mcp/, its own
//     host name behind Cloudflare Access): another name is refused here, before microns-ops is asked.
//   - One JSON-RPC message per request. A batch (an array) is refused; only the revision 2025-03-26 had them.
//   - The Origin header, when a browser sends one, must be the site's own (protection against DNS rebinding, a MUST of the
//     specification); assistants call from a server and send none. No CORS header is ever sent.
//   - Order: method, Origin, content type, burst limit per network, size, JSON, message, version and headers, method, tool
//     name, values, second burst limit, microns-ops. A safeguard that is missing refuses (503).
//   - Limits per network are wide (messages 300, tool calls 30 a minute): an AI service sends for many people from few
//     addresses. The numbers a day are in microns-ops.
//   - A wrong value is a tool result with isError and sentences the assistant can act on. Any other failure is a code and a
//     fixed sentence, without detail. Log lines carry a code and the request id only.

import { ASSISTANT_MCP_PATH, NEXT_STEP, parseAssistantQuote, QUOTE_TOOL, QUOTE_TOOL_DEFINITION, type AssistantResult } from '../../../shared/src/business/assistant-quote';
import { isAllowedOrigin } from '../../../shared/src/http/cors';
import { jsonResponse } from '../../../shared/src/http/json';
import { formatLogLine } from '../../../shared/src/http/log';
import type { OpsApiRpc, OpsCall } from '../../../shared/src/http/rpc';
import { buildCapabilities, CAPABILITIES_PATH } from '../../../../middleware/capabilities';
import { buildLlmsTxt } from '../../../../middleware/llms';
import { localizedPath } from '../../../../middleware/slugs';
import { SITE_BASE } from '../../../../middleware/types';
import { allowlistFor } from '../auth/turnstile';
import type { Env } from '../env';
import { LOG_PREFIX } from '../env';
import { withoutCors } from '../preview';
import { readSiteFlags } from '../site-flags';
import { readBodyCapped } from './body';
import { ipKeyOf, networkOf } from './chat';
import { forwardToVercel } from './forward';

export const LLMS_PATH = '/llms.txt';
export const MCP_BODY_MAX = 16_384;
/** Revisions with a version in every request (no handshake), and the older ones that begin with initialize. */
export const MODERN_VERSIONS = ['2026-07-28'] as const;
export const LEGACY_VERSIONS = ['2025-11-25', '2025-06-18'] as const;
const SUPPORTED: readonly string[] = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];
const SERVER_INFO = { name: 'microns-hub-quote', title: 'Microns Hub quote requests', version: '1.0.0' };
const INSTRUCTIONS = `One tool, ${QUOTE_TOOL}: sends a request for quotation for custom-made parts. Show the user what will be sent and call it only when the user agrees. A person answers every request.`;
const QUOTE_FORM = `${SITE_BASE}${localizedPath('en', 'quote')}`;
const META = 'io.modelcontextprotocol/';
const LIST_TTL_MS = 3_600_000;

/** JSON-RPC and MCP error codes with the only sentences that leave this file for them. */
const ERRORS = {
  parse: [-32700, 'Parse error'],
  invalid: [-32600, 'Invalid request: send one JSON-RPC message'],
  method: [-32601, 'Method not found'],
  params: [-32602, 'Invalid params'],
  tool: [-32602, 'Unknown tool'],
  internal: [-32603, 'The service is not available at the moment'],
  busy: [-32603, 'Too many requests, try again in a minute'],
  headers: [-32020, 'The request headers do not match the message'],
  version: [-32022, 'Unsupported protocol version'],
} as const;

type Id = string | number;
type Message = { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: unknown };

export const isAssistantPath = (method: string, path: string): boolean =>
  path === ASSISTANT_MCP_PATH || ((path === CAPABILITIES_PATH || path === LLMS_PATH) && (method === 'GET' || method === 'HEAD'));
export const assistantToolEnabled = async (env: Pick<Env, 'FLAGS'>): Promise<boolean> => (await readSiteFlags(env, ['site.ai_quote_tool'])).on('site.ai_quote_tool');

const send = (status: number, body: unknown, headers: HeadersInit = {}): Response =>
  withoutCors(jsonResponse(status, body, { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers }));
const fail = (status: number, error: keyof typeof ERRORS, id?: Id, data?: unknown, headers?: HeadersInit): Response =>
  send(status, { jsonrpc: '2.0', ...(id === undefined ? {} : { id }), error: { code: ERRORS[error][0], message: ERRORS[error][1], ...(data === undefined ? {} : { data }) } }, headers);

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** The Mcp-Name header; =?base64?...?= is the form for names that do not fit into a header. */
function headerName(raw: string | null): string | null {
  const coded = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(raw ?? '');
  if (!coded) return raw;
  try {
    return new TextDecoder().decode(Uint8Array.from(atob(coded[1]), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

/** Which rules a request follows, or the refusal of its version. */
function versionOf(m: Message, params: Record<string, unknown>, headers: Headers, id: Id): 'modern' | 'legacy' | Response {
  const asked = headers.get('MCP-Protocol-Version');
  const meta = isRecord(params._meta) ? params._meta : {};
  const inBody = meta[`${META}protocolVersion`];
  if (m.method === 'initialize' && inBody === undefined) return 'legacy';
  if (inBody === undefined && (LEGACY_VERSIONS as readonly unknown[]).includes(asked)) return 'legacy';
  const wanted = inBody ?? asked;
  if (wanted !== null && !SUPPORTED.includes(wanted as string)) {
    return typeof wanted === 'string' ? fail(400, 'version', id, { supported: SUPPORTED, requested: wanted.slice(0, 40) }) : fail(400, 'params', id);
  }
  if (asked === null || (inBody !== undefined && inBody !== asked)) return fail(400, 'headers', id);
  // A version of the handshake era inside the message: those revisions do not know the field.
  if (!(MODERN_VERSIONS as readonly unknown[]).includes(inBody) || !isRecord(meta[`${META}clientCapabilities`])) return fail(400, 'params', id);
  if (headers.get('Mcp-Method') !== m.method || (m.method === 'tools/call' && headerName(headers.get('Mcp-Name')) !== params.name)) return fail(400, 'headers', id);
  return 'modern';
}

async function handleMcp(request: Request, url: URL, env: Env): Promise<Response> {
  const requestId = crypto.randomUUID();
  const problem = (code: string): void => console.error(formatLogLine(LOG_PREFIX, 'assistant tool', { code, requestId }));
  try {
    if (request.method !== 'POST') return fail(405, 'method', undefined, undefined, { Allow: 'POST' });
    const origin = request.headers.get('Origin');
    if (origin !== null && !isAllowedOrigin(origin, allowlistFor(url, env))) return send(403, { error: 'forbidden' });
    if ((request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415, 'invalid');

    const ip = request.headers.get('CF-Connecting-IP');
    if (!ip || !env.API_RATE_LIMIT || !env.API_RATE_LIMIT_BULK || !env.TURNSTILE_SECRET_KEY || !env.OPS) {
      problem('not_configured');
      return fail(503, 'internal');
    }
    const burst = { key: `assistant-tool:${networkOf(ip)}` };
    if (!(await env.API_RATE_LIMIT_BULK.limit(burst)).success) return fail(429, 'busy', undefined, undefined, { 'Retry-After': '60' });

    const read = await readBodyCapped(request, MCP_BODY_MAX);
    if (!read.ok) return fail(413, 'invalid');
    let message: unknown;
    try {
      message = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(read.bytes));
    } catch {
      return fail(400, 'parse');
    }
    if (!isRecord(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string' || (message.params !== undefined && !isRecord(message.params))) return fail(400, 'invalid');
    const m: Message = message;
    if (m.id === undefined) return (m.method as string).startsWith('notifications/') ? withoutCors(new Response(null, { status: 202, headers: { 'Cache-Control': 'no-store' } })) : fail(400, 'invalid');
    if (!(typeof m.id === 'string' && m.id.length <= 200) && !Number.isSafeInteger(m.id)) return fail(400, 'invalid');
    const id = m.id as Id;
    const params = (m.params ?? {}) as Record<string, unknown>;

    const era = versionOf(m, params, request.headers, id);
    if (era instanceof Response) return era;
    const modern = era === 'modern';
    const result = (r: Record<string, unknown>): Response =>
      send(200, { jsonrpc: '2.0', id, result: modern ? { resultType: 'complete', ...r, _meta: { [`${META}serverInfo`]: SERVER_INFO } } : r });
    const capabilities = { tools: {} };

    if (modern && m.method === 'server/discover') return result({ supportedVersions: SUPPORTED, capabilities, instructions: INSTRUCTIONS, ttlMs: LIST_TTL_MS, cacheScope: 'public' });
    if (!modern && m.method === 'initialize') {
      const protocolVersion = (LEGACY_VERSIONS as readonly unknown[]).includes(params.protocolVersion) ? params.protocolVersion : LEGACY_VERSIONS[0];
      return result({ protocolVersion, capabilities, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    }
    if (!modern && m.method === 'ping') return result({});
    if (m.method === 'tools/list') return result({ tools: [QUOTE_TOOL_DEFINITION], ...(modern ? { ttlMs: LIST_TTL_MS, cacheScope: 'public' } : {}) });
    if (m.method !== 'tools/call') return fail(modern ? 404 : 200, 'method', id);
    if (params.name !== QUOTE_TOOL) return fail(200, 'tool', id);

    const say = (text: string): Response => result({ content: [{ type: 'text', text }], isError: true });
    const parsed = parseAssistantQuote(params.arguments ?? {});
    if (!parsed.ok) return say(`Nothing was sent. ${parsed.problems.join(' ')}`);
    if (!(await env.API_RATE_LIMIT.limit(burst)).success) return fail(429, 'busy', id, undefined, { 'Retry-After': '60' });

    const call: OpsCall = {
      v: 1, requestId, endpoint: 'assistant-quote', action: 'request', functionUrl: ASSISTANT_MCP_PATH, principal: { class: 'ANON' },
      assistantQuote: { ipKey: await ipKeyOf(env.TURNSTILE_SECRET_KEY, ip, new Date().toISOString().slice(0, 10)) },
    };
    const inner = new Request(new URL(ASSISTANT_MCP_PATH, url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parsed.quote) });
    const answer = await (env.OPS as Fetcher & OpsApiRpc).handle(inner, call);
    // microns-ops already reads the switch as off: the answer of an unknown path.
    if (answer.status === 404) {
      answer.body?.cancel().catch(() => {});
      return await forwardToVercel(new Request(url, { method: 'POST', headers: request.headers }), env, null);
    }
    if (answer.status !== 200) {
      answer.body?.cancel().catch(() => {});
      problem('ops_failed');
      return say(`The request could not be stored. Try again later, or the user can send it with the quote form: ${QUOTE_FORM}`);
    }
    const taken = (await answer.json()) as AssistantResult;
    if (!taken.ok) {
      return say(taken.reason === 'busy'
        ? 'The same request is being stored at this moment. Call the tool again in two minutes to get its number.'
        : `No further requests are taken through this tool today. The user can send it with the quote form: ${QUOTE_FORM}`);
    }
    const out = { request_number: taken.request_number, status: 'waiting_for_person', next_step: NEXT_STEP, quote_form: QUOTE_FORM };
    return result({ content: [{ type: 'text', text: `Request ${out.request_number} was received. ${NEXT_STEP} Files can also be sent with the quote form: ${QUOTE_FORM}` }], structuredContent: out });
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'assistant tool failed', { error: error instanceof Error ? error.name : 'unknown', requestId }));
    return fail(503, 'internal');
  }
}

export async function handleAssistant(request: Request, url: URL, env: Env): Promise<Response> {
  if (url.pathname === ASSISTANT_MCP_PATH) return handleMcp(request, url, env);
  // The type of /llms.txt is set in finalise() as for the file; the caching is that of a file.
  if (url.pathname === LLMS_PATH) return new Response(buildLlmsTxt({ assistantTool: true }), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate' } });
  return jsonResponse(200, buildCapabilities(), { 'Cache-Control': 'public, max-age=300', 'X-Robots-Tag': 'noindex' });
}
