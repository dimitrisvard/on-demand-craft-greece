// The partner cost page without a database (roadmap WP 4.1): address, texts, amounts, form and the sample. Every part,
// number and drawing is invented.

import { describe, expect, it } from 'vitest';
import { PARTNER_LANGUAGES } from '../../../shared/src/business/partner-cost';
import { fileLinkKey } from '../../src/routes/agent';
import { partnerPage } from '../../src/routes/partner-cost';
import { costField, parseAmount, readAnswers, valuesOf } from '../../src/partner-cost/form';
import { SAMPLE_CONTENT } from '../../src/partner-cost/sample';
import { countryLanguage, dayText, LANGUAGE_NAMES, linkExpiry, mailTexts } from '../../src/partner-cost/texts';
import { partnerToken, partnerUrl, readPartnerToken } from '../../src/partner-cost/token';
import type { OpsEnv } from '../../src/env';
import type { Ports } from '../../src/ports/index';
import { agentPorts, agentBindings } from '../helpers/agent-env';
import { opsEnv } from '../helpers/ops';

const SECRET = 'approval-test-value';
const ID = 'b1000000-0000-4000-8000-000000000001';

describe('address', () => {
  it('a token opens its own request or the sample, and nothing else', async () => {
    const request = await partnerToken(SECRET, { kind: 'request', id: ID });
    const sample = await partnerToken(SECRET, { kind: 'sample' });
    expect(request).toMatch(/^b1000000000040008000000000000001-[A-Za-z0-9_-]{43}$/);
    expect(await readPartnerToken(SECRET, request)).toEqual({ kind: 'request', id: ID });
    expect(await readPartnerToken(SECRET, sample)).toEqual({ kind: 'sample' });
    const other = `c${request.slice(1)}`;
    const swapped = `sample-${request.slice(33)}`;
    for (const bad of [other, swapped, request.slice(0, -1), 'sample', '', `${sample}x`]) expect(await readPartnerToken(SECRET, bad), bad).toBeNull();
    expect(await readPartnerToken('another', sample)).toBeNull();
  });

  it('its key is not the key of the file links', async () => {
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await fileLinkKey(SECRET), new TextEncoder().encode('sample')));
    const sig = btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(await readPartnerToken(SECRET, `sample-${sig}`)).toBeNull();
  });
});

describe('amounts', () => {
  it.each<[string, number | null]>([
    ['12.50', 12.5], ['12,50', 12.5], ['€ 7', 7], ['7 EUR', 7], ['0,125', 0.125], ['0.0850', 0.085], ['1,2345', 1.2345], ['1.234,50', 1234.5], ['1,234.50', 1234.5], ['1234', 1234],
    ['1.234', null], ['1,234', null], ['0', null], ['-5', null], ['abc', null], ['1e3', null], ['12.5.0', null], ['', null], ['99999999', null],
  ])('%s', (text, value) => expect(parseAmount(text)).toBe(value));
});

describe('answers', () => {
  const [a, b] = SAMPLE_CONTENT.lines;
  it('costs for some quantities, a line that cannot be made, and back into the form', () => {
    const { answers, errors } = readAnswers([a, b], { c_1_0: '12,5', c_1_2: '0,125', t_1: '8', n_1: ' two\r\nlines ', x_2: '1', c_2_0: '9' });
    expect(errors).toEqual({});
    expect(answers).toEqual([
      { line_no: 1, part_id: null, cannot_make: false, costs: [{ quantity: 10, unit_cost: 12.5 }, { quantity: 200, unit_cost: 0.125 }], lead_time_days: 8, note: 'two\nlines' },
      { line_no: 2, part_id: null, cannot_make: true, costs: [], lead_time_days: null, note: '' },
    ]);
    const values = valuesOf([a, b], answers, ',');
    expect(values).toEqual({ c_1_0: '12,50', c_1_2: '0,1250', t_1: '8', n_1: 'two\nlines', x_2: '1' });
    expect(readAnswers([a, b], values).answers).toEqual(answers);
  });

  it('names what is missing or cannot be read', () => {
    expect(readAnswers([a, b], { c_1_0: '1.234', t_1: '0' }).errors).toEqual({ c_1_0: 'err_cost', t_1: 'err_lead', c_2_0: 'err_cost_missing' });
    expect(readAnswers([b], { c_2_0: '5' }).errors).toEqual({ t_2: 'err_lead' });
  });
});

