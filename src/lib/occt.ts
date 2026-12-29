// The one place that reads STEP files in the browser: OpenCascade as WebAssembly (occt-import-js, public/occt-worker.js).
// Used by the 3D viewers, the small previews and the flat pattern.
//
// Rules
//   - The file is read in a worker, so the page stays responsive. The worker is stopped when it has had nothing to do for
//     a minute: the memory a large file needed is only given back that way.
//   - One file at a time. A reading that may be ended (a signal) is one that somebody waits for: it gets a second worker
//     when the first is busy with the pictures of the page. A part with a thousand holes takes a minute to read.
//   - Lengths come out in millimetres, whatever unit the file uses.
//   - The corners of the triangles lie on the true surfaces of the part (only the straight pieces between them are
//     approximate), and neighbouring faces share the corners of their common edge. `faces` names the triangles of each
//     face of the CAD model. The flat pattern depends on all three.

/** Triangles of one face of the CAD model: first and last triangle, both included. */
export interface StepFace { first: number; last: number; color: number[] | null }

export interface StepMesh {
  name: string;
  color: number[] | null;
  /** x, y, z per corner, in mm. */
  positions: Float64Array;
  normals: Float64Array | null;
  indices: Uint32Array;
  faces: StepFace[];
}

export interface StepQuality {
  /** Largest distance between a triangle and the true surface: in mm, or as a share of the size of the part. */
  deflection: { mm: number } | { ofSize: number };
  /** Largest angle between two neighbouring triangles of a round face, in radians. */
  angle?: number;
}

/**
 * For the viewers: round faces look round at any zoom. A file of some megabytes holds hundreds of faces, each of them small
 * on the screen: with larger steps it is read in little more than half the time, and turns more easily.
 */
export const viewerQuality = (bytes: number): StepQuality =>
  bytes < 1_500_000 ? { deflection: { ofSize: 0.0005 }, angle: 0.12 } : { deflection: { ofSize: 0.001 }, angle: 0.25 };

interface Reply { id: number; meshes?: StepMesh[]; error?: string }

const paramsOf = (q: StepQuality) => ({
  linearUnit: 'millimeter',
  ...('mm' in q.deflection
    ? { linearDeflectionType: 'absolute_value', linearDeflection: q.deflection.mm }
    : { linearDeflectionType: 'bounding_box_ratio', linearDeflection: q.deflection.ofSize }),
  ...(q.angle ? { angularDeflection: q.angle } : {}),
});

interface Job { bytes: Uint8Array; quality: StepQuality; resolve: (m: StepMesh[]) => void; reject: (e: unknown) => void }

const IDLE_MS = 60_000;
let nextId = 1;

/** One worker with the files that wait for it. It gets one file at a time, so that a file can be taken back. */
function makeReader() {
  let worker: Worker | null = null;
  let current: Job | null = null;
  const queue: Job[] = [];
  let idle: ReturnType<typeof setTimeout> | undefined;

  const stop = (): void => {
    worker?.terminate();
    worker = null;
  };

  /** Ends the file being read and goes on with the next one. */
  const done = (finish: (job: Job) => void): void => {
    const job = current;
    current = null;
    if (job) finish(job);
    next();
  };

  const start = (): Worker => {
    const w = new Worker('/occt-worker.js');
    w.onmessage = ({ data }: MessageEvent<Reply>) => {
      if (w === worker) done((job) => (data.meshes ? job.resolve(data.meshes) : job.reject(new Error(data.error || 'STEP file could not be read')))); // i18n-ignore (logged, not shown)
    };
    // Also when the script or the WebAssembly file could not be loaded: the next file starts afresh.
    w.onerror = () => {
      if (w !== worker) return;
      stop();
      done((job) => job.reject(new Error('STEP reader stopped'))); // i18n-ignore (logged, not shown)
    };
    return w;
  };

  const next = (): void => {
    if (current) return;
    clearTimeout(idle);
    current = queue.shift() ?? null;
    if (!current) {
      idle = setTimeout(stop, IDLE_MS);
      return;
    }
    worker ??= start();
    worker.postMessage({ id: nextId++, bytes: current.bytes, params: paramsOf(current.quality) });
  };

  return {
    busy: (): boolean => current !== null,
    read: (bytes: Uint8Array, quality: StepQuality, signal?: AbortSignal): Promise<StepMesh[]> => new Promise((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      const job: Job = { bytes, quality, resolve, reject };
      queue.push(job);
      signal?.addEventListener('abort', () => {
        if (current === job) {
          // OpenCascade cannot be interrupted, only stopped.
          stop();
          done((j) => j.reject(signal.reason));
        } else if (queue.includes(job)) {
          queue.splice(queue.indexOf(job), 1);
          reject(signal.reason);
        }
      }, { once: true });
      next();
    }),
  };
}

const shared = makeReader();
const second = makeReader();

/**
 * The parts of a STEP file as triangles. Rejects when the file cannot be read or holds no solid or surface, and with the
 * reason of the signal when that ends the reading.
 */
export async function readStep(file: ArrayBuffer | Uint8Array, quality: StepQuality = viewerQuality(file.byteLength), signal?: AbortSignal): Promise<StepMesh[]> {
  const bytes = file instanceof Uint8Array ? file : new Uint8Array(file);
  const meshes = await (signal && shared.busy() ? second : shared).read(bytes, quality, signal);
  if (meshes.length === 0) throw new Error('no geometry'); // i18n-ignore (logged, not shown)
  return meshes;
}
