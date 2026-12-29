// Light, materials and the ground shadow of the 3D viewers: one look for the viewer, the preview of the quote form and
// the small pictures.
//
//   - The light is a studio of soft boxes written as a formula, so nothing is downloaded and nothing has to be prepared.
//     It stands around the camera, not around the part: whichever way the part is turned, no side is dark.
//   - Colours of a file are shown as they are. Only highlights are limited gently; there is no film look over the picture.
//   - The shadow on the ground is drawn once per part (and per cut), not in every picture.
import {
  AlwaysStencilFunc, BackSide, BufferGeometry, Color, DecrementWrapStencilOp, DoubleSide, Float32BufferAttribute, FrontSide, HalfFloatType,
  IncrementWrapStencilOp, Matrix4, Mesh, MeshBasicMaterial, NotEqualStencilFunc, OrthographicCamera, type Plane, ShaderMaterial, SRGBColorSpace,
  UnsignedByteType, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, NoToneMapping,
} from 'three';
import { basisOf } from '../cameraFit';
import { NEUTRAL, type PartModel } from './partModel';

/** Throws when the browser has no 3D graphics (or no more of them). */
export function createRenderer(canvas?: HTMLCanvasElement): WebGLRenderer {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NoToneMapping;
  renderer.localClippingEnabled = true;
  renderer.setClearColor(0x000000, 0);
  return renderer;
}

/** Gives the memory of the graphics card back at once; a browser allows only about 16 of these at a time. */
export function destroyRenderer(renderer: WebGLRenderer): void {
  renderer.dispose();
  renderer.forceContextLoss();
}

// ---- faces ---------------------------------------------------------------------------------------------------------------

const FACE_VERTEX = /* glsl */`
  varying vec3 vNormalView;
  varying vec3 vViewPosition;
  #include <color_pars_vertex>
  #include <clipping_planes_pars_vertex>
  void main() {
    #include <color_vertex>
    vNormalView = normalMatrix * normal;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewPosition = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <clipping_planes_vertex>
  }`;

