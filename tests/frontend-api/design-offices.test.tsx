// Design offices in React (roadmap WP 10.8): the public page and its form, the page "Clients" of the portal for an approved
// office and for everybody else, and the review for staff. The server is a stub; every value is synthetic.
import { createElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { act, flush, jsonResponse, render, stubFetch, stubObjectUrls, typeInto, type Mounted, type RecordedCall } from './helpers';

const who = vi.hoisted(() => ({ user: null as null | { id: string; email: string }, rpc: [] as unknown[] }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: who.user, loading: false, signOut: () => undefined }) }));
vi.mock('@/contexts/TenantContext', () => ({ useTenant: () => ({ tenant: null }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', setLanguage: () => undefined, getLocalizedPath: (p: string) => `/en${p}` }) }));
vi.mock('@/components/LanguageSwitcher', () => ({ default: () => null }));
vi.mock('@/components/dashboard/PersistentDashboardLayout', () => ({ default: ({ children }: { children: unknown }) => children }));
vi.mock('@/pages/NotFound', () => ({ default: () => 'NOT FOUND' }));
vi.mock('@/utils/myCustomer', () => ({ getMyCustomerIds: async () => [] }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  supabaseKey: 'anon', auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  rpc: async (name: string, args: unknown) => { who.rpc.push([name, args]); return { data: [{ available: true, reason: null, last_day: '2026-12-20', active: false }], error: null }; },
} }));

import AreaPage from '@/components/customer-portal/AreaPage';
import TranslatedRouteMatcher from '@/components/TranslatedRouteMatcher';
import ClientsPage from '@/pages/customer/ClientsPage';
import DesignOfficeReviewPage from '@/pages/dashboard/DesignOfficeReviewPage';
import { resetSiteFlags } from '@/lib/siteFlags';
import { toolLinks } from '@/lib/tools';
import { isPopupRoute } from '@/components/quote-popup/quotePopupRules';
import { designOfficesText } from '../../middleware/design-offices/i18n';
import { designOfficesPath } from '../../middleware/design-offices/slugs';
import { LANGUAGES } from '../../middleware/types';
import type { OfficeItem, OfficeState } from '../../workers/shared/src/business/design-office';

// Many runs, pages or languages in one test: a slow machine needs longer than the default of five seconds.
vi.setConfig({ testTimeout: 60_000 });

const FN = '/functions/v1/design-office';
const { ui, errors } = designOfficesText('en');
const request = (n: number, quote: boolean) => ({ id: `r${n}`, number: `RFQ-${n}`, title: `Title ${n}`, created_at: '2026-12-01T00:00:00Z', quote });
const STATE: OfficeState = { v: 1, office: { company: 'Example Design' }, projects: [
  { id: 'p1', client_name: 'Client A', reference: 'K-17', created_at: '2026-12-01T00:00:00Z', requests: [request(1, true)] }, { id: 'p2', client_name: 'Client B', reference: null, created_at: '2026-12-01T00:00:00Z', requests: [] },
], ungrouped: [request(2, false)] };

let mounted: Mounted | null = null;
let calls: RecordedCall[];
let flags: string[];
let users = 0;
let answers: Record<string, () => Response>;
beforeEach(() => {
  resetSiteFlags();
  flags = ['portal.design_office', 'portal.quote_share'];
  // The menu asks once for each account.
  who.user = { id: `u${++users}`, email: 'office@example.test' };
  who.rpc = [];
  answers = { [`GET ${FN}`]: () => jsonResponse(200, STATE) };
  calls = stubFetch((c) => (c.url === '/api/site-flags' ? jsonResponse(200, { v: 1, flags: Object.fromEntries(flags.map((f) => [f, {}])) }) : (answers[`${c.method} ${c.url}`]?.() ?? jsonResponse(404, { error: 'not_found' })))).calls;
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  document.querySelectorAll('meta[name^="mh-"]').forEach((m) => m.remove());
});
const settle = async () => { for (let i = 0; i < 600 && (i < 5 || document.querySelector('main[aria-busy], [role=status].animate-spin')); i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); }); };
async function show(at: string): Promise<HTMLElement> {
  mounted = await render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [at] }, createElement(Routes, null,
    createElement(Route, { path: '/customer/clients', element: createElement(AreaPage, { flag: 'portal.design_office', children: createElement(ClientsPage) }) }),
    createElement(Route, { path: '/dashboard/customers/design-offices', element: createElement(DesignOfficeReviewPage) }),
    createElement(Route, { path: '/:lang/:slug', element: createElement(TranslatedRouteMatcher) })))));
  await settle();
  return mounted.container;
}
const own = () => calls.filter((c) => c.url.startsWith('/functions/') || c.url === '/api/design-office').map((c) => [c.method, c.url, c.body === null ? null : JSON.parse(c.body)]);
const press = async (label: string, n = 0) => { const b = [...document.body.querySelectorAll('button')].filter((x) => x.textContent?.startsWith(label))[n]; expect(b, label).toBeTruthy(); await act(async () => { b.click(); await flush(20); }); await settle(); };
const type = async (id: string, value: string) => act(async () => typeInto(document.getElementById(id) as HTMLInputElement, value));
const live = () => { const m = document.createElement('meta'); m.name = 'mh-design-offices'; m.content = 'on'; document.head.append(m); };

