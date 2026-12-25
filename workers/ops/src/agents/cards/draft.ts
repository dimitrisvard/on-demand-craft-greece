// Card of a drafted text (roadmap WP 1.2). Two stages:
//   pending    the text and approve / edit (dashboard only) / reject
//   approved   hand-over: "Open and paste" with the text to copy, the link, and posted / reject
//
// Subject and text travel in card.text to Telegram only; approval.request() leaves them out of agent_runs.output (the
// dashboard reads them from the drafts row). The producer's title, target and details are business fields: never an address.

import { draftChannelInfo, draftChannelLabel, isDraftChannel, safeTargetUrl, type DraftStatus } from '../../../../shared/src/business/drafts';
import { cardOpenUrl, CARD_LINES_MAX, type CardV1 } from './index';

/** What approving does: the system sends, or the owner posts by hand. */
export type DraftMode = 'send' | 'hand_over';

export interface DraftCardInput {
  run_id: string;
  site_origin: string;
  mode: DraftMode;
  draft: { channel: string; status: DraftStatus; title: string; subject: string | null; body: string; target: string | null; target_url: string | null; details: Array<{ label: string; value: string }> };
  /** Shown first, e.g. why the draft is back. */
  note?: string;
}

export function draftCard(i: DraftCardInput): CardV1 {
  const d = i.draft;
  const handedOver = d.status === 'approved';
  const label = draftChannelLabel(d.channel);
  const url = safeTargetUrl(d.target_url);
  const lines: CardV1['lines'] = [];
  if (i.note) lines.push({ label: 'Note', value: i.note });
  if (d.target) lines.push({ label: 'For', value: d.target });
  // One line stays free for the decision.
  lines.push(...d.details.slice(0, CARD_LINES_MAX - 1 - lines.length));
  const info = isDraftChannel(d.channel) ? draftChannelInfo(d.channel) : null;
  const byHand = info?.by_hand;
  const send = info?.approve ?? 'Approve and send';
  return {
    v: 1,
    kind: 'draft',
    run_id: i.run_id,
    title: `${handedOver ? 'Open and paste' : 'Draft'} \u00b7 ${label} \u00b7 ${d.title}`,
    lines,
    flags: [],
    allowed_verbs: handedOver ? ['posted', 'reject'] : ['approve', 'edit', 'reject'],
    verb_labels: handedOver ? { reject: byHand?.not ?? 'Not posted', ...(byHand ? { posted: byHand.done } : {}) } : { approve: i.mode === 'send' ? send : 'Approve', ...(byHand ? { reject: byHand.not } : {}) },
    open_url: cardOpenUrl(i.site_origin, i.run_id),
    ...(url ? { link: { label: info?.open ?? (handedOver ? 'Open and paste' : 'Open target'), url } } : {}),
    text: { ...(d.subject ? { subject: d.subject } : {}), body: d.body, copy: handedOver },
  };
}
