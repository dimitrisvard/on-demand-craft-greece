// GLB and GLTF files as plain triangles. Loaded only when such a file is opened.
import { Matrix4, type Mesh, type MeshStandardMaterial, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import dracoDecoder from 'three/examples/jsm/libs/draco/gltf/draco_decoder.js?url';
import type { RawSolid } from './partModel';

/** Packed files need this decoder. It comes from our own address, not from a public host. */
class OwnDraco extends DRACOLoader {
  _loadLibrary(): Promise<string> { return fetch(dracoDecoder).then((r) => r.text()); }
}

/** Bodies in the units of the file. Pictures on the surface are left out; a plain colour is kept. */
export async function gltfSolids(buffer: ArrayBuffer): Promise<RawSolid[]> {
  const draco = new OwnDraco().setDecoderConfig({ type: 'js' });
  try {
    const { scene } = await new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder).parseAsync(buffer, '');
    scene.updateMatrixWorld(true);
    const solids: RawSolid[] = [];
    scene.traverse((o) => {
      const mesh = o as Mesh;
      const p = mesh.isMesh ? mesh.geometry.getAttribute('position') : null;
      if (!p) return;
      const positions = new Float64Array(p.count * 3);
      const v = new Vector3();
      const world = new Matrix4().copy(mesh.matrixWorld);
      for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(world).toArray(positions, i * 3);
      const index = mesh.geometry.getIndex();
      const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial;
      // White is what a file says that says nothing.
      const plain = m?.color && !m.map && m.color.getHex() !== 0xffffff;
      solids.push({ positions, indices: index ? Uint32Array.from(index.array) : null, color: plain ? m.color.toArray() : null });
    });
    return solids;
  } finally {
    draco.dispose();
  }
}
