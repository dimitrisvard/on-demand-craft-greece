// @vitest-environment node
// The two workers behind the 3D viewers: what happens when one of them does not start, and how fine a STEP file is read.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { viewerQuality } from '@/lib/occt';

const triangle = 'solid a\nouter loop vertex 0 0 0 vertex 10 0 0 vertex 0 20 0 endloop\nendsolid';

/** The page asks for a part; `start` says what its model worker does once it is there. */
async function read(start: (w: { onmessage: ((e: unknown) => void) | null; onerror: (() => void) | null }) => void) {
  vi.resetModules();
  const jobs: unknown[] = [];
  let stopped = 0;
  vi.stubGlobal('Worker', class {
    onmessage: ((e: unknown) => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() { setTimeout(() => start(this), 5); }
    postMessage(m: { id: number }) { jobs.push(m); setTimeout(() => this.onmessage?.({ data: { id: m.id, model: { size: 'from the worker', sharp: {}, smooth: {} } } }), 5); }
    terminate() { stopped++; }
  });
  vi.stubGlobal('fetch', async () => new Response(triangle));
  const { loadPart } = await import('@/lib/viewer3d/loadPart');
  const model = await loadPart('https://files.test/part.stl', 'part.stl');
  return { size: model.size as unknown, jobs: jobs.length, stopped };
}

describe('the worker that builds the model', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('gets the work once it runs', async () => {
    expect(await read((w) => w.onmessage!({ data: { id: 0 } }))).toEqual({ size: 'from the worker', jobs: 1, stopped: 0 });
  });

  it('is replaced by the page itself when its file is gone, as in a page opened before the last release', async () => {
    expect(await read((w) => w.onerror!())).toEqual({ size: [10, 20, 0], jobs: 0, stopped: 1 });
  });
});

describe('the worker that reads STEP files', () => {
  it('takes a fresh reader after one that did not arrive', async () => {
    const said: { id: number; meshes?: unknown[]; error?: string }[] = [];
    let tries = 0;
    const scope = {
      importScripts() {},
      postMessage(m: { id: number }) { said.push(m); },
      occtimportjs: async () => {
        if (++tries === 1) throw new Error('no connection');
        return { ReadStepFile: () => ({ success: true, meshes: [{ attributes: { position: { array: [0, 0, 0] } }, index: { array: [0, 0, 0] } }] }) };
      },
    } as { onmessage?: (e: unknown) => Promise<void> };
    runInNewContext(readFileSync('public/occt-worker.js', 'utf8'), scope);
    for (const id of [1, 2, 3]) await scope.onmessage!({ data: { id, bytes: new Uint8Array(1), params: {} } });
    expect(said.map((m) => m.error ?? m.meshes!.length)).toEqual(['no connection', 1, 1]);
    expect(tries).toBe(2);
  });

  it('reads a heavy file with larger steps', () => {
    const [small, heavy] = [viewerQuality(700_000), viewerQuality(5_000_000)];
    expect(heavy.angle!).toBeGreaterThan(small.angle!);
    expect(heavy.angle!).toBeLessThan(0.3);
  });
});
