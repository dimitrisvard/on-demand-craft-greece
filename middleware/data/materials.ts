// Material pages (rebuild Phase 4.4): static, typed engineering reference data shared by the React pages
// (src/pages/MaterialsIndex.tsx, src/pages/MaterialPage.tsx) and the Worker renderer
// (middleware/renderers/materials.ts). English only.
//
// Rule 8: everything here is engineering reference data (material standards, general process physics and general
// shop practice), not a promise about Microns Hub. Values carry their basis (minimum of a named standard, or a
// typical value for the stated condition). Tolerances are phrased as general practice. No lead times, no
// certifications, no customer claims. The `processes` lists only name processes that the live service pages
// already list for the material.
//
// Sources for the numbers: EN 573-3 / EN 755-2 and ASM / Aluminum Association typical values (aluminium),
// EN 10088-1 and EN 10088-3 (stainless), EN 10025-2 and EN 1993-1-2 (structural steel), EN ISO 683-1 / EN 10083-2
// (C45), ASTM B348 (titanium), EN 12164 (brass), EN 13601 and typical values (copper), ISO 527 / ISO 1183 typical
// data sheets of unfilled grades (plastics). Rounded.

import type { ServiceId } from '../types';
import { MATERIAL_SLUGS, type MaterialSlug } from './materialSlugs';

export type MaterialFamily = 'aluminium' | 'stainless-steel' | 'steel' | 'titanium' | 'copper-alloys' | 'plastics';

export const MATERIAL_FAMILIES: ReadonlyArray<{ id: MaterialFamily; label: string; intro: string }> = [
  { id: 'aluminium', label: 'Aluminium alloys', intro: 'Light, quick to machine and easy to anodize. The default for housings, brackets and fixtures.' },
  { id: 'stainless-steel', label: 'Stainless steels', intro: 'Austenitic grades for corrosion resistance, food contact and parts that stay clean without a coating.' },
  { id: 'steel', label: 'Carbon and structural steels', intro: 'Low material cost and high stiffness for frames, shafts and machine parts. They need a coating against rust.' },
  { id: 'titanium', label: 'Titanium', intro: 'High strength at low weight and excellent corrosion resistance, at a high material and machining cost.' },
  { id: 'copper-alloys', label: 'Copper and brass', intro: 'Brass for fast, precise turned parts; pure copper where electrical or thermal conductivity matters.' },
  { id: 'plastics', label: 'Engineering plastics', intro: 'Machined or 3D printed plastic parts: low friction, electrical insulation and low weight.' },
];

export type PropertyId =
  | 'density' | 'tensile' | 'yield' | 'elongation' | 'modulus' | 'hardness' | 'thermal' | 'electrical' | 'maxTemp';

export const PROPERTY_LABELS: Record<PropertyId, string> = {
  density: 'Density',
  tensile: 'Tensile strength',
  yield: 'Yield strength (0.2 % proof)',
  elongation: 'Elongation at break',
  modulus: 'Modulus of elasticity',
  hardness: 'Hardness',
  thermal: 'Thermal conductivity',
  electrical: 'Electrical conductivity',
  maxTemp: 'Maximum service temperature',
};

export interface MaterialProperty {
  id: PropertyId;
  /** The number or range as written, e.g. "310", "500–700", "about 15". */
  value: string;
  unit: string;
  /** Standard and condition, or "typical". */
  basis: string;
}

export type Rating = 'Excellent' | 'Good' | 'Fair' | 'Difficult';
export type CorrosionRating = 'Excellent' | 'Good' | 'Fair' | 'Poor';
export type PriceLevel = 'Low' | 'Low to medium' | 'Medium' | 'Medium to high' | 'High';

export interface Material {
  slug: MaterialSlug;
  family: MaterialFamily;
  /** Page H1 and display name. */
  name: string;
  /** Short grade name used in sentences ("a part in 6061"). */
  shortName: string;
  condition: string;
  /** Head title (50 to 60 characters, brand included) and meta description (130 to 155 characters). */
  title: string;
  description: string;
  lead: string;
  designations: Array<{ system: string; value: string }>;
  properties: MaterialProperty[];
  /** "Machinability" for machined materials, "Printability" for 3D printing powders. */
  processingLabel: 'Machinability' | 'Printability';
  rating: Rating;
  processingNotes: string[];
  tolerances: string;
  finishes: Array<{ name: string; note: string }>;
  price: PriceLevel;
  priceNote: string;
  processes: ServiceId[];
  /** Qualitative corrosion resistance, for the comparison table. */
  corrosion: CorrosionRating;
  applications: Array<{ name: string; text: string }>;
  designNotes: string[];
  faq: Array<{ q: string; a: string }>;
}

const ISO2768 = 'ISO 2768-m (medium) is the usual general tolerance for dimensions without an individual tolerance.';

