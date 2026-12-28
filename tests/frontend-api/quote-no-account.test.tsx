// The browser's part of the quote request without an account (roadmap WP 2.1): required fields and the start country,
// the news box and its text version, "E-mail me a link" on /login, the success page, and the details at acceptance.
// With the flags off every page is as before.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { createElement, useState, type ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { Formik } from 'formik';
import { act, flush, jsonResponse, render, stubFetch, typeInto, type Mounted } from './helpers';

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, signIn: vi.fn() }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'de', getLocalizedPath: (p: string) => `/de${p}` }) }));

import { resetSiteFlags } from '@/lib/siteFlags';
import { buildSchemas } from '@/components/quote-form/validation';
import { parseDraft, serializeDraft, type Translate } from '@/components/quote-form/quoteOptions';
import { countryFor, guessCountry } from '@/components/quote-form/visitorCountry';
import StepContactDelivery from '@/components/quote-form/steps/StepContactDelivery';
import StepReviewSubmit from '@/components/quote-form/steps/StepReviewSubmit';
import type { FormValues } from '@/components/quote-form/types';
import { AcceptDetailsForm } from '@/components/customer-portal/AcceptDetailsForm';
import { detailsComplete, knownDetails } from '@/components/customer-portal/acceptDetails';
import { portalErrorText } from '@/components/customer-portal/portalQuote';
import { personName } from '@/utils/personName';
import { generateAndSendRFQPDF, PDF_MAX_BASE64, sendRFQPDFEmail } from '@/utils/rfqPdfEmailService';
import Login from '@/pages/Login';
import QuoteSuccess from '@/pages/QuoteSuccess';
import { QUOTE_MARKETING_VERSION } from '../../workers/shared/src/business/consent';

const tr = ((_key: string, fallback: string) => fallback) as unknown as Translate;
const values = (o: Partial<FormValues> = {}): FormValues => ({
  companyName: '', vatId: '', address: { street: '', city: '', zipCode: '', country: '' },
  contact: { firstName: '', lastName: '', position: '', email: 'buyer@example.com', phone: '', mobile: '' },
  parts: [], generalNotes: '', internalRequestNumber: '', delivery: { speed: 'standard', maxDeliveryDate: '', latestOfferDate: '' },
  termsAccepted: false, captchaToken: '', ...o,
});

let mounted: Mounted | null = null;
beforeEach(() => resetSiteFlags());
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});
const page = async (el: ReactElement): Promise<HTMLElement> => {
  mounted = await render(createElement(HelmetProvider, null, createElement(MemoryRouter, null, el)));
  await flush();
  return mounted.container;
};
const button = (c: HTMLElement, text: string) => Array.from(c.querySelectorAll('button')).find((b) => b.textContent === text) as HTMLButtonElement;
const flags = (on: Record<string, unknown>, answer: (url: string) => Response = () => jsonResponse(200, {})) =>
  stubFetch((call) => (call.url === '/api/site-flags' ? jsonResponse(200, { v: 1, flags: on }) : answer(call.url)));

