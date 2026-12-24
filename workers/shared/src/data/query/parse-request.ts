// Request parsing: path, headers, Prefer and the query string of /rest/v1 (PHASE7_SPEC.md §4.4.1, §4.4.5).

import { parseError, pgError } from '../errors';
import type { Condition, Logic } from '../types';
import { isIdentifier } from './ast';
import type { ParsedQuery, PreferOptions, RestTarget } from './ast';
import { parseColumnList, parseCondition, parseNonNegative, parseOr, parseOrder } from './parse-filters';
import { parseSelect } from './parse-select';

export const OBJECT_MEDIA_TYPE = 'application/vnd.pgrst.object+json';
const ACCEPTED_MEDIA = new Set(['*/*', 'application/*', 'application/json', OBJECT_MEDIA_TYPE]);

/** Comma-split tokens; recognised: return=, count=, resolution=, missing=; others ignored (§4.4.5). */
export function parsePrefer(header: string | null): PreferOptions {
  const out: PreferOptions = { returning: 'minimal', count: false, resolution: null, missingDefault: false };
  for (const raw of (header ?? '').split(',')) {
    const token = raw.trim().toLowerCase();
    if (token === 'return=representation') out.returning = 'representation';
    else if (token === 'return=minimal' || token === 'return=headers-only') out.returning = 'minimal';
    else if (token === 'count=exact' || token === 'count=planned' || token === 'count=estimated') out.count = true;
    else if (token === 'resolution=merge-duplicates') out.resolution = 'merge';
    else if (token === 'resolution=ignore-duplicates') out.resolution = 'ignore';
    else if (token === 'missing=default') out.missingDefault = true;
  }
  return out;
}

/** True when the client asked for one object; 406 PGRST107 when no listed media type is served. */
export function acceptsSingle(header: string | null): boolean {
  if (header === null || header.trim() === '') return false;
  const types = header.split(',').map((t) => t.split(';')[0].trim().toLowerCase()).filter((t) => t !== '');
  if (types.length === 0) return false;
  if (!types.some((t) => ACCEPTED_MEDIA.has(t))) {
    throw pgError(406, 'PGRST107', `None of these media types are available: ${header}`);
  }
  return types.includes(OBJECT_MEDIA_TYPE);
}

/** Accept-Profile / Content-Profile must be absent or `public` (406 PGRST106). */
export function checkProfiles(headers: Headers): void {
  for (const name of ['accept-profile', 'content-profile']) {
    const v = headers.get(name);
    if (v !== null && v.trim() !== 'public') {
      throw pgError(406, 'PGRST106', 'The schema must be one of the following: public');
    }
  }
}

/** `path` is the part after /rest/v1/ (percent-decoded here). */
export function parseTarget(path: string): RestTarget {
  let p: string;
  try {
    p = decodeURIComponent(path);
  } catch {
    return { kind: 'invalid' };
  }
  p = p.replace(/^\/+/, '').replace(/\/+$/, '');
  if (p === '') return { kind: 'root' };
  if (p.startsWith('rpc/')) {
    const fn = p.slice(4);
    return isIdentifier(fn) ? { kind: 'rpc', fn } : { kind: 'invalid' };
  }
  if (p.includes('/')) return { kind: 'invalid' };
  return { kind: 'table', table: p };
}

/**
 * True for the quote form's RPC in every spelling handleRest() accepts (percent-encoding, extra slashes at the ends).
 * Rules that hang on this RPC (security check, limits, notifications) ask here and never compare the raw path.
 */
export function isNewRfqPath(path: string): boolean {
  const target = parseTarget(path);
  return target.kind === 'rpc' && target.fn === 'create_public_rfq';
}

/** The query string of a table request (§4.4.2-§4.4.4, §4.4.6). */
export function parseTableQuery(params: URLSearchParams): ParsedQuery {
  const out: ParsedQuery = { select: null, where: [], order: [], limit: null, offset: null, onConflict: null, columns: null };
  const where: Array<Condition | Logic> = [];
  for (const [key, value] of params) {
    switch (key) {
      case 'select':
        out.select = parseSelect(value);
        break;
      case 'order':
        out.order = [...out.order, ...parseOrder(value)];
        break;
      case 'limit':
        out.limit = parseNonNegative('limit', value);
        break;
      case 'offset':
        out.offset = parseNonNegative('offset', value);
        break;
      case 'on_conflict':
        out.onConflict = parseColumnList('on_conflict', value);
        break;
      case 'columns':
        out.columns = parseColumnList('columns', value);
        break;
      case 'or':
        where.push(parseOr(value));
        break;
      case 'and':
        throw parseError(`"failed to parse logic tree (${value})"`, 'and= is not supported');
      case 'apikey':
        break;
      default: {
        if (key.includes('.')) throw parseError(`"failed to parse filter (${key}=${value})"`, 'filters, order and limits on embedded resources are not supported');
        if (!isIdentifier(key)) throw parseError(`"failed to parse filter (${key}=${value})"`, `unexpected column "${key}"`);
        where.push(parseCondition(key, value));
      }
    }
  }
  out.where = where;
  return out;
}
