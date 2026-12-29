// The 3D viewers around the model: reading a file once, the camera and the drawing (without a graphics card), the large
// viewer, the small pictures and the preview of the quote form. The model itself: part-model.test.ts.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { BufferGeometry, Mesh, Object3D, Scene, ShaderMaterial, WebGLRenderer } from 'three';
import { act, flush, render, type Mounted } from './helpers';

// jsdom has no WebGL: the drawing goes to a renderer that only remembers what it was asked to draw.
const drawn = vi.hoisted(() => ({ scenes: [] as { scene: unknown; width: number; height: number }[], own: 0, shared: 0, live: 0, broken: false }));
vi.mock('@/lib/viewer3d/stage', () => {
  const stage = () => {
    if (drawn.broken) throw new Error('no WebGL');
    drawn.live++;
    let size = [0, 0];
    const renderer = {
      extensions: { has: () => true }, autoClear: true, setRenderTarget() {},
      render(scene: Object3D) { if (scene.type === 'Scene') drawn.scenes.push({ scene, width: size[0], height: size[1] }); },
    } as unknown as WebGLRenderer;
    return { onLost: null, renderer: () => renderer, show(w: number, h: number, draw: (r: WebGLRenderer) => void) { size = [w, h]; draw(renderer); }, release() { drawn.live--; } };
  };
  return { ownStage: () => { const s = stage(); drawn.own++; return s; }, sharedStage: () => { const s = stage(); drawn.shared++; return s; } };
});

import ThreeDViewerModal from '@/components/ThreeDViewerModal';
import PartPreview from '@/components/quote-form/PartPreview';
import PartThumbnail3D from '@/components/shared/PartThumbnail3D';
import { STANDARD_VIEWS } from '@/lib/cameraFit';
import { loadPart, partKind } from '@/lib/viewer3d/loadPart';
import { buildPart, parseStl } from '@/lib/viewer3d/partModel';
import { PartView } from '@/lib/viewer3d/partView';

/** A box as an STL text file. */
function boxStl(x: number, y: number, z: number): string {
  const c = (i: number) => `vertex ${i & 1 ? x : 0} ${i & 2 ? y : 0} ${i & 4 ? z : 0}`;
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  return `solid box\n${quads.flatMap(([a, b, d, e]) => [[a, b, d], [a, d, e]]).map((t) => `outer loop ${t.map(c).join(' ')} endloop`).join('\n')}\nendsolid`;
}

let fetched: string[] = [];
let answer: (url: string) => Response;
let mounted: Mounted | null = null;
let n = 0;
/** Every test uses addresses of its own, because what was read stays in the store. */
const url = (name = 'part.stl') => `https://files.test/${++n}/${name}`;

beforeAll(() => i18next.use(initReactI18next).init({ lng: 'en', interpolation: { escapeValue: false }, resources: { en: { translation: JSON.parse(readFileSync('src/locales/en/translation.json', 'utf8')) } } }));
beforeEach(() => {
  fetched = [];
  answer = () => new Response(boxStl(40, 30, 20));
  Object.assign(drawn, { scenes: [], own: 0, shared: 0, live: 0, broken: false });
  vi.stubGlobal('fetch', vi.fn(async (u: string) => { fetched.push(String(u)); return answer(String(u)); }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  HTMLElement.prototype.scrollIntoView ??= () => {};
  HTMLElement.prototype.hasPointerCapture ??= () => false;
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const settle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); }); await flush(); };
const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const press = async (el: Element, key: string, more: KeyboardEventInit = {}) => { await act(async () => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })); }); };
const canvasOf = () => document.querySelector<HTMLCanvasElement>('canvas[role="application"]')!;
const lastScene = () => drawn.scenes[drawn.scenes.length - 1].scene as Scene;
/** The faces of the part: the mesh with the material of the studio. */
const faces = (scene = lastScene()) => scene.children.find((o) => (o as Mesh<never, ShaderMaterial>).material?.uniforms?.metal) as Mesh<never, ShaderMaterial>;
const lines = (scene = lastScene()) => scene.children.filter((o) => (o as { isLineSegments2?: boolean }).isLineSegments2);