describe('the fields of the quote form', () => {
  const ok = (emailOnly: boolean, v: FormValues) => buildSchemas(tr, { emailOnly }).contact.isValid(v);

  it('flag on: the e-mail address is enough; off: name and country as well', async () => {
    expect([await ok(true, values()), await ok(false, values())]).toEqual([true, false]);
    const named = values({ address: { street: '', city: '', zipCode: '', country: 'Germany' } });
    named.contact = { ...named.contact, firstName: 'A', lastName: 'B' };
    expect(await ok(false, named)).toBe(true);
    for (const email of ['', 'nobody', 'a@']) expect(await ok(true, values({ contact: { ...values().contact, email } }))).toBe(false);
  });

  it('the country: where the visitor is, then the page language, and only one the form has', async () => {
    expect([countryFor('AT', 'de'), countryFor('US', 'de'), countryFor(null, 'nb'), countryFor(null, 'en'), countryFor('GR', 'en')])
      .toEqual(['Austria', 'Germany', 'Norway', '', 'Greece']);
    stubFetch(() => jsonResponse(200, { country: 'FR' }));
    expect(await guessCountry('de')).toBe('France');
    stubFetch(() => new Response('<html></html>'));
    expect(await guessCountry('de')).toBe('Germany');
    stubFetch(() => { throw new TypeError('offline'); });
    expect(await guessCountry('it')).toBe('Italy');
  });

  const step = (props: Record<string, unknown>, initial = values()) =>
    createElement(Formik as never, { initialValues: initial, onSubmit: () => undefined } as never, ((formikProps: unknown) => createElement(StepContactDelivery, { formikProps, ...props } as never)) as never);

  it('flag on: only the e-mail address is marked as required and the country is filled in', async () => {
    const { calls } = stubFetch(() => jsonResponse(200, { country: 'DE' }));
    const c = await page(step({ emailOnly: true }));
    expect(Array.from(c.querySelectorAll('[aria-required="true"]')).map((e) => e.getAttribute('name'))).toEqual(['contact.email']);
    expect((c.querySelector('select[name="address.country"]') as HTMLSelectElement).value).toBe('Germany');
    expect(calls).toHaveLength(1);
  });

  it('flag on: the country can be left empty, also after going back to the step', async () => {
    const { calls } = stubFetch(() => jsonResponse(200, { country: 'DE' }));
    let toggle = (): void => undefined;
    const Form = (): ReactElement => {
      const [shown, setShown] = useState(true);
      toggle = () => setShown((s) => !s);
      return createElement(Formik as never, { initialValues: values(), onSubmit: () => undefined } as never, ((formikProps: unknown) =>
        (shown ? createElement(StepContactDelivery, { formikProps, emailOnly: true } as never) : null)) as never);
    };
    const c = await page(createElement(Form));
    const country = () => c.querySelector('select[name="address.country"]') as HTMLSelectElement;
    expect(country().value).toBe('Germany');
    await act(async () => {
      country().value = '';
      country().dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(country().value).toBe('');
    await act(async () => toggle());
    await act(async () => toggle());
    await flush();
    expect([country().value, calls.length]).toEqual(['', 1]);
  });

  it('flag on, a country chosen before: it stays; flag off: nothing is asked and nothing filled in', async () => {
    const { calls } = stubFetch(() => jsonResponse(200, { country: 'DE' }));
    const c = await page(step({ emailOnly: true }, values({ address: { street: '', city: '', zipCode: '', country: 'Italy' } })));
    expect((c.querySelector('select[name="address.country"]') as HTMLSelectElement).value).toBe('Italy');
    await mounted?.unmount();
    const off = await page(step({}));
    expect((off.querySelector('select[name="address.country"]') as HTMLSelectElement).value).toBe('');
    expect(Array.from(off.querySelectorAll('[aria-required="true"]')).map((e) => e.getAttribute('name'))).toEqual(['contact.email', 'contact.firstName', 'contact.lastName', 'address.country']);
    expect(calls).toHaveLength(0);
  });
});

describe('a customer without a name', () => {
  it('no "null" in a name, and the quote mail gets a blank one instead', async () => {
    expect([personName(null, undefined), personName(' ', ''), personName('Ada', null), personName('Ada ', ' Example')]).toEqual(['', '', 'Ada', 'Ada Example']);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { calls } = stubFetch(() => jsonResponse(200, { success: true }));
    await generateAndSendRFQPDF({ id: '1', rfq_number: 'RFQ-1' }, { first_name: null, last_name: null, email: 'buyer@example.com', company_name: 'Alone' }, async () => 'cGRm');
    expect(JSON.parse(calls.find((x) => x.url.includes('/api/emails'))?.body as string).customerName).toBe(' ');
  });
});

describe('sending the quote PDF (QA report of 28 Dec 2026, P0-2)', () => {
  const mail = { customerName: 'A', customerEmail: 'a@example.com', companyName: 'C', rfqNumber: 'RFQ-1', pdfBase64: 'JVBERi0=' };
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });

  it('says why it failed, and never reports success then', async () => {
    stubFetch(() => jsonResponse(500, { error: 'Failed to process email request', details: 'The mail provider did not accept the message: x', success: false }));
    expect(await sendRFQPDFEmail(mail)).toEqual({ success: false, message: 'The mail provider did not accept the message: x' });
    stubFetch(() => new Response('gateway', { status: 502 }));
    expect(await sendRFQPDFEmail(mail)).toEqual({ success: false, message: 'The mail service answered with an error (502).' });
    stubFetch(() => { throw new TypeError('offline'); });
    expect((await sendRFQPDFEmail(mail)).message).toContain('could not be reached');
  });

  it('a PDF that is too large is not sent; an answer that never comes ends the wait', async () => {
    const { calls } = stubFetch(() => jsonResponse(200, { success: true }));
    expect((await sendRFQPDFEmail({ ...mail, pdfBase64: 'A'.repeat(PDF_MAX_BASE64 + 1) })).message).toContain('too large');
    expect(calls).toHaveLength(0);
    vi.stubGlobal('fetch', (_u: unknown, init: RequestInit) => new Promise((_ok, no) => init.signal?.addEventListener('abort', () => no(new DOMException('stop', 'AbortError')))));
    const late = await sendRFQPDFEmail(mail, 20);
    expect([late.success, late.message]).toEqual([false, expect.stringContaining('did not answer in time')]);
  });

  it('a PDF that cannot be made sends nothing', async () => {
    const { calls } = stubFetch(() => jsonResponse(200, {}));
    expect(await generateAndSendRFQPDF({ id: '1' }, { email: 'a@example.com' }, async () => { throw new Error('no font'); })).toEqual({ success: false, message: 'The PDF could not be made.' });
    expect(calls).toHaveLength(0);
  });
});

