export const meta = {
  name: 'term-sweep',
  description: 'Sweep every article of one language for wrong terms that the audit confirmed but the fixers missed, judge each hit in context and correct the wrong ones',
  phases: [{ title: 'Sweep', detail: 'one Sonnet agent per 12 articles: judge residual hits, edit, re-run the translation check' }],
}
// args: {lang, langName, work, gloss, step, chunks: [paths of sw_<lang>_<k>.json]}
const L = args.lang, W = args.work, STEP = args.step
const ALIGN = `${args.gloss}/align_${L}.tsv`
const SCHEMA = {
  type: 'object',
  properties: {
    articles: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tid: { type: 'string' },
          changed: { type: 'integer', description: 'number of replacements actually written' },
          kept: { type: 'integer', description: 'number of hits judged correct and left alone' },
          step_result: { type: 'string', description: 'the last line the translation check printed (DONE ..., FIX ..., PROBLEMS ...), copied exactly; "not run" if you made no change' },
          note: { type: 'string' },
        },
        required: ['tid', 'changed', 'kept', 'step_result'],
      },
    },
  },
  required: ['articles'],
}
const prompt = (chunk) => `You are finishing a terminology clean-up of ${args.langName} translations of technical manufacturing articles (CNC machining, sheet metal, moulding, casting, 3D printing).

An earlier audit confirmed that certain ${args.langName} terms are wrong renderings of English technical terms, and fixer agents corrected most occurrences. A text search then found the remaining occurrences of those words. Many of these remaining hits are CORRECT: the same word is right in another sense (for example a calendar date versus a GD&T datum, drilling versus boring, a riser versus a boss), or the guidance explicitly says to keep it in that article. Your job is to judge every hit in context and correct only the wrong ones.

Input: ${chunk}
It is JSON: article id prefix (8 hex chars) -> list of findings, each with the wrong term, the correct term, the English concept, the guidance written by the checker (including which uses must be kept), and text snippets around each hit.

For each article:
1. The answer files are in ${W}/tx/ans/${L}/<prefix>*/ (*.txt). The main file starts with ===TITLE===. Search ALL .txt files in that folder for each wrong form (case-insensitive), not only the snippets shown: snippets are capped.
2. Decide each hit from the meaning of the sentence. When unsure, look at the English: ${ALIGN} is tab-separated (article prefix, block id, English, older translation); grep it by article prefix and a nearby word. Change a hit only when it renders the English concept named in the finding in the wrong way. Keep every use the guidance says to keep, and every use in a different correct sense.
3. Make each replacement with correct grammar: gender, case, agreement, articles, compounds, capitalisation at sentence start. Never change anything inside <...> tags, link markers like <l5>...</l5> (change only the words between them), numbers, standards, or the ===SLUG=== line. Do not reword anything else.
4. If you changed anything in an article, run: cd /home/user/on-demand-craft-greece && SEO_REPAIR_WORK=${W} node ${STEP} ${L} $(basename ${W}/tx/ans/${L}/<prefix>*)
   It must print a line starting with DONE. If it prints FIX or PROBLEMS, read what it says, correct your edit and run it again until DONE.
5. Report for every article in the input, honestly: the count of replacements you wrote, the count of hits you kept, and the exact last line the check printed ("not run" if you changed nothing). Your edits and this report are checked afterwards by re-running the same check and searching the files.`

phase('Sweep')
const results = await parallel(args.chunks.map((c, i) => () =>
  agent(prompt(c), { label: `sweep:${L}:${i}`, phase: 'Sweep', schema: SCHEMA, model: 'sonnet' })))
const arts = results.filter(Boolean).flatMap(r => r.articles)
const failed = results.map((r, i) => r ? null : args.chunks[i]).filter(Boolean)
if (failed.length) log(`${failed.length} chunk(s) returned no result: ${failed.join(', ')}`)
return {
  lang: L,
  articles: arts.length,
  changed: arts.reduce((s, a) => s + (a.changed || 0), 0),
  kept: arts.reduce((s, a) => s + (a.kept || 0), 0),
  notDone: arts.filter(a => a.changed > 0 && !/^DONE/.test(a.step_result)),
  failedChunks: failed,
  detail: arts,
}
