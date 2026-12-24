// The company domain behind an e-mail address (roadmap WP 6.4), and the domains that say nothing about a company. Pure.
//
//   companyDomain('ada@mail.example.co.uk')  'example.co.uk'
//   registrableDomain(host)                  the same for a bare host name; null for anything else, an address included
//   domainKind(domain)                       'company', or why it is not looked up
//
// Rules
//   - Only the registrable part is returned: a subdomain can name a person or a department, and the cache would hold
//     one company several times. There is no public suffix list here; two-part endings (co.uk, com.pl) are recognised
//     by COUNTRY_SECOND_LEVEL and EXTRA_SUFFIXES. An ending that is missing there gives a name nobody owns: the
//     look-up finds nothing, and no address part gets out.
//   - The lists are kept by hand. Free mail: the large providers, and the internet providers of our 14 languages whose
//     customers get a mailbox. A missing one costs a look-up; a wrong one hides a company, so add only providers.
//   - A domain here is company data, except when a person writes from a domain of his own. That cannot be told apart.

const FREE_MAIL = new Set(`
gmail.com googlemail.com outlook.com hotmail.com live.com msn.com passport.com windowslive.com
yahoo.com ymail.com rocketmail.com myyahoo.com icloud.com appleid.com me.com mac.com aol.com aim.com mail.com email.com usa.com
proton.me protonmail.com protonmail.ch pm.me tutanota.com tutanota.de tuta.io tuta.com tutamail.com keemail.me
hushmail.com fastmail.com fastmail.fm hey.com zoho.com zohomail.com zohomail.eu mailbox.org posteo.de posteo.net
startmail.com runbox.com disroot.org riseup.net skiff.com duck.com gmx.com gmx.net mail.ru bk.ru list.ru inbox.ru
internet.ru yandex.com yandex.ru ya.ru rambler.ru ukr.net i.ua qq.com 163.com 126.com sina.com foxmail.com naver.com
daum.net hanmail.net rediffmail.com comcast.net verizon.net att.net sbcglobal.net bellsouth.net cox.net charter.net
earthlink.net
web.de freenet.de t-online.de email.de online.de arcor.de vodafone.de vodafonemail.de kabelmail.de unitybox.de unity-mail.de
magenta.de o2online.de o2mail.de alice.de alice-dsl.net 1und1.de versanet.de ewetel.net ewe.net osnanet.de netcologne.de
mnet-mail.de mnet-online.de
a1.net aon.at chello.at utanet.at inode.at liwest.at bluewin.ch sunrise.ch hispeed.ch swissonline.ch
orange.fr wanadoo.fr free.fr sfr.fr laposte.net neuf.fr numericable.fr bbox.fr club-internet.fr aliceadsl.fr cegetel.net
skynet.be telenet.be proximus.be scarlet.be voo.be pt.lu internet.lu
telefonica.net movistar.es orange.es ono.com terra.es ya.com vodafone.es jazztel.es
libero.it virgilio.it alice.it tin.it tim.it tiscali.it inwind.it iol.it blu.it fastwebnet.it email.it poste.it aruba.it
pec.it legalmail.it teletu.it
ziggo.nl kpnmail.nl kpnplanet.nl planet.nl home.nl xs4all.nl hetnet.nl casema.nl chello.nl upcmail.nl telfort.nl tele2.nl
zonnet.nl quicknet.nl online.nl solcon.nl caiway.nl
wp.pl o2.pl onet.pl onet.eu op.pl vp.pl interia.pl interia.eu poczta.fm gazeta.pl tlen.pl autograf.pl
go2.pl spoko.pl neostrada.pl
sapo.pt mail.pt netcabo.pt clix.pt iol.pt portugalmail.pt telepac.pt meo.pt
telia.com telia.se comhem.se bredband.net bredbandsbolaget.se spray.se home.se swipnet.se tele2.se glocalnet.net bahnhof.se
mail.dk jubii.dk ofir.dk stofanet.dk tdcadsl.dk webspeed.dk youmail.dk
elisanet.fi kolumbus.fi luukku.com saunalahti.fi suomi24.fi welho.com inet.fi dnainternet.net netti.fi
online.no broadpark.no frisurf.no getmail.no lyse.net altibox.no start.no
freemail.hu citromail.hu t-online.hu upcmail.hu indamail.hu vipmail.hu mailbox.hu digikabel.hu invitel.hu
seznam.cz email.cz post.cz centrum.cz atlas.cz volny.cz tiscali.cz quick.cz centrum.sk azet.sk zoznam.sk post.sk
btinternet.com btopenworld.com virginmedia.com ntlworld.com sky.com talktalk.net tiscali.co.uk blueyonder.co.uk
googlemail.co.uk plusnet.com eircom.net
otenet.gr forthnet.gr hol.gr windowslive.gr in.gr mail.gr freemail.gr vivodinet.gr cytanet.com.cy
siol.net net.hr abv.bg mail.bg dir.bg inbox.lv inbox.lt mail.ee hot.ee
`.trim().split(/\s+/));

