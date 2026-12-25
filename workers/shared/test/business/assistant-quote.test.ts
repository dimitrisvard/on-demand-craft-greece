// The values of the quote tool for AI assistants (roadmap WP 9.2): what is taken, what is refused, and that the drafts for
// the marketplace describe the tool that exists.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ASSISTANT_LIMITS, assistantNote, isAssistantNote, parseAssistantQuote, QUOTE_TOOL_DEFINITION } from '../../src/business/assistant-quote';

const GOOD = { email: 'Anna@werk-beispiel.de', description: 'Bracket, 80 x 40 x 5 mm, two holes of 6 mm', quantity: 25 };
const parse = (more: Record<string, unknown>) => parseAssistantQuote({ ...GOOD, ...more });
const field = (more: Record<string, unknown>): string[] => { const r = parse(more); return r.ok ? [] : r.problems.map((p) => p.split(':')[0]); };

describe('parseAssistantQuote', () => {
  it('cleans what it takes', () => {
    expect(parse({ material: ' EN  AW-6082 ', file_url: 'https://Files.werk-beispiel.de/a b'.replace(' ', '%20'), description: '\u202eBracket\u200b, 80 x 40 mm\r\nwith holes\u0000' })).toEqual({
      ok: true, quote: { email: 'anna@werk-beispiel.de', quantity: 25, material: 'EN AW-6082', file_url: 'https://files.werk-beispiel.de/a%20b', description: 'Bracket, 80 x 40 mm\nwith holes' },
    });
    expect(parse({ material: null, file_url: '' })).toMatchObject({ ok: true, quote: { material: null, file_url: null } });
    expect(parse({ description: 'Wall < 5 mm and length > 80 mm, see https://werk-beispiel.de/info' }).ok).toBe(true);
    expect(parse({ description: 'Halterung aus Blech, 80 × 40 × 5 mm, 2 Bohrungen Ø6 ±0,1' }).ok).toBe(true);
  });

  it.each(['', 'anna', 'anna@werk', 'user@example.com', 'a@mail.example.org', 'a@host.test', 'info@micronshub.eu', 'a@mailinator.com', 'a@werk-beispiel.de, b@werk-beispiel.de', 'a@werk-beispiel.de\nBcc: x@y.de', 7, undefined])('refuses the address %s', (email) => {
    expect(field({ email })).toEqual(['email']);
  });

  it.each(['too short', 'x'.repeat(300), '1234567890 1234567890 1234567890', '<a href="https://spam.example">cheap parts here</a>', '[url=https://spam.example]cheap parts here[/url]', 'https://a.de https://b.de https://c.de https://d.de good parts', 'a part of steel '.repeat(300), 5])('refuses the description %#', (description) => {
    expect(field({ description })).toEqual(['description']);
  });

  it.each([0, -1, 1.5, '25', ASSISTANT_LIMITS.quantity + 1, NaN, null])('refuses the quantity %s', (quantity) => expect(field({ quantity })).toEqual(['quantity']));

  it.each(['http://werk-beispiel.de/a.step', 'ftp://werk-beispiel.de/a', 'javascript:alert(1)', 'https://user:pw@werk-beispiel.de/a', 'https://127.0.0.1/a', 'https://[::1]/a', 'https://2130706433/a', 'https://localhost/a', 'https://intranet/a', 'https://db.local/a', 'https://werk-beispiel.de:8443/a', 'https://werk-beispiel.de/a b', `https://werk-beispiel.de/${'a'.repeat(500)}`, 'bracket.step', {}])('refuses the link %s', (file_url) => {
    expect(field({ file_url })).toEqual(['file_url']);
  });

  it('refuses a field it does not have (a consent above all), and what is no object', () => {
    for (const more of [{ marketing_opt_in: true }, { is_order: true }, { terms_accepted: true }]) expect(parse(more).ok).toBe(false);
    for (const x of [null, [], 'x', undefined]) expect(parseAssistantQuote(x).ok).toBe(false);
  });

  it('never repeats a value in a refusal', () => {
    const r = parseAssistantQuote({ email: 'SECRET1', description: 'SECRET2', quantity: 'SECRET3', material: 'SECRET4'.repeat(50), file_url: 'SECRET5', SECRET6: 1 });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain('SECRET');
  });
});

it('the stored text begins with the mark; the link stands alone below its warning', () => {
  const note = assistantNote({ description: 'Text', quantity: 3, material: null, file_url: 'https://a.de/x' });
  expect(isAssistantNote(note)).toBe(true);
  expect(isAssistantNote('Text')).toBe(false);
  expect(note.split('\n').slice(-2)).toEqual([expect.stringContaining('We did not open or check it'), 'https://a.de/x']);
});

describe('the tool', () => {
  it('has five fields, asks for agreement first and says where the data goes; promises nothing', () => {
    expect(Object.keys(QUOTE_TOOL_DEFINITION.inputSchema.properties)).toEqual(['email', 'description', 'quantity', 'material', 'file_url']);
    expect(QUOTE_TOOL_DEFINITION.description).toMatch(/Before you call it, show the user exactly what will be sent and to whom .* get their clear agreement/);
    expect(JSON.stringify(QUOTE_TOOL_DEFINITION)).not.toMatch(/\bISO\b|certif|\b\d+ (?:hours|days)\b|€|EUR/i);
  });

  it('is the one of the marketplace manifest', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../../../docs/roadmap/drafts/marketplace/ai-quote-tool-manifest.json', import.meta.url), 'utf8')) as { tools: unknown };
    expect(manifest.tools).toEqual([JSON.parse(JSON.stringify(QUOTE_TOOL_DEFINITION))]);
  });
});
