// The button of the website assistant in the corner of service pages (setting pages: all = every public page without an
// article). Roadmap WP 3.3.
//
// Rules
//   - Off (no marker in the page, chatPages.ts): renders nothing, asks nothing, loads nothing.
//   - It appears after the cookie banner is answered (both stand at the lower edge) and not beside the quote card.
//   - The window is not modal: the page stays usable. Opening moves the focus into the field, Escape or Close gives it
//     back to the button. A closed window keeps the conversation, also on the next page.
//   - Fixed in the corner: nothing on the page moves. Only the footer gets more room below its last line (pageCorner.ts), so
//     that the button never lies on the language menu there.
import { useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { MessageCircle, X } from 'lucide-react';
import { useTenant } from '@/contexts/TenantContext';
import { isLanguage } from '@/i18n';
import { openedChat, showChatButton, usePageCorner } from '@/lib/pageCorner';
import { turnstileSiteKey } from '@/utils/turnstile';
import { chatMarker, chatPlacement } from './chatPages';
import { useChatBox } from './useChatBox';

function cookieChoiceMade(): boolean {
  try { return localStorage.getItem('cookie_consent_choice') !== null; } catch { return false; }
}

export default function ChatLauncherSlot() {
  const { pathname } = useLocation();
  const { isTenantSubdomain, isCustomDomain } = useTenant();
  // Once needed it stays, so that a conversation survives a visit to an article.
  const [used, setUsed] = useState(false);
  const pages = chatMarker();
  const here = pages !== null && !isTenantSubdomain && !isCustomDomain && turnstileSiteKey() !== null && chatPlacement(pathname, pages) === 'launcher';
  useEffect(() => { if (here) setUsed(true); }, [here]);
  return here || used ? <Launcher pathname={pathname} here={here} /> : null;
}

function Launcher({ pathname, here }: { pathname: string; here: boolean }) {
  const { i18n } = useTranslation();
  const lang = isLanguage(i18n.language) ? i18n.language : 'en';
  const id = useId();
  const [ready, setReady] = useState(cookieChoiceMade);
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const { quoteCard } = usePageCorner();
  // The page it stands on decides; elsewhere the box is only kept.
  const [page, setPage] = useState(pathname);
  useEffect(() => { if (here) setPage(pathname); }, [here, pathname]);
  const chat = useChatBox(ready, lang, here ? pathname : page, 'launcher');
  const shown = open && here;
  const there = here && chat.state === 'ready';

  useEffect(() => {
    if (ready) return;
    const timer = window.setInterval(() => { if (cookieChoiceMade()) setReady(true); }, 1000);
    return () => window.clearInterval(timer);
  }, [ready]);
  useEffect(() => { if (shown) openedChat(pathname); }, [shown, pathname]);
  useEffect(() => {
    showChatButton(there);
    return () => showChatButton(false);
  }, [there]);
  useEffect(() => { if (open) field.current?.focus({ preventScroll: true }); }, [open]);

  if (chat.state !== 'ready') return null;
  const close = (): void => {
    setOpen(false);
    // The button is back in the page after this render.
    window.setTimeout(() => button.current?.focus({ preventScroll: true }), 0);
  };
  return (
    <div className="mh">
      {here && !open && !quoteCard && (
        <button
          ref={button} type="button" aria-haspopup="dialog" onClick={() => { setOpened(true); setOpen(true); }}
          className="mh-btn mh-btn-action fixed bottom-4 right-4 z-40 max-w-[calc(100vw-32px)] shadow-[0_10px_30px_-10px_rgba(15,23,42,0.45)] sm:bottom-6 sm:right-6"
        >
          <MessageCircle aria-hidden="true" className="h-5 w-5" />{chat.texts.title}
        </button>
      )}
      {opened && (
        <div
          role="dialog" aria-labelledby={`${id}-title`} hidden={!shown}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}
          className={`${shown ? 'flex' : 'hidden'} fixed bottom-4 right-4 z-40 max-h-[calc(100dvh-32px)] w-[420px] max-w-[calc(100vw-32px)] flex-col rounded-[14px] border border-mh-rule bg-mh-paper shadow-[0_18px_40px_-12px_rgba(15,23,42,0.28)] sm:bottom-6 sm:right-6`}
        >
          <div className="flex items-center justify-between gap-3 border-b border-mh-rule py-2 pl-5 pr-2">
            <p id={`${id}-title`} className="m-0 text-[18px] font-extrabold text-mh-graphite">{chat.texts.title}</p>
            <button type="button" onClick={close} aria-label={chat.texts.close} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-mh-muted transition-colors hover:bg-white hover:text-mh-graphite">
              <X aria-hidden="true" className="h-5 w-5" />
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto p-5">
            <chat.Panel texts={chat.texts} lang={lang} page={page} suggestions={[]} contactText={chat.contactText} onUse={() => openedChat(pathname)} fieldRef={field} logClass="h-[min(320px,45dvh)]" />
          </div>
        </div>
      )}
    </div>
  );
}
