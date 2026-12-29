// The large 3D viewer: one part file in a window, with its size, volume and surface.
//
//   file                         src/lib/viewer3d/loadPart.ts (STEP, STL, OBJ, GLB; read once per visit)
//   picture, mouse and finger    src/components/shared/PartCanvas.tsx, src/lib/viewer3d/partView.ts
//
// The buttons only change what is shown (view, display mode, projection, cut); none of them loads the file again.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Box, FileText, FlipHorizontal2, Loader2, Maximize, Rotate3d, RotateCcw, SquareSplitHorizontal, type LucideIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import PartCanvas, { usePart } from '@/components/shared/PartCanvas';
import ViewCube, { type ViewCubeHandle } from '@/components/shared/ViewCube';
import type { ViewName } from '@/lib/cameraFit';
import { cn } from '@/lib/utils';
import { partKind } from '@/lib/viewer3d/loadPart';
import type { PartModel } from '@/lib/viewer3d/partModel';
import type { DisplayMode, Frame, PartView, Section } from '@/lib/viewer3d/partView';

interface ThreeDViewerModalProps {
  open: boolean;
  onClose: () => void;
  fileUrl: string | null;
  fileType: string | null;
  fileName: string | null;
}

// ── Buttons ────────────────────────────────────────────────────────────────────

const BUTTON = cn(
  'inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-mh-slate transition-colors duration-150 sm:h-10 sm:w-10',
  'hover:bg-mh-desk hover:text-mh-graphite data-[state=open]:bg-mh-tint data-[state=open]:text-mh-teal aria-pressed:bg-mh-tint aria-pressed:text-mh-teal',
);
const PANEL = cn('border border-mh-rule bg-white/95 shadow-[0_6px_20px_-8px_rgba(15,23,42,0.35)] backdrop-blur-sm');

/** Converging lines for the perspective picture, parallel ones for the orthographic one. */
const ProjectionIcon = ({ orthographic }: { orthographic: boolean }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" aria-hidden="true">
    {orthographic ? <path d="M4 8h12v12H4zM8 4h12v12M4 8l4-4M16 8l4-4M16 20l4-4" /> : <path d="M3 7h13v13H3zM10 4h9v9M3 7l7-3M16 7l3-3M16 20l3-7" />}
  </svg>
);

