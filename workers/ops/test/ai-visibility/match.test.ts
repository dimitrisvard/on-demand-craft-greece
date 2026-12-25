// What an answer of a model says about us (roadmap WP 9.3): the exact name, the place, cleaned names, a short excerpt; and
// the fixed questions, which must not name or hint at us.

import { describe, expect, it } from 'vitest';
import prompt from '../../src/agents/prompts/ai_visibility/answer.v1.md';
import { MAX_CALLS, plan, QUESTIONS, TRIES_DEFAULT, TRIES_MAX, triesOf } from '../../src/ai-visibility/index';
import { cleanName, EXCERPT_MAX, MAX_NAMES, NAME_MAX, namesUs, readAnswer } from '../../src/ai-visibility/match';

describe('named or not', () => {
  it.each([
    'Microns Hub', 'You could ask Microns Hub, a manufacturer.', '**Microns Hub**', '(Microns Hub)', 'Microns\nHub', 'Microns\u00a0Hub', 'Microns-Hub', 'Microns\u2011Hub', 'MICRONS HUB',
    'MicronsHub', 'micronshub', 'micronshub.eu', 'www.micronshub.eu', 'https://www.micronshub.eu/en', 'See micronshub.eu.', 'We suggest MicronsHub.', 'Micro\u200bns Hub',
  ])('%j names us', (text) => expect(namesUs(text)).toBe(true));

  it.each([
    '', 'micron', 'Micron', 'Micron Technology', 'a tolerance of 5 microns', 'Microns', 'Micron Hub', '10 microns hub runout', 'the microns hub', 'Microns Hubs', 'Microns Hubert',
    'OmniMicrons Hub', 'micronshub.com', 'micronshub.europe', 'mymicronshub', 'micronshubs', 'Microns. Hub', 'Hubs', 'Protolabs Hub',
  ])('%j does not', (text) => expect(namesUs(text)).toBe(false));
});

describe('an answer', () => {
  it('our place in the list; the others cleaned, once each', () => {
    expect(readAnswer({ answer: 'Ask Alpha or Microns Hub.', companies: ['Alpha GmbH', 'alpha gmbh', 'Microns Hub (Greece)', 'Beta & Söhne'] }))
      .toEqual({ named: true, position: 3, competitors: ['Alpha GmbH', 'Beta & Söhne'], excerpt: 'Ask Alpha or Microns Hub.' });
  });

  it('only in the text: named without a place; nowhere: not named', () => {
    expect(readAnswer({ answer: 'Try micronshub.eu.', companies: ['Alpha'] })).toMatchObject({ named: true, position: null });
    expect(readAnswer({ answer: 'I know none.', companies: [] })).toMatchObject({ named: false, position: null, competitors: [] });
  });

  it('names are untrusted text: no markup, address or control character, a limited length and number', () => {
    expect(cleanName('<b>Alpha</b>\u0000\u202e "x"')).toBe('bAlpha/b x');
    for (const bad of ['https://evil.example', 'www.evil.example', 'a@b.example', '123', '', '!!!', 'A']) expect(cleanName(bad)).toBeNull();
    // A telephone number behind a name goes, the digits of a name stay.
    expect(['Alpha +49 30 1234 5678', 'Beta 01.23.45.67.89 SARL', '3D Parts 2000'].map(cleanName)).toEqual(['Alpha', 'Beta SARL', '3D Parts 2000']);
    expect(cleanName('A'.repeat(500))).toHaveLength(NAME_MAX);
    expect(readAnswer({ answer: '', companies: Array.from({ length: 50 }, (_, i) => `Company ${i}`) }).competitors).toHaveLength(MAX_NAMES);
  });

  it('the excerpt is short, shows our name when it is there, and holds no address or telephone number', () => {
    const long = `${'word '.repeat(200)}then Microns Hub makes parts ${'word '.repeat(200)}`;
    const { excerpt } = readAnswer({ answer: long, companies: [] });
    expect(excerpt).toContain('Microns Hub');
    expect(excerpt.length).toBeLessThanOrEqual(EXCERPT_MAX);
    expect(readAnswer({ answer: 'Write to jane@alpha.example or call +49 30 1234 5678 today.', companies: [] }).excerpt).toBe('Write to [address] or call [number] today.');
    expect(readAnswer({ answer: 'Appelez le 01.23.45.67.89 ou +33.1.23.45.67.89. Tolerance 0.05 mm, 1.500 parts.', companies: [] }).excerpt).toBe('Appelez le [number] ou [number]. Tolerance 0.05 mm, 1.500 parts.');
  });
});

describe('the questions', () => {
  it('neither a question nor the prompt names us or hints at us', () => {
    for (const text of [prompt, ...QUESTIONS.flatMap((q) => [q.id, q.question])]) expect(text).not.toMatch(/micron|hub\b|crete|heraklion|kreta/i);
  });

  it('few languages, ids of their own, and a bounded number of calls', () => {
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    expect([...new Set(QUESTIONS.map((q) => q.language))].sort()).toEqual(['de', 'en', 'fr', 'it']);
    expect(plan(QUESTIONS, TRIES_MAX).length).toBeLessThanOrEqual(MAX_CALLS);
    expect(plan(QUESTIONS, 1000)).toHaveLength(MAX_CALLS);
    expect(plan(QUESTIONS, 2).slice(0, QUESTIONS.length).every((c) => c.try_no === 1)).toBe(true);
    expect([triesOf({}), triesOf({ tries: 3 }), triesOf({ tries: 99 }), triesOf({ tries: 0 }), triesOf({ tries: '4' })]).toEqual([TRIES_DEFAULT, 3, TRIES_MAX, TRIES_DEFAULT, TRIES_DEFAULT]);
  });
});
