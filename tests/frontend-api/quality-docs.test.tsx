// Quality documents in the browser (roadmap WP 4.5): the tick-boxes of the quote form, the rows of the portal, the block of
// the approval editor, the dialog "Ask partner for cost" and what staff see. With the flag off none of it is there.
// Rows and clients are fakes; every value is synthetic.
import { createElement, type ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Formik } from 'formik';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const db = vi.hoisted(() => ({ row: null as unknown, rfq: null as unknown }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => p }) }));
vi.mock('@/lib/agentDb', () => ({ agentDb: { from: () => ({ select: () => ({ eq: async () => ({ data: [], error: null }) }) }) }, agentQueries: { listFlags: async () => [], getQuoteWorkflow: async () => db.row }, agentRetry: false, isNotInstalled: () => false }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({ select: () => ({ eq: () => (table === 'rfqs' ? { single: async () => ({ data: db.rfq, error: null }) } : Promise.resolve({ data: [], error: null })) }) }),
    rpc: async () => ({ data: [], error: null }),
  },
}));

import StepContactDelivery from '@/components/quote-form/steps/StepContactDelivery';
import StepReviewSubmit from '@/components/quote-form/steps/StepReviewSubmit';
import type { FormValues } from '@/components/quote-form/types';
import { partsWithoutPrices, quoteTotals, sentParts, totalPieces, type PortalRfq } from '@/components/customer-portal/portalQuote';
import { AskPartnerButton } from '@/components/partner-cost/PartnerCost';
import SubmittedDetailsCard from '@/components/rfq/SubmittedDetailsCard';
import { assistantNote } from '../../workers/shared/src/business/assistant-quote';
import { resetSiteFlags } from '@/lib/siteFlags';
import QuoteDetailPage from '@/pages/customer/QuoteDetailPage';
import { QuoteApprovalEditor } from '@/pages/dashboard/agent/QuoteApprovalEditor';
import type { AgentRunRow } from '@/types/agent';
import { validateQuoteEdits, type AgentApiClient } from '@/utils/agentApi';
import { documentPart, type QualityDoc } from '../../workers/shared/src/business/quality-docs';
import { surchargePartOf } from '../../workers/shared/src/business/quote-options';
import { isPartnerCostBody, type PartnerAskBody, type PartnerCostState } from '../../workers/shared/src/business/partner-cost';
import { act, flush, jsonResponse, render, stubFetch, typeInto, type Mounted } from './helpers';

