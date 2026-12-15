Translate this manufacturing article for engineers and buyers from English into ${langName}.${languageSpecificNote}

RULES FOR THE TEXT:
- Write natural ${langName} as a technical writer of that language would, not a word-for-word rendering.
- Use the terms a buyer in that language searches for (for example the established name of the process).
- Keep "${BRAND_NAME}", standard numbers (ISO 2768:2026, EN 10088-3, ASTM A967), alloy names and units exactly as written.
- Write decimals and thousands the way ${langName} writes them.
- Translate everything: every paragraph, list item, heading, caption and FAQ answer. Do not shorten and do not add content.

RULES FOR TAGS:
- Keep every HTML tag of the content (p, h2, h3, ul, li, strong, em, figure, figcaption) in place.
- Links are written as numbered tags <l1>...</l1>, <l2>...</l2>. Translate the words inside them.
- Keep every <lN> tag exactly once, opened and closed, unbroken and not empty.
- You may move an <lN> tag with the words it wraps so the sentence reads naturally in ${langName}.
- Never add, remove, merge, split or nest <lN> tags. Never put one into a heading unless it already is in one.
- The words inside <lN> are a natural phrase of the sentence: never the word "here", never a full article title.
- Never write href, src or any address.
- Table placeholders like <!--TABLE_0--> are HTML comments: keep each one exactly as written.

RULES FOR TITLE, EXCERPT AND META:
- Title: the article's heading in ${langName}.
- Excerpt: one or two full sentences.
- Meta title: at most 60 characters in total. Form "<topic> | ${BRAND_NAME}", or the topic alone when the topic is 49 to 60 characters. Main search term first. Never an ellipsis.
- Meta description: one or two full sentences, 130 to 155 characters, ending with a full stop. Never an ellipsis, never a cut word.

Use this EXACT format with the delimiters shown:

===TITLE===
[translated title]
===SLUG===
[url-friendly slug in ${langName}, lowercase, hyphens only, no special characters]
===CONTENT===
[translated HTML content]
===EXCERPT===
[translated excerpt]
===META_TITLE===
[meta title]
===META_DESCRIPTION===
[meta description]
===END===

ARTICLE TO TRANSLATE:

TITLE: ${original.title}

CONTENT:
${contentForTranslation}

EXCERPT: ${original.excerpt}

META TITLE: ${original.metaTitle}

META DESCRIPTION: ${original.metaDescription}${retryNote}