describe('reading a part', () => {
  it('knows the kind of a file by its name', () => {
    expect(['a.STEP', 'a.stp', 'b.v2.stl', 'c.obj', 'd.GLB', 'e.dxf', 'f.pdf'].map(partKind)).toEqual(['step', 'step', 'stl', 'obj', 'gltf', 'dxf', 'other']);
  });

  it('reads an address once per visit, also when it is asked for twice at the same time', async () => {
    const u = url();
    const [a, b] = await Promise.all([loadPart(u, 'part.stl'), loadPart(u, 'part.stl')]);
    expect(await loadPart(u, 'part.stl')).toBe(a);
    expect(b).toBe(a);
    expect(fetched).toEqual([u]);
    expect(a.size).toEqual([40, 30, 20]);
  });

  it('does not keep a failure, and tells a missing file from one that cannot be read', async () => {
    const u = url();
    answer = () => new Response('gone', { status: 404 });
    await expect(loadPart(u, 'part.stl')).rejects.toMatchObject({ reason: 'download' });
    answer = () => new Response('this is no STL file');
    await expect(loadPart(u, 'part.stl')).rejects.toMatchObject({ reason: 'read' });
    answer = () => new Response(boxStl(1, 1, 1));
    expect((await loadPart(u, 'part.stl')).size).toEqual([1, 1, 1]);
    expect(fetched).toHaveLength(3);
  });
});

