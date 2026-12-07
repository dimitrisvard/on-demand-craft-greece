// The /rest/v1 HTTP surface: PostgREST subset over the engine (PHASE7_SPEC.md §4.4).
//
// Supported: GET/HEAD reads of tables and views, POST inserts and upserts, PATCH and DELETE with at least one filter,
// POST /rpc/<fn> of allow-listed functions. Everything else fails closed with a PostgREST error body. Unexpected
// failures answer 503 PGRST000 (never 500).

import { MAX_BODY_BYTES } from './constants';
import type { DataEngine } from './engine';
import { JSON_CONTENT_TYPE, dataLog, errorResponse, pgError, surfaceUnavailable } from './errors';
import { parseError } from './errors';
import type { ParsedQuery } from './query/ast';
import { OBJECT_MEDIA_TYPE, acceptsSingle, checkProfiles, parsePrefer, parseTableQuery, parseTarget } from './query/parse-request';
import { RPCS } from './rpc/registry';
import { DataError } from './types';
import type { AuthContext, DataPrincipal, ReadQuery, WriteOptions } from './types';

export interface RestOptions {
  engine: DataEngine;
  principal: DataPrincipal;
  /** Default 4 MiB (MAX_BODY_BYTES). */
  maxBodyBytes?: number;
  /**
   * Called only for an anonymous RPC; false → 429 PGRST429 (ops passes
   * DATA_RATE_LIMIT_PUBLIC.limit({key: 'rfq:' + ip}) for create_public_rfq; absent → allowed).
   */
  publicRpcAllowed?: (fn: string) => Promise<boolean>;
}

const NO_API_KEY = { message: 'No API key found in request', hint: 'No `apikey` request header or url param was found.' };

function json(status: number, body: unknown, headers: Record<string, string> = {}, contentType = JSON_CONTENT_TYPE): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': contentType, ...headers } });
}

function empty(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers });
}

function contentRange(offset: number, n: number, total: number | null): string {
  const t = total === null ? '*' : String(total);
  return n === 0 ? `*/${t}` : `${offset}-${offset + n - 1}/${t}`;
}

/**
 * The body bytes, read chunk by chunk: once more than `max` bytes arrived the stream is cancelled and `tooLarge()`
 * thrown, so a body without a Content-Length (chunked, HTTP/2) is never buffered beyond the limit.
 */
async function readLimited(request: Request, max: number, tooLarge: () => Error): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      reader.cancel().catch(() => undefined);
      throw tooLarge();
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

