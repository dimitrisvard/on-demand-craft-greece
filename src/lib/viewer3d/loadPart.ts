// Reads a part file for the 3D viewers and keeps what it read, so that the small picture, the viewer and a second look
// at the same part cost one download and one reading.
//
// loadPart(address or file, name)   STEP, STL, OBJ, GLB, GLTF; rejects with PartError when it cannot be shown
//
// Rules
//   - STEP is read in src/lib/occt.ts, everything else that takes time in partModel.worker.ts: the page never stands still.
//   - The store holds the parts used last, up to STORE_BYTES. It lives as long as the page. A failure is not kept.
import { readStep } from '../occt';
import { runJob, type BuildJob, type PartModel, type RawSolid } from './partModel';

export type PartKind = 'step' | 'stl' | 'obj' | 'gltf' | 'dxf' | 'other';

export function partKind(name: string): PartKind {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'step' || ext === 'stp') return 'step';
  if (ext === 'glb' || ext === 'gltf') return 'gltf';
  return ext === 'stl' || ext === 'obj' || ext === 'dxf' ? ext : 'other';
}

/** `download`: the file did not arrive. `read`: it arrived and could not be read. */
export class PartError extends Error {
  constructor(readonly reason: 'download' | 'read', cause: unknown) {
    super(String((cause as Error)?.message ?? cause));
    this.name = 'PartError';
  }
}

// ---- building the model in a worker ------------------------------------------------------------------------------------

let worker: Promise<Worker | null> | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (m: PartModel) => void; reject: (e: Error) => void }>();

/**
 * The worker once it runs. Null when it cannot be started: its file belongs to one release of the site, so in a page that
 * was opened before the last release it is gone. Then the page does the work itself, slower but right.
 */
function startWorker(): Promise<Worker | null> {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const w = new Worker(new URL('./partModel.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<{ id: number; model?: PartModel; error?: string }>) => {
      if (data.id === 0) { resolve(w); return; }
      const job = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.model) job?.resolve(data.model); else job?.reject(new Error(data.error));
    };
    w.onerror = () => {
      w.terminate();
      worker = null;
      for (const job of waiting.values()) job.reject(new Error('model worker stopped'));
      waiting.clear();
      resolve(null);
    };
  });
}

async function build(job: BuildJob, move: Transferable[]): Promise<PartModel> {
  const w = await (worker ??= startWorker());
  // Only now is the memory of the file handed over: a worker that never starts must not take it along.
  if (!w) return runJob(job);
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.postMessage({ id, job }, move);
  });
}

// ---- the kinds of files ------------------------------------------------------------------------------------------------

async function fromGltf(buffer: ArrayBuffer): Promise<PartModel> {
  const { gltfSolids } = await import('./gltf');
  // The glTF standard counts in metres.
  return build({ kind: 'solids', solids: await gltfSolids(buffer), up: 'y', scale: 1000 }, []);
}

async function fromStep(buffer: ArrayBuffer): Promise<PartModel> {
  const solids: RawSolid[] = (await readStep(buffer)).map((m) => ({ positions: m.positions, normals: m.normals, indices: m.indices, faces: m.faces, color: m.color }));
  const move = solids.flatMap((s) => [s.positions, s.normals, s.indices].flatMap((a) => (a ? [(a as Float64Array).buffer as ArrayBuffer] : [])));
  return build({ kind: 'solids', solids, up: 'z' }, move);
}

async function bytesOf(source: string | File): Promise<ArrayBuffer> {
  if (typeof source !== 'string') return source.arrayBuffer();
  const res = await fetch(source);
  if (!res.ok) throw new Error(`HTTP ${res.status}`); // i18n-ignore (logged, not shown)
  return res.arrayBuffer();
}

async function read(source: string | File, name: string): Promise<PartModel> {
  const kind = partKind(name);
  let buffer: ArrayBuffer;
  try { buffer = await bytesOf(source); } catch (e) { throw new PartError('download', e); }
  try {
    if (kind === 'step') return await fromStep(buffer);
    if (kind === 'gltf') return await fromGltf(buffer);
    if (kind === 'stl' || kind === 'obj') return await build({ kind, buffer }, [buffer]);
    throw new Error(`no reader for ${kind}`);
  } catch (e) {
    throw new PartError('read', e);
  }
}

// ---- the store ---------------------------------------------------------------------------------------------------------

/** About 1.5 million triangles: a page of ordinary parts, or a few heavy ones. */
export const STORE_BYTES = 120 * 1024 * 1024;

const bytes = (m: PartModel) => [m.positions, m.normals, m.indices, m.colors, m.sharp.positions, m.sharp.colors, m.smooth.positions, m.smooth.colors]
  .reduce((s, a) => s + (a?.byteLength ?? 0), 0);

const store = new Map<string | File, { model: Promise<PartModel>; bytes: number }>();

export function loadPart(source: string | File, name: string): Promise<PartModel> {
  const known = store.get(source);
  if (known) {
    // Used last: moved to the end.
    store.delete(source);
    store.set(source, known);
    return known.model;
  }
  const entry = { model: read(source, name), bytes: 0 };
  store.set(source, entry);
  entry.model.then(
    (m) => {
      entry.bytes = bytes(m);
      let total = 0;
      for (const e of store.values()) total += e.bytes;
      for (const [key, e] of store) {
        if (total <= STORE_BYTES) break;
        if (e === entry || !e.bytes) continue;
        store.delete(key);
        total -= e.bytes;
      }
    },
    () => { if (store.get(source) === entry) store.delete(source); },
  );
  return entry.model;
}
