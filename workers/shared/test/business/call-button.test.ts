// What the call button offers (roadmap WP 5.2, src/business/call-button.ts).
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../../../../middleware/types';
import { callLimits, callOffer, PAGE_LANGS, pageLanguage, phoneNumber } from '../../src/business/call-button';
import { FLAG_REGISTRY, VOICE_OPENING } from '../../src/flags/registry';

const OWN = '+441632960011'; // made up
const VOICE = '+302100000000';
const button = (value: Record<string, unknown> = {}, enabled = true) => ({ enabled, value: { number: OWN, answered_by: 'person', ways: [], ...value } });
const voice = (value: Record<string, unknown> = {}, enabled = true) => ({ enabled, value: { number: VOICE, opening_text: VOICE_OPENING, ...value } });
const OFF = voice({}, false);

describe('callOffer', () => {
  it('nothing without the switch, a number that was entered, or a word on who answers', () => {
    expect(callOffer(button({}, false), voice())).toBeNull();
    for (const number of [undefined, null, '', 'x', '210 000 0000', '+0123456789', '+266696687', 441632960011]) expect(callOffer(button({ number }), voice()), String(number)).toBeNull();
    for (const answered_by of [undefined, '', 'nobody']) expect(callOffer(button({ answered_by }), voice())).toBeNull();
  });

  it('a zero in brackets is no number: neither a wrong link nor the number of the assistant as a person', () => {
    expect(callOffer(button({ number: '+30 (0)210 0000000' }), voice())).toBeNull();
    expect(phoneNumber('+30 (210) 000-0000')).toBe(VOICE);
  });

  it('a person: the number as it was typed; no browser call unless it was chosen', () => {
    expect(callOffer(button({ number: ' +44 1632 960011 ' }), OFF)).toEqual({ number: OWN, display: '+44 1632 960011', answers: 'person', browser: false });
    expect(callOffer(button({ ways: ['browser'] }), voice())).toMatchObject({ answers: 'person', browser: true });
  });

  it('the assistant only while it is ready; its own number is never a person', () => {
    expect(callOffer(button({ answered_by: 'assistant' }), voice())).toMatchObject({ answers: 'assistant', browser: false });
    expect(callOffer(button({ number: '+30 210 0000000' }), voice())).toMatchObject({ answers: 'assistant' });
    for (const v of [OFF, voice({ opening_text: '' }), voice({ number: '' })]) {
      expect(callOffer(button({ answered_by: 'assistant' }), v)).toBeNull();
      expect(callOffer(button({ ways: ['browser'] }), v)).toMatchObject({ answers: 'person', browser: false });
    }
    expect(callOffer(button({ number: VOICE }), OFF)).toBeNull();
  });
});

it('a missing or broken limit is the default', () => {
  expect(callLimits({})).toEqual({ per_visitor: 5, per_day: 30 });
  expect(callLimits({ max_calls_per_visitor_per_day: -1, max_browser_calls_per_day: 'x' })).toEqual({ per_visitor: 5, per_day: 30 });
  expect(callLimits({ max_calls_per_visitor_per_day: 0, max_browser_calls_per_day: 7 })).toEqual({ per_visitor: 0, per_day: 7 });
});

it('page languages are those of the website, and nothing else is one', () => {
  expect([...PAGE_LANGS]).toEqual([...LANGUAGES]);
  for (const bad of ['el', 'DE', 'de-DE', '', null, undefined, '+441632960011']) expect(pageLanguage(bad)).toBeNull();
});

it('the switch accepts a number exactly when the site would show it', () => {
  const needs = FLAG_REGISTRY['site.call_button'].needs.filter((n) => n.kind === 'value_format') as Array<{ pattern: RegExp }>;
  for (const n of ['+44 1632 960011', '+30 (210) 000-0000', '+441632960011', '441632960011', '+0 1632 960011', '+44', '+44 1632 960011 ext 5', '+4416329600111234567', '+30 (0)210 0000000', '+30 ( 0 ) 210 0000000']) expect([n, needs.every((need) => need.pattern.test(n))]).toEqual([n, phoneNumber(n) !== null]);
});
