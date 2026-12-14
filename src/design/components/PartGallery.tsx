import React from 'react';
import { WORKSHOP_PHOTOS } from '../photos';

export interface GalleryItem { photo: string; caption: string }

/**
 * Real part photos as a rounded photo grid with the caption as a chip on the photo. On desktops the first
 * photo is large (two columns, two rows). Unknown photo names show a labelled placeholder.
 */
export function PartGallery({ items }: { items: GalleryItem[] }) {
  return (
    <ul className="mh-gallery">
      {items.map((it, i) => {
        const p = WORKSHOP_PHOTOS.find((w) => w.src.includes(`/${it.photo}-800.`));
        return (
          <li key={it.photo}>
            <figure>
              {p ? (
                <img src={p.src} srcSet={p.srcSet} sizes={i === 0 ? '(min-width: 1024px) 800px, 100vw' : '(min-width: 1024px) 400px, 50vw'} alt={it.caption} width={p.width} height={p.height} loading="lazy" decoding="async" className="mh-photo" />
              ) : (
                <div className="mh-placeholder w-full h-full">{it.caption}</div>
              )}
              <figcaption>{it.caption}</figcaption>
            </figure>
          </li>
        );
      })}
    </ul>
  );
}
