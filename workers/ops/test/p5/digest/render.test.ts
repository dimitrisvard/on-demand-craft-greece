// O5: the digest e-mail and the Telegram line: section order, escaping of every value (model output included), the
// fallback when the summary is missing, stuck links, the narrative input (figures only) and the line format.

import { describe, expect, it } from 'vitest';
import type { DigestAdditions } from '../../../src/digest/additions';
import { collectMetrics, reportWindow, type DigestMetrics } from '../../../src/digest/collect';
import { additionRows, DIGEST_SECTIONS, escapeHtml, figureRows, narrativeInput, narrativeLines, renderDigest, sectionsOf, telegramLine } from '../../../src/digest/render';
import { collectStuck, type StuckReport } from '../../../src/digest/stuck';
import { digestHarness, VECTORS } from './helpers';

async function figures(): Promise<{ m: DigestMetrics; s: StuckReport }> {
  const h = digestHarness();
  const w = reportWindow(VECTORS.iso_week)!;
  return { m: await collectMetrics(h.db, w), s: await collectStuck(h.db, w, new Date(VECTORS.now)) };
}

const SITE = 'https://www.micronshub.eu';
const RUN = 'd5000000-0000-4000-8000-000000000001';
const ADDED: DigestAdditions = {
  mail: { bounced: 2, complained: 1 },
  forms: { quote: { refused: 3, server: 1 } },
  costs: [
    { key: 'agent.quote', label: 'Prepare quotes', spent_cents: 812.4, cap_cents: 2000, unpriced_runs: 2 },
    { key: 'agent.content_daily', label: 'Daily article', spent_cents: 40, cap_cents: null, unpriced_runs: 0 },
  ],
  site: { person: { h1: 4 }, waiting: 2, fixed: 5 },
  needs_you: [{ rule: 'approval', text: 'Decide about a quote & more', path: `/dashboard/approvals?run=${RUN}` }],
};

