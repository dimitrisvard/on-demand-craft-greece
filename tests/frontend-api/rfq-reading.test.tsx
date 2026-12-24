// Roadmap WP 2.2 on the staff pages: the reading of a mail field by field, the drawing beside it, the link of an intake
// card, and the suggestion for a web request. Rows and the API client are fakes.
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SuggestionCard from '@/components/rfq/SuggestionCard';
import { ApprovalCard, dashboardPath } from '@/pages/dashboard/agent/ApprovalCard';
import { InboundDetail } from '@/pages/dashboard/RfqInboxPage';
import { previewType } from '@/pages/dashboard/agent/ReadingTable';
import type { AgentRunRow, InboundEmailRow, RfqSuggestion } from '@/types/agent';
import { probeAgentApi, type AgentApiClient } from '@/utils/agentApi';
import { act, flush, jsonResponse, render, stubFetch, stubObjectUrls, type Mounted } from './helpers';

const db = vi.hoisted(() => ({ suggestion: null as unknown, fail: false }));
vi.mock('@/lib/agentDb', async (original) => ({
  ...(await original<typeof import('@/lib/agentDb')>()),
  agentRetry: false,
  agentQueries: {
    inboundExcerpt: async () => 'text',
    pendingIntakeRun: async () => null,
    getInbound: async () => null,
    rfqSuggestion: async () => {
      if (db.fail) throw new Error('refused');
      return db.suggestion;
    },
  },
}));

let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
});
async function show(ui: ReturnType<typeof createElement>) {
  mounted = await render(createElement(MemoryRouter, null, createElement(QueryClientProvider, { client: new QueryClient() }, ui)));
  await act(async () => { await flush(20); });
  return mounted.container;
}

const f = (value: string | number | null, confidence = 0.95) => ({ value, confidence });
const parsed = {
  company: f('<img src=x onerror=alert(1)>'), contact_first_name: f('Eva'), contact_last_name: f(null, 0), contact_email: f('e@example.com'), phone: f(null, 0), vat_id: f(null, 0), country: f('NL', 0.5), deadline: f(null, 0),
  language: 'nl', notes: 'Look at the title block.', injection_suspected: false,
  parts: [{ name: 'plate', quantity: f(40), material: f('S235JR', 0.62), thickness_mm: f(3), finish: f(null, 0), tolerance: f('ISO 2768-m'), process_hint: 'sheet_metal', attachment_refs: [1] }],
};
const mail = { id: 'm1', received_at: '2026-10-06T08:00:00Z', mailbox: 'rfq', status: 'rfq_created', rfq_id: 'r1', from_email: 'e@example.com', parsed, attachments: [{ n: 1, filename: 'tekening.pdf', kind: 'pdf', size_bytes: 900, r2_key: 'email/x/att/1-tekening.pdf' }, { n: 2, filename: 'part.step', kind: 'step', size_bytes: 900, r2_key: 'email/x/att/2-part.step' }] } as unknown as InboundEmailRow;

const detail = (file: number | null, api: Partial<AgentApiClient> | null, onFile = vi.fn()) =>
  createElement(InboundDetail, { id: 'm1', listed: mail, api: api as AgentApiClient | null, file, onFile, onChanged: () => {} });

