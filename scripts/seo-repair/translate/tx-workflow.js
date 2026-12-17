export const meta = {
  name: 'translate-articles',
  description: 'Translate repaired English articles with Sonnet agents through the pipeline translation code, then review a sample',
  phases: [
    { title: 'Translate', detail: 'one Sonnet agent per group of jobs, answering the pipeline prompts in files' },
    { title: 'Retry', detail: 'a fresh agent for jobs that did not finish' },
    { title: 'Review', detail: 'a Sonnet reviewer compares a sample with the English text' },
    { title: 'Fix', detail: 'a Sonnet agent corrects the major and critical issues the reviewer found' },
  ],
}

const W = args.work
const STEP = args.step
const run = (lang, tid) => `cd /home/user/on-demand-craft-greece && SEO_REPAIR_WORK=${W} node ${STEP} ${lang} ${tid}`

const JOBS_SCHEMA = {
  type: 'object',
  properties: {
    jobs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          lang: { type: 'string' },
          tid: { type: 'string' },
          status: { type: 'string', enum: ['done', 'problems', 'failed'] },
          detail: { type: 'string' },
        },
        required: ['lang', 'tid', 'status', 'detail'],
      },
    },
  },
  required: ['jobs'],
}

const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    reviewed: { type: 'array', items: { type: 'string' } },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          lang: { type: 'string' },
          tid: { type: 'string' },
          severity: { type: 'string', enum: ['critical', 'major', 'minor'] },
          kind: { type: 'string' },
          english: { type: 'string' },
          translation: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['lang', 'tid', 'severity', 'kind', 'explanation'],
      },
    },
    overall: { type: 'string' },
  },
  required: ['reviewed', 'issues', 'overall'],
}

function translatorPrompt(jobs) {
  const list = jobs.map((j, i) => `${i + 1}. language ${j.lang}, article ${j.tid}\n   command: ${run(j.lang, j.tid)}`).join('\n')
  return `You are the translation model of a content pipeline for Microns Hub, a precision manufacturer (CNC machining and sheet metal) in Heraklion, Greece. The pipeline's own code runs the translation; you only answer the prompts it writes, in files.

JOBS (do them in this order):
${list}

FOR EACH JOB, loop:
1. Run its command with Bash. The LAST line printed tells you what to do:
   - "ANSWER <kind> <prompt file> <answer file>": Read the whole prompt file and follow it exactly. Write your answer with the Write tool to the answer file. The file holds only the answer in the exact format the prompt asks for (no code fences, no comments, nothing before ===TITLE=== or after ===END===). Then run the command again.
   - "FIX <answer file>" followed by lines starting with "- ": your answer breaks a rule named in those lines. Read the answer file, fix every named problem (Edit tool, or rewrite the file with Write), and run the command again.
   - "DONE <file>": the job is finished. Go to the next job.
   - "PROBLEMS <file>" followed by lines: the job finished but a result check failed. If a line says what to change in an answer, change it and run again; otherwise report the lines as the job's detail with status "problems".
2. A job usually needs one main answer, sometimes followed by table-cell answers (kind "table"). Never stop a job halfway: keep looping until DONE or PROBLEMS.

HOW TO TRANSLATE (kind "main"):
- Write as a native technical writer of the target language for engineers and buyers: natural sentences, the established technical terms of that language (for example the usual name of a process, a defect or a test), consistent terms across the article.
- Translate EVERY sentence: every paragraph, list item, heading, figure caption, FAQ question and answer. Do not shorten, summarise, add or explain. The checker compares length, tags, numbers and leftover English words.
- Keep every HTML tag exactly in place: the same number of <p>, <h2>, <h3>, <ul>, <ol>, <li>, <figure>, <figcaption>, and keep <strong>, <em>, <code>, <sup>, <sub> around the matching words. Keep entities such as &amp; and &nbsp; valid.
- Keep every link tag <l1>...</l1>, <l2>...</l2> exactly once, opened and closed, around the matching words; you may move it with its words inside the same sentence. Never nest or empty one; never add an address.
- Keep every placeholder comment exactly as written: <!--TABLE_0-->, <!--SVG_0--> and so on (each once).
- Keep "Microns Hub", standard designations (ISO 2768-1, EN 10088-3, ASTM B209, NADCA ...), alloy and grade names, part numbers and units exactly. Keep every number; write decimals and thousands the way the target language does (for example 0,05 mm in German).
- SLUG: lowercase ASCII words of the translated title joined by hyphens, accents removed (ä -> a, ø -> o, ł -> l, ß -> ss), no other characters.
- META TITLE: at most 60 characters counting every letter and space: "<topic> | Microns Hub", or the topic alone if it is 49 to 60 characters. Count before you write it.
- META DESCRIPTION: one or two full sentences, 140 to 155 characters, ending with a full stop. Count before you write it.

SELF-CHECK (after writing a main answer, before running the command again): compare your answer once with the English text in the prompt, looking only at technical terms. Each must be the established term of the target language for this meaning, used the same way throughout. Known traps: draft angle (a moulding or casting term, never a word for feed), undercut (a milled or moulded undercut, not a turning operation), GD&T (geometric dimensioning and tolerancing; this is not ISO GPS, keep "GD&T" after the term), design freeze, setup (clamping), stock (raw material, not inventory, where the text means material), burr and deburring, surface roughness Ra, tolerance classes. Fix what you find with Edit, then run the command.

Table-cell prompts (kind "table"): answer with exactly the number of cells the prompt states, separated by lines holding only ---CELL---, no HTML, numbers and units kept.

Do not read or change any other file, and do not run any other command than the job commands. When every job is finished, return one entry per job: status "done" for DONE, "problems" with the reported lines, or "failed" with the reason if you could not finish it.`
}

