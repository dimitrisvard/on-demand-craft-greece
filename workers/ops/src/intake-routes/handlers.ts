// What happens to a routed mail (roadmap WP 1.5). The intake Workflow calls the handler of the route; 'request' and
// 'directory_enquiry' go on as a quote request and 'ignore' ends the run, so those three have none.
//
// A later package registers its parser by replacing the null of its route below:
//   reddit_alert -> WP 6.5, techpilot -> WP 6.1. Until then the mail is stored with its route and the run stops.
//
// Rules
//   - parse() is pure and reads the mail only. null = the mail does not look as expected: a person checks it.
//   - parsed is stored in inbound_emails.parsed (staff see it in the inbox). It holds no code, link or token that works
//     without a sign-in.
//   - A sender can be forged, so parse() alone never leads to a row, a mail or a deletion. Rows are written by apply()
//     only, and the Workflow calls it only after a person confirmed, or in mode 'auto' for a sender whose DMARC result
//     passed. apply() may run twice for the same mail.
//   - message goes to the owner as it is and is never stored or logged. Use it only for text of known shape.

import type { IntakeRoute } from '../../../shared/src/business/intake-routes';
import type { Db } from '../db/postgrest';
import type { NoticeType } from '../notify/rules';
import { marketplaceHandler } from '../marketplace/store';
import { forwardVerification } from './forward-verification';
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
  message?: { type: NoticeType; text: string };
}

export interface RouteHandler {
  parse(mail: RouteMail): RouteReading | null;
  apply?(db: Db, parsed: Record<string, unknown>): Promise<{ created: number; known: number }>;
}

export type HandledRoute = Exclude<IntakeRoute, 'request' | 'directory_enquiry' | 'ignore'>;
export type RouteHandlers = Readonly<Record<HandledRoute, RouteHandler | null>>;

export const ROUTE_HANDLERS: RouteHandlers = {
  forward_verification: forwardVerification,
  tender_alert: tenderAlert,
  reddit_alert: null,
  techpilot: marketplaceHandler('techpilot'),
};
