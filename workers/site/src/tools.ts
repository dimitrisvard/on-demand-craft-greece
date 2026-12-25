// Calculators of the site (roadmap WP 7.6 and 10.4): which tools are live and, for the prices, the rates.
//
//   renderer     const tools = await readTools(env);  tools.live = [] while every switch is off
//   React pages  GET /api/tools -> { v: 1, live: ToolId[], rates: ToolRate[] }  (src/lib/tools.ts)
//   first load   the same answer in the page itself: toolsHead(), so a calculator page needs no request
//
// Rules
//   - A tool is live when site.calculators is on and value.live names it, or its own switch is on (site.materials,
//     site.price_range), and, for a tool that prints money, at least one usable active row of public_estimate_rules
//     exists (middleware/tools/rates.ts). Switching it on without rates changes nothing.
//   - The switches (with site.drawing_check, site.bend_data, site.replacement_parts, site.supplier_form and portal.design_office, pages without rates) are one KV read; the
//     database is asked only when a tool that uses rates is switched on. Rates are kept for a minute per isolate.
//   - Fail closed: after a failed read nothing (flags) or no price (rates) is live; `failed` lets the page answer
//     503 instead of 404, so a short outage does not take pages out of the search index.
//   - The rates answer is public on purpose: the visitor's browser calculates the range. Only public_estimate_rules is
//     read here, only the fields of ToolRate leave, and only rows of tools that are switched on. Never pricing_rules.

import { escapeHtml } from '../../../middleware/inject';
import { BEND_DATA_FLAG } from '../../../middleware/bend-data/slugs';
import { bendData } from '../../../middleware/bend-data/source';
import { DESIGN_OFFICE_FLAG } from '../../shared/src/business/design-office';
import { REPLACEMENT_FLAG } from '../../shared/src/business/replacement-part';
import { DRAWING_CHECK_FLAG } from '../../../middleware/drawing-check/slugs';
import { SUPPLIER_FORM_FLAG } from '../../../middleware/supplier-form/slugs';
import { effectiveLive, TOOL_FLAGS, USES_RATES, wantedTools, type ToolId } from '../../../middleware/tools/slugs';
import { ALL_RATE_COLUMNS, hasRatesFor, RATE_COLUMNS, toolRateOfRow, type ToolRate } from '../../../middleware/tools/rates';
import { rowsOf } from '../../shared/src/auth/postgrest';
import { jsonResponse } from '../../shared/src/http/json';
import { serviceRest } from './auth/db';
import { ownSite } from './own-site';
import type { Env } from './env';
import { readSiteFlags } from './site-flags';

export const TOOLS_PATH = '/api/tools';
const RATES_TTL_MS = 60_000;
const RATES_TIMEOUT_MS = 800;
// The laser estimate alone needs only the columns it was built with.
const LASER_QUERY = `public_estimate_rules?select=tool,unit,${RATE_COLUMNS}&tool=eq.laser-cutting-cost&unit=eq.m2&is_active=eq.true&order=material.asc,thickness_from_mm.asc&limit=200`;
const ALL_QUERY = `public_estimate_rules?select=${ALL_RATE_COLUMNS}&is_active=eq.true&order=tool.asc,material.asc,thickness_from_mm.asc&limit=1000`;

export interface SiteTools {
  live: readonly ToolId[];
  rates: readonly ToolRate[];
  /** True when a read failed: something that should be live may be missing. */
  failed: boolean;
  /** The free drawing check (roadmap WP 10.1, flag site.drawing_check) is live; read with the same KV read. */
  drawingCheck: boolean;
  /** The bend data (roadmap WP 10.5) is live: flag site.bend_data on and the workshop's own values in the source file. */
  bendData: boolean;
  /** The page "Part no longer available?" (roadmap WP 10.7, flag site.replacement_parts) likewise. */
  replacementParts: boolean;
  /** The flag site.supplier_form (roadmap WP 9.5) is on; read with the same KV read. Shown only by supplierFormOn(). */
  supplierForm: boolean;
  /** The page for design offices (roadmap WP 10.8, flag portal.design_office) likewise, on the site's own host only. */
  designOffices: boolean;
}

