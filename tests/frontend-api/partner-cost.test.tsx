// "Ask partner for cost" on the dashboard (src/components/partner-cost/PartnerCost.tsx, roadmap WP 4.1): nothing while the
// flag is off, the body of the button "Send to partner", what stops it, one id per form, and the example address.
// Rows and the API client are fakes; every name is invented.
import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { answerText, AskPartnerButton, PartnerCostCard, PartnerSampleLink, quantitiesOf, RequestRow } from '@/components/partner-cost/PartnerCost';
import { AgentApiRequestError, type AgentApiClient } from '@/utils/agentApi';
import type { PartnerAskBody, PartnerCostState, PartnerRequestView } from '../../workers/shared/src/business/partner-cost';
import { isPartnerCostBody } from '../../workers/shared/src/business/partner-cost';
import { act, flush, render, typeInto, type Mounted } from './helpers';

const id = (n: number) => `e1000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const db = vi.hoisted(() => ({ on: false }));
vi.mock('@/lib/agentDb', () => ({ agentQueries: { listFlags: async () => [{ key: 'quote.partner_cost_link', enabled: db.on }] }, agentRetry: false, isNotInstalled: () => false }));

const mail = { subject: 'Cost request RFQ-1', text: 'Text of the mail', reminder_subject: 'Reminder RFQ-1', reminder_text: 'Text of the reminder' };
const STATE: PartnerCostState = {
  v: 1, ok: true, enabled: true, suggested_partner_id: id(2),
  partners: [
    { id: id(1), name: 'No Address Ltd', language: 'en', has_address: false },
    { id: id(3), name: 'Other Shop', language: 'de', has_address: true },
    { id: id(2), name: 'Example Shop', language: 'el', has_address: true },
  ],
  lines: [
    { line_no: 1, process: 'sheet_metal', name: 'Bracket', material: 'S235', thickness: '3 mm', finish: '', tolerance: '', note: '', quantities: [50], files: [{ id: 'f1', label: 'bracket.pdf', path: 'a/bracket.pdf', kind: 'pdf' }], customer_text: 'under 4 EUR please' },
    { line_no: 2, process: 'sheet_metal', name: 'Cover', material: 'DC01', thickness: '1 mm', finish: '', tolerance: '', note: '', quantities: [10], files: [], customer_text: '' },
  ],
  files: [],
  requests: [],
  mails: { en: mail, el: mail, de: mail },
};

let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});
async function show(node: React.ReactElement) {
  mounted = await render(createElement(QueryClientProvider, { client: new QueryClient() }, node));
  await flush(20);
}
const button = (text: string) => Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent === text)!;
const click = async (el: HTMLElement) => {
  await act(async () => el.click());
  await flush(20);
};
const tick = (text: string) => click(Array.from(document.body.querySelectorAll('label')).find((l) => l.textContent?.includes(text))!.querySelector('input')!);

describe('quantities and answers', () => {
  it('reads a list, and says a cost in words', () => {
    expect(quantitiesOf('200, 10;50 10')).toEqual([10, 50, 200]);
    for (const bad of ['', 'ten', '0', '1.5', '1 2 3 4 5 6', '-3']) expect(quantitiesOf(bad), bad).toBeNull();
    const a = { line_no: 1, part_id: null, cannot_make: false, costs: [{ quantity: 50, unit_cost: 3.2 }], lead_time_days: 6, note: '' };
    expect(answerText(a)).toBe('50 pcs €3.20 each; 6 working days');
    expect(answerText({ ...a, cannot_make: true })).toBe('cannot make it');
  });
});

describe('Ask partner for cost', () => {
  it('shows nothing while the flag is off', async () => {
    db.on = false;
    await show(createElement(PartnerCostCard, { rfqId: id(9) }));
    expect(document.body.textContent).toBe('');
  });

  it('sends what the dialog shows, only after the files were confirmed, with one id until the form changes', async () => {
    const sent: PartnerAskBody[] = [];
    const answers = ['failed', 'failed', 'sent'] as const;
    const askPartner = vi.fn(async (b: PartnerAskBody) => ({ v: 1 as const, ok: true as const, id: b.id, status: answers[sent.push(b) - 1] }));
    await show(createElement(AskPartnerButton, { api: { partnerCosts: async () => STATE, askPartner } as unknown as AgentApiClient, rfqId: id(9) }));
    await click(button('Ask partner for cost'));
    const dialog = document.body.querySelector<HTMLElement>('[data-testid="ask-partner"]')!;
    expect(dialog.textContent).toContain('What the customer wrote (not sent)');
    expect(dialog.textContent).toContain('Text of the reminder');
    expect(Array.from(dialog.querySelectorAll('select')).map((s) => s.value)).toEqual([id(2), 'el']);
    expect(dialog.textContent).not.toContain('No Address Ltd');

    await click(button('Send to partner'));
    expect(dialog.querySelector('[role=alert]')?.textContent).toContain('Look at the files');
    expect(sent).toEqual([]);

    await tick('I looked at the ticked files');
    await click(button('Send to partner'));
    expect(dialog.querySelector('[role=alert]')?.textContent).toContain('Nothing reached the partner');
    await click(button('Send to partner'));
    expect(sent[1]).toEqual(sent[0]);
    expect(isPartnerCostBody(sent[0])).toBe(true);
    expect(JSON.stringify(sent[0])).not.toContain('under 4');

    await tick('Line 2');
    await act(async () => typeInto(Array.from(dialog.querySelectorAll('label')).find((l) => l.textContent?.startsWith('Quantities'))!.querySelector('input')!, '10, 50'));
    await click(button('Send to partner'));
    expect(sent[2].id).not.toBe(sent[0].id);
    expect(sent[2]).toMatchObject({ rfq_id: id(9), partner_id: id(2), language: 'el', remind: true, files_checked: true, lines: [{ line_no: 1, quantities: [10, 50], files: ['f1'] }] });
    expect(document.body.querySelector('[data-testid="ask-partner"]')).toBeNull();
  });

  it('shows the sentences of a refusal', async () => {
    const askPartner = async () => { throw new AgentApiRequestError('needs_first', 409, ["Line 1: take the customer's name out of the text."]); };
    await show(createElement(AskPartnerButton, { api: { partnerCosts: async () => STATE, askPartner } as unknown as AgentApiClient, rfqId: id(9) }));
    await click(button('Ask partner for cost'));
    await tick('I looked at the ticked files');
    await click(button('Send to partner'));
    expect(document.body.querySelector('[role=alert]')?.textContent).toBe("Line 1: take the customer's name out of the text.");
  });
});

describe('a request on the card', () => {
  it.each([[false, ', reminded'], [true, ', reminder could not be sent']])('reminder failed: %s', async (reminder_failed, text) => {
    const at = '2026-12-24T10:00:00Z';
    const r: PartnerRequestView = { id: id(5), partner: 'Example Shop', status: 'sent', language: 'el', sent_at: at, reminded_at: at, reminder_failed, submitted_at: null, expires_at: at, lines: [], answers: [] };
    await show(createElement(RequestRow, { r, busy: false, onCancel: () => undefined }));
    expect(document.body.querySelector('li span:last-of-type')?.parentElement?.textContent).toContain(`open until 24 Dec 2026${text}`);
  });
});

describe('example address', () => {
  it('is asked for with a button and carries the chosen language', async () => {
    const partnerSampleUrl = vi.fn(async () => 'https://site.test/partner/cost/sample-x');
    await show(createElement(PartnerSampleLink, { api: { partnerSampleUrl } as unknown as AgentApiClient }));
    expect(partnerSampleUrl).not.toHaveBeenCalled();
    await click(button('Show the example address'));
    expect(document.body.querySelector<HTMLInputElement>('input[readonly]')!.value).toBe('https://site.test/partner/cost/sample-x?lang=el');
  });
});
