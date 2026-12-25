// Words of the website assistant box in the 14 languages (roadmap WP 3.3): src/components/chat/texts/<lang>.json.
// Not in src/locales: every visitor downloads those, these only a page with the assistant.
// tests/frontend-api/chat-panel.test.tsx checks that every language has every text.
import type en from './texts/en.json';

export type ChatTexts = Readonly<Record<keyof typeof en, string>>;

const files = import.meta.glob<{ default: ChatTexts }>('./texts/*.json');

/** The texts of a language; an unknown one gets English. */
export async function loadChatTexts(lang: string): Promise<ChatTexts> {
  return (await (files[`./texts/${lang}.json`] ?? files['./texts/en.json'])()).default;
}

/** The text with its number. */
export const fill = (text: string, n: number): string => text.replace('{n}', String(n));
