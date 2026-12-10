// In-process data access of microns-ops: the interceptor installed at module scope and the explicit fetch seam
// (PHASE7_SPEC.md §4.13).
//
// Rules
//   - The in-process handler is the whole data-plane app (§2.1) with the service principal allowed: a request to the
//     in-process or the legacy origin that passes F7-5 (the Worker's SUPABASE_SERVICE_ROLE_KEY, at least 32
//     characters, as apikey and no other bearer) runs as the service principal; any other request is resolved as
//     on the public plane (anon, or the user of its bearer).
//   - installOpsData() runs at module scope of src/index.ts and reads the env lazily through
//     `import { env } from 'cloudflare:workers'`; outside workerd it does nothing (T1 suites pass their own fetch).
//   - createOpsDataFetch(env, fallback) is the explicit seam for code that takes a fetch (the MCP tools' supabase-js
//     client): data origins in-process with that env, every other URL to `fallback`.
//   - With T2_DATA_STUB_URL usable under the T2 guard, the stub bridge asks the T2 stub first (§5.5).

import { env as runtimeEnv, waitUntil } from 'cloudflare:workers';
import { createDataFetch, installDataInterceptor, type InProcessHandler } from '../../../shared/src/data/inprocess';
import { withT2StubBridge } from '../../../shared/src/data/t2-bridge';
import { handleDataPlane } from './app';
import type { DataPlaneEnv } from './env';

/** The execution context of an in-process call made outside a request handler's own ctx. */
const moduleContext: ExecutionContext = {
  waitUntil: (promise: Promise<unknown>) => waitUntil(promise),
  passThroughOnException: () => undefined,
  props: {},
} as unknown as ExecutionContext;

/** The in-process handler of ops over `env`. */
export function opsInProcessHandler(env: DataPlaneEnv): InProcessHandler {
  const handler: InProcessHandler = (request, o) => handleDataPlane(request, env, moduleContext, { service: o.service });
  return withT2StubBridge(handler, env);
}

/** Module scope in ops/src/index.ts; env read lazily through `import { env } from 'cloudflare:workers'`. */
export function installOpsData(): void {
  const env = (): DataPlaneEnv => runtimeEnv as unknown as DataPlaneEnv;
  let cached: { env: DataPlaneEnv; handler: InProcessHandler } | null = null;
  const handlerOf = (): InProcessHandler => {
    const current = env();
    if (!cached || cached.env !== current) cached = { env: current, handler: opsInProcessHandler(current) };
    return cached.handler;
  };
  installDataInterceptor({
    handler: (request, o) => handlerOf()(request, o),
    serviceKey: () => env().SUPABASE_SERVICE_ROLE_KEY,
  });
}

export function createOpsDataFetch(env: DataPlaneEnv, fallback?: typeof fetch): typeof fetch {
  return createDataFetch({ handler: opsInProcessHandler(env), serviceKey: () => env.SUPABASE_SERVICE_ROLE_KEY }, fallback);
}
