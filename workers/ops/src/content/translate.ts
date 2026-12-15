// One English article into one language. Port of translateToLanguage() of translate-article v81, reworked for the SEO
// work order of 2026-12-15 (Phase 2.2, R3, R4, R7) on prompt content_daily.translate@v2.
//
// Steps
//   1. Tables become <!--TABLE_n--> placeholders (numbered from the last table); every link (<a>, <span data-link>)
//      becomes a numbered <lN>…</lN> token, so the model never sees an attribute or an address.
//   2. Main call; the answer is parsed by its delimiters (===TITLE=== … ===END===) with the live fallbacks; content
//      under 100 characters after the fallbacks, or under 200 in the end, throws TranslationRejectedError.
//   3. The tokens are checked (same set, each once, opened and closed, not empty, not nested, not moved into a heading).
//      On errors the call is repeated once with the errors named; if the second answer still breaks a token, that
//      token's tags are dropped and its words stay as plain text (logged in notes). No row is saved with a broken link.
//   4. The original opening tags are put back.
//   5. Meta title (<= 60 characters, "<topic> | Microns Hub" or the topic alone) and meta description (130 to 160
//      characters, a full sentence) are checked; out of range -> up to two calls of content_daily.translate_meta@v1.
//      Nothing is ever cut or given an ellipsis (R4); a value still out of range is kept and named in notes.
//   6. Placeholders are restored (exact, then the live tolerant patterns, then the emergency rules); table cells are
//      translated in chunks of 80 (content_daily.translate_table@v1) unless the main call took more than 90 s; broken
//      tables are repaired from the originals.
//   7. The link pass of workers/shared (deps.links): references, addresses computed for the language, spacing around
//      inline elements. Without deps.links only the spacing runs; the nightly pass computes the addresses.
//
// Rules
//   - The length-ratio check only warns (live: a shorter translation is still saved).
//   - Error messages and notes name lengths, token numbers and the language only, never article text.

import { checkLinkTokens, describeTokenErrors, hideLinks, restoreLinks, tokensToDrop } from '../../../shared/src/content/link-tokens';
import { linkPass } from '../../../shared/src/content/link-pass';
import { normalizeInlineSpacing } from '../../../shared/src/content/spacing';
import { BRAND_NAME } from './generate-en';
import type { LinkData } from './link-pass-db';
import { fitMetaTitle, metaDescriptionOk } from './meta-rules';

export { fitMetaTitle, metaDescriptionOk, META_DESCRIPTION_MAX, META_DESCRIPTION_MIN, META_TITLE_MAX } from './meta-rules';
import { renderTemplate } from './template';
import translateTemplate from './prompts/translate.v2.md';
import metaTemplate from './prompts/translate_meta.v1.md';
import tableTemplate from './prompts/translate_table.v1.md';

export const TRANSLATE_PROMPT_ID = 'content_daily.translate@v2';
export const TRANSLATE_META_PROMPT_ID = 'content_daily.translate_meta@v1';
export const TRANSLATE_TABLE_PROMPT_ID = 'content_daily.translate_table@v1';
const META_ATTEMPTS = 2;
export const CELL_CHUNK_SIZE = 80;
export const TABLE_TRANSLATION_BUDGET_MS = 90_000;

export interface OriginalArticle {
  title: string;
  content: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
}

export interface TranslatedArticle {
  title: string;
  slug: string;
  content: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
  /** null: the article has no tables; true: cells translated; false: English tables kept. */
  tablesTranslated: boolean | null;
  /** What did not go to plan (token numbers, lengths; never text), e.g. 'links_dropped:3,7', 'meta_title_length:64'. */
  notes: string[];
}

export interface TranslateDeps {
  /** One model call (the chain); returns the answer text. */
  call(prompt: string, kind: 'main' | 'table' | 'meta'): Promise<string>;
  /** The link context (every article, the pool): addresses computed for the language. Optional in unit tests. */
  links?: LinkData;
  /** Clock in ms (the 90 s table budget). */
  now(): number;
  /** Pause between table chunks (500 ms live). */
  sleep?(ms: number): Promise<void>;
}

export class TranslationRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TranslationRejectedError';
  }
}

