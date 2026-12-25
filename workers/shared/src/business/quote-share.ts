// A quote shared with a colleague by a read-only link (flag portal.quote_share, roadmap WP 9.4). Pure: what the shared
// page may show, and when. Used by the RPCs (data/rpc/quote-share.ts), the page (workers/ops/src/quote-share/page.ts) and,
// for its constants, by the portal.
//
//   address    <QUOTE_SHARE_PATH>?lang=<xx>#<token>. The token stands behind '#': a browser never sends that part, so it
//              reaches no request log, referrer, preview robot or statistic. The page puts it into the body of a POST.
//   token      32 random bytes; quote_shares holds tokenHash(token) only. Its table and its hash prefix are its own, so
//              it opens nothing else, and no other token (sign-in, answer, upload) opens a shared quote.
//   one link   per request: a new one replaces the old one; switching off deletes the row
//   ends       with the last valid day of the quote. A quote sent by hand has no stored validity: OFFER_VALID_DAYS after
//              the link was made
//
// What the page shows
//   open       the quote as it was shared: number, parts, quantities, prices without VAT, choices, documents, validity
//   accepted   one sentence, no prices: the order is between the customer and us
//   closed     one sentence, no prices: declined or withdrawn, a new version, or changed quantities, prices or shipping
//   nothing    404 for every other token: unknown, expired, switched off, replaced link, deleted request, flag off
//
// Rules
//   - sharedQuote() names every field that leaves the server. A new column of rfqs or a new key in a part, a pricing line or
//     an option is not on the page until somebody adds it here and to the list in the test.
//   - Never: company, names, addresses, VAT number, notes, the customer's own reference, files and file names, costs and
//     margins, partner data, target price, other quotes. VAT is not shown because it says who and where the customer is.
//   - Part names and materials are free text of customer and staff. A text with an address, a phone number or the customer's
//     name in it is left out (customerDataIn, customer-data.ts), as is a name that is a file name. This is a help, not a
//     proof; the customer is told before he makes the link that whoever has it sees the parts.
//   - No link for a request with a non-disclosure agreement (WP 2.5): who may see the quote was agreed between two parties,
//     and a link can be passed on to anybody.

import { sha256Hex } from '../sha256';
import { customerDataIn, customerNames } from './customer-data';
import { docOfPart, type QualityDoc } from './quality-docs';
import { isSurcharge, roundMoney, type OfferLine, type QuoteSpeed } from './quote-options';

export const QUOTE_SHARE_FLAG = 'portal.quote_share' as const;
export const QUOTE_SHARE_PATH = '/quote/shared';
/** On every answer the page's script may show; without it the answer came from something in between. */
export const QUOTE_SHARE_HEADER = 'X-Shared-Quote';
export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** The stored form of a token. The prefix keeps it apart from the hash of every other kind of token. */
export const tokenHash = (token: string): Promise<string> => sha256Hex(`quote-share:${token}`);

export interface SharedOption { qty: number; speed: QuoteSpeed; unit_price: number; line_total: number; days: number }

export interface SharedLine {
  /** 'part', the document of a quality document line, or the minimum order surcharge. */
  kind: 'part' | 'surcharge' | QualityDoc;
  /** null: the page says "Part <n>". */
  name: string | null;
  /** Process, sheet thickness, material, finish and tolerance as stored, those that are known. */
  specs: string[];
  /** Sheet thickness in mm. */
  thickness: string | null;
  quantity: number;
  unit_price: number;
  total_price: number;
  /** Only for a part with something to choose. */
  options?: SharedOption[];
}

export interface SharedQuote {
  state: 'open';
  number: string | null;
  currency: string;
  /** Last valid day; null for a quote without a stored validity. */
  valid_until: string | null;
  lines: SharedLine[];
  subtotal: number;
  /** null: none on the request. */
  shipping: number | null;
  total_net: number;
  /** Only while a choice can fall below it. */
  min_order_value: number | null;
}

export type SharedAnswer = SharedQuote | { state: 'accepted' | 'closed' };

type Row = Record<string, unknown>;

/** The fields of a request this file reads. */
export interface SharedRequest {
  rfq_number?: unknown;
  currency?: unknown;
  shipping_cost?: unknown;
  company_name?: unknown;
  contact_first_name?: unknown;
  contact_last_name?: unknown;
}

const TEXT_MAX = 120;
/** So much of a text is read: the part shown, and enough behind it to see an address or a name that begins in it. The
 *  customer writes these texts in any length, and everybody with the link has them read again. */
const READ_MAX = 400;
const FILE_NAME_RE = /\.(?:step|stp|stl|iges|igs|dxf|dwg|pdf|jpe?g|png|webp|heic|tiff?|gif|zip|sldprt|sldasm|slddrw|ipt|iam|idw|f3d|x_t|x_b|3mf|obj|glb|gltf|prt|catpart|xlsx?|docx?)\b/i;

const amount = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : 0;
  return Number.isFinite(n) ? n : 0;
};

