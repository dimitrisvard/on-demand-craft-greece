// The company of a request or customer as a card, a message to the owner or a model may see it. A request without company
// and name carries the customer's e-mail address in that field instead (withCompanyFallback, roadmap WP 2.1); such a
// value is no company name and is shown nowhere.

const EMAIL_RE = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/;

/** The trimmed name, or null when there is none or it is an e-mail address. */
export function companyName(v: unknown): string | null {
  const name = typeof v === 'string' ? v.trim() : '';
  return name && !EMAIL_RE.test(name) ? name : null;
}
