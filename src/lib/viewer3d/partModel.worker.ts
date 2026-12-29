// Runs partModel.ts away from the page: a part with some hundred thousand triangles takes a second or so.
import { runJob, type BuildJob, type PartModel } from './partModel';

/** The memory of a model is handed over, not copied. */
const buffers = (m: PartModel): ArrayBuffer[] =>
  [m.positions, m.normals, m.indices, m.colors, m.sharp.positions, m.sharp.colors, m.smooth.positions, m.smooth.colors]
    .flatMap((a) => (a ? [a.buffer as ArrayBuffer] : []));

const scope = self as unknown as { onmessage: (e: MessageEvent<{ id: number; job: BuildJob }>) => void; postMessage(message: unknown, transfer?: Transferable[]): void };

// Tells the page that this file has arrived and runs (loadPart.ts).
scope.postMessage({ id: 0 });

scope.onmessage = ({ data: { id, job } }) => {
  try {
    const model = runJob(job);
    scope.postMessage({ id, model }, buffers(model));
  } catch (error) {
    scope.postMessage({ id, error: String((error as Error)?.message ?? error) });
  }
};