/** One line of plain text without the customer in it, or null. */
function safeText(v: unknown, names: readonly string[]): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim().slice(0, READ_MAX);
  if (!s || FILE_NAME_RE.test(s) || customerDataIn(s, names) !== null) return null;
  return s.length > TEXT_MAX ? `${s.slice(0, TEXT_MAX - 1)}…` : s;
}

/** The lines "Label: value" of a stored description that say what the part is. */
const LABELS: Readonly<Record<string, 'process' | 'material' | 'treatment' | 'tolerance' | 'thickness'>> = {
  process: 'process', 'manufacturing process': 'process', material: 'material', 'surface treatment': 'treatment', treatment: 'treatment',
  finishing: 'treatment', tolerance: 'tolerance', tolerances: 'tolerance', thickness: 'thickness',
};

/** Process, material, finish, tolerance and thickness of a part, as the portal reads them (QuoteDetailPage specsOf). */
function specsOf(part: Row): Partial<Record<(typeof LABELS)[string], string>> {
  const ov = part.original_values as Row | null | undefined;
  if (ov && typeof ov === 'object') {
    const s = (k: string): string | undefined => (typeof ov[k] === 'string' && ov[k] ? (ov[k] as string) : undefined);
    const treatment = s('surfaceTreatmentLabel') ?? s('surfaceTreatment');
    return {
      process: s('processLabel') ?? s('process'),
      material: [s('materialLabel') ?? s('material'), s('materialSubtypeLabel') ?? s('materialSubtype')].filter(Boolean).join(' ') || undefined,
      treatment: treatment === 'none' ? undefined : treatment,
      tolerance: s('toleranceLabel') ?? s('tolerance'),
      thickness: s('thickness'),
    };
  }
  const out: Partial<Record<(typeof LABELS)[string], string>> = {};
  for (const line of String(part.description ?? '').split('\n')) {
    const at = line.indexOf(':');
    const key = at > 0 ? LABELS[line.slice(0, at).trim().toLowerCase()] : undefined;
    const value = line.slice(at + 1).trim();
    if (key && value) out[key] = value;
  }
  return out;
}

function sharedLine(part: Row, names: readonly string[], offered: OfferLine | undefined): SharedLine {
  const doc = docOfPart(part);
  const kind = doc ?? (isSurcharge(part) ? 'surcharge' : 'part');
  const specs = kind === 'part' ? specsOf(part) : {};
  // "Part 1 RFQ-01022026-1-1" is the name every part of the form gets: the page says "Part 1" in its own language.
  const ownName = kind === 'part' && !/^Part \d+(?: (?:RFQ|ORD)-[\d-]+)?$/.test(String(part.product_name ?? '')) ? safeText(part.product_name, names) : null;
  const thickness = /^\d{1,3}(?:[.,]\d{1,3})?(?=\s*(?:mm\s*)?$)/i.exec(String(specs.thickness ?? '').trim())?.[0] ?? null;
  return {
    kind,
    name: ownName,
    specs: [specs.process, specs.material, specs.treatment, specs.tolerance].map((s) => safeText(s, names)).filter((s): s is string => s !== null),
    thickness,
    quantity: amount(part.quantity),
    unit_price: roundMoney(amount(part.unit_price)),
    total_price: roundMoney(amount(part.total_price)),
    ...(offered && offered.options.length > 1
      ? { options: offered.options.map((o) => ({ qty: o.qty, speed: o.speed, unit_price: o.unit_price, line_total: o.line_total, days: o.days })) }
      : {}),
  };
}

/** Everything a shared page shows of an open quote. `offer`: the options on offer (rpc/quote-choice.ts publicOptions). */
export function sharedQuote(rfq: SharedRequest, parts: readonly Row[], validUntil: string | null, offer: { lines: OfferLine[]; min_order_value: number | null } | null): SharedQuote {
  const text = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  const names = customerNames({ company: text(rfq.company_name), first_name: text(rfq.contact_first_name), last_name: text(rfq.contact_last_name) });
  const lines = parts.map((p) => sharedLine(p, names, offer?.lines.find((l) => l.part_id !== null && l.part_id === p.id)));
  const subtotal = roundMoney(parts.reduce((s, p) => s + amount(p.total_price), 0));
  const shipping = amount(rfq.shipping_cost) > 0 ? roundMoney(amount(rfq.shipping_cost)) : null;
  return {
    state: 'open',
    number: /^[A-Z]{3}-[\d-]{3,40}$/.test(String(rfq.rfq_number ?? '')) ? String(rfq.rfq_number) : null,
    currency: /^[A-Z]{3}$/.test(String(rfq.currency ?? '')) ? String(rfq.currency) : 'EUR',
    valid_until: validUntil,
    lines,
    subtotal,
    shipping,
    total_net: roundMoney(subtotal + (shipping ?? 0)),
    min_order_value: offer?.min_order_value ?? null,
  };
}

/** What makes a quote the one that was shared: its version, and quantity and price of every line. Names may be corrected. */
export function quoteMark(quoteId: string | null, parts: readonly Row[], shipping: unknown): Promise<string> {
  return sha256Hex(JSON.stringify([quoteId, parts.map((p) => [String(p.id ?? ''), amount(p.quantity), amount(p.unit_price), amount(p.total_price)]), amount(shipping)]));
}