describe('renderDigest', () => {
  it('subject, sections in order, every figure row in the text part', async () => {
    const { m, s } = await figures();
    expect(renderDigest({ metrics: m, stuck: s, additions: ADDED, narrative: { ok: false, lines: [] }, siteOrigin: SITE, search: [] }).text).not.toContain('Google search');
    expect(renderDigest({ metrics: m, stuck: s, additions: ADDED, narrative: { ok: false, lines: [] }, siteOrigin: SITE, search: ['<b> 3'] }).html).toContain('<h3>Google search</h3><ul><li>&lt;b&gt; 3</li></ul>');
    const r = renderDigest({ metrics: m, stuck: s, additions: ADDED, narrative: { ok: true, lines: ['Line one.', 'Line two.', 'Line three.', 'Line four.', 'Line five.'] }, siteOrigin: SITE });
    expect(r.subject).toBe('MicronsHub ops digest 2026-W41 (2026-10-05 to 2026-10-11)');
    const titles = ['Needs you', 'Summary', 'Pipeline', 'Quotes', 'Orders and margin', 'Agents and cost', 'AI cost against the caps', 'Content and lag', 'Collectors', 'Marketing', 'Mail and forms', 'Site check', 'Stuck items'];
    let at = -1;
    for (const t of titles) {
      const i = r.text.indexOf(`\n${t}\n`);
      expect(i, t).toBeGreaterThan(at);
      at = i;
      expect(r.html).toContain(`<h3>${t}</h3>`);
    }
    expect(sectionsOf(DIGEST_SECTIONS, ADDED)).toHaveLength(titles.length);
    // Supplier enquiries (WP 9.5): counts, once there is an enquiry.
    expect(r.text).not.toContain('supplier enquiries');
    const enquiries = renderDigest({ metrics: m, stuck: s, additions: { ...ADDED, suppliers: { received: 2, waiting: 1, accepted: 3 } }, narrative: { ok: false, lines: [] }, siteOrigin: SITE }).text;
    expect(enquiries).toContain('supplier enquiries in the week: 2');
    expect(enquiries).toContain('supplier enquiries without a decision (now): 1');
    expect(enquiries).toContain('supplier enquiries accepted, not yet a partner (now): 3');
    // Supplier directories (WP 6.3): a section of its own once there is an entry.
    expect(r.text).not.toContain('Supplier directories');
    const more = { ...ADDED, directories: { proposed: 3, submitted: 1, listed: 0, lost: 0 } };
    expect(renderDigest({ metrics: m, stuck: s, additions: more, narrative: { ok: false, lines: [] }, siteOrigin: SITE }).text).toContain('\nSupplier directories\n  proposed in the week: 3\n');
    // Replacement parts (WP 10.7): only in a week with a request.
    expect(r.text).not.toContain('Replacement parts');
    const parts = { ...ADDED, replacement: { received: 2, person: 1 } };
    expect(renderDigest({ metrics: m, stuck: s, additions: parts, narrative: { ok: false, lines: [] }, siteOrigin: SITE }).text).toContain("\nReplacement parts\n  requests received: 2\n  need a drawing and a person's check: 1\n");
    for (const row of [...figureRows(m, s), ...additionRows(ADDED)]) expect(r.text).toContain(`  ${row.figure}: ${row.value}`);
    expect(r.text).toContain('- Line five.');
  });

  it('the figures of WP 1.7, and the list "Needs you" with its links (left out when it is empty)', async () => {
    const { m, s } = await figures();
    const input = { metrics: m, stuck: s, narrative: { ok: true as const, lines: ['x'] }, siteOrigin: SITE };
    expect(additionRows(ADDED).map((r) => `${r.figure}: ${r.value}`)).toEqual([
      'Prepare quotes: this month so far (now): 8.12 USD of 20.00 USD (and 2 runs without a known price)',
      'Daily article: this month so far (now): 0.40 USD (no cap)',
      'mails bounced: 2',
      'mails marked as spam: 1',
      'quote form: failed attempts: 4',
      'quote form: refused (missing or invalid data, expired sign-in): 3',
      'quote form: our server failed: 1',
      'open findings (now): 6',
      'needs a look: pages without one main heading: 4',
      'waits for the nightly repair: 2',
      'fixed in the week: 5',
    ]);
    const r = renderDigest({ ...input, additions: ADDED });
    expect(r.text).toContain(`\nNeeds you\n1. Decide about a quote & more: ${SITE}/dashboard/approvals?run=${RUN}\n`);
    expect(r.html).toContain(`<li><a href="${SITE}/dashboard/approvals?run=${RUN}">Decide about a quote &amp; more</a></li>`);
    const none = renderDigest({ ...input, additions: { ...ADDED, needs_you: [] } });
    expect(none.text + none.html).not.toContain('Needs you');
  });

  it('escapes model output and every value written into HTML', async () => {
    const { m, s } = await figures();
    const evil = '<img src=x onerror="alert(1)"> & <script>';
    const r = renderDigest({ metrics: { ...m, agents: { ...m.agents, by_agent: [{ agent: '<b>x</b>', runs: 1, failed: 0, skipped: 0, usd: '0.00' }] } }, stuck: s, additions: ADDED, narrative: { ok: true, lines: [evil] }, siteOrigin: SITE });
    expect(r.html).not.toContain('<img');
    expect(r.html).not.toContain('<script>');
    expect(r.html).not.toContain('<b>x</b>');
    expect(r.html).toContain(escapeHtml(evil));
    expect(escapeHtml(`a"b'c`)).toBe('a&quot;b&#39;c');
  });

  it('a missing summary is stated; the figures are complete anyway', async () => {
    const { m, s } = await figures();
    const r = renderDigest({ metrics: m, stuck: s, additions: ADDED, narrative: { ok: false, lines: [], code: 'llm_unavailable' }, siteOrigin: SITE });
    expect(r.text).toContain('Summary unavailable this week (llm_unavailable); the figures below are complete.');
    expect(r.html).toContain('Summary unavailable this week (llm_unavailable)');
  });

  it('stuck items link to the approvals page; no address, name or message text', async () => {
    const { m, s } = await figures();
    const r = renderDigest({ metrics: m, stuck: s, additions: ADDED, narrative: { ok: true, lines: ['x'] }, siteOrigin: `${SITE}/` });
    expect(r.html).toContain(`href="${SITE}/dashboard/approvals?run=d4000000-0000-4000-8000-000000000009"`);
    expect(r.html).toContain(`href="${SITE}/dashboard/approvals?run=d4000000-0000-4000-8000-000000000007"`);
    expect(r.text).toContain('quote b2000000 awaiting approval since 2026-10-11 23:59 UTC');
    for (const text of [r.text, r.html]) {
      expect(text).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
      expect(text).not.toContain('Vector One');
    }
  });
});

describe('narrative input and output', () => {
  it('the input holds figures only (no ids, names or addresses)', async () => {
    const { m, s } = await figures();
    const json = JSON.stringify(narrativeInput(m, s));
    expect(json).not.toMatch(/[0-9a-f]{8}-0000-4000-8000-/);
    expect(json).not.toContain('@');
    expect(json).not.toContain('Vector');
    expect(JSON.parse(json)).toMatchObject({ week: '2026-W41', pipeline: { rfqs: 3 }, stuck: { runs_older_than_48h: 2, quotes_awaiting_approval: 1, cad_jobs_failed: 2 } });
  });

  it('keeps at most five non-empty lines of at most 300 characters', () => {
    expect(narrativeLines({ lines: ['a', ' ', 'b\n c', 'd', 'e', 'f', 'g'] })).toEqual(['a', 'b c', 'd', 'e', 'f']);
    expect(narrativeLines({ lines: ['x'.repeat(400)] })?.[0]).toHaveLength(300);
    expect(narrativeLines({ lines: [] })).toBeNull();
    expect(narrativeLines({ lines: [1, 2] })).toBeNull();
    expect(narrativeLines({})).toBeNull();
    expect(narrativeLines(null)).toBeNull();
  });
});

describe('telegramLine', () => {
  it('names the reported week, RFQs, quotes and win rate', async () => {
    const { m } = await figures();
    expect(telegramLine(m)).toBe('Digest W41 sent: 3 RFQs, 4 quotes, win rate 33.3 %');
    expect(telegramLine({ ...m, quotes: { ...m.quotes, win_rate_pct: null } })).toBe('Digest W41 sent: 3 RFQs, 4 quotes, win rate n/a %');
  });
});
