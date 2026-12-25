// "Ask a question about this article" below the article body (roadmap WP 3.3).
//
// Rules
//   - Off (no marker in the page, chatPages.ts): renders nothing, asks nothing, loads nothing.
//   - Nothing is loaded before the reader comes near the block (NEAR). The block keeps its place from the first render
//     on (RESERVED), so nothing below it moves when the box arrives.
//   - Suggested questions are not part of the reserved height. Whether they are shown is decided once, when the box and
//     the questions are both there and before that is painted: a reader who already sees the block does not get them.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useTenant } from '@/contexts/TenantContext';
import { isLanguage } from '@/i18n';
import { openedChat } from '@/lib/pageCorner';
import { turnstileSiteKey } from '@/utils/turnstile';
import { chatMarker, chatPlacement } from './chatPages';
import { useChatBox } from './useChatBox';

const NEAR = '800px';
/** At least the height of the box without suggestions in every language (checked at 390 px and on a desktop). */
const RESERVED = 'min-h-[376px] sm:min-h-[332px]';

export default function ChatArticleSlot() {
  const { pathname } = useLocation();
  const { isTenantSubdomain, isCustomDomain } = useTenant();
  const own = !isTenantSubdomain && !isCustomDomain && turnstileSiteKey() !== null;
  if (!own || chatPlacement(pathname, chatMarker()) !== 'article') return null;
  return <Block pathname={pathname} />;
}

function Block({ pathname }: { pathname: string }) {
  const { i18n } = useTranslation();
  const lang = isLanguage(i18n.language) ? i18n.language : 'en';
  const id = useId();
  const box = useRef<HTMLElement>(null);
  const [near, setNear] = useState(false);
  const [stored, setStored] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const chat = useChatBox(near, lang, pathname, 'article');
  const ready = chat.state === 'ready';

  useEffect(() => {
    if (near || !box.current) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const watch = new IntersectionObserver((seen) => { if (seen.some((s) => s.isIntersecting)) setNear(true); }, { rootMargin: NEAR });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [near]);

  useEffect(() => {
    if (!near) return;
    let gone = false;
    // Imported here: with the assistant off its code is not loaded.
    import('./chatApi').then((m) => m.loadSuggestions(pathname)).then((list) => {
      if (!gone) setStored(list);
    }, () => {});
    return () => { gone = true; };
  }, [near, pathname]);

  useLayoutEffect(() => {
    const at = ready && stored.length > 0 ? box.current?.getBoundingClientRect() : undefined;
    if (at && (at.top >= window.innerHeight || at.bottom <= 0)) setSuggestions(stored);
  }, [ready, stored]);

  if (chat.state === 'off') return null;
  return (
    <section ref={box} aria-labelledby={chat.state === 'ready' ? id : undefined} className={`article-chat mh mt-12 rounded-[10px] border border-mh-rule bg-mh-paper p-5 sm:p-8 ${RESERVED}`}>
      {chat.state === 'ready' && (
        <>
          {/* Not a heading: the outline of the page (H1/H2) stays the one of the crawler HTML. */}
          <p id={id} className="mh-h3 m-0 !mb-3">{chat.texts.title_article}</p>
          <chat.Panel texts={chat.texts} lang={lang} page={pathname} suggestions={suggestions} contactText={chat.contactText} onUse={() => openedChat(pathname)} logClass="h-[360px]" />
        </>
      )}
    </section>
  );
}
