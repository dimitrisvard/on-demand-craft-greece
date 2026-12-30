# Browser test of 29 December 2026: what was fixed, tested and is left for you

Answer to `MICRONS-BROWSER-TEST-RESULT.md` (29 December 2026, 16:36 to 17:21 Athens time, verdict NO-GO). F1 to F4 and the numbers 4.1 to 4.10
are those of that report.

## In short

- All four faults and all ten side remarks that can be solved in code are changed. Two remarks need a decision from you (4.2 and 4.5).
- The 3D viewer is new.
- The flat pattern no longer uses Python. It is calculated in the browser from the exact faces of the CAD file.
- **Ads: not yet.** First repeat the test with `MICRONS-BROWSER-TEST-2.md`. A real upload, a real mailbox and the security check cannot be
  tested by a program.

---

## 1. Faults

| | Fault | Cause | What is different now |
|---|---|---|---|
| **F1** | No file could be uploaded | For a signed-out visitor the server asked the old Amazon storage whether the file name was taken. Amazon refused to answer, and the upload stopped. Staff skip that question, so the test of 28 December worked. | New files depend only on your Cloudflare storage. No earlier customer was found who lost files: since September only the three test requests list attached files. |
| **F2** | Portal link "already used" | The link was **not** used up. Its secret part stood behind a `#` and got lost on the way to the browser. The page then showed the wrong reason. | The secret is in the normal part of the address. Opening the link changes nothing; the button on the page signs in. Four different texts say what is really the matter (cut off, used, expired, valid), in 14 languages. The link still works once and for 7 days. Old links still work. |
| **F3** | "Fit" counted files that were never stored | It counted the names the visitor had chosen. | Only stored files count. Missing ones are the first point under "Missing information", with their names. Old requests are right too. |
| **F4** | Country preset to "Austria" | The form took the country of the internet address. | The field shows "Choose" and must be filled in. The address is no longer asked. |

Also from step 2.1: **the mails now tell the truth about files.** They leave after the last file is stored. If a file fails and the visitor
goes on, the mail leaves at once and names it. If the visitor closes the page, it leaves after 7 to 9 minutes. A request without files is confirmed at once, as before.

## 2. Side remarks

| | Remark | Result |
|---|---|---|
| 4.1 | Failed upload counted as a conversion | A request counts once, at the first stored file, or at once if no file was attached. Never for staff. |
| 4.2 | Two GEMI numbers | One source for all company data. Every PDF now prints `190254227000`, as the legal notice does. **Please confirm that this is the right one.** |
| 4.3 | Quote mail without a portal link | It has a button that opens the quote, where the customer can accept it. |
| 4.4 | 21 working days became 21 calendar days | Orders count working days, without Saturdays, Sundays and Greek public holidays. 21 working days from 29 December 2026 is 29 January 2027. |
| 4.5 | Requests to Google after "Decline" | Before "Accept" and after "Decline" nothing at all goes to Google. `[object Object]` is gone. Google's code no longer runs in the dashboard and on partner pages, where it could see names of customers, and it no longer reads the e-mail address a visitor types. The second Ads account is **not in our code**; it is linked in your Google tag (part A5). |
| 4.6 | Flash of a stripped page on `/it/servizi` | The page arrived without header and menu and got them later. Now the server sends them with the page. Measured movement on that page: from about 0.2 to 0. |
| 4.7 | Old cookies after a refusal | They are deleted, also if "declined" was stored long ago. |
| 4.8 | Flat pattern window too wide | See chapter 4. |
| 4.9 | Raw codes in lead texts | Shown as normal text everywhere, also for stored leads. |
| 4.10 | Small text points | "Aluminium" everywhere in the dashboard, mails and PDFs; quantity 1 is shown; a DXF has "Download the drawing" instead of a 3D button; the contact hint is a whole sentence. |

Found and fixed on the way:

- Pages could show volumes from 1 dm³ up 1,000 times too small.
- The partner's order page could not load 3D files.
- The page of a part in the customer portal showed the files of all parts.
- The link in the small quote window replaced the ad campaign in Google Analytics. An ad click would have counted as "site".
- The weight of "Plastic" was calculated as PLA; titanium grades and acrylic had no weight.
- A customer whose file was lost could have been asked for it twice, and a customer who only pressed "Reorder" could have been asked for old files
  (both only with the switch "missing information" on).
