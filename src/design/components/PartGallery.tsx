import React from 'react';
import { WORKSHOP_PHOTOS } from '../photos';

export interface GalleryItem { photo: string; caption: string }

/** Real part photos in greyscale, square corners, 4:3, caption under each. Unknown photo names show a labelled placeholder. */
export function PartGallery({ items }: { items: GalleryItem[] }) {
  return (
    <ul className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3 list-none m-0 p-0">
      {items.map((it) => {
        const p = WORKSHOP_PHOTOS.find((w) => w.src.includes(`/${it.photo}-800.`));
        return (
          <li key={it.photo}>
            <figure className="m-0">
              <div className="aspect-[4/3] overflow-hidden">
                {p ? (
                  <img src={p.src} srcSet={p.srcSet} sizes="(min-width: 1024px) 384px, (min-width: 640px) 50vw, 100vw" alt={it.caption} width={p.width} height={p.height} loading="lazy" decoding="async" className="mh-photo" />
                ) : (
                  <div className="mh-placeholder w-full h-full">{it.caption}</div>
                )}
              </div>
              <figcaption className="mh-small mt-3">{it.caption}</figcaption>
            </figure>
          </li>
        );
      })}
    </ul>
  );
}
