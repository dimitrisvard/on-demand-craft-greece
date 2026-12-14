// Shared navigation model for the public header and footer. Paths are language-neutral and go through
// getLocalizedPath. Only pages that exist are listed (rebuild rule 1: no dead links).
export const SERVICES_NAV = [
  { slug: 'cnc-machining', key: 'mh_svc_cnc', label: 'CNC machining', descKey: 'mh_svc_cnc_desc', desc: 'Milled and turned parts in metals and plastics, from a single prototype to series.' },
  { slug: 'sheet-metal', key: 'mh_svc_sheet', label: 'Sheet metal', descKey: 'mh_svc_sheet_desc', desc: 'Laser cutting, bending and welding for brackets, enclosures and frames.' },
  { slug: '3d-printing', key: 'mh_svc_3dp', label: '3D printing', descKey: 'mh_svc_3dp_desc', desc: 'Functional prototypes and small batches in engineering plastics and metal.' },
  { slug: 'injection-molding', key: 'mh_svc_im', label: 'Injection molding', descKey: 'mh_svc_im_desc', desc: 'Tooling and molded plastic parts, from bridge tooling to production runs.' },
  { slug: 'surface-finishes', key: 'mh_svc_sf', label: 'Surface finishes', descKey: 'mh_svc_sf_desc', desc: 'Anodizing, powder coating, plating and polishing, applied before delivery.' },
  { slug: 'rapid-prototyping', key: 'mh_svc_rp', label: 'Rapid prototyping', descKey: 'mh_svc_rp_desc', desc: 'The fastest route from a first design to a part you can test.' },
] as const;

export const RESOURCES_NAV = [
  { path: '/blog', key: 'mh_nav_blog', label: 'Blog' },
  { path: '/education', key: 'mh_nav_education', label: 'Education' },
] as const;

export const COMPANY_NAV = [
  { path: '/about', key: 'mh_nav_about', label: 'About' },
  { path: '/our-work', key: 'mh_nav_our_work', label: 'Our work' },
  { path: '/contact', key: 'mh_nav_contact', label: 'Contact' },
] as const;

// Material pages: /{lang}/materials in the languages that have them (materialsIndexPath(lang) of
// middleware/data/materialSlugs.ts); from any other language the link goes to the English page and carries
// hreflang="en" and a visually hidden "(in English)" note. `href` is the English page.
export const MATERIALS_NAV = { href: '/en/materials', path: '/materials', key: 'mh_nav_materials', label: 'Materials' } as const;
