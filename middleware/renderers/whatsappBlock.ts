import { whatsappHref } from '../../workers/shared/src/business/whatsapp';
import { t } from '../i18n';
import type { Lang } from '../types';
import { escapeHtml as e } from './common';

/**
 * The contact page while the flag site.whatsapp_link is on (roadmap WP 9.1): the link and who runs WhatsApp, at the end of
 * "Direct contact" as src/components/WhatsappLink.tsx shows them (the call button stands at the top of that section).
 * Without that section the page stays as it is.
 */
export function withWhatsappBlock(bodyHtml: string, lang: Lang, number: string): string {
  const section = bodyHtml.indexOf('<section id="direct">');
  const end = section < 0 ? -1 : bodyHtml.indexOf('</section>', section);
  if (end < 0) return bodyHtml;
  const cut = bodyHtml.lastIndexOf('\n', end) + 1;
  const href = whatsappHref(number, t(lang, 'mh_wa_text'));
  return `${bodyHtml.slice(0, cut)}    <p><a href="${e(href)}" target="_blank" rel="noopener noreferrer">${e(t(lang, 'mh_wa_chat'))}</a></p>\n    <p>${e(t(lang, 'mh_wa_note'))}</p>\n${bodyHtml.slice(cut)}`;
}
