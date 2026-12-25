// "Won a contract for hospital beds in Lyon on 12 January 2027" (roadmap WP 10.2): the reason to write, from the stored
// fields. Pure, no model.
//
// Also: "takes part in the EU research project X" and "exhibits at the fair X" (roadmap WP 10.3).
//
// The mail gets the name of the goods from the EU's own list (CPV) in its language, the town or the country, and a date.
// The title of the notice is a stranger's text and is in neither sentence.

import { customerText, type CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import type { RadarRow } from './store';

export function longDate(iso: string, language: string): string {
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : language, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
}

/** "Hospital beds" in the middle of a sentence; "X-ray devices" stays. */
const lower = (s: string): string => (/^\p{Lu}\p{Ll}/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

export function awardReason(r: RadarRow): string {
  const what = r.what?.en ? ` for ${lower(r.what.en)}` : '';
  const when = r.event_on ? ` on ${longDate(r.event_on, 'en')}` : r.published_on ? ` (published on ${longDate(r.published_on, 'en')})` : '';
  return `won a contract${what}${r.place ? ` in ${r.place}` : ''}${when}`;
}

export function awardSentence(r: RadarRow, language: CustomerLanguage): string | null {
  const what = r.what?.[language] ?? r.what?.en;
  const date = r.event_on ?? r.published_on;
  if (!what || !date) return null;
  const where = [r.place, longDate(date, language)].filter(Boolean).join(', ');
  return customerText(language, 'outreach', 'won_contract', { company: r.company_name, what, where });
}

export function grantReason(r: RadarRow): string {
  const what = r.what?.en ? ` (${lower(r.what.en.replace(/^Research project: /, ''))})` : '';
  return `takes part in the EU research project ${r.event_name}${what}${r.event_on ? `, signed on ${longDate(r.event_on, 'en')}` : ''}`;
}

/** Only who and in which project: what the project says about itself belongs to its partners (cordis.ts). */
export const grantSentence = (r: RadarRow, language: CustomerLanguage): string | null =>
  r.event_name ? customerText(language, 'outreach', 'eu_project', { company: r.company_name, project: r.event_name }) : null;

export const fairReason = (r: RadarRow): string => `exhibits at ${r.event_name}${r.place ? ` in ${r.place}` : ''}${r.event_on ? ` from ${longDate(r.event_on, 'en')}` : ''}`;

export function fairSentence(r: RadarRow, language: CustomerLanguage): string | null {
  if (!r.event_name || !r.event_on) return null;
  return customerText(language, 'outreach', 'exhibits', { company: r.company_name, fair: r.event_name, where: [r.place, longDate(r.event_on, language)].filter(Boolean).join(', ') });
}