describe('the picture', () => {
  const part = () => buildPart([{ positions: [0, 0, 0, 40, 0, 0, 40, 30, 0, 0, 0, 0, 40, 30, 0, 0, 30, 0, 0, 0, 0, 40, 30, 0, 40, 0, 0] }], 'z');
  const view = () => {
    let turned: [number, number] = [0, 0];
    const canvas = document.createElement('canvas');
    const v = new PartView(canvas, { own: true, onTurn: (a, e) => { turned = [a, e]; } });
    v.resize(800, 600);
    v.setModel(part());
    v.drawNow();
    return { v, canvas, turned: () => turned };
  };

  it('draws only when something changed', async () => {
    const { v } = view();
    await settle();
    await new Promise((r) => setTimeout(r, 200));
    const before = drawn.scenes.length;
    await new Promise((r) => setTimeout(r, 300));
    expect(drawn.scenes.length).toBe(before);
    v.setMode('solid');
    await settle();
    expect(drawn.scenes.length).toBeGreaterThan(before);
    v.dispose();
    expect(drawn.live).toBe(0);
  });

  it('shows four different display modes', () => {
    const { v } = view();
    const look = (mode: Parameters<PartView['setMode']>[0]) => {
      v.setMode(mode);
      v.drawNow();
      return [faces().visible, faces().material.uniforms.opacity.value, lines().filter((l) => l.visible).length].join();
    };
    expect(['edges', 'solid', 'xray', 'wireframe'].map((m) => look(m as 'edges'))).toEqual(['true,1,1', 'true,1,0', 'true,0.16,2', 'false,1,2']);
    v.dispose();
  });

  it('changes the lines of the library: cut off outside the picture, and lifted in front of the faces beside them', () => {
    const { v } = view();
    const { material } = lines()[0] as unknown as { material: ShaderMaterial & { linewidth: number } };
    expect(material.vertexShader).toContain('uniform float lift;');
    expect(material.vertexShader).toContain('start.xyz = mix(s, e, from); end.xyz = mix(s, e, to);');
    expect(material.vertexShader).toContain('clip.z = nearer.z / nearer.w * clip.w;');
    expect(material.uniforms.lift.value).toBeGreaterThan(material.linewidth);
    v.dispose();
  });

  it('turns, zooms, fits and goes home with the keyboard', () => {
    const { v, canvas, turned } = view();
    const off = v.listen();
    const home = turned();
    const key = (k: string) => { canvas.dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true })); v.drawNow(); return turned(); };
    expect(key('ArrowRight')[0]).toBeLessThan(home[0]);
    expect(key('ArrowUp')[1]).toBeLessThan(home[1]);
    expect(key('Home')).toEqual(home);
    v.look('top');
    v.drawNow();
    expect(turned()[1]).toBeCloseTo(Math.PI / 2);
    // F keeps the direction.
    expect(key('f')[1]).toBeCloseTo(Math.PI / 2);
    off();
    expect(key('ArrowRight')[0]).toBe(turned()[0]);
    v.dispose();
  });

  it('fills the cut only through closed bodies', () => {
    // A closed box and, beside it, one loose triangle: a skin has no inside that could be filled.
    const skin = [60, 0, 0, 90, 0, 0, 90, 30, 0];
    const model = buildPart([{ positions: parseStl(new TextEncoder().encode(boxStl(40, 30, 20)).buffer as ArrayBuffer) }, { positions: skin }], 'z');
    const v = new PartView(document.createElement('canvas'), { own: true });
    v.resize(800, 600);
    v.setModel(model);
    v.setSection({ axis: 1, at: 0.5, flip: true });
    v.drawNow();
    // What counts the walls of the bodies draws no colour of its own.
    const counters = (lastScene().children as Mesh<never, ShaderMaterial>[]).filter((o) => o.material?.colorWrite === false && o.material.stencilWrite);
    expect(counters.length).toBeGreaterThan(0);
    expect(model.indices.length).toBe(39);
    for (const c of counters) expect((c.geometry as BufferGeometry).drawRange.count).toBe(36);
    v.dispose();
  });

  it('cuts the faces and the lines at the same plane, and moves what is there from step to step', () => {
    const { v } = view();
    v.setSection({ axis: 0, at: 0.25, flip: false });
    v.drawNow();
    const [plane] = faces().material.clippingPlanes!;
    // Seen from the middle of a 40 mm part, a quarter of the way is at -10; the side towards 0 stays.
    expect([plane.normal.x, plane.constant]).toEqual([-1, -10]);
    for (const l of lines().slice(0, 2)) expect((l as Mesh<never, ShaderMaterial>).material.clippingPlanes).toEqual([plane]);
    // The next step of the slider moves what is there: new materials would be compiled again at each step.
    const all = () => { const found: Object3D[] = []; lastScene().traverse((o) => found.push(o)); return found; };
    const before = all();
    v.setSection({ axis: 0, at: 0.75, flip: false });
    v.drawNow();
    expect(faces().material.clippingPlanes![0].constant).toBe(10);
    expect(all()).toEqual(before);
    v.setSection(null);
    v.drawNow();
    expect(faces().material.clippingPlanes).toEqual([]);
    expect(all().filter((o) => o.visible).length).toBeLessThan(before.length);
    v.dispose();
  });
});