/** URL slug of a translated title (accents removed). */
export function makeSlug(title: string): string {
  return title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').replace(/(^-|-$)+/g, '');
}

/** The language-specific block of the prompt (hu, fi, cs, pl), empty for every other language. */
export function languageSpecificNote(langName: string, langCode: string): string {
  const isLongLanguage = langCode === 'hu' || langCode === 'fi' || langCode === 'cs' || langCode === 'pl';
  if (!isLongLanguage) return '';
  const chars = langCode === 'hu'
    ? 'á, é, í, ó, ö, ő, ú, ü, ű'
    : langCode === 'fi'
      ? 'ä, ö, å'
      : langCode === 'cs'
        ? 'č, ř, ž, š, ě, á, í, ó, ú, ý'
        : langCode === 'pl'
          ? 'ą, ć, ę, ł, ń, ó, ś, ź, ż'
          : '';
  return `\nIMPORTANT LANGUAGE-SPECIFIC INSTRUCTIONS:
  * ${langName} uses special characters and may have different sentence structures than English
  * Preserve all special characters correctly (${chars})
  * ${langName} translations may be longer or shorter than English - ensure COMPLETE translation of all content
  * Do NOT skip any paragraphs, sections, or content - translate everything fully`;
}

/** The main prompt (frozen template content_daily.translate@v2); retryNote names the token errors of a first answer. */
export function renderTranslatePrompt(original: OriginalArticle, contentForTranslation: string, langName: string, langCode: string, retryNote = ''): string {
  return renderTemplate(translateTemplate, {
    retryNote,
    langName,
    languageSpecificNote: languageSpecificNote(langName, langCode),
    BRAND_NAME,
    'original.title': original.title,
    contentForTranslation,
    'original.excerpt': original.excerpt,
    'original.metaTitle': original.metaTitle,
    'original.metaDescription': original.metaDescription,
  });
}

/** The meta prompt (frozen template content_daily.translate_meta@v1). */
export function renderMetaPrompt(langName: string, title: string, metaTitle: string, metaDescription: string): string {
  return renderTemplate(metaTemplate, {
    langName,
    title,
    titleLength: String(metaTitle.length),
    metaTitle,
    descriptionLength: String(metaDescription.length),
    metaDescription,
    BRAND_NAME,
  });
}

/** One table chunk prompt (frozen template content_daily.translate_table@v1). */
export function renderTablePrompt(langName: string, chunk: readonly string[]): string {
  return renderTemplate(tableTemplate, {
    langName,
    'chunk.length': String(chunk.length),
    textToTranslate: chunk.join('\n---CELL---\n'),
  });
}

type Cell = { fullMatch: string; tag: string; attrs: string; innerHtml: string; index: number; hasHtml: boolean; textIndex: number | null };

function extractTableTextContent(tableHtml: string): { cells: Cell[]; textContents: string[] } {
  const cellPattern = /<(td|th)([^>]*)>([\s\S]*?)<\/\1>/gi;
  const cells: Cell[] = [];
  let cellMatch: RegExpExecArray | null;
  while ((cellMatch = cellPattern.exec(tableHtml)) !== null) {
    const innerHtml = cellMatch[3];
    cells.push({ fullMatch: cellMatch[0], tag: cellMatch[1], attrs: cellMatch[2], innerHtml, index: cellMatch.index, hasHtml: /<[^>]+>/.test(innerHtml), textIndex: null });
  }
  const textContents: string[] = [];
  let textIndex = 0;
  for (let i = 0; i < cells.length; i++) {
    const textOnly = cells[i].innerHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (textOnly.length > 0) {
      cells[i].textIndex = textIndex;
      textContents.push(textOnly);
      textIndex++;
    }
  }
  return { cells, textContents };
}