describe('texts', () => {
  it('every language has both mails with number, link and date, and no other placeholder', () => {
    for (const l of PARTNER_LANGUAGES) {
      expect(LANGUAGE_NAMES[l], l).toBeTruthy();
      const m = mailTexts(l, { number: 'RFQ-1', link: 'https://x.test/y', date: '31 X' });
      for (const s of [m.subject, m.reminder_subject]) expect(s, l).toContain('RFQ-1');
      for (const t of [m.text, m.reminder_text]) for (const v of ['RFQ-1', 'https://x.test/y', '31 X']) expect(t, l).toContain(v);
      expect(JSON.stringify(m), l).not.toMatch(/\{[a-z]+\}/);
    }
  });

  it('proposes the language of the country, also those the traveller notes do not have', () => {
    expect(['Portugal', 'SE', 'Danmark', 'Finland', 'Norway', 'hungary', 'Greece', 'DE', 'Bulgaria', '', null].map(countryLanguage)).toEqual(['pt', 'sv', 'da', 'fi', 'nb', 'hu', 'el', 'de', 'en', 'en', 'en']);
  });

  it('a link ends with the day it names', () => {
    const end = linkExpiry(new Date('2026-12-24T18:30:00Z'), 7);
    expect(end.toISOString()).toBe('2026-12-31T23:59:59.000Z');
    expect(dayText('en', end)).toBe('31 December 2026');
    expect(dayText('el', end)).toBe('31 Δεκεμβρίου 2026');
  });
});

describe('sample page', () => {
  const env = opsEnv({ ...agentBindings(), AGENT_APPROVAL_SECRET: SECRET } as never) as OpsEnv;
  const ports = agentPorts() as unknown as Ports;
  const get = async (path = '', init: RequestInit = {}, e: OpsEnv = env) => partnerPage(new Request(`https://www.micronshub.eu/partner-cost-page/${await partnerToken(SECRET, { kind: 'sample' })}${path}`, init), e, ports);

  it('works with the flag off, is not indexed, loads nothing from elsewhere and runs no script', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Robots-Tag')).toContain('noindex');
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    const html = await res.text();
    expect(html).toContain('<meta name="robots" content="noindex,nofollow">');
    expect(html).toContain('Example with invented parts');
    expect(html).not.toMatch(/<script|https?:\/\/|target price|margin:\s*\d+%/i);
    expect(html.match(/name="c_\d+_\d+"/g)).toHaveLength(4);
  });

  it.each([...PARTNER_LANGUAGES])('in %s', async (l) => {
    const html = await (await get(`?lang=${l}`)).text();
    expect(html).toContain(`<html lang="${l}">`);
    expect(html).not.toMatch(/\{[a-z]+\}|undefined/);
  });

  it('checks the form, keeps what was typed, thanks and stores nothing', async () => {
    const post = (body: string) => get('?lang=el', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    const bad = await post(new URLSearchParams({ [costField(1, 0)]: '"><b>', x_2: '1' }).toString());
    expect(bad.status).toBe(422);
    const html = await bad.text();
    expect(html).toContain('value="&quot;&gt;&lt;b&gt;"');
    expect(html).toContain('aria-describedby="e_c_1_0"');
    expect(html).toContain('href="#c_1_0"');
    const ok = await post(new URLSearchParams({ c_1_0: '12,50', t_1: '5', x_2: '1' }).toString());
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain('δεν αποθηκεύτηκε και δεν στάλθηκε τίποτα');
    expect((ports.db as unknown as { tables: Record<string, unknown[]> }).tables.partner_cost_requests ?? []).toEqual([]);
  });

  it('its files: a drawing in the page, a DXF as a download, no fourth one', async () => {
    const [svg, dxf, , none] = await Promise.all([1, 2, 3, 4].map((n) => get(`/file/${n}`)));
    expect([svg.headers.get('Content-Type'), svg.headers.get('Content-Disposition')]).toEqual(['image/svg+xml', 'inline']);
    expect(dxf.headers.get('Content-Disposition')).toBe('attachment; filename="part-1.dxf"');
    expect(none.status).toBe(404);
  });

  it('a wrong token, a wrong method and a missing secret answer 404', async () => {
    const wrong = await partnerPage(new Request(`https://www.micronshub.eu/partner-cost-page/sample-${'A'.repeat(43)}`), env, ports);
    expect(wrong.status).toBe(404);
    expect((await get('', { method: 'DELETE' })).status).toBe(404);
    expect((await get('', {}, { ...env, AGENT_APPROVAL_SECRET: undefined } as OpsEnv)).status).toBe(404);
    await expect(partnerUrl({ ...env, AGENT_APPROVAL_SECRET: undefined } as OpsEnv, { kind: 'sample' })).rejects.toThrow('AGENT_APPROVAL_SECRET');
  });
});
