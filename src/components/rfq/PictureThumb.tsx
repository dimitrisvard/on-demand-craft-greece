// A stored sketch or photo as a small picture (roadmap WP 2.6), for the dashboard and the customer portal. Everything
// else, HEIC included, gets `fallback`; a photo never goes to the 3D viewer. Shown while quote.sketch_upload is on, and
// always for the photos of a replacement part (roadmap WP 10.7):
// only then the address comes from our own Worker with a type fixed by the content (workers/site/src/api/checked-upload.ts).
import { useEffect, useState, type ReactNode } from 'react';
import { useSiteFlag } from '@/lib/siteFlags';
import { isShownPicture } from '@/lib/pictures';
import { REPLACEMENT_FOLDER } from '../../../workers/shared/src/business/replacement-part';
import { getSignedUrl } from '@/utils/awsS3Storage';

interface StoredFile {
  file_name: string;
  file_path: string;
}

/** The first file of a part that can be shown as a picture. */
export const firstPicture = <T extends StoredFile>(files: readonly T[]): T | undefined => files.find((f) => isShownPicture(f.file_name));

export default function PictureThumb({ file, className, fallback }: { file: StoredFile | undefined; className?: string; fallback: ReactNode }) {
  const sketches = useSiteFlag('quote.sketch_upload').on;
  const on = sketches || file?.file_path.split('/')[1] === REPLACEMENT_FOLDER;
  const path = on && file && isShownPicture(file.file_name) ? file.file_path : null;
  const [shown, setShown] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!path) return;
    let gone = false;
    void getSignedUrl(path).then((url) => {
      if (!gone && url) setShown({ path, url });
    });
    return () => {
      gone = true;
    };
  }, [path]);
  if (!path || !file || shown?.path !== path) return <>{fallback}</>;
  return <img src={shown.url} alt={file.file_name} loading="lazy" className={className} onError={() => setShown(null)} />;
}
