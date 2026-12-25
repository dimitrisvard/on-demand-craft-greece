// The judgement of the free drawing check (roadmap WP 10.1). The model only reads (workers/ops/src/drawing-check/); this
// file decides, with fixed rules, what is missing and what may raise the price. Pure.
//
//   checkResult(reading)   reading as the model returned it -> values to show, the two lists, suggestions for the form
//
// Rules
//   - Text on a drawing is untrusted. No text is passed on as it was read: every value is rebuilt from the parts that
//     have a known form (a material designation, "ISO 2768-m", "M6", "Ra 1.6", a scale, a number). What has no known form
//     is dropped and becomes "please check". So a sentence or an address on a drawing cannot appear on the page, in the PDF
//     or a mail.
//   - Confidence below SURE never says "missing" or "raises the price", only "please check" (state 'check').
//   - A price rule names a general engineering fact with its source. No capability, tolerance or price of Microns Hub is
//     in here, and none may be added. The numbers below decide only when a sentence with "may" is shown.
//
// Sources of the price rules
//   tight_tolerance   ISO 2768-1:1989, table 1: the finest class (f) starts at +/-0.05 mm. A single tolerance below
//                     that is finer than any general tolerance of the standard for linear sizes.
//   deep_hole         CIRP Encyclopedia of Production Engineering, "Deep Hole Drilling" (doi 10.1007/978-3-642-20617-7_16683):
//                     in industry usually from a depth of ten diameters; needs special tools and coolant supply.
//   small_radius      Sandvik Coromant, "Milling inside corners" (sandvik.coromant.com/en-us/knowledge/milling/
//                     milling-inside-corners, read 2026-12-25): for finishing, the cutter diameter should be at most 1.5 times
//                     the radius of the part. A small radius therefore needs a thin cutter; in a deep pocket also a long one.
//   many_setups       Boothroyd, Dewhurst, Knight, "Product Design for Manufacture and Assembly", chapter on machining:
//                     features on several sides need the part to be clamped again, and every setup costs time.
//   special_material  ISO 513: groups S (heat-resistant alloys and titanium) and H (hardened materials) are classes of
//                     their own for cutting tools, because they are harder to cut than steel or aluminium.

import type { CheckPrefill, CheckResult, MissingCode, Point, PointState, PriceCode, ReadFieldId, ReadValue } from './drawing-check';
import { COATINGS } from './drawing-check';
import { isMetalName, recogniseMaterial } from './material-names';
import { PLASTIC } from './request-facts';
import { hasWebAddress } from './web-address';

/** From this confidence on a reading counts. */
export const SURE = 0.7;
export const FINEST_GENERAL_TOLERANCE_MM = 0.05;
export const DEEP_HOLE_RATIO = 10;
/** Inside radius below this in mm, or a pocket deeper than POCKET_RATIO radii. */
export const SMALL_RADIUS_MM = 1;
export const POCKET_RATIO = 10;
/** Machined from more than two sides: a part can be turned over once with little effort. */
export const MANY_SIDES = 3;

export interface Read<T> {
  value: T;
  confidence: number;
}

/** What the model returns (ops prompt drawing_check.read). '' and 0 mean "the drawing does not show it"; the confidence
 *  then says how sure the reader is of that. */
export interface CheckReading {
  is_part_drawing: Read<boolean>;
  material: Read<string>;
  general_tolerance: Read<string>;
  tightest_tolerance_mm: Read<number>;
  threads: Array<{ designation: string; depth_shown: boolean; confidence: number }>;
  surface_finish: Read<string>;
  coating: Read<string>;
  units: Read<string>;
  scale: Read<string>;
  projection: Read<string>;
  quantity: Read<number>;
  revision: Read<string>;
  views: Read<number>;
  /** A turned part without keyway, flats or cross holes: one view shows all of it. */
  rotational: Read<boolean>;
  thickness_mm: Read<number>;
  holes: Array<{ diameter_mm: number; depth_mm: number; confidence: number }>;
  inside_radii: Array<{ radius_mm: number; pocket_depth_mm: number; confidence: number }>;
  machined_sides: Read<number>;
  injection_suspected: boolean;
}

