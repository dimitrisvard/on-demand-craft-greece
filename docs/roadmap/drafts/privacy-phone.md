# Draft: telephone assistant, permission to record and privacy text

Draft for the owner and a lawyer. Nothing here is on the website. The privacy policy needs the text before the flag
`agent.voice` is switched on. The periods are decision D-6 of `docs/roadmap/PLAN.md` (30 and 180 days, not confirmed by a
lawyer yet). If they change, change `RECORDING_DAYS` and `CALL_DAYS` in `workers/ops/src/phone/recording.ts`,
`CALL_RETENTION_DAYS` in `workers/shared/src/data/rpc/phone.ts`, the sentence on the page `src/components/rfq/PhoneCallList.tsx`
and the lifecycle rules of the bucket with them.

## The opening sentence (id `opening_v1`)

The first thing every caller hears. It cannot be interrupted by speaking. The assistant cannot be switched on until this
id is entered in its settings; that is the approval. Another wording gets another id.

- **English**
  - Opening: "Hello, this is the AI assistant of Microns Hub, I take written notes of our call, and I would like to ask: may I also record it? Please say yes or no."
  - When the answer was not understood, once: "I did not understand that. May I record this call? Please say yes or no."
- **German**
  - Opening: "Guten Tag, hier spricht der KI-Assistent von Microns Hub, ich mache schriftliche Notizen zu unserem Gespräch und möchte Sie fragen: Darf ich es auch aufzeichnen? Bitte sagen Sie Ja oder Nein."
  - When the answer was not understood, once: "Das habe ich nicht verstanden. Darf ich dieses Gespräch aufzeichnen? Bitte sagen Sie Ja oder Nein."
- **Italian**
  - Opening: "Buongiorno, sono l’assistente di intelligenza artificiale di Microns Hub, prendo appunti scritti della nostra conversazione e vorrei chiederle: posso anche registrarla? Risponda sì o no, per favore."
  - When the answer was not understood, once: "Non ho capito. Posso registrare questa chiamata? Risponda sì o no, per favore."
- **Greek (to be checked by a native speaker)**
  - Opening: "Γεια σας, είμαι ο βοηθός τεχνητής νοημοσύνης της Microns Hub, κρατάω γραπτές σημειώσεις από τη συνομιλία μας και θα ήθελα να σας ρωτήσω: μπορώ και να την ηχογραφήσω; Παρακαλώ πείτε ναι ή όχι."
  - When the answer was not understood, once: "Δεν το κατάλαβα. Μπορώ να ηχογραφήσω αυτή την κλήση; Παρακαλώ πείτε ναι ή όχι."

What follows: only a clear yes starts the recording. "No", an unclear answer twice, or silence: the call goes on without a recording. A caller
who later says that he does not want it is asked nothing more: the recording is stopped and deleted.

**For the lawyer, Germany first:** recording the spoken word of a call without permission is a criminal offence there
(§ 201 StGB). Is the spoken yes at the start enough, with the written note of it (time and answer)? Is one sentence about the
written notes enough, or do these need a yes as well? The assistant takes notes in every call; a caller who does not want that can only hang
up. Is the sentence enough to say that it is an AI? The same questions for Greece, Austria, Switzerland and Italy.

## What the code does

| Data | Where | Kept |
|---|---|---|
| Speech of the caller | turned into text by the telephone service during the call; we get only the text | not kept by us; what the telephone service keeps must be checked in its terms |
| Recording, after a clear yes | the telephone service until the call is over, then our private storage | 30 days; at the telephone service deleted after it was copied |
| Notes: everything that was understood and answered, with e-mail addresses and telephone numbers in questions replaced where a program recognises them | private storage | 180 days |
| Calls that were refused because too many came in one hour: number, language, time | table `phone_calls` | 180 days |
| Number of the caller, language, start and length, answer to the question for permission, name, company, part, quantity, e-mail address if given, summary | table `phone_calls`; staff read it in the RFQ inbox | 180 days |
| Counters against misuse | with a keyed hash of the number | with the call |
| Telegram message to the owner | shortened number (first three and last two characters), language, minutes; no name, address or word of the call | in Telegram |
| Cost, model and result of an answer, without text | `agent_runs` | as every AI run |

The questions (without the answers to the fixed questions) are also a source of topics for our articles, once a week, when the owner has
switched that on (value `topics` of the flag `agent.content_daily`): a question that holds the caller's name, company or address is left out, every word our own articles do not use is
masked, and only then it goes to Anthropic. The card with the proposed title shows how often something was asked, not the words.

A caller who wants a quote gets one e-mail with a link, to the address he spelled and confirmed. It contains nothing he said.

Services that receive data: Twilio (telephone line, speech to text and back, with the speech services Twilio uses for
it, for example Google and Deepgram), Cloudflare (hosting, storage), Anthropic (writes the answer to a question from the question, the earlier questions
of the call and published page texts. It does not get the number, nor the answers to the questions for name, company, part, quantity and address. It does get
whatever a caller says inside a question, so also a name or a company; e-mail addresses and telephone numbers there are replaced where a program recognises them), Resend (the e-mail), Telegram (the message above). Storage periods, places and contracts of each must be checked.

The assistant takes no decision about the caller, names no price and no date, and never calls anybody.

## Text for the privacy policy (English master, for review)

> **Telephone assistant.** Calls to our assistant's number are answered by an AI, a computer program that can make mistakes. It
> turns your words into text and takes written notes of the call, which we keep for 180 days together with your number and
> the details you give, to answer you and to prepare a quote. We record the call only if you say yes at the start; you can take that back during the call or
> later. Recordings are deleted after 30 days. If you give an e-mail address and confirm it, we send one message with a link for your drawing to it.
> A question you ask is passed on word for word to write the answer, so please leave personal details out of it. We also look at
> questions, without names and contact details as far as a program recognises them, to choose topics for our articles.
> For this we use service providers for the telephone line and speech recognition (Twilio), for hosting (Cloudflare), for writing
> answers (Anthropic) and for e-mail (Resend). If you do not want this, please write to us instead of calling.

Open for the lawyer: legal basis (steps before a contract or legitimate interest for the notes; consent for the recording),
transfer to the United States, how a caller asks for deletion (the number finds the call; a hidden number needs the time of it).
