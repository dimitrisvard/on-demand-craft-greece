// PNG rendering of a preview card (SEO audit Phase 5.3): resvg-wasm with the bundled Liberation Sans Bold. Imported
// lazily by ./route.ts, so the wasm module is compiled only in an isolate that serves a card.

import { initWasm, Resvg } from '@resvg/resvg-wasm';
import wasmModule from '@resvg/resvg-wasm/index_bg.wasm';
import fontBytes from './LiberationSans-Bold.ttf';

let ready: Promise<void> | null = null;

function init(): Promise<void> {
  if (!ready) {
    ready = initWasm(wasmModule).catch((err) => {
      ready = null; // a failed init is retried by the next request
      throw err;
    });
  }
  return ready;
}

/** Render a card SVG (./card.ts cardSvg) to PNG bytes. */
export async function renderCardPng(svg: string): Promise<Uint8Array> {
  await init();
  const resvg = new Resvg(svg, {
    font: { fontBuffers: [new Uint8Array(fontBytes)], loadSystemFonts: false, defaultFontFamily: 'Liberation Sans' },
    fitTo: { mode: 'original' },
  });
  try {
    const image = resvg.render();
    try {
      return image.asPng();
    } finally {
      image.free();
    }
  } finally {
    resvg.free();
  }
}
