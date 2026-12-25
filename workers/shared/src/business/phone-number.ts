// The one rule for a telephone number a person entered in a switch: call button (roadmap WP 5.2), telephone assistant
// (WP 5.1) and WhatsApp link (WP 9.1). Pure and without imports, because the React pages load it too.

/** The number as "+302100000000", or null. Spaces and brackets of a number typed by a person are ignored. "(0)" is no
 *  number: most countries leave that zero out when called from abroad, Italy dials it, so the person has to say which.
 *  "+266696687" is "anonymous" on a keypad: networks send it for a hidden number. */
export function phoneNumber(v: unknown): string | null {
  const n = typeof v === 'string' && !/\(\s*0\s*\)/.test(v) ? v.replace(/[\s()/.-]/g, '') : '';
  return /^\+[1-9]\d{6,14}$/.test(n) && n !== '+266696687' ? n : null;
}