describe('the large viewer', () => {
  const open = async (props: Partial<Parameters<typeof ThreeDViewerModal>[0]> = {}) => {
    mounted = await render(createElement(ThreeDViewerModal, { open: true, onClose: () => {}, fileUrl: url(), fileType: 'stl', fileName: 'part.stl', ...props }));
    await settle();
  };

  it('shows the part with its size, volume and surface', async () => {
    await open();
    expect(canvasOf().getAttribute('aria-label')).toBe('3D preview of part.stl');
    for (const t of ['40.0 × 30.0 × 20.0 mm', '1.575 × 1.181 × 0.787 in', 'Vol. 24.00 cm³', 'Area 52.00 cm²']) expect(document.body.textContent).toContain(t);
    expect([drawn.own, drawn.shared]).toEqual([1, 0]);
  });

  it('gives no volume for a skin with holes', async () => {
    answer = () => new Response(boxStl(40, 30, 20).replace(/outer loop.*endloop\n/, ''));
    await open();
    expect(document.body.textContent).toContain('40.0 × 30.0 × 20.0 mm');
    expect(document.body.textContent).not.toContain('Vol.');
  });

  it('does not load the part again for any of its buttons', async () => {
    await open();
    const first = canvasOf();
    for (const label of ['Fit to the window', 'Reset the view', 'Section view', 'Switch to orthographic view', 'Switch to perspective view', 'Reset the view']) {
      expect(button(label), label).toBeTruthy();
      await act(async () => { button(label).click(); });
      await settle();
    }
    expect(fetched).toHaveLength(1);
    expect(canvasOf()).toBe(first);
    expect(drawn.own).toBe(1);
  });

  it('really switches the projection', async () => {
    const ortho = vi.spyOn(PartView.prototype, 'setOrthographic');
    await open();
    await act(async () => { button('Switch to orthographic view').click(); });
    expect(ortho).toHaveBeenLastCalledWith(true);
    await act(async () => { button('Switch to perspective view').click(); });
    expect(ortho).toHaveBeenLastCalledWith(false);
  });

  it('passes the display mode and the standard view on, with the keyboard alone', async () => {
    const mode = vi.spyOn(PartView.prototype, 'setMode'), look = vi.spyOn(PartView.prototype, 'look');
    await open();
    const choose = async (menu: string, item: string) => {
      button(menu).focus();
      await press(button(menu), 'Enter');
      await settle();
      const el = [...document.querySelectorAll('[role^="menuitem"]')].find((e) => e.textContent === item)!;
      expect(el, item).toBeTruthy();
      await act(async () => { (el as HTMLElement).focus(); });
      await press(el, 'Enter');
      await settle();
    };
    await choose('Display mode', 'Transparent');
    expect(mode).toHaveBeenLastCalledWith('xray');
    expect(faces().material.uniforms.opacity.value).toBe(0.16);
    await choose('Standard views', 'Top');
    expect(look).toHaveBeenLastCalledWith('top');
  });

  it('cuts the part open with an axis, a slider and a button for the other side', async () => {
    const cut = vi.spyOn(PartView.prototype, 'setSection');
    await open();
    await act(async () => { button('Section view').click(); });
    // Along Y, so the cut face looks at the viewer.
    expect(cut).toHaveBeenLastCalledWith({ axis: 1, at: 0.5, flip: true });
    const slider = document.querySelector<HTMLInputElement>('input[type=range]')!;
    expect(slider.getAttribute('aria-valuetext')).toBe('15.0 mm');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, '250');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(cut).toHaveBeenLastCalledWith({ axis: 1, at: 0.25, flip: true });
    expect(document.body.textContent).toContain('7.5 mm');
    await act(async () => { button('Show the other side').click(); });
    expect(cut).toHaveBeenLastCalledWith({ axis: 1, at: 0.25, flip: false });
    await act(async () => { document.querySelectorAll<HTMLInputElement>('input[type=radio]')[0].click(); });
    expect(cut.mock.lastCall![0]).toMatchObject({ axis: 0, at: 0.5 });
    await act(async () => { button('Section view').click(); });
    expect(cut).toHaveBeenLastCalledWith(null);
  });

  it('looks at the side of the cube whose name is pressed, and from its edge only right at the edge', async () => {
    const look = vi.spyOn(PartView.prototype, 'lookFrom');
    await open();
    const press = async (x: number) => { await act(async () => { document.querySelector('[data-side="front"]')!.dispatchEvent(Object.defineProperties(new MouseEvent('pointerup', { bubbles: true }), { offsetX: { value: x }, offsetY: { value: 30 } })); }); return look.mock.lastCall![0]; };
    const { front, left } = STANDARD_VIEWS;
    for (const x of [12, 29, 46]) expect(await press(x)).toEqual(front);
    expect((await press(3)).azimuth).toBeCloseTo((front.azimuth + left.azimuth) / 2);
  });

  it('takes the whole screen on a phone, also held sideways, and puts the buttons where they fit', async () => {
    const screen = (width: number, height: number) => vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('max-width') ? width <= Number(q.match(/\d+/)![0]) : q.includes('max-height') && height <= Number(q.match(/\d+/)![0]), addEventListener() {}, removeEventListener() {},
    }));
    const look = async () => {
      await open();
      const seen = [document.querySelector('[role=dialog]')!.className.includes('h-[100dvh]'), button('Section view').parentElement!.className.match(/flex-col|grid-rows-3/)?.[0] ?? 'row'];
      await mounted!.unmount();
      return seen;
    };
    screen(1280, 800);
    expect(await look()).toEqual([false, 'flex-col']);
    screen(390, 844);
    expect(await look()).toEqual([true, 'row']);
    screen(844, 390);
    expect(await look()).toEqual([true, 'grid-rows-3']);
    mounted = null;
  });

  it('gives the graphics memory back when it closes', async () => {
    await open();
    expect(drawn.live).toBe(1);
    await mounted!.unmount();
    mounted = null;
    expect(drawn.live).toBe(0);
  });

  it('offers another try when the file did not arrive, and reads it then', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answer = () => new Response('', { status: 500 });
    await open();
    expect(document.body.textContent).toContain('The file could not be loaded');
    answer = () => new Response(boxStl(5, 5, 5));
    await act(async () => { [...document.querySelectorAll('button')].find((b) => b.textContent === 'Try again')!.click(); });
    await settle();
    expect(document.body.textContent).toContain('5.0 × 5.0 × 5.0 mm');
  });

  it('says so when the browser has no 3D graphics, for a DXF drawing and for other files', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    drawn.broken = true;
    await open();
    expect(document.body.textContent).toContain('This browser cannot show 3D graphics.');
    await mounted!.unmount();
    await open({ fileName: 'flat.dxf' });
    expect(document.body.textContent).toContain('DXF drawing');
    await mounted!.unmount();
    await open({ fileName: 'notes.pdf' });
    expect(document.body.textContent).toContain('This file type cannot be shown in 3D.');
    expect(fetched).toHaveLength(1);
  });
});

