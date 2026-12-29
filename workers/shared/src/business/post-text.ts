// Plain text of public posts (leads from Reddit, Hacker News and alert mails). The sources send HTML entities (I&#x27;m,
// &#x2F;, sometimes encoded twice); the collectors store plain text, and whoever reads a lead passes it through plainLead(),
// because rows stored before 29 Dec 2026 still hold the codes. Pure; the server and the browser use it.
//
// Rules
//   - The result is text, never HTML: "&lt;b&gt;" becomes the four characters <b>. Show it as text only (React does, Telegram
//     messages about leads have no parse_mode), and pass it through neutralise() before a model reads it.
//   - Text that holds no code comes back unchanged, so decoding a second time does no harm.

// Named entities common in mail and posts; any other named entity is left as written.
const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', plusmn: '\u00b1', deg: '\u00b0', euro: '\u20ac',
  copy: '\u00a9', reg: '\u00ae', trade: '\u2122', times: '\u00d7', divide: '\u00f7', micro: '\u00b5', ndash: '\u2013',
  mdash: '\u2014', hellip: '\u2026', bull: '\u2022', middot: '\u00b7', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c',
  rdquo: '\u201d', laquo: '\u00ab', raquo: '\u00bb', sect: '\u00a7', para: '\u00b6', sup2: '\u00b2', sup3: '\u00b3',
  frac12: '\u00bd', frac14: '\u00bc', frac34: '\u00be', oslash: '\u00f8', Oslash: '\u00d8', auml: '\u00e4', Auml: '\u00c4',
  ouml: '\u00f6', Ouml: '\u00d6', uuml: '\u00fc', Uuml: '\u00dc', szlig: '\u00df', eacute: '\u00e9', Eacute: '\u00c9',
  egrave: '\u00e8', agrave: '\u00e0', aacute: '\u00e1', iacute: '\u00ed', oacute: '\u00f3', uacute: '\u00fa', ntilde: '\u00f1',
  ccedil: '\u00e7', aring: '\u00e5', Aring: '\u00c5', aelig: '\u00e6', AElig: '\u00c6',
};

/** Numbers that mean a Windows character, as every browser reads them (&#146; is an apostrophe). */
const WINDOWS: Record<number, string> = { 128: '\u20ac', 133: '\u2026', 145: '\u2018', 146: '\u2019', 147: '\u201c', 148: '\u201d', 149: '\u2022', 150: '\u2013', 151: '\u2014' };

/** No character of a text: control characters but tab and line ends, halves of a surrogate pair, out of range. */
const notText = (code: number): boolean => !(code <= 0x10ffff) || (code < 0x20 && ![9, 10, 13].includes(code)) || (code >= 0x7f && code < 0xa0) || (code >= 0xd800 && code <= 0xdfff);

/** One round: every entity becomes its character. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+[0-9]*);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return WINDOWS[code] ?? (notText(code) ? ' ' : String.fromCodePoint(code));
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, body) ? ENTITIES[body] : Object.prototype.hasOwnProperty.call(ENTITIES, body.toLowerCase()) ? ENTITIES[body.toLowerCase()] : whole;
  });
}

/** Twice encoded text (&amp;#x27;) needs a second round; the third is a margin. */
const ROUNDS = 3;

/** A text of a post without codes and without zero-width spaces (Reddit's editor writes &#x200B; for an empty line). */
export function plainPostText(text: string): string {
  let out = text;
  for (let i = 0; i < ROUNDS; i++) {
    const next = decodeEntities(out);
    if (next === out) break;
    out = next;
  }
  return out.replace(/\u200b/g, '');
}

/** The lead with title, text and author readable; everything else, and a field that is no text, as it is. */
export function plainLead<T extends object>(lead: T): T {
  const out: Record<string, unknown> = { ...(lead as Record<string, unknown>) };
  for (const key of ['title', 'body', 'author']) if (typeof out[key] === 'string') out[key] = plainPostText(out[key] as string);
  return out as T;
}