describe('the public page', () => {
  it('off: the 404 page, no menu link, no text loaded; on: the page at its slug and the link', async () => {
    expect((await show('/en/design-offices')).textContent).toContain('NOT FOUND');
    expect(toolLinks('en')).toEqual([]);
    await mounted?.unmount();
    live();
    expect((await show(designOfficesPath('de'))).querySelector('h1')?.textContent).toBe(designOfficesText('de').ui.h1);
    expect(toolLinks('de')).toEqual([{ path: '/konstruktionsbueros', key: 'mh_nav_design_offices', label: 'For design offices' }]);
  });

  it('nothing is sent before the fields are right; then the form goes out once and the page promises no mail', async () => {
    live();
    const c = await show('/en/design-offices');
    await press(ui.send);
    for (const e of [errors.company, errors.country, errors.contact, errors.email]) expect(c.textContent).toContain(e);
    expect(document.activeElement?.id).toBe('office-company');
    expect(own()).toEqual([]);
    await type('office-company', 'Example Design');
    await type('office-contact', 'Ada Example');
    await type('office-email', 'ada@example.test');
    await act(async () => { const s = document.getElementById('office-country') as HTMLSelectElement; s.value = 'DE'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    answers['POST /api/design-office'] = () => jsonResponse(429, { error: 'visitor_limit' });
    await press(ui.send);
    expect(c.querySelector('[role=alert]')?.textContent).toBe(errors.visitor_limit);
    expect((document.getElementById('office-company') as HTMLInputElement).value).toBe('Example Design');
    answers['POST /api/design-office'] = () => jsonResponse(200, { ok: true });
    await press(ui.send);
    expect(own()[1]).toEqual(['POST', '/api/design-office', { company: 'Example Design', country: 'DE', contact: 'Ada Example', email: 'ada@example.test', website: '', message: '', language: 'en', second_contact: '' }]);
    expect(c.textContent).toContain(ui.doneText);
    expect(c.querySelector('form')).toBeNull();
  });

  it('the quote popup stays away from it in every language', () => {
    expect(isPopupRoute('/en/materials')).toBe(true);
    for (const l of LANGUAGES) expect(isPopupRoute(designOfficesPath(l)), l).toBe(false);
  });
});

describe('the page of an office', () => {
  it('off: an unknown address, no entry in the menu, and nothing is asked', async () => {
    flags = [];
    expect((await show('/customer/clients')).textContent).toContain('NOT FOUND');
    expect(own()).toEqual([]);
  });

  it('an account that is no approved office: the "not found" words, no menu entry, no word about offices', async () => {
    answers[`GET ${FN}`] = () => jsonResponse(200, { v: 1, office: null });
    const c = await show('/customer/clients');
    expect(c.querySelector('a[href="/customer/clients"]')).toBeNull();
    expect(c.querySelector('h1')?.textContent).toBe('This page does not exist');
    expect(c.textContent).not.toMatch(/office|New project/i);
  });

  it('two projects, the menu entry, the PDF and the link only where a quote is open', async () => {
    stubObjectUrls();
    const c = await show('/customer/clients');
    expect(c.querySelector('nav a[href="/customer/clients"]')).not.toBeNull();
    expect([...c.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(['New project', 'Client A', 'Client B', 'Requests without a project', 'Need help with a project?']);
    expect(c.textContent).toContain('The order is between Microns Hub and whoever accepts the quote: you or your client.');
    expect([...c.querySelectorAll('button')].filter((b) => /^(PDF to pass on|Link to the quote)/.test(b.textContent!))).toHaveLength(2);
    answers[`GET ${FN}/quote?rfq=r1&lang=en`] = () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } });
    await press('PDF to pass on');
    expect(own().at(-1)).toEqual(['GET', `${FN}/quote?rfq=r1&lang=en`, null]);
    answers[`GET ${FN}/quote?rfq=r1&lang=en`] = () => jsonResponse(409, { error: 'nda' });
    await press('PDF to pass on');
    expect(c.textContent).toContain('This request has a non-disclosure agreement');
    await press('Link to the quote');
    expect(who.rpc).toContainEqual(['quote_share_state', { p_rfq_id: 'r1' }]);
    expect(c.querySelector('[data-testid=share-quote]')).not.toBeNull();
  });

  it('with "Parts" and "Clients" the bar has no room on a tablet: its links stay in the second row up to 1280px', async () => {
    const rows = async () => { const el = await show('/customer/clients'); const at = [...el.querySelectorAll('header nav')].map((n) => [n.querySelectorAll('a').length, n.className.match(/(?:md|xl):(?:flex|hidden)/)?.[0]]); await mounted!.unmount(); mounted = null; return at; };
    expect(await rows()).toEqual([[4, 'md:flex'], [4, 'md:hidden']]);
    flags.push('portal.customer_area');
    resetSiteFlags();
    expect(await rows()).toEqual([[5, 'xl:flex'], [5, 'xl:hidden']]);
  });

  it('without the switch of the share link there is no such button', async () => {
    flags = ['portal.design_office'];
    const c = await show('/customer/clients');
    expect(c.textContent).toContain('PDF to pass on');
    expect(c.textContent).not.toContain('Link to the quote');
  });

  it('creates, groups and deletes; a refusal is told and keeps what was typed', async () => {
    await show('/customer/clients');
    await press('Create project');
    expect(document.body.textContent).toContain('Please check client and reference.');
    await type('new-client', 'Client C');
    await type('new-ref', 'K-18');
    answers[`POST ${FN}/project`] = () => jsonResponse(409, { error: 'too_many' });
    await press('Create project');
    expect(document.body.textContent).toContain('You have reached the largest number of projects');
    expect((document.getElementById('new-client') as HTMLInputElement).value).toBe('Client C');
    answers[`POST ${FN}/project`] = answers[`POST ${FN}/assign`] = answers[`POST ${FN}/project-delete`] = () => jsonResponse(200, { ok: true });
    await press('Create project');
    expect((document.getElementById('new-client') as HTMLInputElement).value).toBe('');
    const select = [...document.querySelectorAll('select')].at(-1)!;
    await act(async () => { select.value = 'p2'; select.dispatchEvent(new Event('change', { bubbles: true })); await flush(20); });
    await press('Delete project');
    await press('Delete');
    expect(own().filter(([m]) => m === 'POST')).toEqual([
      ['POST', `${FN}/project`, { client_name: 'Client C', reference: 'K-18' }], ['POST', `${FN}/project`, { client_name: 'Client C', reference: 'K-18' }],
      ['POST', `${FN}/assign`, { rfq_id: 'r2', project_id: 'p2' }], ['POST', `${FN}/project-delete`, { id: 'p1' }],
    ]);
    // No name of a client in the address or the browser's storage.
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, window.location.href])).not.toMatch(/Client [ABC]|K-1/);
  });
});

