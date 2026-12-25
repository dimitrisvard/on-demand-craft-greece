// The supplier enquiry form in React (roadmap WP 9.5): the 404 page and an unchanged footer while off, errors a screen
// reader finds, what is sent, and the review screen of staff with its two decisions.
import { createElement } from 'react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, flush, jsonResponse, render, stubFetch, typeInto, type Mounted } from './helpers';

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ i18n: { language: 'en' }, t: (_k: string, d?: unknown) => (typeof d === 'string' ? d : _k) }),
}));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => `/en${p}` }) }));
vi.mock('@/components/LanguageSwitcher', () => ({ default: () => null }));
vi.mock('@/pages/NotFound', () => ({ default: () => createElement('p', { id: 'nf' }, 'not found') }));
vi.mock('@/components/dashboard/PersistentDashboardLayout', () => ({ default: ({ children }: { children: never }) => children }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } } }));
const login = vi.hoisted(() => vi.fn());
vi.mock('@/utils/partnerAuthUtils', () => ({ createAuthUserForPartner: login }));

import TranslatedRouteMatcher from '@/components/TranslatedRouteMatcher';
import { SiteFooter } from '@/design/components/SiteFooter';
import SupplierEnquiriesPage from '@/pages/dashboard/SupplierEnquiriesPage';
import { supplierFormText } from '../../middleware/supplier-form/i18n';
import type { SupplierItem } from '../../workers/shared/src/business/supplier-enquiry';

const { ui, errors } = supplierFormText('en');
let mounted: Mounted | null = null;
let posts: Array<{ url: string; body: Record<string, unknown> }>;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  document.querySelectorAll('meta[name="mh-supplier-form"]').forEach((m) => m.remove());
  login.mockReset();
  vi.unstubAllGlobals();
});
const settle = async (): Promise<void> => { for (let i = 0; i < 1000 && (i < 12 || mounted?.container.querySelector('[aria-busy]')); i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); }); };
const button = (name: string) => [...mounted!.container.querySelectorAll('button')].find((b) => b.textContent === name);
const press = async (b: Element | undefined | null) => { await act(async () => { (b as HTMLElement).click(); }); await settle(); };
const byId = (id: string) => mounted!.container.querySelector(`#${id}`) as HTMLInputElement;
const type = (id: string, value: string) => act(async () => typeInto(byId(id), value));
const bodyOf = (call: unknown): Record<string, unknown> => { const b = (call as { body?: unknown }).body; return typeof b === 'string' ? JSON.parse(b) : ((b ?? {}) as Record<string, unknown>); };

describe('the page', () => {
  async function open(on: boolean, answer = () => jsonResponse(200, { ok: true })) {
    posts = [];
    if (on) document.head.insertAdjacentHTML('beforeend', '<meta name="mh-supplier-form" content="on">');
    stubFetch((call) => {
      if (call.url !== '/api/supplier-enquiry') return jsonResponse(200, {});
      posts.push({ url: call.url, body: bodyOf(call) });
      return answer();
    });
    mounted = await render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: ['/en/supplier-enquiry'] }, createElement(Routes, null, createElement(Route, { path: '/:lang/:slug', element: createElement(TranslatedRouteMatcher) })))));
    await settle();
    return mounted.container;
  }
  const fill = async () => {
    await type('supplier-company', 'Muster Metall');
    await type('supplier-country', 'DE');
    await type('supplier-contact', 'Ada');
    await type('supplier-email', 'ada@muster.example');
    await press(byId('supplier-processes'));
  };

  it('off: the 404 page', async () => {
    expect((await open(false)).querySelector('#nf')).not.toBeNull();
  });

  it('an empty form: every wrong field is marked and named, the first gets the focus, nothing is sent', async () => {
    const c = await open(true);
    await press(button(ui.send));
    expect(c.querySelector('[role="alert"]')?.textContent).toBe(errors.summary);
    for (const [id, text] of [['company', errors.company], ['country', errors.country], ['contact', errors.contact], ['email', errors.email]] as const) {
      const el = byId(`supplier-${id}`);
      expect(el.getAttribute('aria-invalid')).toBe('true');
      const named = (el.getAttribute('aria-describedby') ?? '').split(' ').map((x) => document.getElementById(x)?.textContent ?? '').join(' ');
      expect(named).toContain(text);
      expect(c.querySelector(`label[for="supplier-${id}"]`)).not.toBeNull();
    }
    const group = byId('supplier-processes').closest('fieldset')!;
    expect((group.getAttribute('aria-describedby') ?? '').split(' ').map((x) => document.getElementById(x)?.textContent ?? '').join(' ')).toContain(errors.processes);
    expect(document.activeElement?.id).toBe('supplier-company');
    expect(posts).toEqual([]);
    await type('supplier-company', 'Muster');
    expect(byId('supplier-company').getAttribute('aria-invalid')).toBeNull();
  });

  it('sends the fields and an empty trap, then says that a person answers', async () => {
    const c = await open(true);
    await fill();
    await press(button(ui.send));
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toMatchObject({ language: 'en', company: 'Muster Metall', country: 'DE', processes: ['cnc-milling'], materials: [], extra_contact: '' });
    expect(document.activeElement?.textContent).toBe(ui.doneTitle);
    expect(c.textContent).toContain(ui.doneText);
    expect(c.querySelector('form')).toBeNull();
  });

  it.each([[429, { error: 'visitor_limit' }, errors.visitor_limit], [429, { error: 'day_limit' }, errors.day_limit], [403, { error: 'turnstile_failed' }, errors.security], [404, 'x', errors.unavailable], [503, { error: '__proto__' }, errors.unavailable]])('a refusal %s %j says so and keeps what was typed', async (status, body, text) => {
    const c = await open(true, () => jsonResponse(status, body));
    await fill();
    await press(button(ui.send));
    expect(c.querySelector('[role="alert"]')?.textContent).toBe(text);
    expect(byId('supplier-company').value).toBe('Muster Metall');
  });

  it('fields the server names are marked', async () => {
    await open(true, () => jsonResponse(422, { error: 'invalid', fields: ['email', 'nonsense'] }));
    await fill();
    await press(button(ui.send));
    expect(document.activeElement?.id).toBe('supplier-email');
  });
});