function rebuildTableWithTranslations(tableHtml: string, cells: readonly Cell[], translatedLines: readonly string[]): string {
  let translatedTable = tableHtml;
  for (let i = cells.length - 1; i >= 0; i--) {
    const cell = cells[i];
    if (cell.textIndex !== null && cell.textIndex < translatedLines.length) {
      let translatedInnerHtml = cell.innerHtml;
      if (!cell.hasHtml) {
        translatedInnerHtml = translatedLines[cell.textIndex];
      } else {
        const parts: Array<{ type: 'text' | 'tag'; content: string }> = [];
        const tagPattern = /<[^>]+>/g;
        let lastIndex = 0;
        let tagMatch: RegExpExecArray | null;
        while ((tagMatch = tagPattern.exec(cell.innerHtml)) !== null) {
          if (tagMatch.index > lastIndex) {
            const textPart = cell.innerHtml.substring(lastIndex, tagMatch.index);
            if (textPart.trim()) parts.push({ type: 'text', content: textPart });
          }
          parts.push({ type: 'tag', content: tagMatch[0] });
          lastIndex = tagMatch.index + tagMatch[0].length;
        }
        if (lastIndex < cell.innerHtml.length) {
          const textPart = cell.innerHtml.substring(lastIndex);
          if (textPart.trim()) parts.push({ type: 'text', content: textPart });
        }
        if (parts.length > 0) {
          const textParts = parts.filter((p) => p.type === 'text');
          if (textParts.length === 1) {
            textParts[0].content = translatedLines[cell.textIndex];
            translatedInnerHtml = parts.map((p) => p.content).join('');
          } else if (textParts.length > 1) {
            const firstTextIndex = parts.findIndex((p) => p.type === 'text' && p.content.trim().length > 0);
            if (firstTextIndex !== -1) {
              parts[firstTextIndex].content = translatedLines[cell.textIndex];
              translatedInnerHtml = parts.map((p) => p.content).join('');
            } else {
              translatedInnerHtml = translatedLines[cell.textIndex];
            }
          }
        } else {
          translatedInnerHtml = translatedLines[cell.textIndex];
        }
      }
      const newCell = `<${cell.tag}${cell.attrs}>${translatedInnerHtml}</${cell.tag}>`;
      translatedTable = translatedTable.substring(0, cell.index) + newCell + translatedTable.substring(cell.index + cell.fullMatch.length);
    }
  }
  return translatedTable;
}

/** Translates the cells of every table in chunks of 80; any failure returns the tables unchanged (ok: false). */
async function translateAllTablesAtOnce(
  tables: ReadonlyArray<{ html: string; index: number }>,
  langName: string,
  deps: TranslateDeps,
): Promise<{ tables: Array<{ html: string; index: number }>; ok: boolean }> {
  if (tables.length === 0) return { tables: [], ok: true };
  const tableData: Array<{ originalHtml: string; contentIndex: number; cells: Cell[]; textContents: string[]; textStartIndex: number }> = [];
  let allTextContents: string[] = [];
  for (const t of tables) {
    const { cells, textContents } = extractTableTextContent(t.html);
    tableData.push({ originalHtml: t.html, contentIndex: t.index, cells, textContents, textStartIndex: allTextContents.length });
    allTextContents = allTextContents.concat(textContents);
  }
  if (allTextContents.length === 0) return { tables: [...tables], ok: true };

  const chunks: string[][] = [];
  for (let i = 0; i < allTextContents.length; i += CELL_CHUNK_SIZE) chunks.push(allTextContents.slice(i, i + CELL_CHUNK_SIZE));
  const translatedLines: string[] = [];
  try {
    for (let c = 0; c < chunks.length; c++) {
      const chunk = chunks[c];
      const translatedText = await deps.call(renderTablePrompt(langName, chunk), 'table');
      let chunkLines = translatedText.split('\n---CELL---\n').map((l) => l.trim());
      if (chunkLines.length !== chunk.length) {
        const altSplit = translatedText.split(/---CELL---/gi).map((l) => l.trim()).filter((l) => l.length > 0);
        if (altSplit.length === chunk.length) {
          chunkLines = altSplit;
        } else {
          const newlineSplit = translatedText.split('\n').map((l) => l.trim()).filter((l) => l.length > 0 && !l.match(/^---CELL---$/i));
          chunkLines = newlineSplit.length >= chunk.length ? newlineSplit.slice(0, chunk.length) : [...newlineSplit, ...Array<string>(chunk.length - newlineSplit.length).fill('')];
        }
      }
      if (chunkLines.length < chunk.length) chunkLines = [...chunkLines, ...Array<string>(chunk.length - chunkLines.length).fill('')];
      else if (chunkLines.length > chunk.length) chunkLines = chunkLines.slice(0, chunk.length);
      translatedLines.push(...chunkLines);
      if (c < chunks.length - 1 && deps.sleep) await deps.sleep(500);
    }
    const translatedTables: Array<{ html: string; index: number }> = [];
    for (const data of tableData) {
      const tableTranslations = translatedLines.slice(data.textStartIndex, data.textStartIndex + data.textContents.length);
      translatedTables.push({ html: rebuildTableWithTranslations(data.originalHtml, data.cells, tableTranslations), index: data.contentIndex });
    }
    return { tables: translatedTables, ok: true };
  } catch {
    return { tables: [...tables], ok: false };
  }
}

