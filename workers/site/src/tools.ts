// Calculators of the site (roadmap WP 7.6): which tools are live and, for the cost estimate, the rates.
//
//   renderer     const tools = await readTools(env);  tools.live = [] while site.calculators is off
//   React pages  GET /api/tools -> { v: 1, live: ToolId[], rates: AreaRate[] }  (src/lib/tools.ts)
//
// Rules
//   - A tool is live when site.calculators is on, value.live names it and, for a tool that prints money, at least one
//     usable active row of public_estimate_rules exists. Entering it in value.live without rates changes nothing.
//   - Off costs one KV read; the database is asked only when a tool that needs rates is named in value.live. Rates are
//     kept for a minute per isolate.
//   - Fail closed: after a failed read nothing (flag) or no cost estimate (rates) is live; `failed` lets the page answer
//     503 instead of 404, so a short outage does not take pages out of the search index.
//   - The rates answer is public on purpose: the visitor's browser calculates the range. No other column leaves here.

import { effectiveLive, NEEDS_RATES, TOOLS_FLAG, isToolId, type ToolId } from '../../../middleware/tools/slugs';
import { isAreaRate, type AreaRate } from '../../../middleware/tools/compute/laserCost';
import { rowsOf } from '../../shared/src/auth/postgrest';
import { jsonResponse } from '../../shared/src/http/json';
import { serviceRest } from './auth/db';
import type { Env } from './env';
import { readSiteFlags } from './site-flags';

export const TOOLS_PATH = '/api/tools';
const RATES_TTL_MS = 60_000;
const RATES_TIMEOUT_MS = 800;
const RATES_QUERY = 'public_estimate_rules?select=material,thickness_from_mm,thickness_to_mm,low_eur_per_unit,high_eur_per_unit,minimum_order_eur&tool=eq.laser-cutting-cost&unit=eq.m2&is_active=eq.true&order=material.asc,thickness_from_mm.asc&limit=200';

export interface SiteTools {
  live: readonly ToolId[];
  rates: readonly AreaRate[];
  /** True when a read failed: something that should be live may be missing. */
  failed: boolean;
}

const NONE: SiteTools = Object.freeze({ live: [], rates: [], failed: false });

let cached: { at: number; rates: readonly AreaRate[] } | null = null;

/** Tests only. */
export function resetToolRates(): void {
  cached = null;
}

/** A row as a rate, or null when it cannot be used. */
export function rateOfRow(row: unknown): AreaRate | null {
  if (typeof row !== 'object' || row === null) return null;
  const r = row as Record<string, unknown>;
  const rate: AreaRate = {
    material: typeof r.material === 'string' ? r.material : '',
    thickness_from_mm: Number(r.thickness_from_mm ?? NaN),
    thickness_to_mm: Number(r.thickness_to_mm ?? NaN),
    low_eur_per_m2: Number(r.low_eur_per_unit ?? NaN),
    high_eur_per_m2: Number(r.high_eur_per_unit ?? NaN),
    minimum_order_eur: r.minimum_order_eur === null || r.minimum_order_eur === undefined ? null : Number(r.minimum_order_eur),
  };
  return isAreaRate(rate) ? rate : null;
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
  const flags = await readSiteFlags(env, [TOOLS_FLAG]);
  if (flags.failed) return { ...NONE, failed: true };
  if (!flags.on(TOOLS_FLAG)) return NONE;
  const wanted = flags.value(TOOLS_FLAG).live;
  const wantsRates = Array.isArray(wanted) && wanted.some((id) => isToolId(id) && NEEDS_RATES.has(id));
  const rates = wantsRates ? await readRates(env).catch(() => null) : [];
  return { live: effectiveLive(wanted, () => (rates?.length ?? 0) > 0), rates: rates ?? [], failed: rates === null };
}

/** GET /api/tools (rules in the header). */
export async function handleTools(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return jsonResponse(405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' });
  const { live, rates, failed } = await readTools(env);
  const res = jsonResponse(200, { v: 1, live, rates }, { 'Cache-Control': failed ? 'no-store' : 'public, max-age=60', 'X-Robots-Tag': 'noindex' });
  return request.method === 'HEAD' ? new Response(null, res) : res;
}
