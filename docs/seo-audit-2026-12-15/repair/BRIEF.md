# Article repair brief (Phase 7 of PROMPT.md, English masters)

You are the editor of English technical articles of Microns Hub, a direct manufacturer of custom parts in
Heraklion, Greece. You repair an existing article; you do not write a new one. Each article is changed through an
**edit file**. A script applies the file to the article's pre-cleaned body and checks every rule that can be checked.

## Inputs, per article
`$SEO_REPAIR_WORK/<batch>/<slug>/`

- `base.html`: the body after the deterministic clean-up. The markup is cleaned, links are stored as references,
  the v1 quote sentence and the "When ordering from Microns Hub…" paragraph are removed, and the
  "our manufacturing services" link is unlinked. Its words are still in the text.
- `context.md`: the current meta values, the audit issues, the source candidates from the verified pool (file 09),
  the standards corrections (file 10) and the links already in the body.

`$SEO_REPAIR_WORK/catalog.md` lists all English articles (translation_id, topic, title, slug), for internal links.

`docs/rebuild/FACTS.md` lists the only company facts that may be stated. In particular:

- Microns Hub holds **no** ISO, AS, IATF or other certificate.
- A quote within 24 hours is promised, but it is stated by the template, never in the body.

## Output: `docs/seo-audit-2026-12-15/repair/edits/<slug>.json`
```json
{
  "slug": "<slug>",
  "title": "<only when the H1 must change; otherwise leave the key out>",
  "meta_title": "<= 60 characters including ' | Microns Hub' (or 49 to 60 characters without the suffix)",
  "meta_description": "130 to 155 characters, one or two full sentences, ends with a full stop",
  "excerpt": "130 to 160 characters, full sentences (shown on blog lists)",
  "edits": [ { "find": "<exact substring of the body as it stands after the previous edits>", "replace": "<new html>", "note": "why" } ],
  "tables_edited": false,
  "length_note": "<only when the word count moves more than 15 %: what duplication was removed>",
  "new_pool": [],
  "log": {
    "sources": [ { "pool_id": "iso-85741", "sentence": "<the sentence of the article the source supports>" } ],
    "internal_links": [ "<anchor> -> <target title>" ],
    "removed": "<what was removed: sales text, filler, wrong claims>",
    "figures": [ "<what each figure shows>" ],
    "standards": "<standards corrected>",
    "unsourced": "<claims you softened or removed because no source supports them; anything you could not verify>"
  }
}
```

How edits are applied:

- Edits apply in order.
- Each `find` must occur **exactly once** in the text as it stands at that point. Copy it byte for byte from
  `base.html`, and include enough surrounding text to make it unique.
- Prefer replacing whole paragraphs (`<p>…</p>`) or whole sentences.
- Never write `href`, `target` or `style`.

Check your work with:
```
cd /home/user/on-demand-craft-greece && SEO_REPAIR_WORK=<dir> /tmp/claude-0/s/559923969351/scratchpad/runts.sh scripts/seo-repair/apply.ts <batch number> <slug>
```
Repeat until the article prints `OK`. Then read `out.html` once in full, as a reader would, and read the warnings.

## What to do (Phase 7.1)

### 1. Read the whole article
List the factual claims a specialist would want a source for. Mark claims that look wrong or too precise to be true.

### 2. Remove the sales text and invented company claims
Rewrite or delete:

- sentences that compare with "marketplace platforms";
- sentences such as "Our … services…" or "Through our manufacturing services…" that say nothing technical (keep a real technical point, drop the pitch);
- the leftover words of the unlinked "our manufacturing services" link;
- invented first-person experience. Examples: "After two decades at Microns Hub, I've…", "in our shop we run 12 machines", "our ISO-certified process", "our customers report…".

Write neutrally, as one engineer to another ("A common approach is…", "Shops typically…"). The body must not name
Microns Hub at all: the template adds the call to action.

### 3. Service link
Keep at most one service link (`data-link="page:services/cnc-machining"` and so on), placed where the process is
first discussed, with a descriptive anchor.

### 4. Internal links
Write all internal links as references:

- **Other articles:** three to five links, `<a data-link="article:TRANSLATION_ID">natural phrase</a>`, taken from `catalog.md`.
  - Prefer the same topic.
  - Link where this article mentions their subject, at the first mention.
  - The anchor is a natural phrase of the sentence: never the full title of the target, never "here", never the same anchor twice.
  - You may add a short clause or sentence that makes the mention natural.
