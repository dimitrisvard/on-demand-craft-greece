// 3D preview of the first part file in the quote form, with its size and a button for a large picture. Drawn by
// src/components/shared/PartCanvas.tsx, the same picture as in the 3D viewer of the portal and the dashboard. A file that
// cannot be read gets a message; it stays attached.
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as Dialog from '@radix-ui/react-dialog';
import { Box as BoxIcon, Maximize2, Minimize2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import PartCanvas, { usePart } from '@/components/shared/PartCanvas';
import { partKind } from '@/lib/viewer3d/loadPart';

/** Room for the button in the corner. */
const FRAME = { left: 0, right: 40, top: 12, bottom: 0 };

const isViewable3D = (n: string) => ['step', 'stl', 'obj'].includes(partKind(n));

// Embedded 3D preview panel - shows first 3D file from the files array
function Embedded3DPreview({ files, onDimensionsChange }: { files: File[]; onDimensionsChange?: (dims: { x: number; y: number; z: number }) => void }) {
  const { t } = useTranslation();
  const [unavailable, setUnavailable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const first3DFile = useMemo(() => files?.find((f) => isViewable3D(f.name)) ?? null, [files]);
  const firstDxfFile = first3DFile ? null : files?.find((f) => partKind(f.name) === 'dxf');
  const { model, error } = usePart(first3DFile, first3DFile?.name ?? '');

  useEffect(() => {
    if (model) onDimensionsChange?.({ x: model.size[0], y: model.size[1], z: model.size[2] });
  }, [model, onDimensionsChange]);

  const sizeLine = model ? `${model.size.map((v) => v.toFixed(1)).join(' × ')} mm` : null;

  if (firstDxfFile) {
    return (
      <div className="h-full min-h-[200px] bg-mh-desk flex flex-col items-center justify-center px-4 text-center">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#0369A1" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
          <polyline points="14 2 14 8 20 8"/>
          <line x1="16" y1="13" x2="8" y2="13"/>
          <line x1="16" y1="17" x2="8" y2="17"/>
        </svg>
        <span className="text-sm font-semibold mt-2">{t('mh_q_preview_2d', '2D drawing')}</span>
        <span className="text-sm text-mh-muted">{t('mh_q_preview_2d_text', 'Flat drawings have no 3D preview. An engineer opens the file.')}</span>
      </div>
    );
  }

  if (!first3DFile) {
    return (
      <div className="h-full min-h-[200px] bg-mh-desk flex flex-col items-center justify-center px-4 text-center">
        <BoxIcon className="h-8 w-8 text-mh-teal mb-2" aria-hidden="true" />
        <span className="text-sm text-mh-muted">{t('mh_q_preview_none', 'No 3D preview for this file type. An engineer opens the file.')}</span>
      </div>
    );
  }

  if (error || unavailable) {
    return (
      <div className="h-full min-h-[200px] md:min-h-[280px] bg-mh-desk flex flex-col items-center justify-center px-4 text-center">
        <BoxIcon className="h-8 w-8 text-mh-teal mb-2" aria-hidden="true" />
        <span className="text-sm font-semibold">{t('quote_preview_unavailable', 'Preview not available for this file')}</span>
        <span className="text-sm text-mh-muted mt-1">{t('quote_preview_unavailable_desc', '{{name}} is still attached and an engineer will open it.', { name: first3DFile.name })}</span>
      </div>
    );
  }

  const label = t('mh_q_preview_label', '3D preview of {{name}}', { name: first3DFile.name });
  /** The picture with its button and the line below it: small in the form, or as large as the window. */
  const preview = (large: boolean) => (
    <>
      {/* The fields beside it are taller than any part: the picture keeps a height that suits the part. */}
      <div className={cn('relative w-full overflow-hidden bg-[linear-gradient(180deg,#FFFFFF,#E9EEF4)]', large ? 'min-h-0 flex-1' : 'h-[260px] md:h-[360px]')}>
        <button
          type="button"
          onClick={() => setExpanded(!large)}
          className="absolute right-2 top-2 z-10 inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-[8px] border border-mh-rule-strong bg-white text-mh-slate transition-colors duration-150 hover:border-mh-teal hover:text-mh-teal"
          aria-label={large ? t('quote_preview_close_large', 'Close the large preview') : t('quote_preview_open_large', 'Open a large preview')}
        >
          {large ? <Minimize2 className="h-4 w-4" aria-hidden="true" /> : <Maximize2 className="h-4 w-4" aria-hidden="true" />}
        </button>
        {model
          ? <PartCanvas model={model} label={label} frame={FRAME} scrollPage={!large} onUnavailable={() => setUnavailable(true)} />
          : <div className="absolute inset-0 flex items-center justify-center text-sm text-mh-muted">{t('quote_preview_loading', 'Loading preview')}</div>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 border-t border-mh-rule px-3 py-2 text-[13px]">
        <span className="text-mh-muted">
          <span className="[@media(pointer:coarse)]:hidden">{t('mh_q_preview_hint', 'Drag to rotate, scroll to zoom')}</span>
          <span className="hidden [@media(pointer:coarse)]:inline">{t('mh_q_preview_hint_touch', 'Swipe sideways to rotate, pinch to zoom')}</span>
        </span>
        {sizeLine && (
          <span className="whitespace-nowrap font-mono font-semibold text-mh-graphite">
            <span className="sr-only">{t('mh_q_detected_size', 'Detected size')}: </span>{sizeLine}
          </span>
        )}
      </div>
    </>
  );

  return (
    <div className="flex flex-col">
      {preview(false)}
      {/* A dialog at the end of the page: inside the form the header of the site would cover its close button. */}
      <Dialog.Root open={expanded} onOpenChange={setExpanded}>
        <Dialog.Portal>
          <Dialog.Content aria-describedby={undefined} className="mh fixed inset-0 z-[60] flex flex-col bg-white p-2 sm:p-4">
            <Dialog.Title className="sr-only">{label}</Dialog.Title>
            {preview(true)}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

export default Embedded3DPreview;
