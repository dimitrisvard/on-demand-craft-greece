// Fixes after the QA report of 28 December 2026: the security check of the quote form, consent before Google Analytics,
// one conversion per request, country names, the part specification in the dashboard, the files in the portal, the flat
// pattern messages and the shading of the 3D viewers.
import { readFileSync } from 'node:fs';
import { createElement, createRef } from 'react';
import { BufferGeometry, Float32BufferAttribute } from 'three';
import { act, BROWSER_UA, flush, render, setUserAgent, type Mounted } from './helpers';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));

import CookieConsentBanner, { removeGoogleCookies } from '@/components/CookieConsentBanner';
import SecurityCheck, { SecurityCheckError, TICK_HINT_MS, type SecurityCheckHandle } from '@/components/security/SecurityCheck';
import { customerFiles, keptValues } from '@/components/customer-portal/portalQuote';
import { formCountry } from '@/components/quote-form/countries';
import { emptyPart } from '@/components/quote-form/quoteOptions';
import { applySpec, specOfPart } from '@/components/rfq/partSpec';
import { shadedGeometry } from '@/lib/meshNormals';
import { isStaffRole, trackQuoteFormSubmitSuccess } from '@/utils/analytics';
import { canUnfold, extractFlatPattern, textFromBase64 } from '@/utils/serverManufacturingPdf';
import { materialText, onceEach } from '../../workers/shared/src/business/part-text';
import { aboutMaking } from '../../workers/shared/src/business/lead-relevance';

vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => p }) }));

let mounted: Mounted | null = null;
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  delete window.turnstile;
  document.head.innerHTML = '';
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  invoke.mockReset();
});

describe('the security check of a form (P0-3)', () => {
  const setup = async () => {
    setUserAgent(BROWSER_UA);
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '1x00000000000000000000AA');
    const ref = createRef<SecurityCheckHandle>();
    let token: string | undefined;
    window.turnstile = { render: vi.fn(() => 'w1'), getResponse: () => token, reset: vi.fn(() => { token = undefined; }), remove: vi.fn() };
    mounted = await render(createElement(SecurityCheck, { ref, action: 'quote' }));
    await flush();
    return { ref, issue: (t: string) => { token = t; }, alert: () => mounted!.container.querySelector('[data-security-problem]')?.getAttribute('data-security-problem') ?? null };
  };

  it('is on the page before anything is pressed and hands over its token without a message', async () => {
    const { ref, issue, alert } = await setup();
    expect(window.turnstile!.render).toHaveBeenCalledTimes(1);
    issue('tok');
    expect(await ref.current!.getToken()).toBe('tok');
    expect(alert()).toBeNull();
  });

  it('an unticked box: the visitor reads what to do while it waits, nothing is sent without a token, and a second try works', async () => {
    const { ref, issue, alert } = await setup();
    vi.useFakeTimers();
    let failed: unknown;
    const first = ref.current!.getToken().catch((e: unknown) => { failed = e; });
    await act(async () => { await vi.advanceTimersByTimeAsync(TICK_HINT_MS + 100); });
    expect(alert()).toBe('tick');
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); await first; });
    expect(failed).toBeInstanceOf(SecurityCheckError);
    issue('later');
    let second: string | null = null;
    await act(async () => { second = await ref.current!.getToken(); });
    expect([second, alert()]).toEqual(['later', null]);
  });

  it('a refused token says so; a build without a key has no check and lets the server decide', async () => {
    const { ref, alert } = await setup();
    await act(async () => ref.current!.refused());
    expect(alert()).toBe('refused');
    await mounted!.unmount();
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', '');
    const none = createRef<SecurityCheckHandle>();
    mounted = await render(createElement(SecurityCheck, { ref: none, action: 'quote' }));
    expect(await none.current!.getToken()).toBeNull();
  });
});

