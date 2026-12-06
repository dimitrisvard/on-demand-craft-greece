// In-process data access of microns-ops: the interceptor installed at module scope and the explicit fetch seam
// (PHASE7_SPEC.md §4.13).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

import type { DataPlaneEnv } from './env';

/** Module scope in ops/src/index.ts; env read lazily through `import { env } from 'cloudflare:workers'`. */
export function installOpsData(): void {
  throw new Error('not implemented: WP7-7');
}

export function createOpsDataFetch(env: DataPlaneEnv, fallback?: typeof fetch): typeof fetch {
  throw new Error('not implemented: WP7-7');
}
