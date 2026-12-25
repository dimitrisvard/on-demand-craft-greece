# Draft: privacy text for the quote tool for AI assistants

Draft for the owner and a lawyer (roadmap WP 9.2). Nothing here is on the website. The privacy policy needs the text before the flag
`site.ai_quote_tool` is switched on.

## What the code does

| Data | Where | Kept |
|---|---|---|
| E-mail address, description, quantity, material, link to a file | as a quote request, marked "Sent through an AI assistant" | like every request |
| Hash of the request (to recognise the same one sent twice), keyed hash of the network address of the caller that changes every day, day, number of the request | table `assistant_requests` | 30 days |

The caller is normally a server of the AI service, not the user. No mail goes to the address until a person answers. The link is never
opened by a program. No consent to news is asked for or stored. The AI service has the conversation under its own terms; we have no
influence on that and get nothing of it but the five values.

## Text for the privacy policy (English master, for review)

> **Requests through an AI assistant.** An AI assistant you use can send us a quote request for you: your e-mail address, the description,
> the quantity and, if you give them, the material and a link to a file. It is told to show you these and to ask you first. We use them to
> answer your request, like a request sent with our form. To prevent misuse we keep for 30 days a code calculated from the request and one
> calculated from the network address of the assistant's server. If somebody sent a request with your address without your knowledge,
> write to us and we delete it.

Open for the lawyer: information of a person whose address was given by a third party (Art. 14 GDPR), legal basis, and whether the
first answer must say where the address came from.