describe('the reading of a mail', () => {
  it('shows every field with its confidence, marks the low ones, and renders values as text', async () => {
    const onFile = vi.fn();
    const c = await show(detail(null, {}, onFile));
    const text = c.querySelector('[data-testid=reading]')!.textContent!;
    expect(text).toContain('MaterialS235JR62% check');
    expect(text).toContain('Quantity4095%');
    expect(text).toContain('Thickness3 mm95%');
    expect(text).toContain('Finishnot found');
    expect(text).toContain('<img src=x');
    expect(c.querySelector('img')).toBeNull();
    const buttons = Array.from(c.querySelectorAll('button')).filter((b) => b.textContent === 'Show');
    expect(buttons).toHaveLength(1);
    await act(async () => buttons[0].click());
    expect(onFile).toHaveBeenCalledWith(1);
  });

  it('puts the drawing beside it with a type set by us', async () => {
    const previewFile = vi.fn(async () => ({ href: 'blob:x', revoke: () => {} }));
    const c = await show(detail(1, { previewFile } as unknown as Partial<AgentApiClient>));
    expect(previewFile).toHaveBeenCalledWith('email/x/att/1-tekening.pdf', 'application/pdf');
    expect(c.querySelector('iframe')!.getAttribute('src')).toBe('blob:x');
    expect([previewType({ kind: 'image', filename: 'a.svg' }), previewType({ kind: 'other', filename: 'a.pdf' } as never)]).toEqual(['image/jpeg', null]);
  });

  it('previewFile gives the object the asked type, whatever the server said', async () => {
    const { create, restore } = stubObjectUrls();
    stubFetch((_c, i) => (i === 0
      ? jsonResponse(200, { v: 1, ok: true, actions: ['decision', 'start', 'file'], principal: 'STAFF' })
      : new Response('<script>1</script>', { status: 200, headers: { 'content-type': 'text/html' } })));
    const probe = await probeAgentApi();
    if (!probe.available) throw new Error('probe');
    await probe.client.previewFile(`email/${'a'.repeat(64)}/att/1-x.pdf`, 'application/pdf');
    expect((create.mock.calls[0] as unknown as [Blob])[0].type).toBe('application/pdf');
    restore();
  });
});

describe('the link of an intake card', () => {
  it('leads only into our dashboard', () => {
    expect(dashboardPath('https://www.micronshub.eu/dashboard/rfq-inbox?email=1&file=2')).toBe('/dashboard/rfq-inbox?email=1&file=2');
    for (const bad of ['javascript:alert(1)', 'https://example.com/x', undefined, 5]) expect(dashboardPath(bad)).toBeNull();
  });
  it('is shown on the card', async () => {
    const run = { id: 'r', agent: 'rfq_intake', output: { card: { v: 1, kind: 'intake', run_id: 'r', title: 'T', lines: [], flags: [], allowed_verbs: [], open_url: '', link: { label: 'Open drawing', url: 'https://www.micronshub.eu/dashboard/rfq-inbox?email=1&file=2' } } } } as unknown as AgentRunRow;
    const c = await show(createElement(ApprovalCard, { run, api: null, onChanged: () => {} }));
    expect(c.querySelector('a')!.getAttribute('href')).toBe('/dashboard/rfq-inbox?email=1&file=2');
  });
});

describe('the suggestion for a web request', () => {
  const s: RfqSuggestion = { open: [{ part: 1, fields: ['material'] }], parts: [{ request_part: 1, name: 'BR-1', quantity: f(25), material: f('<b>S235JR</b>', 0.6), thickness_mm: f(2), finish: f(null, 0), tolerance: f(null, 0) }], notes: '', injection_suspected: true, files_read: 1, files_total: 2 };
  it('nothing without one, also when the read fails', async () => {
    db.suggestion = null;
    expect((await show(createElement(SuggestionCard, { rfqId: 'r1' }))).textContent).toBe('');
    await mounted!.unmount();
    db.fail = true;
    expect((await show(createElement(SuggestionCard, { rfqId: 'r1' }))).textContent).toBe('');
    db.fail = false;
  });
  it('shows the values as text and which field the customer left open', async () => {
    db.suggestion = s;
    const c = await show(createElement(SuggestionCard, { rfqId: 'r1' }));
    expect(c.textContent).toContain('<b>S235JR</b>60% checkleft open by the customer');
    expect(c.textContent).toContain('Not part of the request');
    expect(c.textContent).toContain('A file contains instructions to the AI');
    expect(c.textContent).toContain('1 of 2');
    expect(c.querySelector('input,button')).toBeNull();
  });
});
