import type { CallOffer } from '../../workers/shared/src/business/call-button';
import { t } from '../i18n';
import type { Lang } from '../types';
import { escapeHtml as e } from './common';

/**
 * The contact page while the flag site.call_button is on (roadmap WP 5.2): who answers, then the number, at the top of
 * "Direct contact" as src/components/call/CallOptions.tsx shows it. Without that section the page stays as it is.
 * No structured data: docs/rebuild/FACTS.md has no confirmed line for this number.
 */
export function withCallBlock(bodyHtml: string, lang: Lang, offer: Pick<CallOffer, 'number' | 'display' | 'answers'>): string {
  const section = bodyHtml.indexOf('<section id="direct">');
  const end = section < 0 ? -1 : bodyHtml.indexOf('</h2>\n', section);
  if (end < 0) return bodyHtml;
  const cut = end + '</h2>\n'.length;
  const who = offer.answers === 'assistant' ? t(lang, 'mh_call_assistant') : t(lang, 'mh_call_person');
  return `${bodyHtml.slice(0, cut)}    <p><strong>${e(t(lang, 'mh_call_now'))}</strong></p>\n    <p>${e(who)}</p>\n    <p><a href="tel:${e(offer.number)}">${e(offer.display)}</a></p>\n${bodyHtml.slice(cut)}`;
}
