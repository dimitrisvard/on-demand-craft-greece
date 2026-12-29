// The flat pattern of a STEP file, made in the browser: the blank to cut before bending. No server takes part.
//
// readSolids(address, signal)     downloads and reads the file (the slow part: a second, for a perforated panel a minute)
// drawFlatPattern(solids, options) unfolds it; again with every change of the K-factor, without reading the file again
//
// Rules
//   - What goes wrong is a FlatPatternError: its message is one sentence for the person at the screen.
//   - Reading ends after READ_LIMIT_MS, or when the person closes the dialog (the signal).
//   - The worker that unfolds is stopped when it has had nothing to do for a minute, as the one that reads (../occt.ts).
//   - The address must be one of this site (awsS3Storage.getSignedUrl): the file store does not let a page read from it.
import { qualityFor, type SolidMesh, type UnfoldOptions } from '../../../workers/shared/src/unfold';
import { readStep, type StepMesh } from '../occt';
import { drawFlat, type FlatDrawing, type FlatJob } from './drawFlat';

export type { FlatDrawing } from './drawFlat';

export class FlatPatternError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FlatPatternError';
  }
}

export const READ_LIMIT_MS = 180_000;
const NO_FILE = 'The file could not be downloaded. Reload the page and try again.';
const NOT_READ = 'This STEP file could not be read. Reload the page and try again, or ask the customer for the file again.';
const TOO_SLOW = 'This file takes too long to read here. Make the flat pattern in your CAD program.';

export async function readSolids(address: string, signal?: AbortSignal): Promise<StepMesh[]> {
  const stop = new AbortController();
  const closed = (): void => stop.abort(signal?.reason);
  if (signal?.aborted) closed();
  signal?.addEventListener('abort', closed, { once: true });
  const limit = setTimeout(() => stop.abort(new FlatPatternError(TOO_SLOW)), READ_LIMIT_MS);
  const orElse = (message: string) => (): never => { throw stop.signal.aborted ? stop.signal.reason : new FlatPatternError(message); };
  try {
    const file = await fetch(address, { signal: stop.signal })
      .then((res) => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.arrayBuffer(); }) // i18n-ignore (replaced below)
      .catch(orElse(NO_FILE));
    return await readStep(file, qualityFor(new Uint8Array(file)), stop.signal).catch(orElse(NOT_READ));
  } finally {
    clearTimeout(limit);
    signal?.removeEventListener('abort', closed);
  }
}

// ---- unfolding in a worker ----------------------------------------------------------------------------------------------

let worker: Promise<Worker | null> | null = null;
let nextId = 1;
let idle: ReturnType<typeof setTimeout> | undefined;
const IDLE_MS = 60_000;
const waiting = new Map<number, (drawing: FlatDrawing | null) => void>();

/** The worker once it runs; null when it cannot be started, as in a page opened before the last release (its file is gone). */
function startWorker(): Promise<Worker | null> {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const w = new Worker(new URL('./drawFlat.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<{ id: number; drawing?: FlatDrawing }>) => {
      if (data.id === 0) { resolve(w); return; }
      const answer = waiting.get(data.id);
      waiting.delete(data.id);
      answer?.(data.drawing ?? null);
    };
    w.onerror = () => {
      w.terminate();
      worker = null;
      for (const answer of waiting.values()) answer(null);
      waiting.clear();
      resolve(null);
    };
  });
}

/** Unfolds one solid. Never fails: a refusal is an answer too. The page does the work itself when the worker cannot. */
export async function drawFlatPattern(solids: SolidMesh[], options: UnfoldOptions): Promise<FlatDrawing> {
  const job: FlatJob = { solids, options };
  const w = await (worker ??= startWorker());
  if (!w) return drawFlat(job);
  const id = nextId++;
  clearTimeout(idle);
  const drawing = await new Promise<FlatDrawing | null>((resolve) => {
    waiting.set(id, resolve);
    w.postMessage({ id, job });
  });
  if (waiting.size === 0) {
    clearTimeout(idle);
    idle = setTimeout(() => {
      worker = null;
      w.terminate();
    }, IDLE_MS);
  }
  return drawing ?? drawFlat(job);
}
