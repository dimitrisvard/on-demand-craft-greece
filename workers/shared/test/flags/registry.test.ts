// The flag list (src/flags/registry.ts, roadmap WP 1.3) against the migrated database and its own rules. A package
// that adds a flag adds one entry and one seed row; these tests name what is missing when it forgets one of them.

import { describe, expect, it } from 'vitest';
import { SCHEMA } from '../../src/data/schema.generated';
import {
  CAP_FIELD,
  CAP_MAX_CENTS,
  editableSettings,
  FLAG_GROUPS,
  FLAG_REGISTRY,
  flagSpec,
  isEditableFlag,
  isFieldSet,
  monthlyCapCents,
  publicFlagKeys,
  settingProblem,
  type FlagRegistry,
  type FlagSetting,
} from '../../src/flags/registry';
import { createSqliteDriver } from '../helpers/sqlite-driver';

const REGISTRY: FlagRegistry = FLAG_REGISTRY;
const ENTRIES = Object.entries(REGISTRY);

/** Agent flags without paid AI calls: they collect or count data only, or (site_repair) hand paid work to the queue of another flag. A new agent.* flag needs a cost entry or a line here. */
const NO_AI_COST = ['agent.growth.hn', 'agent.growth.tenders', 'agent.growth.scrapers', 'agent.growth.xometry', 'agent.daily_digest', 'agent.site_repair', 'agent.translation_check', 'agent.order_updates', 'agent.enrichment', 'agent.techpilot', 'agent.lead_radar'];

const TEST: FlagRegistry = {
  'quote.test_box': {
    group: 'quotes', label: 'Test box', summary: 'Shows a test box on the quote page.', edit: true,
    cost: { agents: ['test_box'], default_cap_cents: 500 },
    settings: [{ field: 'text_id', label: 'Text', type: 'choice', options: ['a', 'b'] }],
    public_values: ['live'],
  },
  'site.locked': { group: 'website', label: 'Locked', summary: 'Is not for the dashboard.', edit: false },
  'seo.wrong': { group: 'infrastructure', label: 'Wrong', summary: 'Must never be editable.', edit: true },
};

describe('the list and the database', () => {
  it('every key has exactly one seed row and every seed row has an entry', () => {
    const { db } = createSqliteDriver() as unknown as { db: { prepare(sql: string): { all(): Array<{ key: string }> } } };
    const keys = db.prepare('SELECT "key" FROM "feature_flags" ORDER BY "key"').all().map((r) => r.key);
    // dashboard.growth_tools only shows menu entries (OWNER-TASKS C3): it has a row and no card.
    expect(keys).toContain('dashboard.growth_tools');
    expect(keys.filter((key) => key !== 'dashboard.growth_tools')).toEqual(Object.keys(REGISTRY).sort());
  });

  it('every table a flag needs, and every column it asks for, exists', () => {
    for (const [key, spec] of ENTRIES) {
      for (const need of spec.needs ?? []) {
        if (need.kind !== 'table') continue;
        const table = (SCHEMA.tables as Record<string, { columns: ReadonlyArray<{ name: string }> }>)[need.table];
        expect(table, `${key}: ${need.table}`).toBeDefined();
        for (const column of Object.keys(need.where ?? {})) expect(table.columns.map((c) => c.name), key).toContain(column);
      }
    }
  });
});

describe('the entries', () => {
  it.each(ENTRIES)('%s: a known group, a label, one plain sentence, a reason for every need', (key, spec) => {
    expect(key).toMatch(/^[a-z]+(\.[a-z0-9_]+)+$/);
    expect(Object.keys(FLAG_GROUPS)).toContain(spec.group);
    expect(spec.label.length).toBeGreaterThan(2);
    expect(spec.summary).toMatch(/^[A-Z].{15,200}\.$/);
    expect(spec.summary.match(/\.(\s|$)/g)).toHaveLength(1);
    for (const need of spec.needs ?? []) {
      expect(need.first).toMatch(/^[A-Z].{10,200}\.$/);
      if (need.kind === 'env') expect(need.names.length).toBeGreaterThan(0);
      // An admin must be able to enter a value the flag needs.
      if (need.kind === 'value') expect((spec.settings ?? []).map((s) => s.field), key).toContain(need.field);
    }
    if (spec.public_values && !spec.public_state) expect(key).toMatch(/^(quote|site|portal)\./);
    if (spec.public_state) expect(key).toMatch(/^agent\./);
    for (const field of spec.public_values ?? []) expect(field, key).not.toMatch(/cap|cost|cents|score|price|mail/);
    if (spec.group === 'infrastructure') expect(spec.edit).toBe(false);
  });

  it('every agent flag has a monthly cap entry, or is listed here as an agent without paid AI calls', () => {
    const without = ENTRIES.filter(([key, spec]) => key.startsWith('agent.') && !spec.cost).map(([key]) => key);
    expect(without.sort()).toEqual([...NO_AI_COST].sort());
  });

  it('an agent counts for one flag only, and a default cap is a sane amount', () => {
    const agents = ENTRIES.flatMap(([, spec]) => spec.cost?.agents ?? []);
    expect(new Set(agents).size).toBe(agents.length);
    for (const [key, spec] of ENTRIES) {
      if (!spec.cost) continue;
      expect(spec.cost.agents.length, key).toBeGreaterThan(0);
      const cap = spec.cost.default_cap_cents;
      if (cap !== null) expect(cap > 0 && cap <= CAP_MAX_CENTS, key).toBe(true);
    }
  });

  it('only the daily article, which runs in production, has no cap by default', () => {
    expect(ENTRIES.filter(([, s]) => s.cost?.default_cap_cents === null).map(([key]) => key)).toEqual(['agent.content_daily']);
  });
});

