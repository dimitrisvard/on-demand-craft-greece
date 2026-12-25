// Personal data a visitor types into the chat (roadmap WP 3.2): e-mail addresses and telephone numbers are looked for and
// replaced before the text reaches the search, the model or the database. An address is stored only through contact.ts,
// after the visitor's yes.
//
// Rules
//   - Recognition is never complete: a number written in words or in an unusual form stays in the text, as do names and
//     postal addresses. The retention period covers them. No text may promise that such data is always removed.
//   - A run of 8 or more digits, solid or in groups, counts as a telephone number unless it is clearly something else: a
//     quantity with a unit, a decimal, a thousands group, a date, a range or a list. In doubt it is replaced.
//   - After a word such as "tel" or "call" 6 digits are enough.

const EMAIL = /[\p{L}\p{N}._%+'-]+\s?(?:@|\(at\)|\[at\])\s?[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu;
/** Digits with at most three separators between two of them, on one line. */
const DIGITS = /(?<![\p{L}\d]|\d[.,])(?:\+[^\S\n]?)?\(?\d(?:[^\S\n]|[().\/\-\u2010-\u2015]){0,3}(?:\d(?:[^\S\n]|[().\/\-\u2010-\u2015]){0,3})*\d/gu;
const PHONE_WORD = /(?<!\p{L})(?:tel|telefon\p{L}*|teléfono|telefono|telefone|téléphone|telephone|puhelin\p{L}*|phone|mobil\p{L}*|móvil|cell\p{L}*|cellulare|handy\p{L}*|gsm|whatsapp|fax|call|ruf\p{L}*|anruf\p{L}*|appel\p{L}*|llám\p{L}*|llam\p{L}*|chiam\p{L}*|bel|zadzwo\p{L}*|dzwo\p{L}*|ligu\p{L}*|soita\p{L}*|hív\p{L}*|zavol\p{L}*|volej\p{L}*|τηλ\p{L}*|κιν[ηή]τ\p{L}*|καλ[εέ]σ\p{L}*|π[αά]ρ(?:ε|τε))[^\p{L}\d]{1,4}(?:\p{L}+[^\p{L}\d]{1,3}){0,3}$/iu;
/** What follows a quantity. Not "in", "a", "w" or "v": they are words ("601 234 567 in the evening"). */
const UNIT = /^[^\S\n]?(?:[x×*%°€$£]|(?:mm|cm|dm|m|km|µm|μm|um|nm|kg|g|mg|n|kn|pa|kpa|mpa|gpa|bar|hrc|hb|hv|hz|khz|rpm|kw|°c|eur|euros?|usd|pcs|pieces?|parts?|units?|stück|stk|st|teile\p{L}*|pièces?|piezas?|pezzi|pz|stuks|szt|sztuk|części|peças?|delar|kpl|db|darab|ks|kusů|χιλ\p{L}*|τεμ\p{L}*|κομμ[αά]τ\p{L}*|τμχ|ευρώ)(?!\p{L}))/iu;

function isPhone(raw: string, before: string, after: string): boolean {
  const s = raw.trim();
  const groups: string[] = s.match(/\d+/g) ?? [];
  const first = groups[0] ?? '';
  const n = groups.join('').length;
  if (/^\+/.test(s) || /^\(?00/.test(s)) return n >= 7;
  // "1 234,50", "12345678.5": a decimal.
  if (/^[.,]\d/.test(after)) return false;
  // "0.005 / 0.010", "1.4301", "12.5 - 12.75"
  if (/(?<!\d)\d\.\d/.test(s) || /\.\d(?!\d)/.test(s)) return false;
  if (PHONE_WORD.test(before) && n >= 6) return true;
  if (/^\(?0\d/.test(s) && !/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(s)) return n >= 7;
  if (n < 8) return false;
  // Dates, "1000-2000", "6061/7075", "304/316/430", "10 - 20 - 30 - 40"
  if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(s) || /^\d{4}[./-]\d{1,2}[./-]\d{1,2}$/.test(s)) return false;
  if (/^\d{4}(?:\s?[\/\-\u2010-\u2015]\s?\d{4})+$/.test(s) || /^\d{4}(?: \d{4}){2,}$/.test(s) || (s.match(/\//g) ?? []).length > 1 || (s.match(/\s[-\u2010-\u2015]\s/g) ?? []).length > 1) return false;
  if (UNIT.test(after)) {
    // "601 234 567 10 pieces": the quantity is the last group only.
    const rest = /^(.*\d)[^\d]+\d+$/.exec(s)?.[1];
    return rest !== undefined && groups.length > 3 && isPhone(rest, before, '');
  }
  // "12 345 678", "100.000.000"
  if (/^\d{1,3}(?:[ .]\d{3})+$/.test(s) && (first.length < 3 || groups.at(-1) === '000')) return false;
  return !(first.length === 1 && n > 12 && groups.every((g) => g.length < 3));
}

export function redact(text: string): { text: string; email: boolean } {
  let email = false;
  const out = text
    .replace(EMAIL, () => {
      email = true;
      return '[e-mail]';
    })
    .replace(DIGITS, (m: string, offset: number, all: string) => (isPhone(m, all.slice(Math.max(0, offset - 60), offset), all.slice(offset + m.length)) ? '[phone]' : m));
  return { text: out, email };
}

/** The visitor's text without control characters and with single line breaks. */
export const cleanMessage = (v: string): string => v.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{2,}/g, '\n').trim();
