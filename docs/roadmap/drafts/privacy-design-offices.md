# Draft: privacy text for design offices

Draft for the owner and a lawyer. Nothing here is on the website. The privacy policy needs the text before the flag
`portal.design_office` is switched on. The page itself: `middleware/design-offices/i18n/<language>.json`.

## What the code does

| Data | Where | Kept |
|---|---|---|
| Application: office, country, contact person, e-mail, website and message (both optional), page language | table `design_offices`, seen by staff only | 12 months after a "no", or after it arrived when nobody decided or the approval was never used; for an approved office as long as it is one, then 12 months |
| What the owner agreed with an office (`terms_note`) | same table, never shown to the office | as above |
| Client name and the office's own reference | table `design_office_projects`, seen by the office and staff | until the office deletes the project, or 12 months after its status ended |
| Which request belongs to which project | table `design_office_requests` | as the project; the request itself is not deleted with it |
| Keyed hash of the visitor's IP address, for the limit of applications | table `design_office_attempts` | 2 days |

No mail goes out by itself and no language model reads any of it. Client names are not in mails, notices, logs, the PDF or the shared link.
The radar source reads company names and websites of offices from the company data service: see `outreach.md` and `company-lookup.md`.

## Text for the privacy policy (English master, for review)

> **Applications of design offices.** When a design office applies, we use the details of the form only to look at the application and to answer it.
> We delete them 12 months after a refusal, or 12 months after they arrived if we have not decided. For an office we accepted, we
> keep them as long as it uses the functions for design offices, and 12 months after that.
>
> **Names of clients.** An accepted office can enter a name and a reference for each of its clients. Only the office and our staff see
> them. The office can delete them at any time; otherwise we delete them 12 months after the office stops using these functions.

Open for the lawyer: whether the office or we are responsible for the client names (a contract for data processing may be needed), and
the legal basis when a client is a sole trader.
