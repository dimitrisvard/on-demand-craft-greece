// The channel filter of the Approvals page (roadmap WP 1.2): a draft card counts under its channel, any other card
// under its kind.
import type { AgentRunRow } from '@/types/agent';
import { draftChannelLabel } from '../../../../workers/shared/src/business/drafts';

const KIND_LABELS: Readonly<Record<string, string>> = {
  quote: 'Quotes',
  intake: 'New requests',
  reply: 'Replies',
  handoff: 'Orders',
  reorder: 'Reorders',
  order_status: 'Order status',
  failure: 'Failures',
  test: 'Test',
};

/** 'draft.<channel>' or the card kind. */
export function channelOf(run: Pick<AgentRunRow, 'output'>): string {
  const kind = run.output?.card_kind ?? run.output?.card?.kind ?? 'other';
  return kind === 'draft' ? `draft.${run.output?.draft_channel ?? 'other'}` : kind;
}

export interface ChannelCount {
  key: string;
  label: string;
  count: number;
}

/** The channels present, most cards first. */
export function channelCounts(runs: ReadonlyArray<Pick<AgentRunRow, 'output'>>): ChannelCount[] {
  const counts = new Map<string, number>();
  for (const run of runs) counts.set(channelOf(run), (counts.get(channelOf(run)) ?? 0) + 1);
  return [...counts]
    .map(([key, count]) => ({ key, count, label: key.startsWith('draft.') ? draftChannelLabel(key.slice(6)) : (KIND_LABELS[key] ?? key) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}
