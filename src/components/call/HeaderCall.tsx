// The call button in the dark bar of the public header (roadmap WP 5.2), in the place and height of the telephone link. It
// opens a panel instead of calling at once, because a visitor reads who answers before he calls (CallOptions.tsx).
//
// Rules
//   - The panel lies over the page: opening it moves nothing.
//   - Escape, a click outside and another page close it. A call from the browser goes on; CallBar shows it with "Hang up".
//     The closed panel stays in the document then, because the check against robots runs in it.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { ChevronDown, Phone } from 'lucide-react';
import { hangUp, isRunning, useBrowserCall } from '@/lib/browserCall';
import type { CallOffer } from '../../../workers/shared/src/business/call-button';
import { CallBar, CallOptions } from './CallOptions';

export function HeaderCall({ offer }: { offer: CallOffer }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const running = isRunning(useBrowserCall());
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => { setOpen(false); }, [pathname]);
  // The header is gone (portal, dashboard): nobody could hang up any more.
  useEffect(() => hangUp, []);
  // The dark bar scrolls away with the panel: the call goes over to CallBar.
  useEffect(() => {
    if (!open || !running) return undefined;
    const onScroll = () => { if (window.scrollY > 80) setOpen(false); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [open, running]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (box.current?.contains(document.activeElement)) button.current?.focus();
      setOpen(false);
    };
    const onClick = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button ref={button} type="button" aria-expanded={open} aria-controls="mh-call-panel" onClick={() => setOpen(!open)} className="inline-flex items-center gap-1.5 min-h-[44px] p-0 bg-transparent border-0 cursor-pointer text-[#E2E8F0] font-semibold hover:text-white hover:underline underline-offset-4">
        <Phone className="w-[15px] h-[15px]" aria-hidden="true" />{t('mh_call_now', 'Call us now')}<ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {(open || running) && (
        <div id="mh-call-panel" hidden={!open} className="mh absolute left-0 top-full mt-1 w-[min(360px,calc(100vw-2rem))] max-h-[calc(100dvh-64px)] overflow-y-auto bg-white border border-mh-rule rounded-[14px] shadow-[0_18px_40px_-12px_rgba(15,23,42,0.28)] p-5">
          <CallOptions offer={offer} />
        </div>
      )}
      <CallBar hidden={open} />
    </div>
  );
}