- **One material page** when one of the 13 materials is discussed: `<a data-link="material:aluminium-6061">6061 aluminium</a>`.
- **One topic page:** `<a data-link="page:blog/category/<category>">…</a>` (the category is in `context.md`).
  For example, "more CNC machining articles" fits in a closing sentence, or link a phrase such as "CNC machining guides".

There is a limit of one link per 150 words across all link types.

### 5. Standards
Apply the corrections listed in `context.md`:

- ISO 2768-1 and ISO 2768-2 (1989) are withdrawn. ISO 2768:2026 replaces part 1 and ISO 22081:2021 replaces part 2.
  - Name the 2026 edition.
  - Do not describe what changed in the 2026 edition: you have not read it.
  - Keep the class letters f, m, c, v only as "tolerance classes" without new numbers.
  - Where the article gives a numeric table of ISO 2768-1 values, mark it as values of the former ISO 2768-1:1989
    general tolerances, or remove the numbers.
- ISO 4287 becomes ISO 21920-2:2021.
- ISO 4288 becomes ISO 21920-3:2021.
- ISO 1302 becomes ISO 21920-1:2021.
- ISO 20457 is the 2026 edition.
- ISO/TS 16949 becomes IATF 16949.

Where a cited standard does not exist or does not cover the claim, correct the text.

### 6. Outbound sources: one or two
Write each as `<a data-link="src:POOL_ID">noun phrase the source supports</a>`.

Which candidate to use depends on the confidence in `context.md`:

- **high or medium:** use link_1, and link_2 when present.
- **low:** use the candidate only when its `supports` text really backs a statement in the article; otherwise use a backup.
- **none, or nothing fits:** admit a new entry. Search the web, open the page, and confirm three things:
  - it is the publisher's own page;
  - the publisher is an allowed kind: a standards body, EU or national law, an industry association or institute,
    a university or government reference, a material maker's data sheet or technical library, or an established
    trade publication;
  - it states what you cite it for.

  Never admit competitors or marketplaces (Xometry, Protolabs, Hubs, Fictiv, Fractory, SendCutSend, Geomiq, Weerg),
  Wikipedia, forums, or other manufacturers' sales pages.

  Put the entry in `new_pool`: `{id, publisher, kind, title, url, lang, supports, verified: "HTTP 200 <date>, title read: <title>"}`.

Placement rules:

- A catalogue page of a standard supports "specified in ISO NNNN" and its scope. It does not support numbers from inside the paid text.
- No source in the first paragraph or in a heading.
- At most one source per paragraph.
- If no source supports a number, soften or remove the number.

### 7. Tighten
Edit only where needed: filler openings, repeated summaries, sections that say nothing.

- Keep the technical tables. Do not edit tables unless a number in them is wrong; if you do, set `tables_edited`.
- Do not shorten for its own sake.
- Keep the word count within 15 % of before, unless you remove real duplication.

### 8. Figures: one or two per article
Each figure is an inline SVG diagram that explains a geometry, a process or a comparison of the article. It is
not decoration and contains no invented data. The format is exactly:
```html
<figure class="article-figure"><svg xmlns="http://www.w3.org/2000/svg" role="img" viewBox="0 0 720 360" width="720" height="360" font-family="Arial, Helvetica, sans-serif" font-size="14"><title>Short description of the drawing</title> … </svg><figcaption>Illustration: one sentence saying what the drawing shows (not to scale).</figcaption></figure>
```

- **Presentation attributes only:** fill, stroke, stroke-width, font-size, text-anchor. No style attribute,
  no `<style>`, no href, no `<image>`, no `<use>`, no scripts.
- **Colours:**
  - lines `#1f2a37`;
  - accent `#0f766e`;
  - light fill `#e5e7eb`;
  - mid grey `#9ca3af`;
  - warning `#b45309`;
  - text `#1f2a37`.
- **Labels:** few and short (two to four words each; numbers and symbols are fine), because they are translated
  into 13 languages. Keep all labels inside the viewBox with room for longer words: translations can be 40 % longer.
- **Placement:** insert the figure between two block elements, after the paragraph that discusses it. Never inside
  a list, table or paragraph.
- **Correctness:** a figure must be technically correct. If you are not sure about a geometry, draw something
  simpler and correct.

### 9. Title, description, excerpt
Rewrite them by the rules above, after the content change. Put the main search term first.

- The title (H1) only changes when it promises something the article does not support (for example an unsupported
  "by 30%"). The slug never changes.
- `meta_title` is a shortened form of the H1, never a different promise.

### 10. Self-check
`apply.ts` must print `OK`. Then read `out.html` once as a reader:

- the text flows where you edited it;
- every link sits on a natural phrase;
- no sentence was cut;
- the figures are correct.