export const MATERIALS: readonly Material[] = [
  // ─── Aluminium ────────────────────────────────────────────────────────────
  {
    slug: 'aluminium-6061',
    family: 'aluminium',
    name: 'Aluminium 6061-T6',
    shortName: '6061',
    condition: 'T6 (solution heat-treated and artificially aged); T651 is the stress-relieved plate',
    title: 'Aluminium 6061-T6: properties and machining | Microns Hub',
    description: 'EN AW-6061-T6 aluminium: density, strength, hardness and thermal data, machining and anodizing notes, typical tolerances and design tips for CNC parts.',
    lead: 'The general-purpose heat-treatable aluminium alloy: easy to machine, a good strength-to-weight ratio and a clean anodized finish. The usual choice for machined housings, plates and brackets.',
    designations: [
      { system: 'EN (numeric)', value: 'EN AW-6061 (EN 573-3)' },
      { system: 'EN (chemical)', value: 'EN AW-AlMg1SiCu' },
      { system: 'Werkstoff number', value: '3.3211' },
      { system: 'ASTM', value: 'B221 (extruded bar), B209 (sheet and plate)' },
      { system: 'UNS', value: 'A96061' },
    ],
    properties: [
      { id: 'density', value: '2.70', unit: 'g/cm³', basis: 'typical' },
      { id: 'tensile', value: '310', unit: 'MPa', basis: 'typical, T6' },
      { id: 'yield', value: '276', unit: 'MPa', basis: 'typical, T6' },
      { id: 'elongation', value: '12', unit: '%', basis: 'typical, T6' },
      { id: 'modulus', value: '68.9', unit: 'GPa', basis: 'typical' },
      { id: 'hardness', value: '95', unit: 'HB', basis: 'typical, T6' },
      { id: 'thermal', value: '167', unit: 'W/(m·K)', basis: 'typical, T6, 20 °C' },
      { id: 'maxTemp', value: 'about 150', unit: '°C', basis: 'strength falls with long exposure above this' },
    ],
    processingLabel: 'Machinability',
    rating: 'Good',
    processingNotes: [
      'In the T6 temper it forms short chips and machines cleanly at high spindle speeds. The soft O and T4 tempers smear and build up on the cutting edge.',
      'Thick plate holds residual stress that can bend thin parts once material is removed. Stretched T651 plate keeps this small, which matters for long, thin or deeply pocketed parts.',
      'Thin milled walls of about 1 mm are practical when the part is well supported; below that, vibration and distortion become the limit.',
    ],
    tolerances: `${ISO2768} In general machining practice, toleranced features in 6061 are commonly held to ±0.05 mm, and selected features such as bearing seats to ±0.01 to ±0.02 mm at extra cost. Put tight tolerances only where the function needs them.`,
    finishes: [
      { name: 'As machined', note: 'Visible tool marks; edges deburred.' },
      { name: 'Bead blasted', note: 'Even matte surface that hides tool marks; often done before anodizing.' },
      { name: 'Anodized (Type II)', note: 'Clear or dyed, black being the most common. Takes colour very well.' },
      { name: 'Hard anodized (Type III)', note: 'Thick, wear-resistant layer in dark grey to black.' },
      { name: 'Chemical conversion coating', note: 'Thin corrosion protection that keeps the surface electrically conductive.' },
      { name: 'Powder coating', note: 'Thick, coloured coating for enclosures and frames.' },
    ],
    price: 'Low',
    priceNote: 'Reference grade for this comparison: the most common machining aluminium.',
    processes: ['cnc-machining', 'sheet-metal', 'surface-finishes'],
    corrosion: 'Good',
    applications: [
      { name: 'Housings and enclosures', text: 'Milled from solid for electronics, optics and instruments, often anodized black or clear.' },
      { name: 'Brackets, plates and fixtures', text: 'Light, stiff enough for most fixtures, and quick to machine in small quantities.' },
      { name: 'Automation and robotics parts', text: 'Frames, adapter plates and end-effector parts where weight matters.' },
    ],
    designNotes: [
      'Inside corners of milled pockets take the radius of the cutter. Allow a radius of at least about one third of the pocket depth, or state the radius you need.',
      'Anodizing grows partly into and partly out of the surface. A Type II layer is in the order of 5 to 25 µm thick; mask threads and fits or dimension them as after anodizing.',
      'Welding removes most of the T6 strength in the heat-affected zone. Keep welds away from highly stressed areas or plan a new heat treatment.',
      'T6 sheet cracks on tight bends. For bent sheet parts with small radii, 5052 or a softer temper is the better choice.',
    ],
    faq: [
      { q: '6061 or 6082: which one should I specify?', a: 'Both are Al-Mg-Si alloys with similar strength in the T6 temper. 6061 is the usual choice in North America and for plate; 6082 is the most common structural alloy in Europe and is often easier to source as bar in European sizes. For most machined parts either works, so allowing both on the drawing can save cost.' },
      { q: 'Can 6061 be anodized in colour?', a: 'Yes. Type II sulphuric acid anodizing takes dyes well on 6061; black is the most common colour. Shades can vary slightly between batches and between bar and plate, so agree a colour range if appearance matters.' },
      { q: 'Can 6061 replace steel in a part?', a: 'For stiffness, rarely: its modulus is about one third of steel\'s (about 69 GPa against about 210 GPa), so a part of the same shape bends about three times as much. For strength-to-weight it often can: at about one third of the density, a larger 6061-T6 section can carry similar loads to a mild steel part at lower weight.' },
    ],
  },
  {
    slug: 'aluminium-6082',
    family: 'aluminium',
    name: 'Aluminium 6082-T6',
    shortName: '6082',
    condition: 'T6 (solution heat-treated and artificially aged); T651 is the stress-relieved plate or bar',
    title: 'Aluminium 6082-T6: properties and machining | Microns Hub',
    description: 'EN AW-6082-T6, the common European structural aluminium: strength, density, thermal data, machining, welding and anodizing notes and typical tolerances.',
    lead: 'The most widely used structural aluminium alloy in Europe. Similar to 6061 with slightly higher strength in thick sections, good corrosion resistance and wide availability as bar and plate.',
    designations: [
      { system: 'EN (numeric)', value: 'EN AW-6082 (EN 573-3)' },
      { system: 'EN (chemical)', value: 'EN AW-AlSi1MgMn' },
      { system: 'Werkstoff number', value: '3.2315' },
      { system: 'Aluminum Association', value: '6082' },
      { system: 'UNS', value: 'A96082' },
    ],
    properties: [
      { id: 'density', value: '2.70', unit: 'g/cm³', basis: 'typical' },
      { id: 'tensile', value: '310', unit: 'MPa', basis: 'min., EN 755-2, T6 extruded bar (most sizes)' },
      { id: 'yield', value: '260', unit: 'MPa', basis: 'min., EN 755-2, T6 extruded bar (most sizes)' },
      { id: 'elongation', value: 'about 10', unit: '%', basis: 'typical, T6' },
      { id: 'modulus', value: '70', unit: 'GPa', basis: 'typical' },
      { id: 'hardness', value: '95', unit: 'HB', basis: 'typical, T6' },
      { id: 'thermal', value: '170', unit: 'W/(m·K)', basis: 'typical, T6, 20 °C' },
      { id: 'maxTemp', value: 'about 150', unit: '°C', basis: 'strength falls with long exposure above this' },
    ],
    processingLabel: 'Machinability',
    rating: 'Good',
    processingNotes: [
      'In T6 it machines much like 6061. Chips are longer than in free-machining alloys such as 6026, so chip breaking matters on lathes.',
      'Sharp, polished carbide tools and plenty of coolant give the best surface; the soft O temper is gummy and not used for machined parts.',
      'Widely stocked as round, square and flat bar in Europe, which helps material cost and availability.',
    ],
    tolerances: `${ISO2768} In general machining practice, toleranced features in 6082 are commonly held to ±0.05 mm, and selected features to ±0.01 to ±0.02 mm at extra cost.`,
    finishes: [
      { name: 'As machined', note: 'Visible tool marks; edges deburred.' },
      { name: 'Bead blasted', note: 'Even matte surface; usual before cosmetic anodizing.' },
      { name: 'Anodized (Type II)', note: 'Good results. The surface layer of extrusions can show streaks after decorative anodizing, so machine the visible faces.' },
      { name: 'Hard anodized (Type III)', note: 'Wear-resistant layer for sliding parts.' },
      { name: 'Powder coating', note: 'For frames and structural parts.' },
    ],
    price: 'Low',
    priceNote: 'Similar to 6061; in European bar sizes often the lowest-cost structural aluminium.',
    processes: ['cnc-machining', 'sheet-metal', 'surface-finishes'],
    corrosion: 'Good',
    applications: [
      { name: 'Frames and machine parts', text: 'Structural members, base plates and guards that need moderate strength at low weight.' },
      { name: 'Jigs, fixtures and tooling plates', text: 'Machined plates with bores and threads for assembly and inspection fixtures.' },
      { name: 'Transport and marine fittings', text: 'Brackets and fittings where good corrosion resistance and weldability count.' },
    ],
    designNotes: [
      'Welding (MIG or TIG) works well, but the heat-affected zone loses a large part of the T6 strength. Size welded joints for the reduced strength.',
      'Use generous bend radii for T6 sheet and plate; tight bends crack on the outside.',
      'For deep pockets or long thin parts, ask for T651 material to keep distortion after machining small.',
    ],
    faq: [
      { q: 'Is 6082 the same as 6061?', a: 'No, but they are close. 6082 has more silicon and manganese, which gives a finer grain and slightly higher strength in thicker sections. 6061 contains a little copper and is more common in North America. In most machined parts they are interchangeable.' },
      { q: 'What is the difference between 6082-T6 and 6082-T651?', a: 'T651 is T6 material that was stretched after solution treatment to relieve internal stress. It distorts less when large amounts of material are removed, which matters for thin plates and deep pockets.' },
      { q: 'Can 6082 be welded?', a: 'Yes, with MIG or TIG and a 4043 or 5356 filler wire, the usual choices for 6xxx alloys. Expect the heat-affected zone to lose much of the T6 strength unless the part is heat-treated again.' },
    ],
  },
  {
    slug: 'aluminium-7075',
    family: 'aluminium',
    name: 'Aluminium 7075-T6',
    shortName: '7075',
    condition: 'T6 (solution heat-treated and artificially aged); T651 plate; T73 for stress-corrosion resistance',
    title: 'Aluminium 7075-T6: properties and machining | Microns Hub',
    description: 'EN AW-7075-T6 high-strength aluminium: strength, density, hardness and thermal data, machining and anodizing notes, welding limits and typical tolerances.',
    lead: 'A high-strength aluminium alloy with almost twice the yield strength of 6061-T6. Machines very well but cannot be fusion-welded and needs protection against corrosion.',
    designations: [
      { system: 'EN (numeric)', value: 'EN AW-7075 (EN 573-3)' },
      { system: 'EN (chemical)', value: 'EN AW-AlZn5.5MgCu' },
      { system: 'Werkstoff number', value: '3.4365' },
      { system: 'ASTM', value: 'B209 (plate), B211 (bar), B221 (extrusions)' },
      { system: 'UNS', value: 'A97075' },
    ],
    properties: [
      { id: 'density', value: '2.81', unit: 'g/cm³', basis: 'typical' },
      { id: 'tensile', value: '572', unit: 'MPa', basis: 'typical, T6' },
      { id: 'yield', value: '503', unit: 'MPa', basis: 'typical, T6' },
      { id: 'elongation', value: '11', unit: '%', basis: 'typical, T6' },
      { id: 'modulus', value: '71.7', unit: 'GPa', basis: 'typical' },
      { id: 'hardness', value: '150', unit: 'HB', basis: 'typical, T6' },
      { id: 'thermal', value: '130', unit: 'W/(m·K)', basis: 'typical, T6, 20 °C' },
      { id: 'maxTemp', value: 'about 120', unit: '°C', basis: 'strength falls with long exposure above this' },
    ],
    processingLabel: 'Machinability',
    rating: 'Good',
    processingNotes: [
      'Harder than the 6xxx alloys, so it forms short chips and gives fine surface finishes. Tool wear is slightly higher.',
      'Thick T6 plate carries high residual stress. T651 or T7351 plate is the better stock for parts with deep pockets.',
      'Popular for thin-walled, highly loaded parts because the high strength allows thinner sections.',
    ],
    tolerances: `${ISO2768} In general machining practice, toleranced features in 7075 are commonly held to ±0.05 mm, and selected features to ±0.01 to ±0.02 mm at extra cost.`,
    finishes: [
      { name: 'As machined', note: 'Fine surface finish straight from the machine.' },
      { name: 'Anodized (Type II)', note: 'Good protection; clear anodizing can look slightly darker or yellower than on 6061.' },
      { name: 'Hard anodized (Type III)', note: 'Common for wear surfaces; it reduces fatigue strength somewhat.' },
      { name: 'Chemical conversion coating', note: 'Corrosion protection that keeps electrical contact.' },
    ],
    price: 'Medium',
    priceNote: 'The material costs noticeably more than 6061; machining time is similar.',
    processes: ['cnc-machining', 'surface-finishes'],
    corrosion: 'Fair',
    applications: [
      { name: 'Highly loaded brackets and fittings', text: 'Aerospace-style structural parts where strength per weight is the main requirement.' },
      { name: 'Moulds and tooling plates', text: 'Aluminium tooling for prototype and low-volume moulds and forming tools.' },
      { name: 'Sports, drone and robotics parts', text: 'Thin, stiff and strong parts such as frames, arms and clamps.' },
    ],
    designNotes: [
      '7075 is not suitable for fusion welding (it hot-cracks). Use bolted or bonded joints.',
      'In the T6 temper it is sensitive to stress corrosion cracking across the grain. For parts under permanent tensile stress in humid or salty air, consider T73 or T7351.',
      'Always protect it with anodizing or a coating, and isolate it from steel and copper to avoid galvanic corrosion.',
    ],
    faq: [
      { q: 'Can 7075 be welded?', a: 'Not with conventional fusion welding: it cracks during solidification and the weld area loses its strength. Design 7075 parts for bolts, rivets or adhesive bonding instead.' },
      { q: 'Should I choose 7075-T6 or 7075-T73?', a: 'T73 is over-aged: about 10 to 15 % lower strength than T6 but much better resistance to stress corrosion cracking. Choose T73 or T7351 for parts under sustained load in corrosive environments.' },
      { q: 'Why choose 7075 over 6061?', a: 'When the part must be thinner or lighter for the same load. 7075-T6 has roughly 1.8 times the yield strength of 6061-T6. If strength is not the limit, 6061 is cheaper, easier to anodize evenly and weldable.' },
    ],
  },
  // ─── Stainless steel ──────────────────────────────────────────────────────
  {
    slug: 'stainless-steel-304',
    family: 'stainless-steel',
    name: 'Stainless steel 1.4301 (304)',
    shortName: '1.4301 (304)',
    condition: 'Solution annealed (+AT)',
    title: 'Stainless steel 1.4301 (304): properties | Microns Hub',
    description: 'Stainless steel 1.4301 / AISI 304: EN 10088 strength values, density and thermal data, machining and finishing notes, when to choose 316L instead.',
    lead: 'The standard austenitic stainless steel: good corrosion resistance in normal atmospheres, easy to form and weld, and suitable for food contact. Tougher to machine than carbon steel.',
    designations: [
      { system: 'EN (numeric)', value: '1.4301 (EN 10088)' },
      { system: 'EN (chemical)', value: 'X5CrNi18-10' },
      { system: 'AISI', value: '304' },
      { system: 'ASTM', value: 'A276 (bar), A240 (sheet and plate)' },
      { system: 'UNS', value: 'S30400' },
    ],
    properties: [
      { id: 'density', value: '7.9', unit: 'g/cm³', basis: 'EN 10088-1' },
      { id: 'tensile', value: '500–700', unit: 'MPa', basis: 'EN 10088-3, bar, annealed' },
      { id: 'yield', value: '190', unit: 'MPa', basis: 'min., EN 10088-3, bar, annealed' },
      { id: 'elongation', value: '45', unit: '%', basis: 'min., EN 10088-3, bar, annealed' },
      { id: 'modulus', value: '200', unit: 'GPa', basis: 'EN 10088-1, 20 °C' },
      { id: 'hardness', value: '215', unit: 'HB', basis: 'max., EN 10088-3, annealed' },
      { id: 'thermal', value: '15', unit: 'W/(m·K)', basis: 'EN 10088-1, 20 °C' },
      { id: 'maxTemp', value: 'about 870', unit: '°C', basis: 'scaling limit in air, intermittent; load-bearing limits are lower' },
    ],
    processingLabel: 'Machinability',
    rating: 'Fair',
    processingNotes: [
      'Austenitic stainless steel work-hardens: the tool has to cut, not rub. Sharp tools, steady feeds and plenty of coolant avoid a hardened surface layer.',
      'Chips are long and stringy and need chip breakers. When corrosion requirements allow, 1.4305 (303) is the free-machining alternative.',
      'Low thermal conductivity keeps heat at the cutting edge, so cutting speeds are lower than for carbon steel and machining takes longer.',
    ],
    tolerances: `${ISO2768} In general machining practice, toleranced features in austenitic stainless steel are commonly held to ±0.05 mm; tighter tolerances are possible on selected features at extra cost because of work hardening and slower cutting.`,
    finishes: [
      { name: 'As machined', note: 'Bright, with fine tool marks.' },
      { name: 'Bead blasted', note: 'Uniform satin finish; glass beads keep the surface free of iron.' },
      { name: 'Brushed or polished', note: 'Brushed grain or mirror polish for visible parts.' },
      { name: 'Passivation', note: 'Removes free iron from machining and restores the passive layer (for example to ASTM A967).' },
      { name: 'Electropolishing', note: 'Smooth, clean surface that is easy to keep hygienic.' },
    ],
    price: 'Medium',
    priceNote: 'Higher material cost than aluminium and noticeably longer machining time.',
    processes: ['cnc-machining', 'sheet-metal', 'surface-finishes'],
    corrosion: 'Good',
    applications: [
      { name: 'Food and beverage equipment', text: 'Machined fittings, shafts and sheet metal parts that are cleaned often.' },
      { name: 'Enclosures, covers and panels', text: 'Laser-cut and bent sheet parts that stay presentable without paint.' },
      { name: 'Hardware for buildings and consumer products', text: 'Handles, brackets and fasteners for indoor and normal outdoor use.' },
    ],
    designNotes: [
      'Chlorides (salt, de-icing salt, pool water) cause pitting in 304. For coastal or chloride exposure choose 1.4404 (316L).',
      'For heavy welded sections, the low-carbon 1.4307 (304L) avoids carbide precipitation at the grain boundaries next to the weld.',
      'Stainless threads gall easily. Use an anti-seize compound, or combine different materials or hardnesses for screw and nut.',
    ],
    faq: [
      { q: 'Should I use 304 or 316L?', a: 'Use 304 indoors and in normal outdoor air. Use 316L when the part meets chlorides: sea air, salt water, de-icing salt, swimming pools or many cleaning chemicals. The molybdenum in 316L gives much better resistance to pitting.' },
      { q: 'Is 304 stainless steel magnetic?', a: 'In the annealed condition it is practically non-magnetic. Cold work such as bending, deep drawing or heavy machining can make it slightly magnetic. If a part must stay non-magnetic, say so on the drawing.' },
      { q: 'Can 1.4301 rust?', a: 'It can show brown spots when iron particles from tools or other steel parts stick to the surface, or when chlorides attack it. Passivation after machining removes free iron and restores the protective layer.' },
    ],
  },
  {
    slug: 'stainless-steel-316l',
    family: 'stainless-steel',
    name: 'Stainless steel 1.4404 (316L)',
    shortName: '1.4404 (316L)',
    condition: 'Solution annealed (+AT)',
    title: 'Stainless steel 1.4404 (316L): properties | Microns Hub',
    description: 'Stainless steel 1.4404 / AISI 316L: EN 10088 strength values, density and thermal data, chloride resistance, machining, finishing and welding notes.',
    lead: 'Molybdenum-alloyed, low-carbon austenitic stainless steel. Better resistance to chlorides and many chemicals than 304, and weldable without sensitization. The usual grade for marine, chemical and medical parts.',
    designations: [
      { system: 'EN (numeric)', value: '1.4404 (EN 10088)' },
      { system: 'EN (chemical)', value: 'X2CrNiMo17-12-2' },
      { system: 'AISI', value: '316L' },
      { system: 'ASTM', value: 'A276 (bar), A240 (sheet and plate)' },
      { system: 'UNS', value: 'S31603' },
    ],
    properties: [
      { id: 'density', value: '8.0', unit: 'g/cm³', basis: 'EN 10088-1' },
      { id: 'tensile', value: '500–700', unit: 'MPa', basis: 'EN 10088-3, bar, annealed' },
      { id: 'yield', value: '200', unit: 'MPa', basis: 'min., EN 10088-3, bar, annealed' },
      { id: 'elongation', value: '40', unit: '%', basis: 'min., EN 10088-3, bar, annealed' },
      { id: 'modulus', value: '200', unit: 'GPa', basis: 'EN 10088-1, 20 °C' },
      { id: 'hardness', value: '215', unit: 'HB', basis: 'max., EN 10088-3, annealed' },
      { id: 'thermal', value: '15', unit: 'W/(m·K)', basis: 'EN 10088-1, 20 °C' },
      { id: 'maxTemp', value: 'about 870', unit: '°C', basis: 'scaling limit in air, intermittent; load-bearing limits are lower' },
    ],
    processingLabel: 'Machinability',
    rating: 'Fair',
    processingNotes: [
      'Machines like 304 but is slightly gummier: sharp tools, positive rake, constant feed and good coolant prevent work hardening and built-up edges.',
      'Chips are long and tough; chip breakers and interrupted cycles keep them under control in turning and drilling.',
      'Burrs are tough and need deliberate deburring, especially at cross holes.',
    ],
    tolerances: `${ISO2768} In general machining practice, toleranced features in 316L are commonly held to ±0.05 mm; tighter tolerances on selected features cost extra because of slow cutting and work hardening.`,
    finishes: [
      { name: 'As machined', note: 'Bright, with fine tool marks.' },
      { name: 'Bead blasted', note: 'Uniform satin finish with glass beads.' },
      { name: 'Brushed or polished', note: 'For visible and hygienic surfaces.' },
      { name: 'Passivation', note: 'Removes free iron after machining (for example to ASTM A967).' },
      { name: 'Electropolishing', note: 'The usual finish for pharmaceutical, food and laboratory parts.' },
    ],
    price: 'Medium to high',
    priceNote: 'Molybdenum and nickel make it dearer than 304; machining time is similar or slightly longer.',
    processes: ['cnc-machining', 'sheet-metal', 'surface-finishes'],
    corrosion: 'Excellent',
    applications: [
      { name: 'Marine and coastal hardware', text: 'Fittings, brackets and fasteners exposed to sea air and spray.' },
      { name: 'Chemical and pharmaceutical process parts', text: 'Manifolds, flanges and housings in contact with process media and cleaning agents.' },
      { name: 'Medical and laboratory components', text: 'Instrument parts and fixtures (implants use special implant grades such as ASTM F138).' },
    ],
    designNotes: [
      'Its pitting resistance equivalent (PREN) is about 24, against about 18 to 20 for 304. Full seawater immersion and tight crevices can still cause corrosion; duplex 1.4462 is the next step up.',
      'Carbon is limited to 0.030 %, so welds do not need annealing to avoid intergranular corrosion.',
      'Avoid crevices that trap liquid (tight laps, unsealed threads) on parts that see chlorides.',
    ],
    faq: [
      { q: 'What does the L in 316L mean?', a: 'Low carbon: at most 0.030 %, against 0.07 % for 316 (1.4401). Low carbon prevents chromium carbides forming next to welds, so the material keeps its corrosion resistance after welding.' },
      { q: 'Is 316L suitable for seawater?', a: 'For sea air, spray and occasional wetting, yes. In permanent seawater immersion, especially with crevices or stagnant water, 316L can pit; duplex (1.4462) or super-austenitic grades are the safer choice there.' },
      { q: 'Can 316L parts be electropolished?', a: 'Yes, and it is common for food, pharmaceutical and medical parts. Electropolishing smooths the surface, removes embedded particles and makes the part easier to clean.' },
    ],
  },
  // ─── Carbon and structural steel ─────────────────────────────────────────
  {
    slug: 'structural-steel-s235-s355',
    family: 'steel',
    name: 'Structural steel S235 and S355',
    shortName: 'S235 or S355',
    condition: 'As rolled or normalized (+AR / +N), to EN 10025-2',
    title: 'Structural steel S235 and S355: properties | Microns Hub',
    description: 'Structural steel S235 and S355 to EN 10025-2: yield and tensile strength, impact grades JR to J2, weldability, coating options and design notes for parts.',
    lead: 'Non-alloy structural steels for frames, plates and weldments. Low cost, high stiffness and easy to weld, laser-cut and bend. S355 has about 50 % more yield strength than S235. Both need a coating against rust.',
    designations: [
      { system: 'EN 10025-2', value: 'S235JR (1.0038), S355J2 (1.0577)' },
      { system: 'Closest ASTM', value: 'A36 (close to S235), A572 Grade 50 (close to S355)' },
      { system: 'Impact grades', value: 'JR, J0, J2 (and K2 for S355)' },
    ],
    properties: [
      { id: 'density', value: '7.85', unit: 'g/cm³', basis: 'EN 1993-1-1' },
      { id: 'tensile', value: '360–510 (S235); 470–630 (S355)', unit: 'MPa', basis: 'EN 10025-2, thickness 3 to 100 mm' },
      { id: 'yield', value: '235 (S235); 355 (S355)', unit: 'MPa', basis: 'min. upper yield strength, EN 10025-2, thickness up to 16 mm' },
      { id: 'elongation', value: '26 (S235); 22 (S355)', unit: '%', basis: 'min., EN 10025-2, longitudinal, thickness 3 to 40 mm' },
      { id: 'modulus', value: '210', unit: 'GPa', basis: 'EN 1993-1-1' },
      { id: 'hardness', value: 'about 120 (S235); about 160 (S355)', unit: 'HB', basis: 'typical; not specified by EN 10025-2' },
      { id: 'thermal', value: 'about 50', unit: 'W/(m·K)', basis: 'typical, 20 °C' },
      { id: 'maxTemp', value: 'about 400', unit: '°C', basis: 'yield strength retained up to about 400 °C (EN 1993-1-2); stiffness falls from 100 °C' },
    ],
    processingLabel: 'Machinability',
    rating: 'Good',
    processingNotes: [
      'Laser cuts cleanly and bends well, which makes these grades the standard for sheet and plate parts. Mill scale on hot-rolled plate is removed where surfaces must be clean.',
      'Machines well; S235 is softer and can smear at low cutting speeds, S355 gives a better surface finish.',
      'Weldable with all common processes; thick S355 sections may need preheating, depending on the carbon equivalent.',
    ],
    tolerances: `${ISO2768} For laser-cut and bent parts, EN ISO 9013 (thermal cutting) and ISO 2768 are the usual references. Machined features in these steels are commonly held to ±0.05 mm in general practice.`,
    finishes: [
      { name: 'Powder coating', note: 'The usual finish for frames, guards and enclosures.' },
      { name: 'Zinc plating (electro-galvanizing)', note: 'Thin zinc layer for small parts and fasteners.' },
      { name: 'Hot-dip galvanizing', note: 'Thick zinc coating to EN ISO 1461 for outdoor structures.' },
      { name: 'Wet paint', note: 'Primer and top coat for large weldments.' },
    ],
    price: 'Low',
    priceNote: 'The lowest material cost of the metals here; laser cutting and bending are fast.',
    processes: ['sheet-metal', 'cnc-machining', 'surface-finishes'],
    corrosion: 'Poor',
    applications: [
      { name: 'Frames, base plates and weldments', text: 'Machine frames and stands welded from plate, tube and sections.' },
      { name: 'Brackets and machine guards', text: 'Laser-cut and bent sheet parts, powder coated.' },
      { name: 'Mounting plates and spacers', text: 'Flat parts with holes and threads where stiffness counts more than weight.' },
    ],
    designNotes: [
      'The impact grade states the Charpy test temperature for 27 J: JR at +20 °C, J0 at 0 °C, J2 at −20 °C. Choose J2 for parts used outdoors in cold climates.',
      'Hot-dip galvanizing needs vent and drain holes in closed sections and can distort thin sheet; zinc plating or powder coating suits thin parts better.',
      'For high-temperature service, pressure-vessel steels to EN 10028 have specified elevated-temperature properties.',
    ],
    faq: [
      { q: 'Should I choose S235 or S355?', a: 'S355 has about 50 % higher yield strength for a small extra cost, so it allows thinner plate or smaller sections in loaded parts. For non-structural brackets and covers, S235 is enough and slightly easier to form.' },
      { q: 'What do JR, J0 and J2 mean?', a: 'They are impact toughness grades in EN 10025-2: the steel absorbs at least 27 J in a Charpy V-notch test at +20 °C (JR), 0 °C (J0) or −20 °C (J2). Lower test temperatures mean better toughness in cold conditions.' },
      { q: 'Does structural steel need a coating?', a: 'Yes. Without protection it rusts quickly outdoors and slowly indoors. Powder coating, zinc plating, hot-dip galvanizing or paint are the usual options, chosen by environment and part size.' },
    ],
  },
  {
    slug: 'steel-c45',
    family: 'steel',
    name: 'Carbon steel C45 (1.0503)',
    shortName: 'C45',
    condition: 'Normalized (+N) or quenched and tempered (+QT)',
    title: 'Carbon steel C45 (1.0503): properties | Microns Hub',
    description: 'C45 / 1.0503 medium-carbon steel: strength in normalized and quenched and tempered condition, hardening, machining and design notes for shafts and parts.',
    lead: 'A medium-carbon engineering steel for shafts, pins and machine parts. Stronger than structural steel, surface-hardenable by induction or flame, and easy to machine in the normalized condition.',
    designations: [
      { system: 'EN (numeric)', value: '1.0503 (EN ISO 683-1, formerly EN 10083-2)' },
      { system: 'EN (chemical)', value: 'C45; C45E (1.1191) with controlled sulphur' },
      { system: 'AISI / SAE', value: '1045 (close equivalent)' },
      { system: 'UNS', value: 'G10450 (close equivalent)' },
    ],
    properties: [
      { id: 'density', value: '7.85', unit: 'g/cm³', basis: 'typical' },
      { id: 'tensile', value: '620 (+N); 700–850 (+QT)', unit: 'MPa', basis: 'min. for +N, range for +QT; EN 10083-2, diameter up to 16 mm' },
      { id: 'yield', value: '340 (+N); 490 (+QT)', unit: 'MPa', basis: 'min., EN 10083-2, diameter up to 16 mm' },
      { id: 'elongation', value: '14', unit: '%', basis: 'min., EN 10083-2, +N and +QT, diameter up to 16 mm' },
      { id: 'modulus', value: '210', unit: 'GPa', basis: 'typical' },
      { id: 'hardness', value: 'about 170–210', unit: 'HB', basis: 'typical, +N' },
      { id: 'thermal', value: 'about 45–50', unit: 'W/(m·K)', basis: 'typical, 20 °C' },
      { id: 'maxTemp', value: 'about 400', unit: '°C', basis: 'general carbon steel behaviour; strength falls above, and +QT properties change above the tempering temperature' },
    ],
    processingLabel: 'Machinability',
    rating: 'Good',
    processingNotes: [
      'Machines well in the normalized condition. Quenched and tempered bar is harder and slower to cut but avoids heat treatment after machining.',
      'For hardened shafts and pins the usual sequence is rough machining, induction or flame hardening, then grinding of the functional diameters.',
      'Bright-drawn bar (+C) gives tight stock tolerances and a good surface for small turned parts.',
    ],
    tolerances: `${ISO2768} In general machining practice, turned diameters in C45 are commonly held to ±0.02 to ±0.05 mm; ISO fits such as h6 or k6 on bearing seats are normally ground after hardening.`,
    finishes: [
      { name: 'Black oxide', note: 'Thin black layer with light corrosion protection when oiled.' },
      { name: 'Zinc plating', note: 'Corrosion protection for small parts; watch for hydrogen embrittlement on hardened parts.' },
      { name: 'Induction or flame hardening', note: 'A hard, wear-resistant surface layer on a tough core.' },
      { name: 'Nitrocarburizing', note: 'Thin hard layer that improves wear and corrosion resistance.' },
      { name: 'Powder coating or paint', note: 'For non-functional surfaces of machine parts.' },
    ],
    price: 'Low',
    priceNote: 'Low material cost; machining is fast in the normalized condition.',
    processes: ['cnc-machining', 'surface-finishes'],
    corrosion: 'Poor',
    applications: [
      { name: 'Shafts, axles and pins', text: 'Turned and ground parts, often with induction-hardened bearing or wear surfaces.' },
      { name: 'Gears and sprockets', text: 'Moderately loaded gears and chain wheels, surface hardened.' },
      { name: 'Machine and fixture parts', text: 'Clamps, locating pins, bushings and levers.' },
    ],
    designNotes: [
      'With 0.42 to 0.50 % carbon it is only conditionally weldable: preheating and controlled cooling are needed to avoid cracks.',
      'Through-hardening is limited to small sections. For larger diameters or higher strength, 42CrMo4 (1.7225) hardens deeper.',
      'Unprotected C45 rusts; specify a finish or an oil film for storage.',
    ],
    faq: [
      { q: 'C45 or 42CrMo4: which should I use?', a: 'C45 is cheaper and fine for moderately loaded parts and surface-hardened shafts. 42CrMo4 (1.7225) is a chromium-molybdenum steel that reaches higher strength and hardens through larger sections, so it suits heavily loaded shafts and gears.' },
      { q: 'Can C45 be hardened?', a: 'Yes. Induction or flame hardening gives a hard surface, typically about 55 HRC, on a tough core. Through-hardening by quenching and tempering is effective only in small diameters because C45 has low hardenability.' },
      { q: 'Is C45 the same as AISI 1045?', a: 'They are close equivalents with nearly the same carbon and manganese content, and they are often used interchangeably. Mechanical requirements differ between the standards, so state the standard on the drawing.' },
    ],
  },
  // ─── Titanium ─────────────────────────────────────────────────────────────
  {
    slug: 'titanium-grade-5',
    family: 'titanium',
    name: 'Titanium grade 5 (Ti-6Al-4V)',
    shortName: 'titanium grade 5',
    condition: 'Annealed',
    title: 'Titanium grade 5 (Ti-6Al-4V): properties | Microns Hub',
    description: 'Titanium grade 5 / Ti-6Al-4V / 3.7165: ASTM B348 strength, density and thermal data, why it is hard to machine, finishes, design notes and grade choice.',
    lead: 'The most widely used titanium alloy: high strength at little more than half the density of steel, excellent corrosion resistance and good biocompatibility. Expensive as material and slow to machine.',
    designations: [
      { system: 'ASTM', value: 'B348 Grade 5 (bar), B265 Grade 5 (sheet and plate)' },
      { system: 'UNS', value: 'R56400' },
      { system: 'Werkstoff number', value: '3.7165 (TiAl6V4)' },
      { system: 'Related', value: 'Grade 23 (Ti-6Al-4V ELI, ASTM F136) for implants' },
    ],
    properties: [
      { id: 'density', value: '4.43', unit: 'g/cm³', basis: 'typical' },
      { id: 'tensile', value: '895', unit: 'MPa', basis: 'min., ASTM B348, annealed' },
      { id: 'yield', value: '828', unit: 'MPa', basis: 'min., ASTM B348, annealed' },
      { id: 'elongation', value: '10', unit: '%', basis: 'min., ASTM B348, annealed' },
      { id: 'modulus', value: '114', unit: 'GPa', basis: 'typical' },
      { id: 'hardness', value: 'about 36', unit: 'HRC', basis: 'typical, annealed' },
      { id: 'thermal', value: '6.7', unit: 'W/(m·K)', basis: 'typical, 20 °C' },
      { id: 'maxTemp', value: 'about 400', unit: '°C', basis: 'typical upper limit for load-bearing use' },
    ],
    processingLabel: 'Machinability',
    rating: 'Difficult',
    processingNotes: [
      'Very low thermal conductivity keeps the heat at the cutting edge, so cutting speeds are low and tools wear quickly.',
      'The low modulus lets thin walls spring away from the tool and chatter; rigid fixturing and sharp tools are essential.',
      'Fine titanium chips and dust can ignite. Machining uses coolant and good housekeeping.',
    ],
    tolerances: `${ISO2768} Toleranced features in titanium are commonly held to ±0.05 mm in general machining practice; tighter tolerances are possible but add significant cost because of slow cutting.`,
    finishes: [
      { name: 'As machined', note: 'Fine, slightly grey surface.' },
      { name: 'Bead blasted', note: 'Uniform matte finish.' },
      { name: 'Titanium anodizing', note: 'Colour from oxide thickness without dyes (AMS 2488 Type III), or an anti-galling layer (Type II).' },
      { name: 'Polishing', note: 'For visible and sealing surfaces.' },
    ],
    price: 'High',
    priceNote: 'Material cost many times that of aluminium, and machining time several times longer.',
    processes: ['cnc-machining'],
    corrosion: 'Excellent',
    applications: [
      { name: 'Aerospace brackets and fasteners', text: 'Highly loaded, light parts that also see heat or corrosive media.' },
      { name: 'Medical and dental instruments', text: 'Instruments and device parts; implants use the ELI grade and a documented supply chain.' },
      { name: 'Motorsport and high-end bicycle parts', text: 'Light, strong and fatigue-resistant parts such as uprights, links and fasteners.' },
    ],
    designNotes: [
      'Its stiffness is only about half that of steel. Check deflection, not only strength, when replacing a steel part.',
      'Titanium threads gall. Use anti-seize compounds, anodized threads or dissimilar mating materials.',
      'State on the drawing if you need an EN 10204 3.1 inspection certificate for the material.',
    ],
    faq: [
      { q: 'Grade 5 or grade 2 titanium?', a: 'Grade 2 is commercially pure titanium: easier to machine and form, with even better corrosion resistance, but much lower strength (about 345 MPa minimum tensile against 895 MPa for grade 5). Choose grade 2 for corrosion parts with low loads and grade 5 for loaded parts.' },
      { q: 'Why is machining titanium expensive?', a: 'Cutting speeds are a fraction of those for aluminium because heat stays at the tool, tools wear faster, and thin features need careful fixturing. On top of that the material itself costs many times more than aluminium.' },
      { q: 'Is grade 5 titanium biocompatible?', a: 'Ti-6Al-4V is widely used in medical devices. For implants the extra-low-interstitial variant (grade 23, ASTM F136) and a documented, certified supply chain are normally required.' },
    ],
  },
  // ─── Copper and brass ─────────────────────────────────────────────────────
  {
    slug: 'brass-cuzn39pb3',
    family: 'copper-alloys',
    name: 'Brass CuZn39Pb3 (CW614N)',
    shortName: 'brass CW614N',
    condition: 'Rod to EN 12164, typically R430 to R500',
    title: 'Brass CuZn39Pb3 (CW614N): properties | Microns Hub',
    description: 'Free-machining brass CuZn39Pb3 / CW614N: strength, density and conductivity, why it machines so fast, lead content, RoHS and drinking-water notes.',
    lead: 'The standard free-machining brass. The lead content breaks chips into small pieces, so it is one of the fastest and most precise metals to turn and mill. Lead restricts its use in drinking-water parts.',
    designations: [
      { system: 'EN (numeric)', value: 'CW614N (EN 12164 rod, EN 12168 hollow rod)' },
      { system: 'EN (chemical)', value: 'CuZn39Pb3' },
      { system: 'Werkstoff number', value: '2.0401' },
      { system: 'UNS', value: 'C38500 (closest equivalent)' },
    ],
    properties: [
      { id: 'density', value: '8.4', unit: 'g/cm³', basis: 'typical' },
      { id: 'tensile', value: '430', unit: 'MPa', basis: 'min., condition R430, EN 12164' },
      { id: 'yield', value: 'about 250', unit: 'MPa', basis: 'typical, R430' },
      { id: 'elongation', value: 'about 15', unit: '%', basis: 'typical, R430' },
      { id: 'modulus', value: 'about 97', unit: 'GPa', basis: 'typical' },
      { id: 'hardness', value: 'about 120', unit: 'HB', basis: 'typical, R430' },
      { id: 'thermal', value: 'about 120', unit: 'W/(m·K)', basis: 'typical, 20 °C' },
      { id: 'maxTemp', value: 'about 200', unit: '°C', basis: 'practical limit for loaded parts' },
    ],
    processingLabel: 'Machinability',
    rating: 'Excellent',
    processingNotes: [
      'One of the easiest metals to machine: lead (2.5 to 3.5 %) breaks chips into small pieces, so cycle times are short and tool life is long.',
      'Small diameters, fine threads and sharp edges come out cleanly, which is why it is used for precision turned parts.',
      'Brass is soft; parts must be clamped gently and protected from dents after machining.',
    ],
    tolerances: `${ISO2768} In general machining practice, turned brass parts are commonly held to ±0.02 to ±0.05 mm, and tighter on selected diameters, because the material cuts so cleanly.`,
    finishes: [
      { name: 'As machined', note: 'Bright surface; tarnishes over time.' },
      { name: 'Polishing', note: 'High gloss for decorative parts.' },
      { name: 'Nickel or chrome plating', note: 'Hard, tarnish-free surface for visible and sanitary parts.' },
      { name: 'Clear lacquer', note: 'Keeps the bright colour indoors.' },
    ],
    price: 'Medium',
    priceNote: 'Higher material cost than aluminium; short cycle times often offset it for turned parts.',
    processes: ['cnc-machining', 'surface-finishes'],
    corrosion: 'Good',
    applications: [
      { name: 'Fittings and connectors', text: 'Pneumatic and hydraulic fittings, threaded adapters and couplings.' },
      { name: 'Valve and instrument parts', text: 'Small, precise turned parts with fine threads and bores.' },
      { name: 'Electrical and decorative hardware', text: 'Terminals, contacts, knobs and nameplates.' },
    ],
    designNotes: [
      'Leaded brass is not the right choice for drinking-water parts; low-lead or lead-free brasses such as CW724R are used there.',
      'Water with high chloride content can cause dezincification. Dezincification-resistant brass (for example CW602N) is the alternative.',
      'Brass under tensile stress can crack in ammonia-containing atmospheres (season cracking). Stress-relief annealing reduces the risk.',
    ],
    faq: [
      { q: 'Can CW614N be used for drinking-water parts?', a: 'Generally not: its lead content is above the limits that apply to materials in contact with drinking water in the EU and many other markets. Low-lead or lead-free brasses such as CW724R are the usual alternatives. Check the rules for your market.' },
      { q: 'Is CW614N RoHS compliant?', a: 'It relies on RoHS exemption 6(c), which allows up to 4 % lead by weight in copper alloys. Check that the exemption still applies to your product category and dates.' },
      { q: 'What is the difference between CW614N and C36000?', a: 'C36000 (free-cutting brass) corresponds to CuZn36Pb3 (CW603N). CW614N is closer to C38500. Both are free-machining leaded brasses and are interchangeable for many turned parts.' },
    ],
  },
  {
    slug: 'copper-cu-etp',
    family: 'copper-alloys',
    name: 'Copper Cu-ETP (CW004A)',
    shortName: 'copper Cu-ETP',
    condition: 'Annealed (soft) to half-hard; rod to EN 13601, sheet to EN 1652',
    title: 'Copper Cu-ETP (CW004A): properties, machining | Microns Hub',
    description: 'Cu-ETP / CW004A electrolytic tough pitch copper: electrical and thermal conductivity, strength by temper, machining, plating and hydrogen embrittlement.',
    lead: 'Electrolytic tough pitch copper: the standard high-conductivity copper for busbars, contacts and heat sinks. About 100 % IACS electrical conductivity, but soft and harder to machine cleanly than brass.',
    designations: [
      { system: 'EN (numeric)', value: 'CW004A (EN 13601 rod and bar, EN 1652 sheet)' },
      { system: 'EN (chemical)', value: 'Cu-ETP' },
      { system: 'Werkstoff number', value: '2.0065' },
      { system: 'UNS', value: 'C11000' },
    ],
    properties: [
      { id: 'density', value: '8.93', unit: 'g/cm³', basis: 'typical' },
      { id: 'tensile', value: 'about 220 (annealed) to 290 (half-hard)', unit: 'MPa', basis: 'typical, depends on temper' },
      { id: 'yield', value: 'about 70 (annealed) to 250 (half-hard)', unit: 'MPa', basis: 'typical, depends on temper' },
      { id: 'elongation', value: 'about 45 (annealed); 15 (half-hard)', unit: '%', basis: 'typical' },
      { id: 'modulus', value: 'about 120', unit: 'GPa', basis: 'typical' },
      { id: 'hardness', value: 'about 50 (annealed); 90 (half-hard)', unit: 'HV', basis: 'typical' },
      { id: 'thermal', value: 'about 390', unit: 'W/(m·K)', basis: 'typical, 20 °C' },
      { id: 'electrical', value: 'about 58', unit: 'MS/m', basis: 'typical, annealed (about 100 % IACS)' },
      { id: 'maxTemp', value: 'about 200', unit: '°C', basis: 'cold-worked tempers soften above this' },
    ],
    processingLabel: 'Machinability',
    rating: 'Fair',
    processingNotes: [
      'Soft and ductile: it smears, forms long chips and builds up on the tool. Sharp tools with a large positive rake and high cutting speeds give the best results.',
      'Burrs form easily; specify edge breaks on the drawing where they matter.',
      'For many small turned parts, tellurium copper CuTeP (CW118C) machines far better with only a small loss of conductivity.',
    ],
    tolerances: `${ISO2768} In general machining practice, toleranced features in pure copper are commonly held to ±0.05 mm; very tight tolerances are harder than in brass because the material deforms under clamping and cutting forces.`,
    finishes: [
      { name: 'As machined', note: 'Bright; oxidizes and darkens over time.' },
      { name: 'Tin plating', note: 'Solderable, stable contact surface for busbars and connectors.' },
      { name: 'Silver plating', note: 'Low contact resistance for high-current contacts.' },
      { name: 'Nickel plating', note: 'Hard, corrosion-resistant surface.' },
    ],
    price: 'Medium to high',
    priceNote: 'Copper is dearer than brass and aluminium, and machining is slower than for brass.',
    processes: ['cnc-machining', 'sheet-metal'],
    corrosion: 'Good',
    applications: [
      { name: 'Busbars and electrical connectors', text: 'Cut, bent and machined current-carrying parts.' },
      { name: 'Heat sinks and heat spreaders', text: 'Parts where thermal conductivity matters more than weight.' },
      { name: 'Grounding, RF and shielding parts', text: 'Earthing blocks, RF components and shielding parts.' },
    ],
    designNotes: [
      'Cu-ETP contains a little oxygen and becomes brittle when heated in hydrogen-containing atmospheres. For brazed or welded parts, oxygen-free Cu-OF (CW008A) or deoxidized Cu-DHP (CW024A) are used.',
      'Soft tempers bend easily but dent and scratch; half-hard material keeps its shape better on machined parts.',
      'Aluminium is a lighter, cheaper conductor (about 60 % of copper\'s conductivity) when space is not limited.',
    ],
    faq: [
      { q: 'Cu-ETP or Cu-OF?', a: 'Both conduct electricity equally well. Cu-OF (oxygen-free) is needed when the part is brazed, welded or annealed in a hydrogen-containing atmosphere, or used in vacuum. For ordinary busbars and machined parts Cu-ETP is the standard, lower-cost choice.' },
      { q: 'Why is copper harder to machine than brass?', a: 'Pure copper is soft and ductile, so it smears and forms long chips instead of breaking cleanly. Brass contains zinc and usually lead, which make chips short and surfaces clean.' },
      { q: 'Can copper parts be plated?', a: 'Yes. Tin and silver plating are common on electrical contacts and busbars; nickel gives a hard, corrosion-resistant surface.' },
    ],
  },
  // ─── Plastics ─────────────────────────────────────────────────────────────
  {
    slug: 'pom-acetal',
    family: 'plastics',
    name: 'POM (acetal)',
    shortName: 'POM',
    condition: 'Unfilled copolymer (POM-C) unless stated; homopolymer POM-H is the alternative',
    title: 'POM (acetal) for machined parts: properties | Microns Hub',
    description: 'POM acetal (POM-C and POM-H): strength, density, temperature limits and friction, machining and tolerance notes, food-contact grades, gears and bushings.',
    lead: 'A stiff, low-friction engineering plastic that machines like a metal and keeps its dimensions well. The usual choice for gears, bushings, guides and precise plastic parts.',
    designations: [
      { system: 'ISO 1043-1', value: 'POM' },
      { system: 'Types', value: 'POM-C (copolymer), POM-H (homopolymer)' },
      { system: 'Common names', value: 'Acetal, polyoxymethylene; Delrin is a trade name of a homopolymer' },
    ],
    properties: [
      { id: 'density', value: '1.41', unit: 'g/cm³', basis: 'typical, POM-C (ISO 1183)' },
      { id: 'tensile', value: 'about 65', unit: 'MPa', basis: 'typical, POM-C, stress at yield (ISO 527)' },
      { id: 'elongation', value: 'about 30', unit: '%', basis: 'typical, POM-C (ISO 527)' },
      { id: 'modulus', value: 'about 2.8', unit: 'GPa', basis: 'typical, POM-C, tensile modulus (ISO 527)' },
      { id: 'hardness', value: 'about 80', unit: 'Shore D', basis: 'typical' },
      { id: 'thermal', value: 'about 0.31', unit: 'W/(m·K)', basis: 'typical' },
      { id: 'maxTemp', value: 'about 100', unit: '°C', basis: 'continuous use, POM-C; short-term about 140 °C' },
    ],
    processingLabel: 'Machinability',
    rating: 'Excellent',
    processingNotes: [
      'Machines cleanly with sharp tools, usually without coolant, and gives a smooth surface straight from the machine.',
      'Low moisture uptake keeps machined dimensions stable, unlike nylon.',
      'Thermal expansion is about ten times that of steel: a 100 mm part grows about 0.1 mm for a 10 °C rise. Tight tolerances are measured at room temperature.',
    ],
    tolerances: `${ISO2768} In general practice, machined POM parts are commonly held to ±0.05 to ±0.1 mm; tighter values are possible on small features but are affected by temperature and internal stress.`,
    finishes: [
      { name: 'As machined', note: 'Smooth, slightly glossy surface; the usual finish.' },
      { name: 'Bead blasted', note: 'Matte appearance for visible parts.' },
      { name: 'Laser marking', note: 'Part numbers and logos without ink.' },
      { name: 'Painting and bonding', note: 'Poor adhesion without special surface treatment; avoid where possible.' },
    ],
    price: 'Low',
    priceNote: 'Among the cheapest engineering plastics, and fast to machine.',
    processes: ['cnc-machining', 'injection-molding'],
    corrosion: 'Excellent',
    applications: [
      { name: 'Gears, cams and bushings', text: 'Low friction and good wear resistance without lubrication.' },
      { name: 'Snap-fits and clips', text: 'Moulded parts that need stiffness and spring-back.' },
      { name: 'Food and conveyor parts', text: 'Guides, star wheels and wear strips; food-contact grades are available.' },
    ],
    designNotes: [
      'Thick extruded rod and plate can have porosity along the centre line. Keep sealing faces away from the centre of thick stock or ask for a porosity-free grade.',
      'POM is attacked by strong acids and degrades in sunlight unless UV-stabilized.',
      'Keep wall thickness even and add radii to inside corners to reduce stress and warping.',
    ],
    faq: [
      { q: 'POM-C or POM-H?', a: 'POM-H (homopolymer) is slightly stiffer, stronger and harder. POM-C (copolymer) has better resistance to hot water and alkalis and less centre-line porosity in thick stock. For most machined parts POM-C is the default.' },
      { q: 'Is POM food safe?', a: 'Food-contact grades that comply with EU Regulation 10/2011 and FDA rules are available. If the part touches food, state it on the drawing so a compliant grade with documentation is used.' },
      { q: 'Can POM parts be glued or painted?', a: 'Only with difficulty: its surface energy is low, so adhesives and paints hold poorly without special pretreatment. Design snap-fits, screws or press-fits instead.' },
    ],
  },
  {
    slug: 'peek',
    family: 'plastics',
    name: 'PEEK',
    shortName: 'PEEK',
    condition: 'Unfilled, extruded stock, unless stated; glass- and carbon-filled grades are the alternatives',
    title: 'PEEK for machined parts: properties and notes | Microns Hub',
    description: 'PEEK high-performance plastic: strength, temperature limit, chemical resistance, density, machining and annealing notes, filled grades and sterilization.',
    lead: 'A high-performance thermoplastic that keeps its strength up to about 250 °C, resists almost all chemicals and can be sterilized. Expensive, so used where cheaper plastics fail.',
    designations: [
      { system: 'ISO 1043-1', value: 'PEEK (polyether ether ketone)' },
      { system: 'Grades', value: 'Unfilled; 30 % glass-filled (GF30); 30 % carbon-filled (CF30); bearing grades' },
    ],
    properties: [
      { id: 'density', value: '1.30', unit: 'g/cm³', basis: 'typical, unfilled (ISO 1183)' },
      { id: 'tensile', value: 'about 100', unit: 'MPa', basis: 'typical, unfilled, stress at yield (ISO 527)' },
      { id: 'elongation', value: 'about 20 or more', unit: '%', basis: 'typical, unfilled (ISO 527)' },
      { id: 'modulus', value: 'about 3.8', unit: 'GPa', basis: 'typical, unfilled, tensile modulus' },
      { id: 'hardness', value: 'about 85', unit: 'Shore D', basis: 'typical' },
      { id: 'thermal', value: 'about 0.25', unit: 'W/(m·K)', basis: 'typical, unfilled' },
      { id: 'maxTemp', value: 'about 250', unit: '°C', basis: 'continuous use, unfilled; glass transition at about 143 °C' },
    ],
    processingLabel: 'Machinability',
    rating: 'Good',
    processingNotes: [
      'Machines well with sharp carbide tools. Heat build-up must be avoided, because it causes internal stress and cracks.',
      'Glass- and carbon-filled grades are abrasive and wear tools quickly.',
      'For tight tolerances, stock is annealed before machining and sometimes between roughing and finishing to relieve stress.',
    ],
    tolerances: `${ISO2768} In general practice, machined PEEK parts are commonly held to ±0.05 mm; tighter values on small features need annealed stock.`,
    finishes: [
      { name: 'As machined', note: 'The usual finish; smooth and slightly matte.' },
      { name: 'Bead blasted', note: 'Uniform matte surface.' },
      { name: 'Annealed', note: 'Heat treatment that relieves machining stress for dimensionally critical parts.' },
    ],
    price: 'High',
    priceNote: 'The material costs many times as much as POM; machining time is similar.',
    processes: ['cnc-machining'],
    corrosion: 'Excellent',
    applications: [
      { name: 'Seals, bearings and wear rings', text: 'Sliding parts at high temperature or in aggressive media.' },
      { name: 'Electrical insulators and connectors', text: 'Insulating parts that must hold their shape when hot.' },
      { name: 'Medical, food and semiconductor parts', text: 'Components that are sterilized or cleaned with harsh chemicals.' },
    ],
    designNotes: [
      'Above the glass transition (about 143 °C) stiffness drops markedly; carbon- or glass-filled grades keep more of it.',
      'Use PEEK only where POM, PA or PET fail on temperature or chemicals: the material cost is much higher.',
      'Specify medical or food-contact grades on the drawing if they are needed; they come with their own documentation.',
    ],
    faq: [
      { q: 'Unfilled, glass-filled or carbon-filled PEEK?', a: 'Unfilled PEEK is the toughest and suits seals and insulators. Glass-filled (GF30) is stiffer and more dimensionally stable. Carbon-filled (CF30) is stiffer still, has lower wear and conducts some heat, but it is not an electrical insulator.' },
      { q: 'Can PEEK be sterilized?', a: 'Yes. PEEK withstands repeated steam autoclaving, gamma radiation and ethylene oxide, which is why it is used for medical device parts.' },
      { q: 'Is PEEK worth the price compared with POM?', a: 'Only when the part needs it: continuous temperatures above about 100 °C, steam, aggressive chemicals or sterilization. Below that, POM gives similar machining quality at a fraction of the material cost.' },
    ],
  },
  {
    slug: 'pa12-nylon',
    family: 'plastics',
    name: 'PA12 (nylon 12) for SLS 3D printing',
    shortName: 'PA12',
    condition: 'Laser-sintered (SLS), unfilled powder; values in the build plane (XY)',
    title: 'PA12 nylon for SLS 3D printing: properties | Microns Hub',
    description: 'PA12 nylon for SLS 3D printing: typical strength, density and temperature data, design rules for walls, holes and powder removal, and finishing options.',
    lead: 'The standard material for selective laser sintering (SLS). Tough, functional plastic parts without support structures, suited to prototypes, complex shapes and small series.',
    designations: [
      { system: 'ISO 1043-1', value: 'PA12 (polyamide 12)' },
      { system: 'Process', value: 'Selective laser sintering (SLS), powder bed fusion of polymers (ISO/ASTM 52900)' },
    ],
    properties: [
      { id: 'density', value: 'about 0.93', unit: 'g/cm³', basis: 'typical, sintered part (solid PA12 about 1.01)' },
      { id: 'tensile', value: 'about 48', unit: 'MPa', basis: 'typical, SLS, XY direction' },
      { id: 'elongation', value: 'about 15', unit: '%', basis: 'typical, SLS, XY direction; lower in Z' },
      { id: 'modulus', value: 'about 1.7', unit: 'GPa', basis: 'typical, SLS, XY direction' },
      { id: 'hardness', value: 'about 75', unit: 'Shore D', basis: 'typical, SLS' },
      { id: 'thermal', value: 'about 0.2', unit: 'W/(m·K)', basis: 'typical, PA12' },
      { id: 'maxTemp', value: 'about 80', unit: '°C', basis: 'typical continuous use under load; melts at about 178 °C' },
    ],
    processingLabel: 'Printability',
    rating: 'Good',
    processingNotes: [
      'The powder bed supports the part during printing, so undercuts, internal channels and interlocking parts need no support structures.',
      'Parts are slightly weaker and less ductile in the build direction (Z) than in the build plane; orient load paths in the plane where possible.',
      'Hollow parts need escape holes, at least about 5 mm in diameter, to remove unsintered powder.',
    ],
    tolerances: 'In general SLS practice, dimensions are held to about ±0.3 mm or ±0.3 % of the dimension, whichever is larger. Large flat areas can warp; ribs and even wall thickness help. Fits and threads that need tighter tolerances are machined or fitted with inserts after printing.',
    finishes: [
      { name: 'As printed', note: 'Slightly grainy, matte white to grey surface.' },
      { name: 'Bead blasted or tumbled', note: 'Smoother, more uniform surface.' },
      { name: 'Dyed black', note: 'Colour throughout the surface layer; hides scratches.' },
      { name: 'Painted or sealed', note: 'Colour matching, or sealing for liquid-tight parts.' },
    ],
    price: 'Medium',
    priceNote: 'Priced by part volume and build height rather than machining time; efficient for small, complex parts.',
    processes: ['3d-printing', 'rapid-prototyping'],
    corrosion: 'Excellent',
    applications: [
      { name: 'Functional prototypes', text: 'Housings and snap-fit assemblies tested before tooling for injection moulding.' },
      { name: 'Ducts, clips and brackets in small series', text: 'Complex shapes in quantities where a mould does not pay off.' },
      { name: 'Jigs, fixtures and grippers', text: 'Light, custom-shaped tooling for assembly and automation.' },
    ],
    designNotes: [
      'Plan walls of at least about 0.8 to 1 mm; thicker walls reduce warping and improve watertightness.',
      'Leave a gap of at least about 0.5 mm between moving parts printed as an assembly so that powder can be removed.',
      'Use threaded inserts for screws that are tightened more than a few times.',
    ],
    faq: [
      { q: 'How does SLS PA12 compare with injection-moulded nylon?', a: 'SLS parts reach a large part of the strength of moulded PA12 in the build plane but are less ductile and slightly porous. For prototypes and small series that is usually enough; for high volumes or highly stressed parts, injection moulding gives better properties at lower unit cost.' },
      { q: 'Is SLS PA12 watertight?', a: 'Not reliably as printed: the material is slightly porous. Thicker walls help, and impregnation or a sealing coat makes parts tight against liquids.' },
      { q: 'Can PA12 parts be coloured?', a: 'Yes. Dyeing black is the common option and colours the surface layer; painting allows other colours. Raw parts are white to light grey.' },
    ],
  },
];

const BY_SLUG = new Map<string, Material>(MATERIALS.map((m) => [m.slug, m]));

export function getMaterial(slug: string): Material | null {
  return BY_SLUG.get(slug) ?? null;
}

export function materialsInFamily(family: MaterialFamily): Material[] {
  return MATERIALS.filter((m) => m.family === family);
}

export function familyLabel(family: MaterialFamily): string {
  return MATERIAL_FAMILIES.find((f) => f.id === family)?.label ?? family;
}

export function propertyOf(m: Material, id: PropertyId): MaterialProperty | null {
  return m.properties.find((p) => p.id === id) ?? null;
}

/** "310 MPa", "about 0.31 W/(m·K)". */
export function formatProperty(p: MaterialProperty | null): string {
  return p ? `${p.value} ${p.unit}` : '';
}

// Every slug of the router has data, and nothing else (checked at load and by the tests).
if (MATERIALS.length !== MATERIAL_SLUGS.length || MATERIAL_SLUGS.some((s) => !BY_SLUG.has(s))) {
  throw new Error('materials: data and MATERIAL_SLUGS differ');
}

export { materialHrefForRowName } from './materialSlugs';