function ToolButton({ icon: Icon, label, pressed, onClick, children }: { icon?: LucideIcon; label: string; pressed?: boolean; onClick: () => void; children?: ReactNode }) {
  return (
    <button type="button" className={BUTTON} title={label} aria-label={label} aria-pressed={pressed} onClick={onClick}>
      {Icon ? <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" /> : children}
    </button>
  );
}

function ToolMenu({ icon: Icon, label, layout, children }: { icon: LucideIcon; label: string; layout: Layout; children: ReactNode }) {
  // After a choice with the mouse the focus does not go back to the button: it would get the mark of the keyboard.
  const mouse = useRef(false);
  return (
    <DropdownMenu modal={false} onOpenChange={(open) => { if (open) mouse.current = false; }}>
      <DropdownMenuTrigger className={BUTTON} title={label} aria-label={label}>
        <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side={layout === 'under' ? 'top' : 'right'} align={layout === 'under' ? 'center' : 'start'} sideOffset={10} collisionPadding={8} className="max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[180px] overflow-y-auto" onPointerDown={() => { mouse.current = true; }} onCloseAutoFocus={(e) => { if (mouse.current) e.preventDefault(); }}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── Section view ───────────────────────────────────────────────────────────────

const AXES = [0, 1, 2] as const;

/** `twoRows`: the slider has a row of its own. */
function SectionPanel({ section, model, view, twoRows, onChange }: { section: Section; model: PartModel; view: PartView | null; twoRows: boolean; onChange: (s: Section) => void }) {
  const { t } = useTranslation();
  const mm = (section.at * model.size[section.axis]).toFixed(1);
  return (
    <div className={`pointer-events-auto flex w-full max-w-[560px] items-center justify-between gap-x-3 rounded-[10px] px-3 py-1.5 ${twoRows ? 'flex-wrap' : ''} ${PANEL}`}>
      <div role="radiogroup" aria-label={t('mh_3d_section_axis', 'Direction of the cut')} className="flex shrink-0 rounded-[8px] bg-mh-desk p-0.5">
        {AXES.map((axis) => (
          <label key={axis} className="relative cursor-pointer">
            <input
              type="radio"
              name="mh-section-axis"
              checked={section.axis === axis}
              onChange={() => onChange({ axis, at: 0.5, flip: view?.facingFlip(axis) ?? false })}
              className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
            <span className="flex h-9 w-10 items-center justify-center rounded-[6px] font-mono text-[14px] font-semibold text-mh-muted peer-checked:bg-white peer-checked:text-mh-teal peer-checked:shadow-sm peer-focus-visible:outline peer-focus-visible:outline-[3px] peer-focus-visible:outline-mh-teal">
              {'XYZ'[axis]}
            </span>
          </label>
        ))}
      </div>
      <input
        type="range"
        min={0}
        max={1000}
        value={Math.round(section.at * 1000)}
        onChange={(e) => onChange({ ...section, at: Number(e.target.value) / 1000 })}
        aria-label={t('mh_3d_section_position', 'Position of the cut')}
        aria-valuetext={`${mm} mm`}
        className={`h-11 cursor-pointer accent-mh-teal ${twoRows ? 'order-last w-full' : 'w-auto min-w-[110px] flex-1'}`}
      />
      <span className="ml-auto w-[86px] shrink-0 whitespace-nowrap text-right font-mono text-[13px] tabular-nums text-mh-slate">{mm} mm</span>
      <ToolButton icon={FlipHorizontal2} label={t('mh_3d_section_flip', 'Show the other side')} onClick={() => onChange({ ...section, flip: !section.flip })} />
    </div>
  );
}

// ── Size, volume, surface ──────────────────────────────────────────────────────

function Measures({ model }: { model: PartModel }) {
  const { t } = useTranslation();
  const { size, volume, area } = model;
  // A skin with holes in it encloses no volume, so none is given.
  const solid = model.closedIndices > 0 && volume > 0;
  const rows = [
    `${size.map((v) => v.toFixed(1)).join(' × ')} mm`,
    `${size.map((v) => (v / 25.4).toFixed(3)).join(' × ')} in`,
    ...(solid ? [`${t('mh_3d_volume_short', 'Vol.')} ${volume >= 1000 ? `${(volume / 1000).toFixed(2)} cm³` : `${volume.toFixed(1)} mm³`}`] : []),
    `${t('mh_3d_area_short', 'Area')} ${area >= 100 ? `${(area / 100).toFixed(2)} cm²` : `${area.toFixed(1)} mm²`}`,
  ];
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-0.5 border-t border-mh-rule px-4 py-2.5 font-mono text-[13px] tabular-nums text-mh-muted">
      {rows.map((row, i) => <span key={row} className={`whitespace-nowrap ${i === 0 ? 'font-semibold text-mh-graphite' : ''}`}>{row}</span>)}
    </div>
  );
}

// ── The part with its buttons ──────────────────────────────────────────────────

const viewNames = (t: TFunction): Record<ViewName, string> => ({
  isometric: t('mh_3d_view_iso', 'Isometric'),
  front: t('mh_3d_view_front', 'Front'),
  back: t('mh_3d_view_back', 'Back'),
  left: t('mh_3d_view_left', 'Left'),
  right: t('mh_3d_view_right', 'Right'),
  top: t('mh_3d_view_top', 'Top'),
  bottom: t('mh_3d_view_bottom', 'Bottom'),
});
const modeNames = (t: TFunction): Record<DisplayMode, string> => ({
  edges: t('mh_3d_mode_wire_shaded', 'Shaded with edges'),
  solid: t('mh_3d_mode_solid', 'Solid'),
  xray: t('mh_3d_mode_xray', 'Transparent'),
  wireframe: t('mh_3d_mode_wire', 'Wireframe'),
});

/**
 * Where the buttons are: beside the part; under it in a narrow window; in two columns beside it in a low one, such as a
 * phone held sideways, where one column would reach over the name of the file.
 */
type Layout = 'beside' | 'under' | 'low';
const NARROW = '(max-width: 639px)', LOW = '(max-height: 500px)';

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia?.(query).matches ?? false);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    const change = () => setMatches(m.matches);
    m?.addEventListener('change', change);
    return () => m?.removeEventListener('change', change);
  }, [query]);
  return matches;
}

function useLayout(): Layout {
  const narrow = useMedia(NARROW), low = useMedia(LOW);
  return low ? 'low' : narrow ? 'under' : 'beside';
}

