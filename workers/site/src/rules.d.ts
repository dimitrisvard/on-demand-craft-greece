// Module types of the wrangler `rules` of microns-site (wrangler.jsonc): a .ttf import is a Data module (its
// bytes); a .wasm import is a compiled WebAssembly module (wrangler's default rule). vitest.config.ts mirrors both
// for the Node tests. No top-level import or export: this file stays a global script so these blocks declare modules.

declare module '*.ttf' {
  const bytes: ArrayBuffer;
  export default bytes;
}

declare module '*.wasm' {
  const module: WebAssembly.Module;
  export default module;
}
