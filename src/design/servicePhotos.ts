// Hero photos of the service templates. Only Microns Hub's own workshop photos (docs/rebuild/IMAGES.md):
// the 16:10 crops in public/images/workshop. 3D printing has no own photo yet (manual item M-14), so it gets
// none; the old stock picture in src/lib/service-images.ts is not used by the redesigned templates.
const W = '/images/workshop';

const HEROES: Record<string, { base: string; has1600: boolean }> = {
  'cnc-machining': { base: 'cnc-machining-hero', has1600: true },
  'sheet-metal': { base: 'sheet-metal-hero', has1600: true },
  'injection-molding': { base: 'injection-molding-hero', has1600: true },
  'surface-finishes': { base: 'surface-finishes-hero', has1600: true },
  'rapid-prototyping': { base: 'rapid-prototyping-hero', has1600: false },
};

export interface ServicePhoto { src: string; srcSet: string; width: number; height: number }

export function serviceHeroPhoto(slug: string): ServicePhoto | null {
  const h = HEROES[slug];
  if (!h) return null;
  const small = `${W}/${h.base}-800.webp`;
  if (!h.has1600) return { src: small, srcSet: `${small} 800w`, width: 800, height: 500 };
  const large = `${W}/${h.base}-1600.webp`;
  return { src: large, srcSet: `${small} 800w, ${large} 1600w`, width: 1600, height: 1000 };
}

/** i18n keys and English defaults for the photo descriptions (alt text). */
export const SERVICE_PHOTO_ALT: Record<string, [string, string]> = {
  'cnc-machining': ['mh_svc_photo_cnc', 'Turned shaft with flanges'],
  'sheet-metal': ['mh_svc_photo_sheet', 'Welded stainless-steel trays made from sheet metal'],
  'injection-molding': ['mh_svc_photo_im', 'Two halves of a bottle mould'],
  'surface-finishes': ['mh_svc_photo_sf', 'Polished stainless-steel blade'],
  'rapid-prototyping': ['mh_svc_photo_rp', 'Machined POM prototype part'],
};
