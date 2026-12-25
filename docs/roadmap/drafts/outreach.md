# Texts for the owner: drafts to new companies (WP 6.2)

Nothing here is live. The daily shortlist is behind the flag `agent.outreach`, off, and it makes no drafts until the
privacy note below is on the website and you have said so in the switch. This is a working summary, not legal advice:
please have both parts checked by somebody who knows the law of the countries you want to write to.

## What the system does

| | |
|---|---|
| Who is chosen | companies of your own lead list in the countries you enter: industry with physical parts, 10 to 1,000 employees |
| Also chosen (WP 10.2, own switch) | companies that won a public contract, from the EU tender portal TED: at most five a week. Only the company name, country, website, what was won, where and when; no persons. Deleted after 180 days |
| Also chosen (WP 10.3, own switch) | small companies and universities in new EU research projects that build something, from CORDIS, the EU portal for research projects. Only name, country, town, website, short name and date of the project and the published EU contribution; no persons. At most two universities a week, and their mail only says which project it is about. Deleted after 180 days |
| Also chosen (WP 10.3, own switch) | exhibitors of a trade fair that you enter, from a list you import: name, country, website, category; a name that can be a person's (no legal form, no website that goes with it) is stored only when you confirm that it is a company; contact persons, telephone numbers and streets are cut off. A company can carry the name of its owner. Drafts only eight to four weeks before the fair. The fair and its list are deleted 30 days after its last day. **The organiser's terms decide whether you may use its list: check them.** Companies from Italy get no draft |
| What is read | the company's own website (home page, one contact page), only where its robots.txt allows it |
| What is stored | company name, domain, country, the general address found there (such as info@), the sentence quoted from the page, the text of the mail, the dates |
| Never used | an address with a person's name, personal profiles, bought lists |
| What comes out | a draft in your Gmail and a card with "Open in Gmail". **Only you can send it.** At most 10 new ones a day, 5 without a setting |
| After 7 days | one follow-up draft when you sent the first mail and no answer came; then the company is closed |
| Who is left out | customers, everybody who sent a request, accepted our non-disclosure agreement or left an address in the website chat, partners, everybody who unsubscribed, bounced, answered or said no, and every company written to before |
| How long | deleted after 90 days without an answer, with an answer after 13 months, by the monthly clean-up with the weekly report; keep that switched on |
| What stays | only the domain and "written to", "answered", "bounced" or "declined", so that nobody is written to twice |
| Who gets data | Google (your mailbox), the AI service (company name and text of the public page, not the address), the company data service (the domain), our internal Telegram chat (the card) |

The drafts and sent mails in your own mailbox are not deleted by the system: delete them when a company asks for it.
A "no" by phone: press "Not sent" on the card if the mail has not gone out; otherwise set the company to "not relevant" in the
lead list. No follow-up is then drafted.

## Cold mail: the rules differ per country

**Germany: advertising by e-mail generally needs express consent beforehand, also when it goes to a company** (UWG section 7
(2) no. 2). A personal, single mail is advertising as well. The system therefore never makes drafts for Germany, even when you
enter it. The same holds for the other countries marked "left out", and for every country that is not in the table.
The mail to a company in an "allowed" country must say who writes and offer an easy way to object; the fixed sentences do both.

| Country | Rule in the system | Basis | Read |
|---|---|---|---|
| Germany | left out | [UWG section 7](https://dejure.org/gesetze/UWG/7.html) | text of the law |
| Spain | left out | [LSSI art. 21](https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758) | text of the law |
| Denmark | left out | [Markedsføringsloven § 10, consumer ombudsman](https://forbrugerombudsmanden.dk/alle-emner/uanmodede-henvendelser/uanmodede-elektroniske-henvendelser-spam) | page of the authority |
| Austria | left out | TKG 2021 § 174 | summary only |
| Italy | left out | [Codice privacy art. 130](https://www.garanteprivacy.it/web/guest/home/docweb/-/docweb-display/print/2542348) | summary only |
| Netherlands | left out | [Telecommunicatiewet art. 11.7](https://www.acm.nl/nl/onderwerpen/telecommunicatie/internet/regels-voor-verzenders-van-e-mailberichten/) | summary only |
| Poland | left out | [Electronic communications act art. 398](https://lexlege.pl/komunik-elektr/art-398/) | summary only |
| Czechia | left out | [Act 480/2004 § 7](https://www.epravo.cz/top/clanky/zakon-4802004-sb-v-oblasti-direct-marketingu-28510.html) | summary only |
| Portugal | left out | Lei 41/2004 art. 13-B: a national list of companies that object must be checked every month; the system does not | not in the table of the code |
| France | allowed | [CNIL](https://www.cnil.fr/fr/la-prospection-commerciale-par-courrier-electronique): the subject must fit the work of the person | page of the authority |
| Finland | allowed | [Data Protection Ombudsman](https://www.tietosuoja.fi/en/information-and-instructions/direct-marketing/) | page of the authority |
| Sweden | allowed | [Marknadsföringslagen §§ 19–20](https://lagen.nu/2008:486): consent for natural persons only | text of the law |
| United Kingdom | allowed | [PECR 2003 reg. 22](https://www.legislation.gov.uk/uksi/2003/2426/regulation/22): sole traders and some partnerships count as individuals and need consent; the UK GDPR applies as well | text of the law |
| Greece, Ireland, Belgium, Hungary, Norway, Switzerland, all others | left out | not checked | |

Read on 25 December 2026. To allow a country, its entry in `workers/ops/src/outreach/countries.ts` has to change, with a source.

The system cannot see whether a company is a sole trader. Look at the page before you send a mail to the United Kingdom or Sweden.

## Privacy note (draft in English; to be translated after approval)

For the privacy policy, because the data does not come from the person (Art. 14 GDPR). Every mail links to it, so the
information is given with the first message (Art. 14 (3) b).

> **If we wrote to your company first.** Sometimes we write to a company that could need sheet-metal or CNC-machined
> parts. In that case we have the following data from your company's own public website: the company name, the general e-mail
> address given there and what the company makes. If your company won a public contract, we may also have its name, country, website and the
> subject, place and date of the contract from TED, the public tender portal of the EU. If it takes part in an EU research project, we may
> have its name, country, website, the short name and date of the project and the EU contribution from CORDIS, the EU portal for research projects. If it
> exhibits at a trade fair, we may have its name, country, website and category from the list of exhibitors; we delete that list 30 days after the
> fair. We may add industry, number of employees and country from a company
> directory or from our provider Apollo.io in the USA, to which we send only the domain of the company. We do not look for
> addresses of individual persons.
>
> We use this data to write one personal message and at most one reminder. The basis is our legitimate interest in offering our
> services to companies (Art. 6 (1) f GDPR). Text of the public website is processed by an AI service to prepare the
> message; a person reads and sends every message. No decision about you is made automatically.
>
> Without an answer we delete the data after about 90 days, otherwise at the latest after 13 months. We keep only the domain of
> the company and the note that we have written, so that we do not write again. **You can object at any time** by answering "no" or by
> writing to info@micronshub.eu; we then stop at once. You also have the right to access, correction, deletion and
> restriction, and you can complain to a data protection authority.

To check: the controller's name and address and the contact for data protection stand in the policy already; name the AI service and the
mail provider as the policy does elsewhere; the basis for transfers outside the EU; a short record of the balancing of interests.
