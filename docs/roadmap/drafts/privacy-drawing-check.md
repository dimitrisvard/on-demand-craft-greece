# Draft: privacy text for the free drawing check

Draft for the owner and a lawyer. Nothing here is on the website except the short sentence on the page itself, which shows
only with the flag `site.drawing_check` on. The privacy policy needs the text before that. The period of one day is decision
D-16 of `docs/roadmap/PLAN.md`. If it changes, change `CHECK_RETENTION_MS` in `workers/shared/src/data/rpc/drawing-check.ts`
and the texts in `middleware/drawing-check/i18n/` and `customer-messages.js` with it.

## What the code does

| Data | Where | Kept |
|---|---|---|
| The drawing (PDF or picture; hidden data of a picture such as the place is removed first; the file name is not stored) | private file storage, folder `drawing-check/`, under a random name | one day, then deleted by a job that runs every 10 minutes, also with the check off. After a quote request the copy of the check is deleted at the next run; the request has its own copy, kept like every request file |
| Values read from the drawing (material, tolerances, threads and so on), language, time | table `drawing_checks` | one day; after a quote request the values are deleted at the next run of the job |
| Key of the check | in the open page only; the server stores only its hash | one day |
| E-mail address, only when the visitor asks for the PDF | table `drawing_check_mails`; the mail itself at the mail service | one day in the table |
| Consent to news, only when the box is ticked: address, version of the text, time, country | table `consents` | until withdrawn, as proof afterwards |
| Network address | a keyed hash that changes every day, for the limits; the address itself is not stored | one day |
| Cost and state of a check, without anything from the drawing | `agent_runs` | as every AI run |

Services that receive data: Cloudflare (hosting, storage, the check against robots, passing on to the AI service without storing
the content), Anthropic (reads the drawing and returns the values) and, for the PDF, the mail service. The terms and storage
periods of Anthropic for API requests must be checked by the lawyer: the page says "not used for anything else".

The lists on the page come from fixed rules in our code, not from the AI service. No decision about the visitor is taken.

## Text for the privacy policy (English master, for review)

> **Free drawing check.** You can upload a part drawing and see what is missing on it. The drawing is sent to our service
> provider Anthropic through Cloudflare, which reads values such as material and tolerances with an AI model. A fixed list of
> rules in our software then makes the result. We delete the drawing and the result after one day. If you ask for a quote with
> the drawing, it becomes part of your request and is kept like any other request. We do not use the drawing for anything
> else. To prevent misuse, Cloudflare Turnstile checks that you are not a robot, and we count checks with a code calculated
> from your network address, which we delete with the check. If you ask for the result by e-mail, we use your address for that one
> e-mail and delete it from this list after one day. We send news only if you tick the separate box and confirm your address.

Open for the lawyer: legal basis (a step before a contract at the visitor's request, or legitimate interest), transfer to the
United States, drawings that a visitor may not pass on (confidentiality of the visitor's own customer), copies that the file
storage or the database keeps for recovery after a deletion.

## News box

`drawing_check_marketing_v1.<language>`: the text `ui.marketing` in `middleware/drawing-check/i18n/<language>.json`, English:
"Yes, send me news from Microns Hub by e-mail. I can stop this at any time." The box is never ticked in advance. As with the box in the
quote form, the address is not proven by the tick: the newsletter (WP 5.3) must ask it to confirm before the first news mail.
A changed text needs a new version (a test compares).
