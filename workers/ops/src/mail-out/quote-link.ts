// The portal link of a quote mail staff send from the dashboard (roadmap WP 2.1; browser test of 28 December 2026, remark 3).
// The mail itself is made in microns-site (api/emails.js, action rfq-pdf); the link needs the database, so the site asks for it
// over the service binding (OpsApi.quoteLink, contract in shared/src/http/rpc.ts) once its gate has checked the member of staff
// and the recipient.
//
// A link promises that the quote can be accepted behind it, so there is one only when all of this holds; else null, and the
// mail goes out without it, as before:
//   - quote.no_account is on, and the address may sign in by link (createAccessLink)
//   - the request belongs to the customer with this address, and opening the link signs in to the account that sees it: a
//     customer without an account (the link makes or links it), or one whose account has this very address
//   - the request has a price and is not accepted yet; a quote that is mailed becomes 'sent' right after the mail, and that is
//     when the portal shows "Accept quote" (portalQuote.canAccept, rpc quote_accept)
//   - the last offer of the quote workflow, when there is one, has not expired: the portal refuses it otherwise
//
// The address is never logged and is answered to the site Worker only, which puts it into the mail and nowhere else.

import { offerDay, validUntilDay } from '../../../shared/src/business/quote-options';
import { partsTotal } from '../../../shared/src/business/quoted';
import type { SqlDriver } from '../../../shared/src/data/types';
import { formatLogLine } from '../../../shared/src/http/log';
import type { QuoteLinkInput } from '../../../shared/src/http/rpc';
import { createAccessLink } from '../data-plane/auth/access-link';
import { normaliseEmail } from '../data-plane/auth/users';
import { LOG_PREFIX } from '../env';

export interface QuoteLinkDeps {
  env: { FLAGS?: KVNamespace; SITE_ORIGIN?: string };
  driver: SqlDriver;
  now?(): Date;
}

/** The address for the mail, or null (rules in the header). Never throws. */
export async function quoteLink(d: QuoteLinkDeps, input: QuoteLinkInput): Promise<string | null> {
  try {
    const email = normaliseEmail(input.email);
    if (!email || typeof input.rfq_number !== 'string' || !input.rfq_number) return null;
    const { rows } = await d.driver.all({
      sql: 'SELECT r."id", r."status", r."parts_details", '
        + '(SELECT json_object(\'offer_date\', q."offer_date", \'created_at\', q."created_at") FROM "quote_workflows" q WHERE q."rfq_id" = r."id" AND q."sent_at" IS NOT NULL '
        + 'AND q."status" <> \'cancelled\' ORDER BY q."quote_version" DESC, q."created_at" DESC LIMIT 1) AS "offer" '
        + 'FROM "rfqs" r JOIN "customers" c ON c."id" = r."customer_id" LEFT JOIN "auth_users" u ON u."id" = c."user_id" '
        + 'WHERE r."rfq_number" = ? AND lower(c."email") = ? AND (c."user_id" IS NULL OR lower(u."email") = ?) LIMIT 2',
      params: [input.rfq_number, email, email],
    });
    const [rfq] = rows;
    if (!rfq || rows.length > 1 || rfq.status === 'approved' || !(partsTotal(rfq.parts_details) > 0)) return null;
    const offered = typeof rfq.offer === 'string' ? offerDay(JSON.parse(rfq.offer) as { offer_date?: unknown; created_at?: unknown }) : null;
    if (offered && validUntilDay(offered) < (d.now?.() ?? new Date()).toISOString().slice(0, 10)) return null;
    const link = await createAccessLink(d, { email, purpose: 'portal', subject: { type: 'rfq', id: String(rfq.id) }, language: input.language });
    return link?.url ?? null;
  } catch (error) {
    console.error(formatLogLine(LOG_PREFIX, 'quote link failed', { error: error instanceof Error ? error.name : 'unknown' }));
    return null;
  }
}
