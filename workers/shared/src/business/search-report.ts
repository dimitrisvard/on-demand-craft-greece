// The weekly Search Console report (table gsc_weekly_reports, roadmap WP 7.2): states and the shape of `summary`. Pure and
// without imports, so the dashboard uses it as well. Producer: workers/ops/src/workflows/gsc-weekly.ts.
//
// Queries are text that strangers typed into Google: show them as text only.

/** State of a report (and of agent_runs.output.state). */
export const REPORT_STATES = {
  ok: 'Figures read',
  /** No connection stored. */
  not_connected: 'Google is not connected. Press "Connect Google" in Settings, Integrations.',
  /** Google declined the stored connection, or it does not cover the property. */
  reconnect_needed: 'Google asks for a new sign-in. Press "Connect Google" in Settings, Integrations.',
  rate_limited: 'Google asked us to slow down. The next weekly run tries again.',
  unavailable: 'Google did not answer. The next weekly run tries again.',
} as const;
export type ReportState = keyof typeof REPORT_STATES;

export function reportStateText(state: string): string {
  return Object.prototype.hasOwnProperty.call(REPORT_STATES, state) ? REPORT_STATES[state as ReportState] : state.replace(/_/g, ' ');
}

export interface QueryChange {
  query: string;
  page: string;
  impressions: number;
  impressions_before: number;
  clicks: number;
  position: number;
}

export interface NearPage {
  page: string;
  impressions: number;
  clicks: number;
  position: number;
  /** The most shown search among those on positions 8 to 20 for this page. */
  query: string | null;
  /** 'proposed' = a card was made; otherwise why not (PROPOSAL_NOTES). */
  outcome: string;
}

export interface SearchSummary {
  clicks: number;
  impressions: number;
  clicks_before: number;
  impressions_before: number;
  queries: number;
  /** Pages of the current sitemap (static pages and published articles) by what Google last said about them. */
  index: {
    known: number;
    indexed: number;
    not_indexed: number;
    /** Never asked so far: a few hundred a week. */
    not_checked: number;
    checked_now: number;
    /** Google's own words for the reason, most frequent first. */
    reasons: Array<{ reason: string; pages: number }>;
    /** Some pages Google left out, newest check first. */
    examples: Array<{ page: string; reason: string }>;
  };
  rising: QueryChange[];
  near: NearPage[];
}

export const PROPOSAL_NOTES: Readonly<Record<string, string>> = Object.freeze({
  proposed: 'Proposal waits in Approvals',
  recent: 'Had a proposal in the last 8 weeks',
  not_an_article: 'Not an article',
  not_found: 'Not a published article',
  case_study: 'Case study: the text is the one the customer agreed to',
  no_query: 'No search on positions 8 to 20 was shown often enough',
  no_place: 'No heading fits the search',
  limit: 'More pages than proposals a week',
  shadow: 'Trial mode: no proposal',
  monthly_cap: 'AI cost cap reached',
  switched_off: 'Switched off during the run',
  refused: 'The proposed text did not pass the checks',
  unavailable: 'The AI did not answer',
});
