// Where a mail to the request mailbox goes when it is not a plain quote request (table intake_routes, roadmap WP 1.5).
// Pure: no database, no import, so the SPA uses it as well. Reader and handlers: workers/ops/src/intake-routes/.
//
// Rules
//   - A route sorts a mail, it never vouches for it: the From address can be forged. What a route may do without a
//     person is decided by the intake Workflow from the authentication result, not here.
//   - sender_pattern is a full address (x@example.com) or a domain (example.com, with its subdomains), lower case.
//     subject_pattern is a plain text the subject must contain (any case); '' = every subject. No regular expressions.
//   - The most specific rule wins: address before domain, longer domain before shorter, with subject before without.
//   - Route 'request' as a rule means "nothing special": it takes one sender out of a wider rule.

/** Route -> short English label for the dashboard. */
export const INTAKE_ROUTES = {
  techpilot: 'Techpilot',
  reddit_alert: 'Reddit alert',
  tender_alert: 'Tender alert',
  directory_enquiry: 'Directory enquiry',
  forward_verification: 'Forwarding confirmation',
  ignore: 'Ignore',
  request: 'Quote request',
} as const;
export type IntakeRoute = keyof typeof INTAKE_ROUTES;
export const INTAKE_ROUTE_KEYS = Object.keys(INTAKE_ROUTES) as readonly IntakeRoute[];

/** inbound_emails statuses from which staff may choose another route: nothing was created from the mail yet. */
export const REROUTABLE_STATUSES = ['received', 'parsed', 'needs_review', 'rejected', 'spam', 'failed'] as const;

export interface IntakeRouteRule {
  sender_pattern: string;
  subject_pattern: string;
  route: string;
}

export function isIntakeRoute(v: unknown): v is IntakeRoute {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(INTAKE_ROUTES, v);
}

/** Specificity of a rule for a mail, or -1 when it does not match. */
function weight(rule: IntakeRouteRule, address: string, subject: string): number {
  const sender = rule.sender_pattern.trim().toLowerCase();
  const wanted = rule.subject_pattern.trim().toLowerCase();
  if (!sender || (wanted && !subject.includes(wanted))) return -1;
  const host = address.slice(address.lastIndexOf('@') + 1);
  const exact = sender.includes('@');
  if (exact ? address !== sender : host !== sender && !host.endsWith(`.${sender}`)) return -1;
  return (exact ? 1_000_000 : 0) + sender.length * 1000 + Math.min(wanted.length, 999);
}

/** The route of the most specific matching rule; null when none matches. Rules with an unknown route are skipped. */
export function matchIntakeRoute(rules: readonly IntakeRouteRule[], from: string | null | undefined, subject: string | null | undefined): IntakeRoute | null {
  const address = String(from ?? '').trim().toLowerCase();
  if (address.lastIndexOf('@') < 1) return null;
  const text = String(subject ?? '').toLowerCase();
  let best: { route: IntakeRoute; weight: number } | null = null;
  for (const rule of rules) {
    if (!isIntakeRoute(rule.route)) continue;
    const w = weight(rule, address, text);
    if (w >= 0 && (!best || w > best.weight)) best = { route: rule.route, weight: w };
  }
  return best?.route ?? null;
}