function extractBetween(text: string, startDelim: string, endDelim: string): string {
  const startIdx = text.indexOf(startDelim);
  if (startIdx === -1) return '';
  const contentStart = startIdx + startDelim.length;
  const endIdx = text.indexOf(endDelim, contentStart);
  if (endIdx === -1) {
    if (startDelim === '===CONTENT===') {
      const excerptIdx = text.indexOf('===EXCERPT===', contentStart);
      if (excerptIdx !== -1) return text.substring(contentStart, excerptIdx).trim();
    }
    return text.substring(contentStart).trim();
  }
  return text.substring(contentStart, endIdx).trim();
}

/** The live translateToLanguage(); throws TranslationRejectedError for an unusable answer. */
export async function translateToLanguage(original: OriginalArticle, langName: string, langCode: string, deps: TranslateDeps): Promise<TranslatedArticle> {
  const translateStartTime = deps.now();
  const hasSpecialChars = langCode === 'hu' || langCode === 'fi' || langCode === 'cs' || langCode === 'pl';

  // 1. figure drawings (inline SVG) and table placeholders
  const svg = hideSvgs(original.content);
  const tableBlocks: Array<{ original: string; placeholder: string }> = [];
  const tablePattern = /<table[^>]*>[\s\S]*?<\/table>/gi;
  let tableMatch: RegExpExecArray | null;
  let contentForTranslation = svg.html;
  let tableIndex = 0;
  const tableMatches: Array<{ match: string; index: number }> = [];
  while ((tableMatch = tablePattern.exec(svg.html)) !== null) tableMatches.push({ match: tableMatch[0], index: tableMatch.index });
  for (let i = tableMatches.length - 1; i >= 0; i--) {
    const { match, index } = tableMatches[i];
    const placeholder = `<!--TABLE_${tableIndex}-->`;
    tableBlocks.unshift({ original: match, placeholder });
    contentForTranslation = contentForTranslation.substring(0, index) + placeholder + contentForTranslation.substring(index + match.length);
    tableIndex++;
  }

  // links -> <lN> tokens (after the tables, so links inside tables stay with their table)
  const hidden = hideLinks(contentForTranslation);
  contentForTranslation = hidden.html;
  const notes: string[] = [];

  // 2. main call and delimiter parse (3. one repeat when a link token is broken)
  let parsed = parseMain(await deps.call(renderTranslatePrompt(original, contentForTranslation, langName, langCode), 'main'), original, langCode);
  let tokenErrors = checkLinkTokens(parsed.content, hidden);
  if (tokenErrors.length > 0) {
    const retryNote = `\n\nYOUR PREVIOUS ANSWER BROKE THESE LINK TAGS. Translate again and keep each one exactly once, opened and closed:\n${describeTokenErrors(tokenErrors)}`;
    const again = parseMain(await deps.call(renderTranslatePrompt(original, contentForTranslation, langName, langCode, retryNote), 'main'), original, langCode);
    const againErrors = checkLinkTokens(again.content, hidden);
    parsed = again;
    tokenErrors = againErrors;
    if (againErrors.length > 0) notes.push(`links_dropped:${[...tokensToDrop(againErrors)].join(',')}`);
    else notes.push('links_retried');
  }
  const elapsedAfterMain = deps.now() - translateStartTime;
  const { title, slug, excerpt } = parsed;
  let content = parsed.content;
  let metaTitle = parsed.metaTitle;
  let metaDescription = parsed.metaDescription;

  // length-ratio check warns only; a near-empty answer is rejected
  const minLengthRatio = hasSpecialChars ? 0.5 : 0.6;
  if (content.length / original.content.length < minLengthRatio && original.content.length > 3000) {
    console.warn(`[microns-ops] translation shorter than expected language=${langCode} original=${original.content.length} translated=${content.length}`);
  }
  if (content.length < 200) {
    throw new TranslationRejectedError(`Translated content for ${langName} is empty or truncated (${content.length} chars)`);
  }

  // 4. links back (a token still broken after the repeat keeps its words as plain text)
  content = restoreLinks(content, hidden, tokensToDrop(tokenErrors));

  // 5. meta fields: checked, re-asked, never cut
  let fittedTitle = fitMetaTitle(metaTitle);
  let descOk = metaDescriptionOk(metaDescription);
  for (let attempt = 0; attempt < META_ATTEMPTS && (fittedTitle === null || !descOk); attempt++) {
    const answer = await deps.call(renderMetaPrompt(langName, title, metaTitle, metaDescription), 'meta');
    const t = extractBetween(answer, '===META_TITLE===', '===META_DESCRIPTION===');
    const d = extractBetween(answer, '===META_DESCRIPTION===', '===END===');
    if (fittedTitle === null && t) {
      metaTitle = t;
      fittedTitle = fitMetaTitle(t);
    }
    if (!descOk && d) {
      metaDescription = d;
      descOk = metaDescriptionOk(d);
    }
  }
  if (fittedTitle === null) fittedTitle = fitMetaTitle(title);
  if (fittedTitle === null) notes.push(`meta_title_length:${metaTitle.length}`);
  else metaTitle = fittedTitle;
  metaDescription = metaDescription.trim();
  if (!descOk) notes.push(`meta_description_length:${metaDescription.length}`);

  // 6. restore the tables
  for (let i = 0; i < tableBlocks.length; i++) {
    const placeholder = tableBlocks[i].placeholder;
    const originalTable = tableBlocks[i].original;
    if (content.includes(placeholder)) {
      content = content.replace(placeholder, () => originalTable);
      continue;
    }
    const patterns = [
      new RegExp(`<!--\\s*TABLE\\s*_?\\s*${i}\\s*-->`, 'gi'),
      new RegExp(`<!--\\s*TABLE${i}\\s*-->`, 'gi'),
      new RegExp(`<!-+\\s*TABLE\\s*_?\\s*${i}\\s*-+>`, 'gi'),
      new RegExp(`<!--TABLE_${i}-->`, 'gi'),
    ];
    let found = false;
    for (const pattern of patterns) {
      if (pattern.test(content)) {
        content = content.replace(pattern, () => originalTable);
        found = true;
        break;
      }
    }
    if (!found) {
      const patterns1Based = [
        new RegExp(`<!--\\s*TABLE\\s*_?\\s*${i + 1}\\s*-->`, 'gi'),
        new RegExp(`<!--\\s*TABLE${i + 1}\\s*-->`, 'gi'),
        new RegExp(`<!--TABLE_${i + 1}-->`, 'gi'),
      ];
      for (const pattern of patterns1Based) {
        if (pattern.test(content)) {
          content = content.replace(pattern, () => originalTable);
          break;
        }
      }
    }
  }
  const remainingComments = content.match(/<!--\s*TABLE\s*_?\s*\d+\s*-->/gi);
  if (remainingComments && remainingComments.length > 0) {
    for (const comment of remainingComments) {
      const numberMatch = comment.match(/(\d+)/);
      if (numberMatch) {
        let idx = parseInt(numberMatch[1], 10);
        if (idx >= tableBlocks.length) idx = Math.max(0, tableBlocks.length - 1);
        if (tableBlocks.length > 0) {
          const escapedComment = comment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const tbl = tableBlocks[idx].original;
          content = content.replace(new RegExp(escapedComment, 'g'), () => tbl);
        }
      }
    }
  }
  const oldStyleMatches = content.match(/__\s*TABLE\s*[_\s]*PLACEHOLDER\s*[_\s]*\d+\s*__/gi);
  if (oldStyleMatches && oldStyleMatches.length > 0) {
    for (const oldPlaceholder of oldStyleMatches) {
      const numberMatch = oldPlaceholder.match(/(\d+)/);
      if (numberMatch) {
        let idx = parseInt(numberMatch[1], 10);
        if (idx >= tableBlocks.length) idx = Math.max(0, tableBlocks.length - 1);
        if (tableBlocks.length > 0) {
          const escapedPlaceholder = oldPlaceholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const tbl = tableBlocks[idx].original;
          content = content.replace(new RegExp(escapedPlaceholder, 'g'), () => tbl);
        }
      }
    }
  }
  const anyRemaining = content.match(/<!--\s*TABLE[^>]*-->|__\s*TABLE[^_]*__/gi);
  if (anyRemaining && anyRemaining.length > 0 && tableBlocks.length > 0) {
    const firstTbl = tableBlocks[0].original;
    for (const remaining of anyRemaining) {
      const escapedRemaining = remaining.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      content = content.replace(new RegExp(escapedRemaining, 'g'), () => firstTbl);
    }
  }

  // 6. table cells (skipped when the main call used the 90 s budget)
  let tablesTranslated: boolean | null = tableBlocks.length > 0 ? false : null;
  const elapsedBeforeTables = Math.max(elapsedAfterMain, deps.now() - translateStartTime);
  if (elapsedBeforeTables <= TABLE_TRANSLATION_BUDGET_MS) {
    const translationTablePattern = /<table[^>]*>[\s\S]*?<\/table>/gi;
    const allTables: Array<{ html: string; index: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = translationTablePattern.exec(content)) !== null) allTables.push({ html: m[0], index: m.index });
    if (allTables.length > 0) {
      const translated = await translateAllTablesAtOnce(allTables, langName, deps);
      for (let i = translated.tables.length - 1; i >= 0; i--) {
        const { html: translatedHtml, index } = translated.tables[i];
        const originalLength = allTables[i].html.length;
        content = content.substring(0, index) + translatedHtml + content.substring(index + originalLength);
      }
      tablesTranslated = translated.ok;
    }
  }

  // broken tables -> originals
  content = repairBrokenTables(content, tableBlocks);

  // figure drawings back, their labels translated (English labels kept when the call fails)
  if (svg.blocks.length > 0) {
    const restored = restoreSvgs(content, svg.blocks);
    content = restored.html;
    if (restored.missing > 0) notes.push(`svg_missing:${restored.missing}`);
    const labels = await translateSvgLabels(content, langName, deps);
    content = labels.html;
    if (!labels.ok) notes.push('svg_labels_kept');
  }

  // 7. addresses for the language, spacing around inline elements
  if (deps.links) {
    const r = linkPass(content, langCode, deps.links.ctx, deps.links.index);
    content = r.html;
    if (r.unresolved.length > 0) notes.push(`links_unresolved:${r.unresolved.length}`);
  } else {
    content = normalizeInlineSpacing(content);
  }

  return { title, slug, content, excerpt, metaTitle, metaDescription, tablesTranslated, notes };
}

