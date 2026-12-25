# Draft: privacy text for the Fusion add-in

Draft for the owner and a lawyer. Nothing here is on the website. Autodesk asks for a privacy policy linked in the listing **and** in the add-in; the add-in links
the privacy policy of the website, so this text must be there before the listing. Autodesk's four points
([getting started](https://aps.autodesk.com/app-store/app-store-getting-started)): what is collected, how and for what; third parties protect it equally; how long it is kept
and how it is deleted; how to withdraw consent or ask for deletion.

## What the code does

| Data | Where | Kept |
|---|---|---|
| STEP file of the selected component, DXF file of its flat pattern | sent after the confirming click; private file storage, folder `addin-handover/` | one day, then deleted by a job that runs every 10 minutes, also with the function off. After a quote request this copy is deleted at the next run once the request has its own copy of every file (kept like every request file), otherwise after the day. Files of a failed upload are deleted at the next run |
| Names of the files (made from the name of the component) and sizes, time | table `addin_handovers` | one day |
| Key of the upload | in the browser tab only; the server stores only its hash | one hour valid, deleted with the files |
| Network address | a keyed hash, for the daily limits; the address itself is not stored by us | one day |
| Files for the export on the user's computer | temporary folder of the system | deleted before the question is shown |

The add-in sends no Fusion account, no identifier of the computer and no usage statistics. Before the upload it asks the website once, without data of the design,
whether the function is on; that happens after the confirming click, too. "Add bend rules" sends nothing.
Services that receive data: Cloudflare (hosting, storage).

## Text for the privacy policy (English master, for review)

> **Add-in for Autodesk Fusion.** With our add-in you can send a component from Fusion to us and ask for a quote. After you confirm, it sends the component as a STEP
> file, its flat pattern as a DXF file if there is one, and the names and sizes of these files. It sends nothing before you confirm, and no other data from
> Fusion. We use the files only to attach them to your quote request. To prevent misuse we count uploads with a code calculated from your network address.
> Our service provider Cloudflare stores the files for us and must protect them as we do. If you do not send a request, we delete the files and the code after
> one day. If you send a request, the files become part of it and are kept like any other request. You can cancel before sending, remove the add-in at any time,
> and ask us at info@micronshub.eu to delete your files.

## Open for the lawyer

- Legal basis: a step before a contract at the user's request, or consent.
- A STEP file can hold names (author, organisation, component names) that Fusion writes into it.
- The files are on our server **before** the visitor can accept a confidentiality agreement in the quote form. The question in Fusion says when they are deleted, not
  that they are covered by an agreement.
- Files that the user may not pass on (confidentiality towards his own customer).
- Copies that the file storage or the database keeps for recovery after a deletion.
- Autodesk's publisher agreement may ask for more; it could be read only with an account.
- The text is needed in the languages of the privacy policy.
