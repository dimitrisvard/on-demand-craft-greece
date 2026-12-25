// /api/bend-data in microns-ops (roadmap WP 10.5): the PDF chart of the bend data page, reached only from microns-site
// (workers/site/src/bend-data.ts), which keeps it in the edge cache.
//
//   GET ?lang=<one of the 14>   200 application/pdf | 404
//
// 404 as well while the source file is an example or has a problem, and while site.bend_data is off or unreadable.

import type { Hono } from 'hono';
import { BEND_DATA_FLAG } from '../../../../middleware/bend-data/slugs';
import { bendData } from '../../../../middleware/bend-data/source';
import { LANGUAGES, type Lang } from '../../../../middleware/types';
import { textResponse } from '../../../shared/src/http/json';
import type { OpsCall } from '../../../shared/src/http/rpc';
import { readFlag } from '../agents/flags';
import { renderBendChart } from '../bend-data/pdf';
import type { OpsEnv, OpsHono } from '../env';

export async function handleBendChart(request: Request, env: OpsEnv, call: OpsCall): Promise<Response> {
  const data = bendData();
  const lang = new URL(request.url).searchParams.get('lang');
  if (call.endpoint !== 'bend-data' || request.method !== 'GET' || !data || !(LANGUAGES as readonly unknown[]).includes(lang) || !(await readFlag(env, BEND_DATA_FLAG)).enabled) return textResponse(404, 'Not Found');
  return new Response(await renderBendChart(lang as Lang, data) as Uint8Array<ArrayBuffer>, { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store' } });
}

export function register(app: Hono<OpsHono>): void {
  app.all('/api/bend-data', (c) => handleBendChart(c.req.raw, c.env, c.get('call')));
}
