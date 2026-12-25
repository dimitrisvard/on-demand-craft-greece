// Calculators of the site (roadmap WP 7.6): which tools are live and, for the cost estimate, the rates.
//
//   renderer     const tools = await readTools(env);  tools.live = [] while site.calculators is off
//   React pages  GET /api/tools -> { v: 1, live: ToolId[], rates: AreaRate[] }  (src/lib/tools.ts)
//   first load   the same answer in the page itself: toolsHead(), so a calculator page needs no request
//
// Rules
//   - A tool is live when site.calculators is on, value.live names it and, for a tool that prints money, at least one
//     usable active row of public_estimate_rules exists (middleware/tools/rates.ts). Entering it in value.live without rates changes nothing.
//   - Off costs one KV read; the database is asked only when a tool that needs rates is named in value.live. Rates are
//     kept for a minute per isolate.
//   - Fail closed: after a failed read nothing (flag) or no cost estimate (rates) is live; `failed` lets the page answer
//     503 instead of 404, so a short outage does not take pages out of the search index.
//   - The rates answer is public on purpose: the visitor's browser calculates the range. No other column leaves here.

import { escapeHtml } from '../../../middleware/inject';
import { effectiveLive, NEEDS_RATES, TOOLS_FLAG, isToolId, type ToolId } from '../../../middleware/tools/slugs';
import { DRAWING_CHECK_FLAG } from '../../../middleware/drawing-check/slugs';
import type { AreaRate } from '../../../middleware/tools/compute/laserCost';
import { RATE_COLUMNS, rateOfRow } from '../../../middleware/tools/rates';
import { rowsOf } from '../../shared/src/auth/postgrest';
import { jsonResponse } from '../../shared/src/http/json';
import { serviceRest } from './auth/db';
import type { Env } from './env';
import { readSiteFlags } from './site-flags';

export const TOOLS_PATH = '/api/tools';
const RATES_TTL_MS = 60_000;
const RATES_TIMEOUT_MS = 800;
const RATES_QUERY = `public_estimate_rules?select=${RATE_COLUMNS}&tool=eq.laser-cutting-cost&unit=eq.m2&is_active=eq.true&order=material.asc,thickness_from_mm.asc&limit=200`;

export interface SiteTools {
  live: readonly ToolId[];
  rates: readonly AreaRate[];
  /** True when a read failed: something that should be live may be missing. */
  failed: boolean;
  /** The free drawing check (roadmap WP 10.1, flag site.drawing_check) is live; read with the same KV read. */
  drawingCheck: boolean;
}

const NONE: SiteTools = Object.freeze({ live: [], rates: [], failed: false, drawingCheck: false });

let cached: { at: number; rates: readonly AreaRate[] } | null = null;

/** Tests only. */
export function resetToolRates(): void {
  cached = null;
}

/** The usable rates, or null when they could not be read. */
async function readRates(env: Env): Promise<readonly AreaRate[] | null> {
  if (cached && Date.now() - cached.at < RATES_TTL_MS) return cached.rates;
  const result = await serviceRest(env, RATES_QUERY, undefined, RATES_TIMEOUT_MS);
  if (result.kind !== 'ok') return null;
  const rates = rowsOf(result).map(rateOfRow).filter((r): r is AreaRate => r !== null);
  cached = { at: Date.now(), rates };
  return rates;
}

/** Rules in the header. Never throws. */
export async function readTools(env: Env): Promise<SiteTools> {
  const flags = await readSiteFlags(env, [TOOLS_FLAG, DRAWING_CHECK_FLAG]);
  if (flags.failed) return { ...NONE, failed: true };
  const drawingCheck = flags.on(DRAWING_CHECK_FLAG);
  if (!flags.on(TOOLS_FLAG)) return drawingCheck ? { ...NONE, drawingCheck } : NONE;
  const wanted = flags.value(TOOLS_FLAG).live;
  const wantsRates = Array.isArray(wanted) && wanted.some((id) => isToolId(id) && NEEDS_RATES.has(id));
  const rates = wantsRates ? await readRates(env).catch(() => null) : [];
  return { live: effectiveLive(wanted, () => (rates?.length ?? 0) > 0), rates: rates ?? [], failed: rates === null, drawingCheck };
}

/** Head tags for the React pages while a tool is live, else ''. mh-tools (every page): the live ids, also the sign for
 *  the menu link. mh-drawing-check: the free drawing check is live (menu link and page). mh-tool-rates (calculator pages, only with rates): the rates. */
export function toolsHead(tools: SiteTools, withRates: boolean): string {
  const check = tools.drawingCheck ? '  <meta name="mh-drawing-check" content="on" />\n' : '';
  if (tools.live.length === 0) return check;
  const rates = withRates && tools.live.some((id) => NEEDS_RATES.has(id)) ? `  <meta name="mh-tool-rates" content="${escapeHtml(JSON.stringify(tools.rates))}" />\n` : '';
  return `  <meta name="mh-tools" content="${tools.live.join(' ')}" />\n${rates}${check}`;
}

/** GET /api/tools (rules in the header). */
export async function handleTools(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return jsonResponse(405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' });
  const { live, rates, failed } = await readTools(env);
  const res = jsonResponse(200, { v: 1, live, rates }, { 'Cache-Control': failed ? 'no-store' : 'public, max-age=60', 'X-Robots-Tag': 'noindex' });
  return request.method === 'HEAD' ? new Response(null, res) : res;
}
