// Notification rules (roadmap WP 1.4): what the owner hears at once and what waits for the daily digest. Pure.
//
// The table counts only while the flag agent.daily_digest is on. While it is off every notice goes out at once, as it
// did before the table existed (src/notify/index.ts).
//
// Rules
//   - One entry per type: every business event type (shared/src/business/events.ts) and every notice type below. A
//     missing entry does not compile, and test/notify/rules.test.ts names it. A type that is not in the table at run
//     time counts as 'digest'.
//   - instant       sent at once; between the quiet hours it is held and named in one message when they end
//     digest        not sent; counted in the daily message
//   - breaks_quiet  something stopped working, or a customer is unhappy: sent during the quiet hours too
//   - always        the answer to a click or the summary itself: no rule and no quiet hour holds it
//   - label and path are what the digest shows. Labels are plural nouns without any value from a request, because the
//     digest holds counts and links only.
//   - Quiet hours: value.quiet_from and value.quiet_to ('HH:MM', local time of value.time_zone, default
//     DEFAULT_TIME_ZONE). The end is not included, and a range may pass midnight. A missing, equal or unreadable time
//     means no quiet hours: a typing mistake must never hold a message back.

import type { BusinessEventType } from '../../../shared/src/business/events';

/** Notices that are not a business event. */
export const NOTICE_TYPES = [
  /** A card that waits for a decision, first or as a reminder. */
  'approval_waiting',
  /** A run ended in an error. */
  'run_failed',
  /** A connection or service refuses to work until somebody repairs it. */
  'service_problem',
  /** A request of the page "Part no longer available?" (roadmap WP 10.7), sent instead of rfq_received. A public form
   *  must not wake anybody: in the quiet hours it is held like every request, but named by its own label. */
  'urgent_request',
  /** A lead with a high score. */
  'hot_lead',
  'lead_found',
  'tender_found',
  'startup_found',
  /** News about a quote without a decision: a draft in try-out mode, an accepted quote, wishes for changes. */
  'quote_update',
  'customer_reply',
  /** A production partner sent his cost for a request. */
  'partner_cost',
  /** A mail that needed no decision: not a request, attached to one, held back. */
  'mail_notice',
  /** Gmail's link to confirm a forwarding address; it is of use only right after the owner asked for it. */
  'forward_confirmation',
  'order_update',
  /** A rating of three or fewer, and what the customer wrote with it. */
  'low_rating',
  /** A customer agreed to a case study, declined it or took his consent back. */
  'case_study_answer',
  /** The first application of a design office on a day; later ones of that day are not announced. */
  'design_office_application',
  /** The first enquiry of a day from the supplier form of the website; later ones of that day are not announced. */
  'supplier_enquiry',
  'stock_notice',
  /** A daily run limit or the monthly AI cost cap. */
  'ai_limit',
  /** Flag values that differ between the database and the mirror. */
  'settings_check',
  'content_notice',
  'xometry_notice',
  'weekly_report',
  /** The card behind the button "Send test". */
  'test',
  /** The daily digest and the message after the quiet hours. */
  'summary',
] as const;
export type NoticeType = (typeof NOTICE_TYPES)[number];
export type NotifyType = BusinessEventType | NoticeType;

export type Route = 'instant' | 'digest';

export interface NotifyRule {
  route: Route;
  breaks_quiet?: true;
  always?: true;
  label: string;
  /** Dashboard page of the type. */
  path: string;
}

export const DIGEST_PATHS = {
  requests: '/dashboard/requests',
  orders: '/dashboard/orders',
  approvals: '/dashboard/approvals',
  inbox: '/dashboard/rfq-inbox',
  leads: '/dashboard/leads',
  tenders: '/dashboard/tenders',
  startups: '/dashboard/funded-startups',
  xometry: '/dashboard/xometry',
  articles: '/dashboard/auto-blog',
  mail: '/dashboard/email-marketing',
  stock: '/dashboard/inventory',
  design_offices: '/dashboard/customers/design-offices',
  suppliers: '/dashboard/suppliers/enquiries',
} as const;
const P = DIGEST_PATHS;

