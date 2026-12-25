# Draft: privacy text for the WhatsApp link

Draft for the owner and a lawyer. Nothing here is on the website. The privacy policy needs the text before the link is switched on (flag `site.whatsapp_link`).

## What happens

| Step | What is sent, and to whom |
|---|---|
| A page with the link is opened | Nothing to Meta. The link is plain text of our page: no widget, no script, no picture from Meta. |
| The visitor clicks | His browser opens `wa.me`, an address of Meta, in a new tab, without telling it our page (no referrer). Meta receives his IP address and browser data, our number and the prepared first line. |
| He sends a message | Meta receives it as for every WhatsApp chat. We see his number, his profile name and the messages in the WhatsApp Business app on our telephone. |

The prepared line is the same for everybody ("Hello Microns Hub, I have a question about a part."). It holds no page address and no data of the visitor. We do not count the click.

What the visitor reads next to the link: "WhatsApp is run by Meta. The link opens in a new tab." (`mh_wa_note` in `src/locales`, 14 languages).

## Text for the privacy policy (English master, for review)

> **WhatsApp.** You can write to us through WhatsApp, a service of WhatsApp Ireland Limited, a company of the Meta group. No data goes to Meta before you click the
> link. When you use WhatsApp, Meta processes your data under its own privacy policy, also outside the European Union. We use your number, your profile name
> and your messages only to answer you. Please do not send confidential drawings through WhatsApp; use our quote form for them. You can also reach us by e-mail.

Open for the lawyer: legal basis (steps before a contract, or legitimate interest), how long chats are kept on the telephone, the data processing terms of the WhatsApp Business
app, access of the app to the address book of the telephone, and whether the name of the Meta company is still correct (written from general knowledge, not checked).
