// Material pages: language-neutral engineering data (numbers, units, standards, grades, ratings as ids), shared
// by the React pages (src/pages/MaterialsIndex.tsx, src/pages/MaterialPage.tsx) and the Worker renderer
// (middleware/renderers/materials.ts). Everything a translator writes (names, notes, FAQ, the basis of each value,
// designations that contain words) lives in middleware/data/materials-i18n/<lang>.json, keyed by slug, with
// English (en.json) as the source. Format and rules: docs/rebuild/notes/i18n-materials-infra.md.
//
// Rule 8: this is engineering reference data (material standards, general process physics and general shop
// practice), not a promise about Microns Hub. Each value has its basis in the language files (minimum of a named
// standard, or a typical value for the stated condition). No lead times, no certifications, no customer claims.
// The `processes` lists only name processes that the live service pages already list for the material.
//
// Sources for the numbers: EN 573-3 / EN 755-2 and ASM / Aluminum Association typical values (aluminium),
// EN 10088-1 and EN 10088-3 (stainless), EN 10025-2 and EN 1993-1-2 (structural steel), EN ISO 683-1 / EN 10083-2
// (C45), ASTM B348 (titanium), EN 12164 (brass), EN 13601 and typical values (copper), ISO 527 / ISO 1183 typical
// data sheets of unfilled grades (plastics). Rounded.

import type { ServiceId } from '../types';
import { MATERIAL_SLUGS, type MaterialSlug } from './materialSlugs';

export const MATERIAL_FAMILY_IDS = ['aluminium', 'stainless-steel', 'steel', 'titanium', 'copper-alloys', 'plastics'] as const;
export type MaterialFamily = typeof MATERIAL_FAMILY_IDS[number];

export const PROPERTY_IDS = ['density', 'tensile', 'yield', 'elongation', 'modulus', 'hardness', 'thermal', 'electrical', 'maxTemp'] as const;
export type PropertyId = typeof PROPERTY_IDS[number];

/** Words that occur inside a value ("{about} 150"); each language file translates them in labels.valueWords. */
export const VALUE_WORDS = ['about', 'annealed', 'halfHard', 'to', 'orMore'] as const;
export type ValueWord = typeof VALUE_WORDS[number];

export interface MaterialProperty {
  id: PropertyId;
  /** The number or range, e.g. "310", "500–700", "{about} 15". Decimal point; {word} is one of VALUE_WORDS. */
  value: string;
  unit: string;
}

export const DESIGNATION_SYSTEMS = [
  'en-numeric', 'en-chemical', 'werkstoff', 'astm', 'astm-closest', 'uns', 'aisi', 'aisi-sae', 'aa', 'en-10025-2',
  'iso-1043-1', 'grades', 'impact-grades', 'process', 'related', 'types', 'common-names',
] as const;
export type DesignationSystem = typeof DESIGNATION_SYSTEMS[number];

export interface MaterialDesignation {
  system: DesignationSystem;
  /** Present when the designation is a pure code. Without it the text comes from the language file
   *  (materials.<slug>.designations.<system>), because it contains words ("B221 (extruded bar)"). */
  value?: string;
}

export const RATINGS = ['excellent', 'good', 'fair', 'difficult'] as const;
export type Rating = typeof RATINGS[number];
export const CORROSION_RATINGS = ['excellent', 'good', 'fair', 'poor'] as const;
export type CorrosionRating = typeof CORROSION_RATINGS[number];
export const PRICE_LEVELS = ['low', 'low-medium', 'medium', 'medium-high', 'high'] as const;
export type PriceLevel = typeof PRICE_LEVELS[number];
/** "machinability" for machined materials, "printability" for 3D printing powders. */
export type ProcessingKind = 'machinability' | 'printability';

export interface Material {
  slug: MaterialSlug;
  family: MaterialFamily;
  designations: MaterialDesignation[];
  properties: MaterialProperty[];
  processing: ProcessingKind;
  rating: Rating;
  /** Price level relative to 6061, in words. */
  price: PriceLevel;
  /** Qualitative corrosion resistance, for the comparison table. */
  corrosion: CorrosionRating;
  processes: ServiceId[];
}

