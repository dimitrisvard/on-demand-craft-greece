// CAD functions: flat pattern and manufacturing PDF (PHASE7_SPEC.md §4.11 rows 6, 10).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-8b implements the bodies.
// The handler names are frozen as well: the WP7-8a registry (registry.ts) imports them.

import type { FnContext } from './registry';

/** /functions/v1/extract-flat-pattern (STAFF, partner). */
export async function extractFlatPattern(request: Request, rest: string, fc: FnContext): Promise<Response> {
  throw new Error('not implemented: WP7-8b');
}

/** /functions/v1/generate-manufacturing-pdf (STAFF, partner). */
export async function generateManufacturingPdf(request: Request, rest: string, fc: FnContext): Promise<Response> {
  throw new Error('not implemented: WP7-8b');
}
