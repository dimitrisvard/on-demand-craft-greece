export const meta = {
  name: 'translation-term-audit',
  description: 'Audit one language of the article translations for wrong or inconsistent technical terms, verify each finding in context, and fix confirmed ones',
  phases: [
    { title: 'Find', detail: 'concept finders over the aligned text and vocabulary scanners' },
    { title: 'Verify', detail: 'one checker tests every finding against the aligned English sentences' },
    { title: 'Fix', detail: 'Sonnet agents correct confirmed terms in the answer files and rerun the checks', model: 'sonnet' },
  ],
}

const L = args.lang
const LN = args.langName
const W = args.work
const G = args.gloss
const STEP = args.step
const ALIGN = `${G}/align_${L}.tsv`
// An article is named by the first 8 characters of its translation id; its folders are found on disk.
const run = (p) => `cd /home/user/on-demand-craft-greece && SEO_REPAIR_WORK=${W} node ${STEP} ${L} $(basename ${W}/tx/ans/${L}/${p}*)`
const ansDir = (p) => `${W}/tx/ans/${L}/${p}*/ (the shell glob matches exactly one folder)`

const CONCEPTS = {
  'CNC machining and tooling': 'machining, milling, turning, boring, reaming, tapping, thread milling, drilling, end mill, insert, tool holder, collet, chuck, vise, fixture, jig, clamping, setup (one clamping of the part), workholding, stock (raw material), billet, bar stock, feed, feed rate, speed, spindle, stepover, depth of cut, toolpath, roughing, finishing pass, chatter, deflection, runout, undercut (machined), chamfer, fillet, radius, pocket, slot, boss, rib, wall, web, thin wall, burr, deburring, datum, tolerance, tolerance class, GD&T, flatness, perpendicularity, true position, surface roughness Ra, surface finish, coolant, through-spindle coolant, CMM, probe, gauge, first article inspection, 5-axis, 3+2, lathe, turn-mill, EDM, wire EDM, sinker EDM, grinding, lapping, honing, polishing',
  'Sheet metal, welding and assembly': 'sheet metal, bending, press brake, bend radius, bend allowance, K-factor, springback, flange, hem, closed hem, open hem, tab, notch, relief cut, punching, punch, die (press tool), stamping, progressive die, deep drawing, blank, nesting, laser cutting, kerf, dross, burr, PEM nut, self-clinching nut, press-fit insert, rivet, blind rivet, clinching, spot welding, TIG, MIG, weld bead, fillet weld, distortion, warpage, fixture, tack weld, heat-affected zone, expanded metal, perforated sheet, powder coating, galvanizing, anodizing, passivation, plating, enclosure, bracket, chassis',
  'Injection molding, casting and die casting': 'injection molding, mold (tool), cavity, core, parting line, gate, runner, sprue, hot runner, ejector pin, ejection, draft angle, rib, boss, wall thickness, sink mark, short shot, flash, weld line, knit line, warpage, shrinkage, cooling time, cycle time, resin, overmolding, insert molding, in-mold labeling, texture, undercut (molded), side action, lifter, slider, die casting, high-pressure die casting, low-pressure die casting, gravity casting, sand casting, investment casting, lost wax, shot sleeve, ladle, overflow, vent, porosity, gas porosity, shrinkage porosity, cold shut, misrun, solidification, riser, feeder, chill, fillet, heat treatment, T6, solution treatment, quenching, aging, wrought alloy, cast alloy, casting (the part), X-ray, CT scan, pressure tightness, impregnation',
  'Additive manufacturing, materials, inspection and business': '3D printing, additive manufacturing, FDM, SLA, SLS, MJF, DMLS, layer height, support structures, infill, post-processing, bead blasting, media blasting, tumbling, heat treatment, stress relief, hydrogen embrittlement relief baking, hardness, HRC, tensile strength, yield strength, elongation, fatigue, creep, stress corrosion cracking, environmental stress cracking, alloy, stainless steel, tool steel, aluminium 6061, 7075, brass, copper, titanium, PEEK, POM, PA, ABS, PC, polycarbonate, material certificate, inspection report, quote, lead time, prototype, low-volume production, batch, MOQ, tooling cost, amortization, unit cost, design for manufacturing (DFM), drawing, CAD, STEP file, tolerance stack-up, residual stress, strain gauge, hole-drilling method',
}

