// Shading of a triangle mesh: smooth across a bend or a hole, sharp at an edge. Used by the three 3D viewers.
//
// STEP files arrive as triangles with shared corners. Averaging the normals of every triangle at a corner, also of the
// face around the edge, tilts the light on a flat face towards its corners: star-shaped shadows. Here only faces that
// meet at less than CREASE are averaged. A tessellated 90° bend has far smaller steps, so it stays round.
// @ts-expect-error: no types for BufferGeometryUtils
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils';
import type { BufferGeometry } from 'three';

const CREASE = Math.PI / 6;

export function shadedGeometry(geom: BufferGeometry): BufferGeometry {
  try {
    return toCreasedNormals(geom, CREASE) as BufferGeometry;
  } catch {
    geom.computeVertexNormals();
    return geom;
  }
}
