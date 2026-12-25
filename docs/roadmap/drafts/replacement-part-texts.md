# Draft: texts of the page "Part no longer available?"

For the owner and a lawyer. The page shows only with the flag `site.replacement_parts` on. The privacy policy and the terms are unchanged.
All page texts: `middleware/replacement-parts/i18n/<language>.json`.

## Safety question (on the page)

> Can somebody get hurt if this part fails? Examples: brakes, lifting gear, pressure vessels, medical devices.
> Yes / No / I am not sure

Nothing is chosen in advance. Without an answer the request is refused. After "Yes" or "I am not sure":

> You can send the request. For such a part we need a drawing, and a person checks it before we make an offer.

The answer is the visitor's view, not a check. Staff must look at every part, also after "No".

## Confirmation (on the page, version `replacement_rights_v1`)

> I confirm that the part may be made: no brand marks or logos are to be copied, and as far as I know the part is not protected by a patent or a design right.

The box is never ticked in advance. The request keeps the version of the text and the time. A changed text needs a new version (`RIGHTS_VERSION` in
`workers/shared/src/business/replacement-part.ts`).

Open for the lawyer: whether this wording is enough, and who is liable when a confirmation is wrong.

## What is stored

| Data | Where | Kept |
|---|---|---|
| Photos or a PDF; location data and other hidden data of a photo is removed first | private file storage, folder of the request | like every request file |
| E-mail address, machine, number, free text | the request | like every request |
| Answers to safety, urgency and posting the old part, version of the confirmation, time | table `replacement_requests` | deleted with the request |

A photo can show people, name plates or a workplace. The page does not check for that.

## Text for the privacy policy (English master, for review)

> **Photos of a broken part.** On the page "Part no longer available?" you can send us photos of a part, your e-mail address and details of the machine.
> We use them to check whether we can make the part and to answer you. We remove the location data of your photos before we store them. Please do not
> photograph people. We keep the photos as long as your request.

Open for the lawyer: legal basis (a step before a contract at the visitor's request) and the storage period of requests that lead to no order. When the
reading of requests with AI is on, it also reads photos of parts for which the visitor answered "No"; see `reading-requests-with-ai.md`.
