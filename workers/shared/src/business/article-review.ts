// A generated article that waits for a person (table article_reviews, roadmap WP 7.1): what the function article-review
// answers and the dashboard shows. Types and fixed words only: Workers and the dashboard load this file.

/** waiting: the check is queued or runs; failed: it did not finish (error says why); off: written without a check. */
export type ReviewState = 'waiting' | 'checked' | 'failed' | 'off';

/** number, standard, claim: a statement without a proof. not_checked: nobody has compared this paragraph yet. */
export type PointKind = 'number' | 'standard' | 'claim' | 'not_checked';

export interface ReviewPoint {
  id: string;
  kind: PointKind;
  /** The words of the paragraph the point is about; for not_checked the whole paragraph. */
  text: string;
  /** Confirmed by a person. */
  confirmed: boolean;
}

export type SegmentField = 'title' | 'excerpt' | 'meta_title' | 'meta_description' | 'content';

/** One paragraph, heading, list item or table row, in reading order. */
export interface ReviewSegment {
  field: SegmentField;
  heading: boolean;
  text: string;
  points: ReviewPoint[];
  /** Statements with a proof, and where it stands. */
  proven: Array<{ text: string; source: string }>;
}

export interface ReviewView {
  article_id: string;
  title: string;
  state: ReviewState;
  error: string | null;
  /** Points that still block publishing. */
  open: number;
  segments: ReviewSegment[];
}

export interface ReviewListItem {
  article_id: string;
  title: string;
  state: ReviewState;
  open: number;
  created_at: string;
}

/** Drafts that may wait before the daily job stops writing new ones. */
export const DRAFTS_WAITING_MAX = 5;

const CHECK_ERRORS: Readonly<Record<string, string>> = {
  monthly_cap: 'the monthly cost limit for topics and fact check is reached',
  switched_off: 'the check was switched off',
  not_queued: 'the check could not be started',
};

/** Why a check did not finish, in words. */
export const checkErrorText = (code: string | null): string => CHECK_ERRORS[code ?? ''] ?? 'the AI service did not answer as expected';

/** Answer of POST /functions/v1/article-review {op: 'get' | 'confirm' | 'check'}. */
export interface ReviewAnswer {
  /** null: this article needs no release (written by hand, or published already). */
  review: ReviewView | null;
  /** The check can be started again. */
  can_check: boolean;
  /** Nothing is being checked: a person may confirm that they have read every paragraph that was not checked. */
  can_read_all: boolean;
}

export interface PublishAnswer {
  published: true;
  url: string;
  /** Language versions queued now; 0 = the next daily run queues them. */
  translations: number;
}
