# Draft: listing of the Fusion add-in in Autodesk's marketplace

Draft for the owner. Nothing is submitted. Statements follow `docs/rebuild/FACTS.md` (F-17 direct manufacturer, F-18 quote within 24 hours, F-19 no certificates).

**Title:** Get a manufacturing quote for CNC and sheet metal parts, by Microns Hub

**Short description:** Send a component from Fusion to Microns Hub and ask for a quote in your browser, with the STEP file and the flat pattern already attached.

**Description**

> Ask for a quote without exporting and uploading by hand. Select a component, check what will be sent, and confirm. Your browser opens the quote form of Microns
> Hub with the files attached. Add quantity, material and finish, and send your request.
>
> - The component goes as a STEP file; a flat pattern is added as a DXF file in millimetres.
> - Before anything is sent you see the name and size of every file and the address. Cancel, and nothing leaves your computer.
> - You need no account at Microns Hub to send the files.
> - Files without a request are deleted from our server after one day.
> - Messages in 14 languages: English, German, French, Spanish, Italian, Dutch, Polish, Portuguese, Swedish, Danish, Finnish, Norwegian, Hungarian and Czech.
>
> Microns Hub is a direct manufacturer: we make your parts ourselves in Heraklion. You get a quote within 24 hours. CNC machining, sheet metal, 3D printing and injection moulding.
>
> Limits: up to 20 MB together. Fusion exports the whole component, also when you select one body. An internet connection is needed. The add-in calculates no price in Fusion.

**Keywords:** quote, CNC machining, sheet metal, laser cutting, bending, 3D printing, injection moulding, manufacturing, STEP export, DXF flat pattern, custom parts

**Version notes 1.0.0:** First version.

**Fields:** type add-in; Windows and macOS; free; website https://www.micronshub.eu; support https://www.micronshub.eu/en/contact; privacy policy
https://www.micronshub.eu/en/privacy-policy (only after the text in `privacy.md` is there); help page `Contents/help.html`.

**Pictures to take** (from Fusion after the test, with a part of your own; no drawn or generated pictures):

1. The button in the Add-Ins panel.
2. The dialog with a selected component.
3. The question with file names, sizes and address.
4. The quote form in the browser with the files attached.
5. A sheet metal part with its flat pattern beside the question that names STEP and DXF.

A short video of steps 1 to 4 is optional. The icon of the package is a simple drawing; Autodesk may ask for a larger one.

**Before you submit:** `docs/roadmap/FUSION-TEST.md` is done; the flag `site.addin_handover` is on and stays on; every further submission needs a higher version number
(manifest, `PackageContents.xml`, `lib/handover.py`; the build refuses different ones). Autodesk builds the final package from the files and tests it. Read the publisher agreement: it goes before
the public guidelines and could not be read without an account. If the bend rules are added later, name them here only then.
