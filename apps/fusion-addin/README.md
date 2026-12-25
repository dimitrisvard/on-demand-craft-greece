# Fusion add-in "Get a quote from Microns Hub" (roadmap WP 10.6)

Exports a component, asks, sends it to www.micronshub.eu and opens the quote form with the files. It does no geometry work. State: needs the owner's test in Fusion
(`docs/roadmap/FUSION-TEST.md`).

| Path | What |
|---|---|
| `MicronsHubQuote/MicronsHubQuote.py` | start and stop: buttons and events only |
| `MicronsHubQuote/lib/quote_command.py` | dialog, export, question, upload in a second thread, browser |
| `MicronsHubQuote/lib/handover.py` | HTTPS to the fixed host; the contract is `workers/shared/src/business/addin-handover.ts` |
| `MicronsHubQuote/lib/bend_command.py`, `bend_rules.py` | "Add bend rules"; exists only in a package built with the workshop's values |
| `MicronsHubQuote/lib/i18n/` | texts, one file per language |
| `PackageContents.xml`, `build.py` | the `.bundle` zip: `python3 apps/fusion-addin/build.py` writes it to `dist/` (not committed) |
| `tests/` | unittest with a stand-in for Fusion (`tests/stub/adsk`); run by `npm run test:node`, needs Python 3 only |

Only Python's standard library, as shipped with Fusion. A new version number goes into the manifest, `PackageContents.xml` and `lib/handover.py`.