export const MATERIALS: readonly Material[] = [
  {
    slug: 'aluminium-6061',
    family: 'aluminium',
    designations: [
      { system: 'en-numeric', value: 'EN AW-6061 (EN 573-3)' },
      { system: 'en-chemical', value: 'EN AW-AlMg1SiCu' },
      { system: 'werkstoff', value: '3.3211' },
      { system: 'astm' },
      { system: 'uns', value: 'A96061' },
    ],
    properties: [
      { id: 'density', value: '2.70', unit: 'g/cm³' },
      { id: 'tensile', value: '310', unit: 'MPa' },
      { id: 'yield', value: '276', unit: 'MPa' },
      { id: 'elongation', value: '12', unit: '%' },
      { id: 'modulus', value: '68.9', unit: 'GPa' },
      { id: 'hardness', value: '95', unit: 'HB' },
      { id: 'thermal', value: '167', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 150', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'good',
    price: 'low',
    corrosion: 'good',
    processes: ['cnc-machining', 'sheet-metal', 'surface-finishes'],
  },
  {
    slug: 'aluminium-6082',
    family: 'aluminium',
    designations: [
      { system: 'en-numeric', value: 'EN AW-6082 (EN 573-3)' },
      { system: 'en-chemical', value: 'EN AW-AlSi1MgMn' },
      { system: 'werkstoff', value: '3.2315' },
      { system: 'aa', value: '6082' },
      { system: 'uns', value: 'A96082' },
    ],
    properties: [
      { id: 'density', value: '2.70', unit: 'g/cm³' },
      { id: 'tensile', value: '310', unit: 'MPa' },
      { id: 'yield', value: '260', unit: 'MPa' },
      { id: 'elongation', value: '{about} 10', unit: '%' },
      { id: 'modulus', value: '70', unit: 'GPa' },
      { id: 'hardness', value: '95', unit: 'HB' },
      { id: 'thermal', value: '170', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 150', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'good',
    price: 'low',
    corrosion: 'good',
    processes: ['cnc-machining', 'sheet-metal', 'surface-finishes'],
  },
  {
    slug: 'aluminium-7075',
    family: 'aluminium',
    designations: [
      { system: 'en-numeric', value: 'EN AW-7075 (EN 573-3)' },
      { system: 'en-chemical', value: 'EN AW-AlZn5.5MgCu' },
      { system: 'werkstoff', value: '3.4365' },
      { system: 'astm' },
      { system: 'uns', value: 'A97075' },
    ],
    properties: [
      { id: 'density', value: '2.81', unit: 'g/cm³' },
      { id: 'tensile', value: '572', unit: 'MPa' },
      { id: 'yield', value: '503', unit: 'MPa' },
      { id: 'elongation', value: '11', unit: '%' },
      { id: 'modulus', value: '71.7', unit: 'GPa' },
      { id: 'hardness', value: '150', unit: 'HB' },
      { id: 'thermal', value: '130', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 120', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'good',
    price: 'medium',
    corrosion: 'fair',
    processes: ['cnc-machining', 'surface-finishes'],
  },
  {
    slug: 'stainless-steel-304',
    family: 'stainless-steel',
    designations: [
      { system: 'en-numeric', value: '1.4301 (EN 10088)' },
      { system: 'en-chemical', value: 'X5CrNi18-10' },
      { system: 'aisi', value: '304' },
      { system: 'astm' },
      { system: 'uns', value: 'S30400' },
    ],
    properties: [
      { id: 'density', value: '7.9', unit: 'g/cm³' },
      { id: 'tensile', value: '500–700', unit: 'MPa' },
      { id: 'yield', value: '190', unit: 'MPa' },
      { id: 'elongation', value: '45', unit: '%' },
      { id: 'modulus', value: '200', unit: 'GPa' },
      { id: 'hardness', value: '215', unit: 'HB' },
      { id: 'thermal', value: '15', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 870', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'fair',
    price: 'medium',
    corrosion: 'good',
    processes: ['cnc-machining', 'sheet-metal', 'surface-finishes'],
  },
  {
    slug: 'stainless-steel-316l',
    family: 'stainless-steel',
    designations: [
      { system: 'en-numeric', value: '1.4404 (EN 10088)' },
      { system: 'en-chemical', value: 'X2CrNiMo17-12-2' },
      { system: 'aisi', value: '316L' },
      { system: 'astm' },
      { system: 'uns', value: 'S31603' },
    ],
    properties: [
      { id: 'density', value: '8.0', unit: 'g/cm³' },
      { id: 'tensile', value: '500–700', unit: 'MPa' },
      { id: 'yield', value: '200', unit: 'MPa' },
      { id: 'elongation', value: '40', unit: '%' },
      { id: 'modulus', value: '200', unit: 'GPa' },
      { id: 'hardness', value: '215', unit: 'HB' },
      { id: 'thermal', value: '15', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 870', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'fair',
    price: 'medium-high',
    corrosion: 'excellent',
    processes: ['cnc-machining', 'sheet-metal', 'surface-finishes'],
  },
  {
    slug: 'structural-steel-s235-s355',
    family: 'steel',
    designations: [
      { system: 'en-10025-2', value: 'S235JR (1.0038), S355J2 (1.0577)' },
      { system: 'astm-closest' },
      { system: 'impact-grades' },
    ],
    properties: [
      { id: 'density', value: '7.85', unit: 'g/cm³' },
      { id: 'tensile', value: '360–510 (S235); 470–630 (S355)', unit: 'MPa' },
      { id: 'yield', value: '235 (S235); 355 (S355)', unit: 'MPa' },
      { id: 'elongation', value: '26 (S235); 22 (S355)', unit: '%' },
      { id: 'modulus', value: '210', unit: 'GPa' },
      { id: 'hardness', value: '{about} 120 (S235); {about} 160 (S355)', unit: 'HB' },
      { id: 'thermal', value: '{about} 50', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 400', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'good',
    price: 'low',
    corrosion: 'poor',
    processes: ['sheet-metal', 'cnc-machining', 'surface-finishes'],
  },
  {
    slug: 'steel-c45',
    family: 'steel',
    designations: [
      { system: 'en-numeric' },
      { system: 'en-chemical' },
      { system: 'aisi-sae' },
      { system: 'uns' },
    ],
    properties: [
      { id: 'density', value: '7.85', unit: 'g/cm³' },
      { id: 'tensile', value: '620 (+N); 700–850 (+QT)', unit: 'MPa' },
      { id: 'yield', value: '340 (+N); 490 (+QT)', unit: 'MPa' },
      { id: 'elongation', value: '14', unit: '%' },
      { id: 'modulus', value: '210', unit: 'GPa' },
      { id: 'hardness', value: '{about} 170–210', unit: 'HB' },
      { id: 'thermal', value: '{about} 45–50', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 400', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'good',
    price: 'low',
    corrosion: 'poor',
    processes: ['cnc-machining', 'surface-finishes'],
  },
  {
    slug: 'titanium-grade-5',
    family: 'titanium',
    designations: [
      { system: 'astm' },
      { system: 'uns', value: 'R56400' },
      { system: 'werkstoff', value: '3.7165 (TiAl6V4)' },
      { system: 'related' },
    ],
    properties: [
      { id: 'density', value: '4.43', unit: 'g/cm³' },
      { id: 'tensile', value: '895', unit: 'MPa' },
      { id: 'yield', value: '828', unit: 'MPa' },
      { id: 'elongation', value: '10', unit: '%' },
      { id: 'modulus', value: '114', unit: 'GPa' },
      { id: 'hardness', value: '{about} 36', unit: 'HRC' },
      { id: 'thermal', value: '6.7', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 400', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'difficult',
    price: 'high',
    corrosion: 'excellent',
    processes: ['cnc-machining'],
  },
  {
    slug: 'brass-cuzn39pb3',
    family: 'copper-alloys',
    designations: [
      { system: 'en-numeric' },
      { system: 'en-chemical', value: 'CuZn39Pb3' },
      { system: 'werkstoff', value: '2.0401' },
      { system: 'uns' },
    ],
    properties: [
      { id: 'density', value: '8.4', unit: 'g/cm³' },
      { id: 'tensile', value: '430', unit: 'MPa' },
      { id: 'yield', value: '{about} 250', unit: 'MPa' },
      { id: 'elongation', value: '{about} 15', unit: '%' },
      { id: 'modulus', value: '{about} 97', unit: 'GPa' },
      { id: 'hardness', value: '{about} 120', unit: 'HB' },
      { id: 'thermal', value: '{about} 120', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 200', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'excellent',
    price: 'medium',
    corrosion: 'good',
    processes: ['cnc-machining', 'surface-finishes'],
  },
  {
    slug: 'copper-cu-etp',
    family: 'copper-alloys',
    designations: [
      { system: 'en-numeric' },
      { system: 'en-chemical', value: 'Cu-ETP' },
      { system: 'werkstoff', value: '2.0065' },
      { system: 'uns', value: 'C11000' },
    ],
    properties: [
      { id: 'density', value: '8.93', unit: 'g/cm³' },
      { id: 'tensile', value: '{about} 220 ({annealed}) {to} 290 ({halfHard})', unit: 'MPa' },
      { id: 'yield', value: '{about} 70 ({annealed}) {to} 250 ({halfHard})', unit: 'MPa' },
      { id: 'elongation', value: '{about} 45 ({annealed}); 15 ({halfHard})', unit: '%' },
      { id: 'modulus', value: '{about} 120', unit: 'GPa' },
      { id: 'hardness', value: '{about} 50 ({annealed}); 90 ({halfHard})', unit: 'HV' },
      { id: 'thermal', value: '{about} 390', unit: 'W/(m·K)' },
      { id: 'electrical', value: '{about} 58', unit: 'MS/m' },
      { id: 'maxTemp', value: '{about} 200', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'fair',
    price: 'medium-high',
    corrosion: 'good',
    processes: ['cnc-machining', 'sheet-metal'],
  },
  {
    slug: 'pom-acetal',
    family: 'plastics',
    designations: [
      { system: 'iso-1043-1', value: 'POM' },
      { system: 'types' },
      { system: 'common-names' },
    ],
    properties: [
      { id: 'density', value: '1.41', unit: 'g/cm³' },
      { id: 'tensile', value: '{about} 65', unit: 'MPa' },
      { id: 'elongation', value: '{about} 30', unit: '%' },
      { id: 'modulus', value: '{about} 2.8', unit: 'GPa' },
      { id: 'hardness', value: '{about} 80', unit: 'Shore D' },
      { id: 'thermal', value: '{about} 0.31', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 100', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'excellent',
    price: 'low',
    corrosion: 'excellent',
    processes: ['cnc-machining', 'injection-molding'],
  },
  {
    slug: 'peek',
    family: 'plastics',
    designations: [
      { system: 'iso-1043-1' },
      { system: 'grades' },
    ],
    properties: [
      { id: 'density', value: '1.30', unit: 'g/cm³' },
      { id: 'tensile', value: '{about} 100', unit: 'MPa' },
      { id: 'elongation', value: '{about} 20 {orMore}', unit: '%' },
      { id: 'modulus', value: '{about} 3.8', unit: 'GPa' },
      { id: 'hardness', value: '{about} 85', unit: 'Shore D' },
      { id: 'thermal', value: '{about} 0.25', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 250', unit: '°C' },
    ],
    processing: 'machinability',
    rating: 'good',
    price: 'high',
    corrosion: 'excellent',
    processes: ['cnc-machining'],
  },
  {
    slug: 'pa12-nylon',
    family: 'plastics',
    designations: [
      { system: 'iso-1043-1' },
      { system: 'process' },
    ],
    properties: [
      { id: 'density', value: '{about} 0.93', unit: 'g/cm³' },
      { id: 'tensile', value: '{about} 48', unit: 'MPa' },
      { id: 'elongation', value: '{about} 15', unit: '%' },
      { id: 'modulus', value: '{about} 1.7', unit: 'GPa' },
      { id: 'hardness', value: '{about} 75', unit: 'Shore D' },
      { id: 'thermal', value: '{about} 0.2', unit: 'W/(m·K)' },
      { id: 'maxTemp', value: '{about} 80', unit: '°C' },
    ],
    processing: 'printability',
    rating: 'good',
    price: 'medium',
    corrosion: 'excellent',
    processes: ['3d-printing', 'rapid-prototyping'],
  },
];

const BY_SLUG = new Map<string, Material>(MATERIALS.map((m) => [m.slug, m]));

export function getMaterial(slug: string): Material | null {
  return BY_SLUG.get(slug) ?? null;
}

export function materialsInFamily(family: MaterialFamily): Material[] {
  return MATERIALS.filter((m) => m.family === family);
}

export function propertyOf(m: Material, id: PropertyId): MaterialProperty | null {
  return m.properties.find((p) => p.id === id) ?? null;
}

// Every slug of the router has data, and nothing else (checked at load and by the tests).
if (MATERIALS.length !== MATERIAL_SLUGS.length || MATERIAL_SLUGS.some((s) => !BY_SLUG.has(s))) {
  throw new Error('materials: data and MATERIAL_SLUGS differ');
}

export { materialHrefForRowName } from './materialSlugs';
