// The lead score and the domain rules (roadmap WP 6.4): pure functions.

import { describe, expect, it } from 'vitest';
import { companyDomain, domainKind, registrableDomain } from '../../../shared/src/business/company-domain';
import { factsOfParts, hotLeadText } from '../../src/enrichment/leads';
import { HOT_FROM, HOT_MIN_KNOWN, NO_FACTS, scoreFacts, WEIGHTS, type LeadFacts } from '../../src/enrichment/score';

const GOOD: LeadFacts = { files: true, quantity: 250, specified: true, phone: true, returning: true, employees: 120, industry: 'machinery' };

describe('score', () => {
  it('the weights add up to 100 and every band stays inside its weight', () => {
    const all = Object.values(WEIGHTS) as Array<{ max: number; bands?: ReadonlyArray<readonly [number, number]> }>;
    expect(all.reduce((n, w) => n + w.max, 0)).toBe(100);
    for (const w of all) {
      if (!w.bands) continue;
      expect(w.bands[0][1]).toBe(w.max);
      const from = w.bands.map(([f]) => f);
      expect(from).toEqual([...from].sort((a, b) => b - a));
    }
  });

  it('says which line gave what, and the lines add up to the score', () => {
    const s = scoreFacts({ ...GOOD, quantity: 12, returning: false, employees: 4, industry: 'restaurants' });
    expect(s.lines.map((l) => [l.key, l.points, l.max])).toEqual([['files', 20, 20], ['quantity', 14, 20], ['specified', 10, 10], ['phone', 10, 10], ['employees', 5, 15], ['industry', 0, 15]]);
    expect(s).toMatchObject({ known: 90, score: Math.round((100 * 59) / 90), hot: false, unknown: ['returning'] });
    expect(scoreFacts(GOOD)).toMatchObject({ score: 100, hot: true, known: 100, unknown: [] });
  });

  it('a missing company never lowers the score like a bad one', () => {
    for (const files of [true, false]) for (const quantity of [1, 5, 50, 500]) for (const phone of [true, false]) {
      const facts = { ...NO_FACTS, files, quantity, phone, specified: true };
      const without = scoreFacts(facts);
      expect(without.unknown).toEqual(expect.arrayContaining(['employees', 'industry']));
      expect(without.score).toBeGreaterThanOrEqual(scoreFacts({ ...facts, employees: 1, industry: 'restaurants' }).score!);
      // It is exactly the share of the points that the request itself could reach.
      expect(without.score).toBe(Math.round((100 * without.lines.reduce((n, l) => n + l.points, 0)) / 60));
    }
    expect(scoreFacts({ ...NO_FACTS, files: true, quantity: 100, specified: true, phone: true }).hot).toBe(true);
  });

  it('nothing known: no score; one good fact alone is not hot', () => {
    expect(scoreFacts(NO_FACTS)).toMatchObject({ score: null, hot: false, known: 0, lines: [] });
    expect(scoreFacts({ ...NO_FACTS, files: true })).toMatchObject({ score: 100, hot: false });
    expect([HOT_FROM, HOT_MIN_KNOWN]).toEqual([70, 40]);
  });

  it('the message names the points, the company data and what is not known', () => {
    const company = { name: 'Example Machines', website: 'https://example.com', industry: 'machinery', employees: 120, country: 'Germany' };
    const lead = { title: 'RFQ-1', path: '/dashboard/requests/x' };
    expect(hotLeadText(lead, scoreFacts({ ...GOOD, returning: null }), company, 'https://www.example.com').split('\n')).toEqual([
      'Hot lead: RFQ-1', 'Lead score 100 of 100', 'Example Machines, Germany, https://example.com', '20 of 20: Files attached', '20 of 20: Quantity (250 pieces)',
      '10 of 10: Material or process named', '10 of 10: Phone number given', '15 of 15: Company size (120 employees)', '15 of 15: Industry that buys parts (machinery)',
      'https://www.example.com/dashboard/requests/x',
    ]);
    expect(hotLeadText(lead, scoreFacts(NO_FACTS), null, '')).toContain('are not known and do not count');
  });
});

describe('facts of stored parts', () => {
  it('form: files by name, pieces added up, material or process', () => {
    expect(factsOfParts([{ quantity: 3, original_values: { files: [], process: 'cnc' } }, { quantity: '7', original_values: { files: ['a.step'] } }])).toEqual({ files: true, quantity: 10, specified: true });
    expect(factsOfParts([{ quantity: 1, original_values: { files: [], material: '' } }])).toEqual({ files: false, quantity: 1, specified: false });
  });
  it('"Not sure, recommend one" names nothing', () => {
    const of = (o: Record<string, unknown>) => factsOfParts([{ quantity: 10, original_values: { files: ['a.step'], ...o } }]).specified;
    expect([of({ process: 'not-sure' }), of({ process: 'Not-Sure', material: 'not-sure' }), of({ process: 'not-sure', material: 'Not sure, recommend one' })]).toEqual([false, false, false]);
    expect([of({ process: 'not-sure', material: 'steel' }), of({ process: 'turning', material: 'not-sure' })]).toEqual([true, true]);
  });
  it('mail: a quantity nobody named and files nobody assigned are unknown, not bad', () => {
    expect(factsOfParts([{ quantity: 1, original_values: { attachment_refs: [], confidence: { quantity: 0 }, material: 'S355' } }])).toEqual({ files: null, quantity: null, specified: true });
    expect(factsOfParts([{ quantity: 40, original_values: { attachment_refs: [2], confidence: { quantity: 0.9 } } }])).toEqual({ files: true, quantity: 40, specified: false });
    expect(factsOfParts('broken')).toEqual({ files: null, quantity: null, specified: null });
  });
});

describe('company domain', () => {
  it.each([
    ['ada@example.com', 'example.com'], ['Ada.Example@Mail.Example.DE', 'example.de'], ['ada@john.smith.example.co.uk', 'example.co.uk'],
    ['ada@sub.example.com.pl', 'example.com.pl'], ['"a@b"@example.com', 'example.com'], ['ada@m\u00fcller-example.de', 'xn--mller-example-wob.de'],
    ['ada@co.uk', null], ['ada@localhost', null], ['ada@[10.0.0.1]', null], ['ada@10.0.0.1', null], ['ada@example.com/path', null], ['@example.com', null], ['ada', null], [null, null],
  ])('%s -> %s', (email, domain) => {
    if (domain?.startsWith('xn--')) expect(companyDomain(email)).toMatch(/^xn--[a-z0-9-]+\.de$/);
    else expect(companyDomain(email)).toBe(domain);
  });
  it('an address is not a domain', () => {
    expect(registrableDomain('ada@example.com')).toBeNull();
    expect(registrableDomain('ada m\u00fcller@example.com')).toBeNull();
  });
  it.each([
    ['gmail.com', 'free_mail'], ['yahoo.co.uk', 'free_mail'], ['hotmail.it', 'free_mail'], ['wp.pl', 'free_mail'], ['t-online.de', 'free_mail'], ['net.hr', 'free_mail'], ['mailinator.com', 'disposable'],
    ['micronshub.eu', 'own'], ['techpilot.net', 'platform'], ['appleid.com', 'free_mail'], ['onmicrosoft.com', 'platform'], ['example.com', 'company'],
  ])('%s is %s', (domain, kind) => {
    expect(registrableDomain(`x.${domain}`)).toBe(domain);
    expect(domainKind(domain)).toBe(kind);
  });
});
