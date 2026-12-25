// docs/roadmap/SWITCH-ON.md (roadmap WP 11) against the flag list: one block per flag, with the section and name of its
// card on the dashboard, the same cap, and the order of PLAN 0.8. A package that adds a flag adds its block.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FLAG_GROUPS, FLAG_REGISTRY, flagSpec } from '../../src/flags/registry';

const GUIDE = readFileSync(new URL('../../../../docs/roadmap/SWITCH-ON.md', import.meta.url), 'utf8');
const LINES = ['What it does', 'First', 'Switch on', 'Test in five minutes', 'First week', 'Switch off', 'Cost'];

const blocks = GUIDE.split(/^### /m).slice(1).map((text) => ({ key: /\(`([a-z0-9_.]+)`\)$/.exec(text.split('\n', 1)[0])?.[1] ?? '', text }));
const block = (key: string) => blocks.find((b) => b.key === key)?.text ?? '';
/** Written for a package that is not merged yet; counts as any other flag once it is in the list. */
const WAITING = ['portal.design_office'].filter((key) => flagSpec(key) === null);

describe('the guide for switching on', () => {
  it('has one block for every flag and none for an unknown one', () => {
    expect(blocks.map((b) => b.key).filter((key) => !WAITING.includes(key)).sort()).toEqual(Object.keys(FLAG_REGISTRY).sort());
  });

  it.each(Object.keys(FLAG_REGISTRY))('%s: all lines, the right card, the right cap', (key) => {
    const spec = flagSpec(key)!;
    const text = block(key);
    expect([...text.matchAll(/^- \*\*([^*]+):\*\* \S/gm)].map((m) => m[1])).toEqual(LINES);
    expect(text).toContain(`Section "${FLAG_GROUPS[spec.group]}", card **${spec.label}**`);
    const cap = spec.cost?.default_cap_cents;
    if (typeof cap === 'number') expect(text).toContain(`Cap ${(cap / 100).toFixed(2)} USD a month`);
    else expect(text).not.toMatch(/\bCap \d/);
  });

  // agent_retention_purge runs only inside the weekly report, and the privacy texts of these functions name times of deletion.
  it.each(['quote.no_account', 'agent.rfq_intake', 'site.ai_quote_tool', 'agent.enrichment', 'agent.lead_radar', 'agent.outreach'])(
    '%s: the weekly report is on before it',
    (key) => {
      expect(block('agent.ops_digest')).toMatch(/^2\.2 /);
      expect(/^- \*\*First:\*\* (.*)$/m.exec(block(key))?.[1]).toMatch(/\b2\.2 on\b/);
    },
  );

  // Gmail's confirmation reaches the owner only through the running intake, and mails that arrive before would all be read at once.
  it('sets up the forwarding from Gmail after the mail intake is switched on', () => {
    const text = block('agent.rfq_intake');
    expect(/^- \*\*First:\*\* (.*)$/m.exec(text)?.[1]).toContain('Not yet C6');
    expect(/^- \*\*Switch on:\*\* (.*)$/m.exec(text)?.[1]).toContain('set up the forwarding (C6)');
  });

  it('follows the order of PLAN 0.8', () => {
    const order = [
      'quote.no_account', 'quote.sketch_upload', 'quote.turnstile_enforce', 'agent.daily_digest', 'agent.rfq_intake', 'agent.quote', 'quote.options',
      'quote.partner_cost_link', 'site.drawing_check', 'site.calculators', 'site.materials', 'site.price_range', 'site.bend_data', 'agent.order_updates', 'agent.chat',
      'site.replacement_parts', 'agent.gsc_weekly', 'agent.social_drafts', 'agent.content_daily', 'site.addin_handover', 'agent.lead_radar', 'agent.outreach',
      'agent.techpilot', 'agent.directories', 'portal.design_office', 'quote.nda', 'portal.po_terms', 'site.whatsapp_link', 'agent.voice', 'site.call_button',
    ];
    expect(blocks.map((b) => b.key).filter((key) => order.includes(key))).toEqual(order);
  });
});