const NONE: SiteTools = Object.freeze({ live: [], rates: [], failed: false, drawingCheck: false, bendData: false, replacementParts: false, supplierForm: false, designOffices: false });

let cached: { at: number; query: string; rates: readonly ToolRate[] } | null = null;

/** Tests only. */
export function resetToolRates(): void {
  cached = null;
}

/** The usable rates of the wanted tools, or null when they could not be read. */
async function readRates(env: Env, wanted: readonly ToolId[]): Promise<readonly ToolRate[] | null> {
  const query = wanted.some((id) => id !== 'laser-cutting-cost') ? ALL_QUERY : LASER_QUERY;
  if (!cached || cached.query !== query || Date.now() - cached.at >= RATES_TTL_MS) {
    const result = await serviceRest(env, query, undefined, RATES_TIMEOUT_MS);
    if (result.kind !== 'ok') return null;
    cached = { at: Date.now(), query, rates: rowsOf(result).map(toolRateOfRow).filter((r): r is ToolRate => r !== null) };
  }
  return cached.rates.filter((r) => wanted.includes('kind' in r ? (r.kind === 'price' ? 'price-range' : 'materials-table') : 'laser-cutting-cost'));
}

/** Rules in the header. Never throws. `url`: the page asked for; without it the page for design offices counts as off. */
export async function readTools(env: Env, url?: URL): Promise<SiteTools> {
  const flags = await readSiteFlags(env, [...TOOL_FLAGS, DRAWING_CHECK_FLAG, BEND_DATA_FLAG, REPLACEMENT_FLAG, SUPPLIER_FORM_FLAG, DESIGN_OFFICE_FLAG]);
  if (flags.failed) return { ...NONE, failed: true };
  const beside = {
    drawingCheck: flags.on(DRAWING_CHECK_FLAG), bendData: flags.on(BEND_DATA_FLAG) && bendData() !== null, replacementParts: flags.on(REPLACEMENT_FLAG),
    designOffices: url !== undefined && flags.on(DESIGN_OFFICE_FLAG) && ownSite(env, url),
    supplierForm: flags.on(SUPPLIER_FORM_FLAG),
  };
  const wanted = wantedTools(flags);
  if (wanted.length === 0) return { ...NONE, ...beside };
  const priced = wanted.filter((id) => USES_RATES.has(id));
  const rates = priced.length > 0 ? await readRates(env, priced).catch(() => null) : [];
  return { live: effectiveLive(wanted, (id) => hasRatesFor(id, rates ?? [])), rates: rates ?? [], failed: rates === null, ...beside };
}

/** Head tags for the React pages while a tool is live, else ''. mh-tools (every page): the live ids, also the sign for
 *  the menu link. mh-drawing-check, mh-bend-data, mh-replacement-parts, mh-design-offices: that page is live (menu link and page). mh-tool-rates (calculator pages,
 *  only while a tool that uses rates is live): the rates. */
export function toolsHead(tools: SiteTools, withRates: boolean): string {
  const mark = (name: string, on: boolean): string => (on ? `  <meta name="${name}" content="on" />\n` : '');
  const beside = mark('mh-drawing-check', tools.drawingCheck) + mark('mh-bend-data', tools.bendData) + mark('mh-replacement-parts', tools.replacementParts) + mark('mh-design-offices', tools.designOffices);
  if (tools.live.length === 0) return beside;
  const rates = withRates && tools.live.some((id) => USES_RATES.has(id)) ? `  <meta name="mh-tool-rates" content="${escapeHtml(JSON.stringify(tools.rates))}" />\n` : '';
  return `  <meta name="mh-tools" content="${tools.live.join(' ')}" />\n${rates}${beside}`;
}

/** GET /api/tools (rules in the header). */
export async function handleTools(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return jsonResponse(405, { error: 'method_not_allowed' }, { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' });
  const { live, rates, failed } = await readTools(env);
  const res = jsonResponse(200, { v: 1, live, rates }, { 'Cache-Control': failed ? 'no-store' : 'public, max-age=60', 'X-Robots-Tag': 'noindex' });
  return request.method === 'HEAD' ? new Response(null, res) : res;
}
