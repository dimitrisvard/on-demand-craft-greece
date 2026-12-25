// The parser of marketplace notification mails (roadmap WP 6.1). The layout is assumed, every sample is invented.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { factsOfPlatform, MARKETPLACES, platformReading, quantityOf, REQUESTS_PER_MAIL, sizeOf, UNREAD_REASONS } from '../../../shared/src/business/marketplaces';
import { fitScore, limitsOf } from '../../../shared/src/business/fit-score';
import { parseMime } from '../../src/mail-in/parse';
import { LAYOUTS } from '../../src/marketplace/layouts';
import { cleanValue, readDay, readMarketplaceMail, requestNumber, requestUrl } from '../../src/marketplace/parse';

const read = (text: string, links: Array<{ href: string; text: string }> = []) => readMarketplaceMail('techpilot', { id: 'm', text, links });
async function file(name: string) {
  const m = await parseMime(new Uint8Array(readFileSync(new URL(`../fixtures/mime/routes/${name}`, import.meta.url))).buffer as ArrayBuffer, { links: true });
  return readMarketplaceMail('techpilot', { id: 'm', text: m.text, links: m.links });
}

it('every marketplace has a layout; the one for Techpilot is marked as assumed', () => {
  expect(Object.keys(LAYOUTS).sort()).toEqual(Object.keys(MARKETPLACES).sort());
  expect(LAYOUTS.techpilot.status).toBe('assumed');
});

