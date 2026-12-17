# Translations of the repaired articles without the Gemini route

SEO work order (15 Dec 2026), Phase 8. The AI Gateway answers every Gemini call with 402, so translator agents
(Sonnet) answer the pipeline's own prompts. `translateToLanguage()` of `workers/ops/src/content/translate.ts` runs
unchanged; only its model call reads answers from files.

- `tx-fetch.ts`: the existing translation rows into `$SEO_REPAIR_WORK/tx/tr.json` (run `../fetch.ts` first).
- `tx-step.ts <lang> <translation_id>`: one translation. It prints `ANSWER` (a prompt waits for its answer file),
  `FIX` (an answer breaks a rule), `DONE` or `PROBLEMS`. Answers are checked before use: link tags, placeholders,
  block tags, length, leftover English, numbers, meta title and description rules, table cell counts.
- `tx-migrate.ts <NNNN> <batch> <lang>`: a guarded data migration from finished results (update in place with
  previous values in `article_revisions`, or insert of a missing language), closing the open retranslation
  requests. The translations consumer skips a request that is closed.
- `tx-workflow.js`: the Workflow script (one translator agent per 4 articles, retry, sampled review, fixes).
  Launch: `{lang | langs, batches: [from, to], skip: [translation ids], work, step, review: {every, per}}`.
  Bundle the step runner first: `esbuild tx-step.ts --bundle --platform=node --format=esm --loader:.md=text`.

Resuming: answers are cached by prompt hash, so a job that was cut off continues where it stopped; a finished job
prints DONE at once. Pass the translation ids already in a migration as `skip`.
