// Bucket registry and the per-bucket access rules of the storage surface (PHASE7_SPEC.md §4.10.1, D7-10).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-6 implements the bodies.

import type { AuthContext } from '../../data/types';

export interface BucketRule {
  id: string;
  public: boolean;
  maxBytes: number;
  mimeTypes: readonly string[] | null;
  pathPrefixes: readonly string[] | null;
  tenantSlug: string | null;
}

export type StorageAction = 'read' | 'list' | 'upload' | 'overwrite' | 'delete';

export interface StorageDeps { rfqFileVisible(path: string): Promise<boolean>; tenantIdOfSlug(slug: string): Promise<string | null> }

/** The rule of a known bucket or of `tenant-<slug>` for an existing tenant; else null. */
export function resolveBucket(id: string, tenantSlugs: ReadonlySet<string>): BucketRule | null {
  throw new Error('not implemented: WP7-6');
}

/** GET /storage/v1/bucket rows (fixed rows plus one per existing tenant). */
export function listBucketRows(tenantSlugs: ReadonlySet<string>): unknown[] {
  throw new Error('not implemented: WP7-6');
}

export async function storageAllowed(b: BucketRule, action: StorageAction, ctx: AuthContext, deps: StorageDeps): Promise<boolean> {
  throw new Error('not implemented: WP7-6');
}
