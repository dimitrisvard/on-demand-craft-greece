# Draft: calls from the browser, consent and privacy text

Draft for the owner and a lawyer. Nothing here is on the website. The privacy policy needs the text before calls from the browser are offered (flag
`site.call_button`, setting `browser`). What happens in the call itself is in `privacy-phone.md`; both belong together. The number alone (a `tel:` link) needs no new text.

## What the visitor reads before he agrees (English; the other 13 languages: `mh_call_consent` in `src/locales`)

> Our AI assistant answers, not a person. It speaks English, German, Italian and Greek.
> The call runs through Twilio, a telephone service from the USA, which receives your voice and your IP address. Before that, Cloudflare
> checks that you are not a robot. Nothing is sent until you agree; your browser then asks for the microphone.
> Button: "Agree and call"

The assistant then speaks its opening sentence and asks for permission to record, as on the telephone.

## What is processed

| Data | Where | How long |
|---|---|---|
| Voice, network address, technical data of the browser and of the quality of the call | Twilio | to be checked at Twilio |
| Result of the check against robots | Cloudflare Turnstile, only after the click | to be checked at Cloudflare |
| Keyed hash of the network address and the day (for the limits), a random name for the call, times | table `phone_web_grants` | 2 days |
| The call: as in `privacy-phone.md`, without a number, marked as coming from the website | table `phone_calls` | 180 days |

No cookie is set by our code for this. Whether the services store something in the browser must be checked in the test call.

## Text for the privacy policy (English master, for review)

> **Calls from the browser.** On our website you can call our AI assistant with the microphone of your device. This starts only after you agree. We then use
> Cloudflare Turnstile to check that you are not a robot, and Twilio (USA) to carry the call; both receive your IP address, Twilio also your voice. We keep a
> pseudonym of your IP address for two days to limit the number of calls. For the call itself, the section "Telephone assistant" applies. If you do not agree,
> you can call our number or write to us.

Open for the lawyer: consent (Art. 6(1)(a) GDPR) or steps before a contract as the legal basis, access to the device (section 25 TDDDG in Germany), transfer to
the United States, whether the agreement must be stored as proof (today it is not).
