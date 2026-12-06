// The /storage/v1 surface: Storage subset on R2 microns-storage (PHASE7_SPEC.md §4.10, D7-10).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-6 implements the bodies.

import type { DataEngine } from '../../../../shared/src/data/engine';
import type { AuthContext, DataPrincipal } from '../../../../shared/src/data/types';
import type { DataPlaneEnv } from '../env';

export interface StorageRouterOptions { env: DataPlaneEnv; principal: DataPrincipal; auth: AuthContext | null; engine: DataEngine }

/** `path` is the part after /storage/v1/ (e.g. 'bucket', 'object/public/sitemaps/sitemap.xml'). */
export async function handleStorage(request: Request, path: string, o: StorageRouterOptions): Promise<Response> {
  throw new Error('not implemented: WP7-6');
}
