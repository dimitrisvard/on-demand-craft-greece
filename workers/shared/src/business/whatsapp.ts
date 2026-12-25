// The link "Chat on WhatsApp" (roadmap WP 9.1): what the flag site.whatsapp_link means. Pure; read by microns-site (head of
// the page and contact page) and by the React pages.
//
//   whatsappNumber(v)          the number as typed in the switch -> "441632960011" (as wa.me wants it), or null
//   whatsappHref(number, text) https://wa.me/<number>?text=<first line>
//
// Rules
//   - The number is the one a person entered in the switch. There is no default and it stands nowhere in the repository.
//   - Accepted are the numbers phoneNumber() of the call button accepts (business/call-button.ts, WP 5.2, on another branch when
//     this was written; once both are together, whatsappNumber() can call it). A test holds the rules.
//   - The first line is a fixed text of the page language. No address of a page, no name and nothing a visitor typed goes in.
//   - A plain link: nothing is loaded from or sent to Meta before the click.
// Form of the link (help page "How to use click to chat", faq.whatsapp.com/5913398998672934, read 25 Dec 2026 through a search
// engine, because the page itself did not load): full international number without plus, brackets and dashes; text URL-encoded.

export const WHATSAPP_FLAG = 'site.whatsapp_link';

/** "+266696687" is what telephone networks send for "anonymous". "(0)" is not dialled from abroad, so it is refused. */
export function whatsappNumber(v: unknown): string | null {
  const n = typeof v === 'string' && !/\(\s*0\s*\)/.test(v) ? v.replace(/[\s()/.-]/g, '') : '';
  return /^\+[1-9]\d{6,14}$/.test(n) && n !== '+266696687' ? n.slice(1) : null;
}

export const whatsappHref = (number: string, text: string): string => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
