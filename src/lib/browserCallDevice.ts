// The connection of one call through Twilio's Voice JavaScript SDK (roadmap WP 5.2). Loaded by browserCall.ts with the
// first call only, as a chunk of our own bundle: the SDK is Apache-2.0 (public/licenses/twilio-voice-sdk.txt) and has no
// public script address since version 2. https://www.twilio.com/docs/voice/sdks/javascript/twiliodevice (25 December 2026)
//
//   - The only thing sent with the call is the page language; the server checks it. There is no parameter for a number.
//   - The device never registers, so nobody can call this browser.
//   - Errors end the call only before it is accepted. Afterwards the SDK reports them also for a lost connection that it
//     restores itself (Wi-Fi to mobile data); when it cannot, it raises 'disconnect' (read in the code of 2.19.2).
//   - From here on the browser talks to Twilio: signalling and voice, its sounds, and quality data of the call.
import { Device } from '@twilio/voice-sdk';
import type { Line, LineEvents } from './browserCall';

export async function connect(token: string, lang: string, stream: MediaStream, on: LineEvents): Promise<Line> {
  const device = new Device(token, { logLevel: 'silent', closeProtection: false, getUserMedia: async () => stream });
  // destroy() ends the call as well and raises its events again: only the first end counts.
  let done = false;
  const over = (failed: boolean): void => {
    if (done) return;
    done = true;
    on.over(failed);
  };
  const end = (): void => {
    done = true;
    device.destroy();
  };
  let live = false;
  const failed = (): void => { if (!live) over(true); };
  device.on('error', failed);
  try {
    const call = await device.connect({ params: { lang } });
    call.on('accept', () => { live = true; on.live(); });
    call.on('disconnect', () => over(!live));
    call.on('cancel', () => over(true));
    call.on('reject', () => over(true));
    call.on('error', failed);
  } catch (error) {
    end();
    throw error;
  }
  return { end };
}