- Two files with the same name in one part counted as one.
- Titles and descriptions of the calculator pages were too long or too short; the daily search check had reported them.

## 3. 3D viewer

Same viewer in the dashboard, the customer portal, the partner pages and the quote form.

- Edges are the true lines of the CAD file, thin and unbroken, not a guess from triangles.
- Neutral metal colour with even light, or the colours of the CAD file. The floor and the grid are gone.
- Section view: axis X, Y or Z, a slider in mm, filled cut faces.
- Real orthographic view, four display styles, standard views, a cube for the direction, zoom to the pointer, touch and keyboard.
- The window uses the whole screen, also on a phone.
- Files are read in the background. The page does not freeze.
- Parts now stand with Z up, as in most CAD programs.

## 4. Flat pattern

**You were right about Python.** The correction of 28 December was never visible to you, because the Python service runs in its own image
and that image waits for your approval. The Python program also guessed from triangles. It is replaced by a new program that runs in your
browser, on the exact faces of the CAD file that the 3D viewer already reads. So there is no service to release, and it is live with the
website.

### What is different

- Button "Flat pattern" on the request and the order page: one drawing with the size, the cut-outs, the bend lines and a bend table.
- You can type your own K-factor. Drawing, DXF and PDF follow.
- "Download DXF": closed contours in mm, true circles and arcs, bend lines and marks on layers of their own, so they are not cut.
- "Download PDF" and "Shop drawing (PDF)": the same numbers as on the screen. The small views of the folded part were mirrored and had
  circles in the wrong place; they are right now.
- The window fits the screen, also on a phone. The broken characters are gone.
- **A pattern is only given out if it passes its check**: one closed outline, every cut-out inside it, nothing overlaps, every edge of the
  model is in the pattern, and its material equals the volume of the model. Otherwise you get a sentence with the reason and no DXF.

### How it was tested

| | Parts | Result |
|---|---|---|
| Your bracket `QA-TEST-bracket.step` | 1 | One closed outline of 153.64 x 60 mm with 3 holes (K 0.44) |
| Test parts whose blank is known from a formula, in the repository | 142: 103 with a blank, 39 that must be refused | All right within 0.001 mm, or refused where they must be |
| Generated parts in the repository, different on purpose: bends, notches, holes, frames, tubes, studs | 840 | 0 wrong |
| Attack by two testers who did not write the program | about 2,500 | They found 12 faults. All are repaired and have a test. |
| Real files of other people, with the author's own flat size | 16 | All equal to 0.001 mm |
| Real files in the real browser window | 31 | None wrong |

### What it refuses, on purpose

- Closed tubes, frames and round lids: they cannot be laid flat.
- Welded parts, studs, standoffs, two sheets on each other.
- Bends drawn as sharp corners without a radius. Give the bend a radius in the CAD file.
- Embossed or drawn shapes and louvres.
- Cut-outs drilled at an angle across a bend, and some bent parts whose every edge is rounded.

Cuts without width (slits) and patterns that overlap are shown as a preview without DXF.

### Nesting

The final check of the unfolding also found old faults in the nesting. They are repaired:

- **Turned parts lay in the wrong place in the sheet DXF, partly outside the sheet, while the picture on the screen was right. Please do not
  cut from sheet DXFs that you downloaded from "Nesting Layout" before this release.**
- Small rounded corners, outlines with a gap, splines and blocks of a customer's DXF were read wrongly, without a word. Now the sheet
  holds exactly the contours of the part, or the part is left out and named with the reason.
- Circles were written as 32 straight lines. They are true circles now, and the file says that its unit is mm.
- Two parts with the same name: the pieces of one were missing.
- Marks and countersinks of our own DXF were cut. They are not cut any more. In a customer's DXF, bend lines, engraving and dashed lines
  are not cut either, and a note says so.
- A drawing that can mean two things is not guessed: a frame around the part, bend lines that look like a cut-out, a cut-out with a gap.
  The part is left out with the reason, or a note asks you to look at the picture.
