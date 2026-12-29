// Reads STEP files for the tests with the same reader, the same settings and the same shape of the result as the browser
// (public/occt-worker.js and src/lib/occt.ts). The reader is a package of the site, so it is found in the main node_modules.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { UNFOLD_QUALITY, type SolidMesh } from '../../src/unfold';
import type { ReadQuality } from '../../src/unfold/quality';

interface Read { success: boolean; meshes?: { name?: string; attributes: { position: { array: number[] } }; index: { array: number[] }; brep_faces?: { first: number; last: number }[] }[] }
interface Reader { ReadStepFile(bytes: Uint8Array, params: Record<string, unknown>): Read }

let reader: Promise<Reader> | null = null;

export async function readStep(url: URL, quality: ReadQuality = UNFOLD_QUALITY): Promise<SolidMesh[]> {
  reader ??= (createRequire(import.meta.url)('occt-import-js') as () => Promise<Reader>)();
  const r = (await reader).ReadStepFile(new Uint8Array(readFileSync(url)), {
    linearUnit: 'millimeter', linearDeflectionType: 'absolute_value', linearDeflection: quality.deflection.mm, angularDeflection: quality.angle,
  });
  return (r.meshes ?? []).map((m) => ({
    name: m.name ?? '', positions: Float64Array.from(m.attributes.position.array), normals: null, indices: Uint32Array.from(m.index.array), faces: m.brep_faces ?? [],
  }));
}