interface ParsedMain {
  title: string;
  slug: string;
  content: string;
  excerpt: string;
  metaTitle: string;
  metaDescription: string;
}

/** The delimiter parse of a main answer with the live fallbacks; throws TranslationRejectedError when unusable. */
function parseMain(response: string, original: OriginalArticle, langCode: string): ParsedMain {
  const title = extractBetween(response, '===TITLE===', '===SLUG===') || original.title;
  const slugRaw = extractBetween(response, '===SLUG===', '===CONTENT===');
  const slug = slugRaw ? makeSlug(slugRaw) : makeSlug(title);
  let content = extractBetween(response, '===CONTENT===', '===EXCERPT===');
  if (!content || content.length < 100) {
    const contentStart = response.indexOf('===CONTENT===');
    if (contentStart !== -1) {
      const contentStartPos = contentStart + '===CONTENT==='.length;
      const nextDelims = [
        response.indexOf('===EXCERPT===', contentStartPos),
        response.indexOf('===META_TITLE===', contentStartPos),
        response.indexOf('===META_DESCRIPTION===', contentStartPos),
        response.indexOf('===END===', contentStartPos),
      ].filter((idx) => idx !== -1);
      if (nextDelims.length > 0) content = response.substring(contentStartPos, Math.min(...nextDelims)).trim();
    }
    if (!content || content.length < 100) {
      throw new TranslationRejectedError(`Failed to extract translated content for ${langCode}. Response may be malformed or truncated.`);
    }
  }
  const excerpt = extractBetween(response, '===EXCERPT===', '===META_TITLE===') || original.excerpt;
  const metaTitle = extractBetween(response, '===META_TITLE===', '===META_DESCRIPTION===') || title;
  const metaDescription = extractBetween(response, '===META_DESCRIPTION===', '===END===') || original.metaDescription;
  return { title, slug, content, excerpt, metaTitle, metaDescription };
}