describe('which keys', () => {
  it('editable by entry, never by prefix; seo.* and api.* never', () => {
    expect(isEditableFlag('agent.quote')).toBe(true);
    for (const key of ['seo.strict_404', 'api.forward_to_vercel', 'quote.unknown', 'site.x', 'portal.x', 'agent.other', 'toString', '__proto__', '']) expect(isEditableFlag(key), key).toBe(false);
    expect(['quote.test_box', 'site.locked', 'seo.wrong'].map((k) => isEditableFlag(k, TEST))).toEqual([true, false, false]);
    expect(flagSpec('constructor')).toBeNull();
  });

  it('public keys: quote.*, site.* and portal.*, and agents that say so', () => {
    expect(publicFlagKeys(TEST)).toEqual(['quote.test_box', 'site.locked']);
    expect(publicFlagKeys().filter((k) => !/^(quote|site|portal)\./.test(k))).toEqual(['agent.chat']);
    expect(FLAG_REGISTRY['agent.chat'].public_values).toEqual(['pages', 'contact_text']);
    expect(publicFlagKeys({ 'seo.wrong': { ...TEST['seo.wrong'], public_state: true } })).toEqual([]);
    // A flag of staff and partners only: visitors do not learn of it.
    expect(publicFlagKeys()).not.toContain('quote.options');
    expect(publicFlagKeys()).not.toContain('quote.partner_cost_link');
  });
});

describe('the cap', () => {
  it('value of the row, else the default; null = no cap; a broken value falls back to the default', () => {
    const cap = (value: Record<string, unknown> | null) => monthlyCapCents('quote.test_box', value, TEST);
    expect(cap({ [CAP_FIELD]: 1250 })).toBe(1250);
    expect(cap({ [CAP_FIELD]: 0 })).toBe(0);
    expect(cap({ [CAP_FIELD]: null })).toBeNull();
    expect([cap({}), cap(null)]).toEqual([500, 500]);
    for (const bad of [-1, '100', Number.NaN, Infinity, true]) expect(cap({ [CAP_FIELD]: bad }), String(bad)).toBe(500);
    expect(monthlyCapCents('agent.content_daily', {})).toBeNull();
    expect(monthlyCapCents('agent.content_daily', { [CAP_FIELD]: 100 })).toBe(100);
    expect(monthlyCapCents('mcp.remote', { [CAP_FIELD]: 100 })).toBeNull();
  });

  it('is a setting of every flag with AI cost and of no other', () => {
    expect(editableSettings('quote.test_box', TEST).map((s) => s.field)).toEqual(['text_id', CAP_FIELD]);
    expect(editableSettings('mcp.remote')).toEqual([]);
    expect(editableSettings('nope')).toEqual([]);
  });
});

describe('settings', () => {
  const s = (type: FlagSetting['type'], more: Partial<FlagSetting> = {}): FlagSetting => ({ field: 'f', label: 'F', type, ...more });
  it.each<[string, FlagSetting, unknown[], unknown[]]>([
    ['text', s('text'), ['a'], ['', '  ', 1, 'x'.repeat(501)]],
    ['email', s('email'), ['a@example.test'], ['a', 'a@b', 'a@b.c,d@e.f', 'A <a@b.cc>']],
    ['number', s('number', { min: 0, max: 5 }), [0, 5, 2.5], [-1, 6, '3', Number.NaN]],
    ['boolean', s('boolean'), [true, false], ['true', 1]],
    ['choice', s('choice', { options: ['a'] }), ['a'], ['b', 1]],
    ['list', s('list', { options: ['de', 'at'] }), [['de'], []], ['de', ['fr'], [1], ['']]],
  ])('%s', (_, setting, good, bad) => {
    for (const v of [...good, null]) expect(settingProblem(setting, v), JSON.stringify(v)).toBeNull();
    for (const v of bad) expect(settingProblem(setting, v), JSON.stringify(v)).not.toBeNull();
  });

  it('a needed field counts as filled only with content', () => {
    for (const v of ['x', ['x'], 0, true]) expect(isFieldSet(v)).toBe(true);
    for (const v of ['', ' ', [], null, undefined, false, {}, Number.NaN]) expect(isFieldSet(v)).toBe(false);
  });
});