async function readBody(request: Request, max: number): Promise<unknown> {
  const declared = Number(request.headers.get('content-length') ?? '');
  const tooLarge = () => pgError(413, 'PGRST413', 'Payload Too Large', `The request body is larger than ${max} bytes`);
  if (Number.isFinite(declared) && declared > max) throw tooLarge();
  const text = new TextDecoder().decode(await readLimited(request, max, tooLarge));
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw pgError(400, 'PGRST102', 'Empty or invalid json');
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function refuseWriteModifiers(q: ParsedQuery): void {
  if (q.limit !== null || q.offset !== null || q.order.length > 0) {
    throw parseError('limit, offset and order are not supported on writes');
  }
}

/** `path` is the part after /rest/v1/ (e.g. 'rfqs', 'rpc/create_public_rfq'). */
export async function handleRest(request: Request, path: string, o: RestOptions): Promise<Response> {
  try {
    return await handle(request, path, o);
  } catch (e) {
    if (e instanceof DataError) return errorResponse(e);
    dataLog('rest failed', { surface: 'rest', error: e instanceof Error ? e.name : 'unknown' });
    return surfaceUnavailable('/rest/v1/');
  }
}

async function handle(request: Request, path: string, o: RestOptions): Promise<Response> {
  const url = new URL(request.url);
  const headers = request.headers;
  if (!headers.has('apikey') && !headers.has('authorization') && !url.searchParams.has('apikey')) return json(401, NO_API_KEY);
  checkProfiles(headers);
  const single = acceptsSingle(headers.get('accept'));
  const method = request.method.toUpperCase();
  const target = parseTarget(path);
  const prefer = parsePrefer(headers.get('prefer'));
  const unsupportedMethod = () => pgError(405, 'PGRST117', `Unsupported HTTP method: ${method}`);

  if (target.kind === 'root') return json(404, { code: 'PGRST125', details: null, hint: null, message: 'Invalid path specified in request URL' });
  if (target.kind === 'invalid') return json(404, { code: 'PGRST125', details: null, hint: null, message: 'Invalid path specified in request URL' });

  if (target.kind === 'rpc') {
    if (method !== 'POST') throw unsupportedMethod();
    for (const key of url.searchParams.keys()) {
      if (key !== 'apikey' && !(key === 'select' && url.searchParams.get('select') === '*')) {
        throw parseError('query parameters are not supported on functions', `unexpected "${key}"`);
      }
    }
    const body = await readBody(request, o.maxBodyBytes ?? MAX_BODY_BYTES);
    const args = body === undefined ? {} : body;
    if (!isPlainObject(args)) throw pgError(400, 'PGRST102', 'Function arguments must be a JSON object');
    if (o.principal.kind === 'anon' && o.publicRpcAllowed) {
      const spec = Object.prototype.hasOwnProperty.call(RPCS, target.fn) ? RPCS[target.fn] : undefined;
      if (spec && spec.callers.includes('anon') && !(await o.publicRpcAllowed(target.fn))) {
        throw pgError(429, 'PGRST429', 'Too many requests');
      }
    }
    const ctx = await o.engine.context(o.principal);
    const r = await o.engine.rpc(target.fn, args, ctx, 'rest');
    if (r.kind === 'void') return empty(204);
    if (r.kind === 'rows' || r.kind === 'scalars') {
      const rows = Array.isArray(r.value) ? r.value : r.value === null ? [] : [r.value];
      if (single) {
        if (rows.length !== 1) throw pgError(406, 'PGRST116', 'JSON object requested, multiple (or no) rows returned', `The result contains ${rows.length} rows`);
        return json(200, rows[0], {}, `${OBJECT_MEDIA_TYPE}; charset=utf-8`);
      }
      return json(200, rows, { 'Content-Range': contentRange(0, rows.length, null) });
    }
    return json(200, r.value);
  }

  const table = target.table;
  if (!Object.prototype.hasOwnProperty.call(o.engine.schema.tables, table)) {
    throw pgError(404, 'PGRST205', `Could not find the table 'public.${table}' in the schema cache`);
  }
  if (!['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'].includes(method)) throw unsupportedMethod();
  const query = parseTableQuery(url.searchParams);
  const returning = prefer.returning === 'representation' ? (query.select ?? [{ kind: 'star' as const }]) : null;
  const writeOptions: WriteOptions = {
    onConflict: query.onConflict,
    resolution: prefer.resolution,
    returning,
    missingDefault: prefer.missingDefault,
    columns: query.columns,
    single,
  };

  if (method === 'GET' || method === 'HEAD') {
    const q: ReadQuery = {
      select: query.select ?? [{ kind: 'star' }],
      where: query.where,
      order: query.order,
      limit: query.limit,
      offset: query.offset,
      count: prefer.count,
      single,
      head: method === 'HEAD',
    };
    const ctx = await o.engine.context(o.principal);
    const r = await o.engine.select(table, q, ctx);
    const range = { 'Content-Range': contentRange(query.offset ?? 0, r.rows.length, r.total) };
    if (single) {
      const body = method === 'HEAD' ? undefined : r.rows[0];
      return json(200, body, range, `${OBJECT_MEDIA_TYPE}; charset=utf-8`);
    }
    return json(200, method === 'HEAD' ? undefined : r.rows, range);
  }

  refuseWriteModifiers(query);
  let ctx: AuthContext;
  if (method === 'POST') {
    const body = await readBody(request, o.maxBodyBytes ?? MAX_BODY_BYTES);
    if (body === undefined || (!isPlainObject(body) && !Array.isArray(body))) throw pgError(400, 'PGRST102', 'Empty or invalid json');
    const rows = Array.isArray(body) ? body : [body];
    if (rows.some((r) => !isPlainObject(r))) throw pgError(400, 'PGRST102', 'All object keys must match');
    ctx = await o.engine.context(o.principal);
    const r = await o.engine.insert(table, rows as Array<Record<string, unknown>>, writeOptions, ctx);
    return writeResponse(201, r.rows, r.changes, single, prefer.count);
  }
  if (method === 'PATCH') {
    const body = await readBody(request, o.maxBodyBytes ?? MAX_BODY_BYTES);
    if (!isPlainObject(body)) throw pgError(400, 'PGRST102', 'Empty or invalid json');
    if (query.where.length === 0) throw pgError(400, '21000', 'UPDATE requires a WHERE clause');
    ctx = await o.engine.context(o.principal);
    const r = await o.engine.update(table, body, query.where, writeOptions, ctx);
    return writeResponse(204, r.rows, r.changes, single, prefer.count);
  }
  // DELETE
  if (query.where.length === 0) throw pgError(400, '21000', 'DELETE requires a WHERE clause');
  ctx = await o.engine.context(o.principal);
  const r = await o.engine.delete(table, query.where, writeOptions, ctx);
  return writeResponse(204, r.rows, r.changes, single, prefer.count);
}

/** 201 (POST) or 204 (PATCH/DELETE) without a representation; 201/200 with it; the object for `single`. */
function writeResponse(minimalStatus: 201 | 204, rows: unknown[] | null, changes: number, single: boolean, count: boolean): Response {
  const headers: Record<string, string> = count ? { 'Content-Range': `*/${changes}` } : {};
  if (rows === null) return empty(minimalStatus, headers);
  const status = minimalStatus === 201 ? 201 : 200;
  if (single) return json(status, rows[0], headers, `${OBJECT_MEDIA_TYPE}; charset=utf-8`);
  return json(status, rows, headers);
}