function reviewPrompt(items) {
  const list = items.map((x) => `- ${x.lang} ${x.tid}: translation ${W}/tx/res/${x.lang}/${x.tid}.json (fields title, content, excerpt, meta_title, meta_description); English ${W}/tx/en/${x.tid}.html`).join('\n')
  return `You review translations of technical manufacturing articles (CNC machining, sheet metal, casting, molding) for Microns Hub, written by another model. For each item, Read the English file and the translation JSON, then compare them paragraph by paragraph.

ITEMS:
${list}

Look for: sentences or list items left out or added; meaning changed; wrong or unusual technical terms where the language has an established term; numbers, units, tolerances, standards or alloy names changed; English left in the text; unnatural or machine-like phrasing a native engineer would notice; title, excerpt, meta title or meta description that misstate the article or read badly; any claim of certification, ISO or AS9100 approval, or in-house casting or molding that the English text does not make.
Do not report: link markup, HTML attributes, tables you cannot compare, or style preferences without a clear error.

Severity: critical = wrong technical meaning or a false claim a reader could act on; major = an omission, a wrong term, or English left in; minor = awkward phrasing. Quote the short English and translated passage for each issue. Do not change any file. Return the reviewed item ids (lang tid), the issues, and an overall verdict per language (one or two sentences each).`
}

const ISSUE_ITEMS = (issues) => issues.map((i, n) => `${n + 1}. [${i.severity}] ${i.lang} ${i.tid}: ${i.kind}. English: "${i.english || ''}" Translation: "${i.translation || ''}". ${i.explanation}`).join('\n')

function fixPrompt(issues) {
  const keys = [...new Set(issues.map((i) => `${i.lang} ${i.tid}`))]
  const files = keys.map((k) => { const [lang, tid] = k.split(' '); return `- ${lang} ${tid}: answers in ${W}/tx/ans/${lang}/${tid}/ (the main answer is the large .txt file, the one that starts with ===TITLE===; small files are table cells); command: ${run(lang, tid)}` }).join('\n')
  return `A reviewer found these problems in translations of technical manufacturing articles. Correct them in the answer files, which are the model answers the pipeline reads. Edit only the words concerned.

PROBLEMS:
${ISSUE_ITEMS(issues)}

FILES:
${files}

For each problem: find the passage in the main answer file (or, for a table cell or figure label, in the small table answer file), and fix it with the Edit tool. Where a wrong term recurs, fix it everywhere in that article, keeping the grammar right (case endings, articles, plural). Do not touch link tags <lN>, placeholders, HTML tags, delimiters or numbers. A reviewer can be wrong: if a suggestion would make the text wrong, leave it and say why.
Then run the article's command until its last line starts with DONE. If it prints FIX, correct the named problem and run it again.
Return one entry per article: status "done" if it ends with DONE, otherwise "problems" or "failed", and in detail list what you changed or left.`
}

