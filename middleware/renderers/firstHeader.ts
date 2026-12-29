// The site header in the Worker's HTML, so that the first picture of a page already has logo, menu and "Get a quote"
// (browser test of 29 Dec 2026, remark 6: on a slow line or computer the page was a bare text without a header for some
// seconds, until the program of the site had loaded). middleware/inject.ts puts it before <article id="seo-content"> and
// hides both as soon as React draws its own header at the same place.
//
// Rules
//   - It is the closed header of src/design/components/SiteHeader.tsx for a visitor who is not signed in: same words, same
//     addresses, same classes. A change there belongs here too; tests/frontend-api/first-header.test.tsx compares the two.
//     The classes come from React's files: Tailwind does not read this folder.
//   - It works without a script. What opens a panel in React is a plain link here: "Capabilities", "Resources" and "Company" go
//     to the first page of their group, the menu button of the phone to the list of all pages at the end of the text, the
//     button "Call us now" to the contact page. The language is a word without a function.
//   - The WhatsApp link (roadmap WP 9.1) is left out: React adds it at the end of a row, where it moves nothing.
import { COMPANY } from '../company';
import { DESIGN_OFFICES_SLUGS } from '../design-offices/slugs';
import { t } from '../i18n';
import { encodePath, escapeHtml } from '../inject';
import { educationPath } from '../legal';
import { REPLACEMENT_SLUGS } from '../replacement-parts/slugs';
import { localizedPath } from '../slugs';
import type { Lang } from '../types';
import { SITE_LOGO, SITE_NAV_ID } from './common';

/** The names of the language switch (src/contexts/LanguageContext.tsx). */
const LANGUAGE_NAMES: Record<Lang, string> = {
  en: 'English', de: 'Deutsch', fr: 'Français', es: 'Español', it: 'Italiano', nl: 'Nederlands', pl: 'Polski',
  pt: 'Português', sv: 'Svenska', da: 'Dansk', fi: 'Suomi', nb: 'Norsk', hu: 'Magyar', cs: 'Čeština',
};

