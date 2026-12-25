// The rule table (src/notify/rules.ts): one rule for every type, both ways; unknown types; quiet hours. And the one
// interface: no other file of the Worker sends to Telegram.

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUSINESS_EVENT_TYPES } from '../../../shared/src/business/events';
import { decide, DIGEST_PATHS, isQuiet, NOTICE_TYPES, NOTIFY_RULES, ruleFor, UNKNOWN_RULE } from '../../src/notify/rules';

const at = (iso: string) => new Date(iso);

describe('the rule table', () => {
  it('has exactly one rule for each business event type and each notice type, and no other', () => {
    const types = [...BUSINESS_EVENT_TYPES, ...NOTICE_TYPES];
    expect(new Set(types).size).toBe(types.length);
    expect(Object.keys(NOTIFY_RULES).sort()).toEqual([...types].sort());
    for (const type of types) expect(['instant', 'digest'], type).toContain(ruleFor(type).route);
  });

  it('sends at once what the plan names, and nothing else', () => {
    const instant = Object.entries(NOTIFY_RULES).filter(([, r]) => r.route === 'instant').map(([t]) => t).sort();
    expect(instant).toEqual(['approval_waiting', 'call_missed', 'call_received', 'forward_confirmation', 'hot_lead', 'low_rating', 'partner_cost', 'quote_won', 'rfq_received', 'run_failed', 'service_problem', 'summary', 'test', 'urgent_request']);
    const breaks = Object.entries(NOTIFY_RULES).filter(([, r]) => 'breaks_quiet' in r).map(([t]) => t).sort();
    expect(breaks).toEqual(['low_rating', 'run_failed', 'service_problem']);
  });

  it('a type without a rule goes to the digest, names of object members included', () => {
    for (const type of ['something_new', 'constructor', '__proto__', '']) {
      expect(ruleFor(type), type).toBe(UNKNOWN_RULE);
      expect(decide(type, {}, at('2026-12-24T12:00:00Z')), type).toBe('digest');
    }
  });

  it('labels are different and fixed words, paths are dashboard pages of the app', () => {
    const labels = Object.values(NOTIFY_RULES).map((r) => r.label);
    expect(new Set(labels).size).toBe(labels.length);
    const app = readFileSync(fileURLToPath(new URL('../../../../src/App.tsx', import.meta.url)), 'utf8');
    for (const path of Object.values(DIGEST_PATHS)) expect(app, path).toMatch(new RegExp(`["']/?${path.slice(1)}["']|["']${path.replace('/dashboard/', '')}["']`));
  });
});

describe('quiet hours', () => {
  const night = { quiet_from: '22:00', quiet_to: '07:00', time_zone: 'Europe/Athens' };

  it('a range over midnight in local time, winter and summer', () => {
    expect(isQuiet(night, at('2026-12-24T19:59:00Z'))).toBe(false); // 21:59
    expect(isQuiet(night, at('2026-12-24T20:00:00Z'))).toBe(true); // 22:00
    expect(isQuiet(night, at('2026-12-25T04:59:00Z'))).toBe(true); // 06:59
    expect(isQuiet(night, at('2026-12-25T05:00:00Z'))).toBe(false); // 07:00
    expect(isQuiet(night, at('2026-07-01T19:00:00Z'))).toBe(true); // 22:00 in summer
    expect(isQuiet(night, at('2026-07-01T04:00:00Z'))).toBe(false); // 07:00 in summer
  });

  it('a range within a day, and the default time zone', () => {
    const noon = { quiet_from: '13:00', quiet_to: '15:00' };
    expect(isQuiet(noon, at('2026-12-24T11:00:00Z'))).toBe(true);
    expect(isQuiet(noon, at('2026-12-24T13:00:00Z'))).toBe(false);
  });

  it('none, half a pair, equal, unreadable or an unknown zone: no quiet hours', () => {
    for (const v of [{}, { quiet_from: '22:00' }, { quiet_from: '08:00', quiet_to: '08:00' }, { quiet_from: '25:00', quiet_to: '07:00' }, { quiet_from: 22, quiet_to: 7 }, { ...night, time_zone: 'Mars/Base' }, { ...night, time_zone: 3 }]) {
      expect(isQuiet(v, at('2026-12-24T23:00:00Z')), JSON.stringify(v)).toBe(false);
    }
  });

  it('hold instant notices, but not failures, a test card or the digest', () => {
    const t = at('2026-12-24T23:00:00Z');
    expect(decide('rfq_received', night, t)).toBe('hold');
    expect(decide('approval_waiting', night, t)).toBe('hold');
    expect(decide('run_failed', night, t)).toBe('send');
    expect(decide('service_problem', night, t)).toBe('send');
    expect(decide('test', night, t)).toBe('send');
    expect(decide('summary', night, t)).toBe('send');
    expect(decide('tender_found', night, t)).toBe('digest');
  });
});

describe('one interface', () => {
  it('only notify() and the two Telegram ports send a message', () => {
    const root = fileURLToPath(new URL('../../src/', import.meta.url));
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts'));
    const senders = files.filter((f) => /telegram\.send(Card|Text)\(|telegramText\.send\(|\/sendMessage`|'sendMessage'/.test(readFileSync(root + f, 'utf8'))).sort();
    // rfq-notify.ts holds the channel of the data plane; social.ts an adapter for the cost cap, which calls notify().
    expect(senders).toEqual(['data-plane/functions/social.ts', 'data-plane/rfq-notify.ts', 'ports/http-adapters.ts', 'ports/p5.ts']);
    const sites = ['../../../../api/tender-scan.js', '../../../../api/funded-startups.js'].map((f) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8'));
    for (const text of sites) expect(text).not.toContain('api.telegram.org');
  });
});
