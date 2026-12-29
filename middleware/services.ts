import { SERVICE_IDS, ServiceId } from './types';

// Edge-safe service data. Mirrors src/pages/services/data.ts but without the
// lucide-react icon imports (which would pull React into the edge bundle).
//
// NOTE: in src/pages/services/data.ts the surface-finishes service is keyed as
// 'surface-finish' (singular) internally while its URL slug is 'surface-finishes'.
// Here and everywhere else in the middleware the plural URL-slug form is the
// canonical id.

export interface EdgeService {
  id: ServiceId;
  image: string;
  translationKey: string; // prefix used in service_<key>_* translation entries
  seoKeyBase: string;    // prefix used in seo_<base>_* translation entries
  capabilities: string[];
}

export const SERVICES: Record<ServiceId, EdgeService> = {
  'cnc-machining': {
    id: 'cnc-machining',
    image: '/images/workshop/cnc-machining-hero-1600.webp',
    translationKey: 'cnc-machining',
    seoKeyBase: 'cnc',
    capabilities: [
      'Precision machining with tolerances as tight as ±0.01mm',
      '3-axis, 4-axis, and 5-axis capabilities',
      'Materials include aluminium, steel, copper, plastics, and more',
      'Prototype to production quantities',
      'Complex geometries and features',
      'Advanced surface finishes',
    ],
  },
  'sheet-metal': {
    id: 'sheet-metal',
    image: '/images/workshop/sheet-metal-hero-1600.webp',
    translationKey: 'sheet-metal',
    seoKeyBase: 'sheet_metal',
    capabilities: [
      'Laser cutting, punching, and nibbling',
      'CNC press brake bending up to 4m length',
      'MIG, TIG, and spot welding capabilities',
      'Various metal types including steel, aluminium, and stainless steel',
      'Surface finishing options including powder coating and plating',
      'Complete assemblies with hardware insertion',
    ],
  },
  '3d-printing': {
    id: '3d-printing',
    image: '/lovable-uploads/59f13e48-0a66-4e3a-a3c3-e9db4fa53d08.png',
    translationKey: '3d-printing',
    seoKeyBase: '3d_printing',
    capabilities: [
      'SLA, SLS, FDM, and MJF technologies',
      'Rapid prototyping and functional parts',
      'Various materials including plastics, resins, and nylon',
      'Complex geometries impossible with traditional manufacturing',
      'On-demand production with no tooling costs',
      'Quick turnaround times starting at 24 hours',
    ],
  },
  'injection-molding': {
    id: 'injection-molding',
    image: '/images/workshop/injection-molding-hero-1600.webp',
    translationKey: 'injection-molding',
    seoKeyBase: 'injection_molding',
    capabilities: [
      'Custom tool design and manufacturing',
      'Prototype and production molds',
      'Wide range of thermoplastics and elastomers',
      'Parts with complex geometries and features',
      'High volume capability up to millions of parts',
      'Secondary operations including assembly and finishing',
    ],
  },
  'surface-finishes': {
    id: 'surface-finishes',
    image: '/images/workshop/surface-finishes-hero-1600.webp',
    translationKey: 'surface-finish',
    seoKeyBase: 'surface_finishes',
    capabilities: [
      'Anodizing for aluminium parts',
      'Powder coating in various colors',
      'Electroplating (zinc, nickel, chrome)',
      'Passivation for stainless steel',
      'Bead blasting and polishing',
      'Painting and specialty coatings',
    ],
  },
  'rapid-prototyping': {
    id: 'rapid-prototyping',
    image: '/images/workshop/rapid-prototyping-hero-800.webp',
    translationKey: 'rapid-prototyping',
    seoKeyBase: 'rapid_prototyping',
    capabilities: [
      '3D printing (SLA, SLS, FDM, MJF)',
      'CNC machining for prototypes',
      'Vacuum casting for small batches',
      'Material selection guidance',
      'Iterative design and testing',
      'Short lead times',
    ],
  },
};

export const INDUSTRIES: { id: string; translationKey: string }[] = [
  { id: 'aerospace', translationKey: 'aerospace' },
  { id: 'automotive', translationKey: 'automotive' },
  { id: 'medical', translationKey: 'medical' },
  { id: 'electronics', translationKey: 'electronics' },
  { id: 'consumer-goods', translationKey: 'consumer-goods' },
  { id: 'industrial-equipment', translationKey: 'industrial-equipment' },
  { id: 'energy', translationKey: 'energy' },
  { id: 'robotics', translationKey: 'robotics' },
];

export { SERVICE_IDS };