const id = (n: number) => `e5000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let mounted: Mounted | null = null;
beforeEach(() => {
  resetSiteFlags();
  stubFetch(() => jsonResponse(200, { v: 1, flags: {} }));
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  vi.unstubAllGlobals();
});
async function show(node: ReactElement, at = '/'): Promise<HTMLElement> {
  mounted = await render(createElement(MemoryRouter, { initialEntries: [at] }, createElement(QueryClientProvider, { client: new QueryClient() }, node)));
  await flush(20);
  return mounted.container;
}
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
  await flush(20);
};
const button = (text: string) => Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent === text)!;

describe('the quote form', () => {
  const values = (o: Partial<FormValues> = {}): FormValues => ({
    companyName: '', vatId: '', address: { street: '', city: '', zipCode: '', country: '' }, contact: { firstName: '', lastName: '', position: '', email: '', phone: '', mobile: '' },
    parts: [], generalNotes: '', internalRequestNumber: '', delivery: { speed: 'standard', maxDeliveryDate: '', latestOfferDate: '' }, termsAccepted: false, captchaToken: '', ...o,
  });
  let current: FormValues;
  const step = (Step: unknown, props: Record<string, unknown>, initial = values()) =>
    createElement(Formik as never, { initialValues: initial, onSubmit: () => undefined } as never, ((formikProps: { values: FormValues }) => {
      current = formikProps.values;
      return createElement(Step as never, { formikProps, goToStep: () => undefined, ...props } as never);
    }) as never);
  const html = async (el: ReactElement) => {
    const out = (await show(el)).innerHTML;
    await mounted?.unmount();
    return out;
  };

  it('nothing confirmed: both steps are byte for byte those without the feature, also with an old draft', async () => {
    const draft = values({ qualityDocs: ['dimensional_report'] });
    for (const Step of [StepContactDelivery, StepReviewSubmit]) {
      const before = await html(step(Step, {}));
      expect(before).not.toMatch(/qualityDocs|Quality documents/);
      expect(await html(step(Step, { offeredDocs: [] }, draft))).toBe(before);
    }
  });

  it('a box per confirmed kind; ticks are kept, and the review lists them', async () => {
    const offeredDocs: QualityDoc[] = ['dimensional_report', 'material_certificate'];
    const c = await show(step(StepContactDelivery, { offeredDocs }));
    const boxes = () => Array.from(c.querySelectorAll<HTMLInputElement>('input[name="qualityDocs"]'));
    expect(boxes().map((b) => [b.value, b.checked, b.closest('label')?.textContent])).toEqual([
      ['dimensional_report', false, 'Dimensional report with photos'], ['material_certificate', false, 'Material document from the material supplier'],
    ]);
    await click(boxes()[1]);
    await click(boxes()[0]);
    expect(current.qualityDocs).toHaveLength(2);
    await click(boxes()[1]);
    expect(current.qualityDocs).toEqual(['dimensional_report']);
    await mounted?.unmount();
    const review = await show(step(StepReviewSubmit, { offeredDocs }, values({ qualityDocs: ['dimensional_report', 'first_article_inspection'] })));
    expect(review.textContent).toContain('Quality documentsDimensional report with photos');
    expect(review.textContent).not.toContain('First-part');
  });
});

const rfq: PortalRfq = {
  id: id(3), rfq_number: 'RFQ-1', status: 'sent', currency: 'EUR', country: 'DE', vat_id: 'DE123456789', shipping_cost: 35,
  parts_details: [{ id: 'p1', product_name: 'Bracket', quantity: 10, unit_price: 20, total_price: 200, original_values: { materialLabel: 'Steel' } }, documentPart('dimensional_report', 40, 40)],
};

describe('the portal', () => {
  it('a document counts in the total and is no part, and a new request leaves it out', () => {
    expect(quoteTotals(rfq).net).toBe(275);
    expect([totalPieces(rfq), sentParts(rfq).length]).toEqual([10, 1]);
    expect(partsWithoutPrices([...(rfq.parts_details as never[]), surchargePartOf(60) as never]).map((p) => p.product_name)).toEqual(['Bracket']);
  });

  it('the quote page shows it by name with its price and nothing to open or edit', async () => {
    db.rfq = rfq;
    const c = await show(createElement(Routes, null, createElement(Route, { path: '/customer/quotes/:id', element: createElement(QuoteDetailPage) })), `/customer/quotes/${id(3)}`);
    await flush(20);
    expect(c.textContent).toContain('Dimensional report with photos');
    expect(c.textContent).toContain('For the whole order');
    expect(c.textContent).toMatch(/40[.,]00/);
  });
});

describe('the approval editor', () => {
  const run = { id: id(1), agent: 'quote', status: 'waiting_human', approval_token_sha256: 'a'.repeat(64), output: { quote_workflow_id: id(2), line_count: 2 } } as unknown as AgentRunRow;
  const part = { line_no: 1, part_id: 'p1', product_name: 'Bracket', qty: 10, unit_price: 10, manual: false };
  const doc = { line_no: 2, part_id: 'd', product_name: 'Dimensional report with photos', qty: 1, unit_price: 40, manual: false, document: 'dimensional_report' };
  const documents = { available: [{ kind: 'dimensional_report', unit_price: 40, rule_id: 'r' }, { kind: 'material_certificate', unit_price: null, rule_id: null }], requested: ['dimensional_report'] };
  const open = async (lines: unknown[], more: Record<string, unknown> = {}) => {
    db.row = { id: id(2), rfq_id: id(3), quote_version: 1, status: 'awaiting_approval', pricing: { v: 1, currency: 'EUR', shipping: 20, basis: { min_order_value: 150, shipping_flat: 20 }, lines, ...more }, drafts: null, quote_pdf_r2_key: null };
    const decide = vi.fn(async (_body: Record<string, unknown>) => ({ v: 1, ok: true, label: 'Approved' }));
    await show(createElement(QuoteApprovalEditor, { run, api: { decide } as unknown as AgentApiClient, open: true, onOpenChange: () => {}, onDecided: () => {} }));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    return decide;
  };
  const block = () => document.body.querySelector<HTMLElement>('[data-testid=quote-documents]');
  const box = (i: number) => block()!.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[i];
  const price = (name: string) => block()!.querySelector<HTMLInputElement>(`[aria-label="Price of: ${name}"]`)!;

  it('a draft without them has no block', async () => {
    await open([part]);
    expect(block()).toBeNull();
  });

  it('untouched nothing is sent, and the total holds the document once below the minimum', async () => {
    const decide = await open([part, doc], { documents });
    expect([box(0).checked, box(1).checked]).toEqual([true, false]);
    expect(block()!.textContent).toContain('asked for by the customer');
    // 100 + 40, raised to 150, plus 20
    expect(document.body.textContent).toMatch(/170\.00/);
    await click(button('Approve and send'));
    expect(decide.mock.calls[0][0]).not.toHaveProperty('edits');
  });

  it('a document without a price stops nothing silently: it must be typed; the edit is the full list', async () => {
    const decide = await open([part, doc], { documents });
    await click(box(1));
    expect(price("Material supplier's certificate").placeholder).toBe('price');
    await act(async () => typeInto(price("Material supplier's certificate"), 'abc'));
    expect(document.body.querySelector('[data-testid=quote-edit-problem]')?.textContent).toContain("Material supplier's certificate: enter a price");
    await act(async () => typeInto(price("Material supplier's certificate"), '12,50'));
    expect(document.body.querySelector('[data-testid=quote-edit-problem]')).toBeNull();
    // 100 + 40 + 12.50, above 150, plus 20
    expect(document.body.textContent).toMatch(/172\.50/);
    await click(button('Approve and send'));
    const edits = (decide.mock.calls[0][0] as { edits: never }).edits;
    expect(edits).toEqual({ documents: [{ kind: 'dimensional_report', unit_price: null }, { kind: 'material_certificate', unit_price: 12.5 }] });
    expect(validateQuoteEdits(edits, 2)).toBeNull();
  });

  it('taken off: an empty list', async () => {
    const decide = await open([part, doc], { documents });
    await click(box(0));
    await click(button('Approve and send'));
    expect(decide.mock.calls[0][0]).toMatchObject({ edits: { documents: [] } });
  });
});

describe('ask partner for cost', () => {
  const mail = { subject: 'S', text: 'T', reminder_subject: 'R', reminder_text: 'RT' };
  const state = (documents?: PartnerCostState['documents']): PartnerCostState => ({
    v: 1, ok: true, enabled: true, suggested_partner_id: id(2), partners: [{ id: id(2), name: 'Example Shop', language: 'en', has_address: true }],
    lines: [{ line_no: 1, process: 'cnc', name: 'Bracket', material: '', thickness: '', finish: '', tolerance: '', note: '', quantities: [5], files: [], customer_text: '' }],
    files: [], requests: [], mails: { en: mail }, ...(documents ? { documents } : {}),
  });
  const send = async (s: PartnerCostState, tick?: string): Promise<PartnerAskBody> => {
    const askPartner = vi.fn(async (b: PartnerAskBody) => ({ v: 1 as const, ok: true as const, id: b.id, status: 'sent' as const }));
    await show(createElement(AskPartnerButton, { api: { partnerCosts: async () => s, askPartner } as unknown as AgentApiClient, rfqId: id(9) }));
    await click(button('Ask partner for cost'));
    for (const text of [tick, 'I looked at the ticked files']) {
      const label = text && Array.from(document.body.querySelectorAll('label')).find((l) => l.textContent?.includes(text));
      if (label) await click(label.querySelector('input')!);
    }
    await click(button('Send to partner'));
    expect(isPartnerCostBody(askPartner.mock.calls[0][0])).toBe(true);
    return askPartner.mock.calls[0][0];
  };

  it('sends what is ticked: what the customer asked for, and what staff add; without the flag no key at all', async () => {
    const documents = { available: ['dimensional_report', 'material_certificate'] as QualityDoc[], requested: ['dimensional_report'] as QualityDoc[] };
    expect((await send(state(documents), "Material supplier's certificate")).documents).toEqual(['dimensional_report', 'material_certificate']);
    await mounted?.unmount();
    expect((await send(state(documents), 'Dimensional report'))).not.toHaveProperty('documents');
    await mounted?.unmount();
    expect(await send(state())).not.toHaveProperty('documents');
  });
});

it('staff read what was asked for; a request without it shows no row', async () => {
  const c = await show(createElement(SubmittedDetailsCard, { rfq: { id: id(3), quality_docs: ['material_certificate'] }, customer: null } as never));
  expect(c.textContent).toContain("Quality documentsMaterial supplier's certificate");
  await mounted?.unmount();
  expect((await show(createElement(SubmittedDetailsCard, { rfq: { id: id(3), quality_docs: null }, customer: null } as never))).textContent).not.toContain('Quality documents');
});

it('a request from an AI assistant shows its text and link as plain text, below a warning (WP 9.2)', async () => {
  const text = assistantNote({ description: 'Part <b>bold</b>', quantity: 2, material: null, file_url: 'https://files.example/a.step' });
  const c = await show(createElement(SubmittedDetailsCard, { rfq: { id: id(3), description: text }, customer: null } as never));
  expect(c.querySelector('[role="note"]')?.textContent).toContain(text);
  expect(c.querySelectorAll('a, b')).toHaveLength(0);
  await mounted?.unmount();
  expect((await show(createElement(SubmittedDetailsCard, { rfq: { id: id(3), description: 'My notes' }, customer: null } as never))).textContent).not.toContain('My notes');
});