const MAX_LISTED = 40;

const clamp01 = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const num = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v.normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 200) : '');
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]).filter((x) => typeof x === 'object' && x !== null).slice(0, MAX_LISTED) : []);
/** Up to three decimals, no trailing zeros. */
const plain = (n: number): string => String(Math.round(n * 1000) / 1000);

const MATERIAL_WORDS = /^(en|aw|din|aisi|astm|sae|jis|sus|uns|alloy|ti|al|cu|ss|gr|grade|ph|gf\d{2}|t\d{1,4})$/i;
/** A designation: letters and digits with at least one digit, no long run of digits (a phone or article number) and no word. */
const DESIGNATION = /^(?=.*\d)(?!.*\d{6})(?!.*[A-Za-z]{4})[A-Za-z0-9][A-Za-z0-9.,+/()-]{0,19}$/;
/** Rubbers and laminates; the plastics are in request-facts.ts. */
const OTHER_MATERIAL = /\b(epdm|nbr|hnbr|fkm|viton|silicone|neoprene|fr-?4|g-?1[01]|hgw ?\d{4}|pertinax|tufnol|gfrp|cfrp|gfk|cfk)\b/i;
const namesMaterial = (text: string): boolean => isMetalName(text) || PLASTIC.test(text) || OTHER_MATERIAL.test(text);

/** A word that names a material and nothing else: no address, and each longer run of letters in it is a name of its own. */
function isMaterialWord(word: string): boolean {
  if (word.length > 24 || !/^[\p{L}\p{N}.,+/()-]+$/u.test(word) || !namesMaterial(word)) return false;
  return word.split(/[^\p{L}\p{N}]+/u).every((piece) => !/^\p{L}{5,}$/u.test(piece) || namesMaterial(piece));
}
/** Also what no list of endings knows: letters after a dot ("name.anything"), four numbers with dots. */
const isAddress = (word: string): boolean => hasWebAddress(word) || /\.\p{L}{2,}/u.test(word) || /\d+\.\d+\.\d+\.\d+/.test(word);

/** The words of a material text that name a material, else ''. */
export function materialOf(value: string): string {
  if (!namesMaterial(value)) return '';
  const kept: string[] = [];
  for (const raw of str(value).split(/[\s;|]+/)) {
    const word = raw.replace(/^[^\p{L}\p{N}(]+|[^\p{L}\p{N})]+$/gu, '');
    if (!isAddress(raw) && (isMaterialWord(word) || MATERIAL_WORDS.test(word) || DESIGNATION.test(word))) kept.push(word);
    else if (kept.length > 0) break;
    if (kept.length === 5) break;
  }
  const text = kept.join(' ').slice(0, 40).trim();
  return namesMaterial(text) && !hasWebAddress(text) ? text : '';
}

export function generalToleranceOf(value: string): string {
  const v = str(value);
  // "DIN 2768", "EN 22768" and a bare "2768-mK" are the usual ways to write ISO 2768.
  const iso = /(?:\b(?:ISO|DIN|EN)[\s-]*2?|\b(?=2768\s*-?\s*[fmcv][HKL]?\b))(2768|13920|22081|8062|9013|20457)(?:\s*-?\s*(\d)(?!\d))?\s*[-– ]?\s*([A-Za-z]{1,2}\d{0,2})?(?![A-Za-z])/i.exec(v);
  if (iso) return `ISO ${iso[1]}${iso[2] ? `-${iso[2]}` : ''}${iso[3] ? `${iso[2] ? ' ' : '-'}${iso[3]}` : ''}`;
  const din = /\bDIN\s*(7168|6930|1685|16742)(?:\s*[-– ]\s*([A-Za-z]{1,2}\d{0,2}))?(?![A-Za-z])/i.exec(v);
  if (din) return `DIN ${din[1]}${din[2] ? `-${din[2]}` : ''}`;
  if (/\bASME\s*Y\s*14\.5/i.test(v)) return 'ASME Y14.5';
  const pm = /(?:±|\+\s*\/?\s*-)\s*(\d{0,2}[.,]\d{1,4}|\d{1,2})(?![\d°]|[.,]\d|\s*°)/.exec(v);
  return pm ? `±${pm[1]}` : '';
}