export const NOTIFY_RULES = {
  // business events
  rfq_received: { route: 'instant', label: 'New quote requests', path: P.requests },
  quote_sent: { route: 'digest', label: 'Quotes sent', path: P.requests },
  quote_won: { route: 'instant', label: 'Orders won', path: P.requests },
  quote_lost: { route: 'digest', label: 'Quotes lost', path: P.requests },
  quote_expired: { route: 'digest', label: 'Quotes expired', path: P.requests },
  quote_counter_offer: { route: 'digest', label: 'Customers who asked for changes', path: P.requests },
  order_created: { route: 'digest', label: 'Orders created', path: P.orders },
  order_status_changed: { route: 'digest', label: 'Order status changes', path: P.orders },
  review_received: { route: 'digest', label: 'Ratings from customers', path: P.orders },
  mail_bounced: { route: 'digest', label: 'Mails that bounced', path: P.mail },
  mail_complained: { route: 'digest', label: 'Mails marked as spam', path: P.mail },
  call_received: { route: 'instant', label: 'Calls answered by the phone assistant', path: P.inbox },
  call_missed: { route: 'instant', label: 'Missed calls', path: P.inbox },
  chat_lead: { route: 'digest', label: 'Contacts from the chat', path: P.leads },
  // notices
  approval_waiting: { route: 'instant', label: 'New approvals', path: P.approvals },
  run_failed: { route: 'instant', breaks_quiet: true, label: 'Failure messages', path: P.approvals },
  service_problem: { route: 'instant', breaks_quiet: true, label: 'Service problems', path: P.approvals },
  urgent_request: { route: 'instant', label: 'Urgent requests for replacement parts', path: P.requests },
  hot_lead: { route: 'instant', label: 'Leads with a high score', path: P.leads },
  lead_found: { route: 'digest', label: 'Other new leads', path: P.leads },
  tender_found: { route: 'digest', label: 'Tenders that fit', path: P.tenders },
  startup_found: { route: 'digest', label: 'Funded startups', path: P.startups },
  quote_update: { route: 'digest', label: 'Quote updates', path: P.requests },
  customer_reply: { route: 'digest', label: 'Customer replies', path: P.inbox },
  partner_cost: { route: 'instant', label: 'Costs from partners', path: P.requests },
  mail_notice: { route: 'digest', label: 'Mails sorted without a question', path: P.inbox },
  forward_confirmation: { route: 'instant', label: 'Forwarding confirmations', path: P.inbox },
  order_update: { route: 'digest', label: 'Order updates', path: P.orders },
  low_rating: { route: 'instant', breaks_quiet: true, label: 'Low ratings', path: P.orders },
  design_office_application: { route: 'digest', label: 'Days with applications of design offices', path: P.design_offices },
  case_study_answer: { route: 'digest', label: 'Answers about case studies', path: P.orders },
  supplier_enquiry: { route: 'digest', label: 'Days with supplier enquiries', path: P.suppliers },
  stock_notice: { route: 'digest', label: 'Stock notices', path: P.stock },
  ai_limit: { route: 'digest', label: 'AI limits reached', path: P.approvals },
  settings_check: { route: 'digest', label: 'Switches out of step', path: P.approvals },
  content_notice: { route: 'digest', label: 'Article notices', path: P.articles },
  xometry_notice: { route: 'digest', label: 'Xometry notices', path: P.xometry },
  weekly_report: { route: 'digest', label: 'Weekly reports sent', path: P.approvals },
  test: { route: 'instant', always: true, label: 'Test cards', path: P.approvals },
  summary: { route: 'instant', always: true, label: 'Summaries', path: P.approvals },
} as const satisfies Record<NotifyType, NotifyRule>;

/** A type without an entry: never sent at once, still counted. */
export const UNKNOWN_RULE: NotifyRule = Object.freeze({ route: 'digest', label: 'Other events', path: P.approvals });

/** The one rule of a type. */
export function ruleFor(type: string): NotifyRule {
  return Object.prototype.hasOwnProperty.call(NOTIFY_RULES, type) ? NOTIFY_RULES[type as NotifyType] : UNKNOWN_RULE;
}

// ----- quiet hours -----

export const DEFAULT_TIME_ZONE = 'Europe/Athens';
const DAY_MIN = 24 * 60;

/** Minutes after midnight of 'HH:MM', or null. */
export function minutesOf(v: unknown): number | null {
  const m = typeof v === 'string' ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v.trim()) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Local minutes after midnight, or null for an unknown time zone. */
function localMinutes(at: Date, timeZone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const n = get('hour') * 60 + get('minute');
    return Number.isFinite(n) ? n % DAY_MIN : null;
  } catch {
    return null;
  }
}

export function isQuiet(value: Readonly<Record<string, unknown>>, at: Date): boolean {
  const from = minutesOf(value.quiet_from);
  const to = minutesOf(value.quiet_to);
  if (from === null || to === null || from === to) return false;
  const zone = value.time_zone === undefined || value.time_zone === null ? DEFAULT_TIME_ZONE : value.time_zone;
  const now = typeof zone === 'string' ? localMinutes(at, zone) : null;
  if (now === null) return false;
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/** What happens to a notice while the digest is on. */
export function decide(type: string, value: Readonly<Record<string, unknown>>, at: Date): 'send' | 'hold' | 'digest' {
  const rule = ruleFor(type);
  if (rule.always) return 'send';
  if (rule.route === 'digest') return 'digest';
  return !rule.breaks_quiet && isQuiet(value, at) ? 'hold' : 'send';
}
