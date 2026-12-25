// The one mail of a call (roadmap WP 5.1): the link to send a drawing, to the address the caller dictated and confirmed.
//
//   sendUploadLink(d, call)   'sent' or 'not_sent'. It never throws.
//   linkMail(...)             pure: the mail
//
// The caller may dictate the address of somebody else, so
//   - rpc phone_link_claim allows one mail per call, and LINK_LIMITS per address, per number and in total; the claim
//     comes before the mail and is never given back;
//   - no address of ours, no no-reply address (mail-out/rfq-ack.ts ackBlocker);
//   - the mail holds nothing the caller said, says why it came, and that no other follows. Fixed texts only (texts.ts);
//   - the sign-in link is made only while quote.no_account is on (createAccessLink checks it): it opens the requests of
//     the address it is sent to, and nothing of it is spoken in the call. Otherwise the mail has the quote page only.
// No address is in a log line.

import type { SqlDriver } from '../../../shared/src/data/types';
import type { LINK_REFUSALS } from '../../../shared/src/data/rpc/phone';
import { formatLogLine } from '../../../shared/src/http/log';
import { createAccessLink } from '../data-plane/auth/access-link';
import { DEFAULT_NOTIFY_TO, escapeHtml, NOTIFY_FROM, portalButton, SITE_ORIGIN } from '../data-plane/rfq-notify';
import { quotePath, siteLang } from '../chat/texts';
import { LOG_PREFIX, type OpsEnv } from '../env';
import { ackBlocker } from '../mail-out/rfq-ack';
import type { OutboundMail, Ports } from '../ports/index';
import type { LinkState } from './conversation';
import type { PhoneLang } from './number';
import { MAIL_TEXTS } from './texts';

/** Mails within 24 hours. */
export const LINK_LIMITS = { per_address: 1, per_number: 2, per_day: 30 } as const;

export interface LinkDeps {
  env: OpsEnv;
  ports: Pick<Ports, 'db' | 'mailer' | 'clock'>;
  /** For the sign-in link; null = without one. */
  driver: SqlDriver | null;
}

export interface LinkCall { call_id: string; email: string; lang: PhoneLang }

export function linkMail(i: LinkCall & { portal_url: string | null }): OutboundMail {
  const t = MAIL_TEXTS[i.lang];
  const upload = `${SITE_ORIGIN}${quotePath(siteLang(i.lang))}`;
  const buttons: Record<string, string> = { [upload]: t.button, ...(i.portal_url ? { [i.portal_url]: t.portal_button } : {}) };
  const lines = [t.hello, '', t.why, '', t.upload, upload, '', ...(i.portal_url ? [t.portal, i.portal_url, ''] : []), t.not_you, '', t.regards, 'Microns Hub', SITE_ORIGIN];
  return {
    from: NOTIFY_FROM,
    to: [i.email],
    reply_to: DEFAULT_NOTIFY_TO,
    subject: t.subject,
    text: lines.join('\n'),
    html: `<div lang="${i.lang}" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#23282B">`
      + lines.map((l) => (l === '' ? '<br>' : buttons[l] ? portalButton(l, buttons[l]) : `<div>${escapeHtml(l)}</div>`)).join('') + '</div>',
    headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' },
    idempotency_key: `phone-link:${i.call_id}`,
  };
}

export async function sendUploadLink(d: LinkDeps, i: LinkCall): Promise<LinkState> {
  const { db } = d.ports;
  const done = async (state: LinkState, why: string): Promise<LinkState> => {
    try {
      await db.update('phone_calls', { link_state: state === 'sent' ? 'sent' : why }, { filters: [['id', 'eq', i.call_id]] });
    } catch { /* the call goes on; the row then says 'claimed' */ }
    return state;
  };
  try {
    const blocked = ackBlocker({ from_email: i.email, automatic: null, platform: false });
    if (blocked) return await done('not_sent', blocked);
    const claim = await db.rpc<{ ok?: unknown; reason?: (typeof LINK_REFUSALS)[number] }>('phone_link_claim', { p_call_id: i.call_id, p_email: i.email, p_limits: LINK_LIMITS });
    // 'claimed': this call had its mail; its state stays.
    if (claim?.ok !== true) return claim?.reason === 'claimed' ? 'not_sent' : await done('not_sent', claim?.reason ?? 'failed');
    const link = d.driver ? await createAccessLink({ env: d.env, driver: d.driver, now: () => d.ports.clock.now() }, { email: i.email, purpose: 'portal', language: siteLang(i.lang) }) : null;
    const mail = linkMail({ ...i, portal_url: link?.url ?? null });
    let sent = await d.ports.mailer.send(mail);
    // The same key: a mail that did arrive is not sent twice.
    if (!sent.ok && sent.retryable) sent = await d.ports.mailer.send(mail);
    return await done(sent.ok ? 'sent' : 'not_sent', 'failed');
  } catch {
    console.error(formatLogLine(LOG_PREFIX, 'phone link not sent', { call_id: i.call_id }));
    return done('not_sent', 'failed');
  }
}
