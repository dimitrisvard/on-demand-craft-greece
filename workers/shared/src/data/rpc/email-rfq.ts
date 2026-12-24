// create_email_rfq (PHASE7_SPEC.md §4.7.2): exactly one RFQ per inbound e-mail (agent layer, service only).
//
// Behavioural spec: the agent-layer function and workers/ops/test/helpers/memory-rpc.ts (vectors/rpc.json). The RFQ
// is written as create_public_rfq writes it (numbering, parts, customer by the e-mail intake rule of public-rfq.ts),
// with source and inbound_email_id set. One batch: every statement requires that the e-mail is not linked yet, and the
// last one links it; when a concurrent call linked it first, nothing is written and the linked RFQ is returned.
// Only the call that wrote the RFQ reports its attribution (channel: payload.attribution.channel, else p_source) and
// rfq_received.

import type { RpcSpec } from './registry';
import { buildRfqWrite, reportNewRfq } from './public-rfq';
import { nowText, raise, runBatch, runOne, textArg, uuidArg } from './util';

export const createEmailRfq: RpcSpec = {
  name: 'create_email_rfq',
  args: {
    p_inbound_email_id: { kind: 'uuid', required: true },
    p_payload: { kind: 'json', required: true },
    p_source: { kind: 'text', required: true },
  },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const source = textArg(args.p_source);
    if (source !== 'email' && source !== 'techpilot') raise(`create_email_rfq: source must be email or techpilot, got ${source ?? ''}`);
    const emailId = uuidArg(args.p_inbound_email_id);
    const linked = async (): Promise<Array<Record<string, unknown>> | null> => {
      const r = await runOne(rc.driver, {
        sql: 'SELECT e."rfq_id" AS "rfq_id", r."rfq_number" AS "rfq_number", r."customer_id" AS "customer_id" '
          + 'FROM "inbound_emails" e LEFT JOIN "rfqs" r ON r."id" = e."rfq_id" WHERE e."id" = ?',
        params: [emailId],
      });
      const row = r.rows[0];
      if (!row) raise(`create_email_rfq: inbound e-mail ${emailId ?? ''} not found`);
      if (row.rfq_id === null) return null;
      return [{ rfq_id: row.rfq_id, rfq_number: row.rfq_number ?? null, customer_id: row.customer_id ?? null }];
    };
    const existing = await linked();
    if (existing) return existing;

    const guard = { sql: 'EXISTS (SELECT 1 FROM "inbound_emails" g WHERE g."id" = ? AND g."rfq_id" IS NULL)', params: [emailId] };
    const w = buildRfqWrite(args.p_payload, { kind: 'email_intake' }, rc, { source, inboundEmailId: emailId as string, guard });
    const link = {
      sql: 'UPDATE "inbound_emails" SET "rfq_id" = ?, "customer_id" = (SELECT r."customer_id" FROM "rfqs" r WHERE r."id" = ?), '
        + '"status" = \'rfq_created\', "updated_at" = ? WHERE "id" = ? AND "rfq_id" IS NULL',
      params: [w.id, w.id, nowText(rc.now), emailId],
    };
    const results = await runBatch(rc.driver, [...w.statements, link]);
    const row = results[w.rfqIndex].rows[0];
    if (!row) return (await linked()) ?? [];
    reportNewRfq(rc, String(row.id), args.p_payload, source);
    return [{ rfq_id: row.id, rfq_number: row.rfq_number, customer_id: row.customer_id ?? null }];
  },
};