describe('news by e-mail', () => {
  const review = (props: Record<string, unknown>, initial = values()) =>
    createElement(Formik as never, { initialValues: initial, onSubmit: () => undefined } as never, ((formikProps: unknown) => createElement(StepReviewSubmit, { formikProps, goToStep: () => undefined, ...props } as never)) as never);

  it('a separate box, never ticked at the start and not there unless it is allowed', async () => {
    const c = await page(review({ marketingBox: true }));
    const boxes = Array.from(c.querySelectorAll('input[type="checkbox"]')) as HTMLInputElement[];
    expect(boxes.map((b) => b.checked)).toEqual([false, false]);
    await act(async () => boxes[1].click());
    expect(boxes.map((b) => b.checked)).toEqual([false, true]);
    await mounted?.unmount();
    expect((await page(review({}))).querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
  });

  it('a draft never keeps the tick', () => {
    const raw = serializeDraft(values({ marketingOptIn: true, termsAccepted: true }), 1);
    expect(parseDraft(raw, values(), 2)).toMatchObject({ termsAccepted: false, marketingOptIn: undefined });
    expect(raw).not.toContain('marketingOptIn');
  });

  it('the text of the version is the text on the page: a changed text needs a new version', () => {
    const dir = resolve(__dirname, '../../src/locales');
    const texts = readdirSync(dir).sort().map((l) => [l, JSON.parse(readFileSync(join(dir, l, 'translation.json'), 'utf8')).mh_q_marketing as string]);
    expect(texts).toHaveLength(14);
    expect([QUOTE_MARKETING_VERSION, createHash('sha256').update(JSON.stringify(texts)).digest('hex').slice(0, 16)]).toEqual(['quote_marketing_v1', '92853d0023bd0964']);
  });
});

describe('/login', () => {
  const ON = { 'quote.no_account': {} };

  it('flag off: no link sign-in', async () => {
    flags({});
    const c = await page(createElement(Login));
    expect(c.textContent).not.toContain('E-mail me a link');
    expect(c.querySelectorAll('form button')).toHaveLength(3);
  });

  it('flag on: asks for the link with address and language, and says the same whatever the server knows', async () => {
    const { calls } = flags(ON);
    const c = await page(createElement(Login));
    await typeInto(c.querySelector('#login-email') as HTMLInputElement, ' buyer@example.com ');
    await act(async () => button(c, 'E-mail me a link').click());
    await flush();
    const ask = calls.at(-1)!;
    expect([ask.method, ask.url, JSON.parse(ask.body as string)]).toEqual(['POST', '/auth/v1/access/request', { email: 'buyer@example.com', language: 'de' }]);
    expect(c.querySelector('[role="status"]')?.textContent).toContain('If this address can sign in by link');
    expect(c.querySelector('#login-password')).not.toBeNull();
  });

  it('no address: nothing is sent; too many: said so', async () => {
    const { calls } = flags(ON, () => jsonResponse(429, {}));
    const c = await page(createElement(Login));
    await act(async () => button(c, 'E-mail me a link').click());
    expect(calls.map((x) => x.url)).toEqual(['/api/site-flags']);
    expect(c.querySelector('[role="alert"]')).not.toBeNull();
    await typeInto(c.querySelector('#login-email') as HTMLInputElement, 'buyer@example.com');
    await act(async () => button(c, 'E-mail me a link').click());
    await flush();
    expect(c.querySelector('[role="alert"]')?.textContent).toContain('Too many attempts');
  });
});

describe('the success page', () => {
  it('flag off: create an account; on: the link in the mail', async () => {
    flags({});
    let c = await page(createElement(QuoteSuccess));
    expect(c.querySelector('a[href="/de/login?tab=register"]')).not.toBeNull();
    await mounted?.unmount();
    resetSiteFlags();
    flags({ 'quote.no_account': {} });
    c = await page(createElement(QuoteSuccess));
    expect(c.querySelector('a[href*="/login"]')).toBeNull();
    expect(c.textContent).toContain('We have e-mailed you a link');
  });
});

describe('the details at acceptance', () => {
  const billing = { address: 'Street 1', city: 'Town', zip_code: '12345', country: 'Germany' };

  it('fills in what is known: no e-mail address as company, no stand-ins, the request address when it differs', () => {
    expect(knownDetails(null, { company_name: 'buyer@example.com', country: 'DE', vat_id: 'N/A', zip_code: '00000', address: 'N/A' }))
      .toEqual({ company_name: '', vat_id: '', billing: { address: '', city: '', zip_code: '', country: 'Germany' } });
    const customer = { company_name: 'Buyer GmbH', vat_tax_id: 'DE123456789', street_address: 'Street 1', city: 'Town', zip_code: '12345', country: 'Germany' };
    expect(knownDetails(customer, { address: 'Street 1', city: 'Town', zip_code: '12345', country: 'Germany' })).toEqual({ company_name: 'Buyer GmbH', vat_id: 'DE123456789', billing });
    const dock = { address: 'Dock 2', city: 'Port', zip_code: '1', country: 'Austria' };
    expect(knownDetails(customer, dock).delivery).toEqual(dock);
  });

  it('complete means company, VAT number and full addresses', () => {
    const d = { company_name: 'Buyer', vat_id: 'DE123456789', billing };
    expect(detailsComplete(d)).toBe(true);
    for (const bad of [{ ...d, company_name: ' ' }, { ...d, vat_id: '--' }, { ...d, billing: { ...billing, city: '' } }, { ...d, delivery: { ...billing, address: '' } }]) expect(detailsComplete(bad)).toBe(false);
    expect(portalErrorText(new Error('Company, VAT number and addresses are required to accept.'), ((_k: string, f: string) => f) as never)).toContain('VAT number');
  });

  it('the form names what is missing and hands over complete details only', async () => {
    const onSubmit = vi.fn();
    const c = await page(createElement(AcceptDetailsForm, { initial: { company_name: 'Buyer', vat_id: '', billing }, busy: false, onSubmit }));
    await act(async () => button(c, 'Accept quote and order').click());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(c.querySelector('[role="alert"]')).not.toBeNull();
    await typeInto(c.querySelector('#accept-vat') as HTMLInputElement, 'DE123456789');
    await act(async () => button(c, 'Accept quote and order').click());
    expect(onSubmit).toHaveBeenCalledWith({ company_name: 'Buyer', vat_id: 'DE123456789', billing });
  });
});
