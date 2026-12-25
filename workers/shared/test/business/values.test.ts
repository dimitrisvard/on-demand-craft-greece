// The value rules of attribution, consents and business events (src/business/): what a browser may send, and what is
// dropped. Synthetic data only.

import { describe, expect, it } from 'vitest';
import {
  channelOfRequest, cleanGclid, cleanHost, cleanPath, cleanUtm, cleanVisit, GCLID_MAX, PATH_MAX, rfqAttribution, UTM_MAX,
} from '../../src/business/attribution';
import { consentRow } from '../../src/business/consent';
import { cleanPayload, eventKey, isBusinessEvent, PAYLOAD_MAX_KEYS } from '../../src/business/events';

const NOW = new Date('2026-12-24T10:00:00.000Z');
const EMPTY = { landing_path: null, referrer_host: null, utm_source: null, utm_medium: null, utm_campaign: null, gclid: null, first_seen_at: null };

describe('attribution values', () => {
  it('keeps a path without query and fragment, cut to its limit', () => {
    expect(cleanPath('/de/blog/x?email=a#b')).toBe('/de/blog/x');
    expect(cleanPath(`/${'a'.repeat(5000)}`)).toHaveLength(PATH_MAX);
    for (const bad of ['de/blog', '//evil.example/x', '/\\evil.example/x', '/\t\\evil.example', 'https://a.example/x', '/u/ada@example.test', '/u/ada%40example.test', '', 5, null, {}]) expect(cleanPath(bad)).toBeNull();
  });

  it('keeps a host name only, never the own site', () => {
    expect(cleanHost('WWW.Google.com')).toBe('www.google.com');
    for (const bad of ['www.micronshub.eu', 'micronshub.eu', 'https://a.example/x', 'a.example/x', 'a.example:8080', 'localhost', '10.0.0.1', `${'a'.repeat(120)}.example`, 7]) expect(cleanHost(bad)).toBeNull();
    expect(cleanHost('notmicronshub.eu')).toBe('notmicronshub.eu');
  });

  it('cuts campaign values, drops addresses, and never cuts a click id', () => {
    expect(cleanUtm('  spring\nsale ')).toBe('spring sale');
    expect(cleanUtm('x'.repeat(500))).toHaveLength(UTM_MAX);
    expect(cleanUtm('ada@example.test')).toBeNull();
    expect(cleanGclid('Cj0KCQiA_abc-123')).toBe('Cj0KCQiA_abc-123');
    for (const bad of ['short', 'has space in it', '<script>alert(1)</script>', 'a'.repeat(GCLID_MAX + 1), 1]) expect(cleanGclid(bad)).toBeNull();
  });

  it('takes any shape without throwing', () => {
    for (const raw of [undefined, null, 'x', 5, [], [{ gclid: 'x' }], { landing_path: { a: 1 }, utm_source: ['x'], first_seen_at: 'yesterday' }]) expect(cleanVisit(raw, NOW)).toEqual(EMPTY);
    expect(cleanVisit({ first_seen_at: '2026-12-24T09:00:00.000Z' }, NOW).first_seen_at).toBe('2026-12-24T09:00:00.000Z');
    expect(cleanVisit({ first_seen_at: '2027-12-24T09:00:00.000Z' }, NOW).first_seen_at).toBeNull();
    expect(cleanVisit({ first_seen_at: '2020-12-24T09:00:00.000Z' }, NOW).first_seen_at).toBeNull();
  });

  it('a browser names only a public channel; a server-side caller any known one', () => {
    const payload = { language: 'de', attribution: { channel: 'phone', utm_source: 'x' } };
    expect(rfqAttribution('r', payload, { fallback: 'web_form', trusted: false, now: NOW })).toEqual({ ...EMPTY, subject_type: 'rfq', subject_id: 'r', channel: 'web_form', language: 'de', utm_source: 'x' });
    expect(rfqAttribution('r', payload, { fallback: 'web_form', trusted: true, now: NOW }).channel).toBe('phone');
    expect(rfqAttribution('r', { attribution: { channel: 'constructor' } }, { fallback: 'email', trusted: true, now: NOW }).channel).toBe('email');
  });

  it('channelOfRequest tells form requests from the ones staff typed in', () => {
    expect(channelOfRequest('email', [])).toBe('email');
    expect(channelOfRequest('web', [{ original_values: { process: 'turning' } }])).toBe('web_form');
    expect(channelOfRequest('web', '[{"original_values":{}}]')).toBe('web_form');
    expect(channelOfRequest('web', [])).toBe('manual');
    expect(channelOfRequest('web', '{broken')).toBe('manual');
  });
});

describe('consents', () => {
  const ok = { email: ' Ada@Example.test ', purpose: 'marketing_email' as const, granted: true, source: 'quote_form', text_version: 'quote_marketing_v1.de', ip_country: 'de' };
  it('normalises the address and refuses anything incomplete', () => {
    expect(consentRow(ok)).toEqual({ ...ok, email: 'ada@example.test', ip_country: 'DE' });
    expect(consentRow({ ...ok, ip_country: '203.0.113.9' })?.ip_country).toBeNull();
    for (const bad of [{ email: 'x' }, { purpose: 'other' }, { granted: 'yes' }, { source: '' }, { text_version: 'two words' }]) expect(consentRow({ ...ok, ...bad } as never)).toBeNull();
  });
});

describe('business events', () => {
  it('payloads hold ids, numbers, booleans and codes only', () => {
    expect(cleanPayload({ rfq_id: '5a000000-0000-4000-8000-000000000001', total: 12.5, first: true, status: 'in_production', mail: 'a@example.test', text: 'free text', nan: NaN, obj: {}, none: null, 'Bad-Key': 1 }))
      .toEqual({ rfq_id: '5a000000-0000-4000-8000-000000000001', total: 12.5, first: true, status: 'in_production' });
    expect(Object.keys(cleanPayload(Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`k${i}`, i]))))).toHaveLength(PAYLOAD_MAX_KEYS);
  });
  it('refuses an unknown type and a subject that is no id', () => {
    const e = { type: 'quote_won' as const, subject_type: 'rfq', subject_id: 'abc-1', key: eventKey('quote_won', 'abc-1') };
    expect(e.key).toBe('quote_won:abc-1');
    expect(isBusinessEvent(e)).toBe(true);
    for (const bad of [{ type: 'nope' }, { subject_id: 'a@example.test' }, { subject_id: '' }, { subject_type: 'R F Q' }, { key: '' }]) expect(isBusinessEvent({ ...e, ...bad } as never)).toBe(false);
  });
});
