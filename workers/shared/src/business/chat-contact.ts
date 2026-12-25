// The consent texts of the contact step of the website assistant (roadmap WP 3.3).
//
//   chatContactText(id, lang)   {version, text}, or null: the step is then not shown and an address is not stored
//
// Rules
//   - A text counts only after the owner has chosen it: setting `contact_text` of the switch "Website assistant". No
//     choice (the state after the migrations) = no contact step anywhere.
//   - A page in a language without a text has no contact step; there is no fallback to English.
//   - A text that somebody may have agreed to is never changed: a new wording is a new id. `version` (id and language)
//     is stored with the address.
//   - Wording and background: docs/roadmap/drafts/privacy-chat.md. Translations come from the owner, not from a model.
import type { Lang } from '../../../../middleware/types';

export const CHAT_CONTACT_TEXTS: Readonly<Record<string, Partial<Record<Lang, string>>>> = {
  chat_contact_v1: {
    en: 'Yes, Microns Hub may use this e-mail address to answer my question. I can withdraw this at any time.',
  },
};

/** Whether `version` is a text of the chosen id (in any of its languages). */
export const isChosenContactText = (id: unknown, version: unknown): boolean =>
  typeof version === 'string' && version.includes('.') && chatContactText(id, version.slice(version.lastIndexOf('.') + 1))?.version === version;

export function chatContactText(id: unknown, lang: string): { version: string; text: string } | null {
  if (typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(CHAT_CONTACT_TEXTS, id)) return null;
  const text = (CHAT_CONTACT_TEXTS[id] as Readonly<Record<string, string | undefined>>)[lang];
  return text ? { version: `${id}.${lang}`, text } : null;
}
