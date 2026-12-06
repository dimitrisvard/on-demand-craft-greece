// In-process data access: the fetch interceptor for the in-process and legacy origins (PHASE7_SPEC.md §4.13,
// F7-3, F7-5).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-7 implements the bodies.

export { INTERNAL_DATA_ORIGIN, LEGACY_DATA_ORIGINS } from './constants';

export type InProcessHandler = (request: Request, o: { service: boolean }) => Promise<Response>;

export interface InterceptorOptions { handler: InProcessHandler; serviceKey(): string | undefined; force?: boolean }

/** F7-5: key of at least 32 characters, constant-time `apikey` match, no other bearer. */
export function isServiceRequest(headers: Headers, serviceKey: string | undefined): boolean {
  throw new Error('not implemented: WP7-7');
}

/** Idempotent; active only when navigator.userAgent === 'Cloudflare-Workers' or `force`. */
export function installDataInterceptor(o: InterceptorOptions): void {
  throw new Error('not implemented: WP7-7');
}

/** Tests. */
export function uninstallDataInterceptor(): void {
  throw new Error('not implemented: WP7-7');
}

/** Explicit seam, no global patch. */
export function createDataFetch(o: InterceptorOptions, fallback?: typeof fetch): typeof fetch {
  throw new Error('not implemented: WP7-7');
}

export function isDataOrigin(url: string): boolean {
  throw new Error('not implemented: WP7-7');
}
