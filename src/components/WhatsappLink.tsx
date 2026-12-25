// "Chat on WhatsApp" (roadmap WP 9.1) in the dark bar of the public header and at the end of "Direct contact" on the contact
// page, while the flag site.whatsapp_link is on (src/lib/whatsapp.ts).
//
// Rules
//   - A plain link in a new tab, without referrer: no widget, no script, nothing goes to Meta before the click.
//   - The first line is the fixed text mh_wa_text; nothing about the page or the visitor goes into the address.
//   - It never pushes the dark bar into a second row (measured in all languages, with and without the call button). So it is a
//     sign without the word on phones, and left out under 375 px, between 640 and 1023 px, and for a visitor who is signed in
//     under 1024 px. The contact page always shows it.
//   - Both places say that Meta runs WhatsApp. The click is not counted: the consent banner asks for nothing of that kind.
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { whatsappOfPage } from '@/lib/whatsapp';
import { whatsappHref } from '../../workers/shared/src/business/whatsapp';

/** A speech bubble with a telephone in it: our own drawing, not the logo of WhatsApp. */
const Sign = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
    <path d="M3 21l1.7-5A9 9 0 1 1 8.4 19.5z" />
    <path d="M9 8.2c0 3.8 3 6.8 6.8 6.8v-2.1l-2.2-.8-1 1a6 6 0 0 1-2.2-2.2l1-1-.8-2.2H9z" fill="currentColor" stroke="none" />
  </svg>
);

export function WhatsappLink({ place, signedIn = false }: { place: 'header' | 'contact'; signedIn?: boolean }) {
  const { t } = useTranslation();
  const number = whatsappOfPage(useLocation().pathname);
  if (!number) return null;
  const href = whatsappHref(number, t('mh_wa_text', 'Hello Microns Hub, I have a question about a part.'));
  const label = t('mh_wa_chat', 'Chat on WhatsApp');
  const note = t('mh_wa_note', 'WhatsApp is run by Meta. The link opens in a new tab.');
  if (place === 'header') {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${label}. ${note}`} title={note} className={`${signedIn ? 'hidden lg:inline-flex' : 'inline-flex max-[374px]:hidden sm:hidden lg:inline-flex'} shrink-0 items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] -mx-3 lg:mx-0 text-[#E2E8F0] no-underline hover:text-white hover:underline underline-offset-4`}>
        <Sign size={20} /><span className="hidden lg:inline">WhatsApp</span>
      </a>
    );
  }
  return (
    <div className="mt-6 pt-6 border-t border-mh-rule" data-testid="whatsapp">
      <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex w-full items-center justify-center gap-2 min-h-[48px] px-5 rounded-[8px] font-semibold text-[16px] no-underline transition-colors duration-200 bg-white text-mh-graphite border border-mh-rule-strong hover:border-mh-graphite">
        <Sign size={20} />{label}
      </a>
      <p className="m-0 mt-2 text-[14px] leading-[21px] text-mh-muted">{note}</p>
    </div>
  );
}
