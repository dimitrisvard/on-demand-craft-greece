# Texts for the owner: non-disclosure agreement and confidentiality (WP 2.5)

Nothing here is live. The website shows no agreement and no promise until you approve the texts and `quote.nda` is on.
**This is a draft by software, not legal advice. Please have a lawyer check it.** Square brackets are open points.

## 1. The agreement (draft in English)

Id of this wording once approved: `nda_v1`. Both parties, the time and the version stand above the text in the PDF.

Title: **Non-Disclosure Agreement**

> This agreement is made between MICRONS HUB DV E.E. ("Microns Hub") and the company or person named with it (the
> "Customer"). It applies to information that the Customer gives Microns Hub to ask for or to receive a quote or parts.
>
> # 1. Confidential information
>
> Confidential information is every drawing, 3D model, specification, sample and other technical or business information
> that the Customer gives Microns Hub, in any form, whether or not it is marked as confidential.
>
> # 2. What Microns Hub does
>
> Microns Hub uses confidential information only to prepare quotes, to make and deliver parts and to support the Customer.
> It protects the information with reasonable care and does not publish it.
>
> # 3. Who may see it
>
> Microns Hub gives confidential information only to employees, production partners and service providers who need it for the
> purposes in section 2 and who are bound to confidentiality.
>
> # 4. Exceptions
>
> The duties do not apply to information that is or becomes public without a breach of this agreement, that Microns Hub
> already knew or develops independently, or that it lawfully receives from somebody else. Microns Hub may disclose what a law
> or an authority requires and, where permitted, tells the Customer beforehand.
>
> # 5. Return and deletion
>
> On written request Microns Hub deletes or returns confidential information. It may keep what the law requires it to keep and
> copies in routine backups; the duties of this agreement continue for these.
>
> # 6. Rights
>
> All rights in the confidential information stay with the Customer. This agreement does not oblige either party to place or
> accept an order.
>
> # 7. Duration and law
>
> The agreement starts when the Customer accepts it and the duties last for [number] years after the last disclosure.
> [Greek] law applies. [Place of jurisdiction.]

Sentence beside the box:

> I have read the Non-Disclosure Agreement, I accept it, and I may do so for the company named above.

Questions for you and your lawyer:

1. The open points of section 7.
2. Section 3: do your production partners and service providers (hosting, mail, AI reading of drawings) have signed
   confidentiality terms? If not, the sentence would not be true. Change it or sign those first.
3. Section 5: can you do this in practice, also for files that partners received?
4. Is a ticked box enough? The e-mail address is only typed in; nobody proves that the person may sign for the company.
5. One direction (you protect the customer's data) or both?

## 2. The confidentiality sentence (switch **Show the confidentiality sentence**)

> We treat your files as confidential.

It is not in `docs/rebuild/FACTS.md` as a confirmed fact yet (F-20). It stands under the upload box and on the success page in 14
languages, only when you tick the setting. No deletion period is written anywhere (D-6): tell us a number in days, confirmed by
your lawyer, and the matching rule for the file storage has to be set first.

## 3. Privacy policy (draft in English; to be translated after approval)

> **Non-disclosure agreement.** If you accept our non-disclosure agreement on the quote page, we store your name, company,
> e-mail address, country, the time and the version of the text you accepted, and send you and us a copy as a PDF. We
> keep this record to be able to prove the agreement. [Legal basis and storage time: to be filled in with your adviser.]

## 4. How an approved text goes live (for the developer)

1. A data migration adds one row per approved language to `nda_texts`, copied from the approved text: `id` = `nda_v1.en`,
   `text_id` = `nda_v1`, `language`, `title`, `body` (paragraphs separated by an empty line, headings start with `# `),
   `accept_label`, `approved_at` = the day of the approval. A `text_id` has only small letters, digits, `_` and `-` (at most 56,
   the first a letter or digit): `nda_v1`, never `nda_v1.1` or `NDA_v1`. The switch refuses any other form. English first: without it the switch refuses. The other 13
   languages only after the English text is approved; until then their pages show the English text and say so.
2. The owner enters `nda_v1` as **Id of the approved text** and switches `quote.nda` on.
3. A changed wording is a new id (`nda_v2`) with new rows. Rows are never changed or deleted: every accepted version stays
   readable, and the PDF of each acceptance is kept in the private file storage under `nda/`.