describe('consent before Google Analytics (P0-4)', () => {
  const inline = Array.from(readFileSync('index.html', 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)).map((m) => m[1]).find((s) => s.includes("'consent', 'default'"))!;
  const defaults = (choice: string | null) => {
    if (choice) localStorage.setItem('cookie_consent_choice', choice); else localStorage.removeItem('cookie_consent_choice');
    const w = { dataLayer: [] as ArrayLike<unknown>[], addEventListener: () => undefined };
    new Function('window', 'dataLayer', 'document', 'localStorage', 'setTimeout', inline)(w, w.dataLayer, { addEventListener: () => undefined, readyState: 'loading', head: { appendChild: () => undefined }, createElement: () => ({}) }, localStorage, () => 0);
    expect(Array.from(w.dataLayer[0]).slice(0, 2)).toEqual(['consent', 'default']);
    return new Set(Object.values(w.dataLayer[0][2] as object));
  };
  it('all four signals are denied until the visitor accepted, and come before anything else', () => {
    expect([[...defaults(null)], [...defaults('declined')], [...defaults('accepted')]]).toEqual([['denied'], ['denied'], ['granted']]);
  });

  it('Accept grants all four; Decline denies them and removes the Google cookies only', async () => {
    const gtag = vi.fn();
    (window as unknown as { gtag: unknown }).gtag = gtag;
    const { MemoryRouter } = await import('react-router-dom');
    const click = async (nth: 'accepted' | 'declined') => {
      localStorage.removeItem('cookie_consent_choice');
      mounted = await render(createElement(MemoryRouter, null, createElement(CookieConsentBanner)));
      await flush();
      for (const b of Array.from(document.querySelectorAll('button'))) {
        if ((nth === 'accepted') === /accept/i.test(b.textContent ?? '')) { await act(async () => b.click()); break; }
      }
      expect(localStorage.getItem('cookie_consent_choice')).toBe(nth);
      await mounted.unmount();
      mounted = null;
      return gtag.mock.calls.filter((c) => c[0] === 'consent').at(-1)?.[2];
    };
    expect(await click('accepted')).toEqual({ analytics_storage: 'granted', ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted' });
    document.cookie = '_ga=1; path=/';
    document.cookie = '_ga_ABC=1; path=/';
    document.cookie = 'keep=1; path=/';
    expect(await click('declined')).toEqual({ analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    expect(document.cookie).toBe('keep=1');
    removeGoogleCookies();
    delete (window as unknown as { gtag?: unknown }).gtag;
  });
});

it('one request is one event and one conversion, both with its number; staff are no conversions (P1-8)', () => {
  const gtag = vi.fn();
  (window as unknown as { gtag: unknown }).gtag = gtag;
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  trackQuoteFormSubmitSuccess({ part_count: 2, transaction_id: 'RFQ-1' });
  expect(gtag.mock.calls.map((c) => [c[1], (c[2] as { transaction_id: string }).transaction_id])).toEqual([['form_submit_success', 'RFQ-1'], ['conversion', 'RFQ-1']]);
  expect(gtag.mock.calls[1][2]).not.toHaveProperty('value');
  expect(['admin', 'staff', 'partner', 'customer', null, undefined].map(isStaffRole)).toEqual([true, true, true, false, false, false]);
  delete (window as unknown as { gtag?: unknown }).gtag;
  const form = readFileSync('src/components/quote-form/MultiStepQuoteForm.tsx', 'utf8');
  expect(form).not.toMatch(/trackFormSubmission\([^)]*true\)/);
});

describe('the flat pattern in the browser (P1-1)', () => {
  it('is offered for bent sheet files only', () => {
    expect([canUnfold('a.step'), canUnfold('a.STP', 'Sheet metal'), canUnfold('a.stl'), canUnfold('a.dxf', 'sheet-metal'), canUnfold('a.step', 'cnc-milling'), canUnfold('a.step', '3D Printing')])
      .toEqual([true, true, false, false, false, false]);
  });
  it('reads the drawing as UTF-8 and passes on why the service refused', async () => {
    expect(textFromBase64(Buffer.from('90° – ok', 'utf8').toString('base64'))).toBe('90° – ok');
    invoke.mockResolvedValueOnce({ data: null, error: { context: new Response('{"error":"No sheet metal part","detail":"d"}', { status: 422 }) } });
    expect(await extractFlatPattern('u', 'a.step')).toMatchObject({ status: 'error', error: 'No sheet metal part', detail: 'd' });
    invoke.mockRejectedValueOnce(new TypeError('offline'));
    expect((await extractFlatPattern('u', 'a.step')).error).toMatch(/could not be reached/);
  });
});

describe('what a part says (P2)', () => {
  it('1: "Sheet metal (cut and bent)" is bent from the start, other processes are not', () => {
    expect([emptyPart('a', { process: 'sheet-metal' }).needsBending, emptyPart('a', { process: 'laser-cutting' }).needsBending, emptyPart('a').needsBending]).toEqual([true, false, false]);
  });
  it('2: a country stored as a code or an old name is the one of the form; an unknown one is left to choose', () => {
    expect(['greece', 'GR', 'el', 'Czechia', 'UK', ' Italy ', 'Atlantis', '', null].map(formCountry)).toEqual(['Greece', 'Greece', 'Greece', 'Czech Republic', formCountry('GB'), 'Italy', '', '', '']);
  });
  it('3: the material family only when the grade does not name it', () => {
    expect([materialText('Aluminum', 'Aluminium 5754'), materialText('Stainless Steel', 'Stainless Steel 304'), materialText('Steel', 'S235'), materialText('Steel', 'Not sure', 'not-sure'), materialText('Not sure, recommend one', 'Not sure, recommend one')])
      .toEqual(['Aluminium 5754', 'Stainless Steel 304', 'Steel S235', 'Steel (Not sure)', 'Not sure, recommend one']);
    expect(onceEach(['Not sure', 'not sure', null, 'x'])).toEqual(['Not sure', 'x']);
  });
  it('6: the customer sees every file sent, and no working DXF of ours', () => {
    const f = (file_name: string) => ({ file_name });
    const files = [f('a.step'), f('a.dxf'), f('plan.pdf'), f('own.dxf'), f('b.stp'), f('b.dxf')];
    expect(customerFiles(files, [{ original_values: { files: ['b.dxf'] } }] as never).map((x) => x.file_name)).toEqual(['a.step', 'plan.pdf', 'own.dxf', 'b.stp', 'b.dxf']);
    expect(keptValues({ original_values: { files: ['x'], dimensions: { x: 1 }, material: 'steel' } })).toEqual({ files: ['x'], dimensions: { x: 1 } });
    expect(keptValues(null)).toEqual({});
  });
  it('12: an edit writes what changed, in the codes of the form and in the text of the offer', () => {
    const part = { description: 'Process: CNC Milling\nMaterial: Aluminium 5754\nComments: deburr', original_values: { process: 'cnc-milling', material: 'aluminum', materialSubtype: 'x', thickness: '', files: ['a.step'], shown: { language: 'it' } } };
    const before = specOfPart(part);
    expect(applySpec(part, before, before)).toEqual(part);
    const out = applySpec(part, before, { ...before, process: 'sheet-metal', thickness: '2,5 mm' });
    expect(out.description).toBe('Process: Sheet Metal\nMaterial: Aluminium 5754\nThickness: 2.5 mm\nComments: deburr');
    expect(out.original_values).toMatchObject({ process: 'sheet-metal', processLabel: 'Sheet Metal', thickness: '2.5', material: 'aluminum', files: ['a.step'] });
    expect(out.original_values).not.toHaveProperty('shown');
    // A part typed in by staff stays without form values.
    const typed = { description: 'Material: Brass' };
    expect(applySpec(typed, specOfPart(typed), { ...specOfPart(typed), process: 'turning' })).toEqual({ description: 'Material: Brass\nProcess: Turning' });
  });
  it('17: a lead is about making parts', () => {
    expect(['Need 20 brackets machined in aluminium', 'CNC shop in Germany?', 'who can machine this', 'STEP file attached, 3D printed in PEEK'].map(aboutMaking)).toEqual([true, true, true, true]);
    expect(['One-off question about visas in Europe', 'Should I outsource my customer support?', 'Any recommendations for machine learning', 'The turning point of the war', 'Moved to Edmonton'].map(aboutMaking)).toEqual([false, false, false, false, false]);
  });
});

it('7: a flat face keeps one direction up to its corners', () => {
  // Two faces of a box edge with shared corners: averaging at the corners bends the light on both.
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, -1, 1, 1, -1], 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2]);
  const n = shadedGeometry(g).getAttribute('normal');
  const dirs = Array.from({ length: n.count }, (_, i) => [n.getX(i), n.getY(i), n.getZ(i)].map((v) => Math.round(v) + 0).join());
  expect([dirs.length, new Set(dirs.slice(0, 6)).size, new Set(dirs.slice(6)).size]).toEqual([12, 1, 1]);
  expect(Math.abs(n.getZ(0))).toBeCloseTo(1);
});

it('9: the text before the app draws has the site type, and stays visible for search engines', () => {
  const css = readFileSync('src/design/first-paint.css', 'utf8');
  expect(readFileSync('src/main.tsx', 'utf8')).toContain("import './design/first-paint.css'");
  expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/display:\s*none|visibility|opacity|clip|-9999/);
});
