// Reads a STEP file away from the page, so that the page never stands still (src/lib/occt.ts sends the messages).
// A classic worker on purpose: occt-import-js is a classic script. LGPL-2.1, https://github.com/kovacsv/occt-import-js
importScripts('/occt-import-js.js');

let ready = null;

onmessage = async (event) => {
  const { id, bytes, params } = event.data;
  try {
    let result;
    try {
      ready = ready || occtimportjs({ locateFile: (name) => '/' + name });
      result = (await ready).ReadStepFile(bytes, params);
    } catch (error) {
      // The WebAssembly file did not arrive, or the reader crashed (out of memory, a broken file): a module in that state
      // stays unusable, so the next file and "Try again" get a fresh one.
      ready = null;
      throw error;
    }
    if (!result.success) throw new Error('not a readable STEP file');
    const move = [];
    const meshes = result.meshes.map((m) => {
      const mesh = {
        name: m.name || '',
        color: m.color || null,
        positions: Float64Array.from(m.attributes.position.array),
        normals: m.attributes.normal ? Float64Array.from(m.attributes.normal.array) : null,
        indices: Uint32Array.from(m.index.array),
        faces: m.brep_faces || [],
      };
      move.push(mesh.positions.buffer, mesh.indices.buffer);
      if (mesh.normals) move.push(mesh.normals.buffer);
      return mesh;
    });
    postMessage({ id, meshes }, move);
  } catch (error) {
    postMessage({ id, error: String((error && error.message) || error) });
  }
};
