// Personal data a visitor types into the chat (roadmap WP 3.2): e-mail addresses and telephone numbers are replaced
// before the text reaches the search, the model or the database. An address is stored only through contact.ts, after the
// visitor's yes. Names and addresses cannot be recognised for sure; the retention period covers them.

const EMAIL = /[\p{L}\p{N}._%+'-]+\s?(?:@|\(at\)|\[at\])\s?[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu;
const PHONE = /(?<![\p{L}\d.,])(?:\+|00)\s?\d(?:[\s().\/-]{0,2}\d){6,14}(?!\d)|(?<![\p{L}\d.,])\(?0\d(?:[\s()\/-]{0,2}\d){7,12}(?![\d.,]\d)/gu;

export function redact(text: string): { text: string; email: boolean } {
  let email = false;
  const out = text
    .replace(EMAIL, () => {
      email = true;
      return '[e-mail]';
    })
    .replace(PHONE, '[phone]');
  return { text: out, email };
}

/** The visitor's text without control characters and with single line breaks. */
export const cleanMessage = (v: string): string => v.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{2,}/g, '\n').trim();