- If a customer's DXF cannot be used and the part also has a STEP file, the flat pattern of the STEP file is taken, and a note says so.
- The window says how many parts are not in the result, so that nobody buys too little material.

### Good to know

- A STEP file with several bodies: choose the body in the window.
- Sheets with many holes take long: 1,000 holes about 20 to 45 seconds, 3,000 holes more than 2 minutes. After 3 minutes the window stops
  and says so.
- Old patterns that an earlier nesting saved may be wrong. They stay in the store, but the dashboard, the customer, the partner, a reorder
  and the nesting no longer use them.
- Automatic quotes are off. When you switch them on: a bent part that has only a STEP file goes to a person for the price, until you
  release the new image of the CAD service. The website does not need that image any more.

---

## What you need to do

### A. Before the ads

| | Step |
|---|---|
| **A1** | Repeat the test with `MICRONS-BROWSER-TEST-2.md`. It asks only for what failed or changed. |
| **A2** | If the page of `RFQ-29122026-1` is still open, press "Try again" there first. |
| **A3** | Confirm the trade register number (GEMI) `190254227000`. If `169893827000` is right, tell me: it is one line. |
| **A4** | Turn the 3D viewer once on your own computer and phone. Here it could only be tested without a graphics card. |
| **A5** | Remove the second Ads account, if it is not yours: Google Analytics, Admin, Data streams, your web stream, "Configure tag settings", "Destinations", `AW-11483442083`. |
| **A6** | In the same place, open "Allow user-provided data capabilities" and switch it off. The site already stops the tag from reading typed addresses; this makes sure of it. |

### B. Decisions and data

| | Point |
|---|---|
| **B1** | **Bend values.** The length of a bent blank depends on the K-factor of your press brake and tools. The values in the program are textbook values: steel 0.44, stainless steel, copper and brass 0.35, aluminium 0.33. Your 3 mm bracket is 153.64 mm long with 0.44 and 153.36 mm with 0.38. Bend one test strip per material and thickness, or ask your workshop, and send me the values. Until then type the right value into the field "K-factor"; picture, DXF and PDF follow. |
| **B2** | The GitHub repository is **public**. I recommend making it private (GitHub, Settings, General, Danger Zone). The reason is in my message to you. |
| **B3** | The privacy policy does not name Google Analytics and Google Ads; the cookie policy does. The text is in your database, so please have it completed. |
| **B4** | Google Analytics will show fewer visits than before, because only visitors who press "Accept" are counted. |
| **B5** | The offer PDF always says 21 working days, also when the customer chose "express" or "urgent". Should it name the chosen time? |
| **B6** | Partners who have "production" rights see the price the customer pays on their order page. Is that intended? |
| **B7** | Open from the last report: price rules for automatic quotes, new article titles, a photo for 3D printing, your accountant's answer on VAT. |

### C. Test data to delete

In this order: `PO-29122026-1`, `RFQ-29122026-1`, the customer `QA-TEST Company`, then `PO-28122026-1`, `RFQ-28122026-1`, `RFQ-28122026-2`.

## Test results

| Suite | Result |
|---|---|
| Back office server | 6,430 passed, 24 skipped as always |
| Website server | 3,230 passed |
| Shared program parts, with the unfolding | 4,390 passed, 2 skipped as always |
| Dashboard, portal and form | 927 passed |
| Nesting | 46 passed |
| Other scripts | 80 passed |

The nesting was also checked with 2,400 random DXF files whose right shape is known: all 1,388 good ones are read exactly, and no wrong
result comes without a note.

**Not tested here:** a real upload with the real security check, real mail delivery, the page with a real graphics card, Safari, Firefox and a real phone.

## Known limits

- A sheet with several hundred holes takes up to about half a minute to open in 3D, one with thousands of holes minutes. The page stays usable meanwhile.
- The links for a new password and for confirming an account had the same weakness: a mail filter that opens them used them up. **Fixed on
  30 December 2026** in the way of the portal link: opening the link shows a page, only its button uses the link up.
- On the partner's order page the buttons for the zip and for "Production documents" did nothing. Since 30 December 2026 the zip works and
  "Production documents" is gone, because no such document is stored.