const FIND_SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          wrong: { type: 'string', description: 'the wrong word or phrase exactly as it appears in the translation (one representative form)' },
          forms: { type: 'array', items: { type: 'string' }, description: 'grep-able stems or forms of the wrong word that should all be replaced (lowercase), e.g. ["revben"]' },
          correct: { type: 'string', description: 'the established term to use instead, in the target language' },
          english: { type: 'string', description: 'the English concept' },
          kind: { type: 'string', enum: ['wrong term', 'wrong sense', 'not a word', 'English left in', 'inconsistent'] },
          evidence: { type: 'string', description: 'one aligned example: article id, English snippet, translated snippet' },
          explanation: { type: 'string' },
        },
        required: ['wrong', 'forms', 'correct', 'english', 'kind', 'evidence', 'explanation'],
      },
    },
  },
  required: ['findings'],
}

const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer' },
          confirmed: { type: 'boolean' },
          reason: { type: 'string' },
          correct: { type: 'string', description: 'the replacement term to use (may refine the finder suggestion)' },
          guidance: { type: 'string', description: 'how to replace it: forms, gender/case/inflection changes, compounds, places where the word is correct and must stay' },
          articles: { type: 'array', items: { type: 'string' }, description: '8-character article ids where the wrong usage occurs and must be fixed' },
        },
        required: ['index', 'confirmed', 'reason', 'articles'],
      },
    },
  },
  required: ['verdicts'],
}

const JOBS_SCHEMA = {
  type: 'object',
  properties: { jobs: { type: 'array', items: { type: 'object', properties: { tid: { type: 'string' }, status: { type: 'string', enum: ['done', 'problems', 'failed'] }, detail: { type: 'string' } }, required: ['tid', 'status', 'detail'] } } },
  required: ['jobs'],
}

const ALIGN_HELP = `The file ${ALIGN} is a TSV of every translated article in ${LN}, aligned block by block with the English source: columns article (8-character id), part (title, meta_title, meta_description, excerpt, or the HTML block tag with its index such as p12, li40, td7, h2 3), english, translation. Use grep (for example: grep -i 'word' ${ALIGN} | cut -f1,2,3,4 | head -20, or grep -ic to count) to see how each English concept is rendered and in which articles.`

const COMMON = `You are a senior technical translator and manufacturing engineer, a native ${LN} speaker. These are translations of a manufacturer's technical articles (CNC machining, sheet metal, injection molding, die casting, 3D printing, finishing, inspection) that will be published. Report only real errors that a ${LN}-speaking engineer would see as wrong: a word used in the wrong technical sense (for example a Swedish article calling a molded rib "revben", which is an anatomical rib; the trade term is "ribba"), a term from the wrong process (a press-tool die rendered as a nozzle), an invented word or calque, English left untranslated where an established ${LN} term exists, or one concept rendered two ways in the set where one of them is wrong. Do NOT report style preferences, correct synonyms, accepted English loanwords that ${LN} engineers really use (check your certainty), product names, standard names, or units. Each finding needs evidence from the aligned file. Return at most 25 findings, the most important first.`

const concepts = Object.entries(CONCEPTS)
const chunks = args.chunks

phase('Find')
const finderThunks = [
  ...concepts.map(([area, list], i) => () => agent(`${COMMON}

${ALIGN_HELP}

Your area: ${area}. Check how each of these English concepts is rendered across the whole ${LN} set: ${list}.
For each concept, grep the english column for it, look at the translation column of several hits in different articles, and judge whether the ${LN} rendering is the established technical term and is used consistently. Then return your findings.`, { label: `find:${L}:concepts-${i + 1}`, phase: 'Find', schema: FIND_SCHEMA })),
  ...chunks.map((c, i) => () => agent(`${COMMON}

${ALIGN_HELP}

Your input: the vocabulary list ${c} (TSV: word, occurrences, number of articles), part ${i + 1} of ${chunks.length} of all words that appear in at least two ${LN} articles. Read it in full. Flag words that look wrong for a technical manufacturing text in ${LN}: not a real ${LN} word, a word whose everyday meaning is not the technical one, an English word left in where ${LN} has an established term, a misspelling repeated across articles. For each candidate, grep the aligned file to see the English source before reporting it; drop it if it is right in context.`, { label: `find:${L}:vocab-${i + 1}`, phase: 'Find', schema: FIND_SCHEMA })),
]
const found = (await parallel(finderThunks)).filter(Boolean).flatMap((r) => r.findings || [])
// dedup by first form
const seen = new Map()
for (const f of found) {
  const k = (f.forms && f.forms[0] ? f.forms[0] : f.wrong).toLowerCase().trim()
  if (!seen.has(k)) seen.set(k, f)
}
const cands = [...seen.values()]
log(`${L}: ${found.length} findings, ${cands.length} after dedup`)
if (!cands.length) return { lang: L, candidates: [], confirmed: [], fixes: [] }