/** Providers with one domain per country: yahoo.fr, hotmail.co.uk, outlook.de, gmx.at. */
const FREE_MAIL_BRAND = /^(?:yahoo|hotmail|outlook|gmx|live|yandex)\.(?:(?:co|com)\.)?[a-z]{2}$/;

/** Throw-away mailboxes. */
const DISPOSABLE = new Set(`
mailinator.com guerrillamail.com guerrillamail.net guerrillamail.org guerrillamail.biz guerrillamail.de guerrillamailblock.com
grr.la sharklasers.com 10minutemail.com 10minutemail.net 20minutemail.com temp-mail.org temp-mail.io tempmail.com
tempmail.net tempmailo.com tempr.email tempail.com tmpmail.org tmpmail.net yopmail.com yopmail.fr yopmail.net trashmail.com
trashmail.de trashmail.net trash-mail.com trash-mail.de trashmail.me wegwerfmail.de wegwerfmail.net wegwerfemail.de
byom.de spambog.com spambog.de spamgourmet.com maildrop.cc mailnesia.com mailcatch.com mailnull.com mintemail.com
mohmal.com moakt.com getnada.com nada.email dispostable.com discard.email discardmail.com discardmail.de emailondeck.com
fakeinbox.com fakemail.net throwawaymail.com throwaway.email einrot.com cuvox.de dayrep.com fleckens.hu gustr.com
jourrapide.com rhyta.com superrito.com teleworm.us armyspy.com mytemp.email inboxkitten.com harakirimail.com 33mail.com
anonaddy.com anonaddy.me addy.io simplelogin.com simplelogin.co mozmail.com burnermail.io mail-temp.com mailpoof.com
minuteinbox.com emailfake.com crazymailing.com spam4.me tempinbox.com luxusmail.org muellmail.com
`.trim().split(/\s+/));

/** Ours, and the workshops that use this system as their own (tenants). */
const OWN = new Set(['micronshub.eu', 'laserkritis.gr']);

/** Marketplaces, directories and shared mail hosts (onmicrosoft.com: every Microsoft 365 tenant has a subdomain there):
 *  the domain is the platform's, not the buyer's. */
const PLATFORM = new Set(['techpilot.net', 'techpilot.de', 'techpilot.com', 'xometry.com', 'xometry.eu', 'xometry.de', 'wlw.de', 'wlw.at', 'wlw.ch', 'visable.com',
  'europages.com', 'europages.co.uk', 'orderfox.com', 'partfox.com', 'hubs.com', 'protolabs.com', 'kompass.com', 'alibaba.com', 'onmicrosoft.com']);

const COUNTRY_SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'gob', 'gouv', 'gv', 'edu', 'ac', 'ltd', 'plc', 'me', 'or', 'ne', 'nom', 'asso', 'biz', 'info', 'priv', 'nhs', 'sch', 'tm']);
const EXTRA_SUFFIXES = new Set(['waw.pl', 'krakow.pl', 'wroclaw.pl', 'poznan.pl', 'katowice.pl', 'lodz.pl', 'gda.pl', 'in.ua', 'uk.com', 'eu.com', 'de.com']);

const HOST_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})$/;

export type DomainKind = 'company' | 'free_mail' | 'disposable' | 'own' | 'platform';

/** Host name to its registrable domain in lower case and punycode, or null. */
export function registrableDomain(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 300) return null;
  let host = raw.trim().toLowerCase().replace(/\.$/, '');
  if (/[^\x21-\x7e]/.test(host)) {
    // An international name: the URL parser writes it in punycode.
    if (/[\s/@:?#\\%[\]]/.test(host)) return null;
    try {
      host = new URL(`http://${host}/`).hostname;
    } catch {
      return null;
    }
  }
  if (!HOST_RE.test(host)) return null;
  const labels = host.split('.');
  const two = labels.slice(-2).join('.');
  const [second, top] = labels.slice(-2);
  const ending = EXTRA_SUFFIXES.has(two) || (top.length === 2 && COUNTRY_SECOND_LEVEL.has(second));
  if (!ending || FREE_MAIL.has(two)) return two;
  return labels.length >= 3 ? labels.slice(-3).join('.') : null;
}

/** The registrable domain of an e-mail address, or null. */
export function companyDomain(email: unknown): string | null {
  if (typeof email !== 'string') return null;
  const at = email.lastIndexOf('@');
  return at > 0 ? registrableDomain(email.slice(at + 1).replace(/>\s*$/, '')) : null;
}

/** What a registrable domain is; partner domains are known to the database only. */
export function domainKind(domain: string): DomainKind {
  if (OWN.has(domain)) return 'own';
  if (FREE_MAIL.has(domain) || FREE_MAIL_BRAND.test(domain)) return 'free_mail';
  if (DISPOSABLE.has(domain)) return 'disposable';
  return PLATFORM.has(domain) ? 'platform' : 'company';
}
