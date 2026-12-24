// The Approvals page's helpers for drafts (roadmap WP 1.2): channel filter, edits, links.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => import('./mocks/supabase-client'));

import { channelCounts, channelOf } from '@/pages/dashboard/agent/channels';
import { draftEdits } from '@/utils/agentApi';
import { safeTargetUrl } from '../../workers/shared/src/business/drafts';

describe('channel filter', () => {
  const run = (card_kind: string, draft_channel?: string) => ({ output: { card_kind, draft_channel } }) as never;
  it('drafts count by channel, other cards by kind; an unknown channel shows its key', () => {
    const runs = [run('quote'), run('draft', 'reddit_reply'), run('draft', 'reddit_reply'), run('draft', 'new_channel'), run('test'), run('draft', 'test')];
    expect(channelOf(runs[1])).toBe('draft.reddit_reply');
    expect(channelCounts(runs)[0]).toEqual({ key: 'draft.reddit_reply', label: 'Reddit reply', count: 2 });
    expect(channelCounts(runs).map((c) => c.key)).toEqual(expect.arrayContaining(['quote', 'test', 'draft.test', 'draft.new_channel']));
    expect(channelCounts(runs).find((c) => c.key === 'draft.new_channel')?.label).toBe('new channel');
  });
});

describe('draft edits and links', () => {
  it('sends only what changed', () => {
    const draft = { subject: 'S', body: 'B' };
    expect(draftEdits(draft, 'S ', 'B')).toBeUndefined();
    expect(draftEdits(draft, 'S', 'C')).toEqual({ drafts: { body_text: 'C' } });
    expect(draftEdits({ subject: null, body: 'B' }, '', 'B')).toBeUndefined();
  });
  it('links are web addresses only', () => {
    expect(safeTargetUrl('https://www.reddit.com/r/x')).toBe('https://www.reddit.com/r/x');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', '/dashboard', null]) expect(safeTargetUrl(bad)).toBeNull();
  });
});
