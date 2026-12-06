// Object keys `<bucket>/<path>` of the microns-storage bucket and the storage error type (PHASE7_SPEC.md §4.10.2,
// §4.10.4).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-6 implements the bodies.

/**
 * A storage-style failure: HTTP status plus the `{statusCode, error, message}` body (§4.10.3). Explicit fields
 * instead of the parameter properties of §4.10.4 (erasable syntax, as every class of §4), same constructor order
 * (BA7-6).
 */
export class StorageError extends Error {
  readonly status: number;
  readonly statusCode: string;
  readonly error: string;
  constructor(status: number, statusCode: string, error: string, message: string) {
    super(message);
    this.status = status;
    this.statusCode = statusCode;
    this.error = error;
  }
}

/** Normalised R2 key; throws StorageError 400 'InvalidKey' (§4.10.2). */
export function objectKey(bucket: string, rawPath: string): string {
  throw new Error('not implemented: WP7-6');
}
