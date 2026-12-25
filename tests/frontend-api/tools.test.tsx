// Calculators in React (roadmap WP 7.6 and 10.4): the page (inputs, invalid values, quote link), the 404 page while a tool is
// not live, the hand-over of the values to the quote form and the menu switch.
// Globals: describe/it/expect/vi (tests/frontend-api/vitest.config.mjs).
import { act, createElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { useFormikContext, Formik } from 'formik';
import { render } from './helpers';

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ i18n: { language: 'en' }, t: (_k: string, d?: string) => d ?? _k }),
}));
vi.mock('@/pages/NotFound', () => ({ default: () => createElement('p', { id: 'nf' }, 'not found') }));

import CalculatorPrefill from '@/components/quote-form/CalculatorPrefill';
import type { FormValues } from '@/components/quote-form/types';
import { loadTools, parseTools, resetTools, toolsInMenu } from '@/lib/tools';
import { parseEntered, partFromValues, quoteHint, quoteQuery, toolOfQuery, valuesFromQuery } from '@/lib/toolValues';
import ToolPage from '@/pages/ToolPage';
import { buildSchemas } from '@/components/quote-form/validation';
import { FINISH_VALUES, finishesFor, gradesFor, materialFits, materialsForProcess, PROCESS_VALUES, ROUGHNESS_VALUES, TOLERANCE_VALUES } from '@/components/quote-form/quoteOptions';
import { toolsText } from '../../middleware/tools/i18n';
import { LIST_MATERIALS } from '../../middleware/tools/materialList';
import { LASER_MATERIALS, PRICE_FINISHES, PRICE_PROCESSES } from '../../middleware/tools/rates';
import { TOOLS } from '../../middleware/tools/registry';
import { SHEET_MATERIALS } from '../../middleware/tools/sheetMaterials';
import { TOOL_IDS, toolPath } from '../../middleware/tools/slugs';
import { initialValues, runTool } from '../../middleware/tools/view';

const PRICE = { kind: 'price' as const, finish: null, low_eur_per_kg: 10, high_eur_per_kg: 20, setup_low_eur: 100, setup_high_eur: 200, minimum_order_eur: null };
// made up
const RATES = [
  { material: 'steel', thickness_from_mm: 0, thickness_to_mm: 6, low_eur_per_m2: 100, high_eur_per_m2: 200, minimum_order_eur: null },
  { ...PRICE, process: 'cnc-milling', material: '6082' },
  { ...PRICE, process: 'cnc-milling', material: '1.4301' },
  { ...PRICE, process: null, finish: 'anodizing', material: '*' },
];
const answer = (live: readonly string[], rates: unknown[] = []) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ v: 1, live, rates }))));

beforeEach(() => resetTools());
afterEach(() => document.querySelectorAll('meta[name^="mh-tool"]').forEach((m) => m.remove()));
const pageSays = (live: readonly string[], rates?: unknown[]) => {
  for (const [name, content] of [['mh-tools', live.join(' ')], ...(rates ? [['mh-tool-rates', JSON.stringify(rates)]] : [])]) {
    const m = document.createElement('meta');
    m.name = name;
    m.content = content;
    document.head.append(m);
  }
};
const offline = () => vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));

