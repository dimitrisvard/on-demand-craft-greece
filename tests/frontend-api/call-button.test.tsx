// The call button (roadmap WP 5.2): src/lib/callOffer.ts, src/lib/browserCall.ts, src/components/call/. The telephone
// service's SDK, the microphone and the check against robots are fakes; no call is placed.
import { MemoryRouter } from 'react-router-dom';
import { CallOptions } from '@/components/call/CallOptions';
import { HeaderCall } from '@/components/call/HeaderCall';
import { hangUp, resetCall } from '@/lib/browserCall';
import { parseCallOffer } from '@/lib/callOffer';
import { act, flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

const sdk = vi.hoisted(() => ({ devices: [] as Array<{ token: string; options: Record<string, unknown>; connected: unknown[]; destroyed: number; emit: (e: string) => void; call: (e: string) => void }>, fail: false }));
vi.mock('@twilio/voice-sdk', () => {
  const emitter = () => {
    const on: Record<string, Array<() => void>> = {};
    return { on: (e: string, f: () => void) => { (on[e] ??= []).push(f); }, emit: (e: string) => on[e]?.forEach((f) => f()) };
  };
  class Device {
    private own = emitter();
    private line = emitter();
    private entry;
    on = this.own.on;
    constructor(token: string, options: Record<string, unknown>) {
      this.entry = { token, options, connected: [] as unknown[], destroyed: 0, emit: this.own.emit, call: this.line.emit };
      sdk.devices.push(this.entry);
    }
    async connect(o: unknown) {
      if (sdk.fail) throw new Error('no');
      this.entry.connected.push(o);
      return { on: this.line.on };
    }
    destroy() { this.entry.destroyed++; this.line.emit('disconnect'); }
  }
  return { Device };
});
// The language of the page; the texts stay English here.
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'de' }) }));
const check = vi.hoisted(() => ({ token: 'proof' as string | null, attached: 0, destroyed: 0 }));
vi.mock('@/utils/turnstile', () => ({
  TURNSTILE_HEADER: 'X-Turnstile-Token',
  turnstileSiteKey: () => 'site-key',
  TurnstileController: class {
    attach() { check.attached++; }
    async getToken() { return check.token; }
    destroy() { check.destroyed++; }
  },
}));

const OFFER = { number: '+441632960011', display: '+44 1632 960011', answers: 'person' as const, browser: true }; // made up
const mounted: Mounted[] = [];
const ui = async (node: JSX.Element) => {
  const m = await render(<MemoryRouter initialEntries={['/de/contact']}>{node}</MemoryRouter>);
  mounted.push(m);
  return m;
};
const track = { stop: vi.fn() };
let ask: ReturnType<typeof vi.fn>;
const button = (text: string): HTMLButtonElement | undefined => [...document.querySelectorAll('button')].find((b) => b.textContent === text && !b.closest('[data-testid="call-bar"]'));
const click = async (b: HTMLElement | undefined) => { await act(async () => { b!.click(); }); for (let i = 0; i < 5; i++) await flush(); };
const status = () => document.querySelector('[data-testid="call-state"]')?.textContent;

// The first import of a chunk takes longer than a few ticks.
beforeAll(async () => { await import('@/lib/browserCallDevice'); });
beforeEach(() => {
  resetCall();
  Object.assign(sdk, { devices: [], fail: false });
  Object.assign(check, { token: 'proof', attached: 0, destroyed: 0 });
  track.stop.mockReset();
  ask = vi.fn(async () => ({ getTracks: () => [track] }));
  vi.stubGlobal('RTCPeerConnection', function RTCPeerConnection() {});
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: ask } });
});
afterEach(() => {
  act(() => resetCall());
  for (const m of mounted.splice(0)) m.unmount();
  delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
});

describe('the offer in the page', () => {
  it('is read as it is, and anything else is no offer', () => {
    expect(parseCallOffer(JSON.stringify(OFFER))).toEqual(OFFER);
    for (const bad of [null, '', '{', 'null', '[]', JSON.stringify({ ...OFFER, number: 'javascript:1' }), JSON.stringify({ ...OFFER, answers: 'x' })]) expect(parseCallOffer(bad)).toBeNull();
  });
});