/** The drawings of lucide-react that the header uses. */
const ICONS = {
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"></rect><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path>',
  globe: '<circle cx="12" cy="12" r="10"></circle><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"></path><path d="M2 12h20"></path>',
  down: '<path d="m6 9 6 6 6-6"></path>',
  menu: '<line x1="4" x2="20" y1="12" y2="12"></line><line x1="4" x2="20" y1="6" y2="6"></line><line x1="4" x2="20" y1="18" y2="18"></line>',
};
const icon = (name: keyof typeof ICONS, cls: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="${cls}" aria-hidden="true">${ICONS[name]}</svg>`;

const BAR = 'text-[#E2E8F0] no-underline min-h-[44px]';
const BAR_HOVER = 'hover:text-white hover:underline underline-offset-4';
const TOP = 'min-h-[44px] px-3 rounded-md font-semibold text-[15px] text-mh-slate';
const TOP_HOVER = 'transition-colors duration-200 hover:bg-mh-paper hover:text-mh-graphite';

export interface FirstHeaderOptions {
  /** The address of the page: its menu entry is marked, as React does. */
  path?: string;
  /** The call button is on (roadmap WP 5.2): its words stand where the telephone number is otherwise. */
  call?: boolean;
}

export function renderFirstHeader(lang: Lang, { path = '', call = false }: FirstHeaderOptions = {}): string {
  const s = (key: string, fallback: string): string => escapeHtml(t(lang, key, fallback));
  const to = (page: Parameters<typeof localizedPath>[1]): string => localizedPath(lang, page);
  const under = (...bases: string[]): boolean => bases.some((b) => path === b || path.startsWith(`${b}/`));
  const materials = to('materials-index');
  const english = !materials.startsWith(`/${lang}/`);
  const group = (href: string, label: string, active: boolean): string =>
    `<div class="relative"><a href="${encodePath(href)}" class="inline-flex items-center gap-1 ${TOP} bg-transparent border-0 cursor-pointer no-underline ${TOP_HOVER}${active ? ' !text-mh-teal' : ''}">${label}${icon('down', 'w-4 h-4 transition-transform')}</a></div>`;
  const top = (href: string, label: string, more = ''): string =>
    `<a href="${encodePath(href)}"${more} class="inline-flex items-center ${TOP} no-underline ${TOP_HOVER}${under(href) ? ' !text-mh-teal' : ''}"${under(href) ? ' aria-current="page"' : ''}>${label}</a>`;
  const phone = call
    ? `<div class="relative"><a href="${encodePath(to('contact'))}" class="inline-flex items-center gap-1.5 min-h-[44px] p-0 bg-transparent border-0 cursor-pointer text-[#E2E8F0] font-semibold no-underline ${BAR_HOVER}">${icon('phone', 'w-[15px] h-[15px]')}${s('mh_call_now', 'Call us now')}${icon('down', 'w-4 h-4 transition-transform')}</a></div>`
    : `<a href="tel:${COMPANY.telephoneE164}" class="inline-flex items-center gap-1.5 ${BAR} ${BAR_HOVER}">${icon('phone', 'w-[15px] h-[15px]')}<span class="mh-mono">${COMPANY.telephone}</span></a>`;
  const resources = [to('blog-index'), educationPath(lang), `/${lang}/tools`, `/${lang}/${REPLACEMENT_SLUGS[lang]}`, `/${lang}/${DESIGN_OFFICES_SLUGS[lang]}`];
  return `<div id="mh-first-header" class="mh contents" lang="${lang}">
      <a href="#seo-content" class="sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:bg-white focus:p-3 focus:rounded-lg">${s('mh_skip_to_content', 'Skip to content')}</a>
      <div class="mh-dark relative z-[60] text-[13.5px] leading-5 text-[#CBD5E1]">
        <div class="mh-wrap flex flex-wrap items-center justify-between gap-x-6 min-h-[44px]">
          <div class="flex items-center gap-x-6">
            ${phone}
            <a href="mailto:${COMPANY.email}" class="hidden sm:inline-flex items-center gap-1.5 ${BAR} ${BAR_HOVER}">${icon('mail', 'w-[15px] h-[15px]')}${COMPANY.email}</a>
          </div>
          <div class="flex items-center gap-x-5">
            <div class="hidden sm:block"><div class="relative w-full sm:w-auto"><span class="flex w-full items-center justify-center gap-2 border-0 bg-transparent px-0 text-[14px] font-semibold sm:w-auto sm:justify-start min-h-[44px] text-[#E2E8F0]">${icon('globe', 'w-4 h-4 flex-shrink-0')}<span class="truncate">${LANGUAGE_NAMES[lang]}</span>${icon('down', 'w-4 h-4 transition-transform flex-shrink-0')}</span></div></div>
            <a href="/customer/projects" class="hidden sm:inline-flex ${BAR} items-center ${BAR_HOVER}">${s('mh_nav_track_order', 'Track an order')}</a>
            <a href="/login" class="${BAR} inline-flex items-center font-semibold ${BAR_HOVER}">${s('mh_nav_sign_in', 'Sign in')}</a>
          </div>
        </div>
      </div>
      <header class="mh-site-header mh sticky top-0 z-50 border-b border-mh-rule">
        <div aria-hidden="true" class="absolute inset-0 -z-10 bg-white/95 backdrop-blur-md backdrop-saturate-150"></div>
        <div class="mh-wrap flex items-center justify-between gap-2 sm:gap-6 min-h-[72px]">
          <div class="flex items-center gap-4 xl:gap-8 max-sm:min-w-0">
            <a href="${to('homepage')}" class="max-sm:min-w-0 sm:shrink-0" aria-label="Microns Hub"><picture><source type="image/webp" srcset="${SITE_LOGO.replace(/\.png$/, '-344.webp')}" /><img src="${SITE_LOGO}" alt="" width="197" height="46" class="h-[34px] sm:h-[40px] w-auto max-sm:max-w-full max-sm:object-contain max-sm:object-left" fetchpriority="high" /></picture></a>
            <nav aria-label="${s('mh_nav_primary', 'Main')}" class="hidden lg:flex items-center gap-1">
              ${group(to('services-index'), s('mh_nav_capabilities', 'Capabilities'), under(to('services-index')))}
              ${top(materials, s('mh_nav_materials', 'Materials') + (english ? `<span class="sr-only"> ${s('mh_nav_in_english', '(in English)')}</span>` : ''), english ? ' hreflang="en"' : '')}
              ${top(to('industries'), s('mh_nav_industries', 'Industries'))}
              ${group(to('blog-index'), s('mh_nav_resources', 'Resources'), under(...resources))}
              ${group(to('about'), s('mh_nav_company', 'Company'), under(to('about'), to('our-work'), to('contact')))}
            </nav>
          </div>
          <div class="flex shrink-0 items-center gap-3">
            <a href="${encodePath(to('quote'))}" class="mh-btn mh-btn-action mh-btn-sm">${s('mh_get_quote', 'Get a quote')}</a>
            <a href="#${SITE_NAV_ID}" class="lg:hidden inline-flex items-center justify-center w-11 h-11 bg-white text-mh-graphite border border-mh-rule-strong rounded-[8px] cursor-pointer transition-colors duration-200 hover:border-mh-graphite" aria-label="${s('mh_nav_menu', 'Menu')}">${icon('menu', 'w-5 h-5')}</a>
          </div>
        </div>
      </header>
    </div>`;
}
