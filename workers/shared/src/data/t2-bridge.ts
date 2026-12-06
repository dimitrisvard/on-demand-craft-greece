// T2-only seams and their runtime guard (PHASE7_SPEC.md G7-9, §5.5).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

/**
 * False (and the seam logs `t2 seam refused` once per isolate and behaves as if the T2 var were absent) when a
 * production-only binding is bound (AI, QUOTES_INDEX, BROWSER) or the request URL host is not 127.0.0.1 or
 * localhost. `env` is any Worker env object: §5.5 types it `Readonly<Record<string, unknown>>`, which an interface
 * type such as OpsEnv or Env does not satisfy (no index signature), so it is typed `object` (BA7-5).
 */
export function t2SeamsAllowed(env: object, url: URL): boolean {
  throw new Error('not implemented: WP7-7');
}
