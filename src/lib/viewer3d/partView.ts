// Draws one part on one canvas and turns it with mouse, finger and keyboard. No React in here; the component is
// src/components/shared/PartCanvas.tsx.
//
// Rules
//   - A picture is drawn only when something changed. While the part moves it is drawn at the resolution the graphics card
//     keeps up with, and once more at full quality when it rests.
//   - Lines keep the same width on the screen at every zoom. They are drawn a little nearer to the viewer than they are
//     (LINE_LIFT), so the faces beside them never cover half of them and they do not break up into dashes.
//   - Everything on the graphics card belongs to this view and is freed by dispose(). The part itself (PartModel) is not.
import { BufferAttribute, BufferGeometry, Color, type Material, Matrix4, Mesh, OrthographicCamera, PerspectiveCamera, Plane, Scene, type ShaderMaterial, Vector3, type WebGLRenderer, GreaterDepth, LessEqualDepth } from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { basisOf, between, dot, eyeOf, fitView, type Lens, plus, STANDARD_VIEWS, turnAbout, type Vec3, type View, type ViewName, zoomAbout } from '../cameraFit';
import { cutLines, type EdgeSet, type PartModel, pick } from './partModel';
import { ownStage, sharedStage, type Stage } from './stage';
import { countingMaterials, cutFaceMaterial, depthOnlyMaterial, faceMaterial, GroundShadow, rectangle } from './studio';

export type DisplayMode = 'edges' | 'solid' | 'xray' | 'wireframe';

export interface Section {
  axis: 0 | 1 | 2;
  /** Place of the cut on that axis, 0 to 1 across the part. */
  at: number;
  /** Which side stays: false keeps the side towards 0. */
  flip: boolean;
}

/** Pixels kept free around the part, for the buttons over the picture. */
export interface Frame { left: number; right: number; top: number; bottom: number }

export interface PartViewOptions {
  /** True: this canvas has a graphics context of its own (the large viewer). False: it shares one with the page. */
  own: boolean;
  frame?: Frame;
  /** Called with the direction of the camera whenever it changes. */
  onTurn?: (azimuth: number, elevation: number) => void;
}

/** Half the opening of the camera, as a slope: 24 degrees, a calm perspective without steep converging lines. */
const SLOPE = Math.tan((12 * Math.PI) / 180);
const LINE = new Color('#1E293B'), LINE_SMOOTH = new Color('#8391A1'), HIDDEN = new Color('#A9B4C2'), HIDDEN_SMOOTH = new Color('#CBD3DC');
const HOME = STANDARD_VIEWS.isometric;
/** By how many times the width of a pixel a line is lifted. Enough for faces as steep as 75 degrees beside it, and less than
    the thickness of a sheet that is more than a few pixels thick: a line behind it stays hidden. */
const LINE_LIFT = 1.3;

/** Lines over a coloured face: a dark shade of it, or a light one when the face itself is nearly black. */
function lineColors(faces: Float32Array, smooth: boolean): Float32Array {
  const out = new Float32Array(faces.length * 2);
  for (let i = 0; i < faces.length; i += 3) {
    const light = faces[i] * 0.21 + faces[i + 1] * 0.72 + faces[i + 2] * 0.07;
    for (let k = 0; k < 3; k++) {
      const line = LINE.toArray()[k];
      const c = light > 0.03 ? (smooth ? faces[i + k] * 0.45 : line * 0.75 + faces[i + k] * 0.06) : (smooth ? 0.08 : 0.24) + faces[i + k];
      out[i * 2 + k] = out[i * 2 + 3 + k] = c;
    }
  }
  return out;
}

/**
 * The wide line of three.js, with two changes in its shader:
 *   - A piece is cut off a little outside the picture. Close to a long part its end can lie a hundred screens away, and the
 *     graphics card then gets the depth of such a thin strip wrong: lines came through the sheet or went missing.
 *   - It is lifted towards the viewer (LINE_LIFT).
 */
