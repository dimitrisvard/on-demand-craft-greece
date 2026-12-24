// Material names in a request text: canonical grades with their common aliases (EN numbers, AISI, DIN short names,
// trade names) and the material family. Pure; used by pricing (workers/ops/src/pricing/materials.ts, which holds the
// matching rules' documentation) and by the fit rules (request-facts.ts), on the server and in the dashboard.

export type MaterialFamily = 'steel' | 'stainless' | 'aluminium' | 'copper' | 'brass' | 'titanium';

export interface GradeDef {
  grade: string;
  family: MaterialFamily;
  aliases: string[];
}

export const GRADES: readonly GradeDef[] = [
  { grade: 'DC01', family: 'steel', aliases: ['DC01', '1.0330', 'ST12', 'CR4'] },
  { grade: 'DC04', family: 'steel', aliases: ['DC04', '1.0338', 'ST14'] },
  { grade: 'S235JR', family: 'steel', aliases: ['S235JR', 'S235', '1.0038', '1.0037', 'ST37', 'ST37-2', 'RST37-2'] },
  { grade: 'S355J2', family: 'steel', aliases: ['S355J2', 'S355', '1.0570', '1.0577', 'ST52', 'ST52-3'] },
  { grade: 'DX51D', family: 'steel', aliases: ['DX51D', 'DX51D+Z', 'GALVANISED', 'GALVANIZED', 'VERZINKT', 'SENDZIMIR'] },
  { grade: 'C45', family: 'steel', aliases: ['C45', 'C45E', 'CK45', '1.0503', '1.1191'] },
  { grade: 'AISI 304', family: 'stainless', aliases: ['AISI 304', '304', '1.4301', 'V2A', 'X5CRNI18-10', 'X5CRNI18.10', 'SS304', 'INOX 304'] },
  { grade: 'AISI 304L', family: 'stainless', aliases: ['AISI 304L', '304L', '1.4307', 'X2CRNI18-9'] },
  { grade: 'AISI 316', family: 'stainless', aliases: ['AISI 316', '316', '1.4401', 'V4A', 'X5CRNIMO17-12-2'] },
  { grade: 'AISI 316L', family: 'stainless', aliases: ['AISI 316L', '316L', '1.4404', 'X2CRNIMO17-12-2'] },
  { grade: 'AISI 316Ti', family: 'stainless', aliases: ['AISI 316TI', '316TI', '1.4571'] },
  { grade: 'AISI 430', family: 'stainless', aliases: ['AISI 430', '1.4016', 'X6CR17'] },
  { grade: 'EN AW-1050', family: 'aluminium', aliases: ['EN AW-1050', 'AW-1050', 'AL99.5', '1050A'] },
  { grade: 'EN AW-5083', family: 'aluminium', aliases: ['EN AW-5083', 'AW-5083', '5083', 'ALMG4.5MN', 'AL-MG4.5MN', '3.3547'] },
  { grade: 'EN AW-5754', family: 'aluminium', aliases: ['EN AW-5754', 'AW-5754', '5754', 'ALMG3', 'AL-MG3', '3.3535'] },
  { grade: 'EN AW-6061', family: 'aluminium', aliases: ['EN AW-6061', 'AW-6061', '6061', 'ALMG1SICU', 'AL-MG1SICU', '3.3211'] },
  { grade: 'EN AW-6082', family: 'aluminium', aliases: ['EN AW-6082', 'AW-6082', '6082', 'ALSI1MGMN', 'AL-SI1MG', '3.2315'] },
  { grade: 'EN AW-7075', family: 'aluminium', aliases: ['EN AW-7075', 'AW-7075', '7075', 'ALZN6MGCU', 'AL-ZN6MGCU', '3.4365'] },
  { grade: 'Cu-ETP', family: 'copper', aliases: ['CU-ETP', 'CW004A', 'E-CU', 'E-CU58', 'E-CU57', '2.0060', '2.0065'] },
  { grade: 'CuZn37', family: 'brass', aliases: ['CUZN37', 'CW508L', 'MS63', '2.0321'] },
  { grade: 'CuZn39Pb3', family: 'brass', aliases: ['CUZN39PB3', 'CW614N', 'MS58', '2.0401'] },
  { grade: 'Ti Grade 2', family: 'titanium', aliases: ['TITAN GRADE 2', 'TI GRADE 2', '3.7035'] },
  { grade: 'Ti Grade 5', family: 'titanium', aliases: ['TI-6AL-4V', 'TI6AL4V', 'TITAN GRADE 5', 'TI GRADE 5', '3.7164', '3.7165'] },
];

const FAMILY_WORDS: ReadonlyArray<[MaterialFamily, RegExp]> = [
  ['stainless', /stainless|inox|edelstahl|nirosta|ανοξε[ίι]δωτ|nierdzewn/i],
  ['aluminium', /alumin|αλουμ[ίι]νι|\balu\b/i],
  ['brass', /brass|messing|ορε[ίι]χαλκ|mosi[ąa]dz/i],
  ['copper', /copper|kupfer|χαλκ[όο]ς|mied[źz]/i],
  ['titanium', /titan/i],
  ['steel', /steel|stahl|χ[άα]λυβ|σ[ίι]δηρ|stal\b|acier|acciaio|acero/i],
];

/** Normalised form used for alias comparison. */
export function normaliseGradeText(text: string): string {
  return String(text ?? '')
    .toUpperCase()
    .replace(/[‐-―−]/g, '-')
    .replace(/[\s\-./_()]+/g, '');
}

const ALIASES: ReadonlyArray<{ key: string; def: GradeDef }> = GRADES.flatMap((def) => def.aliases.map((a) => ({ key: normaliseGradeText(a), def }))).sort((a, b) => b.key.length - a.key.length);

/** Canonical grade and family recognised in a material text (grade null when only a family is recognised). */
export function recogniseMaterial(text: string): { grade: string | null; family: MaterialFamily | null } {
  const raw = String(text ?? '');
  const tokens = raw.toUpperCase().split(/[^A-Z0-9.\-+/]+/).filter(Boolean);
  const normTokens = new Set(tokens.map(normaliseGradeText));
  const whole = normaliseGradeText(raw);
  for (const { key, def } of ALIASES) {
    // Short numeric aliases ('304', '5754') must be a whole token; longer ones may appear inside the text.
    const hit = key.length <= 4 || /^\d+(\.\d+)?$/.test(key) ? normTokens.has(key) : whole.includes(key);
    if (hit) return { grade: def.grade, family: def.family };
  }
  for (const [family, re] of FAMILY_WORDS) if (re.test(raw)) return { grade: null, family };
  return { grade: null, family: null };
}
