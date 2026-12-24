// Route forward_verification: Gmail's mail that asks to confirm a new forwarding address. The owner gets the link (and
// the code, when the mail has one) on Telegram and decides himself; nothing here opens the link.
//
// Rules
//   - Accepted only from forwarding-noreply@google.com and only with exactly one confirmation link: https, host
//     mail-settings.google.com or mail.google.com, path /mail/vf-... (the path /mail/uf-... cancels a request). Anything
//     else is refused, and nothing of the mail reaches Telegram.
//   - The From address can be forged, so the text always says when to confirm and when not to.
//   - The code and the link are secrets: they are returned as message text only, never as a stored value or a log
//     field. The requesting account is masked.
// Sender and link paths were checked on 24 December 2026 in public reports of other projects that receive this mail (Google
// documents neither): some mails carry a code, some only the link. To be compared with the first real mail.

import { maskEmail } from '../agents/cards/index';
import type { RouteHandler, RouteMail } from './handlers';

export const GOOGLE_FORWARDING_SENDER = 'forwarding-noreply@google.com';
const LINK_HOSTS: ReadonlySet<string> = new Set(['mail-settings.google.com', 'mail.google.com']);
const LINK_PATH = /^\/mail\/vf-[A-Za-z0-9%._~\-[\]]{10,1000}$/;

/** The link when it is Google's confirmation link, rebuilt from its checked parts; else null. */
export function confirmationLink(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.search || url.hash) return null;
  return LINK_HOSTS.has(url.hostname) && LINK_PATH.test(url.pathname) ? `https://${url.hostname}${url.pathname}` : null;
}

export interface ForwardRequest {
  link: string;
  code: string | null;
  account: string | null;
}

export function readForwardRequest(mail: Pick<RouteMail, 'from_email' | 'subject' | 'text' | 'links'>): ForwardRequest | null {
  if (mail.from_email.trim().toLowerCase() !== GOOGLE_FORWARDING_SENDER) return null;
  const inText = [...mail.text.matchAll(/https:\/\/[^\s<>"')]+/g)].map((m) => m[0]);
  const links = new Set([...inText, ...mail.links.map((l) => l.href)].map(confirmationLink).filter((l): l is string => l !== null));
  if (links.size !== 1) return null;
  const code = /^\s*\(#(\d{6,12})\)/.exec(mail.subject ?? '')?.[1] ?? /\bcode\s*:\s*(\d{6,12})\b/i.exec(mail.text)?.[1] ?? null;
  const account = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/.exec(mail.subject ?? '')?.[0] ?? null;
  return { link: [...links][0], code, account };
}

export function forwardText(r: ForwardRequest): string {
  return [
    'Gmail asks: confirm a forwarding address?',
    '',
    `${r.account ? `The account ${maskEmail(r.account)}` : 'A Gmail account'} wants to forward its mail to the request mailbox.`,
    'Confirm ONLY if you added this address in Gmail yourself just now. If you did not, do not open the link: anybody can send such a mail.',
    '',
    ...(r.code ? [`Code: ${r.code}`] : []),
    `Link: ${r.link}`,
  ].join('\n');
}

export const forwardVerification: RouteHandler = {
  parse(mail) {
    const r = readForwardRequest(mail);
    return r ? { parsed: {}, count: 1, message: { type: 'forward_confirmation', text: forwardText(r) } } : null;
  },
};
