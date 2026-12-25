// Reads a request body with a limit; used by the /api/* router (step 2 of router.ts) and by /api/nda (src/nda.ts).

const EMPTY: Uint8Array = new Uint8Array(0);

export type BodyRead = { ok: true; bytes: Uint8Array } | { ok: false };

// Upper bound of an oversized body that is read and discarded before the answer.
const DRAIN_LIMIT_BYTES = 128 * 1024 * 1024;

// Reads the rest of an oversized body without keeping it, so that the refusal goes out after the client has sent its
// request (a client still uploading would otherwise see the connection drop instead of the answer).
async function drain(reader: ReadableStreamDefaultReader<Uint8Array>, alreadyRead: number): Promise<void> {
  let total = alreadyRead;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    total += value.byteLength;
    if (total > DRAIN_LIMIT_BYTES) {
      reader.cancel().catch(() => {});
      return;
    }
  }
}

// Reads the body once and refuses more than `limit` bytes: a declared Content-Length above the limit or the first byte
// over it. Nothing over the limit is kept in memory. The caller answers (413 in the router, 400 for /api/nda).
export async function readBodyCapped(request: Request, limit: number): Promise<BodyRead> {
  if (!request.body) return { ok: true, bytes: EMPTY };
  const reader = request.body.getReader();
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) {
    await drain(reader, 0);
    return { ok: false };
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await drain(reader, total);
      return { ok: false };
    }
    chunks.push(value);
  }
  if (chunks.length === 1) return { ok: true, bytes: chunks[0] };
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes };
}