function positions(content: string, pattern: RegExp): number[] {
  const out: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(content)) !== null) out.push(match.index);
  return out;
}

function isSingleTable(html: string): boolean {
  const open = (html.match(/<table[^>]*>/gi) || []).length;
  const close = (html.match(/<\/table>/gi) || []).length;
  return open === close && open === 1;
}

/** The live repair passes: a table without a closing tag before the next table is replaced by its original. */
function repairBrokenTables(input: string, tableBlocks: ReadonlyArray<{ original: string }>): string {
  let content = input;
  const tableOpenMatches = positions(content, /<table[^>]*>/gi);
  const tableCloseMatches = positions(content, /<\/table>/gi);
  const broken: Array<{ match: string; index: number; tableIndex: number }> = [];
  for (let i = 0; i < tableOpenMatches.length; i++) {
    const openIndex = tableOpenMatches[i];
    const nextOpenIndex = i < tableOpenMatches.length - 1 ? tableOpenMatches[i + 1] : content.length;
    const closingTagInRange = tableCloseMatches.find((closeIndex) => closeIndex > openIndex && closeIndex < nextOpenIndex);
    if (!closingTagInRange) broken.push({ match: content.substring(openIndex, nextOpenIndex), index: openIndex, tableIndex: i });
  }
  for (let i = broken.length - 1; i >= 0; i--) {
    const b = broken[i];
    const originalTable = tableBlocks[Math.min(b.tableIndex, tableBlocks.length - 1)]?.original;
    if (originalTable !== undefined && isSingleTable(originalTable)) {
      content = content.substring(0, b.index) + originalTable + content.substring(b.index + b.match.length);
    }
  }

  const tableCountAfter = (content.match(/<table[^>]*>/gi) || []).length;
  const tableCloseCountAfter = (content.match(/<\/table>/gi) || []).length;
  if (tableCountAfter !== tableCloseCountAfter) {
    if (tableCloseCountAfter < tableCountAfter && tableBlocks.length > 0) {
      const openPositions = positions(content, /<table[^>]*>/gi);
      const closePositions = positions(content, /<\/table>/gi);
      const tablesToFix: Array<{ openIndex: number; tableIndex: number }> = [];
      for (let i = 0; i < openPositions.length; i++) {
        const openIndex = openPositions[i];
        const nextOpenIndex = i < openPositions.length - 1 ? openPositions[i + 1] : content.length;
        if (!closePositions.some((closeIndex) => closeIndex > openIndex && closeIndex < nextOpenIndex)) tablesToFix.push({ openIndex, tableIndex: i });
      }
      for (let i = tablesToFix.length - 1; i >= 0; i--) {
        const { openIndex, tableIndex } = tablesToFix[i];
        const originalTable = tableBlocks[Math.min(tableIndex, tableBlocks.length - 1)].original;
        const nextOpenIndex = tableIndex < openPositions.length - 1 ? openPositions[tableIndex + 1] : content.length;
        const brokenTableBlock = content.substring(openIndex, nextOpenIndex);
        if (isSingleTable(originalTable)) {
          content = content.substring(0, openIndex) + originalTable + content.substring(openIndex + brokenTableBlock.length);
        }
      }
    } else if (tableCloseCountAfter < tableCountAfter) {
      for (let i = 0; i < tableCountAfter - tableCloseCountAfter; i++) content += '</tbody></table>';
    }
  }
  return content;
}