it('the footer has the link only while the form is on', async () => {
  stubFetch(() => jsonResponse(200, {}));
  const footer = async () => {
    mounted = await render(createElement(HelmetProvider, null, createElement(MemoryRouter, null, createElement(SiteFooter))));
    await settle();
    const html = mounted.container.innerHTML;
    const link = mounted.container.querySelector('a[href="/en/supplier-enquiry"]')?.textContent;
    await mounted.unmount();
    mounted = null;
    return { html, link };
  };
  const off = await footer();
  expect(off.link).toBeUndefined();
  document.head.insertAdjacentHTML('beforeend', '<meta name="mh-supplier-form" content="on">');
  expect((await footer()).link).toBe(ui.nav);
  document.querySelectorAll('meta[name="mh-supplier-form"]').forEach((m) => m.remove());
  expect((await footer()).html).toBe(off.html);
});

describe('the review screen', () => {
  const item: SupplierItem = {
    id: '70000000-0000-4000-8000-000000000001', state: 'new', company: '<b>Muster</b>', contact: 'Ada', email: 'ada@muster.example', phone: null, country: 'Germany', language: 'de', website: 'https://muster.example',
    processes: ['turning'], materials: [], machine_sizes: null, capacity: null, certificates_claimed: 'ISO 9001', message: 'Hello', created_at: '2026-12-20T10:00:00+00:00', decided_at: null, same: [], same_count: 0,
  };
  let state: SupplierItem['state'];
  let refuse: string | null;
  let twins: Partial<SupplierItem> = {};
  async function open(first: SupplierItem['state']) {
    state = first;
    refuse = null;
    posts = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if ((init.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ v: 1, enabled: true, items: [{ ...item, ...twins, state }], more: false }));
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      posts.push({ url, body });
      if (refuse) return new Response(JSON.stringify({ error: refuse }), { status: 409 });
      if (body.action === 'accept') state = 'accepted';
      return new Response(JSON.stringify({ ok: true, partner_id: 'p1' }));
    });
    mounted = await render(createElement(MemoryRouter, null, createElement(SupplierEnquiriesPage)));
    await flush(20);
    await press(mounted.container.querySelector('button[aria-expanded]'));
    return mounted.container;
  }

  it('shows text as text and the certificates as a claim', async () => {
    const c = await open('new');
    expect(c.textContent).toContain('<b>Muster</b>');
    expect(c.querySelector('b')).toBeNull();
    expect(c.textContent).toContain('Certificates: claimed, not checked');
    expect(button('Make partner')).toBeUndefined();
  });

  it('marks a possible duplicate and refuses nothing', async () => {
    expect((await open('new')).textContent).not.toContain('Possible duplicate');
    await mounted?.unmount();
    twins = { same: [{ company: '<i>Rival</i>', partner: true, domain: 'muster.example' }], same_count: 3 };
    const c = await open('new');
    twins = {};
    expect(c.textContent).toContain('Possible duplicate');
    expect(c.textContent).toContain('<i>Rival</i> (partner, same domain muster.example)');
    expect(c.textContent).toContain('and 2 more');
    expect(button('Accept')).toBeDefined();
  });

  it('accept, then the second step: a password and a confirmation are needed, then the login is made', async () => {
    const c = await open('new');
    await press(button('Accept'));
    expect(posts).toEqual([{ url: '/functions/v1/supplier-enquiries', body: { id: item.id, action: 'accept' } }]);
    expect(login).not.toHaveBeenCalled();
    await press(c.querySelector('button[aria-expanded]'));
    await press(button('Make partner'));
    const send = () => press([...c.querySelectorAll('form button')][0]);
    await send();
    expect(c.textContent).toContain('at least 6 characters');
    const word = ['some', 'word', '1'].join('-');
    await type('mp-password', word);
    await send();
    expect(c.textContent).toContain('confirm that you have been in touch');
    expect(posts).toHaveLength(1);
    await press([...c.querySelectorAll('form input[type="checkbox"]')][1]);
    login.mockResolvedValue(false);
    await send();
    expect(posts[1].body).toMatchObject({ action: 'make_partner', partner: { company_name: '<b>Muster</b>', email: 'ada@muster.example', specializations: ['turning'], active: true } });
    expect(JSON.stringify(posts[1].body)).not.toContain(word);
    expect(login).toHaveBeenCalledWith('p1', word);
    expect(c.textContent).toContain('its login could not be made');
  });

  it('delete asks first; a refusal is said', async () => {
    const c = await open('rejected');
    await press(button('Delete'));
    expect(posts).toEqual([]);
    refuse = 'is_partner';
    await press(button('Delete for good'));
    expect(c.textContent).toContain('This company is a partner already.');
  });
});
