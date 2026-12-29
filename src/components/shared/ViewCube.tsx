// The small cube in the corner of the 3D viewer: it turns with the part and names its sides. A press on a side looks at
// it, a press near an edge or a corner of the cube looks from there. For the mouse and the finger; with the keyboard the
// same views are in the menu "Standard views", so the cube is hidden from assistive software.
import { forwardRef, useImperativeHandle, useMemo, useRef, type PointerEvent } from 'react';
import { anglesOf, basisOf, plus, STANDARD_VIEWS, type Up, type Vec3, type ViewName } from '@/lib/cameraFit';

export interface ViewCubeHandle { turn: (azimuth: number, elevation: number) => void }

const SIDES = ['front', 'back', 'left', 'right', 'top', 'bottom'] as const satisfies ViewName[];
const SIZE = 58;
const SHADE: Record<(typeof SIDES)[number], string> = { top: '#FFFFFF', front: '#F1F5F9', back: '#F1F5F9', left: '#F6F8FB', right: '#E6ECF2', bottom: '#E2E8F0' };

/** CSS counts y downwards; three columns, each the picture of one axis. */
const css = (x: number[], y: number[], z: number[]) => `matrix3d(${[...x, 0, ...y, 0, ...z, 0, 0, 0, 0, 1].map((v) => v.toFixed(5)).join(',')})`;

const ViewCube = forwardRef<ViewCubeHandle, { up: Up; labels: Record<(typeof SIDES)[number], string>; onLook: (angles: { azimuth: number; elevation: number }) => void; className?: string }>(
  function ViewCube({ up, labels, onLook, className = '' }, ref) {
    const cube = useRef<HTMLDivElement>(null);
    const matrix = useMemo(() => (azimuth: number, elevation: number) => {
      const b = basisOf(azimuth, elevation, up);
      const axis = (i: number) => [b.right[i], -b.up[i], b.back[i]];
      return css(axis(0), axis(1), axis(2));
    }, [up]);
    useImperativeHandle(ref, () => ({ turn: (a, e) => { if (cube.current) cube.current.style.transform = matrix(a, e); } }), [matrix]);

    const press = (side: (typeof SIDES)[number]) => (e: PointerEvent<HTMLDivElement>) => {
      const { right, up: high, back } = basisOf(STANDARD_VIEWS[side].azimuth, STANDARD_VIEWS[side].elevation, up);
      // Narrow, so that a finger on the name of a side means that side.
      const EDGE = SIZE * 0.15;
      const third = (v: number) => (v < EDGE ? -1 : v > SIZE - EDGE ? 1 : 0);
      const { offsetX, offsetY } = e.nativeEvent;
      const from: Vec3 = plus(plus(back, right, third(offsetX)), high, -third(offsetY));
      onLook(anglesOf(from, up));
    };

    return (
      <div aria-hidden="true" className={`pointer-events-none select-none ${className}`} style={{ width: SIZE * 1.75, height: SIZE * 1.75, display: 'grid', placeItems: 'center', perspective: 420 }}>
        <div ref={cube} style={{ position: 'relative', width: SIZE, height: SIZE, transformStyle: 'preserve-3d', transform: matrix(STANDARD_VIEWS.isometric.azimuth, STANDARD_VIEWS.isometric.elevation) }}>
          {SIDES.map((side) => {
            const b = basisOf(STANDARD_VIEWS[side].azimuth, STANDARD_VIEWS[side].elevation, up);
            const longest = Math.max(...labels[side].split(/\s+/).map((w) => w.length));
            return (
              <div
                key={side}
                data-side={side}
                onPointerUp={press(side)}
                className="pointer-events-auto absolute inset-0 flex cursor-pointer items-center justify-center border border-[#B6C2D0] text-center font-semibold leading-[1.05] text-mh-slate hover:!bg-mh-tint hover:text-mh-teal"
                style={{ background: SHADE[side], transform: `${css(b.right, b.up.map((v) => -v), b.back)} translateZ(${SIZE / 2}px)`, backfaceVisibility: 'hidden', fontSize: Math.min(12, (SIZE - 6) / (longest * 0.6)) }}
              >
                {labels[side]}
              </div>
            );
          })}
        </div>
      </div>
    );
  },
);

export default ViewCube;
