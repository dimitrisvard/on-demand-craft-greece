// The approval card of a drafted text (roadmap WP 1.2, WP 6.2): a draft that already lies in the owner's mailbox is only opened;
// a text for another website is still copied first.
import { createElement } from 'react';
import { DraftCard } from '@/pages/dashboard/agent/DraftCard';
import type { AgentRunRow, DraftCardRow } from '@/types/agent';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { render, type Mounted } from './helpers';

const draft = (o: Partial<DraftCardRow>): DraftCardRow => ({ id: 'd1', channel: 'outreach_email', status: 'approved', title: 'Maker', subject: 'Parts', body: 'Hello', version: 1, language: 'en', target: 'Maker, GB', target_url: 'https://mail.google.com/mail/#drafts/m1', details: [], expires_at: '2027-01-11T00:00:00Z', ...o }) as DraftCardRow;
const run = (labels: Record<string, string>) => ({ id: 'r1', approval_token_sha256: 'x', output: { allowed_verbs: ['posted', 'reject'], draft_mode: 'hand_over', card: { verb_labels: labels } } }) as unknown as AgentRunRow;
let mounted: Mounted | null = null;
afterEach(async () => { await mounted?.unmount(); mounted = null; });
const show = async (d: DraftCardRow, labels: Record<string, string> = {}) => {
  mounted = await render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, createElement(DraftCard, { run: run(labels), draft: d, api: {} as never, onChanged: () => {} }))));
};
const text = () => document.body.textContent ?? '';

describe('DraftCard', () => {
  it('a mail to a new company: "Open in Gmail", read-only, and it says that only the owner sends', async () => {
    await show(draft({}), { posted: 'Mark as sent', reject: 'Not sent' });
    const link = document.querySelector('[data-testid="copy-open"]') as HTMLAnchorElement;
    expect([link.textContent, link.href, link.target]).toEqual(['Open in Gmail', 'https://mail.google.com/mail/#drafts/m1', '_blank']);
    expect(text()).toContain('the system does not send it');
    expect(text()).not.toContain('Copy text');
    expect(document.querySelector('[data-testid="verb-posted"]')?.textContent).toBe('Mark as sent');
    expect(document.querySelector('[data-testid="verb-reject"]')?.textContent).toBe('Not sent');
    expect((document.querySelector('[data-testid="draft-text"]') as HTMLTextAreaElement).readOnly).toBe(true);
  });

  it('an answer for another website is copied and pasted as before', async () => {
    await show(draft({ channel: 'reddit_reply', target_url: 'https://www.reddit.com/r/x' }));
    expect(document.querySelector('[data-testid="copy-open"]')?.textContent).toBe('Copy text and open thread');
    expect(text()).toContain('Open and paste');
    expect(document.querySelector('[data-testid="verb-posted"]')?.textContent).toBe('Mark as posted');
  });
});
