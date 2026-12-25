// The quote tool for AI assistants (roadmap WP 9.2): the one tool of the public MCP endpoint, what it may be given and
// how such a request is written down. Pure; used by microns-site (src/api/assistant-mcp.ts), microns-ops
// (src/assistant-quote/), the capabilities page (middleware/capabilities.ts) and the dashboard (only the mark).
//
// Rules
//   - The person's words come through a third party, so nothing here is proven: not the address, not the text, not the
//     link. The address gets no mail from us until a person has looked (data-plane/rfq-notify.ts, hint `assistant`).
//   - Values are cleaned the same way on both sides. What does not fit is refused with a sentence the assistant can act
//     on; the sentence never repeats a value and never says whether an address is known.
//   - The link is text. No code opens it: it is stored below a warning (assistantNote) and shown to staff as plain text.
//   - Every stored text begins with ASSISTANT_MARK, so a reader, and a model that later gets the text in its data block,
//     sees where it came from.
//   - No field for a consent: the tool cannot order news, accept terms or place an order.

import { cleanNdaEmail } from './nda';
import { companyDomain, domainKind } from './company-domain';

export const QUOTE_TOOL = 'request_quote';
/** Path on microns-site. */
export const ASSISTANT_MCP_PATH = '/api/assistants/mcp';
export const ASSISTANT_CHANNEL = 'ai_assistant';
export const ASSISTANT_LIMITS = Object.freeze({ email: 254, description_min: 20, description: 4000, description_links: 3, quantity: 1_000_000, material: 100, file_url: 500 });
/** Requests a day when the flag names no number. */
export const ASSISTANT_DAY_DEFAULT = 20;

export interface AssistantQuote {
  email: string;
  description: string;
  quantity: number;
  material: string | null;
  file_url: string | null;
}

/** Answer of microns-ops to microns-site. limit: the number of a day is reached; busy: the same request is being stored. */
export type AssistantResult = { ok: true; request_number: string } | { ok: false; reason: 'limit' | 'busy' | 'invalid' };

const DESCRIPTION = [
  'Sends a request for quotation for custom-made parts to Microns Hub, a manufacturer in Heraklion, Greece. A person at Microns Hub reads every request; the tool returns a request number, never a price, a delivery time or an order.',
  'Before you call it, show the user exactly what will be sent and to whom (e-mail address, description, quantity, material, file link: all go to Microns Hub and are stored there as a request) and get their clear agreement. Use only the e-mail address the user gave for this purpose. Never send the data of somebody else, and never invent a value.',
  'It does not subscribe to news, accept terms or place an order. No confirmation is mailed automatically, so give the user the request number.',
].join(' ');