function lineMaterial(color: Color): LineMaterial {
  const m = new LineMaterial({ color: color.getHex(), toneMapped: false });
  m.uniforms.lift = { value: 0 };
  m.vertexShader = m.vertexShader
    .replace('uniform float linewidth;', 'uniform float linewidth;\nuniform float lift;')
    .replace('vec4 clipStart = projectionMatrix * start;', `
    {
      vec4 a = projectionMatrix * start, b = projectionMatrix * end;
      float from = 0.0, to = 1.0;
      for (int i = 0; i < 4; i++) {
        float side = (i < 2) ? 1.0 : -1.0;
        float inA = 1.5 * a.w + side * ((i == 0 || i == 2) ? a.x : a.y), inB = 1.5 * b.w + side * ((i == 0 || i == 2) ? b.x : b.y);
        if (inA < 0.0 && inB >= 0.0) from = max(from, inA / (inA - inB));
        if (inB < 0.0 && inA >= 0.0) to = min(to, inA / (inA - inB));
      }
      if (from < to) { vec3 s = start.xyz, e = end.xyz; start.xyz = mix(s, e, from); end.xyz = mix(s, e, to); }
    }
    vec4 clipStart = projectionMatrix * start;`)
    .replace('gl_Position = clip;', `
    float depth = (position.y < 0.5) ? start.z : end.z;
    // projectionMatrix[1][1] is the height of the picture against the distance: one pixel is this large at that depth.
    float pixel = 2.0 / (projectionMatrix[1][1] * resolution.y) * (perspective ? -depth : 1.0);
    vec4 nearer = projectionMatrix * vec4(0.0, 0.0, perspective ? min(depth + pixel * lift, depth * 0.5) : depth + pixel * lift, 1.0);
    clip.z = nearer.z / nearer.w * clip.w;
    gl_Position = clip;`);
  return m;
}

class Lines {
  private geometry = new LineSegmentsGeometry();
  readonly seen: LineSegments2;
  readonly hidden: LineSegments2;
  constructor(edges: EdgeSet, smooth: boolean, private readonly width: number) {
    this.geometry.setPositions(edges.positions);
    if (edges.colors) this.geometry.setColors(lineColors(edges.colors, smooth));
    const make = (color: Color, order: number) => {
      const line = new LineSegments2(this.geometry, lineMaterial(color));
      line.frustumCulled = false;
      line.renderOrder = order;
      return line;
    };
    this.seen = make(smooth ? LINE_SMOOTH : LINE, 3);
    this.hidden = make(smooth ? HIDDEN_SMOOTH : HIDDEN, 2);
    this.hidden.material.depthFunc = GreaterDepth;
    this.hidden.material.depthWrite = false;
    this.seen.material.depthFunc = LessEqualDepth;
    this.plain = this.seen.material.color.clone();
    this.colored = Boolean(edges.colors);
  }
  private readonly plain: Color;
  private readonly colored: boolean;
  setMode(mode: DisplayMode): void {
    this.seen.visible = mode !== 'solid';
    this.hidden.visible = mode === 'xray' || mode === 'wireframe';
    // Without the faces behind them the lines are read against the light background: one dark colour for all.
    const own = this.colored && mode === 'edges';
    this.seen.material.vertexColors = own;
    this.seen.material.color.copy(own ? new Color(1, 1, 1) : this.plain);
    this.seen.material.needsUpdate = true;
  }
  /** Other pieces, same look. */
  setPieces(positions: Float32Array): void {
    this.geometry.dispose();
    this.seen.geometry = this.hidden.geometry = this.geometry = new LineSegmentsGeometry().setPositions(positions);
  }
  setCut(planes: Plane[]): void { for (const l of [this.seen, this.hidden]) l.material.clippingPlanes = planes; }
  setSize(width: number, height: number, ratio: number): void {
    for (const l of [this.seen, this.hidden]) {
      l.material.resolution.set(width, height);
      l.material.linewidth = this.width * ratio;
      l.material.uniforms.lift.value = this.width * ratio * LINE_LIFT + 0.5;
    }
  }
  dispose(): void { this.geometry.dispose(); this.seen.material.dispose(); this.hidden.material.dispose(); }
}