describe('the small pictures', () => {
  /** An IntersectionObserver that reports every element as near the window at once. */
  const near = () => vi.stubGlobal('IntersectionObserver', class {
    constructor(private f: (e: unknown[]) => void) {}
    observe() { queueMicrotask(() => this.f([{ isIntersecting: true }])); }
    disconnect() {}
  });

  it('draws 20 parts without keeping a single graphics context, and says their size', async () => {
    near();
    const urls = Array.from({ length: 20 }, () => url());
    const seen: number[] = [];
    mounted = await render(createElement('div', null, urls.map((u) => createElement(PartThumbnail3D, { key: u, fileUrl: u, fileName: 'part.stl', size: 128, onMetrics: (m) => seen.push(m.volume) }))));
    await settle();
    await settle();
    expect(document.querySelectorAll('canvas[role="img"]')).toHaveLength(20);
    expect(document.body.textContent!.match(/40\.0 x 30\.0 x 20\.0 mm/g)).toHaveLength(20);
    expect(seen.map(Math.round)).toEqual(Array(20).fill(24000));
    expect([drawn.own, drawn.live]).toEqual([0, 0]);
  });

  it('makes a picture once and shows it again at once', async () => {
    near();
    const u = url();
    const twice = () => createElement('div', null, [0, 1].map((k) => createElement(PartThumbnail3D, { key: k, fileUrl: u, fileName: 'part.stl' })));
    mounted = await render(twice());
    await settle();
    expect([fetched.length, drawn.shared, document.querySelectorAll('canvas[role="img"]').length]).toEqual([1, 1, 2]);
    await mounted.unmount();
    mounted = await render(twice());
    expect(document.querySelectorAll('canvas[role="img"]')).toHaveLength(2);
    expect([fetched.length, drawn.shared]).toEqual([1, 1]);
  });

  it('does not download a hidden part, and draws it once it can be seen', async () => {
    const tell: ((shown: boolean) => void)[] = [];
    vi.stubGlobal('IntersectionObserver', class {
      private open = true;
      constructor(private f: (e: unknown[]) => void) {}
      observe() { const say = (shown: boolean) => { if (this.open) this.f([{ isIntersecting: shown }]); }; tell.push(say); queueMicrotask(() => say(false)); }
      disconnect() { this.open = false; }
    });
    const volumes: number[] = [];
    mounted = await render(createElement(PartThumbnail3D, { fileUrl: url(), fileName: 'part.stl', onMetrics: (m) => volumes.push(m.volume) }));
    await settle();
    expect(fetched).toHaveLength(0);
    // The phone is turned: the layout shows the picture now.
    tell[0](true);
    await settle();
    expect(document.querySelectorAll('canvas[role="img"]')).toHaveLength(1);
    expect(volumes.map(Math.round)).toEqual([24000]);
  });

  it('shows the name of a file it cannot draw', async () => {
    near();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    answer = () => new Response('', { status: 404 });
    mounted = await render(createElement('div', null, [
      createElement(PartThumbnail3D, { key: 1, fileUrl: url(), fileName: 'missing.stl' }),
      createElement(PartThumbnail3D, { key: 2, fileUrl: url('flat.dxf'), fileName: 'flat.dxf' }),
    ]));
    await settle();
    expect(document.body.textContent).toContain('missing.stl');
    expect(document.body.textContent).toContain('2D drawing');
    expect(document.querySelector('.animate-spin')).toBeNull();
    expect(fetched).toHaveLength(1);
  });
});

