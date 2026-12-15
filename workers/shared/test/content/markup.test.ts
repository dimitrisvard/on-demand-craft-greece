import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { tagSequence } from '../../src/content/html-tokens';
import { cleanArticleMarkup as c } from '../../src/content/markup';

describe('cleanArticleMarkup', () => {
  it('removes spacer <br> between blocks and keeps line breaks in running text', () => {
    expect(c('<p>a</p><br><br>\n<p>b</p>')).toBe('<p>a</p>\n<p>b</p>');
    expect(c('<h2>T</h2><br/><p>x<br>y</p>')).toBe('<h2>T</h2><p>x<br>y</p>');
    expect(c('<p>text<br></p>')).toBe('<p>text</p>');
    expect(c('<ul><li>a<br></li></ul>')).toBe('<ul><li>a</li></ul>');
    expect(c('<p>x<br><strong>y</strong></p>')).toBe('<p>x<br><strong>y</strong></p>');
  });

  it('leaves <br> inside table cells alone', () => {
    const t = '<table><tbody><tr><td><br></td><td>a<br>b</td></tr></tbody></table>';
    expect(c(t)).toBe(t);
  });

  it('removes empty paragraphs', () => {
    expect(c('<p>a</p><p> </p><p>&nbsp;</p><p><br></p><p>b</p>')).toBe('<p>a</p><p>b</p>');
  });

  it('removes inline styles, also on tables, without changing table tags', () => {
    const html = '<table border="1" style="width:100%; border-collapse: collapse;"><tr><td style="padding:4px">a</td></tr></table><p style="color:red">x</p>';
    const out = c(html);
    expect(out).toBe('<table border="1"><tr><td>a</td></tr></table><p>x</p>');
    expect(tagSequence(out)).toEqual(tagSequence(html));
  });

  it('turns a body <h1> into <h2> and fixes heading jumps', () => {
    expect(c('<h1>T</h1><p>x</p>')).toBe('<h2>T</h2><p>x</p>');
    expect(c('<h3>A</h3><h2>B</h2><h4>C</h4><h2>D</h2>')).toBe('<h2>A</h2><h2>B</h2><h3>C</h3><h2>D</h2>');
    expect(c('<h2>A</h2><h3>B</h3><h4>C</h4>')).toBe('<h2>A</h2><h3>B</h3><h4>C</h4>');
  });

  it('adds scope="col" to header cells in thead only', () => {
    expect(c('<table><thead><tr><th>A</th><th scope="col">B</th></tr></thead><tbody><tr><th>r</th><td>1</td></tr></tbody></table>'))
      .toBe('<table><thead><tr><th scope="col">A</th><th scope="col">B</th></tr></thead><tbody><tr><th>r</th><td>1</td></tr></tbody></table>');
  });

  it('converts Markdown bold, not inside code', () => {
    expect(c('<p>**Nota:** texto</p>')).toBe('<p><strong>Nota:</strong> texto</p>');
    expect(c('<pre>a **b** c</pre>')).toBe('<pre>a **b** c</pre>');
  });

  it('is idempotent', () => {
    const html = '<h1>T</h1><br><p></p><h4>x</h4><p style="a">**b**<br></p><table><thead><tr><th>h</th></tr></thead></table>';
    expect(c(c(html))).toBe(c(html));
  });
});

// Property test over the real corpus when a snapshot is available (SEO_CORPUS=/path/articles.json).
const corpus = process.env.SEO_CORPUS;
describe.skipIf(!corpus || !existsSync(corpus))('corpus property', () => {
  it('keeps every table tag, is idempotent, removes no text', () => {
    const rows = JSON.parse(readFileSync(corpus as string, 'utf8')) as Array<{ content: string | null; slug: string }>;
    const text = (h: string) => h.replace(/<[^>]+>/g, '').replace(/\*\*/g, '').replace(/\s+|&nbsp;/g, '');
    const tableTags = (h: string) => (h.match(/<table[\s\S]*?<\/table>/gi) ?? []).map((t) => tagSequence(t).join(' '));
    for (const r of rows) {
      const html = r.content ?? '';
      const out = c(html);
      expect(c(out), r.slug).toBe(out);
      expect(tableTags(out), r.slug).toEqual(tableTags(html));
      expect(text(out), r.slug).toBe(text(html));
    }
  }, 300_000);
});