describe('the review', () => {
  const item = (o: Partial<OfficeItem> = {}): OfficeItem => ({ id: 'o1', status: 'applied', company: '<b>Example</b> Design', country: 'DE', contact: 'Ada', email: 'ada@example.test', website: null, message: 'Hello', language: 'de', terms_note: null, connected: false, projects: 0, created_at: '2026-12-01T00:00:00Z', decided_at: null, ...o });
  const list = (o: Partial<OfficeItem> = {}, enabled = true) => { answers[`GET ${FN}-review`] = () => jsonResponse(200, { v: 1, enabled, items: [item(o)], more: false }); };

  it('shows text as text, approves with the status staff saw, and says that no mail goes out and how the office proves its address', async () => {
    list({}, false);
    const c = await show('/dashboard/customers/design-offices');
    expect(c.textContent).toContain('switched off');
    expect(c.querySelector('b')).toBeNull();
    await press('<b>Example</b> Design');
    answers[`POST ${FN}-review`] = () => jsonResponse(200, { ok: true });
    list({ status: 'approved' });
    await press('Approve');
    expect(own().find(([m]) => m === 'POST')).toEqual(['POST', `${FN}-review`, { id: 'o1', action: 'status', status: 'approved', from: 'applied' }]);
    expect(c.textContent).toContain('No mail was sent');
    expect(c.textContent).toContain('Approved, not signed in yet');
    await press('<b>Example</b> Design');
    expect(c.textContent).toContain('Signing in with a password alone is not enough.');
    await type('note-o1', 'agreed');
    await press('Save note');
    expect(own().at(-2)).toEqual(['POST', `${FN}-review`, { id: 'o1', action: 'note', terms_note: 'agreed' }]);
  });

  it('deleting asks first; somebody else decided meanwhile: said, nothing changed', async () => {
    list();
    const c = await show('/dashboard/customers/design-offices');
    await press('<b>Example</b> Design');
    await press('Delete');
    expect(own().some(([m]) => m === 'POST')).toBe(false);
    await press('Cancel');
    answers[`POST ${FN}-review`] = () => jsonResponse(409, { error: 'changed_meanwhile' });
    await press('Decline');
    expect(c.textContent).toContain('Somebody else has decided meanwhile.');
  });
});