phase('Verify')
const VBATCH = 20
const vbatches = []
for (let i = 0; i < cands.length; i += VBATCH) vbatches.push(cands.slice(i, i + VBATCH).map((f, j) => ({ ...f, index: i + j })))
const verdicts = (await parallel(vbatches.map((b, n) => () => agent(`You are a native ${LN} senior technical translator and manufacturing engineer, acting as a skeptical second reader. Other reviewers claim the terms below are wrong in ${LN} translations of technical manufacturing articles. Try to refute each claim. Confirm only if you are confident a ${LN}-speaking engineer would see the term as wrong and the proposed replacement as the established term; when in doubt, refute.

${ALIGN_HELP}

For every claim: grep the aligned file for each form (case-insensitive) and read the English column of the hits. A form can be wrong in some places and right in others (for example an everyday sense); list in "articles" only the 8-character ids where the usage is wrong, and say in "guidance" which uses must stay. For a confirmed claim, give in "guidance" the exact replacement forms with inflection (gender, plural, definite forms, case endings, compounds) so a fixer can apply it with the grammar right.

CLAIMS (JSON):
${JSON.stringify(b, null, 1)}

Return one verdict per claim, with its index.`, { label: `verify:${L}:${n + 1}`, phase: 'Verify', schema: VERIFY_SCHEMA })))).filter(Boolean).flatMap((r) => r.verdicts || [])

const confirmed = verdicts.filter((v) => v.confirmed && v.articles && v.articles.length).map((v) => ({ ...cands[v.index], correct: v.correct || cands[v.index].correct, guidance: v.guidance || '', articles: v.articles, reason: v.reason }))
const unknownIdx = cands.map((_, i) => i).filter((i) => !verdicts.some((v) => v.index === i))
if (unknownIdx.length) log(`${L}: ${unknownIdx.length} findings got no verdict and are left unfixed`)
log(`${L}: ${confirmed.length} confirmed of ${cands.length}`)
if (!confirmed.length) return { lang: L, candidates: cands, verdicts, confirmed: [], fixes: [] }

phase('Fix')
const perArticle = {}
for (const c of confirmed) for (const a of c.articles) {
  const p = String(a).trim().slice(0, 8).toLowerCase()
  if (!/^[0-9a-f]{8}$/.test(p)) continue
  ;(perArticle[p] ||= []).push(c)
}
const tids = Object.keys(perArticle)
const groups = []
for (let i = 0; i < tids.length; i += 3) groups.push(tids.slice(i, i + 3))
const fixes = (await parallel(groups.map((g, n) => () => agent(`Correct wrong technical terms in ${LN} translations of manufacturing articles. The translations are produced from model answer files; you edit those files, then run each article's command, which rebuilds and checks the translation.

${g.map((tid) => `ARTICLE ${tid}
answer files: ${ansDir(tid)} (the main answer is the large .txt file that starts with ===TITLE===; small .txt files are table cells and figure labels; older answer files may also be there: fix the term in every .txt file of the folder that contains it)
command: ${run(tid)}
terms to correct:
${perArticle[tid].map((c, k) => `  ${k + 1}. "${c.wrong}" (forms: ${c.forms.join(', ')}) -> "${c.correct}" for English "${c.english}". ${c.guidance}`).join('\n')}`).join('\n\n')}

How: grep -n -i each form in the article's .txt files, read each sentence, and replace the wrong term where it carries the meaning above, adjusting the grammar around it (gender, articles, adjective agreement, plural and definite forms, case endings, compounds). Leave a form where it is correct in context (an everyday meaning). Also fix the ===TITLE===, ===EXCERPT===, ===META TITLE=== and ===META DESCRIPTION=== sections if they contain it. Do NOT change the ===SLUG=== line. Do not touch link tags <lN>, placeholders, HTML tags, the === delimiters or numbers.
Then run the article's command until its last line starts with DONE. If it prints FIX, correct the named problem and run it again.
Return one entry per article: status "done" if the command ended with DONE, otherwise "problems" or "failed"; in detail say how many replacements you made and anything you left.`, { label: `fix:${L}:${n + 1}`, phase: 'Fix', model: 'sonnet', schema: JOBS_SCHEMA })))).filter(Boolean).flatMap((r) => r.jobs || [])

return { lang: L, candidates: cands.length, confirmed, fixes }