// Directions in the shader: x to the right, y up, z towards the viewer.
const FACE_FRAGMENT = /* glsl */`
  uniform vec3 diffuse;
  uniform float metal;
  uniform float opacity;
  varying vec3 vNormalView;
  varying vec3 vViewPosition;
  #include <common>
  #include <color_pars_fragment>
  #include <clipping_planes_pars_fragment>

  // A soft box: how much of it a direction sees. The soft border stands for the roughness of the surface.
  float box(vec3 d, vec3 to, vec3 side, vec2 halfSize, float soft) {
    float ahead = dot(d, to);
    if (ahead <= 0.0) return 0.0;
    vec2 p = abs(vec2(dot(d, side), dot(d, cross(to, side)))) / ahead;
    vec2 v = 1.0 - smoothstep(halfSize - soft, halfSize + soft, p);
    return v.x * v.y;
  }

  // What the surface mirrors: a pale room, one large box above on the left, a tall one on the right, a broad one in front.
  float studio(vec3 d) {
    float light = mix(0.46, 0.86, smoothstep(-0.95, 0.8, d.y));
    // Brighter on the side of the main lamp: two upright sides of a part, seen over their corner, are never the same grey.
    light *= 1.0 - 0.17 * d.x;
    light += 0.80 * box(d, normalize(vec3(-0.42, 0.78, 0.46)), normalize(vec3(0.74, 0.0, 0.67)), vec2(0.62, 0.42), 0.40);
    light += 0.30 * box(d, normalize(vec3(0.95, 0.12, 0.28)), vec3(0.0, 1.0, 0.0), vec2(1.1, 0.26), 0.30);
    light += 0.18 * box(d, normalize(vec3(0.12, 0.10, 1.0)), vec3(1.0, 0.0, 0.0), vec2(0.70, 0.50), 0.50);
    return light;
  }

  // What reaches a matt surface from all sides.
  float around(vec3 n) {
    float key = max(0.0, dot(n, normalize(vec3(-0.42, 0.78, 0.46))) * 0.75 + 0.25);
    float fill = max(0.0, dot(n, normalize(vec3(0.80, 0.10, 0.60))));
    return 0.49 + 0.43 * key + 0.10 * fill + 0.09 * max(0.0, n.z) + 0.06 * (0.5 + 0.5 * n.y);
  }

  void main() {
    #include <clipping_planes_fragment>
    vec3 v = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
    vec3 n = normalize(vNormalView);
    // The side that is seen decides, so the inside of an open skin is lit as well.
    if (!gl_FrontFacing) n = -n;
    float facing = clamp(dot(n, v), 0.0, 1.0);

    vec4 diffuseColor = vec4(diffuse, opacity);
    #include <color_fragment>
    vec3 base = diffuseColor.rgb;

    float mirror = studio(normalize(reflect(-v, n)));
    float edgeOn = pow(1.0 - facing, 5.0);
    vec3 shine = mix(mix(vec3(0.04), base, metal), vec3(1.0), edgeOn * 0.35);
    vec3 light = base * (1.0 - metal) * around(n) + shine * mirror;
    // A thin dark rim, so that a round face stands out from the background without a line.
    light *= mix(0.72, 1.0, smoothstep(0.0, 0.42, facing));

    // Highlights bend towards white instead of being cut off; everything darker stays as it is.
    float peak = max(light.r, max(light.g, light.b));
    if (peak > 0.76) {
      float limited = 1.0 - 0.0576 / (peak - 0.52);
      light *= limited / peak;
      light = mix(vec3(limited), light, 1.0 / (0.15 * (peak - limited) + 1.0));
    }
    gl_FragColor = vec4(light, opacity);
    #include <encodings_fragment>
    // Half a step of noise: no bands on large faces.
    gl_FragColor.rgb += (rand(gl_FragCoord.xy) - 0.5) / 255.0;
  }`;

export function faceMaterial(model: PartModel): ShaderMaterial {
  const colored = Boolean(model.color || model.colors);
  return new ShaderMaterial({
    vertexShader: FACE_VERTEX,
    fragmentShader: FACE_FRAGMENT,
    uniforms: {
      diffuse: { value: model.colors ? new Color(1, 1, 1) : new Color().setRGB(...(model.color ?? NEUTRAL)) },
      // A colour from the file is paint; without one the part is bare metal.
      metal: { value: colored ? 0.12 : 0.55 },
      opacity: { value: 1 },
    },
    vertexColors: Boolean(model.colors),
    side: DoubleSide,
    clipping: true,
  });
}

/** Fills the depth buffer only: tells hidden lines from visible ones when the faces are see-through or left out. */
export function depthOnlyMaterial(): MeshBasicMaterial {
  return new MeshBasicMaterial({ colorWrite: false, side: DoubleSide });
}

// ---- cut faces -------------------------------------------------------------------------------------------------------------
//
// The stencil buffer counts, per pixel, the skins behind the cut: one more for each back side, one less for each front
// side. Where the count is not zero the cut runs through material, and the plane is painted there.

export function countingMaterials(): [MeshBasicMaterial, MeshBasicMaterial] {
  const make = (side: typeof BackSide | typeof FrontSide, op: typeof IncrementWrapStencilOp | typeof DecrementWrapStencilOp) => {
    const m = new MeshBasicMaterial({ side, colorWrite: false, depthWrite: false, depthTest: false });
    m.stencilWrite = true;
    m.stencilFunc = AlwaysStencilFunc;
    m.stencilFail = op;
    m.stencilZFail = op;
    m.stencilZPass = op;
    return m;
  };
  return [make(BackSide, IncrementWrapStencilOp), make(FrontSide, DecrementWrapStencilOp)];
}

