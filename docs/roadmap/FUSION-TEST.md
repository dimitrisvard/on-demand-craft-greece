# Test of the Fusion add-in (roadmap WP 10.6)

Ten steps for the owner, on Windows and, if possible, on a Mac. The add-in was built without Fusion; only this test shows that it works. Note for each
step: works, or what you saw instead (a picture helps).

**Before:** the website is deployed and the flag "Files from the Fusion add-in" is on (Settings, Automation flags). Build the package with
`python3 apps/fusion-addin/build.py`, or ask for the zip file. Use a test part, no part of a customer. Step 7 creates a real request: write "Test" into the notes.

| # | Do | Expect | Windows | Mac |
|---|---|---|---|---|
| 1 | Unpack the zip. Put the folder `MicronsHubQuote.bundle` into `%appdata%\Autodesk\ApplicationPlugins` (Windows) or `~/Library/Application Support/Autodesk/ApplicationPlugins` (Mac). Start Fusion. | No message at start. Utilities, Add-Ins shows "Get a quote from Microns Hub" with an icon. The button "Add Microns Hub bend rules" is not there. If nothing shows: Scripts and Add-Ins, plus sign, choose the folder `Contents`, Run. Note which of the two worked. | | |
| 2 | Press the button. | A small dialog: selection, language, a text and the link "Privacy policy", which opens the page. The language is the one of Fusion; Dutch, Swedish, Danish, Finnish and Norwegian can be chosen. | | |
| 3 | Select a component of a simple part, press OK. In the question press **Cancel**. | The question names one STEP file, its size, the component and https://www.micronshub.eu. After Cancel no browser opens and nothing is sent. | | |
| 4 | The same, press **OK** in the question. | Fusion stays usable. The browser opens the quote form in the chosen language, "Your part from Fusion is attached", with the STEP file. | | |
| 5 | Reload the page. Then copy the address of the form into another browser. | The file is still there after the reload. The other browser shows an empty form. | | |
| 6 | A sheet metal part with a flat pattern: select one **body** of a component with two bodies, one of them hidden. | The question names a STEP and a DXF file and says that the whole component is sent. Open both files from the form's request later (step 7): is the DXF in millimetres and true to size? Is the hidden body in the STEP file? Note it. | | |
| 7 | Fill in the form and send it. | The request in the dashboard has both files and the source `fusion_addin`. | | |
| 8 | Switch the network off and send again. Then on again, with the flag off (wait two minutes). | "There is no connection to www.micronshub.eu", then "Sending from Fusion is not available at the moment", each with the offer to open the quote form. No crash. | | |
| 9 | Look into the folder for temporary files (`%temp%`, on a Mac `echo $TMPDIR` in Terminal). Then stop the add-in in Scripts and Add-Ins and run it again. | No folder `micronshub-...` is left. The button goes and comes back once, not twice. | | |
| 10 | Start time: set the environment variable `APPLOG_FOR_PERFORMANCE=yes`, start Fusion, open the newest `AppLogFile...log` (Windows: `%localappdata%\Autodesk\Autodesk Fusion 360\<ID>\logs`) and search for "ran script". | Autodesk asks for less than 0.005 seconds. Note the number. | | |

**If step 4 says "could not be checked":** the Python in Fusion found no certificates, or a company firewall opens the connection. Note the computer; do not
look for a way around the check. **If it says that the server is busy or sending is not available with the flag on:** the bot protection of the website may stop
the add-in; note the time, it can be found in Cloudflare under Security, Events.

**Later, after your own bend values (C38):** build the package again. Then the second button exists. Make a design with a sheet metal rule in millimetres, press it,
choose a material, and compare one new rule with the table: thickness, bend radius and K-factor, for example 2 mm must be 2 mm, not 20 or 0.2. Press it again: "Rules added: 0".
Your own rules must be unchanged.
