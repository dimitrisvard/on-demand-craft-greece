// Runs drawFlat.ts away from the page: most parts take some milliseconds, a panel with hundreds of holes some seconds.
import { drawFlat, type FlatJob } from './drawFlat';

const scope = self as unknown as { onmessage: (e: MessageEvent<{ id: number; job: FlatJob }>) => void; postMessage(message: unknown): void };

// Tells the page that this file has arrived and runs (index.ts).
scope.postMessage({ id: 0 });

scope.onmessage = ({ data: { id, job } }) => {
  try {
    scope.postMessage({ id, drawing: drawFlat(job) });
  } catch (error) {
    scope.postMessage({ id, error: String((error as Error)?.message ?? error) });
  }
};
