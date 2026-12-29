// The flat pattern in the dashboard (QA report of 28 December 2026, P1-1): the dialog, what it lets a person download, the
// shop drawing PDF and the reading of the file. The STEP files are the test parts of the engine, read by the same
// OpenCascade as in the browser; the engine is the real one. The worker that reads the file is a fake: jsdom has none.
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { act, captureAnchorClicks, flush, render, stubFetch, stubObjectUrls, type Mounted } from './helpers';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
const store = vi.hoisted(() => ({ view: vi.fn(async (path: string): Promise<string | null> => `/files/${path}`) }));
vi.mock('@/utils/awsS3Storage', () => ({ getSignedUrl: store.view, getFileLinks: async (path: string) => ({ viewUrl: `/files/${path}`, storageUrl: `https://store.test/${path}?sig` }) }));
const reader = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('@/lib/occt', () => ({ readStep: reader.read }));

import { FlatPatternDialog } from '@/components/sheetmetal/TechnicalDrawingViewer';
import { dxfForNesting, downloadManufacturingPdf, extractFlatPattern, unfoldOptions, type PartInfo } from '@/utils/serverManufacturingPdf';
import { readStep } from '../../workers/shared/test/unfold/step';

/** Address of a test part; jsdom's own URL class is not one that node reads files from. */
const partFile = (name: string): URL =>
  pathToFileURL(name === 'qa_bracket' ? 'sheet-metal-service/tests/fixtures/unfold/qa_bracket.step' : `workers/shared/test/fixtures/unfold/${name}.step`);

let mounted: Mounted | null = null;
let urls: ReturnType<typeof stubObjectUrls>;
let downloads: ReturnType<typeof captureAnchorClicks>;
let calls: ReturnType<typeof stubFetch>['calls'];
beforeEach(() => {
  reader.read.mockReset().mockImplementation(async (bytes: ArrayBuffer) => readStep(partFile(new TextDecoder().decode(bytes))));
  store.view.mockReset().mockImplementation(async (path: string) => `/files/${path}`);
  invoke.mockReset().mockResolvedValue({ data: { pdf_base64: btoa('%PDF'), file_name: 'drawing.pdf' }, error: null });
  // The "file" is the name of the test part: the fake reader finds the real one by it.
  calls = stubFetch((call) => new Response(new TextEncoder().encode(call.url.replace(/^.*\/|\.step$/g, '')))).calls;
  urls = stubObjectUrls();
  downloads = captureAnchorClicks();
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  urls.restore();
  document.body.innerHTML = '';
});