describe('the preview of the quote form', () => {
  const stl = (name: string, x = 40) => new File([boxStl(x, 30, 20)], name);

  it('shows the first part of the files, reports its size and shares the graphics context of the page', async () => {
    const sizes: unknown[] = [];
    mounted = await render(createElement(PartPreview, { files: [new File(['%PDF'], 'drawing.pdf'), stl('first.stl'), stl('second.stl', 99)], onDimensionsChange: (d) => sizes.push(d) }));
    await settle();
    expect(canvasOf().getAttribute('aria-label')).toBe('3D preview of first.stl');
    expect(document.body.textContent).toContain('40.0 × 30.0 × 20.0 mm');
    expect(sizes).toEqual([{ x: 40, y: 30, z: 20 }]);
    expect([drawn.own, drawn.shared]).toEqual([0, 1]);
  });

  it('lets a finger scroll the page over the small preview, and turns freely in the large one', async () => {
    mounted = await render(createElement(PartPreview, { files: [stl('a.stl')] }));
    await settle();
    expect(canvasOf().style.touchAction).toBe('pan-y');
    await act(async () => { button('Open a large preview').click(); });
    expect(document.querySelector<HTMLCanvasElement>('[role=dialog] canvas')!.style.touchAction).toBe('none');
  });

  it('opens the large one above the whole page, not inside the form where the header covers its close button', async () => {
    mounted = await render(createElement(PartPreview, { files: [stl('a.stl')] }));
    await settle();
    await act(async () => { button('Open a large preview').click(); });
    const dialog = () => document.querySelector('[role=dialog]');
    expect(dialog()!.parentElement).toBe(document.body);
    expect(dialog()!.contains(document.activeElement)).toBe(true);
    await act(async () => { button('Close the large preview').click(); });
    expect(dialog()).toBeNull();
    await act(async () => { button('Open a large preview').click(); });
    await press(document.activeElement!, 'Escape');
    expect(dialog()).toBeNull();
    expect(drawn.shared).toBe(3);
  });

  it('keeps a height that suits the part beside the tall form, and fills the window when it is large', async () => {
    mounted = await render(createElement(PartPreview, { files: [stl('a.stl')] }));
    await settle();
    const picture = (name: string) => button(name).parentElement!.className.split(' ');
    expect(picture('Open a large preview')).toContain('md:h-[360px]');
    expect(picture('Open a large preview')).not.toContain('flex-1');
    await act(async () => { button('Open a large preview').click(); });
    expect(picture('Close the large preview')).toContain('flex-1');
  });

  it('keeps a file it cannot read, and says so', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mounted = await render(createElement(PartPreview, { files: [new File(['broken'], 'broken.stl')] }));
    await settle();
    expect(document.body.textContent).toContain('broken.stl is still attached and an engineer will open it.');
  });
});