/** Everything on the graphics card that belongs to one part. */
class PartObjects {
  readonly scene = new Scene();
  readonly geometry = new BufferGeometry();
  private readonly closed = new BufferGeometry();
  readonly faces: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly depth: Mesh;
  readonly lines: Lines[];
  readonly shadow: GroundShadow;
  /** Made with the first cut and kept: new materials at every step of the slider would mean new shaders at every step. */
  private cut: { counters: Mesh[]; plane: Mesh<BufferGeometry, ShaderMaterial>; outline: Lines } | null = null;
  readonly planes: Plane[] = [];
  shadowDrawn = false;
  private mode: DisplayMode = 'edges';

  /** Below 1 for a small picture, where lines of full width would fill it. */
  private readonly thin: number;

  /** `picture`: the shorter side of the picture on the page. */
  constructor(readonly model: PartModel, renderer: WebGLRenderer, picture: number) {
    this.thin = Math.min(1, 0.36 + picture / 620);
    const position = new BufferAttribute(model.positions, 3);
    this.geometry.setAttribute('position', position);
    this.geometry.setAttribute('normal', new BufferAttribute(model.normals, 3));
    if (model.colors) this.geometry.setAttribute('color', new BufferAttribute(model.colors, 3));
    const index = new BufferAttribute(model.indices, 1);
    this.geometry.setIndex(index);
    this.closed.setAttribute('position', position);
    this.closed.setIndex(index);
    this.closed.setDrawRange(0, model.closedIndices);
    this.faces = new Mesh(this.geometry, faceMaterial(model));
    this.depth = new Mesh(this.geometry, depthOnlyMaterial());
    this.lines = [
      ...(model.sharp.positions.length ? [new Lines(model.sharp, false, 1.35 * this.thin)] : []),
      ...(model.smooth.positions.length ? [new Lines(model.smooth, true, 1 * this.thin)] : []),
    ];
    this.shadow = new GroundShadow(model, renderer, picture);
    for (const m of [this.faces, this.depth]) { m.frustumCulled = false; this.scene.add(m); }
    for (const l of this.lines) this.scene.add(l.seen, l.hidden);
    this.scene.add(this.shadow.mesh);
    this.setMode('edges');
  }

  setMode(mode: DisplayMode): void {
    this.mode = mode;
    const seeThrough = mode === 'xray';
    this.faces.visible = mode !== 'wireframe';
    this.faces.renderOrder = seeThrough ? 4 : 1;
    const m = this.faces.material;
    m.transparent = seeThrough;
    m.depthWrite = !seeThrough;
    m.depthTest = !seeThrough;
    m.uniforms.opacity.value = seeThrough ? 0.16 : 1;
    this.depth.visible = seeThrough || mode === 'wireframe';
    this.depth.renderOrder = 1;
    for (const l of this.lines) l.setMode(mode);
    this.applyCutMode();
  }

  private applyCutMode(): void {
    if (this.cut) this.cut.plane.material.colorWrite = this.mode !== 'wireframe';
  }

  /** Coordinate of the cut on its axis. A hair inside the part, so the cut never lies in one of its faces. */
  private place(s: Section): number {
    const size = this.model.size[s.axis];
    return (Math.min(0.9995, Math.max(0.0005, s.at)) - 0.5) * size;
  }

  setSection(section: Section | null): void {
    const { planes, model } = this;
    planes.length = 0;
    this.shadowDrawn = false;
    if (section) {
      const at = this.place(section), sign = section.flip ? 1 : -1;
      const axis = new Vector3().setComponent(section.axis, 1);
      planes.push(new Plane(axis.clone().multiplyScalar(sign), -sign * at));
      const [a, b] = [0, 1, 2].filter((i) => i !== section.axis).map((i) => new Vector3().setComponent(i, model.size[i] / 2 + model.radius * 0.01));
      const { plane, outline } = this.cut ??= this.makeCut();
      plane.geometry.dispose();
      plane.geometry = rectangle(axis.clone().multiplyScalar(at), a, b);
      outline.setPieces(cutLines(model, section.axis, at));
    }
    if (this.cut) for (const o of [...this.cut.counters, this.cut.plane, this.cut.outline.seen]) o.visible = section !== null;
    this.applyCutMode();
    for (const m of [this.faces.material, this.depth.material as Material]) m.clippingPlanes = planes;
    for (const l of this.lines) l.setCut(planes);
  }

