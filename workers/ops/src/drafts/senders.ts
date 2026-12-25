// The senders of approved drafts, by channel (roadmap WP 1.2). A channel without an entry is hand-over: the owner opens
// the target and pastes the text himself.
//
// Adding a sender = one entry in DRAFT_SENDERS. Rules for a sender
//   - It sends exactly draft.subject and draft.body (the approved text) and finds the recipient itself from
//     draft.subject_type/subject_id or draft.meta (ids; no address is stored in a draft).
//   - It passes idempotency_key to its provider and sets idempotent: true only when the provider then ignores a second
//     call. Without that it runs at most once: after an unclear end the owner is asked again instead.
//   - code is a short fixed word ('no_recipient', 'http_422'): it is logged and shown. Never an address or a text.
//   - ready() says whether the account it needs is connected. While it is not, the channel is hand-over: the card says
//     "Open and paste" instead of promising a send that must fail.
//   - A channel marked hand_over_only cannot have a sender: the type refuses it, senderRegistry() refuses it when the
//     registry is built, and senderFor() ignores it.

import { DRAFT_CHANNELS, isDraftChannel, type SendableChannel } from '../../../shared/src/business/drafts';
import { CASE_STUDY_REQUEST_SENDER } from '../case-studies/mail';
import { CASE_STUDY_SENDER } from '../case-studies/publish';
import { missingInfoSender } from '../missing-info/send';
import type { OpsEnv } from '../env';
import { ORDER_MAIL_SENDER } from '../orders/sender';
import type { Ports } from '../ports/index';
import { facebookSender, linkedinSender } from '../social-drafts/send';
import { quoteFollowUpSender } from './quote-follow-up';
import { articleEditSender } from '../search-console/article-edit';
import { articleTopicSender } from '../topics/accept';
import type { DraftRow } from './store';

export interface SendInput {
  env: OpsEnv;
  ports: Ports;
  draft: DraftRow;
  /** 'draft:<id>:v<version>': the same for every attempt of one approved text. */
  idempotency_key: string;
}

/** ref: the provider's id of what was sent. */
export type SendResult = { ok: true; ref?: string } | { ok: false; code: string; retryable: boolean };

export interface DraftSender {
  idempotent: boolean;
  /** Left out = always ready. */
  ready?(env: OpsEnv): boolean;
  send(i: SendInput): Promise<SendResult>;
}

export type SenderMap = Readonly<Partial<Record<SendableChannel, DraftSender>>>;
export type SenderRegistry = ReadonlyMap<string, DraftSender>;

/** Throws on a channel that is unknown or hand-over only. */
export function senderRegistry(senders: SenderMap): SenderRegistry {
  for (const channel of Object.keys(senders)) {
    if (!isDraftChannel(channel) || DRAFT_CHANNELS[channel].hand_over_only) throw new Error(`no sender allowed for draft channel ${channel}`);
  }
  return new Map(Object.entries(senders));
}

export const DRAFT_SENDERS: SenderRegistry = senderRegistry({
  // Roadmap WP 2.3.
  quote_follow_up: quoteFollowUpSender,
  // Roadmap WP 4.3.
  missing_info: missingInfoSender,
  // Roadmap WP 4.4 and 7.5.
  order_update: ORDER_MAIL_SENDER,
  review_request: ORDER_MAIL_SENDER,
  // Roadmap WP 7.2.
  article_edit: articleEditSender,
  // Roadmap WP 7.4.
  case_study_request: CASE_STUDY_REQUEST_SENDER,
  case_study: CASE_STUDY_SENDER,
  // Roadmap WP 7.3.
  linkedin_post: linkedinSender(),
  facebook_post: facebookSender(),
  // Roadmap WP 7.1.
  article_topic: articleTopicSender,
});

export function senderFor(channel: string, registry: SenderRegistry = DRAFT_SENDERS): DraftSender | null {
  if (!isDraftChannel(channel) || DRAFT_CHANNELS[channel].hand_over_only) return null;
  return registry.get(channel) ?? null;
}

/** As senderFor, and its account is connected. */
export function readySenderFor(env: OpsEnv, channel: string, registry: SenderRegistry): DraftSender | null {
  const sender = senderFor(channel, registry);
  return sender && (sender.ready?.(env) ?? true) ? sender : null;
}
