// Small still pictures of parts for lists and cards. Each is drawn once, in the shared context (stage.ts), and then is an
// ordinary picture: any number of them fits on a page.
import type { PartModel } from './partModel';
import { loadPart } from './loadPart';
import { PartView } from './partView';

export interface PartPicture { canvas: HTMLCanvasElement; size: PartModel['size']; volume: number }

const KEPT = 80;
const kept = new Map<string, PartPicture>();

export const keptPicture = (url: string, px: number): PartPicture | undefined => kept.get(`${px} ${url}`);

/** So many files are read at the same time. The large viewer, opened in between, does not wait for a whole page of parts. */
const AT_ONCE = 3;
let running = 0;
const queue: (() => void)[] = [];

/**
 * The picture of a part, `px` wide and high. `wanted` is asked when its turn comes; null when nobody waits for it any more.
 */
export async function partPicture(url: string, name: string, px: number, wanted: () => boolean): Promise<PartPicture | null> {
  if (running >= AT_ONCE) await new Promise<void>((go) => { queue.push(go); });
  else running++;
  try {
    const known = keptPicture(url, px);
    if (known) return known;
    if (!wanted()) return null;
    const model = await loadPart(url, name);
    // Another place for the same part may have been faster.
    const picture = keptPicture(url, px) ?? draw(model, px);
    kept.set(`${px} ${url}`, picture);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
    return picture;
  } finally {
    // The place goes to the next one in the queue.
    const next = queue.shift();
    if (next) next(); else running--;
  }
}

function draw(model: PartModel, px: number): PartPicture {
  const canvas = document.createElement('canvas');
  const view = new PartView(canvas, { own: false });
  try {
    view.resize(px, px);
    view.setModel(model);
    view.drawNow();
  } finally {
    view.dispose();
  }
  return { canvas, size: model.size, volume: model.volume };
}
