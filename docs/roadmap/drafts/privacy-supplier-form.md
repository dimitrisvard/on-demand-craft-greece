# Draft: privacy text for the supplier enquiry form

Draft for the owner and a lawyer. Nothing here is on the website except the short sentence on the page itself, which shows
only with the flag `site.supplier_form` on. The privacy policy needs the text before that. The 12 months are a proposal: to
change them, change `SUPPLIER_KEEP_MONTHS` in `workers/shared/src/business/supplier-enquiry.ts` and the sentence `privacy` in
`middleware/supplier-form/i18n/` with it.

## What the code does

| Data | Where | Kept |
|---|---|---|
| Company, country, contact person, e-mail, phone | table `production_partners`, status `applicant`: not a partner, no login, no request, no mail | 12 months after the decision, or after the enquiry arrived when nobody decided |
| Website, processes, materials, machines, capacity, certificates the company says it has (not checked), message, page language | table `supplier_applications` | the same; staff can delete it earlier |
| An enquiry that became a partner | the partner entry stays like any other partner; the answers of the form go 12 months after that decision | |
| Network address | a keyed hash that changes every day, for the limits; the address itself is not stored | two days |

Services that receive data: Cloudflare (hosting, storage, the check against robots). No AI service gets any of it. The message to
the owner says only that an enquiry has arrived. No mail goes to the sender. Staff take every decision.

## Text for the privacy policy (English master, for review)

> **Supplier enquiry.** If you introduce your company to us with the supplier form, we use the details you enter (company, contact
> person, contact details, processes, machines, capacity, certificates and your message) only to look at your enquiry and to
> answer you. We delete them 12 months after our decision, or 12 months after your enquiry arrived if we have not decided. If we start
> to work together, we keep the contact details for that purpose. To prevent misuse, Cloudflare Turnstile checks that you are not
> a robot, and we count enquiries with a code calculated from your network address, which we delete after two days.

Open for the lawyer: legal basis (steps before a contract at the company's request, or legitimate interest), whether 12 months
are right, details of a person that somebody else entered, copies that the database keeps for recovery after a deletion.
