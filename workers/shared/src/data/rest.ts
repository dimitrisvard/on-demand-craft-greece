// The /rest/v1 HTTP surface: PostgREST subset over the engine (PHASE7_SPEC.md §4.4).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-2 implements the bodies.

import type { DataEngine } from './engine';
import type { DataPrincipal } from './types';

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

/** `path` is the part after /rest/v1/ (e.g. 'rfqs', 'rpc/create_public_rfq'). */
export async function handleRest(request: Request, path: string, o: RestOptions): Promise<Response> {
  throw new Error('not implemented: WP7-2');
}
