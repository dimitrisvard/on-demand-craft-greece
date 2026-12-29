// Where the 3D viewers draw.
//
// Browsers keep only about 16 WebGL contexts alive and silently drop the oldest: a page with 20 parts lost its pictures.
// So the large viewer has a context of its own, and everything else on the page (the small pictures, the previews of the
// quote form) shares one: it is drawn there and copied into the ordinary 2D canvas of each view. The shared one is given
// back to the graphics card when nobody has used it for a while.
import type { WebGLRenderer } from 'three';
import { createRenderer, destroyRenderer } from './studio';

export interface Stage {
  /** The renderer to draw with now. It can change: what lives on the card belongs to one renderer. */
  renderer(): WebGLRenderer;
  /** Draws a picture of this size (in pixels of the screen) with `draw`, and shows it. */
  show(width: number, height: number, draw: (renderer: WebGLRenderer) => void): void;
  /** Called when the browser took the pictures away and gave the context back. */
  onLost: (() => void) | null;
  release(): void;
}

export function ownStage(canvas: HTMLCanvasElement): Stage {
  const renderer = createRenderer(canvas);
  const stage: Stage = {
    onLost: null,
    renderer: () => renderer,
    show(width, height, draw) {
      if (canvas.width !== width || canvas.height !== height) renderer.setSize(width, height, false);
      draw(renderer);
    },
    release() {
      canvas.removeEventListener('webglcontextrestored', restored);
      destroyRenderer(renderer);
    },
  };
  const restored = () => stage.onLost?.();
  canvas.addEventListener('webglcontextrestored', restored);
  return stage;
}

/**
 * The small pictures come and go one after the other. three.js throws a shader away with the last part that uses it, and
 * compiling them again for each picture takes longer than the picture: they stay until the renderer goes.
 */
const kept = new WeakSet<object>();
function keepShaders(renderer: WebGLRenderer): void {
  for (const program of renderer.info.programs ?? []) {
    if (kept.has(program)) continue;
    kept.add(program);
    program.usedTimes++;
  }
}

const IDLE_MS = 20_000;
let shared: WebGLRenderer | null = null;
let users = 0;
let idle: ReturnType<typeof setTimeout> | undefined;

function sharedRenderer(): WebGLRenderer {
  if (shared?.getContext().isContextLost()) { shared.dispose(); shared = null; }
  if (!shared) { shared = createRenderer(); shared.setSize(1, 1, false); }
  return shared;
}

export function sharedStage(canvas: HTMLCanvasElement): Stage {
  sharedRenderer(); // throws here when there are no 3D graphics
  clearTimeout(idle);
  users++;
  const picture = canvas.getContext('2d');
  let released = false;
  return {
    onLost: null,
    renderer: sharedRenderer,
    show(width, height, draw) {
      const renderer = sharedRenderer();
      const gl = renderer.domElement;
      // Only ever larger: views of different sizes take turns without giving the memory back each time.
      if (gl.width < width || gl.height < height) renderer.setSize(Math.max(gl.width, width), Math.max(gl.height, height), false);
      renderer.setViewport(0, 0, width, height);
      draw(renderer);
      keepShaders(renderer);
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; } else picture?.clearRect(0, 0, width, height);
      picture?.drawImage(gl, 0, gl.height - height, width, height, 0, 0, width, height);
    },
    release() {
      if (released) return;
      released = true;
      if (--users === 0) idle = setTimeout(() => { if (shared) destroyRenderer(shared); shared = null; }, IDLE_MS);
    },
  };
}
