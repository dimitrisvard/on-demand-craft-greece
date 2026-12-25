// Sketches and photos of a part in the quote form (roadmap WP 2.6): shown as pictures from the visitor's own device,
// never in the 3D preview. A photo the browser cannot show (HEIC outside Safari) says so and is still sent.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image as ImageIcon } from 'lucide-react';

function Photo({ file }: { file: File }) {
  const { t } = useTranslation();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    setFailed(false);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  if (failed) {
    return (
      <div className="flex min-h-[200px] flex-col items-center justify-center px-4 text-center">
        <ImageIcon className="mb-2 h-8 w-8 text-mh-teal" aria-hidden="true" />
        <span className="font-mono text-[13px] font-semibold [overflow-wrap:anywhere]">{file.name}</span>
        <span className="mt-1 text-sm text-mh-muted">{t('mh_q_photo_no_preview', 'Your browser cannot show this photo. It is attached and will be sent.')}</span>
      </div>
    );
  }
  return url ? <img src={url} alt={file.name} onError={() => setFailed(true)} className="max-h-[360px] w-full object-contain" /> : <div className="min-h-[200px]" />;
}

export default function PhotoPreview({ files }: { files: File[] }) {
  return (
    <div className="flex h-full min-h-[200px] flex-col justify-center gap-3 bg-mh-desk p-3" data-testid="photo-preview">
      {files.map((f, i) => <Photo key={`${f.name}-${i}`} file={f} />)}
    </div>
  );
}
