// Hero image per service. Real workshop photos (public/lovable-uploads, converted to
// WebP under public/images/workshop) replace the old stock pictures wherever one exists.
// 3D printing has no workshop photo yet, so it keeps the previous picture (manual list M-14).
const W = '/images/workshop';

export const SERVICE_IMAGES: Record<string, string> = {
  'cnc-machining':     `${W}/cnc-machining-hero-1600.webp`,
  'sheet-metal':       `${W}/sheet-metal-hero-1600.webp`,
  '3d-printing':       '/lovable-uploads/59f13e48-0a66-4e3a-a3c3-e9db4fa53d08.png',
  'injection-molding': `${W}/injection-molding-hero-1600.webp`,
  'surface-finishes':  `${W}/surface-finishes-hero-1600.webp`,
  'surface-finishing': `${W}/surface-finishes-hero-1600.webp`,
  'rapid-prototyping': `${W}/rapid-prototyping-hero-800.webp`,
};

export function getServiceImage(slug: string | undefined | null): string | undefined {
  if (!slug) return undefined;
  return SERVICE_IMAGES[slug];
}
