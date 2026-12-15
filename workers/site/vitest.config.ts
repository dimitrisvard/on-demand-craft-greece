// Unit tests of microns-site run in Node (vitest), with Workers globals (caches, env bindings, fetch) stubbed per
// test. Files outside workers/site (api/*.js, middleware/*) are imported by relative path.
// Plugin wrangler-rules mirrors the module rules of wrangler.jsonc (src/rules.d.ts): a .ttf import is an
// ArrayBuffer of its bytes, a .wasm import a compiled WebAssembly.Module.
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vitest/config';

function wranglerRules(): Plugin {
  return {
    name: 'wrangler-rules',
    enforce: 'pre',
    load(id) {
      const file = id.split('?')[0];
      if (!/\.(ttf|wasm)$/.test(file)) return null;
      const base64 = readFileSync(file).toString('base64');
      const bytes = `const bytes = Uint8Array.from(atob(${JSON.stringify(base64)}), (c) => c.charCodeAt(0));`;
      return file.endsWith('.wasm')
        ? `${bytes}\nexport default new WebAssembly.Module(bytes);`
        : `${bytes}\nexport default bytes.buffer;`;
    },
  };
}

export default defineConfig({
  plugins: [wranglerRules()],
  test: {
    // The .wasm import of src/og/render.ts lives in node_modules: inline it so the plugin, not Node, loads it.
    server: { deps: { inline: [/@resvg\/resvg-wasm/] } },
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