describe('invented samples', () => {
  it('several requests in one mail; one that cannot be read is listed with its reason', async () => {
    const r = await file('techpilot-requests.eml');
    expect(r.requests).toEqual([
      {
        number: 'TP-1000001', title: 'Example bracket', deadline: '2026-10-20', url: 'https://portal.techpilot.net/requests/1000001?id=1000001',
        facts: { process: 'Laser cutting', material: 'S235JR', quantity: '1.000 pcs', dimensions: '40 x 120 x 3 mm', tolerance: '+/- 0.2 mm', drawing: 'yes (sign in)', country: 'Germany', deadline: '20 October 2026' },
      },
      { number: 'TP-1000002', title: 'Example shaft', deadline: null, url: null, facts: { process: 'Turning', material: '1.4301', quantity: '50', country: 'Austria', deadline: '05/06/2026' } },
    ]);
    expect(r.unread).toEqual([{ entry: 3, reason: 'number_not_readable' }]);
    expect(r.problem).toBeUndefined();
    expect(JSON.stringify(r)).not.toMatch(/Muster|secret123|evil|@/);
    expect(platformReading(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });
  it('German labels, a value on the next line, a bare number', async () => {
    const r = await file('techpilot-de.eml');
    expect(r.requests).toEqual([{
      number: '1000003', title: 'Beispielwinkel', deadline: '2026-10-20', url: 'https://www.techpilot.com/anfragen/1000003',
      facts: { process: 'Fräsen', material: 'EN AW-6082', quantity: '25 Stück', tolerance: 'ISO 2768-m', country: 'Deutschland', deadline: '20. Oktober 2026' },
    }]);
  });
  it('another layout is not guessed at: the reason stays with the mail', async () => {
    expect(await file('techpilot.eml')).toMatchObject({ requests: [], unread: [], problem: 'unknown_layout' });
    expect(read('  ').problem).toBe('no_text');
    expect(read('RFQ: 1000004\nDeadline: 2026-10-20').problem).toBe('no_details');
    for (const reason of Object.values(UNREAD_REASONS)) expect(reason).not.toBe('');
  });
});

describe('a hostile mail', () => {
  it('is cut: entries, values, lines and time', () => {
    const many = Array.from({ length: 200 }, (_, i) => `Request no.: ${2_000_000 + i}\nTitle: ${'x'.repeat(400)}\nMaterial: ${'y'.repeat(400)}`).join('\n');
    const r = read(many);
    expect(r.requests).toHaveLength(REQUESTS_PER_MAIL);
    expect(r.unread).toEqual([{ entry: REQUESTS_PER_MAIL + 1, reason: 'too_many' }]);
    expect(r.requests.every((x) => x.title.length <= 90 && (x.facts.material ?? '').length <= 120)).toBe(true);
    expect(read(`RFQ: 1000001\nTitle: A\n${'z\n'.repeat(150_000)}`)).toMatchObject({ requests: [{ number: '1000001' }], unread: [{ entry: 2, reason: 'too_long' }] });
    const start = Date.now();
    for (const t of ['a.'.repeat(150_000), '@'.repeat(300_000), 'Title: '.repeat(40_000), '\n'.repeat(300_000), `RFQ: 1000001\nTitle: ${'a.'.repeat(250)}!`, 'https://'.repeat(40_000)]) read(t);
    expect(Date.now() - start).toBeLessThan(3_000);
  });
  it('values become plain text: no link, address, mention or hidden character', () => {
    expect(cleanValue('Open https://evil.example.com/x now')).toBe('Open now');
    expect(cleanValue('write to a.b@example.com or @someone')).toBe('write to or someone');
    expect(cleanValue('see evil.example.com/x')).toBe('see evil example com/x');
    expect(cleanValue('ab\u202ecd\u200b\u0007 e')).toBe('ab cd e');
    expect(cleanValue('EN 1.4301, 0.2 mm')).toBe('EN 1.4301, 0.2 mm');
  });
  it('the same number twice in a mail is one request', () => {
    expect(read('RFQ: 1000001\nTitle: A\nRFQ: 1000001\nTitle: B').requests.map((x) => x.title)).toEqual(['A']);
  });
});

describe('the address behind the button', () => {
  const n = 'TP-1000001';
  it.each([
    ['https://www.techpilot.com/r/1000001', 'https://www.techpilot.com/r/1000001'],
    ['https://portal.techpilot.net/r?id=1000001&utm_source=mail#x', 'https://portal.techpilot.net/r?id=1000001'],
    ['http://www.techpilot.com/r/1000001', null],
    ['https://techpilot.com.example.org/r/1000001', null],
    ['https://nottechpilot.com/r/1000001', null],
    ['https://user:pw@www.techpilot.com/r/1000001', null],
    ['https://www.techpilot.com:8443/r/1000001', null],
    ['https://www.techpilot.com/r/1000002', null],
    ['https://www.techpilot.com/r/110000012', null],
    ['https://www.techpilot.com/go/https://evil.example.com/1000001', null],
    ['https://www.techpilot.com/go/https%3A%2F%2Fevil.example.com/1000001', null],
    [`https://www.techpilot.com/login/${'a'.repeat(60)}/1000001`, null],
    ['javascript:alert(1000001)', null],
    ['https://www.techpilot.com/%E0%A4%A', null],
  ])('%s -> %s', (href, expected) => {
    expect(requestUrl('techpilot', href, n, false)).toBe(expected);
  });
  it('a redirect parameter is dropped; a link that only its text names loses nothing it needs', () => {
    expect(requestUrl('techpilot', 'https://www.techpilot.com/r/1000001?next=https://evil.example.com', n, false)).toBe('https://www.techpilot.com/r/1000001');
    expect(requestUrl('techpilot', 'https://www.techpilot.com/open/abc?lang=en', n, true)).toBe('https://www.techpilot.com/open/abc');
    expect(requestUrl('techpilot', 'https://www.techpilot.com/open?ticket=abc', n, true)).toBeNull();
    expect(requestUrl('techpilot', 'https://www.techpilot.com/open/abc', n, false)).toBeNull();
  });
});

describe('numbers and dates', () => {
  it.each([['tp 1234567', 'TP-1234567'], ['#1234567', '1234567'], ['RFQ-2026-0001', 'RFQ-2026-0001'], ['1234567 (new)', '1234567'], ['12', null], ['see portal', null], ['1234567890123456', null]])('number %s', (t, e) => expect(requestNumber(t)).toBe(e));
  it.each([['2026-10-20', '2026-10-20'], ['20.10.2026, 18:00', '2026-10-20'], ['20/10/2026', '2026-10-20'], ['10/20/2026', '2026-10-20'], ['05/06/2026', null], ['1. März 2027', '2027-03-01'], ['31.02.2026', null], ['soon', null]])('day %s', (t, e) => expect(readDay(t)).toBe(e));
  it.each([['1.000 pcs', 1000], ['1,000', 1000], ['50', 50], ['Lot of 25 Stück', 25], ['2.5', null], ['100 kg', null], ['', null], ['on request', null]])('quantity %s', (t, e) => expect(quantityOf(t)).toBe(e));
  it.each([['40 x 40 x 120 mm', [40, 40, 120]], ['Ø 4,5 x 12 cm', [45, 120]], ['40 x 40', null]])('size %s', (t, e) => expect(sizeOf(t as string)).toEqual(e));
});

it('facts for the fit rules: what the mail does not say is not checked, never a no', () => {
  const facts = factsOfPlatform({ title: 'Shaft', facts: { process: 'Turning', material: '1.4301' } });
  expect(facts.parts[0]).toMatchObject({ process: 'turning', quantity: null, size_mm: null, tolerance_mm: null, drawing: null });
  const rules = Object.fromEntries(fitScore(facts, limitsOf({})).rules.map((r) => [r.rule, r.result]));
  expect(rules).toEqual({ process: 'yes', material: 'yes', size: 'not_checked', quantity: 'not_checked', tolerance: 'not_checked', country: 'not_checked', drawing: 'not_checked' });
  expect(factsOfPlatform({ title: 'x', facts: { drawing: 'none' } }).parts[0].drawing).toBe(false);
  expect(fitScore(factsOfPlatform({ title: 'x', facts: { process: 'Forging' } })).rules[0].result).toBe('no');
});
