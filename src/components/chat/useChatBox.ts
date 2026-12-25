// Loads the box of the website assistant and asks whether it is on (roadmap WP 3.3).
//
// `start` false: nothing is loaded and nothing is asked. After it: the panel, the texts of the language and the state of
// the switch (GET /api/site-flags, which may be newer than the page). state 'off' also after any failure.
import { useEffect, useState } from 'react';
import { useSiteFlag } from '@/lib/siteFlags';
import { chatPlacement, type ChatPages, type ChatPlacement } from './chatPages';
import type { ChatTexts } from './texts';
import type { ChatPanelProps } from './ChatPanel';

interface Loaded {
  lang: string;
  Panel: React.ComponentType<ChatPanelProps>;
  texts: ChatTexts;
}

export type ChatBox = { state: 'loading' | 'off' } | { state: 'ready'; Panel: Loaded['Panel']; texts: ChatTexts; contactText: unknown };

export function useChatBox(start: boolean, lang: string, pathname: string, placement: ChatPlacement | null): ChatBox {
  const flag = useSiteFlag('agent.chat', start);
  const [loaded, setLoaded] = useState<Loaded | 'failed' | null>(null);
  useEffect(() => {
    if (!start) return;
    let gone = false;
    Promise.all([import('./ChatPanel'), import('./texts').then((m) => m.loadChatTexts(lang))]).then(
      ([panel, texts]) => { if (!gone) setLoaded({ lang, Panel: panel.default, texts }); },
      () => { if (!gone) setLoaded('failed'); },
    );
    return () => { gone = true; };
  }, [start, lang]);

  if (!start) return { state: 'loading' };
  if (loaded === 'failed' || (flag.ready && !flag.on)) return { state: 'off' };
  if (!flag.ready || !loaded) return { state: 'loading' };
  const pages: ChatPages = flag.value.pages === undefined || flag.value.pages === 'all' ? 'all' : flag.value.pages === 'services' ? 'services' : 'articles';
  if (chatPlacement(pathname, pages) !== placement) return { state: 'off' };
  return { state: 'ready', Panel: loaded.Panel, texts: loaded.texts, contactText: flag.value.contact_text };
}
