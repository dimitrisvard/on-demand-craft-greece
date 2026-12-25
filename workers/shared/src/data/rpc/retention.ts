// agent_retention_purge (PHASE7_SPEC.md §4.7.2; agent layer, service only): inbound e-mails older than 24 months are
// deleted and excerpts older than 90 days cleared; finished runs older than 13 months are deleted and their outputs
// cleared after 90 days. Roadmap WP 1.1: ad click ids older than 90 days are cleared and the source rows of deleted
// requests removed. Roadmap WP 1.2: closed drafts older than 13 months and the drafts of deleted requests are deleted.
// Roadmap WP 1.4: rows of the notice log older than 90 days are deleted. Roadmap WP 2.1: access links are deleted
// 30 days after they expired. Roadmap WP 9.4: links to shared quotes the same. Roadmap WP 6.4: company profiles past their date, look-up counts older than 90 days,
// scores older than 13 months and those of deleted requests are deleted. Roadmap WP 7.2: search figures older than
// 6 months and used Google sign-ins older than one month are deleted. Roadmap WP 6.2: companies that did not answer a
// first mail are deleted 90 days after it was drafted, those that did after 13 months, each with its drafts; the domain
// stays in outreach_suppressions, so that nobody is written to twice. Roadmap WP 10.2: companies of the radar are
// deleted 180 days after they were found; roadmap WP 10.3: exhibitors go with their fair, 30 days after its last
// day. Roadmap WP 9.2: calls of the quote tool for AI assistants are deleted after 30 days (the requests stay).
// Roadmap WP 9.3: the excerpts of model answers are cleared after 90 days and the rows deleted after 13 months.
// Roadmap WP 11: readings of customers' files are deleted after 90 days, as long as they were kept in agent_runs.
// (None of these is counted: the answer keeps the shape its callers know.) One batch; the counts are the rows each statement
// changed itself (the foreign-key actions of a delete are not counted, as ROW_COUNT does not count them).

import { FAIR_COMPANY_SWEEP, RFQ_ATTRIBUTION_SWEEP, RFQ_DRAFT_SWEEP, RFQ_SCORE_SWEEP } from '../hooks';
import type { RpcSpec } from './registry';
import { addMonths, DAY_MS, nowText, runBatch, timestampArg } from './util';

const OPEN_RUN = `("status" = 'running' OR "status" = 'waiting_human')`;

export const agentRetentionPurge: RpcSpec = {
  name: 'agent_retention_purge',
  args: { p_now: { kind: 'timestamptz', required: false } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const atText = args.p_now === undefined ? nowText(rc.now) : timestampArg(args.p_now);
    // p_now NULL: every comparison is NULL, so nothing matches.
    if (atText === null) return { runs_deleted: 0, emails_deleted: 0, excerpts_cleared: 0, run_outputs_cleared: 0 };
    const at = new Date(Date.parse(atText));
    const now = nowText(rc.now);
    const before = (d: Date): string => nowText(d);
    const [emails, excerpts, runs, outputs] = await runBatch(rc.driver, [
      { sql: 'DELETE FROM "inbound_emails" WHERE "received_at" < ?', params: [before(addMonths(at, -24))] },
      {
        sql: 'UPDATE "inbound_emails" SET "body_excerpt" = NULL, "updated_at" = ? WHERE "body_excerpt" IS NOT NULL AND "received_at" < ?',
        params: [now, before(new Date(at.getTime() - 90 * DAY_MS))],
      },
      { sql: `DELETE FROM "agent_runs" WHERE "started_at" < ? AND NOT ${OPEN_RUN}`, params: [before(addMonths(at, -13))] },
      {
        sql: `UPDATE "agent_runs" SET "output" = NULL, "updated_at" = ? WHERE "output" IS NOT NULL AND "started_at" < ? AND NOT ${OPEN_RUN}`,
        params: [now, before(new Date(at.getTime() - 90 * DAY_MS))],
      },
      {
        sql: 'UPDATE "lead_attribution" SET "gclid" = NULL WHERE "gclid" IS NOT NULL AND "created_at" < ?',
        params: [before(new Date(at.getTime() - 90 * DAY_MS))],
      },
      { ...RFQ_ATTRIBUTION_SWEEP },
      { sql: 'DELETE FROM "drafts" WHERE "created_at" < ? AND "status" NOT IN (\'pending\', \'approved\')', params: [before(addMonths(at, -13))] },
      { ...RFQ_DRAFT_SWEEP },
      { sql: 'DELETE FROM "customer_access_links" WHERE "expires_at" < ?', params: [before(new Date(at.getTime() - 30 * DAY_MS))] },
      { sql: 'DELETE FROM "quote_shares" WHERE "expires_at" < ?', params: [before(new Date(at.getTime() - 30 * DAY_MS))] },
      { sql: 'DELETE FROM "notice_log" WHERE "created_at" < ?', params: [before(new Date(at.getTime() - 90 * DAY_MS))] },
      { sql: 'DELETE FROM "company_profiles" WHERE "expires_at" < ?', params: [before(at)] },
      { sql: 'DELETE FROM "company_lookups" WHERE "created_at" < ?', params: [before(new Date(at.getTime() - 90 * DAY_MS))] },
      { sql: 'DELETE FROM "lead_scores" WHERE "created_at" < ?', params: [before(addMonths(at, -13))] },
      { ...RFQ_SCORE_SWEEP },
      { sql: 'DELETE FROM "gsc_query_stats" WHERE "created_at" < ?', params: [before(addMonths(at, -6))] },
      { sql: 'DELETE FROM "oauth_state_uses" WHERE "used_at" < ?', params: [before(addMonths(at, -1))] },
      {
        sql: 'DELETE FROM "outreach_prospects" WHERE "created_at" < ? OR ("created_at" < ? AND "status" <> \'replied\')',
        params: [before(addMonths(at, -13)), before(new Date(at.getTime() - 90 * DAY_MS))],
      },
      { sql: 'DELETE FROM "assistant_requests" WHERE "created_at" < ?', params: [before(new Date(at.getTime() - 30 * DAY_MS))] },
      { sql: 'DELETE FROM "rfq_file_readings" WHERE "created_at" < ?', params: [before(new Date(at.getTime() - 90 * DAY_MS))] },
      { sql: 'DELETE FROM "radar_companies" WHERE "created_at" < ? AND "source" <> \'fairs\'', params: [before(new Date(at.getTime() - 180 * DAY_MS))] },
      { sql: 'DELETE FROM "radar_fairs" WHERE "ends_on" < ?', params: [new Date(at.getTime() - 30 * DAY_MS).toISOString().slice(0, 10)] },
      { ...FAIR_COMPANY_SWEEP },
      { sql: 'UPDATE "ai_visibility_answers" SET "excerpt" = NULL WHERE "excerpt" IS NOT NULL AND "created_at" < ?', params: [before(new Date(at.getTime() - 90 * DAY_MS))] },
      { sql: 'DELETE FROM "ai_visibility_answers" WHERE "created_at" < ?', params: [before(addMonths(at, -13))] },
      { sql: 'DELETE FROM "drafts" WHERE "subject_type" = \'outreach_prospect\' AND "subject_id" NOT IN (SELECT "id" FROM "outreach_prospects")', params: [] },
    ]);
    // jsonb key order (shorter keys first).
    return {
      runs_deleted: runs.changes,
      emails_deleted: emails.changes,
      excerpts_cleared: excerpts.changes,
      run_outputs_cleared: outputs.changes,
    };
  },
};
