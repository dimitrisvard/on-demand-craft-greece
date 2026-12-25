// The XML answers to the telephone service (roadmap WP 5.1). Pure.
// https://www.twilio.com/docs/voice/twiml/connect/conversationrelay
//
//   connectCall(...)   hand the call to ConversationRelay, which turns speech into text and back over a WebSocket
//   sayAndHangUp(...)  a fixed sentence, then the end of the call
//   rejectCall()       busy signal; the call is not answered
//
// Speech settings (SPEECH): English, German and Italian use the default voices of ConversationRelay. Greek has no
// default there; it uses a Greek Google voice of Twilio's list for <Say>. Speech recognition: "multi" finds out by itself
// which of several languages is spoken; Greek is not one of them, so a Greek call is recognised as Greek only.
// NOT CONFIRMED by the documentation and to be tried in the test calls: that ConversationRelay accepts this Greek voice,
// which recognition it takes for Greek, and that a call may change between "multi" and Greek.

import type { PhoneLang } from './number';

export const escapeXml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const attributes = (o: Record<string, string | undefined>): string => Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${escapeXml(v as string)}"`).join('');
const response = (body: string): string => `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;

/** Recognition that tells English, German and Italian (and others) apart. */
export const MULTI = 'multi';

export interface Speech {
  /** Language tag of the voice. */
  tts: string;
  /** Language tag of the speech recognition. */
  stt: string;
  ttsProvider?: string;
  voice?: string;
  /** For <Say>. */
  say: { language: string; voice?: string };
}

export const SPEECH: Readonly<Record<PhoneLang, Speech>> = {
  en: { tts: 'en-GB', stt: MULTI, say: { language: 'en-GB' } },
  de: { tts: 'de-DE', stt: MULTI, say: { language: 'de-DE' } },
  it: { tts: 'it-IT', stt: MULTI, say: { language: 'it-IT' } },
  el: { tts: 'el-GR', stt: 'el-GR', ttsProvider: 'Google', voice: 'el-GR-Wavenet-B', say: { language: 'el-GR', voice: 'Google.el-GR-Wavenet-B' } },
};

/** The message that changes the language of a running call. */
export const languageMessage = (lang: PhoneLang): { type: 'language'; ttsLanguage: string; transcriptionLanguage: string } => ({ type: 'language', ttsLanguage: SPEECH[lang].tts, transcriptionLanguage: SPEECH[lang].stt });

export interface ConnectInput {
  lang: PhoneLang;
  /** wss:// address of this call. */
  relayUrl: string;
  /** Called when the session is over, also after a failure. */
  endedUrl: string;
}

/** Every language a call can change to is declared. The first sentence is not in here: the call's object sends it, so it
 *  is in the transcript and the recording question cannot be separated from it. */
export function connectCall(c: ConnectInput): string {
  const s = SPEECH[c.lang];
  const languages = Object.values(SPEECH).map((l) => `<Language${attributes({ code: l.tts, ttsProvider: l.ttsProvider, voice: l.voice })}/>`).join('');
  return response(`<Connect${attributes({ action: c.endedUrl })}><ConversationRelay${attributes({
    url: c.relayUrl, ttsLanguage: s.tts, transcriptionLanguage: s.stt, ttsProvider: s.ttsProvider, voice: s.voice, dtmfDetection: 'true',
  })}>${languages}</ConversationRelay></Connect>`);
}

export const sayAndHangUp = (lang: PhoneLang, text: string): string => response(`<Say${attributes(SPEECH[lang].say)}>${escapeXml(text)}</Say><Hangup/>`);
export const hangUp = (): string => response('<Hangup/>');
export const rejectCall = (): string => response('<Reject reason="busy"/>');
