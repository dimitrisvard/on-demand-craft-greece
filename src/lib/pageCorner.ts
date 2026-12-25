// Who may use the reader's attention on a page: the website assistant or the quote card (roadmap WP 3.3).
//
//   openedChat(path)          the visitor uses the assistant on this page: the quote card stays away from it
//   showQuoteCard(visible)    the quote card stands in the corner: the button of the assistant waits
//   usePageCorner()           {chatPath, quoteCard}
import { useSyncExternalStore } from 'react';

interface Corner {
  chatPath: string | null;
  quoteCard: boolean;
}

let corner: Corner = { chatPath: null, quoteCard: false };
const listeners = new Set<() => void>();

function set(next: Partial<Corner>): void {
  if ((Object.keys(next) as Array<keyof Corner>).every((k) => corner[k] === next[k])) return;
  corner = { ...corner, ...next };
  for (const listener of listeners) listener();
}

export const openedChat = (path: string): void => set({ chatPath: path });
export const showQuoteCard = (visible: boolean): void => set({ quoteCard: visible });

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const usePageCorner = (): Corner => useSyncExternalStore(subscribe, () => corner, () => corner);