  private makeCut() {
    const counters = countingMaterials().map((m) => { m.clippingPlanes = this.planes; const c = new Mesh(this.closed, m); c.frustumCulled = false; c.renderOrder = -3; return c; });
    const plane = new Mesh(new BufferGeometry(), cutFaceMaterial());
    plane.renderOrder = -2;
    plane.frustumCulled = false;
    const outline = new Lines({ positions: new Float32Array(6), colors: null }, false, 1.6 * this.thin);
    this.scene.add(...counters, plane, outline.seen);
    return { counters, plane, outline };
  }

  /** Before each picture: line widths for this size, and how much of the part one pixel shows. */
  prepare(width: number, height: number, ratio: number, mmPerPixel: number): void {
    for (const l of this.lines) l.setSize(width, height, ratio);
    this.cut?.outline.setSize(width, height, ratio);
    if (this.cut) this.cut.plane.material.uniforms.spacing.value = 2 ** Math.round(Math.log2(mmPerPixel * ratio * 11));
  }

  dispose(): void {
    if (this.cut) {
      this.cut.counters.forEach((c) => (c.material as Material).dispose());
      this.cut.plane.geometry.dispose();
      this.cut.plane.material.dispose();
      this.cut.outline.dispose();
    }
    this.geometry.dispose();
    this.closed.dispose();
    this.faces.material.dispose();
    (this.depth.material as Material).dispose();
    this.lines.forEach((l) => l.dispose());
    this.shadow.dispose();
  }
}

const REST_MS = 130;

export class PartView {
  private readonly stage: Stage;
  private objects: PartObjects | null = null;
  private objectsOf: WebGLRenderer | null = null;
  private model: PartModel | null = null;
  private mode: DisplayMode = 'edges';
  private section: Section | null = null;
  private ortho = false;
  private readonly perspective = new PerspectiveCamera();
  private readonly flat = new OrthographicCamera();

  /** What the picture shows now, and where it is going: every movement ends softly. */
  private view: View = { target: [0, 0, 0], ...HOME, distance: 1 };
  private goal: View = this.view;
  /** The whole part is meant to be in the picture: it stays so when the window or the projection changes. */
  private fitted = true;
  private fitDistance = 1;

