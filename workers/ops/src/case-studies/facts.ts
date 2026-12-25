// What a case study may be made of (roadmap WP 7.4): fixed words only. Material and process of an order come from the
// request form, where a customer can type anything, so a text is never copied: a grade of our list, a family or a process
// we offer is recognised, and everything else counts as not known. No part name, file, comment, price or drawing is read
// into a fact.

import { factsOfRequest } from '../../../shared/src/business/request-facts';
import { recogniseMaterial, type MaterialFamily } from '../../../shared/src/business/material-names';
import type { CaseStudyPermissions } from '../../../shared/src/business/case-studies';
import type { Db } from '../db/postgrest';
import type { OrderFacts } from '../orders/facts';

/** The processes of the site. Metal printing is not confirmed (request-facts.ts), so it is not named. */
const PROCESS_WORDS: Readonly<Record<string, string>> = {
  'cnc-milling': 'CNC milling',
  turning: 'CNC turning',
  'sheet-metal': 'sheet metal fabrication',
  'laser-cutting': 'laser cutting',
  '3d-printing': '3D printing',
  'injection-molding': 'injection molding',
};
const FAMILY_WORDS: Readonly<Record<MaterialFamily, string>> = { steel: 'steel', stainless: 'stainless steel', aluminium: 'aluminium', copper: 'copper', brass: 'brass', titanium: 'titanium' };
const PLASTICS: ReadonlyArray<[string, RegExp]> = [
  ['ABS', /\babs\b/i], ['ASA', /\basa\b/i], ['PLA', /\bpla\b/i], ['PETG', /\bpetg\b/i], ['nylon (PA)', /\bnylon\b|\bpa ?-?(?:6|66|11|12)\b|polyamid/i],
  ['POM', /\bpom\b|delrin|acetal/i], ['PEEK', /\bpeek\b/i], ['polycarbonate (PC)', /polycarbonat|\bpc\b/i], ['acrylic (PMMA)', /\bpmma\b|acryl|plexiglas/i],
  ['polypropylene (PP)', /polypropylen|\bpp\b/i], ['polyethylene (PE)', /polyethylen|\bhdpe\b|\bpe\b/i], ['PTFE', /\bptfe\b|teflon/i], ['PVC', /\bpvc\b/i], ['TPU', /\btpu\b/i],
];

export interface StudyFacts {
  materials: string[];
  processes: string[];
  /** All pieces of the order; null when a line has no number. */
  quantity: number | null;
  /** Calendar days from the order to the delivery. */
  lead_days: number | null;
}

export function materialWord(text: string | null): string | null {
  if (!text) return null;
  const known = recogniseMaterial(text);
  if (known.family) return known.grade ? `${FAMILY_WORDS[known.family]} ${known.grade}` : FAMILY_WORDS[known.family];
  return PLASTICS.find(([, re]) => re.test(text))?.[0] ?? null;
}

const unique = (list: Array<string | null | undefined>): string[] => [...new Set(list.filter((x): x is string => Boolean(x)))];

export async function studyFacts(db: Db, order: Pick<OrderFacts, 'id' | 'rfq_id' | 'items' | 'delivered_at'>): Promise<StudyFacts> {
  const rfq = order.rfq_id ? (await db.select<{ country: unknown; parts_details: unknown }>('rfqs', { columns: 'country,parts_details', filters: [['id', 'eq', order.rfq_id]], limit: 1 }))[0] : undefined;
  const parts = rfq ? factsOfRequest(rfq).parts : [];
  const [row] = await db.select<{ created_at: string | null }>('orders', { columns: 'created_at', filters: [['id', 'eq', order.id]], limit: 1 });
  const days = Math.round((Date.parse(order.delivered_at ?? '') - Date.parse(row?.created_at ?? '')) / 86_400_000);
  const numbers = order.items.map((i) => i.quantity);
  return {
    materials: unique(parts.map((p) => materialWord(p.material))).slice(0, 5),
    processes: unique(parts.map((p) => (p.process ? PROCESS_WORDS[p.process] : null))).slice(0, 5),
    quantity: numbers.length > 0 && numbers.every((n): n is number => typeof n === 'number' && n > 0) ? numbers.reduce((a, b) => a + b, 0) : null,
    lead_days: Number.isFinite(days) && days >= 1 && days <= 730 ? days : null,
  };
}

/** The facts the customer allows, as the lines at the end of the article. */
export function factLines(f: StudyFacts, p: CaseStudyPermissions, customer: string | null): string[] {
  return [
    ...(p.name && customer ? [`- Customer: ${customer}`] : []),
    ...(f.materials.length > 0 ? [`- Material: ${f.materials.join(', ')}`] : []),
    ...(f.processes.length > 0 ? [`- Process: ${f.processes.join(', ')}`] : []),
    ...(p.quantity && f.quantity !== null ? [`- Quantity: ${f.quantity} ${f.quantity === 1 ? 'piece' : 'pieces'}`] : []),
    ...(p.lead_time && f.lead_days !== null ? [`- Time from order to delivery: ${f.lead_days} ${f.lead_days === 1 ? 'day' : 'days'}`] : []),
  ];
}