// ---------------------------------------------------------------------------------------------------------------
// Figure drawings (SEO work order 2026-12-15, Phase 7.1 item 8): inline <svg> in <figure class="article-figure">.
// The drawing never goes to the main call (a model rewrites coordinates); it is hidden behind <!--SVG_n-->, put
// back afterwards, and only the words of its <title>, <desc>, <text> and <tspan> elements are translated, through
// the table-cell prompt. The figcaption is ordinary text and goes through the main call.

const SVG_RE = /<svg\b[\s\S]*?<\/svg>/gi;

export function hideSvgs(html: string): { html: string; blocks: string[] } {
  const blocks: string[] = [];
  const out = html.replace(SVG_RE, (m) => {
    blocks.push(m);
    return `<!--SVG_${blocks.length - 1}-->`;
  });
  return { html: out, blocks };
}

/** Puts the drawings back; a lost placeholder is put into the next figure that has no drawing, in order. */
export function restoreSvgs(html: string, blocks: readonly string[]): { html: string; missing: number } {
  let out = html;
  const lost: number[] = [];
  blocks.forEach((b, i) => {
    const re = new RegExp(`<!--\\s*SVG_?\\s*${i}\\s*-->`, 'i');
    if (re.test(out)) out = out.replace(re, () => b);
    else lost.push(i);
  });
  let missing = 0;
  for (const i of lost) {
    // the first figure whose content (up to its </figure>) has no drawing or photo
    let placed = false;
    const figRe = /<figure\b[^>]*class="article-figure"[^>]*>([\s\S]*?)<\/figure>/gi;
    let f: RegExpExecArray | null;
    while ((f = figRe.exec(out)) !== null) {
      if (/<svg\b|<img\b/i.test(f[1])) continue;
      const at = f.index + f[0].indexOf('>') + 1;
      out = out.slice(0, at) + blocks[i] + out.slice(at);
      placed = true;
      break;
    }
    if (!placed) missing++;
  }
  out = out.replace(/<!--\s*SVG_?\s*\d+\s*-->/gi, '');
  return { html: out, missing };
}

