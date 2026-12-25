// Where a request, lead or customer came from (table lead_attribution, roadmap WP 1.1). Pure: no database, no import,
// so the SPA may use it as well. The writer is recordAttribution() in workers/ops/src/business/records.ts.
//
// Rules
//   - One row per subject; the first one wins (unique subject_type + subject_id, insert or ignore).
//   - channel has no CHECK in the database. A new channel = one entry in LEAD_CHANNELS and its label; a channel that a
//     browser may name itself also goes into PUBLIC_CHANNELS.
//   - Browser values are never trusted: cleanVisit() keeps a path without query, a host name, short campaign values
//     and a well-formed click id. A value that does not fit becomes null; nothing here throws or refuses a request.
//   - Values that look like an e-mail address are dropped (they reach campaign links and paths by mistake).

/** Known channels -> English label for the dashboard. */
export const LEAD_CHANNELS = {
  web_form: 'Web form',
  email: 'E-mail',
  phone: 'Phone',
  chat: 'Chat',
  techpilot: 'Techpilot',
  reddit: 'Reddit',
  directory: 'Directory',
  whatsapp: 'WhatsApp',
  ai_assistant: 'AI assistant',
  outreach: 'Outreach',
  manual: 'Manual',
  drawing_check: 'Drawing check',
  price_range: 'Price range',
  calculator: 'Calculator',
  bend_data: 'Bend data',
  fusion_addin: 'Fusion add-in',
  replacement_part: 'Replacement part',
  design_office: 'Design office',
  contract_winner: 'Contract winner',
  grant: 'Grant',
  fair: 'Trade fair',
} as const;
export type LeadChannel = keyof typeof LEAD_CHANNELS;

/** Channels a browser may name in p_payload.attribution.channel; anything else counts as the web form. */
export const PUBLIC_CHANNELS: readonly LeadChannel[] = ['web_form'];

export type AttributionSubject = 'rfq' | 'lead' | 'customer';

/** The first visit of the browser session, as stored. */
export interface VisitFields {
  landing_path: string | null;
  referrer_host: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  gclid: string | null;
  first_seen_at: string | null;
}

export interface Attribution extends Partial<VisitFields> {
  subject_type: AttributionSubject;
  subject_id: string;
  channel: LeadChannel;
  language?: string | null;
}

export const PATH_MAX = 200;
export const HOST_MAX = 100;
export const UTM_MAX = 80;
/** A cut click id is worthless, so a longer one is dropped. */
export const GCLID_MAX = 512;
/** A session does not last longer; an older first visit is a wrong clock. */
export const FIRST_SEEN_MAX_AGE_MS = 30 * 86_400_000;
const CLOCK_SKEW_MS = 300_000;

const EMAIL_LIKE = /@|%40/i;
const HOST_RE = /^(?=.{4,100}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/;

const field = (raw: unknown, key: string): unknown =>
  raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>)[key] : undefined;

/** Cuts by code point, so no half character is stored. */
function cut(s: string, max: number): string {
  return s.length <= max ? s : [...s.slice(0, max * 2)].slice(0, max).join('');
}

export function isLeadChannel(v: unknown): v is LeadChannel {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(LEAD_CHANNELS, v);
}

/** The path of a page, without query and fragment. A backslash is refused: browsers read "/\host" as another site. */
export function cleanPath(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const path = v.slice(0, 4000).split(/[?#]/, 1)[0].replace(/[\u0000-\u0020\u007f]/g, '');
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || EMAIL_LIKE.test(path)) return null;
  return cut(path, PATH_MAX);
}

/** A host name; null for the site's own hosts, which say nothing about the source. */
export function cleanHost(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const host = v.trim().toLowerCase().replace(/\.$/, '');
  if (!HOST_RE.test(host) || host === 'micronshub.eu' || host.endsWith('.micronshub.eu')) return null;
  return host;
}

export function cleanUtm(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.slice(0, 1000).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return s === '' || EMAIL_LIKE.test(s) ? null : cut(s, UTM_MAX);
}

export function cleanGclid(v: unknown): string | null {
  return typeof v === 'string' && v.length >= 10 && v.length <= GCLID_MAX && /^[A-Za-z0-9_-]+$/.test(v) ? v : null;
}

/** A two-letter page language. */
export function cleanLanguage(v: unknown): string | null {
  return typeof v === 'string' && /^[a-z]{2}$/.test(v) ? v : null;
}

function cleanFirstSeen(v: unknown, now: Date): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(v) || v.length > 40) return null;
  const t = Date.parse(v);
  if (!Number.isFinite(t) || t > now.getTime() + CLOCK_SKEW_MS || t < now.getTime() - FIRST_SEEN_MAX_AGE_MS) return null;
  return new Date(Math.min(t, now.getTime())).toISOString();
}

/** The visit fields of an untrusted object (missing or odd values: null). */
export function cleanVisit(raw: unknown, now: Date): VisitFields {
  return {
    landing_path: cleanPath(field(raw, 'landing_path')),
    referrer_host: cleanHost(field(raw, 'referrer_host')),
    utm_source: cleanUtm(field(raw, 'utm_source')),
    utm_medium: cleanUtm(field(raw, 'utm_medium')),
    utm_campaign: cleanUtm(field(raw, 'utm_campaign')),
    gclid: cleanGclid(field(raw, 'gclid')),
    first_seen_at: cleanFirstSeen(field(raw, 'first_seen_at'), now),
  };
}

/**
 * The attribution of a new request from its RPC payload: `payload.attribution` (visit fields, optional channel) and
 * `payload.language`. `trusted` = a server-side caller, which may name any known channel; `fallback` is used otherwise.
 */
export function rfqAttribution(rfqId: string, payload: unknown, o: { fallback: LeadChannel; trusted: boolean; now: Date }): Attribution {
  const raw = field(payload, 'attribution');
  const asked = field(raw, 'channel');
  const allowed = isLeadChannel(asked) && (o.trusted || PUBLIC_CHANNELS.includes(asked));
  return {
    subject_type: 'rfq',
    subject_id: rfqId,
    channel: allowed ? asked : o.fallback,
    language: cleanLanguage(field(payload, 'language')),
    ...cleanVisit(raw, o.now),
  };
}

/**
 * The channel of a request without an attribution row (older requests, requests typed in by staff). rfqs.source is
 * 'web' by default, so only a request whose parts carry the quote form's original_values came through the form.
 */
export function channelOfRequest(source: unknown, partsDetails: unknown): LeadChannel {
  if (source === 'email' || source === 'techpilot' || source === 'manual') return source;
  let parts = partsDetails;
  if (typeof parts === 'string') {
    try {
      parts = JSON.parse(parts);
    } catch {
      return 'manual';
    }
  }
  return Array.isArray(parts) && parts.some((p) => field(p, 'original_values') != null) ? 'web_form' : 'manual';
}
