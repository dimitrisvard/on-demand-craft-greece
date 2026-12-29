// Leads stored before 29 Dec 2026 hold HTML entities; the MCP tools print them as plain text.

import { expect, it } from 'vitest';
import { formatLead } from '../../src/mcp/format';

it('formatLead prints the title as plain text', () => {
  expect(formatLead({ id: 'x', title: 'I&#x27;m looking for Q&amp;A', source: 'hackernews', status: 'new', auto_score: 'high' })).toContain("[HIGH] I'm looking for Q&A");
});