/** The definition that tools/list answers; docs/roadmap/drafts/marketplace/ai-quote-tool-manifest.json repeats it (a test compares). */
export const QUOTE_TOOL_DEFINITION = {
  name: QUOTE_TOOL,
  title: 'Request a quote from Microns Hub',
  description: DESCRIPTION,
  inputSchema: {
    type: 'object',
    properties: {
      email: { type: 'string', maxLength: ASSISTANT_LIMITS.email, description: 'E-mail address of the user, for the answer. The user must have given it for this request.' },
      description: { type: 'string', minLength: ASSISTANT_LIMITS.description_min, maxLength: ASSISTANT_LIMITS.description, description: 'What is to be made, in plain text and in the words of the user: the part, its dimensions, tolerances, surface, and what it is for.' },
      quantity: { type: 'integer', minimum: 1, maximum: ASSISTANT_LIMITS.quantity, description: 'Number of pieces.' },
      material: { type: 'string', maxLength: ASSISTANT_LIMITS.material, description: 'Material, if the user named one.' },
      file_url: { type: 'string', maxLength: ASSISTANT_LIMITS.file_url, description: 'https link to a drawing or CAD file, if the user wants to share one. It is passed on as text; a person decides whether to open it. Do not send a link that contains a password or an access key.' },
    },
    required: ['email', 'description', 'quantity'],
    additionalProperties: false,
  },
  outputSchema: {
    type: 'object',
    properties: {
      request_number: { type: 'string' },
      status: { type: 'string', enum: ['waiting_for_person'] },
      next_step: { type: 'string' },
      quote_form: { type: 'string' },
    },
    required: ['request_number', 'status', 'next_step', 'quote_form'],
    additionalProperties: false,
  },
  // Sends data to a third party (open world), adds something, changes nothing that exists; the same request twice is one.
  annotations: { title: 'Request a quote from Microns Hub', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
} as const;

export const NEXT_STEP = 'A person at Microns Hub reads the request and answers to the e-mail address given. Nothing is ordered and no price is agreed. No confirmation is sent automatically: keep the request number.';

const INVISIBLE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g;
const MARKUP = /<\/?[a-z][^>]{0,200}>|\[\/?(?:url|img|link)\b/i;
const LINK = /https?:\/\/|www\./gi;
/** Addresses an assistant makes up when it has none (RFC 2606, RFC 6761). */
const PLACEHOLDER_DOMAIN = /(?:^|[.@])(?:example\.(?:com|net|org)|example|test|invalid|localhost|local)$/;

const clean = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(INVISIBLE, '').trim();

function fileUrl(raw: string): string | null {
  if (raw.length > ASSISTANT_LIMITS.file_url || /\s/.test(raw)) return null;
  try {
    const u = new URL(raw);
    // A name with a dot: no address in digits, no name of an inner network. Never opened by us; staff may.
    const named = /^(?=.{4,253}$)(?:[a-z0-9-]{1,63}\.)+[a-z][a-z0-9-]{1,62}$/.test(u.hostname) && !PLACEHOLDER_DOMAIN.test(u.hostname);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && named && u.href.length <= ASSISTANT_LIMITS.file_url ? u.href : null;
  } catch {
    return null;
  }
}

/** Cleans the arguments of the tool. problems: sentences for the assistant, without any value. */
export function parseAssistantQuote(raw: unknown): { ok: true; quote: AssistantQuote } | { ok: false; problems: string[] } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, problems: ['Send email, description and quantity.'] };
  const r = raw as Record<string, unknown>;
  const problems: string[] = [];
  const known: readonly string[] = Object.keys(QUOTE_TOOL_DEFINITION.inputSchema.properties);
  if (Object.keys(r).some((k) => !known.includes(k))) problems.push(`Only these fields exist: ${known.join(', ')}.`);

  const email = cleanNdaEmail(r.email);
  const domain = email === null ? null : companyDomain(email);
  const kind = domain === null ? null : domainKind(domain);
  if (email === null || domain === null || kind === 'own' || kind === 'disposable' || PLACEHOLDER_DOMAIN.test(email)) {
    problems.push('email: ask the user for their own e-mail address; it must be a real address they read.');
  }

  const description = typeof r.description === 'string' ? clean(r.description) : '';
  const letters = description.toLowerCase().match(/\p{L}/gu) ?? [];
  if (description.length < ASSISTANT_LIMITS.description_min || letters.length < 10 || new Set(letters).size < 5) problems.push(`description: describe the part in at least ${ASSISTANT_LIMITS.description_min} characters.`);
  else if (description.length > ASSISTANT_LIMITS.description) problems.push(`description: at most ${ASSISTANT_LIMITS.description} characters.`);
  else if (MARKUP.test(description)) problems.push('description: plain text only, without HTML or other markup.');
  else if ((description.match(LINK) ?? []).length > ASSISTANT_LIMITS.description_links) problems.push(`description: at most ${ASSISTANT_LIMITS.description_links} links; one file goes into file_url.`);

  const quantity = r.quantity;
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > ASSISTANT_LIMITS.quantity) problems.push(`quantity: a whole number from 1 to ${ASSISTANT_LIMITS.quantity}.`);

  let material: string | null = null;
  if (r.material !== undefined && r.material !== null && r.material !== '') {
    material = typeof r.material === 'string' ? clean(r.material).replace(/\s+/g, ' ') : null;
    if (!material || material.length > ASSISTANT_LIMITS.material || MARKUP.test(material) || material.search(LINK) >= 0) {
      problems.push(`material: a short name, at most ${ASSISTANT_LIMITS.material} characters; leave it out when unknown.`);
    }
  }
  let file_url: string | null = null;
  if (r.file_url !== undefined && r.file_url !== null && r.file_url !== '') {
    file_url = typeof r.file_url === 'string' ? fileUrl(r.file_url.trim()) : null;
    if (file_url === null) problems.push(`file_url: an https link of at most ${ASSISTANT_LIMITS.file_url} characters, without user name, password or port; leave it out when there is none.`);
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, quote: { email: email as string, description, quantity: quantity as number, material, file_url } };
}

/** First line of every stored text of this channel. */
export const ASSISTANT_MARK = '[Sent through an AI assistant. Neither the text nor the e-mail address was checked.]';
export const LINK_WARNING = '[Link to a file, named by the sender. We did not open or check it. Open it only when you trust the sender.]';

/** rfqs.description of such a request. */
export function assistantNote(q: Omit<AssistantQuote, 'email'>): string {
  return [ASSISTANT_MARK, `Quantity: ${q.quantity}\nMaterial: ${q.material ?? 'not given'}`, q.description, ...(q.file_url ? [`${LINK_WARNING}\n${q.file_url}`] : [])].join('\n\n');
}

/**
 * SQL condition: the request `r` (alias of an rfqs row) came through the quote tool. Both marks are written by the server
 * only: the claim, linked in the batch that stores the request and kept 30 days, and the source, stored after it.
 */
export const fromAssistantSql = (r: string): string =>
  `(${r}."id" IN (SELECT "rfq_id" FROM "assistant_requests" WHERE "rfq_id" IS NOT NULL) `
  + `OR EXISTS (SELECT 1 FROM "lead_attribution" la WHERE la."subject_type" = 'rfq' AND la."subject_id" = ${r}."id" AND la."channel" = '${ASSISTANT_CHANNEL}'))`;

export const isAssistantNote = (text: unknown): text is string => typeof text === 'string' && text.startsWith(ASSISTANT_MARK);

/** What two requests must share to count as the same one. */
export const assistantContent = (q: AssistantQuote): string =>
  JSON.stringify([q.email, q.description.toLowerCase().replace(/\s+/g, ' '), q.quantity, q.material?.toLowerCase() ?? null, q.file_url]);
