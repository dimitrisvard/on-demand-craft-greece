# Claims found in the site content: owner to confirm

Rule 8: nothing in this list is shipped as new copy until the owner marks it "confirmed".
Fill in the last column with confirmed / remove / reword (and the correct value).

| # | Claim as found | Where | Owner decision |
|---|---|---|---|
| F-01 | "Direct from the Manufacturer. No Middlemen. No Markups." | home hero (`HeroSection.tsx`, home `content_pages` row) | **confirmed 13 Dec 2026: Microns Hub is a direct manufacturer** (positioning M-07 decided). "No middlemen" wording may be used; "No markups" still to confirm |
| F-02 | "our ISO-standard facility in the EU" | home hero | |
| F-03 | "We operate a vetted European supplier network rather than a single in-house workshop" (contradicts F-01, F-02; manual item M-07) | home body | **remove** (owner, 13 Dec 2026: direct manufacturer) |
| F-04 | Lead time 3 to 9 working days | home page | |
| F-05 | Lead time 3 or 5 days | service pages | |
| F-06 | Standard 2-3 weeks, Express 1-2 weeks, Urgent 3-7 days | quote form | |
| F-07 | 1 to 3 weeks | quote FAQ | |
| F-08 | 4 to 9 days | Organization JSON-LD | |
| F-09 | "5 Certifications" and the certifications essay | home numbers block, About | |
| F-10 | "14 Languages / 11 Industries / 1 Engineer" | home numbers block | |
| F-11 | "Translation quality is reviewed by native-speaking engineers before publication" | blog index | |
| F-12 | "Hundreds of technical articles" | blog index | |
| F-13 | "We reply within one working day" (used on the new success page and confirmation e-mail) | `QuoteSuccess.tsx`, `rfq-notify.ts` | |
| F-14 | "no account needed" | quote popup | now true (Phase 1) |
| F-15 | Customer logos Boeing, Tesla, Medtronic, Siemens, Shell, Samsung | `public/lovable-uploads` (used by the old trusted-by strip) | |
| F-16 | Accepted CAD formats IGES, DWG, SolidWorks, Parasolid | site copy | now accepted as uploads (Phase 1); preview only for STEP, STL, OBJ |

Positioning (M-07) is decided: direct manufacturer. The lead-time table (M-09) is still open.
