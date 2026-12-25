# Draft: publisher declaration for the quote tool for AI assistants

Draft for the owner (roadmap WP 9.2). **Nothing was sent, registered or submitted anywhere, and no account was created.** Whether
Autodesk's marketplace accepts a tool like this one is not known; the first step is to ask. The facts below describe the code.
The machine-readable description is `ai-quote-tool-manifest.json` beside this file; a test keeps its tool equal to the code.

## Question to the marketplace (to be sent by the owner)

> We are a manufacturer of custom parts in Heraklion, Greece. We run a public endpoint of the Model Context Protocol (Streamable
> HTTP, no sign-in) with one tool, "request_quote". An AI assistant can send us a request for quotation for its user after the user has
> agreed. A person answers every request; the tool returns a request number and no price. Do you list such an endpoint, and if yes:
> which form, which review, and which requirements for sign-in, privacy and support apply?

## Declaration

| Point | Answer |
|---|---|
| Publisher | MICRONS HUB DV Ε.Ε., Industrial Area, Street B 4, 71601 Heraklion, Crete, Greece; VAT EL803129638; info@micronshub.eu |
| What it does | Takes one request for quotation: e-mail address, description, quantity, and if given material and a link to a file |
| What it does not do | No price, no order, no contract, no newsletter, no reading of files or of the user's program, no other tool |
| Reads or changes data of the user | No. It only receives what the assistant sends |
| Agreement | The description tells the assistant to show the user what will be sent and to ask first. We cannot check that it does |
| Where data goes | Microns Hub, stored with the hosting service Cloudflare; a notice goes to our own mailbox (mail service Resend) and phone (Telegram) |
| Sign-in | None. Limits per connection and per day protect it |
| AI on our side | None reads such a request by itself. If a person later has a quote prepared, the text can go to our AI service as marked data |
| Files | A link is stored as text; no program of ours opens it |
| Cost | Free |
| Privacy policy | https://www.micronshub.eu/en/privacy-policy (the paragraph of `../privacy-ai-quote-tool.md` must be in it first) |
| Support | info@micronshub.eu |

## Open for the owner

- Read the current terms of the marketplace and sign nothing that promises an answer time, a certificate or an availability.
- Name a person who answers questions of the reviewers.
- Pictures and a logo, if they are asked for.
