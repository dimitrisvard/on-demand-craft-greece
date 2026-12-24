// The form of the partner cost page: its field names, and what a partner typed as checked answers (roadmap WP 4.1).
//
//   c_<line>_<i>   unit cost of the i-th asked quantity      t_<line>   lead time in working days
//   n_<line>       note                                      x_<line>   "we cannot make this part"
//
// Rules
//   - A line is answered when it has at least one cost and a lead time, or when "cannot make" is ticked (then costs and
//     lead time are left out). Quantities without a cost stay out of the answer.
//   - Amounts: comma or point as decimal sign, at most 4 decimals. '1.234' can mean 1234 or 1.234, so it is refused
//     instead of guessed; '0.125' and '1.234,50' have one meaning.
//   - Notes are plain text: control characters become spaces.

import { LIMITS, type PartnerAnswer, type PartnerLine } from '../../../shared/src/business/partner-cost';
import type { PartnerTextKey } from './texts';

export type FormValues = Readonly<Record<string, string>>;
export type FormErrors = Partial<Record<string, PartnerTextKey>>;

export const costField = (lineNo: number, i: number) => `c_${lineNo}_${i}`;
export const leadField = (lineNo: number) => `t_${lineNo}`;
export const noteField = (lineNo: number) => `n_${lineNo}`;
export const cannotField = (lineNo: number) => `x_${lineNo}`;

/** The amount a text means, or null. */
export function parseAmount(text: string): number | null {
  const t = text.replace(/[\s\u00a0\u202f€]/g, '').replace(/^EUR|EUR$/i, '');
  let n: string | null = null;
  if (/^\d{1,7}([.,]\d{1,4})?$/.test(t) && !/^[1-9]\d{0,2}[.,]\d{3}$/.test(t)) n = t.replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(t)) n = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(t)) n = t.replace(/,/g, '');
  const v = n === null ? 0 : Number(n);
  return v > 0 && v <= LIMITS.unitCost ? v : null;
}

/** The first value of each field; files and unknown fields are left out by readAnswers(). */
export function formValues(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of params) if (/^[ctnx]_\d{1,5}(_\d)?$/.test(k) && !(k in out)) out[k] = v.slice(0, 5000);
  return out;
}

/** The values that show an answer in the form again. */
export function valuesOf(lines: readonly PartnerLine[], answers: readonly PartnerAnswer[], decimal: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of lines) {
    const a = answers.find((x) => x.line_no === line.line_no);
    if (!a) continue;
    line.quantities.forEach((q, i) => {
      const c = a.costs.find((x) => x.quantity === q);
      // Three decimals could be read as thousands, so a zero is added.
      if (c) out[costField(line.line_no, i)] = (/\.\d$/.test(String(c.unit_cost)) || /\.\d{3}$/.test(String(c.unit_cost)) ? `${c.unit_cost}0` : String(c.unit_cost)).replace('.', decimal);
    });
    if (a.lead_time_days !== null) out[leadField(line.line_no)] = String(a.lead_time_days);
    if (a.note) out[noteField(line.line_no)] = a.note;
    if (a.cannot_make) out[cannotField(line.line_no)] = '1';
  }
  return out;
}

export function readAnswers(lines: readonly PartnerLine[], values: FormValues): { answers: PartnerAnswer[]; errors: FormErrors } {
  const errors: FormErrors = {};
  const answers = lines.map((line): PartnerAnswer => {
    const no = line.line_no;
    const note = (values[noteField(no)] ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, LIMITS.partnerNote);
    const base = { line_no: no, part_id: line.part_id, note };
    if (values[cannotField(no)] === '1') return { ...base, cannot_make: true, costs: [], lead_time_days: null };
    const costs: PartnerAnswer['costs'] = [];
    let typed = false;
    line.quantities.forEach((quantity, i) => {
      const text = (values[costField(no, i)] ?? '').trim();
      if (text === '') return;
      typed = true;
      const unit_cost = parseAmount(text);
      if (unit_cost === null) errors[costField(no, i)] = 'err_cost';
      else costs.push({ quantity, unit_cost });
    });
    if (!typed) errors[costField(no, 0)] = 'err_cost_missing';
    const lead = (values[leadField(no)] ?? '').trim();
    const days = /^\d{1,3}$/.test(lead) ? Number(lead) : 0;
    if ((typed || lead !== '') && (days < 1 || days > LIMITS.leadDays)) errors[leadField(no)] = 'err_lead';
    return { ...base, cannot_make: false, costs, lead_time_days: days || null };
  });
  return { answers, errors };
}
