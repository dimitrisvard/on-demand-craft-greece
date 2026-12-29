// The small picture of a part in lists and on cards, with its size underneath. A still picture: the 3D viewer opens beside
// it. It is made when the card comes near the window (src/lib/viewer3d/picture.ts). Where the layout hides it (phones), the
// file is not even downloaded; it is once the picture can be seen, as when the phone is turned.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Box as BoxIcon, FileText } from 'lucide-react';
import { partKind } from '@/lib/viewer3d/loadPart';
import { keptPicture, partPicture, type PartPicture } from '@/lib/viewer3d/picture';

export interface PartThumbnail3DMetrics {
  dimensions: { x: number; y: number; z: number };
  volume: number; // mm³
}

interface PartThumbnail3DProps {
  fileUrl: string;
  fileName: string;
  className?: string;
  size?: number; // px, defaults to 200
  onMetrics?: (metrics: PartThumbnail3DMetrics) => void;
}

const FRAME = 'flex flex-col items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50';

function Placeholder({ icon: Icon, size, title, fileName }: { icon: typeof BoxIcon; size: number; title?: string; fileName: string }) {
  return (
    <div className={`${FRAME} gap-1 px-2 text-center`} style={{ width: size, height: size }}>
      <Icon className="h-8 w-8 text-slate-400" strokeWidth={1.5} aria-hidden="true" />
      {title && <span className="text-[11px] font-medium text-slate-600">{title}</span>}
      <span className="line-clamp-2 text-[11px] leading-tight text-slate-500 [overflow-wrap:anywhere]">{fileName}</span>
    </div>
  );
}

/** Puts the ready picture into the page. It is copied, because the same part can be shown twice. */
function Picture({ picture, size, label }: { picture: PartPicture; size: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.width = picture.canvas.width;
    el.height = picture.canvas.height;
    el.getContext('2d')?.drawImage(picture.canvas, 0, 0);
  }, [picture]);
  return <canvas ref={ref} role="img" aria-label={label} style={{ width: size, height: size }} />;
}

export default function PartThumbnail3D({ fileUrl, fileName, className = '', size = 200, onMetrics }: PartThumbnail3DProps) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ url: string; picture: PartPicture | null; failed: boolean }>({ url: '', picture: null, failed: false });
  const report = useRef(onMetrics);
  report.current = onMetrics;
  const kind = partKind(fileName);
  const shows = kind !== 'dxf' && kind !== 'other';

  useEffect(() => {
    if (!shows) return;
    let gone = false;
    const done = (picture: PartPicture | null) => {
      if (gone || !picture) return;
      setState({ url: fileUrl, picture, failed: false });
      const [x, y, z] = picture.size;
      report.current?.({ dimensions: { x, y, z }, volume: picture.volume });
    };
    const fail = (e: unknown) => {
      if (gone) return;
      console.error('[3d picture]', fileName, e);
      setState({ url: fileUrl, picture: null, failed: true });
    };
    const known = keptPicture(fileUrl, size);
    if (known) { done(known); return; }
    const make = () => { partPicture(fileUrl, fileName, size, () => !gone).then(done, fail); };
    if (typeof IntersectionObserver === 'undefined') { make(); return () => { gone = true; }; }
    const near = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      near.disconnect();
      make();
    }, { rootMargin: '300px' });
    near.observe(box.current!);
    return () => { gone = true; near.disconnect(); };
  }, [fileUrl, fileName, size, shows]);

  if (!shows) {
    return (
      <div className={`flex flex-col items-center ${className}`}>
        <Placeholder icon={kind === 'dxf' ? FileText : BoxIcon} size={size} title={kind === 'dxf' ? t('mh_3d_2d_drawing', '2D drawing') : undefined} fileName={fileName} />
      </div>
    );
  }
  const { picture, failed } = state.url === fileUrl ? state : { picture: null, failed: false };
  return (
    <div ref={box} className={`flex flex-col items-center ${className}`}>
      {failed ? <Placeholder icon={BoxIcon} size={size} fileName={fileName} /> : (
        <div className={`${FRAME} bg-[linear-gradient(180deg,#FFFFFF,#EDF1F6)]`} style={{ width: size, height: size }}>
          {picture
            ? <Picture picture={picture} size={size} label={t('mh_q_preview_label', '3D preview of {{name}}', { name: fileName })} />
            : <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" />}
        </div>
      )}
      {picture && (
        <p className="mt-1.5 text-center text-xs font-medium leading-tight text-muted-foreground">
          {picture.size.map((v) => v.toFixed(1)).join(' x ')} mm
        </p>
      )}
    </div>
  );
}