/** Pitch of the coarse thread per diameter in mm (ISO 261). No thread of that diameter has a larger one. */
const COARSE_PITCH: Readonly<Record<string, number>> = {
  1: 0.25, 1.2: 0.25, 1.4: 0.3, 1.6: 0.35, 1.8: 0.35, 2: 0.4, 2.5: 0.45, 3: 0.5, 3.5: 0.6, 4: 0.7, 5: 0.8, 6: 1, 7: 1, 8: 1.25, 9: 1.25, 10: 1.5, 11: 1.5, 12: 1.75,
  14: 2, 16: 2, 18: 2.5, 20: 2.5, 22: 2.5, 24: 3, 27: 3, 30: 3.5, 33: 3.5, 36: 4, 39: 4, 42: 4.5, 45: 4.5, 48: 5, 52: 5, 56: 5.5, 60: 5.5, 64: 6,
};
const PITCHES: readonly number[] = [0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.7, 0.75, 0.8, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6];
const METRIC = /^M\s?(\d{1,3}(?:[.,]\d)?)(?![\d.,])(?:\s?[x×*]\s?(\d+(?:[.,]\d+)?|[.,]\d+)(?![\d.,]))?(.*)$/i;
const THREAD = /^(?:(?:G|R|Rc|Rp)\s?(?:\d{1,2}\s)?\d{1,2}(?:\/\d{1,2})?|Tr\s?\d{1,3}\s?[x×]\s?\d{1,2}|(?:\d[\s-])?(?:#?\d{1,2}|\d{1,2}\/\d{1,2})(?:"|\s)?-?\s?\d{1,2}\s?(?:UNC|UNF|UNEF|NPT|BSP)|(?:\d\s)?\d{1,2}(?:\/\d{1,2})?"?\s?-?(?:NPT|BSP))(?![\d.,/])/i;
/** "4x M6", "2 x 1/4-20 UNC", "4-M6": how often a thread is there is no part of its name. */
const COUNT = /^\(?\d{1,3}\s?(?:[x×*]\s?\)?\s?(?=[MGRT#\d])|-\s?(?=[MGT]))/i;
const decimal = (s: string): number => Number(s.replace(',', '.'));

/** The designation without count, length and depth: "4x M8x1x20 - 6H" is M8x1-6H, "M8x20" is M8. */
export function threadOf(value: string): string {
  const v = str(value).replace(COUNT, '');
  const m = METRIC.exec(v);
  if (!m) return THREAD.exec(v)?.[0].trim() ?? '';
  const diameter = decimal(m[1]);
  if (diameter < 1) return '';
  const pitch = m[2] === undefined ? 0 : decimal(m[2]);
  // Any other number after the x is the length.
  const isPitch = PITCHES.includes(pitch) && pitch <= (COARSE_PITCH[diameter] ?? Math.min(6, diameter / 6));
  const fit = /(?:^|[\s-])(\d[GHEF](?:\d[GHEF])?)(?![A-Z\d])/i.exec(m[3]);
  return `M${m[1]}${isPitch ? `x${m[2]}` : ''}${fit ? `-${fit[1]}` : ''}`;
}

export function surfaceOf(value: string): string {
  const v = str(value);
  const r = /\b(Ra|Rz|Rmax|Rt)\s*[=:≤<]?\s*(\d{1,3}(?:[.,]\d{1,3})?)/i.exec(v);
  if (r) return `${r[1][0].toUpperCase()}${r[1].slice(1).toLowerCase()} ${r[2]}`;
  const n = /\bN\s?(1[0-2]|[1-9])\b/.exec(v);
  return n ? `N${n[1]}` : '';
}

export const scaleOf = (value: string): string => {
  const m = /^(?:[A-Za-z]{1,12}\s*:?\s*)?(\d{1,3}(?:[.,]\d)?)\s*:\s*(\d{1,4}(?:[.,]\d)?)$/.exec(str(value));
  return m ? `${m[1]}:${m[2]}` : '';
};
const revisionOf = (value: string): string => {
  const m = /^(?:rev(?:ision)?\.?\s*)?([A-Z]{1,2}\d{0,2}|\d{1,3}(?:\.\d{1,2})?|-)$/i.exec(str(value));
  return m && m[1] !== '-' ? m[1].toUpperCase() : '';
};

/** Titanium, nickel and cobalt alloys (ISO 513 group S), tungsten and steels sold hardened (group H). */
const HARD_TO_CUT = /inconel|\balloy ?(400|[678]\d{2})\b|\bni(cr|mo|cu)\d|\bcocr|\bta6v|ti-?al-?\d|incoloy|hastelloy|monel|nimonic|waspaloy|stellite|tungsten|wolfram|hardox|toolox|\b(ti|titan\w*)\b|ti-?6al|\b3\.7\d{3}\b|\b2\.4[6-9]\d{2}\b/i;

const stateOf = (confidence: unknown): PointState => (clamp01(confidence) >= SURE ? 'sure' : 'check');
/** Several findings of one rule: sure when one of them is. */
const any = (states: PointState[]): PointState | null => (states.length === 0 ? null : states.includes('sure') ? 'sure' : 'check');

export function checkResult(x: CheckReading): CheckResult {
  const read: ReadValue[] = [];
  const missing: Point<MissingCode>[] = [];
  const price: Point<PriceCode>[] = [];
  const prefill: CheckPrefill = { material: null, quantity: null, thickness_mm: null, tolerance: null };
  // Only a sure "no" says so; an unsure one is still checked, and its points are then unsure as well.
  if (x.is_part_drawing?.value === false && clamp01(x.is_part_drawing.confidence) >= SURE) return { is_drawing: false, read, missing, price, prefill };

  const show = (id: ReadFieldId, value: { text?: string; code?: string }, state: PointState): void => void read.push({ id, ...value, state });
  /** One field: shown when it was read; a point when it is not there. Returns the value when it was read surely. */
  const field = (id: ReadFieldId & MissingCode, raw: Read<unknown> | undefined, value: string): string | null => {
    const written = typeof raw?.value === 'number' ? raw.value !== 0 : str(raw?.value) !== '';
    if (value !== '') {
      const state = stateOf(raw?.confidence);
      show(id, { text: value }, state);
      if (state === 'check') missing.push({ code: id, state });
      return state === 'sure' ? value : null;
    }
    // Something is there, but it has no form we know: a person has to look.
    missing.push({ code: id, state: written ? 'check' : stateOf(raw?.confidence) });
    return null;
  };

  const material = field('material', x.material, materialOf(str(x.material?.value)));
  prefill.material = material;
  const known = material === null ? null : recogniseMaterial(material);
  if (material !== null && known?.grade === null && !/\d/.test(material) && !PLASTIC.test(material)) missing.push({ code: 'material_grade', state: 'sure' });

  const general = field('general_tolerance', x.general_tolerance, generalToleranceOf(str(x.general_tolerance?.value)));
  const cls = general === null ? null : /^ISO 2768(?:-1)?[- ]?([mf])/i.exec(general)?.[1].toLowerCase();
  if (cls === 'm' || cls === 'f') prefill.tolerance = `iso2768-${cls}`;

  const tightest = num(x.tightest_tolerance_mm?.value, 50);
  if (tightest > 0) {
    const state = stateOf(x.tightest_tolerance_mm.confidence);
    show('tightest_tolerance', { text: `±${plain(tightest)} mm` }, state);
    if (tightest < FINEST_GENERAL_TOLERANCE_MM) price.push({ code: 'tight_tolerance', state });
  }

  const threads = list<CheckReading['threads'][number]>(x.threads).map((t) => ({ name: threadOf(str(t.designation)), written: str(t.designation) !== '', depth: t.depth_shown === true, state: stateOf(t.confidence) }));
  const named = threads.filter((t) => t.name !== '');
  if (named.length > 0) show('threads', { text: [...new Set(named.map((t) => t.name))].slice(0, 6).join(', ') }, named.every((t) => t.state === 'sure') ? 'sure' : 'check');
  const noSize = any(threads.filter((t) => t.name === '').map((t) => (t.written ? 'check' : t.state)));
  if (noSize) missing.push({ code: 'thread_size', state: noSize });
  const noDepth = any(named.filter((t) => !t.depth).map((t) => t.state));
  if (noDepth) missing.push({ code: 'thread_depth', state: noDepth });

  field('surface_finish', x.surface_finish, surfaceOf(str(x.surface_finish?.value)));
  const coating = str(x.coating?.value);
  if ((COATINGS as readonly string[]).includes(coating)) show('coating', { code: coating }, stateOf(x.coating.confidence));

  const choice = (id: 'units' | 'projection', raw: Read<string> | undefined, options: readonly string[]): void => {
    const value = str(raw?.value);
    if (options.includes(value)) {
      const state = stateOf(raw?.confidence);
      show(id, { code: value }, state);
      if (state === 'check') missing.push({ code: id, state });
    } else missing.push({ code: id, state: value !== '' ? 'check' : stateOf(raw?.confidence) });
  };
  choice('units', x.units, ['mm', 'inch']);
  field('scale', x.scale, scaleOf(str(x.scale?.value)));
  choice('projection', x.projection, ['first', 'third']);

  const quantity = num(x.quantity?.value, 1e7);
  const pieces = field('quantity', x.quantity, Number.isInteger(quantity) && quantity > 0 ? String(quantity) : '');
  if (pieces !== null) prefill.quantity = quantity;
  field('revision', x.revision, revisionOf(str(x.revision?.value)));

  const thickness = num(x.thickness_mm?.value, 500);
  const thick = thickness > 0 && stateOf(x.thickness_mm.confidence) === 'sure';
  if (thick) prefill.thickness_mm = Math.round(thickness * 1000) / 1000;
  const views = Math.round(num(x.views?.value, 60));
  if (views > 0) show('views', { text: String(views) }, stateOf(x.views.confidence));
  // One view is enough for a flat part whose thickness is written, and for a turned part (diameter signs show the rest).
  // Not sure whether it is turned: "please check".
  const turned = x.rotational?.value === true && views === 1;
  const turnedState = stateOf(x.rotational?.confidence);
  if (views < 2 && !thick && !(turned && turnedState === 'sure')) {
    missing.push({ code: 'views', state: turned || (views === 1 && turnedState === 'check') ? 'check' : stateOf(x.views?.confidence) });
  }

  const deep = any(list<CheckReading['holes'][number]>(x.holes).filter((h) => num(h.diameter_mm, 1e4) > 0 && num(h.depth_mm, 1e5) >= DEEP_HOLE_RATIO * h.diameter_mm).map((h) => stateOf(h.confidence)));
  if (deep) price.push({ code: 'deep_hole', state: deep });
  const small = any(list<CheckReading['inside_radii'][number]>(x.inside_radii)
    .filter((r) => num(r.radius_mm, 1e4) > 0 && (r.radius_mm < SMALL_RADIUS_MM || num(r.pocket_depth_mm, 1e4) > POCKET_RATIO * r.radius_mm)).map((r) => stateOf(r.confidence)));
  if (small) price.push({ code: 'small_radius', state: small });
  if (num(x.machined_sides?.value, 60) >= MANY_SIDES) price.push({ code: 'many_setups', state: stateOf(x.machined_sides.confidence) });
  const special = materialOf(str(x.material?.value));
  if (HARD_TO_CUT.test(special)) price.push({ code: 'special_material', state: stateOf(x.material.confidence) });

  return { is_drawing: true, read, missing, price, prefill };
}
