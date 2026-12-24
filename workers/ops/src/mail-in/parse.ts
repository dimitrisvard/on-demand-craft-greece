// MIME parsing of stored inbound mail (raw MIME from R2), shared by the intake Workflow and the reply consumer.
// Header values and text are returned for the agent steps; nothing here is logged.
//
// Rules
//   - postal-mime parses the message; attachments come back as bytes, numbered n = 1, 2, ... in message order.
//   - The plain-text part is the body; a message with an HTML part only gets its text from htmlToText(): scripts,
//     styles and comments dropped, block elements become line breaks, entities decoded. HTML is never kept or
//     rendered (the dashboard shows text only).
//   - Message ids keep their angle brackets and case (trimmed); References is split into at most 100 <...> ids.
//   - Header values used for rules (Auto-Submitted, Precedence, List-Id, Content-Type) are returned as they are,
//     trimmed; every Authentication-Results instance is returned top to bottom.
//   - automatic names the header that says no person wrote the mail (automaticHeader() below): nothing may answer such a
//     mail by itself (mail loops, RFC 3834).
//   - An attachment is 'inline' (a signature or logo, left out of RFQ files, CAD jobs and the model input) only when
//     it is an image of at most INLINE_LOGO_MAX_BYTES whose Content-ID the HTML part references (cid:). The
//     Content-Disposition decides nothing: mail clients send PDFs, drawings and photos inline as well.

import PostalMime from 'postal-mime';

export type AttachmentKind = 'step' | 'dxf' | 'stl' | 'pdf' | 'image' | 'zip' | 'other';

export interface ParsedHeaders {
  message_id: string | null;
  in_reply_to: string | null;
  references: string[];
  from_email: string | null;
  from_name: string | null;
  to: string[];
  subject: string | null;
  date: string | null;
  auto_submitted: string | null;
  precedence: string | null;
  list_id: string | null;
  content_type: string | null;
  /** The mail names an earlier recipient (X-Forwarded-*, Resent-*), as an automatic forward does. No trust in it. */
  forwarded?: boolean;
  /** Why no automatic mail may answer this one (automaticHeader()); null = no such header. */
  automatic?: string | null;
  /** Every Authentication-Results value, top to bottom. */
  authentication_results?: string[];
}

export interface ParsedAttachment {
  /** 1-based position in the message. */
  n: number;
  filename: string;
  mime: string;
  size: number;
  content: ArrayBuffer;
  /** A signature or logo: a small image referenced by Content-ID from the HTML part (see the rules above). */
  inline?: boolean;
}

export interface ParsedMail {
  headers: ParsedHeaders;
  /** Plain text body (HTML converted to text when there is no plain part). */
  text: string;
  /** True when text was derived from the HTML part. */
  from_html: boolean;
  attachments: ParsedAttachment[];
  /** http(s) links of the HTML part (untrusted); empty unless parseMime() was asked for them. */
  links: MailLink[];
}

export interface MailLink {
  href: string;
  text: string;
}

const MAX_LINKS = 200;
/** Bounds of htmlLinks(), in characters: the HTML read, one <a ...> tag, the HTML between <a> and </a>. */
const MAX_LINK_HTML = 1_000_000;
const MAX_LINK_TAG = 4096;
const MAX_LINK_TEXT = 2000;

export const MAX_REFERENCES = 100;
/** Largest image treated as a signature or logo when the HTML part references it by Content-ID. */
export const INLINE_LOGO_MAX_BYTES = 64 * 1024;

/** A Content-ID or cid: reference without angle brackets, URL escapes decoded, lower case. */
function normaliseCid(value: string): string {
  let v = value.trim().replace(/^<|>$/g, '');
  try {
    v = decodeURIComponent(v);
  } catch {
    // keep the value as written
  }
  return v.toLowerCase();
}

