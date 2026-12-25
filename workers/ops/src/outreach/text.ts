// The text of a first mail (roadmap WP 6.2). The model words one short passage about the company; everything about us, the
// way to object and the whole follow-up are fixed sentences in 14 languages (shared/src/mail/customer-messages.js).
//
//   openingProblem()   what is wrong with the model's passage, or null
//   firstSubject(), firstBody(), followUpMail()
//
// Rules
//   - The passage quotes one thing from the company's page. The code looks the quote up in the page text and in the
//     passage; a quote that is not there word for word is refused, whatever the model says.
//   - The passage says nothing about us: our name, "we", figures outside the quote, addresses and markup are refused, and
//     the claim filter of the website runs over it, the quote included.
//   - `why` is the sentence of the radar (roadmap WP 10.2): a fixed sentence around cleaned fields; the model never sees it.
//   - The page is written by strangers. It reaches the model only as JSON inside <company_page>, where '<' is escaped.

import { hasUnconfirmedClaim, splitSentences } from '../../../../middleware/labels/claimFilter';
import { legalPath } from '../../../../middleware/legal';
import { customerLanguage, customerText, languageOf, languageOfCountry, type CustomerLanguage } from '../../../shared/src/mail/customer-messages.js';
import { loadPrompt, type PromptId } from '../agents/prompts/registry';
import type { JsonSchemaObject, LlmMeta, LlmUsage, Ports } from '../ports/index';

export const OPENING_PROMPT: PromptId = 'outreach.opening@v1';
export const LANGUAGE_NAME: Readonly<Record<CustomerLanguage, string>> = {
  cs: 'Czech', da: 'Danish', de: 'German', en: 'English', es: 'Spanish', fi: 'Finnish', fr: 'French', hu: 'Hungarian', it: 'Italian', nb: 'Norwegian (bokmal)', nl: 'Dutch', pl: 'Polish', pt: 'Portuguese', sv: 'Swedish',
};
const PAGE_CHARS = 6_000;
const OPENING_MIN = 40;
const OPENING_MAX = 500;
const QUOTE_MIN = 12;
const QUOTE_MAX = 160;
const ATTEMPTS = 2;

/** "We" and "our" per language: about us only the fixed sentences speak. */
const OWN_VOICE: Readonly<Record<CustomerLanguage, string>> = {
  cs: 'my|náš|naše|naši|nám|nás', da: 'vi|vores|os', de: 'wir|uns|unser\\p{L}*', en: 'we|our|ours|us', es: 'nosotros|nuestr\\p{L}*', fi: 'me|meidän|meillä|meille',
  fr: 'nous|notre|nos', hu: 'mi|nálunk|nekünk', it: 'noi|nostr\\p{L}*', nb: 'vi|vår\\p{L}*|oss', nl: 'wij|we|ons|onze', pl: 'my|nasz\\p{L}*|nam|nas', pt: 'nós|noss\\p{L}*', sv: 'vi|vår\\p{L}*|våra|oss',
};

/** The company's language: its page, else its country, else English. */
export function mailLanguage(page: string | null, country: string): CustomerLanguage {
  return languageOf(page) ?? languageOfCountry(country) ?? 'en';
}

const flat = (s: string): string => s.normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d\u201e\u00ab\u00bb]/g, '"').replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();

/** A company name as it may stand in a subject line, or null. */
export function cleanName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/[\u0000-\u001f\u007f<>{}]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length >= 2 && s.length <= 80 && !/@|https?:|www\./i.test(s) ? s : null;
}

