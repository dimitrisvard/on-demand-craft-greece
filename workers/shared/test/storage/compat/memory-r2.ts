// In-memory R2Bucket for the storage-surface tests (T1). Unlike the R2 view of fake-s3.ts it keeps the whole
// httpMetadata (cacheControl included), accepts every value type of R2 put (string, ArrayBuffer, views, Blob,
// ReadableStream), lists with a delimiter (`delimitedPrefixes`) and returns metadata in a listing only when
// `include` asks for it, as the R2 binding does. put honours onlyIf etagMatches / etagDoesNotMatch ('*' = any
// object) and returns null when the condition fails. Every call is recorded; `failNext()` makes the next call of
// an operation throw, as a store outage would.

export interface MemoryObject {
  body: Uint8Array;
  httpMetadata: R2HTTPMetadata;
  customMetadata: Record<string, string>;
  uploaded: Date;
  etag: string;
  version: string;
}

export interface MemoryR2 {
  readonly binding: R2Bucket;
  readonly calls: Array<{ op: 'head' | 'get' | 'put' | 'delete' | 'list'; key: string; result?: 'ok' | 'missing' | 'precondition' }>;
  seed(key: string, body: Uint8Array | string, o?: { contentType?: string; cacheControl?: string; customMetadata?: Record<string, string>; uploaded?: Date }): void;
  object(key: string): MemoryObject | undefined;
  text(key: string): string | undefined;
  keys(): string[];
  failNext(op: 'head' | 'get' | 'put' | 'delete' | 'list'): void;
  /** The clock used for `uploaded` (seconds resolution, as R2 reports). */
  now: () => number;
}

function compareKeys(a: string, b: string): number {
  const ia = [...a];
  const ib = [...b];
  for (let i = 0; i < Math.min(ia.length, ib.length); i++) {
    const d = (ia[i].codePointAt(0) as number) - (ib[i].codePointAt(0) as number);
    if (d !== 0) return d;
  }
  return ia.length - ib.length;
}

