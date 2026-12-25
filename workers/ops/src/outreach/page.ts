// Reading a company's own web page (roadmap WP 6.2): its text without menus, its language, its general mail address and the
// links to its contact page. Pure; one pass over the page, so a hostile page cannot make it slow.
//
// Rules
//   - Only general business addresses are taken (GENERAL_BOXES: info@, purchasing@), on the company's own domain. An address
//     that can name a person is never read into a result.
//   - The text is untrusted. It is used as data for the model and to check a quote against, nothing else.

import { companyDomain, registrableDomain } from '../../../shared/src/business/company-domain';

/** In order of preference. */
export const GENERAL_BOXES = [
  'purchasing', 'procurement', 'buying', 'achats', 'inkop', 'ostot', 'osto', 'einkauf', 'inkoop', 'zakupy', 'acquisti', 'compras', 'innkjop', 'indkob', 'beszerzes', 'nakup',
  'info', 'contact', 'kontakt', 'office', 'mail', 'post', 'hello', 'hej', 'firmapost', 'toimisto', 'accueil', 'bureau', 'biuro', 'enquiries', 'enquiry', 'sales', 'myynti', 'commercial',
] as const;

/** Content of these elements says nothing about the company. */
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'svg', 'nav', 'header', 'footer', 'form', 'select', 'button', 'iframe', 'title']);
/** The same without the page frame: addresses are often in the footer. */
const SKIP_FOR_MAIL = new Set(['script', 'style', 'noscript', 'template', 'svg']);
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'cite', 'code', 'em', 'font', 'i', 'mark', 'small', 'span', 'strong', 'sub', 'sup', 'u', 'wbr']);
const CONTACT = /contact|kontakt|yhtey|ota-yhtey|impressum|imprint|mentions-legales|om-oss|about|a-propos|qui-sommes/i;
const LINKS_MAX = 400;

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', ndash: '\u2013', mdash: '\u2014', rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c', hellip: '\u2026', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç', ecirc: 'ê', auml: 'ä', ouml: 'ö', uuml: 'ü', aring: 'å', szlig: 'ß', Eacute: 'É', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', Aring: 'Å' };

export function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z]{2,8}));/g, (all, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (name) return ENTITIES[name] ?? all;
    const n = dec ? Number(dec) : parseInt(hex as string, 16);
    return n > 31 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : ' ';
  });
}

/** Text of the page, one line per block; `onTag` sees every opening tag. */
function walk(html: string, skip: ReadonlySet<string>, onTag?: (name: string, tag: string) => void): string {
  const lower = html.toLowerCase();
  const out: string[] = [];
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf('<', at);
    if (open < 0) {
      out.push(html.slice(at));
      break;
    }
    out.push(html.slice(at, open));
    if (lower.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open + 4);
      at = end < 0 ? html.length : end + 3;
      continue;
    }
    // "3 < 5": no tag. Decided before the end of the tag is searched, or a page full of "<" would be read again for each.
    if (!/[a-z!/?]/.test(lower[open + 1] ?? '')) {
      out.push('<');
      at = open + 1;
      continue;
    }
    const close = html.indexOf('>', open);
    if (close < 0) break;
    const name = /^<\/?([a-z][a-z0-9-]*)/.exec(lower.slice(open, Math.min(close, open + 40)))?.[1] ?? '';
    at = close + 1;
    if (!name) continue;
    if (lower[open + 1] !== '/') {
      onTag?.(name, html.slice(open, Math.min(close + 1, open + 4_000)));
      if (skip.has(name) && html[close - 1] !== '/') {
        const end = lower.indexOf(`</${name}`, at);
        at = end < 0 ? html.length : end;
      }
    }
    out.push(INLINE.has(name) ? '' : '\n');
  }
  return decodeEntities(out.join(''))
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

const attribute = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
};

export interface PageFacts {
  /** Main text, one line per block. */
  text: string;
  /** `lang` of the page in lower case, first part only. */
  language: string | null;
  /** The best general address on the company's own domain. */
  email: string | null;
  /** Contact pages on the same domain, at most two. */
  contact_links: string[];
}

export function readPage(html: string, url: string): PageFacts {
  const domain = registrableDomain(new URL(url).hostname);
  let language: string | null = null;
  const mails: string[] = [];
  const links = new Set<string>();
  let seen = 0;
  const everything = walk(html, SKIP_FOR_MAIL, (name, tag) => {
    if (name === 'html') language = attribute(tag, 'lang')?.toLowerCase().split(/[-_]/)[0] || null;
    if (name !== 'a' || ++seen > LINKS_MAX) return;
    const href = attribute(tag, 'href');
    if (!href) return;
    if (/^mailto:/i.test(href)) {
      mails.push(href.slice(7).split('?')[0]);
      return;
    }
    if (!CONTACT.test(href) || links.size >= 2) return;
    try {
      const target = new URL(href, url);
      target.hash = '';
      if (/^https?:$/.test(target.protocol) && registrableDomain(target.hostname) === domain && target.href !== url) links.add(target.href);
    } catch {
      // Not an address.
    }
  });
  mails.push(...(everything.match(/[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){1,5}/g) ?? []));
  return { text: walk(html, SKIP), language, email: generalAddress(mails, domain), contact_links: [...links] };
}

/** The general address of the list that comes first in GENERAL_BOXES, or null. */
export function generalAddress(addresses: readonly string[], domain: string | null): string | null {
  const own = addresses.map((a) => a.trim().toLowerCase()).filter((a) => /^[a-z]+@[a-z0-9.-]+$/.test(a) && domain !== null && companyDomain(a) === domain);
  for (const box of GENERAL_BOXES) {
    const hit = own.find((a) => a.startsWith(`${box}@`));
    if (hit) return hit;
  }
  return null;
}