  private width = 0;
  private height = 0;
  private raf = 0;
  private last = 0;
  private rest: ReturnType<typeof setTimeout> | undefined;
  /** Pixels drawn per pixel of the page while moving; lowered when the graphics card does not keep up. */
  private movingRatio: number;
  private slow = 0;
  private readonly calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly options: PartViewOptions) {
    this.stage = options.own ? ownStage(canvas) : sharedStage(canvas);
    this.stage.onLost = () => { this.dropObjects(); this.draw(); };
    this.movingRatio = this.screenRatio();
  }

  // ---- what is shown ------------------------------------------------------------------------------------------------------

  setModel(model: PartModel): void {
    this.dropObjects();
    this.model = model;
    this.section = null;
    this.moveTo({ target: [0, 0, 0], ...HOME, distance: 1 }, true);
    this.fit(true);
  }

  setMode(mode: DisplayMode): void { this.mode = mode; this.objects?.setMode(mode); this.draw(); }
  setSection(section: Section | null): void { this.section = section; this.objects?.setSection(section); this.draw(); }
  setOrthographic(on: boolean): void { this.ortho = on; if (this.fitted) this.fit(true); this.draw(); }

  /** The side of a cut that has to go so that the cut face looks at the viewer. */
  facingFlip(axis: 0 | 1 | 2): boolean {
    return this.basis(this.goal).back[axis] < 0;
  }

  resize(width: number, height: number): void {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    if (this.fitted) this.fit(true);
    this.draw();
  }

  /** The whole part, seen from the direction it is seen from now. */
  fit(jump = false): void { this.lookFrom(this.goal, jump); }
  /** The view the part opened with. */
  reset(): void { this.lookFrom(HOME); }
  look(name: ViewName): void { this.lookFrom(STANDARD_VIEWS[name]); }

  lookFrom(angles: { azimuth: number; elevation: number }, jump = false): void {
    if (!this.model || !this.width || !this.height) return;
    const f = this.options.frame ?? { left: 0, right: 0, top: 0, bottom: 0 };
    const room = 0.05;
    const inset = { left: f.left / this.width + room, right: f.right / this.width + room, top: f.top / this.height + room, bottom: f.bottom / this.height + room };
    const { azimuth, elevation } = angles;
    const to = fitView(this.model.positions, { azimuth, elevation }, this.model.up, this.lens(), inset);
    this.fitted = true;
    this.fitDistance = to.distance;
    this.moveTo(to, jump);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.rest);
    this.dropObjects();
    this.stage.release();
  }

  /** Buttons over the picture moved: the part keeps clear of them. */
  setFrame(frame: Frame): void { this.options.frame = frame; if (this.fitted) this.fit(true); }

  private dropObjects(): void { this.objects?.dispose(); this.objects = null; }

  // ---- camera -------------------------------------------------------------------------------------------------------------

  private lens(): Lens { return { slope: SLOPE, aspect: this.width / Math.max(1, this.height), ortho: this.ortho }; }
  private basis(v: View) { return basisOf(v.azimuth, v.elevation, this.model?.up ?? 'z'); }

  private moveTo(view: View, jump = false): void {
    this.goal = view;
    if (jump || this.calm) this.view = view;
    this.draw();
  }

  /** One step towards the goal. True while there is still something to do. */
  private advance(ms: number): boolean {
    const { view: v, goal: g } = this;
    if (v === g) return false;
    const near = (a: number, b: number, eps: number) => Math.abs(a - b) < eps;
    if (near(v.azimuth, g.azimuth, 2e-4) && near(v.elevation, g.elevation, 2e-4) && near(v.distance / g.distance, 1, 2e-4)
      && Math.hypot(...plus(v.target, g.target, -1)) < g.distance * 1e-4) { this.view = g; return true; }
    this.view = between(v, g, 1 - Math.exp(-ms / (this.fingers.size ? 28 : 75)));
    return true;
  }

  /** From the camera of the goal through a place on the canvas. */
  private ray(x: number, y: number): { from: Vec3; dir: Vec3; onPlane: Vec3 } {
    const g = this.goal, b = this.basis(g);
    const h = g.distance * SLOPE, w = h * this.lens().aspect;
    const onPlane = plus(plus(g.target, b.right, (x / this.width * 2 - 1) * w), b.up, (1 - y / this.height * 2) * h);
    const eye = eyeOf(g, b, this.reach(), this.ortho).position;
    if (this.ortho) return { from: plus(onPlane, b.back, dot(plus(eye, onPlane, -1), b.back)), dir: plus([0, 0, 0], b.back, -1), onPlane };
    const d = plus(onPlane, eye, -1), l = Math.hypot(...d);
    return { from: eye, dir: [d[0] / l, d[1] / l, d[2] / l], onPlane };
  }

  /** The place on the part under the pointer, or null beside it. */
  private hit(x: number, y: number): Vec3 | null {
    if (!this.model) return null;
    const { from, dir } = this.ray(x, y);
    const planes = this.objects?.planes ?? [];
    const d = pick(this.model, from, dir, (px, py, pz) => planes.every((p) => p.normal.x * px + p.normal.y * py + p.normal.z * pz + p.constant >= 0));
    return d === null ? null : plus(from, dir, d);
  }

  private zoom(factor: number, x: number, y: number, on = this.hit(x, y)): void {
    if (!this.model) return;
    const least = this.model.radius * 2e-3, most = this.fitDistance * 6;
    const k = Math.min(most / this.goal.distance, Math.max(least / this.goal.distance, factor));
    let to = zoomAbout(this.goal, on ?? this.ray(x, y).onPlane, k);
    // A perspective camera looks at the depth of what is under the pointer: that is what turning and moving go by.
    if (on && !this.ortho) {
      const back = this.basis(to).back, shift = dot(plus(on, to.target, -1), back);
      if (to.distance - shift > least) to = { ...to, target: plus(to.target, back, shift), distance: to.distance - shift };
    }
    // Out again: the part comes back to the middle.
    if (k > 1 && to.distance > this.fitDistance) to = { ...to, target: plus([0, 0, 0], to.target, 1 / k) };
    this.fitted = false;
    this.moveTo(to);
  }

  private pan(dx: number, dy: number): void {
    const b = this.basis(this.goal), k = (2 * this.goal.distance * SLOPE) / this.height;
    this.fitted = false;
    this.moveTo({ ...this.goal, target: plus(plus(this.goal.target, b.right, -dx * k), b.up, dy * k) });
  }

  private pivot: Vec3 = [0, 0, 0];
  private turn(dx: number, dy: number): void {
    const g = this.goal, k = Math.PI / Math.max(320, Math.min(this.width, this.height));
    this.moveTo(turnAbout(g, this.pivot, g.azimuth - dx * k, g.elevation + dy * k, this.model?.up ?? 'z'));
  }

  /** The part turns around its middle, or, when only a piece of it is in the picture, around that piece. */
  private choosePivot(x: number, y: number): void {
    this.pivot = this.goal.distance > this.fitDistance * 0.6 ? [0, 0, 0] : this.hit(x, y) ?? this.hit(this.width / 2, this.height / 2) ?? this.goal.target;
  }

  // ---- mouse, finger, keyboard ----------------------------------------------------------------------------------------------

  private readonly fingers = new Map<number, { x: number; y: number }>();
  private panning = false;

  /**
   * Turns the controls on; the answer turns them off again.
   * `scrollPage`: a finger that moves up or down on the picture still scrolls the page (previews inside a form).
   */
  listen(scrollPage = false): () => void {
    const off: (() => void)[] = [];
    const c = this.canvas;
    c.style.touchAction = scrollPage ? 'pan-y' : 'none';
    const on = <K extends keyof HTMLElementEventMap>(name: K, f: (e: HTMLElementEventMap[K]) => void) => {
      c.addEventListener(name, f, { passive: false });
      off.push(() => c.removeEventListener(name, f));
    };
    const place = (e: MouseEvent) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const pair = () => { const [a, b] = [...this.fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }; };
    const end = (e: PointerEvent) => {
      if (!this.fingers.delete(e.pointerId)) return;
      // One of two fingers lifted: the other one goes on turning.
      const [left] = this.fingers.values();
      if (left) this.choosePivot(left.x, left.y);
      else c.style.cursor = 'grab';
      this.draw();
    };
    c.style.cursor = 'grab';
    on('pointerdown', (e) => {
      const p = place(e);
      if (this.fingers.size >= 2) return;
      this.fingers.set(e.pointerId, p);
      c.setPointerCapture?.(e.pointerId);
      this.panning = e.button === 1 || e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey;
      if (e.button === 1) e.preventDefault();
      if (!this.panning) this.choosePivot(p.x, p.y);
      c.style.cursor = this.panning ? 'move' : 'grabbing';
    });
    on('pointermove', (e) => {
      const was = this.fingers.get(e.pointerId);
      if (!was) return;
      const now = place(e);
      if (this.fingers.size === 2) {
        const before = pair();
        this.fingers.set(e.pointerId, now);
        const after = pair();
        this.pan(after.x - before.x, after.y - before.y);
        this.zoom(before.gap / after.gap, after.x, after.y, null);
        return;
      }
      this.fingers.set(e.pointerId, now);
      if (this.panning) this.pan(now.x - was.x, now.y - was.y);
      else this.turn(now.x - was.x, now.y - was.y);
    });
    on('pointerup', end);
    on('pointercancel', end);
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => {
      e.preventDefault();
      const p = place(e);
      // Lines and pages (Firefox, some mice) as pixels; one notch is about 100.
      const step = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1) * (e.ctrlKey ? 4 : 1);
      this.zoom(Math.exp(Math.max(-240, Math.min(240, step)) * 0.0018), p.x, p.y);
    });
    on('dblclick', (e) => {
      const p = place(e), at = this.hit(p.x, p.y);
      if (!at) { this.fit(); return; }
      this.fitted = false;
      this.moveTo({ ...this.goal, target: at });
    });
    on('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const middle = [this.width / 2, this.height / 2] as const;
      const step = 60;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      if (arrows[e.key]) {
        const [x, y] = arrows[e.key];
        if (e.shiftKey) this.pan(x * step, y * step); else { this.choosePivot(...middle); this.turn(x * step, y * step); }
      } else if (e.key === '+' || e.key === '=') this.zoom(0.8, ...middle, null);
      else if (e.key === '-') this.zoom(1.25, ...middle, null);
      else if (e.key === 'f' || e.key === 'F') this.fit();
      else if (e.key === 'Home') this.reset();
      else return;
      e.preventDefault();
    });
    return () => { off.forEach((f) => f()); this.fingers.clear(); };
  }

  // ---- pictures ---------------------------------------------------------------------------------------------------------------

  private screenRatio(): number { return Math.min(typeof devicePixelRatio === 'number' ? devicePixelRatio : 1, 2); }
  /** At rest an ordinary screen gets four times the pixels: lines as calm as on a fine one. */
  private restRatio(): number { const r = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1; return r < 1.5 ? r * 2 : Math.min(r, 3); }

  /** Asks for a new picture. */
  draw(): void {
    if (this.raf || !this.model) return;
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    this.raf = 0;
    const ms = Math.min(250, this.last ? now - this.last : 16);
    const moving = this.advance(ms);
    if (moving || this.fingers.size) {
      if (this.last) this.watchSpeed(now - this.last);
      this.last = now;
      this.render(this.movingRatio);
      if (moving) this.draw();
    } else {
      this.last = 0;
      this.render(this.movingRatio);
    }
    clearTimeout(this.rest);
    if (!moving && this.movingRatio !== this.restRatio()) this.rest = setTimeout(() => { if (!this.raf && !this.fingers.size) this.render(this.restRatio()); }, REST_MS);
  };

  /** Fewer pixels while moving when pictures take longer than 30 ms several times in a row. */
  private watchSpeed(ms: number): void {
    this.slow = ms > 30 && ms < 1000 ? this.slow + 1 : Math.max(0, this.slow - 1);
    if (this.slow < 5) return;
    this.slow = 0;
    this.movingRatio = Math.max(0.75, this.movingRatio * 0.75);
  }

  /** Draws now, in full quality (the small pictures). */
  drawNow(): void { this.view = this.goal; this.render(this.restRatio()); }

  private render(ratio: number): void {
    const model = this.model;
    if (!model || !this.width || !this.height) return;
    const width = Math.max(1, Math.round(this.width * ratio)), height = Math.max(1, Math.round(this.height * ratio));
    this.stage.show(width, height, (renderer) => {
      if (this.objects && this.objectsOf !== renderer) this.dropObjects();
      if (!this.objects) {
        this.objects = new PartObjects(model, renderer, Math.min(this.width, this.height));
        this.objectsOf = renderer;
        this.objects.setMode(this.mode);
        this.objects.setSection(this.section);
      }
      const o = this.objects;
      if (!o.shadowDrawn) { o.shadow.draw(renderer, o.geometry, o.planes); o.shadowDrawn = true; }
      o.shadow.setView(this.view.elevation, this.mode === 'edges' || this.mode === 'solid');
      o.prepare(width, height, ratio, (2 * this.view.distance * SLOPE) / height);
      renderer.render(o.scene, this.camera());
    });
    this.options.onTurn?.(this.view.azimuth, this.view.elevation);
  }

  /** Radius around the origin that holds the part and the shadow under it. */
  private reach(): number { return (this.model?.radius ?? 1) * 1.8; }

  private camera(): PerspectiveCamera | OrthographicCamera {
    const v = this.view, b = this.basis(v);
    const { position, near, far } = eyeOf(v, b, this.reach(), this.ortho);
    const h = v.distance * SLOPE, w = h * this.lens().aspect;
    const camera = this.ortho ? this.flat : this.perspective;
    if (this.ortho) Object.assign(this.flat, { left: -w, right: w, top: h, bottom: -h, near, far });
    else Object.assign(this.perspective, { fov: (Math.atan(SLOPE) * 360) / Math.PI, aspect: this.lens().aspect, near, far });
    camera.updateProjectionMatrix();
    camera.matrixAutoUpdate = false;
    camera.matrix.copy(new Matrix4().makeBasis(new Vector3(...b.right), new Vector3(...b.up), new Vector3(...b.back))).setPosition(...position);
    camera.updateMatrixWorld(true);
    return camera;
  }
}
