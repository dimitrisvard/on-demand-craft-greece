// "Share this quote with a colleague" on the portal quote page and the target price of the quote form (roadmap WP 9.4).
// Clients are fakes; every value is synthetic. The whole form with all switches: quote-all-switches.test.tsx.
import { createElement } from 'react';
import { Formik } from 'formik';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ShareQuote } from '@/components/customer-portal/ShareQuote';
import { TargetPrice, targetText } from '@/components/quote-form/TargetPrice';
import { materialOptions, surfaceRoughnessOptions, surfaceTreatmentOptions, toleranceOptions } from '@/components/quote-form/constants/materialOptions';
import type { FormValues } from '@/components/quote-form/types';
import { buildSchemas } from '@/components/quote-form/validation';
import TargetPriceCard from '@/components/rfq/TargetPriceCard';
import { resetSiteFlags } from '@/lib/siteFlags';
import QuoteDetailPage from '@/pages/customer/QuoteDetailPage';
import { sharedQuote } from '../../workers/shared/src/business/quote-share';
import { act, flush, jsonResponse, render, stubFetch, typeInto, type Mounted } from './helpers';

type Answer = { data: unknown; error: { message: string } | null };
const db = vi.hoisted(() => ({ calls: [] as Array<[string, Record<string, unknown>]>, answers: {} as Record<string, unknown>, rfq: null as unknown, target: null as unknown }));
vi.mock('@/lib/agentDb', () => ({ agentQueries: { rfqTargetPrice: async () => db.target }, agentRetry: false }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({ select: () => ({ eq: () => (table === 'rfqs' ? { single: async () => ({ data: db.rfq, error: null }) } : Promise.resolve({ data: [], error: null })) }) }),
    rpc: async (fn: string, args: Record<string, unknown>): Promise<Answer> => {
      db.calls.push([fn, args]);
      const a = db.answers[fn];
      return a instanceof Error ? { data: null, error: { message: a.message } } : { data: a === undefined ? [] : [a], error: null };
    },
  },
}));

const RFQ = 'e9400000-0000-4000-8000-000000000001';
const TOKEN = 'T'.repeat(43);
const STATE = { available: true, reason: null, last_day: '2026-12-20', active: false };
const t = (_k: string, d: string, o?: Record<string, unknown>) => d.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(o?.[k] ?? ''));

let mounted: Mounted | null = null;
beforeEach(() => { db.calls = []; db.answers = { quote_share_state: STATE }; });
afterEach(async () => { await mounted?.unmount(); mounted = null; });
const flags = (...on: string[]) => { resetSiteFlags(); stubFetch(() => jsonResponse(200, { v: 1, flags: Object.fromEntries(on.map((k) => [k, {}])) })); };
const show = async (node: React.ReactElement) => { mounted = await render(node); await flush(20); return mounted.container; };
const press = async (label: string) => { const b = [...document.body.querySelectorAll('button')].find((x) => x.textContent?.includes(label)); expect(b, label).toBeTruthy(); await act(async () => b!.click()); await flush(20); };

describe('ShareQuote', () => {
  it('off: nothing is shown and nothing is asked, also inside the quote page', async () => {
    flags();
    db.rfq = { id: RFQ, status: 'sent', currency: 'EUR', customer_id: 'c', rfq_number: 'RFQ-1', parts_details: [{ id: 'p', product_name: 'x', quantity: 1, unit_price: 5, total_price: 5 }] };
    const at = createElement(MemoryRouter, { initialEntries: [`/customer/quotes/${RFQ}`] }, createElement(Routes, null, createElement(Route, { path: '/customer/quotes/:id', element: createElement(QuoteDetailPage) })));
    const c = await show(at);
    expect(c.textContent).toContain('Accept and order');
    expect(c.querySelector('[data-testid=share-quote]')).toBeNull();
    expect(db.calls.some(([fn]) => fn.startsWith('quote_share'))).toBe(false);
    await mounted!.unmount();
    flags('portal.quote_share');
    const on = await show(at);
    expect(on.querySelectorAll('[data-testid=share-quote]')).toHaveLength(1);
  });

  it('says that prices are visible before a link exists; shows the link once; switches it off', async () => {
    flags('portal.quote_share');
    const c = await show(createElement(ShareQuote, { rfqId: RFQ }));
    expect(c.textContent).toContain('all prices of this quote');
    expect(c.querySelector('input')).toBeNull();
    expect(db.calls.map(([fn]) => fn)).toEqual(['quote_share_state']);
    db.answers = { quote_share_state: { ...STATE, active: true }, quote_share_create: { path: `/quote/shared?lang=en#${TOKEN}`, last_day: '2026-12-20' }, quote_share_revoke: { revoked: true } };
    await press('Create a link');
    expect(db.calls[1]).toEqual(['quote_share_create', { p_rfq_id: RFQ, p_language: 'en' }]);
    const field = c.querySelector<HTMLInputElement>('input')!;
    expect(field.value).toBe(`${window.location.origin}/quote/shared?lang=en#${TOKEN}`);
    expect(field.readOnly).toBe(true);
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, window.location.href])).not.toContain(TOKEN);
    db.answers.quote_share_state = STATE;
    await press('Switch the link off');
    expect(c.querySelector('input')).toBeNull();
    expect(c.textContent).toContain('The link is switched off.');
  });

  it('a link made earlier: it can be ended or replaced, not shown again', async () => {
    flags('portal.quote_share');
    db.answers = { quote_share_state: { ...STATE, active: true }, quote_share_create: new Error('This quote cannot be shared.') };
    const c = await show(createElement(ShareQuote, { rfqId: RFQ }));
    expect(c.textContent).toMatch(/A new link ends the old one\..*Create a new link.*Switch the link off/);
    await press('Create a new link');
    expect(c.querySelector('[role=alert]')?.textContent).toBe('That did not work. Please try again.');
  });

  it('with a non-disclosure agreement one sentence and no button; nothing when it cannot be shared or read', async () => {
    flags('portal.quote_share');
    db.answers = { quote_share_state: { ...STATE, available: false, reason: 'nda' } };
    const c = await show(createElement(ShareQuote, { rfqId: RFQ }));
    expect(c.textContent).toContain('non-disclosure agreement');
    expect(c.querySelector('button')).toBeNull();
    for (const answer of [{ ...STATE, available: false, reason: 'not_open' }, undefined, new Error('x')]) {
      await mounted!.unmount();
      db.answers = { quote_share_state: answer };
      expect((await show(createElement(ShareQuote, { rfqId: RFQ }))).textContent).toBe('');
    }
  });
});