export function openingProblem(a: { opening: string; quote: string }, page: string, language: CustomerLanguage): string | null {
  const text = a.opening;
  if (text.length < OPENING_MIN || text.length > OPENING_MAX) return 'length';
  if (/[\n\r]/.test(text)) return 'not_one_paragraph';
  if (/[<>{}@]|https?:|www\.|\*\*|\]\(/i.test(text)) return 'markup_or_address';
  const quote = flat(a.quote);
  if (quote.length < QUOTE_MIN || quote.length > QUOTE_MAX) return 'quote_length';
  if (!flat(page).includes(quote)) return 'quote_not_on_page';
  const whole = flat(text);
  if (!whole.includes(quote)) return 'quote_not_in_text';
  const own = whole.replace(quote, ' ');
  if (/\d/.test(own)) return 'figure_outside_quote';
  if (/microns/i.test(whole)) return 'names_us';
  if (new RegExp(`(?<![\\p{L}])(?:${OWN_VOICE[language]})(?![\\p{L}])`, 'iu').test(own)) return 'speaks_for_us';
  if (splitSentences(text).some((s) => hasUnconfirmedClaim(s)) || hasUnconfirmedClaim(text)) return 'claim';
  return null;
}

export interface Sender {
  name: string;
  site_origin: string;
}

const sign = (l: CustomerLanguage, s: Sender): string => `${customerText(l, 'common', 'regards')}\n${s.name}\nMicrons Hub\n${s.site_origin}`;
const source = (l: CustomerLanguage, domain: string, s: Sender): string => customerText(l, 'outreach', 'source', { site: domain, link: `${s.site_origin}${legalPath(l, 'privacy-policy')}` });

export const firstSubject = (language: string, company: string): string => customerText(language, 'outreach', 'subject', { company });

export function firstBody(l: CustomerLanguage, c: { domain: string; opening: string; why?: string | null }, s: Sender): string {
  return [customerText(l, 'outreach', 'hello'), c.opening, ...(c.why ? [c.why] : []), customerText(l, 'outreach', 'who', { name: s.name }), source(l, c.domain, s), sign(l, s)].join('\n\n');
}

export function followUpMail(language: string, c: { company: string; domain: string }, s: Sender): { subject: string; body: string } {
  const l = customerLanguage(language);
  return {
    subject: `Re: ${firstSubject(l, c.company)}`,
    body: [customerText(l, 'outreach', 'hello'), customerText(l, 'outreach', 'follow_up', { company: c.company }), source(l, c.domain, s), sign(l, s)].join('\n\n'),
  };
}

export type Opening = { ok: true; opening: string; quote: string; english: string; usage: LlmUsage[] } | { ok: false; code: 'refused' | 'unavailable'; problem?: string; usage: LlmUsage[] };

/** At most two calls; the second one names what was wrong. Throws only for a model that may answer later. */
export async function writeOpening(ports: Pick<Ports, 'llm'>, c: { company: string; page: string; language: CustomerLanguage }, meta: LlmMeta): Promise<Opening> {
  const prompt = await loadPrompt(OPENING_PROMPT);
  const page = c.page.slice(0, PAGE_CHARS);
  const data = `<company_page>\n${JSON.stringify({ language: LANGUAGE_NAME[c.language], company: c.company, text: page }).replace(/</g, '\\u003c')}\n</company_page>`;
  const usage: LlmUsage[] = [];
  let problem = '';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const res = await ports.llm.call<{ usable: boolean; opening: string; quote: string; english: string }>({
      prompt: OPENING_PROMPT, route: prompt.entry.route, system: prompt.system,
      user: [{ type: 'text', text: problem ? `${data}\n\nYour last answer was refused by a check: ${problem}. Write another one.` : data }],
      schema: prompt.schema as unknown as JsonSchemaObject, maxTokens: prompt.entry.max_tokens, meta,
    });
    if (res.usage) usage.push(res.usage);
    if (!res.ok) {
      if (res.retryable && res.code !== 'budget' && attempt === 1) throw new Error('llm_unavailable');
      return { ok: false, code: 'unavailable', usage };
    }
    if (res.value.usable !== true) return { ok: false, code: 'refused', problem: 'not_usable', usage };
    const a = { opening: String(res.value.opening ?? '').trim(), quote: String(res.value.quote ?? '').trim() };
    problem = openingProblem(a, page, c.language) ?? '';
    if (!problem) return { ok: true, ...a, english: String(res.value.english ?? '').replace(/\s+/g, ' ').trim().slice(0, 600), usage };
  }
  return { ok: false, code: 'refused', problem, usage };
}