/** Room for the buttons, the cube and, below, the panel of the section view. */
const frameOf = (layout: Layout, section: boolean): Frame => ({
  under: { left: 0, right: 0, top: 84, bottom: section ? 178 : 72 },
  beside: { left: 60, right: 60, top: 8, bottom: section ? 72 : 8 },
  low: { left: 96, right: 84, top: 4, bottom: section ? 68 : 4 },
})[layout];

function Viewer({ model, name, onUnavailable }: { model: PartModel; name: string; onUnavailable: () => void }) {
  const { t } = useTranslation();
  const view = useRef<PartView | null>(null);
  const cube = useRef<ViewCubeHandle>(null);
  const [mode, setMode] = useState<DisplayMode>('edges');
  const [orthographic, setOrthographic] = useState(false);
  const [section, setSection] = useState<Section | null>(null);
  const layout = useLayout();
  const under = layout === 'under';
  // The side that faces the viewer at the front: a cut there shows what is inside at first sight.
  const firstAxis = model.up === 'z' ? 1 : 2;
  const views = viewNames(t);

  return (
    <div className="relative min-h-0 flex-1 bg-[linear-gradient(180deg,#FFFFFF_0%,#F1F5F9_55%,#E2E8F0_100%)]">
      <PartCanvas ref={view} own model={model} label={t('mh_q_preview_label', '3D preview of {{name}}', { name })} describedBy="mh-3d-keys" mode={mode} section={section} orthographic={orthographic} frame={frameOf(layout, section !== null)} onTurn={(a, e) => cube.current?.turn(a, e)} onUnavailable={onUnavailable} />
      <p id="mh-3d-keys" className="sr-only">{t('mh_3d_keys', 'Arrow keys turn the part, plus and minus zoom, F fits it to the window.')}</p>
      <ViewCube ref={cube} up={model.up} labels={views} onLook={(a) => view.current?.lookFrom(a)} className="absolute right-1 top-1 sm:right-3 sm:top-3" />

      <div className={`pointer-events-none absolute flex ${under ? 'inset-x-0 bottom-0 flex-col-reverse items-center gap-2 p-2' : 'inset-0 items-center p-3'}`}>
        <div role="group" aria-label={t('mh_3d_tools', 'View')} className={`pointer-events-auto shrink-0 rounded-[10px] p-1 ${PANEL} ${{ under: 'flex', beside: 'flex flex-col', low: 'grid grid-flow-col grid-rows-3' }[layout]}`}>
          <ToolButton icon={Maximize} label={t('mh_3d_fit', 'Fit to the window')} onClick={() => view.current?.fit()} />
          <ToolButton icon={RotateCcw} label={t('mh_3d_reset', 'Reset the view')} onClick={() => { setSection(null); setMode('edges'); setOrthographic(false); view.current?.reset(); }} />
          <ToolMenu icon={Rotate3d} label={t('mh_3d_views', 'Standard views')} layout={layout}>
            {Object.entries(views).map(([v, name]) => <DropdownMenuItem key={v} className="min-h-10 cursor-pointer" onSelect={() => view.current?.look(v as ViewName)}>{name}</DropdownMenuItem>)}
          </ToolMenu>
          <ToolMenu icon={Box} label={t('mh_3d_render', 'Display mode')} layout={layout}>
            <DropdownMenuRadioGroup value={mode} onValueChange={(v) => setMode(v as DisplayMode)}>
              {Object.entries(modeNames(t)).map(([m, name]) => <DropdownMenuRadioItem key={m} value={m} className="min-h-10 cursor-pointer">{name}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </ToolMenu>
          <ToolButton icon={SquareSplitHorizontal} label={t('mh_3d_section', 'Section view')} pressed={section !== null} onClick={() => setSection(section ? null : { axis: firstAxis, at: 0.5, flip: view.current?.facingFlip(firstAxis) ?? false })} />
          <ToolButton label={orthographic ? t('mh_3d_to_persp', 'Switch to perspective view') : t('mh_3d_to_ortho', 'Switch to orthographic view')} onClick={() => setOrthographic(!orthographic)}>
            <ProjectionIcon orthographic={orthographic} />
          </ToolButton>
        </div>
        {section && (
          <div className={`flex justify-center ${{ under: 'w-full', beside: 'absolute inset-x-16 bottom-3', low: 'absolute bottom-2 left-[118px] right-3' }[layout]}`}>
            <SectionPanel section={section} model={model} view={view.current} twoRows={under} onChange={setSection} />
          </div>
        )}
      </div>
    </div>
  );
}

// ── Window ─────────────────────────────────────────────────────────────────────

/** What stands in the window instead of a part. */
function Message({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-[240px] flex-1 flex-col items-center justify-center gap-2 bg-mh-desk px-6 py-10 text-center" role="status">
      <Icon className={`h-8 w-8 text-mh-teal ${Icon === Loader2 ? 'animate-spin' : ''}`} strokeWidth={1.5} aria-hidden="true" />
      <p className="m-0 text-[15px] font-semibold text-mh-graphite">{title}</p>
      {text && <p className="m-0 max-w-[420px] text-[14px] text-mh-muted">{text}</p>}
      {action}
    </div>
  );
}

function PartWindow({ url, name }: { url: string; name: string }) {
  const { t } = useTranslation();
  const { model, error, retry } = usePart(url, name);
  const [unavailable, setUnavailable] = useState(false);
  if (unavailable) return <Message icon={Box} title={t('mh_3d_no_graphics', 'This browser cannot show 3D graphics.')} />;
  if (error) {
    return (
      <Message
        icon={FileText}
        title={t('mh_3d_load_error', 'The file could not be loaded')}
        text={error === 'read' ? (partKind(name) === 'step' ? t('mh_3d_step_failed', 'The STEP file could not be read.') : t('mh_3d_empty', 'The file contains no geometry.')) : undefined}
        action={<button type="button" onClick={retry} className="mt-2 inline-flex h-11 cursor-pointer items-center rounded-[8px] bg-mh-action px-5 text-[14px] font-semibold text-white hover:bg-[#075985]">{t('mh_3d_retry', 'Try again')}</button>}
      />
    );
  }
  if (!model) return <Message icon={Loader2} title={t('mh_3d_loading', 'Loading the file')} text={t('mh_3d_loading_detail', 'Reading the geometry')} />;
  return (
    <>
      <Viewer key={url} model={model} name={name} onUnavailable={() => setUnavailable(true)} />
      <Measures model={model} />
    </>
  );
}

const ThreeDViewerModal = ({ open, onClose, fileUrl, fileName }: ThreeDViewerModalProps) => {
  const { t } = useTranslation();
  const kind = fileName ? partKind(fileName) : 'other';
  const shows = Boolean(fileUrl && fileName && kind !== 'dxf' && kind !== 'other');
  // A phone, upright or held sideways: the whole screen.
  const whole = useLayout() !== 'beside';

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        className={`flex flex-col gap-0 overflow-hidden p-0 ${!shows ? 'w-[min(94vw,520px)] rounded-[12px]'
          : whole ? 'h-[100dvh] w-screen max-w-none rounded-none border-0 sm:rounded-none'
            : 'h-[min(94dvh,1200px)] w-[min(96vw,1800px)] max-w-none sm:rounded-[12px]'}`}
      >
        <div className="border-b border-mh-rule py-3 pl-4 pr-14 text-left [@media(max-height:500px)]:py-2.5">
          <DialogTitle className="m-0 font-mono text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]">{fileName ?? t('mh_pc_preview', '3D preview')}</DialogTitle>
          {/* On a small screen the room belongs to the part. */}
          <DialogDescription className={shows ? 'm-0 mt-0.5 text-[13px] leading-snug text-mh-muted [@media(max-height:620px)]:sr-only' : 'sr-only'}>
            <span className="[@media(pointer:coarse)]:hidden">{t('mh_3d_help', 'Drag with the left button to rotate, scroll to zoom, drag with the right button to move.')}</span>
            <span className="hidden [@media(pointer:coarse)]:inline">{t('mh_3d_help_touch', 'Drag with one finger to rotate, pinch to zoom, drag with two fingers to move.')}</span>
          </DialogDescription>
        </div>
        {!fileUrl || !fileName ? <Message icon={Box} title={t('mh_3d_no_file', 'No file selected.')} />
          : shows ? <PartWindow url={fileUrl} name={fileName} />
            : kind === 'dxf' ? <Message icon={FileText} title={t('mh_3d_dxf_title', 'DXF drawing')} text={t('mh_3d_dxf_body', 'DXF files are 2D drawings and cannot be shown in the 3D viewer. Upload a STEP or STL file to see the 3D model.')} />
              : <Message icon={Box} title={t('mh_3d_unsupported', 'This file type cannot be shown in 3D.')} text={t('mh_3d_supported', 'Supported: {{formats}}', { formats: 'STL, OBJ, GLB, GLTF, STEP' })} />}
      </DialogContent>
    </Dialog>
  );
};

export default ThreeDViewerModal;