describe('what a visitor sees', () => {
  it('who answers stands before the number and before the call; nothing is asked or requested', async () => {
    const { calls } = stubFetch(() => jsonResponse(500, {}));
    const m = await ui(<CallOptions offer={OFFER} />);
    const text = m.container.textContent ?? '';
    expect(text.indexOf('A person from our team answers.')).toBeLessThan(text.indexOf(OFFER.display));
    expect(text.indexOf('Our AI assistant answers, not a person.')).toBeLessThan(text.indexOf('Agree and call'));
    expect(text.indexOf('Twilio')).toBeLessThan(text.indexOf('Agree and call'));
    expect(m.container.querySelector('a')?.getAttribute('href')).toBe('tel:+441632960011');
    expect([calls.length, ask.mock.calls.length, sdk.devices.length, check.attached]).toEqual([0, 0, 0, 0]);
  });

  it('only the number when no browser call is offered or the browser cannot hold one', async () => {
    const m = await ui(<CallOptions offer={{ ...OFFER, answers: 'assistant', browser: false }} />);
    expect(m.container.textContent).toContain('Our AI assistant answers, not a person.');
    expect(m.container.querySelector('button')).toBeNull();
    vi.stubGlobal('RTCPeerConnection', undefined);
    expect((await ui(<CallOptions offer={OFFER} />)).container.querySelector('button')).toBeNull();
  });

  it('the header opens a panel; Escape closes it and gives the focus back', async () => {
    const m = await ui(<HeaderCall offer={OFFER} />);
    const b = button('Call us now')!;
    expect(b.getAttribute('aria-expanded')).toBe('false');
    expect(m.container.querySelector('a')).toBeNull();
    await click(b);
    const link = m.container.querySelector('a')!;
    link.focus();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect([m.container.querySelector('a'), document.activeElement]).toEqual([null, b]);
  });
});

