// Which supplier enquiries and partners may be one company (roadmap WP 9.5). Pure; a hint for staff and nothing else.
//
//   companyDomains(email, website)   the domains that name a company: of the address and of the website
//   sameCompany(all, ids)            for each entry of `ids` the others that share such a domain, partners first
//
// Rules
//   - Nobody has checked the address or the website of an enquiry. So a shared domain never keeps an enquiry out: anybody
//     could shut out a company by typing its domain first. It is shown to staff, who decide.
//   - A free mailbox, a marketplace, a social network and a website builder name no company. SHARED_HOSTS is kept by hand;
//     one that is missing there costs a wrong hint.

import { companyDomain, domainKind, registrableDomain } from './company-domain';

/** Hosts where many companies have their page; registrable domains. */
const SHARED_HOSTS = new Set(`
facebook.com fb.com fb.me instagram.com linkedin.com lnkd.in xing.com twitter.com x.com youtube.com youtu.be tiktok.com pinterest.com
vk.com ok.ru t.me telegram.me wa.me whatsapp.com
google.com goo.gl g.page g.co business.site bing.com apple.com yelp.com
wixsite.com wix.com editorx.io wordpress.com wpcomstaging.com weebly.com weeblysite.com square.site squarespace.com jimdo.com jimdosite.com
jimdofree.com webnode.com webnode.page site123.me strikingly.com mystrikingly.com webflow.io webflow.com godaddysites.com
myshopify.com shopify.com etsy.com ebay.com ebay.de ebay.co.uk amazon.com amazon.de tumblr.com medium.com substack.com
carrd.co framer.website framer.app notion.site notion.so canva.site about.me linktr.ee linkin.bio beacons.ai bit.ly
github.io github.com gitlab.io netlify.app vercel.app pages.dev workers.dev web.app firebaseapp.com herokuapp.com azurewebsites.net
cloudfront.net amazonaws.com hostingersite.com 000webhostapp.com altervista.org simdif.com ucoz.com tilda.ws one.com
home.pl olx.pl allegro.pl gelbeseiten.de dasoertliche.de 11880.com herold.at local.ch pagesjaunes.fr paginegialle.it
paginasamarillas.es xo.gr vrisko.gr thomasnet.com
`.trim().split(/\s+/));
/** Services with one domain per country: blogspot.de, webnode.cz. */
const SHARED_BRAND = /^(?:blogspot|webnode|google|facebook|yelp|jimdo)\.(?:(?:co|com)\.)?[a-z]{2,4}$/;

export function companyDomains(email: string, website: string | null): string[] {
  let host: string | null = null;
  try {
    host = website === null ? null : new URL(website).hostname;
  } catch {
    // no address: names nothing
  }
  const site = registrableDomain(host);
  const found = [companyDomain(email), site !== null && (SHARED_HOSTS.has(site) || SHARED_BRAND.test(site)) ? null : site];
  return [...new Set(found.filter((d): d is string => d !== null && domainKind(d) === 'company'))];
}

export interface CompanyEntry { id: string; company: string; email: string; website: string | null; partner: boolean }
export interface SameCompany { company: string; partner: boolean; domain: string }

/** For the entries `ids`; one that shares its domains with nobody is missing. */
export function sameCompany(all: readonly CompanyEntry[], ids: ReadonlySet<string>): Map<string, SameCompany[]> {
  const byDomain = new Map<string, CompanyEntry[]>();
  const wanted: Array<[CompanyEntry, string[]]> = [];
  for (const e of all) {
    const domains = companyDomains(e.email, e.website);
    if (ids.has(e.id)) wanted.push([e, domains]);
    for (const d of domains) {
      const entries = byDomain.get(d);
      if (entries) entries.push(e);
      else byDomain.set(d, [e]);
    }
  }
  const found = new Map<string, SameCompany[]>();
  for (const [e, domains] of wanted) {
    const others = new Map<string, SameCompany>();
    for (const domain of domains) {
      for (const o of byDomain.get(domain) ?? []) {
        if (o.id !== e.id && !others.has(o.id)) others.set(o.id, { company: o.company, partner: o.partner, domain });
      }
    }
    if (others.size > 0) found.set(e.id, [...others.values()].sort((a, b) => Number(b.partner) - Number(a.partner)));
  }
  return found;
}
