// Memory for uploaded pictures (roadmap WP 2.6). A picture is read whole, and one isolate has 128 MB for all requests it
// answers at the same time, the public pages included. Every picture that is read therefore takes its size out of one
// budget first and gives it back when it is done.
//
//   const release = await takeMemory(bytes);   null = still no room after WAIT_MS: answer 503
//   const release = await takeMemory(bytes, WAIT_MS, true);   the same for a caller nobody has checked yet
//   const bytes = await readBody(stream, size, ms, idleMs);   exactly `size` bytes, or null when they do not arrive (in time)
//
// Rules
//   - A place is given back by itself after HOLD_MS: a request whose client went away may never run its last line.
//   - Callers without a Turnstile check or a signed address (the CAD add-in, roadmap WP 10.6) share one half of the budget:
//     whatever they do, the other half stays free for the pictures of customers.
//   - Waiting is asking again after a pause. A request must not wait for a promise of another one (Workers forbid it).

/** Largest picture the Worker reads. The browser makes larger ones smaller before the upload (src/lib/preparePicture.ts). */
export const MAX_CHECKED_BYTES = 20 * 1024 * 1024;
/** Two of the largest, or about ten usual photos, at the same time. */
export const MEMORY_BUDGET = 2 * MAX_CHECKED_BYTES;
/** What unchecked callers may hold of it together. */
export const UNCHECKED_BUDGET = MAX_CHECKED_BYTES;
/** Time to send a picture: 7 MB (the usual most) at half a megabit a second need two minutes. */
export const READ_MS = 150_000;
export const HOLD_MS = 180_000;
export const WAIT_MS = 8000;
const PAUSE_MS = 100;

const taken = new Set<{ bytes: number; until: number; unchecked: boolean }>();

function tryTake(bytes: number, unchecked: boolean): (() => void) | null {
  const now = Date.now();
  let used = 0;
  let usedUnchecked = 0;
  for (const place of taken) {
    if (place.until <= now) taken.delete(place);
    else {
      used += place.bytes;
      if (place.unchecked) usedUnchecked += place.bytes;
    }
  }
  if (used + bytes > MEMORY_BUDGET || (unchecked && usedUnchecked + bytes > UNCHECKED_BUDGET)) return null;
  const place = { bytes, until: now + HOLD_MS, unchecked };
  taken.add(place);
  return () => void taken.delete(place);
}

export async function takeMemory(bytes: number, waitMs = WAIT_MS, unchecked = false): Promise<(() => void) | null> {
  for (let waited = 0; ; waited += PAUSE_MS) {
    const release = tryTake(bytes, unchecked);
    if (release || waited >= waitMs) return release;
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
}

export async function readBody(body: ReadableStream<Uint8Array>, size: number, ms = READ_MS, idleMs = ms): Promise<Uint8Array | null> {
  const reader = body.getReader();
  const out = new Uint8Array(size);
  let tooLate: () => void = () => undefined;
  const late = new Promise<null>((resolve) => {
    tooLate = () => resolve(null);
  });
  const timer = setTimeout(tooLate, ms);
  let idle = setTimeout(tooLate, idleMs);
  let at = 0;
  try {
    for (;;) {
      const next = await Promise.race([reader.read(), late]);
      if (next?.done) return at === size ? out : null;
      if (!next || at + next.value.byteLength > size) break;
      out.set(next.value, at);
      at += next.value.byteLength;
      clearTimeout(idle);
      idle = setTimeout(tooLate, idleMs);
    }
  } catch {
    return null; // the client went away
  } finally {
    clearTimeout(timer);
    clearTimeout(idle);
  }
  void reader.cancel().catch(() => undefined);
  return null;
}
