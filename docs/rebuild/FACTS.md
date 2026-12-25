# Claims found in the site content: owner to confirm

Rule 8: nothing in this list is shipped as new copy until the owner marks it "confirmed".
Fill in the last column with confirmed / remove / reword (and the correct value).

| # | Claim as found | Where | Owner decision |
|---|---|---|---|
| F-01 | "Direct from the Manufacturer. No Middlemen. No Markups." | home hero (`HeroSection.tsx`, home `content_pages` row) | **confirmed 13 Dec 2026: Microns Hub is a direct manufacturer** (positioning M-07 decided). "No middlemen" wording may be used; "No markups" still to confirm |
| F-02 | "our ISO-standard facility in the EU" | home hero | **remove** (owner, 15 Dec 2026: Microns Hub holds no ISO, AS, IATF or other certificate) |
| F-03 | "We operate a vetted European supplier network rather than a single in-house workshop" (contradicts F-01, F-02; manual item M-07) | home body | **remove** (owner, 13 Dec 2026: direct manufacturer) |
| F-04 | Lead time 3 to 9 working days | home page | |
| F-05 | Lead time 3 or 5 days | service pages | |
| F-06 | Standard 2-3 weeks, Express 1-2 weeks, Urgent 3-7 days | quote form | |
| F-07 | 1 to 3 weeks | quote FAQ | |
| F-08 | 4 to 9 days | Organization JSON-LD | |
| F-09 | "5 Certifications" and the certifications essay | home numbers block, About | **remove** (owner, 15 Dec 2026: no certificate of any kind) |
| F-10 | "14 Languages / 11 Industries / 1 Engineer" | home numbers block | |
| F-11 | "Translation quality is reviewed by native-speaking engineers before publication" | blog index | |
| F-12 | "Hundreds of technical articles" | blog index | |
| F-13 | "We reply within one working day" (used on the new success page and confirmation e-mail) | `QuoteSuccess.tsx`, `rfq-notify.ts` | |
| F-14 | "no account needed" | quote popup | now true (Phase 1) |
| F-15 | Customer logos Boeing, Tesla, Medtronic, Siemens, Shell, Samsung | `public/lovable-uploads` (used by the old trusted-by strip) | |
| F-16 | Accepted CAD formats IGES, DWG, SolidWorks, Parasolid | site copy | now accepted as uploads (Phase 1); preview only for STEP, STL, OBJ |

Positioning (M-07) is decided: direct manufacturer. The lead-time table (M-09) is still open.

## Confirmed by the owner on 15 December 2026 (SEO work order v2, `docs/seo-audit-2026-12-15/PROMPT.md` section 0.3)

| # | Fact | Status |
|---|---|---|
| F-17 | Parts are made in Heraklion. "Direct manufacturer" wording stays everywhere, as one sentence: "Microns Hub is a direct manufacturer: we make your parts ourselves in Heraklion." | **confirmed** |
| F-18 | A quote within 24 hours is a standing promise and may be stated (template call-to-action and quote page; not repeated inside article bodies). | **confirmed** |
| F-19 | Microns Hub holds **no** ISO, AS, IATF or other certificate. No copy may state or imply one (no "ISO 9001-certified", "AS9100-compliant", "IATF 16949 approved" or similar about Microns Hub, in any language). Naming a standard neutrally ("ISO 2768 general tolerances") is allowed. | **confirmed** |

## Waiting for the owner (roadmap WP 2.5, `docs/roadmap/drafts/nda.md`)

| # | Fact | Status |
|---|---|---|
| F-20 | "We treat your files as confidential." Shown only while `quote.nda` is on and its setting "Show the confidentiality sentence" is ticked. | pending |
| F-21 | Number of days after which files of a request are deleted (decision D-6). No page names a period until then. | pending |
| F-22 | Which quality documents can be supplied with an order, and at what price (decision D-9). Named only while `quote.quality_docs` is on, and only those ticked there. The material document is the material supplier's own; no type, standard or accreditation is named. | pending |
| F-23 | The number of the call button (`site.call_button`) as `telephone` in the structured data. Until confirmed it is shown on the page only. | pending |
