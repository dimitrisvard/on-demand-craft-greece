// The 3D picture of a part as a React component, used by the 3D viewer and by the preview of the quote form.
// The drawing itself is in src/lib/viewer3d/partView.ts, the reading of the files in src/lib/viewer3d/loadPart.ts.
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, forwardRef } from 'react';
import type { PartModel } from '@/lib/viewer3d/partModel';
import { loadPart, PartError } from '@/lib/viewer3d/loadPart';
import { PartView, type DisplayMode, type Frame, type Section } from '@/lib/viewer3d/partView';

export interface PartState { model: PartModel | null; error: 'download' | 'read' | null; retry: () => void }

/** Reads a part file. A part that was read before in this visit is there at once. */
export function usePart(source: string | File | null, name: string): PartState {
  const [state, setState] = useState<{ source: string | File | null; model: PartModel | null; error: PartState['error'] }>({ source: null, model: null, error: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!source) return;
    let gone = false;
    setState({ source, model: null, error: null });
    loadPart(source, name).then(
      (model) => { if (!gone) setState({ source, model, error: null }); },
      (e: unknown) => {
        if (gone) return;
        console.error('[3d viewer]', name, e);
        setState({ source, model: null, error: e instanceof PartError ? e.reason : 'read' });
      },
    );
    return () => { gone = true; };
  }, [source, name, attempt]);
  // The part of the previous address is never shown under the new name.
  const current = state.source === source;
  return { model: current ? state.model : null, error: current ? state.error : null, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

interface PartCanvasProps {
  model: PartModel;
  label: string;
  /** A graphics context of its own; only for the one large viewer (see src/lib/viewer3d/stage.ts). */
  own?: boolean;
  mode?: DisplayMode;
  section?: Section | null;
  orthographic?: boolean;
  frame?: Frame;
  /** A finger that moves up or down still scrolls the page. */
  scrollPage?: boolean;
  describedBy?: string;
  onTurn?: (azimuth: number, elevation: number) => void;
  /** The browser cannot draw 3D graphics. */
  onUnavailable?: () => void;
}

const PartCanvas = forwardRef<PartView | null, PartCanvasProps>(function PartCanvas({ model, label, own = false, mode = 'edges', section = null, orthographic = false, frame, scrollPage = false, describedBy, onTurn, onUnavailable }, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<PartView | null>(null);
  const calls = useRef({ onTurn, onUnavailable });
  calls.current = { onTurn, onUnavailable };
  useImperativeHandle(ref, () => view, [view]);

  useLayoutEffect(() => {
    const el = canvas.current!;
    let made: PartView;
    try {
      made = new PartView(el, { own, onTurn: (a, e) => calls.current.onTurn?.(a, e) });
    } catch (e) {
      console.error('[3d viewer] no 3D graphics', e);
      calls.current.onUnavailable?.();
      return;
    }
    const box = el.parentElement!;
    const measure = () => made.resize(box.clientWidth, box.clientHeight);
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    measure();
    setView(made);
    return () => { watch.disconnect(); made.dispose(); setView(null); };
  }, [own]);

  const { left = 0, right = 0, top = 0, bottom = 0 } = frame ?? {};
  useLayoutEffect(() => { view?.setFrame({ left, right, top, bottom }); }, [view, left, right, top, bottom]);
  useLayoutEffect(() => { view?.setModel(model); }, [view, model]);
  useLayoutEffect(() => { view?.setOrthographic(orthographic); }, [view, orthographic]);
  useLayoutEffect(() => { view?.setMode(mode); }, [view, mode]);
  useLayoutEffect(() => { view?.setSection(section); }, [view, section, model]);
  useLayoutEffect(() => view?.listen(scrollPage), [view, scrollPage]);

  return (
    <canvas
      ref={canvas}
      // Arrow keys turn the part, so assistive software has to pass them on.
      role="application"
      aria-label={label}
      aria-describedby={describedBy}
      tabIndex={0}
      className="absolute inset-0 block h-full w-full select-none rounded-[inherit] focus-visible:outline focus-visible:outline-[3px] focus-visible:-outline-offset-[3px] focus-visible:outline-mh-teal"
    />
  );
});

export default PartCanvas;
