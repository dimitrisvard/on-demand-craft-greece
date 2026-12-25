# Text for the owner: consent of a customer to a case study (WP 7.4)

Nothing here is live. No customer is asked until you approve this text and `agent.case_studies` is on.
**This is a draft by software, not legal advice. Please have a lawyer check it.** Square brackets are open points.

The text stands on the answer page, above the ticks and the button. The customer opens the page from our mail, without a
login. What he agreed to is stored with the exact version of the text, the time and his ticks.

Id of this wording once approved: `case_study_v1`.

## 1. The conditions (draft in English)

Title: **Conditions for a case study**

> MICRONS HUB DV E.E. ("Microns Hub") would like to publish an article about your order on www.micronshub.eu, in the
> languages of that website.
>
> # What is shown
>
> The article names the material and the manufacturing process. Your company name, your logo, your photos, the quantity and
> the time from the order to the delivery are shown only if you tick them. Prices, drawings and the names of persons are
> never shown.
>
> # Your photos
>
> If you send photos, you allow Microns Hub to publish them with this article, without payment and without a limit in
> [time and] place, until you withdraw your permission. Position and device data are removed when the photos arrive.
>
> # Withdrawing your permission
>
> You can withdraw your permission at any time, without giving a reason: on this page, with the link in our e-mail, or with
> an e-mail to [e-mail address]. The article and the photos are then taken off the website and the photos are deleted.
> What was published until then remains lawful. Copies kept by search engines or other people are outside our control.
>
> # Your data
>
> Microns Hub stores your e-mail address, your answer, its time and the version of this text as proof of your permission,
> for [period]. More about your rights: www.micronshub.eu, page "Privacy".

Sentence above the button (`accept_label`):

> I agree that Microns Hub publishes an article about this order under these conditions, and I may decide this for my company.

Sentence beside the box about the photos (`rights_label`). A photo sent with this box ticked counts as allowed, so the
sentence has to say both things:

> I hold the rights to these photos, no person can be recognised in them, and I allow Microns Hub to publish them with the article.

## 2. Questions for you and your lawyer

1. The open points in square brackets.
2. Is one person of the customer enough for the permission of the company, or do you want a title or a signature?
3. May the logo be used? The system only stores the permission; it never places a logo by itself.
4. Does the privacy page need a sentence about case studies? Suggestion: "If you agree to a case study, we publish the
   details you have allowed. The legal basis is your consent (Art. 6(1)(a) GDPR), which you can withdraw at any time."

## 3. What happens after your approval

1. A developer stores the approved text in the table `case_study_texts` by a data migration: one row per language, id
   `case_study_v1.en`, `case_study_v1.de` and so on, with the time of your approval. Paragraphs are separated by an empty
   line and are one line each; headings start with `# `. English is required. A customer whose
   language is missing sees the English text, so translations should follow and be checked as well.
2. You enter the id `case_study_v1` and the number of days in Settings, "Case studies", and switch it on. Until the English
   text is stored, the switch refuses.
3. A change of the wording is always a new id. Earlier answers keep the text they were given for.

## 4. The mail and the page around it

The mail (`case_study_mail`) and the words of the page (`case_study_page`) are in `workers/shared/src/mail/customer-messages.js`
in 14 languages. They repeat the rules in short and can be changed without a new id, as long as they promise nothing else.
