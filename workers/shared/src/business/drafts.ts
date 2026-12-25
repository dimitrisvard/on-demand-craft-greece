// Drafts that wait for the owner's approval (table drafts, roadmap WP 1.2): channels, statuses and limits. Pure and
// without imports, so the dashboard uses it as well. The producer is createDraft() in workers/ops/src/drafts/.
//
// Rules
//   - channel has no CHECK in the database. A new channel = one entry in DRAFT_CHANNELS.
//   - hand_over_only: the system never sends on this channel; after the approval the owner opens the target and pastes
//     the text himself (PLAN section 2, rules 5 and 6). Such a channel cannot get a sender: the type of the sender
//     registry leaves it out and the registry refuses it when it is built.
//   - Any other channel is hand-over too, until a sender is registered for it (workers/ops/src/drafts/senders.ts).

interface DraftChannelInfo {
  /** English label (dashboard, Telegram). */
  label: string;
  hand_over_only: boolean;
  /** The approve button when the system acts on the approval (default 'Approve and send'). */
  approve?: string;
  /** The button that leads to the target (default 'Open target', after the approval 'Open and paste'). */
  open?: string;
  /** Buttons and closing words when the owner pastes the text himself (default 'Mark as posted', 'Not posted' / 'Reject').
   *  Not together with hand_over. */
  by_hand?: { done: string; not: string; marked: string; refused: string };
  /** The card after the system has acted (default 'Sent'). */
  done?: string;
  /** Its cards are about a marketplace request that partners can be asked to price. */
  partner_cost?: true;
  /** The text already lies at its target (a draft in the owner's mailbox): what the owner does (default 'Open and
   *  paste'), the closing button (default 'Mark as posted') and its refusal (default 'Not posted'). */
  hand_over?: { open: string; done: string; not_done: string };
}

export const DRAFT_CHANNELS = {
  reddit_reply: { label: 'Reddit reply', hand_over_only: true, open: 'Open thread' },
  techpilot_offer: { label: 'Techpilot offer', hand_over_only: true, open: 'Open on Techpilot', partner_cost: true },
  directory_listing: {
    label: 'Directory listing', hand_over_only: true, open: 'Open the directory',
    by_hand: { done: 'Mark as submitted', not: 'Decline', marked: 'Marked as submitted', refused: 'Declined' },
  },
  outreach_email: { label: 'Outreach e-mail', hand_over_only: true, hand_over: { open: 'Open in Gmail', done: 'Mark as sent', not_done: 'Not sent' } },
  social_script: { label: 'Social script', hand_over_only: true },
  linkedin_post: { label: 'LinkedIn post', hand_over_only: false, approve: 'Approve and post' },
  facebook_post: { label: 'Facebook post', hand_over_only: false, approve: 'Approve and post' },
  case_study_request: { label: 'Question about a case study', hand_over_only: false },
  case_study: { label: 'Case study', hand_over_only: false, approve: 'Approve and publish', done: 'Published' },
  review_request: { label: 'Review request', hand_over_only: false },
  missing_info: { label: 'Missing information', hand_over_only: false },
  order_update: { label: 'Order update', hand_over_only: false },
  quote_follow_up: { label: 'Quote follow-up', hand_over_only: false },
  article_topic: { label: 'Article topic', hand_over_only: false, approve: 'Approve topic', done: 'Added to the article titles' },
  article_merge: { label: 'Articles to merge', hand_over_only: true, open: 'Open articles' },
  article_edit: { label: 'Article change', hand_over_only: false, approve: 'Approve and change', done: 'Changed on the website' },
  test: { label: 'Test', hand_over_only: true },
} as const satisfies Record<string, DraftChannelInfo>;

export type DraftChannel = keyof typeof DRAFT_CHANNELS;
export type HandOverOnlyChannel = { [K in DraftChannel]: (typeof DRAFT_CHANNELS)[K]['hand_over_only'] extends true ? K : never }[DraftChannel];
/** Channels that may get a sender. */
export type SendableChannel = Exclude<DraftChannel, HandOverOnlyChannel>;

/** pending -> approved -> sent | posted_by_owner; rejected and expired from pending or approved. */
export type DraftStatus = 'pending' | 'approved' | 'sent' | 'posted_by_owner' | 'rejected' | 'expired';
export const OPEN_DRAFT_STATUSES: readonly DraftStatus[] = ['pending', 'approved'];

export const DRAFT_TITLE_MAX = 120;
export const DRAFT_SUBJECT_MAX = 200;
export const DRAFT_BODY_MAX = 10_000;
export const DRAFT_URL_MAX = 2_000;

export function isDraftChannel(v: unknown): v is DraftChannel {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(DRAFT_CHANNELS, v);
}

export function draftChannelInfo(channel: DraftChannel): DraftChannelInfo {
  return DRAFT_CHANNELS[channel];
}

/** The words of a hand-over card. */
export function handOverWords(channel: string): { open: string; done: string; not_done: string } {
  const info = isDraftChannel(channel) ? draftChannelInfo(channel) : undefined;
  return info?.hand_over ?? { open: 'Open and paste', done: info?.by_hand?.done ?? 'Mark as posted', not_done: info?.by_hand?.not ?? 'Not posted' };
}

/** The label; a channel this build does not know shows its key. */
export function draftChannelLabel(channel: string): string {
  return isDraftChannel(channel) ? DRAFT_CHANNELS[channel].label : channel.replace(/_/g, ' ');
}

/** The URL when it is a plain http(s) address, else null (never a script or data link). */
export function safeTargetUrl(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > DRAFT_URL_MAX) return null;
  try {
    const url = new URL(v);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** The first problem of a text, or null. The text is plain text: it is always shown and sent as text. */
export function draftTextProblem(t: { subject?: string | null; body?: string }): string | null {
  if (t.subject && t.subject.length > DRAFT_SUBJECT_MAX) return `The subject is longer than ${DRAFT_SUBJECT_MAX} characters`;
  if (t.body !== undefined && t.body.trim() === '') return 'The text is empty';
  if (t.body !== undefined && t.body.length > DRAFT_BODY_MAX) return `The text is longer than ${DRAFT_BODY_MAX.toLocaleString('en-US')} characters`;
  return null;
}
