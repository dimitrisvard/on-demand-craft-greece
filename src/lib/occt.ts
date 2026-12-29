// The one place that reads STEP files in the browser: OpenCascade as WebAssembly (occt-import-js, public/occt-worker.js).
// Used by the 3D viewers, the small previews and the flat pattern.
//
// Rules
//   - The file is read in a worker, so the page stays responsive. The worker is stopped when it has had nothing to do for
//     a minute: the memory a large file needed is only given back that way.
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

let worker: Worker | null = null;
let nextId = 1;
const IDLE_MS = 60_000;
let idle: ReturnType<typeof setTimeout> | undefined;
const waiting = new Map<number, { resolve: (m: StepMesh[]) => void; reject: (e: Error) => void }>();

function stopWorker(reason: string): void {
  worker?.terminate();
  worker = null;
  for (const w of waiting.values()) w.reject(new Error(reason));
  waiting.clear();
}

function readInWorker(bytes: Uint8Array, quality: StepQuality): Promise<StepMesh[]> {
  if (!worker) {
    worker = new Worker('/occt-worker.js');
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const w = waiting.get(event.data.id);
      waiting.delete(event.data.id);
      if (event.data.meshes) w?.resolve(event.data.meshes);
      else w?.reject(new Error(event.data.error || 'STEP file could not be read')); // i18n-ignore (logged, not shown)
      if (!waiting.size) idle = setTimeout(() => stopWorker('idle'), IDLE_MS);
    };
    // Also when the script or the WebAssembly file could not be loaded: the next call starts afresh.
    worker.onerror = () => stopWorker('STEP reader stopped');
  }
  clearTimeout(idle);
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker?.postMessage({ id, bytes, params: paramsOf(quality) });
  });
}

/** The parts of a STEP file as triangles. Rejects when the file cannot be read or holds no solid or surface. */
export async function readStep(file: ArrayBuffer | Uint8Array, quality: StepQuality = viewerQuality(file.byteLength)): Promise<StepMesh[]> {
  const bytes = file instanceof Uint8Array ? file : new Uint8Array(file);
  const meshes = await readInWorker(bytes, quality);
  if (meshes.length === 0) throw new Error('no geometry'); // i18n-ignore (logged, not shown)
  return meshes;
}