if (args.fixes && args.fixes.length) {
  const byArticle = {}
  for (const i of args.fixes) (byArticle[`${i.lang} ${i.tid}`] ||= []).push(i)
  await parallel(Object.values(byArticle).map((iss, n) => () => agent(fixPrompt(iss), { label: `fix:pre-${n + 1}`, phase: 'Fix', model: 'sonnet', schema: JOBS_SCHEMA })))
}

// Articles by repair batch (batch 1 first), written into the script so a launch only names the language.
const TIDS_BY_BATCH = [["7d48c466-092b-4e6c-90d9-f4b2fcc0b478", "5f218461-c550-4c15-80e1-3fe686595eef", "5bc39440-34d6-422b-93d0-0102ac8984ab", "3d4f51a0-aa13-4396-a96c-fb4458dbcc9c", "8d469778-6269-4804-a951-5eea1f6a9724", "bb03cd15-1cb5-4ad1-bd41-06dc149d2081", "f71c86b7-2055-498e-a7b2-384ce81b5097", "1000dd8f-2119-4299-85df-d89cf44900e9", "c7cd0b9f-c256-426d-947b-798fb9bd62be", "a3a80a4f-69dc-4c61-b905-f41eba0fb9c6", "f000650a-8a42-4e08-b86e-dc618d2afd4d", "c27bc2ac-1e2e-417a-a97b-15797f6e176c", "133e79c5-6014-4bb6-b0d2-855bc35627d7", "251408ab-d517-4b75-86cb-0e031e60c09f", "db4af954-1d5c-46b8-8c2e-8415f08d902e", "d25f251d-568f-477e-a8c8-626d37a9ea83", "3d2dc7b8-a682-42c3-bd66-d7eb002dd2d4", "223f5605-d9c6-4d91-abc3-8b1b22134ca0", "135edca2-77c7-4ab4-88cb-db7ab0ac59e6", "5a0eeb35-36ef-4900-ad43-94b633a90066"], ["8aa1c94e-b47b-46d7-8d3a-69f2fcdfdb67", "15319660-8476-44ec-af20-adfcaf102213", "db54336c-c636-4441-ac20-30df5c04da4b", "6b7c4853-3efa-44d4-9b48-9b41b6ec9aea", "ba09370c-6e4b-4930-ac55-10fc837284c6", "1a134b26-17e0-4e46-bc5c-e6ee7909c9e0", "05b356f2-6a62-4d4b-a320-f4bd5eff35ee", "b6100386-3b0c-4de5-a347-6f6671c744c9", "014bbaae-6002-4453-8de0-dc13a79a8d7b", "6b4a67d6-8275-4c36-bf06-cae867ce52d1", "55267cb5-51ed-4433-8439-13cd05d3916c", "92ae560b-d999-448c-a9e3-e131c7b23f06", "1fc3ac55-e114-44d3-b6d4-6a6cf1e7f040", "2b3b7faa-42ff-470d-9e7f-ece71b79f89f", "4b6407c8-1dda-43aa-88e8-39b2b1a45964", "546a9179-53ce-4f16-901b-77088c788741", "a4a9990f-632e-4343-aa2a-11880489cc12", "cb78cb82-5107-4faa-b015-0ad788afdbf7", "1aa0dc67-1c6c-4417-b21b-76b0c4b0c72b", "7c224b47-5517-4f87-8cf4-109df208fee5"], ["7739d26c-8434-402d-9943-b437b0b71d2a", "9b1fc438-affe-45da-bd5b-f4799e34caa1", "94e4ca0a-c3e3-4faa-b492-082b8c662315", "5f517fc0-da06-4f31-b76f-6a510904f520", "c70d2007-1838-43db-aa26-70383c28707c", "15b64b39-af3a-4599-8fc5-ef5f25d0f104", "dd81ef34-23eb-49ef-87d8-1c548dc861c5", "2878b4cc-df43-4df3-9854-6b016c226643", "31588333-dc7a-471e-930d-c1ff05c86cab", "7e7aace4-b7f0-481b-86b2-598f09b06db2", "e7843370-afc4-446b-87ef-cda480b21293", "a59373ff-3808-485b-9d7d-ecc13c70d522", "8612648b-1cbc-4179-a9c5-b55cf50d645c", "e867c90a-88f4-447a-94e8-dd6b26688f85", "1368415d-0c83-4e05-9e0e-67e1710bd997", "55d6aaa8-95f7-4d36-a7e8-7354dea7abff", "84ae1b0b-40a7-456c-95d6-289b1003b42f", "4bb4b1dc-41a1-43ef-8b90-684f5398bb19", "16fc4c26-ad57-4d3a-9028-44dac2289b68", "9eb7a3ff-ba84-414d-8947-1761f254ffc0"], ["52770caa-335e-4b53-b8d5-7b748252cc39", "e782aec0-4ce2-48f3-9362-4c5b9d9a9803", "0f63f93c-2dff-4e82-a0df-057646b140de", "86487483-59df-4f3e-ae12-f7af8327a5bf", "4c8464bf-b9eb-4cb9-bde2-45f3d2876045", "7449d6f1-dda6-4b1b-ad13-41ea4a3d376c", "60c350cf-f05f-46f4-9eaf-5a93bf91c462", "a8639f26-7c05-4bf5-a5d9-ec5f14e4c5f7", "edf3fe17-fe20-4582-a126-bfe87327e67d", "4db1098c-0501-4be0-9d6a-c2d6e8af11c7", "9cd6d04f-04ed-4437-89f4-6ebb3c395450", "d22bd2bc-5bd3-42fc-a20b-7856dfdbdd19", "8e74d576-9fa5-4628-8912-987ceb1be6e7", "d2fd9cc9-1c8f-43f7-a506-804856797ebf", "7efaface-8c5b-4240-a319-79aa9dd4aa1b", "654641a8-f006-4702-89ae-2f3ae99b5709", "e8139f61-d32c-466f-86de-378953f9a366", "b0ce76e7-3284-447f-b367-46158634da3c", "4673faef-cd2b-411c-8074-0bf682e48a20", "ed86a487-5003-4265-b4ce-66e7f9a87f98"], ["284c153f-f2bd-4bf9-b059-d9afe8fa6fe0", "babc3f5a-60aa-4acc-b94c-adf3e4176e67", "5a0be10e-c18d-4fc7-b9e5-a91c35edc86f", "b3da0b22-2820-466a-a471-5688af2bc94c", "6dc284a3-ead3-4e5a-8bf6-f011526f13e2", "8de648d9-e142-42b2-984e-75833b10e983", "8ed8871b-07ce-41da-a60a-6989a63c4c0d", "243cbf07-a235-432f-9b0a-e2306410ec63", "2d706a2d-30d4-46d1-8efd-38fe322d1f77", "0238ab58-724b-4b46-ba39-a7e9d83226f3", "4e0596e6-8fc5-454d-8e3c-f027dfb870e7", "7c834be4-5e6a-4e06-bc80-2a2d89d5d82a", "f312e790-3c82-45c5-9c65-ff2a087a4a8b", "2bd70fa7-c108-4a85-b55e-e9e51eec3c0f", "600124da-7585-41ff-82be-7f379fea13f2", "097f2ced-bbfb-4fbf-b737-b25d6321beb3", "be7c366b-ae21-47f5-ade5-4104c11c4235", "ad642765-039c-4eee-a9fa-b77268f8b962", "8d5ee710-23f6-4f5a-9a7a-4a09ee03dd76", "c2849448-bae4-4915-bae2-0829b45f904b"], ["ef5ed0c6-e7a0-423b-a077-cddc9ff33bd4", "f1167848-3460-40b1-9ca0-d2521095b8b3", "08d70942-6c53-444c-8527-3b625aa4b3bd", "97859d0b-a3d7-4037-98c2-8c3174e0c13a", "ea6493b3-1874-481e-aea4-ebe5c65291aa", "ad9c41aa-22e8-4d0a-916f-ea4ca20f15c2", "39210ce2-5526-4b2f-8907-6c72f52974f4", "a23b2169-6d5c-4159-8ce2-8cefc5bdf803", "416c8a30-27fe-440c-926e-00c6d4a82e8e", "6612d731-d724-427a-9672-adea22c53208", "f8513c4b-a141-41dd-af27-1f2c9cfe84f9", "0554de00-c0fa-450d-8fb5-903bbbf476ae", "936d26de-d75c-454e-8fef-22379def2208", "b0ca6518-22a8-4397-af97-5935113d8404", "7ecb4a3e-2fb9-4816-ae8e-a92d921dbb42", "da0f6b80-5952-4e5a-a86e-e6eccab37828", "3e6f5848-5c84-48c6-860d-21c2735213aa", "b6afec0c-9fb2-4492-a0e9-7678b45adb6a", "726adc59-fe42-4466-91fc-09ab143c0006", "cc9d79a9-4fb2-4fef-a511-ce3debe1bded"], ["3a3774e3-58b8-4ebb-99ff-e7b35ae54365", "0a1f86bd-e1d6-4af0-8963-61ca11ad44c1", "d4a4327c-fafc-46ad-96bc-c93d2410641c", "1368b98d-6632-4281-879a-5bb1064b4967", "8905735d-3a62-49a7-81b7-0bb780987fa6", "59fdbfe9-f97c-42ca-a9a4-cf4c03e7cf0c", "9b0b39c5-ef8a-4934-8065-d100b03c3741", "46aca48e-b030-4dd8-ba2d-44e3a194418e", "b3314069-ad47-45c8-b669-f7fb17367f11", "ffcf3e84-ad2b-4439-829d-7b8f10ec3048", "a442207e-1c8c-47f2-9590-122b666c8c7a", "59538c31-a4f4-4f7a-aaf5-0c4cef957487", "86c56f21-f701-44f9-ad11-67d77b54794f", "acf39851-0a35-4cd7-a23e-33d0288912e7", "f81bf596-49c9-4f8b-bf0a-6c73dd0e267c", "da11d700-4614-49be-bfab-d73cb8073745", "7da04141-e343-48ce-a396-6a2bd619c999", "961718dc-f4ca-4113-924c-54b958a91781", "9c560c5d-09b6-4efd-a8f4-b99883b2461c", "547f3f49-54c3-4258-bb80-1050ae196931"], ["69dae789-3b62-4ee1-9330-6afdfbf5250a", "aff6a3ce-e442-4f45-a3ae-29f72bcd580d", "73cc5145-8f31-4707-94c7-275d56f3b5b9", "19884796-d9e9-4ed2-9d7e-36760a0751d1", "3253d9f6-496d-4aa1-b5ec-59ad05ea8cda", "7c625869-60de-407e-952a-04a1c8a44269", "8e30e06a-c6ca-4dec-84f9-6ccd0f9aded4", "6a347f1c-bdb8-400b-a5ea-c676e9923c24", "783fd22a-cd7f-4e1d-9db5-c06ca8364010", "954cd63f-4bcd-4986-9502-06bc8ae159b9", "895ee743-eb7b-4a46-aa07-93382719537e", "aecb1543-3cc8-487a-8882-82925e450da5", "9b1d8999-ae9c-46ce-b65d-fa09c896d678", "e623ef61-8872-477a-a3b5-d5a5ce6f7b11", "d7342dd9-684d-45c9-a1ee-37ac0d86f356", "1c625c01-4048-486a-aa13-cc20a5bc3e09", "964430d4-1a4e-491f-adfb-dfd0880df70e", "f68792b8-1ee2-4c5e-bb0e-2b52e003a052", "d366b052-d32e-4d68-b3fc-956f8f1bed36", "8185c5cd-613a-4c1b-add0-a032c2a3834e"], ["66ae73db-d8cc-46b6-bc91-a7b0e0aa2637", "92a939ca-58cc-410f-b46e-ab00494d4b03", "aef1aa6b-b6da-41a7-8727-1cb0c3cde057", "3d5e6d7e-fb29-438e-8d3a-a08e0a8e8c62", "38d3efe4-4889-4e46-9ee3-26b236eddbe6", "60b9c7ed-1f78-4347-aa15-6450ab4188b2", "2e3b8245-2255-47ed-845b-bdce9160c323", "c84154a1-a484-4a7c-8d39-932804b70622", "86449a32-60dd-4c39-92e3-a0db8ab663b2", "860c7359-9e2e-4680-8a78-f2fc41286e38", "1b27cdf0-08eb-4445-b900-ee289f9341d9", "40f209a4-7bb3-4fce-abe1-3efdb590c190", "cce6f2a4-7b81-4c87-854f-2b51cd5a8d85", "a741d67f-42e3-4d82-96c2-531c150b5dbb", "daaef22a-5f09-4d2d-bb95-faa2cd8313fc", "93644d49-d494-46a2-9820-acdb6e1da5fb", "8c113551-2d46-462b-becb-8a251c9e869b", "68407f3d-8236-45ab-b9e2-626b8094b7e6", "54fa1cd8-e530-4d77-bc12-ea7c5d6d6199", "d7187056-3a12-45c3-994c-ae4be1bd8f0e"], ["a166c32b-b539-4111-88c7-cded5e7acd21", "d6ffc8de-42b7-4664-aebc-3987d4fa1a3b", "8ad00e4b-8410-46ba-88a4-6515ff0e7468", "80c63bc8-747e-4bcd-b818-85ca17680314", "e762e81b-42ae-4001-bfe0-fe020bacac10", "862a814e-7993-4593-9aa9-77ea35666d72", "62d2b501-b40a-4880-bcb1-70b7e2564e2b", "e3bd903c-afdf-4ecf-9b87-eb16f395bd34", "1de47dcd-9487-4099-9ef8-513c1fec1b5b", "d1e3b0e7-6db3-46dc-803b-15101bb5c6db", "b18f357a-8d93-49cd-92d1-8b0377444da9", "515e3b9d-abbc-427e-be9d-82147c4da70c", "00a9fa52-2920-4a08-aea7-13039069c8c5", "48d843da-4fe3-4349-a434-352adb46acf1", "32b7bd50-a93e-422a-b1f6-bf96ea3e4bbf", "8b977b80-d18b-4ca0-a18a-a44fc67d9b5f", "0d4f3a7b-be50-4978-9207-f961799e510d", "b08e5a67-0d19-4280-b9d8-dc28d1c438e4", "70095a2f-3843-4f6a-ba9f-4353d534330d"]]
const PER_AGENT = args.perAgent || 4
const skip = new Set(args.skip || [])
let groups = args.groups
if (!groups) {
  const tids = []
  for (let b = args.batches[0]; b <= args.batches[1]; b++) for (const t of TIDS_BY_BATCH[b - 1]) if (!skip.has(t)) tids.push(t)
  groups = []
  for (const lang of args.langs || [args.lang])
    for (let i = 0; i < tids.length; i += PER_AGENT) groups.push({ label: `${lang}-${String(i / PER_AGENT + 1).padStart(2, '0')}`, jobs: tids.slice(i, i + PER_AGENT).map((tid) => ({ lang, tid })) })
}
const results = await pipeline(
  groups,
  (g) => agent(translatorPrompt(g.jobs), { label: `tx:${g.label}`, phase: 'Translate', model: 'sonnet', schema: JOBS_SCHEMA }),
  async (r, g) => {
    const doneKeys = new Set((r?.jobs ?? []).filter((j) => j.status === 'done').map((j) => `${j.lang}:${j.tid}`))
    const left = g.jobs.filter((j) => !doneKeys.has(`${j.lang}:${j.tid}`))
    if (!left.length) return r.jobs
    log(`${g.label}: ${left.length} job(s) not done, retrying with a fresh agent`)
    const again = await agent(translatorPrompt(left), { label: `retry:${g.label}`, phase: 'Retry', model: 'sonnet', schema: JOBS_SCHEMA })
    const kept = (r?.jobs ?? []).filter((j) => doneKeys.has(`${j.lang}:${j.tid}`))
    return [...kept, ...((again && again.jobs) || left.map((j) => ({ ...j, status: 'failed', detail: 'retry agent returned nothing' })))]
  },
)
const all = results.filter(Boolean).flat()
const done = all.filter((j) => j.status === 'done')
log(`translated ${done.length} of ${groups.reduce((s, g) => s + g.jobs.length, 0)} jobs`)

let reviews = []
if (args.review && done.length) {
  // the sample is spread over the run (every Nth finished job)
  const sample = args.review.all ? done : done.filter((_, i) => i % args.review.every === 0)
  const chunks = []
  for (let i = 0; i < sample.length; i += args.review.per) chunks.push(sample.slice(i, i + args.review.per))
  reviews = (await pipeline(
    chunks,
    (c, _, i) => agent(reviewPrompt(c), { label: `review:${i + 1}`, phase: 'Review', model: 'sonnet', schema: REVIEW_SCHEMA }),
    async (rv, _, i) => {
      const serious = (rv?.issues ?? []).filter((x) => x.severity !== 'minor')
      if (!serious.length) return { review: rv, fixed: null }
      const fixed = await agent(fixPrompt(serious), { label: `fix:${i + 1}`, phase: 'Fix', model: 'sonnet', schema: JOBS_SCHEMA })
      return { review: rv, fixed }
    },
  )).filter(Boolean)
}
return { jobs: all, reviews }