const stored = (name: string) => ({ file_name: `${name}.step`, file_path: `r/${name}.step` });
async function open(name: string, part: Partial<PartInfo> = {}, ready: () => boolean = () => document.querySelector('[role="status"]') === null) {
  mounted = await render(createElement(FlatPatternDialog, { file: stored(name), part: { name, material: 'S235JR', thickness: '3', ...part }, onClose: () => undefined }));
  await until(ready);
  return document.querySelector('[role="dialog"]') as HTMLElement;
}
async function until(ready: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ready(); i++) await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  expect(ready()).toBe(true);
}
const button = (text: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === text);
const alerts = () => Array.from(document.querySelectorAll('[role="alert"]')).map((a) => a.textContent);
const facts = () => Object.fromEntries(Array.from(document.querySelectorAll('dl > div')).map((d) => [d.querySelector('dt')!.textContent, d.querySelector('dd')!.textContent]));
async function type(field: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const lastText = async (): Promise<string> => (urls.create.mock.calls.at(-1) as unknown as [Blob])[0].text();

describe('the dialog', () => {
  it('shows the blank of the QA bracket, its bend and its DXF, and asks no server to unfold', async () => {
    const dialog = await open('qa_bracket');
    // 150 mm of flats and pi/2 x (1 + K x 3) for the bend; K of steel is 0.44
    expect(facts()).toEqual({ Blank: '153.64 x 60 mm', Thickness: '3 mm', 'Cut-outs': '3', Bends: '1', Area: expect.stringMatching(/^\d+(\.\d)? cm²$/) });
    expect(Array.from(dialog.querySelectorAll('tbody td')).map((c) => c.textContent)).toEqual(['1', 'Up', '90°', '1 mm', '60 mm', '3.64 mm', '4.36 mm']);
    expect(alerts()).toEqual([]);
    expect(dialog.textContent).not.toContain('Preview');
    expect(dialog.querySelector('figure svg')).not.toBeNull();
    await act(async () => button('Download DXF')!.click());
    expect(downloads.map((d) => d.download)).toEqual(['qa_bracket_flat.dxf']);
    expect(await lastText()).toMatch(/SECTION[\s\S]*LWPOLYLINE[\s\S]*EOF/);
    // the file came from this site, and nothing else was asked
    expect(calls.map((c) => c.url)).toEqual(['/files/r/qa_bracket.step']);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('the table and the picture round a radius the same way: 0.965 is 0.97 in both', async () => {
    // the QA bracket (inside radius 1 mm) a little smaller
    reader.read.mockImplementation(async () => (await readStep(partFile('qa_bracket'))).map((m) => ({ ...m, positions: m.positions.map((x) => x * 0.965) })));
    const dialog = await open('qa_bracket', { thickness: '' });
    expect(dialog.querySelectorAll('tbody td')[3].textContent).toBe('0.97 mm');
    expect(dialog.querySelector('figure svg text.bend')!.textContent).toBe('1: up 90° R0.97');
  });

  it('a new K-factor changes the blank at once, without reading the file again; a wrong one stops the downloads', async () => {
    const dialog = await open('qa_bracket');
    const field = dialog.querySelector('input[type="number"]') as HTMLInputElement;
    expect([field.value, dialog.textContent!.includes('0.44 is the value for S235JR.')]).toEqual(['0.44', true]);
    await type(field, '0.4');
    expect(button('Download DXF')!.disabled).toBe(true); // the picture still belongs to the old number
    await until(() => !button('Download DXF')!.disabled);
    expect(facts().Blank).toBe('153.46 x 60 mm');
    expect(reader.read).toHaveBeenCalledTimes(1);
    for (const wrong of ['0', '0.9', '-1']) {
      await type(field, wrong);
      expect([field.getAttribute('aria-invalid'), button('Download DXF')!.disabled, button('Download PDF')!.disabled], wrong).toEqual(['true', true, true]);
      expect(document.getElementById(field.getAttribute('aria-describedby')!)!.textContent).toBe('Enter a number above 0 and up to 0.5.');
    }
    await act(async () => button('Back to 0.44')!.click());
    await until(() => !button('Download DXF')!.disabled);
    expect([facts().Blank, field.value]).toEqual(['153.64 x 60 mm', '0.44']);
  });

  it('says it when the model has another thickness than the customer entered', async () => {
    await open('qa_bracket', { thickness: '2,5 mm' });
    expect(alerts()).toEqual(['Check the thickness: 3 mm in the model, 2.5 mm entered.The flat pattern uses the model. Ask the customer which one is right before you cut.']);
    expect(document.body.textContent).not.toContain('Check before you cut'); // said once
    expect(button('Download DXF')).toBeDefined();
  });

  it('what a person has to check stands above the buttons, not below the table', async () => {
    await open('qa_bracket', { material: 'Titanium Grade 2' });
    expect(alerts()).toEqual(['Check before you cutThere is no K-factor for this material. The pattern uses 0.44, the value for steel.']);
    const notice = document.querySelector('[role="alert"]')!;
    expect(notice.compareDocumentPosition(button('Download DXF')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('a part without a flat pattern: one sentence why, no picture, nothing to download', async () => {
    const dialog = await open('tube_closed', { thickness: '2' });
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toMatch(/^There is no flat pattern of this part\.The sheet is closed all round/);
    expect([dialog.querySelector('svg.flat, figure'), button('Download DXF'), button('Download PDF')]).toEqual([null, undefined, undefined]);
  });

  it('a pattern that failed its check: marked as a preview, no DXF, and the PDF is a preview too', async () => {
    const dialog = await open('pattern_overlaps', { thickness: '1.5' });
    expect(dialog.querySelector('figcaption')!.textContent).toBe('Preview only, not for production');
    expect(alerts()[0]).toMatch(/^Preview only, not for production.+There is no DXF of this part\./);
    expect(button('Download DXF')).toBeUndefined();
    await act(async () => button('Download preview PDF')!.click());
    await until(() => downloads.length === 1);
    expect(invoke.mock.calls[0][1].body.flat_pattern.check).toMatchObject({ ok: false });
  });

  it('several bodies: the person chooses, and gets that one', async () => {
    const dialog = await open('two_solids', { thickness: '' });
    const choice = dialog.querySelector('select') as HTMLSelectElement;
    // The names tell nothing here, the sizes do.
    expect(Array.from(choice.options).map((o) => o.textContent)).toEqual([expect.stringMatching(/^1\. .+, [\d.]+ x [\d.]+ x [\d.]+ mm$/), expect.stringMatching(/^2\. .+, [\d.]+ x [\d.]+ x [\d.]+ mm$/)]);
    const first = facts().Blank;
    expect(first).toBe('144.52 x 60 mm');
    await act(async () => { choice.value = '1'; choice.dispatchEvent(new Event('change', { bubbles: true })); });
    await until(() => facts().Blank !== first && !button('Download DXF')!.disabled);
    await act(async () => button('Download DXF')!.click());
    expect(downloads[0].download).toBe('two_solids_body2_flat.dxf');
    expect(await lastText()).toContain('two_solids, body 2');
  });

  it('a file that cannot be found or read says so', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    store.view.mockResolvedValueOnce(null);
    await open('qa_bracket', {}, () => alerts().length > 0);
    expect(alerts()).toEqual(['There is no flat pattern.The file could not be found in the file store. Reload the page and try again.']);
    await mounted!.unmount();
    reader.read.mockRejectedValueOnce(new Error('no geometry'));
    await open('qa_bracket', {}, () => alerts().length > 0);
    expect(alerts()[0]).toContain('This STEP file could not be read.');
    await mounted!.unmount();
    stubFetch(() => new Response('no', { status: 404 }));
    await open('qa_bracket', {}, () => alerts().length > 0);
    expect(alerts()[0]).toContain('The file could not be downloaded.');
  });

  it('closing it ends the reading', async () => {
    let signal: AbortSignal | undefined;
    reader.read.mockImplementationOnce((_b: ArrayBuffer, _q: unknown, s: AbortSignal) => { signal = s; return new Promise(() => undefined); });
    await open('qa_bracket', {}, () => signal !== undefined);
    expect([document.querySelector('[role="status"]')!.textContent, signal!.aborted]).toEqual(['Reading the file.', false]);
    await mounted!.unmount();
    mounted = null;
    expect(signal!.aborted).toBe(true);
  });

  it('puts the focus back on the button that opened it', async () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    await open('tube_closed', { thickness: '2' });
    expect(document.activeElement).not.toBe(opener);
    await mounted!.unmount();
    mounted = null;
    await flush();
    expect(document.activeElement).toBe(opener);
  });

  it('can become narrower than its table (browser test, O8): the one column of the grid may shrink, the table scrolls in its box', async () => {
    const dialog = await open('u_channel', { thickness: '2' });
    expect(dialog.className).toContain('grid-cols-[minmax(0,1fr)]');
    const box = dialog.querySelector('table')!.parentElement!;
    expect([box.tabIndex, box.getAttribute('role'), box.className.includes('overflow-x-auto'), document.getElementById(box.getAttribute('aria-labelledby')!)!.textContent]).toEqual([0, 'region', true, 'Bends']);
  });
});

describe('the shop drawing PDF', () => {
  const part = { name: 'qa_bracket', material: 'S235JR', thickness: '3' };

  it('sends the pattern the person sees, small enough for the server', async () => {
    const shown = await extractFlatPattern(stored('qa_bracket'), part);
    await downloadManufacturingPdf(stored('qa_bracket'), part, shown);
    const [name, { body }] = invoke.mock.calls[0];
    expect([name, body.file_url, body.file_name, body.part_info]).toEqual(['generate-manufacturing-pdf', 'https://store.test/r/qa_bracket.step?sig', 'qa_bracket.step', part]);
    expect(body.flat_pattern).toMatchObject({ ok: true, width: 153.644248, height: 60, check: { ok: true } });
    expect(body.folded_box).toHaveLength(3);
    expect(JSON.stringify(body).length).toBeLessThan(10_000);
    expect(downloads.map((d) => d.download)).toEqual(['drawing.pdf']);
  });

  it('from the part card: unfolds first, sends a refusal with its reason, and asks without a pattern when the file cannot be read here', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await downloadManufacturingPdf(stored('tube_closed'), { ...part, name: 'tube_closed' });
    expect(invoke.mock.calls[0][1].body.flat_pattern).toMatchObject({ ok: false, reason: 'closed_ring' });
    reader.read.mockRejectedValueOnce(new Error('no geometry'));
    await downloadManufacturingPdf(stored('qa_bracket'), part);
    expect(invoke.mock.calls[1][1].body).not.toHaveProperty('flat_pattern');
    // a milled part is not unfolded at all
    await downloadManufacturingPdf(stored('qa_bracket'), { ...part, process: 'CNC Milling' });
    expect(invoke.mock.calls[2][1].body).not.toHaveProperty('flat_pattern');
    expect(reader.read).toHaveBeenCalledTimes(2);
  });

  it('passes on why the server refused', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { context: new Response('{"error":"Invalid flat_pattern"}', { status: 400 }) } });
    await expect(downloadManufacturingPdf(stored('qa_bracket'), part)).rejects.toThrow('Invalid flat_pattern');
    invoke.mockResolvedValueOnce({ data: null, error: new Error('x') });
    await expect(downloadManufacturingPdf(stored('qa_bracket'), part)).rejects.toThrow(/did not answer/);
  });
});

describe('what the other parts of the page use', () => {
  it('reads the thickness as people write it', () => {
    expect(['2', '2,5 mm', '1.5 mm', '', 'thin'].map((thickness) => unfoldOptions({ name: 'x', thickness }).expectedThickness)).toEqual([2, 2.5, 1.5, undefined, undefined]);
  });

  it('the nesting gets the cuts without the marks: it takes every closed contour inside for a hole', async () => {
    const { result, dxf } = await extractFlatPattern(stored('plate_countersunk'), { name: 'p' });
    if (result.ok === false) throw new Error(result.message);
    expect(dxf).toContain('MARK');
    const nest = dxfForNesting(result)!;
    expect(nest.match(/\bCIRCLE\r?\n/g)).toHaveLength(result.contours.length - 1);
    const failed = (await extractFlatPattern(stored('pattern_overlaps'), { name: 'p' })).result;
    expect(failed.ok && dxfForNesting(failed)).toBeNull();
  });
});

describe('the workers', () => {
  it('a file somebody waits for is not behind the pictures of the page, and leaves when nobody waits any more', async () => {
    const { readStep: read } = await vi.importActual<typeof import('@/lib/occt')>('@/lib/occt');
    const made: Array<{ posted: number; stopped: boolean; onmessage: ((e: unknown) => void) | null; id: number }> = [];
    vi.stubGlobal('Worker', class {
      posted = 0; stopped = false; id = 0;
      onmessage: ((e: unknown) => void) | null = null;
      constructor() { made.push(this); }
      postMessage(m: { id: number }) { this.posted++; this.id = m.id; }
      terminate() { this.stopped = true; }
    });
    const bytes = new Uint8Array(1);
    const answer = (w: (typeof made)[number], name: string) => w.onmessage!({ data: { id: w.id, meshes: [{ name }] } });
    const picture = read(bytes), next = read(bytes);
    const stop = new AbortController();
    const waited = read(bytes, undefined, stop.signal);
    expect(made.map((w) => w.posted)).toEqual([1, 1]); // the second picture waits, the dialog does not
    stop.abort(new Error('closed'));
    await expect(waited).rejects.toThrow('closed');
    expect(made.map((w) => w.stopped)).toEqual([false, true]);
    answer(made[0], 'one');
    expect((await picture)[0].name).toBe('one');
    answer(made[0], 'two');
    expect((await next)[0].name).toBe('two');
  });

  it('the unfolding runs in a worker; the page does it itself when that worker does not arrive', async () => {
    for (const arrives of [true, false]) {
      vi.resetModules();
      const jobs: unknown[] = [];
      vi.stubGlobal('Worker', class {
        onmessage: ((e: unknown) => void) | null = null;
        onerror: (() => void) | null = null;
        constructor() { setTimeout(() => (arrives ? this.onmessage!({ data: { id: 0 } }) : this.onerror!()), 1); }
        postMessage(m: { id: number }) { jobs.push(m); setTimeout(() => this.onmessage!({ data: { id: m.id, drawing: { from: 'the worker' } } }), 1); }
        terminate() {}
      });
      const { drawFlatPattern } = await import('@/lib/flatPattern');
      const drawing = await drawFlatPattern(await readStep(partFile('l_090')), {});
      if (arrives) expect([drawing, jobs.length]).toEqual([{ from: 'the worker' }, 1]);
      else expect([drawing.result.ok, jobs.length]).toEqual([true, 0]);
    }
  });

  it('nothing in the dashboard asks the old service for a flat pattern', () => {
    for (const f of ['src/utils/serverManufacturingPdf.ts', 'src/pages/RfqDetails.tsx', 'src/pages/OrderDetailsPage.tsx', 'src/components/sheetmetal/TechnicalDrawingViewer.tsx']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/extract-flat-pattern|dxf_base64/);
    }
  });
});