export function cutFaceMaterial(): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: /* glsl */`
      varying vec2 vPlane;
      void main() { vPlane = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    // The slanted lines of a technical drawing; their distance follows the zoom in steps, so they stay fine at any size.
    fragmentShader: /* glsl */`
      uniform vec3 fill;
      uniform vec3 hatch;
      uniform float spacing;
      varying vec2 vPlane;
      void main() {
        float f = (vPlane.x + vPlane.y) / spacing;
        float w = fwidth(f);
        float line = 1.0 - smoothstep(0.06 - w * 0.5, 0.06 + w, abs(fract(f) - 0.5));
        gl_FragColor = vec4(mix(fill, hatch, line * 0.55), 1.0);
        #include <encodings_fragment>
      }`,
    uniforms: { fill: { value: new Color('#A9CBE0') }, hatch: { value: new Color('#3F7FA6') }, spacing: { value: 1 } },
    side: DoubleSide,
  });
  m.stencilWrite = true;
  m.stencilRef = 0;
  m.stencilFunc = NotEqualStencilFunc;
  return m;
}

/** Four corners from two directions; `uv` holds the place on the plane in mm. */
export function rectangle(middle: Vector3, a: Vector3, b: Vector3): BufferGeometry {
  const g = new BufferGeometry();
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  g.setAttribute('position', new Float32BufferAttribute(corners.flatMap(([s, t]) => new Vector3().copy(middle).addScaledVector(a, s).addScaledVector(b, t).toArray()), 3));
  g.setAttribute('uv', new Float32BufferAttribute(corners.flatMap(([s, t]) => [s * a.length(), t * b.length()]), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

// ---- shadow on the ground ----------------------------------------------------------------------------------------------------

const PASS_VERTEX = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/**
 * The part seen from below: near the ground it gives a close, dark shadow, further up a wide, faint one (two channels),
 * each blurred to its own width.
 */
export class GroundShadow {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly heights: ShaderMaterial;
  private readonly blur: ShaderMaterial;
  private readonly quad: Mesh;
  private readonly targets: [WebGLRenderTarget, WebGLRenderTarget];

  /** `picture`: size of the picture it is drawn into, in pixels. A small one needs no fine shadow. */
  constructor(model: PartModel, renderer: WebGLRenderer, picture: number) {
    const { right, up, back } = basisOf(0, -Math.PI / 2, model.up); // from below: `back` points down
    const along = (v: readonly number[]) => Math.abs(v[0]) * model.size[0] + Math.abs(v[1]) * model.size[1] + Math.abs(v[2]) * model.size[2];
    const largest = Math.max(...model.size), height = along(back);
    const margin = largest * 0.3;
    const w = along(right) / 2 + margin, h = along(up) / 2 + margin;
    const floor = new Vector3(...back).multiplyScalar(height / 2 + largest * 0.002);

    Object.assign(this.camera, { left: -w, right: w, top: h, bottom: -h, near: 0, far: height + largest * 0.01 });
    this.camera.matrixAutoUpdate = false;
    this.camera.matrix.copy(new Matrix4().makeBasis(new Vector3(...right), new Vector3(...up), new Vector3(...back))).setPosition(floor);
    this.camera.updateMatrixWorld(true);
    this.camera.updateProjectionMatrix();

    const scale = Math.min(384, Math.max(96, picture * 0.4)) / Math.max(w, h);
    const size: [number, number] = [Math.max(16, Math.round(w * scale)), Math.max(16, Math.round(h * scale))];
    const fine = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    const target = () => new WebGLRenderTarget(size[0], size[1], { type: fine ? HalfFloatType : UnsignedByteType });
    this.targets = [target(), target()];

    this.heights = new ShaderMaterial({
      vertexShader: /* glsl */`
        varying float vHeight;
        #include <clipping_planes_pars_vertex>
        void main() { vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); vHeight = -mvPosition.z; gl_Position = projectionMatrix * mvPosition;
          #include <clipping_planes_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform float reach;
        varying float vHeight;
        #include <clipping_planes_pars_fragment>
        void main() {
          #include <clipping_planes_fragment>
          gl_FragColor = vec4(exp(-vHeight / (reach * 0.05)), exp(-vHeight / (reach * 0.7)), 0.0, 1.0); }`,
      uniforms: { reach: { value: largest } }, side: DoubleSide, clipping: true,
    });
    this.blur = new ShaderMaterial({
      vertexShader: PASS_VERTEX,
      fragmentShader: /* glsl */`
        uniform sampler2D map; uniform vec2 dir; varying vec2 vUv;
        void main() {
          vec2 sum = vec2(0.0); float total = 0.0;
          for (int i = -12; i <= 12; i++) {
            float x = float(i) / 12.0, w = exp(-4.5 * x * x);
            sum.r += w * texture2D(map, vUv + dir * x * 0.022).r;
            sum.g += w * texture2D(map, vUv + dir * x * 0.17).g;
            total += w;
          }
          gl_FragColor = vec4(sum / total, 0.0, 1.0);
        }`,
      uniforms: { map: { value: null }, dir: { value: new Vector2() } }, depthTest: false, depthWrite: false,
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new Mesh(g, this.blur);
    this.quad.frustumCulled = false;
    this.quad.userData.aspect = [Math.max(w, h) / w, Math.max(w, h) / h];

    this.mesh = new Mesh(rectangle(floor, new Vector3(...right).multiplyScalar(w), new Vector3(...up).multiplyScalar(h)), new ShaderMaterial({
      vertexShader: `varying vec2 vPlace; void main() { vPlace = uv / vec2(${w.toExponential(6)}, ${h.toExponential(6)}) * 0.5 + 0.5; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform sampler2D map; uniform float strength; varying vec2 vPlace;
        #include <common>
        void main() {
          vec2 s = texture2D(map, vPlace).rg;
          float a = 1.0 - (1.0 - 0.34 * s.r) * (1.0 - 0.34 * s.g);
          gl_FragColor = vec4(0.059, 0.090, 0.165, a * strength + (rand(gl_FragCoord.xy) - 0.5) / 255.0);
        }`,
      uniforms: { map: { value: this.targets[0].texture }, strength: { value: 1 } }, transparent: true, depthWrite: false, side: DoubleSide,
    }));
    this.mesh.renderOrder = -1;
  }

  draw(renderer: WebGLRenderer, part: BufferGeometry, cut: Plane[]): void {
    const [a, b] = this.targets;
    this.heights.clippingPlanes = cut;
    const mesh = new Mesh(part, this.heights);
    mesh.frustumCulled = false;
    const clear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(a);
    renderer.render(mesh, this.camera);
    const [ax, ay] = this.quad.userData.aspect as [number, number];
    // The second round is narrow: it smooths the steps between the samples of the first.
    for (const [from, to, x, y] of [[a, b, ax, 0], [b, a, 0, ay], [a, b, ax * 0.18, 0], [b, a, 0, ay * 0.18]] as const) {
      this.blur.uniforms.map.value = from.texture;
      this.blur.uniforms.dir.value.set(x, y);
      renderer.setRenderTarget(to);
      renderer.render(this.quad, this.camera);
    }
    renderer.setRenderTarget(null);
    renderer.autoClear = clear;
  }

  /**
   * Seen from above it lies under the part; from the side and from below it would only be in the way. So it would be
   * behind faces one can look through.
   */
  setView(elevation: number, solid: boolean): void {
    const k = Math.min(1, Math.max(0, elevation / 0.22));
    this.mesh.material.uniforms.strength.value = k * k * (3 - 2 * k);
    this.mesh.visible = solid && k > 0;
  }

  dispose(): void {
    this.targets.forEach((t) => t.dispose());
    this.heights.dispose();
    this.blur.dispose();
    this.quad.geometry.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