/** A content-derived ETag (32 hex characters; the same bytes give the same ETag). */
async function contentEtag(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest.subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function bytesOf(value: unknown): Promise<Uint8Array> {
  if (value === null || value === undefined) return new Uint8Array();
  if (typeof value === 'string') return new TextEncoder().encode(value);
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  if (value instanceof Blob) return new Uint8Array(await value.arrayBuffer());
  if (value instanceof ReadableStream) return new Uint8Array(await new Response(value).arrayBuffer());
  throw new TypeError('memory-r2: unsupported put value');
}

function metadataOf(value: R2HTTPMetadata | Headers | undefined): R2HTTPMetadata {
  if (!value) return {};
  if (value instanceof Headers) {
    const out: R2HTTPMetadata = {};
    const ct = value.get('content-type');
    const cc = value.get('cache-control');
    if (ct !== null) out.contentType = ct;
    if (cc !== null) out.cacheControl = cc;
    return out;
  }
  return { ...value };
}

export function createMemoryR2(o: { now?: () => number } = {}): MemoryR2 {
  const objects = new Map<string, MemoryObject>();
  const calls: MemoryR2['calls'] = [];
  const failing = new Set<string>();
  let versions = 0;
  const state: MemoryR2 = {
    binding: undefined as unknown as R2Bucket,
    calls,
    now: o.now ?? (() => Date.now()),
    seed(key, body, opts = {}) {
      const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body);
      const etag = `seed${(++versions).toString(16).padStart(28, '0')}`;
      objects.set(key, {
        body: bytes,
        httpMetadata: { ...(opts.contentType ? { contentType: opts.contentType } : {}), ...(opts.cacheControl ? { cacheControl: opts.cacheControl } : {}) },
        customMetadata: { ...(opts.customMetadata ?? {}) },
        uploaded: opts.uploaded ?? new Date(Math.floor(state.now() / 1000) * 1000),
        etag,
        version: (++versions).toString(16).padStart(32, 'a'),
      });
    },
    object: (key) => objects.get(key),
    text: (key) => {
      const obj = objects.get(key);
      return obj ? new TextDecoder().decode(obj.body) : undefined;
    },
    keys: () => [...objects.keys()].sort(compareKeys),
    failNext(op) {
      failing.add(op);
    },
  };

  function maybeFail(op: string): void {
    if (failing.delete(op)) throw new Error(`memory-r2: ${op} failed`);
  }

  function r2Object(key: string, obj: MemoryObject, include: { http: boolean; custom: boolean } = { http: true, custom: true }): R2Object {
    return {
      key,
      version: obj.version,
      size: obj.body.byteLength,
      etag: obj.etag,
      httpEtag: `"${obj.etag}"`,
      checksums: { toJSON: () => ({}) },
      uploaded: obj.uploaded,
      httpMetadata: include.http ? { ...obj.httpMetadata } : undefined,
      customMetadata: include.custom ? { ...obj.customMetadata } : undefined,
      storageClass: 'Standard',
      writeHttpMetadata(headers: Headers) {
        if (obj.httpMetadata.contentType) headers.set('content-type', obj.httpMetadata.contentType);
        if (obj.httpMetadata.cacheControl) headers.set('cache-control', obj.httpMetadata.cacheControl);
      },
    } as unknown as R2Object;
  }

  const binding = {
    async head(key: string) {
      maybeFail('head');
      const obj = objects.get(key);
      calls.push({ op: 'head', key, result: obj ? 'ok' : 'missing' });
      return obj ? r2Object(key, obj) : null;
    },
    async get(key: string) {
      maybeFail('get');
      const obj = objects.get(key);
      calls.push({ op: 'get', key, result: obj ? 'ok' : 'missing' });
      if (!obj) return null;
      const bytes = obj.body.slice();
      return Object.assign(r2Object(key, obj), {
        body: new Response(bytes).body,
        bodyUsed: false,
        arrayBuffer: async () => bytes.buffer,
        bytes: async () => bytes,
        text: async () => new TextDecoder().decode(bytes),
      });
    },
    async put(key: string, value: unknown, opts: R2PutOptions = {}) {
      maybeFail('put');
      const existing = objects.get(key);
      const onlyIf = opts.onlyIf as R2Conditional | undefined;
      if (onlyIf) {
        const current = existing ? existing.etag : null;
        const strip = (e: string) => e.replace(/"/g, '');
        const matchFails = onlyIf.etagMatches !== undefined && (current === null || (onlyIf.etagMatches !== '*' && strip(onlyIf.etagMatches) !== current));
        const noneFails = onlyIf.etagDoesNotMatch !== undefined && current !== null && (onlyIf.etagDoesNotMatch === '*' || strip(onlyIf.etagDoesNotMatch) === current);
        if (matchFails || noneFails) {
          calls.push({ op: 'put', key, result: 'precondition' });
          return null;
        }
      }
      const body = await bytesOf(value);
      const obj: MemoryObject = {
        body,
        httpMetadata: metadataOf(opts.httpMetadata),
        customMetadata: { ...(opts.customMetadata ?? {}) },
        uploaded: new Date(Math.floor(state.now() / 1000) * 1000),
        etag: await contentEtag(body),
        version: (++versions).toString(16).padStart(32, 'b'),
      };
      objects.set(key, obj);
      calls.push({ op: 'put', key, result: 'ok' });
      return r2Object(key, obj);
    },
    async delete(keys: string | string[]) {
      maybeFail('delete');
      const list = Array.isArray(keys) ? keys : [keys];
      if (list.length > 1000) throw new Error('memory-r2: delete takes at most 1000 keys');
      for (const key of list) {
        calls.push({ op: 'delete', key, result: objects.has(key) ? 'ok' : 'missing' });
        objects.delete(key);
      }
    },
    async list(opts: R2ListOptions = {}) {
      maybeFail('list');
      const prefix = opts.prefix ?? '';
      calls.push({ op: 'list', key: prefix });
      const limit = Math.min(opts.limit ?? 1000, 1000);
      const after = opts.cursor ? decodeURIComponent(opts.cursor) : opts.startAfter ?? '';
      const include = { http: opts.include?.includes('httpMetadata') ?? false, custom: opts.include?.includes('customMetadata') ?? false };
      // Entries in key order: objects, and with a delimiter one entry per common prefix.
      const entries: Array<{ sortKey: string; object?: [string, MemoryObject]; prefix?: string }> = [];
      const seenPrefixes = new Set<string>();
      for (const [key, obj] of [...objects.entries()].sort(([a], [b]) => compareKeys(a, b))) {
        if (!key.startsWith(prefix)) continue;
        if (opts.delimiter) {
          const at = key.indexOf(opts.delimiter, prefix.length);
          if (at !== -1) {
            const common = key.slice(0, at + opts.delimiter.length);
            if (!seenPrefixes.has(common)) {
              seenPrefixes.add(common);
              entries.push({ sortKey: common, prefix: common });
            }
            continue;
          }
        }
        entries.push({ sortKey: key, object: [key, obj] });
      }
      const remaining = entries.filter((e) => !after || compareKeys(e.sortKey, after) > 0);
      const page = remaining.slice(0, limit);
      const truncated = remaining.length > page.length;
      return {
        objects: page.filter((e) => e.object).map((e) => r2Object(e.object![0], e.object![1], include)),
        delimitedPrefixes: page.filter((e) => e.prefix).map((e) => e.prefix as string),
        truncated,
        ...(truncated ? { cursor: encodeURIComponent(page[page.length - 1].sortKey) } : {}),
      };
    },
  };
  (state as { binding: R2Bucket }).binding = binding as unknown as R2Bucket;
  return state;
}