async function settle() {
  // the language file is a lazy chunk: the first load takes longer than a tick
  for (let i = 0; i < 100 && (i < 8 || document.querySelector('[aria-busy]')); i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
}
async function open(path: string) {
  const mounted = await render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: [path] },
    createElement(Routes, null, createElement(Route, { path: '/:lang/tools/:slug', element: createElement(ToolPage) })))));
  await settle();
  return mounted;
}
const enter = async (id: string, value: string) => act(async () => {
  const el = document.getElementById(id) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const quoteLink = () => document.querySelector<HTMLAnchorElement>('#result a')!.getAttribute('href')!;

describe('the page', () => {
  it('calculates while typing, takes a comma, and the quote button carries the values', async () => {
    answer(['sheet-weight']);
    const page = await open('/de/tools/blechgewicht-berechnen');
    expect(document.querySelector('h1')!.textContent).toBe('Blechgewicht berechnen');
    expect(document.getElementById('result')!.textContent).toContain('7,85 kg');
    await enter('calc-thickness_mm', '2,5');
    expect(document.getElementById('result')!.textContent).toContain('9,813 kg');
    expect(quoteLink()).toBe('/de/angebot?calc=sheet-weight&material=structural-steel-s235-s355&length_mm=1000&width_mm=500&thickness_mm=2.5&quantity_pcs=1');
    await enter('calc-thickness_mm', 'abc');
    expect(document.getElementById('calc-thickness_mm')!.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('result')!.textContent).not.toContain('kg');
    expect(quoteLink()).toBe('/de/angebot');
    page.unmount();
  });

  it('shows the 404 page for a tool that is not live, a wrong address', async () => {
    answer(['thread-chart']);
    for (const path of ['/en/tools/sheet-metal-weight-calculator', '/en/tools/metrische-gewinde-tabelle']) {
      const page = await open(path);
      expect(document.getElementById('nf'), path).not.toBeNull();
      page.unmount();
    }
  });

  it('opens from what the page itself says, without a request (a crawler may not get one)', async () => {
    offline();
    pageSays(['laser-cutting-cost', 'thread-chart'], RATES);
    const page = await open('/en/tools/laser-cutting-cost-estimate');
    expect(document.getElementById('result')!.textContent).toContain('120 to 240 EUR');
    expect(fetch).not.toHaveBeenCalled();
    page.unmount();
  });

  it('after a failed request: a button that asks again, not the 404 page and not noindex; known tools stay', async () => {
    offline();
    pageSays(['laser-cutting-cost', 'thread-chart']);
    expect(await loadTools()).toMatchObject({ live: ['thread-chart'], failed: true });
    const chart = await open('/en/tools/metric-thread-chart');
    expect(document.getElementById('result')).not.toBeNull();
    chart.unmount();
    const page = await open('/en/tools/laser-cutting-cost-estimate');
    expect(document.getElementById('nf')).toBeNull();
    expect(document.querySelector('meta[name="robots"]')).toBeNull();
    answer(['laser-cutting-cost'], RATES);
    await act(async () => { document.querySelector<HTMLButtonElement>('main button')!.click(); });
    await settle();
    expect(document.getElementById('result')!.textContent).toContain('120 to 240 EUR');
    page.unmount();
  });
});

describe('entered values', () => {
  it('one plain number with a point or a comma, nothing else', () => {
    expect([parseEntered('2,5'), parseEntered(' 2.5 '), parseEntered('−3')]).toEqual([2.5, 2.5, -3]);
    for (const bad of ['', '1,000.5', '1e9', '0x10', '2 mm', 'Infinity']) expect(parseEntered(bad), bad).toBeNaN();
  });

  it('every tool survives the way through the address; a bad value is refused', () => {
    for (const id of TOOL_IDS) {
      const values = initialValues(TOOLS[id], RATES);
      expect(valuesFromQuery(TOOLS[id], quoteQuery(TOOLS[id], values, RATES), RATES), id).toEqual(values);
      for (const other of TOOL_IDS) if (other !== id) expect(valuesFromQuery(TOOLS[other], quoteQuery(TOOLS[id], values, RATES), RATES)).toBeNull();
    }
    expect(valuesFromQuery(TOOLS['sheet-weight'], '?calc=sheet-weight&material=gold&length_mm=1&width_mm=1&thickness_mm=1&quantity_pcs=1', [])).toBeNull();
    expect(toolOfQuery('?calc=nope')).toBeNull();
    expect(toolOfQuery('?calc=price-range')).toBe('price-range');
    expect(quoteQuery(TOOLS['sheet-weight'], { ...initialValues(TOOLS['sheet-weight']), length_mm: 0 }, [])).toBe('');
  });

  it('an answer of another shape counts as nothing live', () => {
    for (const bad of [null, {}, { v: 2, live: [], rates: [] }, { v: 1, live: 'x', rates: [] }]) expect(parseTools(bad)).toBeNull();
    expect(parseTools({ v: 1, live: ['thread-chart', 'other'], rates: [] })!.live).toEqual(['thread-chart']);
  });
});

describe('the quote form', () => {
  async function prefill(search: string): Promise<FormValues['parts']> {
    window.history.replaceState(null, '', `/en/quote${search}`);
    let parts: FormValues['parts'] = [];
    const Watch = () => { parts = useFormikContext<FormValues>().values.parts; return null; };
    const mounted = await render(createElement(MemoryRouter, { initialEntries: ['/en/quote'] }, createElement(Routes, null, createElement(Route, {
      path: '/:lang/quote',
      element: createElement(Formik, { initialValues: { parts: [] } as unknown as FormValues, onSubmit: () => {}, children: createElement('div', null, createElement(CalculatorPrefill), createElement(Watch)) }),
    }))));
    await settle();
    mounted.unmount();
    return parts;
  }

  it('gets one part with the values, and the address is clean afterwards', async () => {
    answer(TOOL_IDS, RATES);
    const parts = await prefill(`${quoteQuery(TOOLS['sheet-weight'], { ...initialValues(TOOLS['sheet-weight']), material: 'stainless-steel-304', quantity_pcs: 20 }, [])}&utm_source=x`);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ process: 'sheet-metal', material: 'stainless-steel', materialSubtype: '304', thickness: '2', quantity: 20 });
    expect(parts[0].comments).toContain('From the calculator: Sheet weight');
    expect(parts[0].comments).toContain('Length: 1000 mm');
    expect(window.location.search).toBe('?utm_source=x');
  });

  it('gets a named part, so that the only open points are fields the visitor can see', async () => {
    const schema = buildSchemas((_k, d) => d).parts;
    const open_ = async (parts: unknown) => schema.validate({ parts }, { abortEarly: false }).then(() => [], (e: { inner: Array<{ path: string }> }) => e.inner.map((x) => x.path));
    answer(TOOL_IDS, RATES);
    const full = await prefill(quoteQuery(TOOLS['sheet-weight'], { ...initialValues(TOOLS['sheet-weight']), material: 'stainless-steel-304' }, []));
    expect(full[0].name).toBe('Part 1');
    expect(await open_(full)).toEqual([]);
    for (const id of TOOL_IDS) {
      const fields = await open_(await prefill(quoteQuery(TOOLS[id], initialValues(TOOLS[id], RATES), RATES)));
      expect(fields.filter((f) => !/\.(process|material|materialSubtype|thickness)$/.test(f)), id).toEqual([]);
    }
  });

  it('only gets a material and grade that its lists offer', () => {
    const text = toolsText('en');
    const parts = [
      ...SHEET_MATERIALS.map((m) => partFromValues(TOOLS['sheet-weight'], { ...initialValues(TOOLS['sheet-weight']), material: m.slug }, [], text, 'en')),
      ...LASER_MATERIALS.map((material) => partFromValues(TOOLS['laser-cutting-cost'], { ...initialValues(TOOLS['laser-cutting-cost'], RATES), material }, RATES, text, 'en')),
    ];
    for (const p of parts) {
      expect(materialsForProcess(p.process), p.material).toContain(p.material);
      if (p.materialSubtype) expect(gradesFor(p.material, p.process), p.material).toContain(p.materialSubtype);
    }
    expect(parts.find((p) => p.materialSubtype === 'grade5')).toMatchObject({ process: 'not-sure', material: 'titanium' });
    expect(parts.filter((p) => p.process === 'not-sure')).toHaveLength(3); // titanium twice, POM
  });

  it('one test over all tools: the example computes, and what the form gets is one of its own values', () => {
    const text = toolsText('en');
    for (const id of TOOL_IDS) {
      const def = TOOLS[id];
      const first = initialValues(def, RATES);
      expect(runTool(def, first, RATES, text, 'en')?.length, id).toBeGreaterThan(0);
      // the example, and the example with every other choice
      const all = [first, ...def.inputs.flatMap((i) => (i.kind === 'choice' ? i.options(RATES, first).map((o) => ({ ...first, [i.id]: o })) : []))];
      for (const values of all) {
        const p = partFromValues(def, values, RATES, text, 'en');
        const at = `${id} ${JSON.stringify(values)}`;
        expect(PROCESS_VALUES, at).toContain(p.process);
        if (p.material) expect(materialFits(p.process, p.material, p.materialSubtype), at).toBe(true);
        if (p.materialSubtype) expect(gradesFor(p.material, p.process), at).toContain(p.materialSubtype);
        expect(TOLERANCE_VALUES, at).toContain(p.tolerance);
        expect(ROUGHNESS_VALUES, at).toContain(p.surfaceRoughness);
        if (p.surfaceTreatment !== 'none') expect(finishesFor(p.material), at).toContain(p.surfaceTreatment);
        expect(Number.isInteger(p.quantity) && p.quantity >= 1, at).toBe(true);
        expect(p.comments, at).not.toMatch(/EUR|undefined|NaN/);
      }
    }
  });

  it('the price range hands over everything but the price', () => {
    const def = TOOLS['price-range'];
    const p = partFromValues(def, { ...initialValues(def, RATES), material: '6082', price_finish: 'anodizing', quantity_pcs: 25 }, RATES, toolsText('en'), 'en');
    expect(p).toMatchObject({ process: 'cnc-milling', material: 'aluminum', materialSubtype: '6082', surfaceTreatment: 'anodizing', quantity: 25 });
    expect(p.comments).toContain('Length: 100 mm');
  });

  it('own costs do not travel, not even in the address', () => {
    const def = TOOLS['price-break'];
    expect(quoteQuery(def, { setup_eur: 777, piece_eur: 555, quantity_pcs: 40 }, [])).toBe('?calc=price-break&quantity_pcs=40');
  });

  it('the line below the button says what travels: only the quantity where the visitor enters amounts', async () => {
    const text = toolsText('en');
    for (const id of TOOL_IDS) {
      const only = quoteHint(TOOLS[id], text) === text.ui.quoteHintQuantity;
      expect(only, id).toBe(TOOLS[id].inputs.some((i) => i.kind === 'number' && i.unit === 'EUR'));
      if (only) expect([...new URLSearchParams(quoteQuery(TOOLS[id], initialValues(TOOLS[id], RATES), RATES)).keys()], id).toEqual(['calc', 'quantity_pcs']);
    }
    answer(['price-break', 'sheet-weight']);
    for (const [slug, hint] of [['price-break', text.ui.quoteHintQuantity], ['sheet-weight', text.ui.quoteHint]] as const) {
      const page = await open(toolPath('en', slug));
      expect(document.getElementById('result')!.textContent).toContain(hint);
      page.unmount();
    }
  });

  it('from a material with a density to one without: the size field goes, the weight comes', async () => {
    answer(['price-range'], [RATES[1], { ...PRICE, process: 'cnc-milling', material: '42crmo4' }]);
    const page = await open(toolPath('en', 'price-range'));
    const select = async (value: string) => act(async () => {
      const el = document.getElementById('calc-material') as HTMLSelectElement;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value);
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await select('6082');
    await select('42crmo4');
    expect(document.getElementById('calc-length_mm')).toBeNull();
    expect(document.getElementById('calc-raw_weight_kg')).not.toBeNull();
    expect(document.getElementById('result')!.textContent).toContain('200 to 400 EUR'); // 100 + 10 x 1 x 10, 200 + 10 x 1 x 20
    page.unmount();
  });

  it('the lists of the calculators are those of the form', () => {
    const WORD = { machining: ['cnc-milling', 'turning'], sheet_metal: ['sheet-metal', 'laser-cutting'], moulding: ['injection-molding'], printing_3d: ['3d-printing'] } as const;
    for (const m of LIST_MATERIALS) {
      for (const [word, processes] of Object.entries(WORD)) {
        const fits = processes.some((x) => gradesFor(m.form.material, x).includes(m.form.materialSubtype));
        expect(m.processes.includes(word as keyof typeof WORD), `${m.id} ${word}`).toBe(fits);
      }
    }
    for (const x of PRICE_PROCESSES) expect(PROCESS_VALUES).toContain(x);
    for (const [finish, materials] of Object.entries(PRICE_FINISHES)) {
      expect(FINISH_VALUES).toContain(finish);
      const listed = [...new Set(LIST_MATERIALS.map((m) => m.form.material))].filter((m) => finishesFor(m).includes(finish));
      expect([...materials].sort(), finish).toEqual(listed.sort());
    }
  });

  it('never carries an estimated price', async () => {
    answer(TOOL_IDS, RATES);
    const [part] = await prefill(quoteQuery(TOOLS['laser-cutting-cost'], initialValues(TOOLS['laser-cutting-cost'], RATES), RATES));
    expect(part).toMatchObject({ process: 'laser-cutting', material: 'steel' });
    expect(part.comments).not.toMatch(/EUR|cost range/);
  });

  it('gets nothing from a tool that is not live or a changed address', async () => {
    answer(['thread-chart']);
    expect(await prefill(quoteQuery(TOOLS['sheet-weight'], initialValues(TOOLS['sheet-weight']), []))).toEqual([]);
    expect(await prefill('?calc=thread-chart&thread=M9999')).toEqual([]);
    expect(window.location.search).not.toContain('calc');
  });
});

it('the menu shows the link only when the page says that a tool is live', () => {
  expect(toolsInMenu()).toBe(false);
  document.head.insertAdjacentHTML('beforeend', '<meta name="mh-tools" content="thread-chart" />');
  expect(toolsInMenu()).toBe(true);
  document.querySelector('meta[name="mh-tools"]')!.remove();
});