/** Content-IDs the HTML part references (cid:...). */
export function cidReferences(html: string | null | undefined): Set<string> {
  const refs = new Set<string>();
  for (const m of String(html ?? '').matchAll(/\bcid:([^"'\s)>]+)/gi)) refs.add(normaliseCid(m[1]));
  return refs;
}

/** True for a signature or logo (see the rules above). */
export function isInlineLogo(a: { mime: string; size: number; contentId?: string | null }, refs: ReadonlySet<string>): boolean {
  if (!a.mime.startsWith('image/') || a.size > INLINE_LOGO_MAX_BYTES || !a.contentId) return false;
  return refs.has(normaliseCid(a.contentId));
}

/** Message ids of a References / In-Reply-To value: the <...> tokens in order, at most `max`. */
export function messageIdTokens(value: string | null | undefined, max = MAX_REFERENCES): string[] {
  const out: string[] = [];
  for (const match of String(value ?? '').matchAll(/<[^<>\s]+>/g)) {
    if (out.length >= max) break;
    out.push(match[0]);
  }
  return out;
}

// Named entities common in business mail; any other named entity is left as written.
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

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    }
    return ENTITIES[body] ?? ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** replace() for a pattern that ends with `end`: only up to the last `end`, so that tags that never end cost no time. */
function replaceUpTo(html: string, end: string, pattern: RegExp, by: string): string {
  const stop = html.lastIndexOf(end);
  return stop < 0 ? html : html.slice(0, stop + end.length).replace(pattern, by) + html.slice(stop + end.length);
}

/** Each <script>, <style>, <head> and <title> element becomes a space; one that is never closed stays as written. */
function dropElements(html: string): string {
  const open = /<(script|style|head|title)\b/gi;
  const unclosed = new Set<string>();
  let out = '';
  let done = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const name = m[1].toLowerCase();
    if (unclosed.has(name)) continue;
    const close = new RegExp(`</${name}\\s*>`, 'gi');
    close.lastIndex = open.lastIndex;
    if (!close.test(html)) {
      unclosed.add(name);
      continue;
    }
    out += `${html.slice(done, m.index)} `;
    done = open.lastIndex = close.lastIndex;
  }
  return out + html.slice(done);
}

/** Plain text of an HTML body (never used as HTML). Its time grows with the length only: the mail is untrusted. */
export function htmlToText(html: string): string {
  const lines = replaceUpTo(
    dropElements(replaceUpTo(html, '-->', /<!--[\s\S]*?-->/g, ' '))
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|table|blockquote|pre)\s*>/gi, '\n'),
    '>',
    /<(p|div|li|tr|h[1-6]|table|blockquote|pre)\b[^>]*>/gi,
    '\n',
  ).replace(/<\/t[dh]\s*>/gi, ' ');
  return decodeEntities(replaceUpTo(lines, '>', /<[^>]+>/g, ''))
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The http(s) links of an HTML part with their plain text, at most MAX_LINKS. One pass over untrusted HTML of at most
 * MAX_LINK_HTML characters: its time grows with the length only, also with tags that never end. The text of a link ends
 * at </a> or at the next <a>; a last link without either is left out.
 */
export function htmlLinks(input: string | null | undefined): MailLink[] {
  const html = String(input ?? '').slice(0, MAX_LINK_HTML);
  const out: MailLink[] = [];
  const tags = /<(\/?)a(?=[\s>])/gi;
  let open: { href: string; from: number } | null = null;
  for (let m = tags.exec(html); m && out.length < MAX_LINKS; m = tags.exec(html)) {
    if (open) {
      let text = html.slice(open.from, Math.min(m.index, open.from + MAX_LINK_TEXT));
      if (text.lastIndexOf('<') > text.lastIndexOf('>')) text = text.slice(0, text.lastIndexOf('<'));
      out.push({ href: open.href, text: htmlToText(text).replace(/\s+/g, ' ') });
      open = null;
    }
    if (m[1]) continue;
    const tag = html.slice(m.index, m.index + MAX_LINK_TAG);
    const end = tag.indexOf('>');
    tags.lastIndex = m.index + (end < 0 ? tag.length : end + 1);
    if (end < 0) continue;
    const attr = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag.slice(0, end));
    const href = decodeEntities(attr?.[1] ?? attr?.[2] ?? '').trim();
    if (/^https?:\/\//i.test(href)) open = { href, from: tags.lastIndex };
  }
  return out;
}

function headerValue(headers: Array<{ key: string; value: string }>, key: string): string | null {
  const hit = headers.find((h) => h.key === key);
  const value = hit?.value?.trim();
  return value ? value : null;
}

/**
 * The first header that says the mail came from a program or a list; every instance of a header counts. Auto-Submitted
 * other than 'no' (RFC 3834), any Precedence of bulk, junk, list or auto-reply, a list header, X-Auto-Response-Suppress
 * other than 'none', an empty Return-Path (a bounce), a delivery report. Null when none does.
 */
export function automaticHeader(headers: ReadonlyArray<{ key: string; value: string }>): string | null {
  for (const h of headers) {
    const value = h.value.trim().toLowerCase();
    switch (h.key) {
      case 'auto-submitted':
        if (value.split(/[\s;(]/)[0] !== 'no') return 'auto_submitted';
        break;
      case 'precedence':
        if (/^(bulk|junk|list|auto[_-]?reply)\b/.test(value)) return 'precedence';
        break;
      case 'x-auto-response-suppress':
        if (value && value !== 'none') return 'auto_response_suppress';
        break;
      case 'x-autoreply':
      case 'x-autorespond':
      case 'x-autoresponder':
        if (value !== 'no') return 'auto_reply_header';
        break;
      case 'return-path':
        if (value === '<>') return 'empty_return_path';
        break;
      case 'content-type':
        if (/^multipart\/report\b/.test(value)) return 'delivery_report';
        break;
      default:
        if (h.key.startsWith('list-')) return 'list';
    }
  }
  return null;
}

function toArrayBuffer(content: ArrayBuffer | Uint8Array | string): ArrayBuffer {
  if (typeof content === 'string') return new TextEncoder().encode(content).buffer as ArrayBuffer;
  if (content instanceof ArrayBuffer) return content;
  return content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer;
}

export async function parseMime(raw: ArrayBuffer | Uint8Array, o: { links?: boolean } = {}): Promise<ParsedMail> {
  const email = await PostalMime.parse(raw, { attachmentEncoding: 'arraybuffer' });
  const headers = email.headers ?? [];
  const from = email.from && 'address' in email.from && email.from.address ? email.from : null;
  const to: string[] = [];
  for (const addr of email.to ?? []) {
    if (addr.address) to.push(addr.address);
    else for (const member of addr.group ?? []) if (member.address) to.push(member.address);
  }
  const plain = typeof email.text === 'string' ? email.text.trim() : '';
  const fromHtml = !plain && typeof email.html === 'string' && email.html.trim() !== '';
  const text = fromHtml ? htmlToText(email.html as string) : plain;
  const refs = cidReferences(email.html);
  const attachments: ParsedAttachment[] = (email.attachments ?? []).map((a, i) => {
    const content = toArrayBuffer(a.content);
    const mime = (a.mimeType || 'application/octet-stream').toLowerCase();
    return {
      n: i + 1,
      filename: a.filename ?? `attachment-${i + 1}`,
      mime,
      size: content.byteLength,
      content,
      inline: isInlineLogo({ mime, size: content.byteLength, contentId: a.contentId }, refs),
    };
  });
  return {
    headers: {
      message_id: email.messageId?.trim() || null,
      in_reply_to: messageIdTokens(email.inReplyTo, 1)[0] ?? (email.inReplyTo?.trim() || null),
      references: messageIdTokens(email.references),
      from_email: from?.address ?? null,
      from_name: from?.name?.trim() || null,
      to,
      subject: email.subject ?? null,
      date: email.date ?? null,
      auto_submitted: headerValue(headers, 'auto-submitted'),
      precedence: headerValue(headers, 'precedence'),
      list_id: headerValue(headers, 'list-id'),
      content_type: headerValue(headers, 'content-type'),
      forwarded: headers.some((h) => /^(x-forwarded-(to|for)|resent-(from|to))$/.test(h.key)),
      automatic: automaticHeader(headers),
      authentication_results: headers.filter((h) => h.key === 'authentication-results').map((h) => h.value),
    },
    text,
    from_html: fromHtml,
    attachments,
    links: o.links ? htmlLinks(email.html) : [],
  };
}
