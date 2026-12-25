// Whom outreach never writes to (roadmap WP 6.2). Read again before every draft and before every follow-up.
//
//   loadSuppression(db)            everybody we already deal with, or who does not want to hear from us
//   blocks(s, company)             the reason, or null
//
// Rules
//   - A company is recognised by its domain, a free mailbox by the whole address, and a customer, a request, a closed company
//     of the lead list or one we have written to also by the company name without its legal form: a public notice can name
//     another domain of the same company (radar, WP 10.2).
//   - Customers, their contacts, every request (open or not), production partners; whoever accepted our non-disclosure
//     agreement, left an address in the website chat or called the phone assistant (they talk to us already, and neither is a yes to advertising);
//     addresses that unsubscribed, bounced,
//     complained or answered a campaign; every "no" in consents; companies of the lead list that somebody has contacted,
//     that answered, that became customers or were put aside; and outreach_suppressions: every domain that got a first
//     mail, answered one or bounced.
//   - One reason per company, the strongest first. 'lead_contacted' and 'written_before' come last: a follow-up leaves
//     them out, because they are the marks of our own first mail.
//   - Reading fails: the caller stops. Nobody is written to on an incomplete list.

import { companyDomain, domainKind, registrableDomain } from '../../../shared/src/business/company-domain';
import type { Db, Row } from '../db/postgrest';
import { readAll } from '../digest/collect';

export type Block = 'customer' | 'request' | 'partner' | 'contact' | 'unsubscribed' | 'said_no' | 'lead_closed' | 'lead_contacted' | 'written_before';

export interface Suppression {
  domains: ReadonlyMap<string, Block>;
  addresses: ReadonlyMap<string, Block>;
  names: ReadonlyMap<string, Block>;
}

/** Statuses of company_leads (src/pages/dashboard/CompanyScannerPage.tsx) after which nobody writes a first mail. */
export const LEAD_CLOSED = ['contacted', 'responded', 'converted', 'not_relevant'] as const;

const LEGAL_FORM = /(?<![\p{L}\d])(?:gmbh|mbh|co|kg|ag|se|ug|ltd|limited|llp|plc|inc|llc|corp|sarl|sas|sasu|sa|eurl|snc|oy|oyj|ab|hb|as|asa|aps|bv|nv|srl|spa|sl|slu|lda|kft|zrt|sro|spzoo|sp|zoo)(?![\p{L}\d])/gu;

/** The name for a comparison; null when too little is left of it. */
export function nameKey(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const key = v.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\./g, '').replace(LEGAL_FORM, ' ').replace(/[^\p{L}\d]+/gu, '');
  return key.length >= 4 ? key : null;
}

export async function loadSuppression(db: Db): Promise<Suppression> {
  const domains = new Map<string, Block>();
  const addresses = new Map<string, Block>();
  const names = new Map<string, Block>();
  const add = (why: Block, email: unknown, name?: unknown): void => {
    if (typeof email === 'string' && email.includes('@')) {
      const a = email.trim().toLowerCase();
      if (!addresses.has(a)) addresses.set(a, why);
      const d = companyDomain(a);
      if (d && domainKind(d) === 'company' && !domains.has(d)) domains.set(d, why);
    }
    const key = nameKey(name);
    if (key && !names.has(key)) names.set(key, why);
  };
  for (const r of await readAll<Row>(db, 'customers', 'id,email,company_name', [])) add('customer', r.email, r.company_name);
  for (const r of await readAll<Row>(db, 'customer_contacts', 'id,email', [])) add('customer', r.email);
  for (const r of await readAll<Row>(db, 'rfqs', 'id,contact_email,company_name', [])) add('request', r.contact_email, r.company_name);
  for (const r of await readAll<Row>(db, 'production_partners', 'id,email,company_name,status', [])) add(r.status === 'applicant' ? 'contact' : 'partner', r.email, r.company_name);
  for (const r of await readAll<Row>(db, 'nda_acceptances', 'id,email,company', [])) add('contact', r.email, r.company);
  // The filter leaves out sessions without an address (null is not in it).
  for (const r of await readAll<Row>(db, 'chat_sessions', 'id,contact_email', [['contact_at', 'gte', '2000-01-01T00:00:00+00:00']])) add('contact', r.contact_email);
  for (const r of await readAll<Row>(db, 'phone_calls', 'id,email,company', [])) add('contact', r.email, r.company);

  const complained = new Set((await readAll<Row>(db, 'marketing_events', 'id,subscriber_id', [['event_type', 'in', ['complained', 'unsubscribed']]])).map((r) => String(r.subscriber_id)));
  for (const r of await readAll<Row>(db, 'marketing_subscribers', 'id,email,status,bounce_count,replied_at', [])) {
    if (r.replied_at) add('said_no', r.email);
    else if (r.status !== 'active' || Number(r.bounce_count) > 0 || complained.has(String(r.id))) add('unsubscribed', r.email);
  }
  for (const r of await readAll<Row>(db, 'consents', 'id,email', [['granted', 'eq', false]])) add('said_no', r.email);

  const put = (domain: string | null, why: Block): void => {
    if (domain && domainKind(domain) === 'company' && !domains.has(domain)) domains.set(domain, why);
  };
  const own = await readAll<Row>(db, 'outreach_suppressions', 'id,domain,reason', []);
  const leads = await readAll<Row>(db, 'company_leads', 'id,company_name,website_url,email,outreach_status', [['outreach_status', 'in', [...LEAD_CLOSED]]]);
  for (const r of own) if (r.reason !== 'contacted') put(String(r.domain), 'said_no');
  for (const r of leads) {
    if (r.outreach_status === 'contacted') continue;
    put(leadDomain(r), 'lead_closed');
    add('lead_closed', null, r.company_name);
  }
  for (const r of leads) {
    put(leadDomain(r), 'lead_contacted');
    add('lead_contacted', null, r.company_name);
  }
  for (const r of own) put(String(r.domain), 'written_before');
  for (const r of await readAll<Row>(db, 'outreach_prospects', 'id,company_name', [['status', 'in', ['reserved', 'drafted', 'followed_up', 'replied', 'closed']]])) add('written_before', null, r.company_name);
  return { domains, addresses, names };
}

/** The domain of a row of the lead list: its website, else its address; null for directories and free mailboxes. */
export function leadDomain(r: Row): string | null {
  const site = typeof r.website_url === 'string' ? r.website_url.trim() : '';
  let domain: string | null = null;
  try {
    domain = site ? registrableDomain(new URL(/^https?:\/\//i.test(site) ? site : `https://${site}`).hostname) : null;
  } catch {
    // Not an address.
  }
  domain ??= companyDomain(r.email);
  return domain && domainKind(domain) === 'company' ? domain : null;
}

/** other_domain: a second domain of the same company, from its row in the lead list. */
export function blocks(s: Suppression, c: { domain: string; other_domain?: string | null; company_name: string; email?: string | null }, o: { except?: readonly Block[] } = {}): Block | null {
  const key = nameKey(c.company_name);
  const found = [s.domains.get(c.domain), c.other_domain ? s.domains.get(c.other_domain) : undefined, c.email ? s.addresses.get(c.email.toLowerCase()) : undefined, key ? s.names.get(key) : undefined];
  return found.find((b) => b !== undefined && !o.except?.includes(b)) ?? null;
}