it('the shared page shows every material, finish and tolerance the form offers', () => {
  const show = (part: Record<string, unknown>) => sharedQuote({ company_name: 'Examplia GmbH' }, [part], null, null).lines[0].specs;
  for (const m of materialOptions) {
    for (const s of m.subtypes) {
      // The grade alone when it names its family ("Aluminium 5754"), both otherwise ("Steel S235"); never a word twice.
      const [line, ...more] = show({ original_values: { materialLabel: m.label, materialSubtypeLabel: s.label } }) as string[];
      expect(more).toEqual([]);
      expect([s.label, `${m.label} ${s.label}`, `${m.label} (${s.label})`]).toContain(line);
      const words = line.toLowerCase().replace(/aluminum/g, 'aluminium').match(/[a-z]{6,}/g) ?? [];
      expect(words.filter((w, i) => w === words[i - 1])).toEqual([]);
      expect(show({ description: `Material: ${m.label} (${s.label})` })).toEqual([`${m.label} (${s.label})`]);
    }
  }
  for (const o of [...surfaceTreatmentOptions, ...surfaceRoughnessOptions]) expect(show({ original_values: { surfaceTreatmentLabel: o.label } })).toEqual([o.label]);
  for (const o of toleranceOptions) expect(show({ original_values: { toleranceLabel: o.label } })).toEqual([o.label]);
});

describe('TargetPrice', () => {
  const values = (parts: number, targetPrice = '', targetBasis?: string) => ({ parts: Array.from({ length: parts }, () => ({ name: 'x' })), targetPrice, targetBasis }) as unknown as FormValues;
  let latest: FormValues;
  const form = (v: FormValues) => createElement(Formik<FormValues>, { initialValues: v, onSubmit: () => undefined, children: (p) => { latest = p.values; return createElement(TargetPrice, { formikProps: p, fieldset: '', legend: '' }); } });

  it('one part: asks what the price is for and shows how the amount was read', async () => {
    const c = await show(form(values(1)));
    expect(c.textContent).toContain('Target price in EUR, without VAT');
    await act(async () => typeInto(c.querySelector<HTMLInputElement>('input[name=targetPrice]')!, '1,250.5'));
    expect(c.querySelector('[role=status]')?.textContent).toBe('€1,250.50, for the whole request');
    await act(async () => c.querySelector<HTMLInputElement>('input[value=piece]')!.click());
    expect(c.querySelector('[role=status]')?.textContent).toBe('€1,250.50, per piece');
  });

  it('several parts: only the whole request, and a price per piece is not taken over', async () => {
    const c = await show(form(values(2, '5', 'piece')));
    expect(c.querySelector('input[type=radio]')).toBeNull();
    expect(latest).toMatchObject({ targetPrice: '', targetBasis: 'total' });
    expect(targetText(t as never, values(2, '5', 'piece'), 'en')).toBeNull();
  });

  it('the step refuses what is no amount, in the number format of the language, and only while it is asked', async () => {
    const ok = async (opts: Parameters<typeof buildSchemas>[1], targetPrice?: string) => buildSchemas(t as never, { skipContact: true, ...opts }).contact.isValid({ delivery: { speed: 'standard' }, targetPrice });
    for (const v of [undefined, '', '  ', '12,50', '1.250']) expect(await ok({ targetLang: 'de' }, v), String(v)).toBe(true);
    for (const v of ['abc', '0', '-1', '1,2,3']) expect(await ok({ targetLang: 'de' }, v), v).toBe(false);
    expect(await ok({}, 'abc')).toBe(true);
    await expect(buildSchemas(t as never, { skipContact: true, targetLang: 'de' }).contact.validate({ delivery: { speed: 'x' }, targetPrice: 'x' })).rejects.toThrow('12,50');
  });
});

it('the card for staff: the wish in words, nothing without one', async () => {
  const card = () => createElement(QueryClientProvider, { client: new QueryClient() }, createElement(TargetPriceCard, { rfqId: RFQ }));
  db.target = { amount: 1250, basis: 'total' };
  expect((await show(card())).textContent).toContain('EUR 1,250.00 for the whole request, without VAT');
  await mounted!.unmount();
  db.target = null;
  expect((await show(card())).textContent).toBe('');
});
