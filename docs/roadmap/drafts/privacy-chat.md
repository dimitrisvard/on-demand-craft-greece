# Draft: privacy text for the website assistant

Draft for the owner and a lawyer. Nothing here is on the website. The privacy policy needs the text before the flag
`agent.chat` is switched on; the retention period is decision D-6 of `docs/roadmap/PLAN.md` (180 days, not confirmed by
a lawyer yet). If the period changes, change `CHAT_RETENTION_DAYS` in `workers/shared/src/data/rpc/chat.ts` with it.

## What the code does

| Data | Where | Kept |
|---|---|---|
| Questions and answers, language, address of the page, time | tables `chat_sessions`, `chat_messages` | 180 days after the conversation started, then deleted by a job that runs every 10 minutes, also with the assistant off |
| E-mail addresses and telephone numbers typed into a question | the code looks for them and replaces what it recognises by "[e-mail]" and "[phone]" before the text is stored or sent to the AI service. This is never complete: a number in words or in an unusual form stays in the text | recognised ones: not kept; others: 180 days with the text |
| Names and other details typed into a question | are not looked for; stay in the text | 180 days |
| E-mail address given for contact, after the visitor's yes, with the version of the text and the time | `chat_sessions`; staff read it with the questions on the dashboard page of the leads | 180 days with the conversation |
| That a contact was given: language and page, no address | `lead_attribution`, `business_events` | as every lead |
| Questions, as a list without session or contact | read by staff on the Auto-Blog page to choose new article topics; addresses and numbers are looked for a second time | as the conversation |
| Network address | a keyed hash that changes every day, for the limits (`chat_limits`); the address itself is not stored | 1 to 2 days |
| Key of the conversation | in the visitor's browser; the server stores only its hash | with the conversation |
| Cost, model and result of an answer, without text | `agent_runs` | as every AI run |

With the switch "Look up companies and score leads" on, the part after the @ of an address given for contact goes to the
company data service as well, after the visitor's yes; see `company-lookup.md` for the text about it. The score is deleted
with the conversation.

Services that receive data: Cloudflare (hosting, search, the check against robots, passing on to the AI service without
storing the text) and Anthropic (writes the answer from the question, the earlier messages of the same conversation and
published page texts). The terms and storage periods of Anthropic for API requests must be checked by the lawyer.

The assistant takes no decision about the visitor and cannot read orders, prices or customer data.

## Text for the privacy policy (English master, for review)

> **Website assistant.** On some pages you can ask an AI assistant questions about manufacturing. It is a computer
> program and can make mistakes. We process your question, the page you are on and the language to answer you and to
> improve our pages. A program tries to recognise e-mail addresses and telephone numbers and to remove them from the
> text; it cannot recognise all of them. Please do not type personal or confidential information. To write the answer, the text of the conversation is sent to our service provider Anthropic
> through Cloudflare. We delete conversations 180 days after they start. To prevent misuse, Cloudflare Turnstile checks
> that you are not a robot, and we count questions with a code calculated from your network address, which we delete
> after two days at the latest. If you leave your e-mail address and agree, we use it to answer your question.

Open for the lawyer: legal basis (answering a question: steps before a contract or legitimate interest; contact: consent),
transfer to the United States, how a visitor asks for deletion (the e-mail address given for contact finds the
conversation; without it only the browser's key does).

## Text beside the contact field (WP 3.3)

The browser sends the version of the text it showed as `contact.text`. Never reuse a version for a changed text.

- `chat_contact_v1.en`: "Yes, Microns Hub may use this e-mail address to answer my question. I can withdraw this at any time."

The contact step is hidden until the owner chooses this text in the dashboard (Agent switches, "Website assistant"), and in every language
that has none. Texts in code: `workers/shared/src/business/chat-contact.ts`.

The other 13 languages are translated when the owner has approved the English text.
