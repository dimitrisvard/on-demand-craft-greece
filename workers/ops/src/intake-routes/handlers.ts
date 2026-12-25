// What happens to a routed mail (roadmap WP 1.5). The intake Workflow calls the handler of the route; 'request' and
// 'directory_enquiry' go on as a quote request and 'ignore' ends the run, so those three have none.
//
// A route whose handler is null has no parser yet: the mail is stored with its route and the run stops.
//
// Rules
//   - parse() is pure and reads the mail only. null = the mail does not look as expected: a person checks it.
//   - parsed is stored in inbound_emails.parsed (staff see it in the inbox). It holds no code, link or token that works
//     without a sign-in.
//   - A sender can be forged, so parse() alone never leads to a row, a mail or a deletion. Rows are written by apply()
//     only, and the Workflow calls it only after a person confirmed, or for a sender whose DMARC result passed in mode
//     'auto' or when the handler is `informs` (its rows only fill a list for staff). apply() may run twice for the same mail.
//   - A handler with a switch of its own (enabled()) is left out while that switch is off: the mail is stored with its
//     route, as without a parser.
//   - unread > 0: parts of the mail were not understood. It ends 'needs_review' although the rest was stored.
//   - message goes to the owner as it is and is never stored or logged. Use it only for text of known shape.

import type { IntakeRoute } from '../../../shared/src/business/intake-routes';
import type { Db } from '../db/postgrest';
import type { OpsEnv } from '../env';
import type { NoticeType } from '../notify/rules';
import { marketplaceHandler } from '../marketplace/store';
import { forwardVerification } from './forward-verification';
import { redditAlert } from './reddit-alert';
import { tenderAlert } from './tender-alert';

export interface RouteMail {
  id: string;
  from_email: string;
  subject: string | null;
  /** The whole plain text (quoted parts included). */
  text: string;
  /** http(s) links of the HTML part with their text. */
  links: ReadonlyArray<{ href: string; text: string }>;
}

export interface RouteReading {
  parsed: Record<string, unknown>;
  count: number;
  /** Plural noun for the card, e.g. 'tender notices'. Needed with apply(). */
  what?: string;
  /** Entries of the mail that could not be read. */
  unread?: number;
  message?: { type: NoticeType; text: string };
}

export interface RouteHandler {
  parse(mail: RouteMail): RouteReading | null;
  /** The handler's own switch, read when the mail is handled. */
  enabled?(env: OpsEnv, tenantId: string): Promise<boolean>;
  /** apply() only fills a list for staff: an authenticated sender needs no confirmation in mode 'assist'. */
  informs?: true;
  apply?(db: Db, parsed: Record<string, unknown>): Promise<{ created: number; known: number }>;
}

export type HandledRoute = Exclude<IntakeRoute, 'request' | 'directory_enquiry' | 'ignore'>;
export type RouteHandlers = Readonly<Record<HandledRoute, RouteHandler | null>>;

export const ROUTE_HANDLERS: RouteHandlers = {
  forward_verification: forwardVerification,
  tender_alert: tenderAlert,
  reddit_alert: redditAlert,
  techpilot: marketplaceHandler('techpilot'),
};
