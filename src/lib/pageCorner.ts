// Who may use the reader's attention on a page: the website assistant or the quote card (roadmap WP 3.3), and whether the
// button of the assistant stands over the end of the page (PLAN WP 11 point 4).
//
//   openedChat(path)          the visitor uses the assistant on this page: the quote card stays away from it
//   showQuoteCard(visible)    the quote card stands in the corner: the button of the assistant waits
//   showChatButton(there)     the page has the button of the assistant: the footer keeps room below its last line, so that the
//                             button does not cover the language menu when the page is scrolled to its end
//   usePageCorner()           {chatPath, quoteCard, chatButton}
import { useSyncExternalStore } from 'react';

interface Corner {
  chatPath: string | null;
  quoteCard: boolean;
  chatButton: boolean;
}

let corner: Corner = { chatPath: null, quoteCard: false, chatButton: false };
const listeners = new Set<() => void>();

function set(next: Partial<Corner>): void {
  if ((Object.keys(next) as Array<keyof Corner>).every((k) => corner[k] === next[k])) return;
  corner = { ...corner, ...next };
  for (const listener of listeners) listener();
}

export const openedChat = (path: string): void => set({ chatPath: path });
export const showQuoteCard = (visible: boolean): void => set({ quoteCard: visible });
export const showChatButton = (there: boolean): void => set({ chatButton: there });

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const usePageCorner = (): Corner => useSyncExternalStore(subscribe, () => corner, () => corner);