describe('a call from the browser', () => {
  it('microphone, check, token, call to the assistant with the page language only; hanging up ends everything', async () => {
    const { calls } = stubFetch(() => jsonResponse(200, { token: 'the-token' }));
    await ui(<CallOptions offer={OFFER} />);
    await click(button('Agree and call'));
    expect(ask).toHaveBeenCalledExactlyOnceWith({ audio: true });
    expect(calls.map((c) => [c.method, c.url, c.headers.get('X-Turnstile-Token'), c.body])).toEqual([['POST', '/api/call', 'proof', null]]);
    const [device] = sdk.devices;
    expect([device.token, device.connected]).toEqual(['the-token', [{ params: { lang: 'de' } }]]);
    const given = await (device.options.getUserMedia as () => Promise<{ getTracks: () => unknown[] }>)();
    expect(given.getTracks()).toEqual([track]);
    expect(status()).toBe('Connecting…');
    await act(async () => device.call('accept'));
    expect(status()).toBe('You are connected. Please speak.');
    expect(document.activeElement).toBe(button('Hang up'));
    await click(button('Hang up'));
    expect([status(), device.destroyed, track.stop.mock.calls.length, check.destroyed]).toEqual(['The call has ended.', 1, 1, 1]);
    expect(document.activeElement).toBe(button('Agree and call'));
  });

  it.each([['NotAllowedError', 'The microphone is blocked. Please call the number instead.'], ['NotFoundError', 'No microphone was found. Please call the number instead.']])('%s: the number instead, and nothing was requested', async (name, text) => {
    const { calls } = stubFetch(() => jsonResponse(200, { token: 't' }));
    ask.mockRejectedValue(Object.assign(new Error(name), { name }));
    await ui(<CallOptions offer={OFFER} />);
    await click(button('Agree and call'));
    expect([status(), calls.length, check.attached, sdk.devices.length]).toEqual([text, 0, 0, 0]);
  });

  it.each([[409, 'busy', 'You are already in a call.'], [429, 'visitor_limit', 'You have used up today’s calls from the browser. Please call the number instead.'], [503, 'unavailable', 'The call could not be connected. Please call the number instead.'], [404, '', 'The call could not be connected. Please call the number instead.']])('%s %s', async (code, error, text) => {
    stubFetch(() => jsonResponse(code, { error }));
    await ui(<CallOptions offer={OFFER} />);
    await click(button('Agree and call'));
    expect([status(), sdk.devices.length, track.stop.mock.calls.length]).toEqual([text, 0, 1]);
  });

  it('a failed check, a failed connection and a call that is turned away', async () => {
    stubFetch(() => jsonResponse(200, { token: 't' }));
    await ui(<CallOptions offer={OFFER} />);
    const failed = 'The call could not be connected. Please call the number instead.';
    check.token = null;
    await click(button('Agree and call'));
    expect([status(), sdk.devices.length]).toEqual([failed, 0]);
    check.token = 'proof';
    sdk.fail = true;
    await click(button('Agree and call'));
    expect([status(), sdk.devices[0].destroyed]).toEqual([failed, 1]);
    sdk.fail = false;
    await click(button('Agree and call'));
    await act(async () => sdk.devices[1].call('disconnect'));
    expect([status(), sdk.devices[1].destroyed, track.stop.mock.calls.length]).toEqual([failed, 1, 3]);
  });

  it('the assistant hangs up: the call has ended, not failed', async () => {
    stubFetch(() => jsonResponse(200, { token: 't' }));
    await ui(<CallOptions offer={OFFER} />);
    await click(button('Agree and call'));
    await act(async () => { sdk.devices[0].call('accept'); sdk.devices[0].call('disconnect'); });
    expect(status()).toBe('The call has ended.');
  });

  it('an error of a running call does not end it: the SDK reconnects or raises disconnect', async () => {
    stubFetch(() => jsonResponse(200, { token: 't' }));
    await ui(<CallOptions offer={OFFER} />);
    await click(button('Agree and call'));
    const [device] = sdk.devices;
    await act(async () => { device.call('accept'); device.emit('error'); device.call('error'); });
    expect([status(), device.destroyed, track.stop.mock.calls.length]).toEqual(['You are connected. Please speak.', 0, 0]);
    await act(async () => device.call('disconnect'));
    expect([status(), device.destroyed, track.stop.mock.calls.length]).toEqual(['The call has ended.', 1, 1]);
  });

  it.each(['device', 'call'])('an error of the %s before the call is accepted ends it', async (from) => {
    stubFetch(() => jsonResponse(200, { token: 't' }));
    await ui(<CallOptions offer={OFFER} />);
    await click(button('Agree and call'));
    const [device] = sdk.devices;
    await act(async () => (from === 'device' ? device.emit : device.call)('error'));
    expect([status(), device.destroyed, track.stop.mock.calls.length]).toEqual(['The call could not be connected. Please call the number instead.', 1, 1]);
  });

  it('hanging up while it still connects: no device, microphone off', async () => {
    let answer: (r: Response) => void = () => {};
    stubFetch(() => new Promise((r) => { answer = r; }));
    await ui(<CallOptions offer={OFFER} />);
    await click(button('Agree and call'));
    await click(button('Hang up'));
    await act(async () => { answer(jsonResponse(200, { token: 't' })); });
    await flush();
    expect([status(), sdk.devices.length, track.stop.mock.calls.length]).toEqual(['The call has ended.', 0, 1]);
  });

  it('one call at a time, shown in both places, and in sight when the panel is closed', async () => {
    const { calls } = stubFetch(() => jsonResponse(200, { token: 't' }));
    await ui(<><HeaderCall offer={OFFER} /><CallOptions offer={OFFER} /></>);
    await click(button('Agree and call'));
    await act(async () => sdk.devices[0].call('accept'));
    expect(document.querySelector('[data-testid="call-bar"]')?.textContent).toBe('You are connected. Please speak.Hang up');
    expect([...document.querySelectorAll('[role="status"]')].map((e) => e.textContent)).toEqual(['You are connected. Please speak.']);
    expect([button('Agree and call'), calls.length]).toEqual([undefined, 1]);
    await act(async () => hangUp());
    expect(document.querySelector('[data-testid="call-bar"]')).toBeNull();
  });

  it('the call ends when the header goes away', async () => {
    stubFetch(() => jsonResponse(200, { token: 't' }));
    const m = await ui(<HeaderCall offer={OFFER} />);
    await click(button('Call us now'));
    await click(button('Agree and call'));
    expect(sdk.devices[0].destroyed).toBe(0);
    await m.unmount();
    expect([sdk.devices[0].destroyed, track.stop.mock.calls.length]).toEqual([1, 1]);
  });
});