/** The words right after an opening <title>, <desc>, <text> or <tspan> (labels are one text node each). */
const SVG_TEXT_RE = /(<(title|desc|text|tspan)\b[^>]*>)([^<]+)(?=<)/gi;

/** Translates the words of every drawing (labels with no letters stay as they are). */
export async function translateSvgLabels(html: string, langName: string, deps: TranslateDeps): Promise<{ html: string; ok: boolean }> {
  const svgs = [...html.matchAll(SVG_RE)];
  if (svgs.length === 0) return { html, ok: true };
  const texts: string[] = [];
  // a label with a word of three letters or more (units such as mm, Ra, µm and numbers stay as they are)
  const wanted = (t: string) => /\p{L}{3,}/u.test(t);
  for (const m of svgs) for (const t of m[0].matchAll(SVG_TEXT_RE)) if (wanted(t[3])) texts.push(t[3].trim());
  if (texts.length === 0) return { html, ok: true };
  const translated: string[] = [];
  try {
    for (let i = 0; i < texts.length; i += CELL_CHUNK_SIZE) {
      const chunk = texts.slice(i, i + CELL_CHUNK_SIZE);
      const answer = await deps.call(renderTablePrompt(langName, chunk), 'table');
      let lines = answer.split('\n---CELL---\n').map((l) => l.trim());
      if (lines.length !== chunk.length) lines = answer.split(/---CELL---/gi).map((l) => l.trim()).filter((l) => l.length > 0);
      if (lines.length !== chunk.length) return { html, ok: false };
      translated.push(...lines);
    }
  } catch {
    return { html, ok: false };
  }
  let k = 0;
  const esc = (t: string) => t.replace(/<[^>]*>/g, '').replace(/&(?!(amp|lt|gt|quot|#\d+);)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const out = html.replace(SVG_RE, (block) =>
    block.replace(SVG_TEXT_RE, (all, open: string, _tag: string, text: string) => {
      if (!wanted(text)) return all;
      const t = translated[k++];
      return t ? `${open}${esc(t)}` : all;
    }),
  );
  return { html: out, ok: true };
}
