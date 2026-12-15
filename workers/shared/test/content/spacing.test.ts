import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { serialize, tagSequence, tokenize } from '../../src/content/html-tokens';
import { normalizeInlineSpacing as n, trimBlockEdges } from '../../src/content/spacing';

describe('tokenize', () => {
  it('is lossless', () => {
    const samples = [
      '<p>a <a href="/x">b</a>, c</p>',
      '<p>1 < 2 and 3 > 2</p>',
      "<a href='/a>b' title=\"x > y\">t</a>",
      '<!-- c --><br/><img src=x alt="a">tail',
      '<p>unterminated <a href="x"',
      '',
    ];
    for (const s of samples) expect(serialize(tokenize(s))).toBe(s);
  });
  it('keeps quoted > inside attributes', () => {
    expect(tagSequence("<a title='x > y' href=\"/z\">t</a>")).toEqual(['a', '/a']);
  });
});

describe('normalizeInlineSpacing', () => {
  it('comma before a link', () => expect(n('<p>results,<a href="/x">link</a> next</p>')).toBe('<p>results, <a href="/x">link</a> next</p>'));
  it('word glued on both sides', () => expect(n('<p>see<a href="/x">this</a>now</p>')).toBe('<p>see <a href="/x">this</a> now</p>'));
  it('bold label', () => expect(n('<li><strong>Label:</strong>Text</li>')).toBe('<li><strong>Label:</strong> Text</li>'));
  it('bold label followed by a link', () => expect(n('<p><strong>Note:</strong><a href="/x">link</a></p>')).toBe('<p><strong>Note:</strong> <a href="/x">link</a></p>'));
  it('punctuation after a link stays glued', () => {
    for (const p of ['.', ',', ';', ':', '!', '?', ')', ']', '%', '/', '-', '–', '»', '”', '’', '…']) {
      expect(n(`<p>x <a href="/y">z</a>${p} w</p>`)).toBe(`<p>x <a href="/y">z</a>${p} w</p>`);
    }
  });
  it('no space after opening brackets, quotes, slashes, dashes', () => {
    for (const p of ['(', '[', '/', '-', '–', '«', '„', '“', '‘', '"', "'"]) {
      expect(n(`<p>x ${p}<a href="/y">z</a></p>`)).toBe(`<p>x ${p}<a href="/y">z</a></p>`);
    }
  });
  it('brackets around a link', () => expect(n('<p>a (<a href="/x">b</a>) c</p>')).toBe('<p>a (<a href="/x">b</a>) c</p>'));
  it('opening bracket after a link gets a space', () => expect(n('<p><a href="/x">b</a>(see)</p>')).toBe('<p><a href="/x">b</a> (see)</p>'));
  it('moves inner whitespace outside', () => expect(n('<p>a<a href="/x"> b </a>c</p>')).toBe('<p>a <a href="/x">b</a> c</p>'));
  it('moves inner whitespace out of nested inline elements', () => expect(n('<p>a<strong><a href="/x"> b</a></strong></p>')).toBe('<p>a <strong><a href="/x">b</a></strong></p>'));
  it('nested strong and link glued to the next word', () => expect(n('<p><strong><a href="/x">b</a></strong>c</p>')).toBe('<p><strong><a href="/x">b</a></strong> c</p>'));
  it('start of a block gets no space', () => expect(n('<p><a href="/x"> b</a> c</p>')).toBe('<p><a href="/x">b</a> c</p>'));
  it('units with sup are unchanged', () => expect(n('<p>10<sup>3</sup> mm and H<sub>2</sub>O</p>')).toBe('<p>10<sup>3</sup> mm and H<sub>2</sub>O</p>'));
  it('links inside table cells and list items', () => {
    expect(n('<table><tr><td>see,<a href="/x">y</a></td><td>z</td></tr></table>')).toBe('<table><tr><td>see, <a href="/x">y</a></td><td>z</td></tr></table>');
    expect(n('<ul><li>a<a href="/x">b</a>c</li></ul>')).toBe('<ul><li>a <a href="/x">b</a> c</li></ul>');
  });
  it('collapses space runs but keeps newlines and nbsp', () => {
    expect(n('<p>a  <a href="/x">b</a>   c</p>\n\n<p>d&nbsp;<em>e</em></p>')).toBe('<p>a <a href="/x">b</a> c</p>\n\n<p>d&nbsp;<em>e</em></p>');
  });
  it('entities at the edges', () => {
    expect(n('<p>a&nbsp;<a href="/x">b</a>&nbsp;c</p>')).toBe('<p>a&nbsp;<a href="/x">b</a>&nbsp;c</p>');
    expect(n('<p>a&amp;<a href="/x">b</a></p>')).toBe('<p>a&amp;<a href="/x">b</a></p>');
  });
  it('pre and code contents untouched', () => {
    const s = '<pre>x<a>y</a>z  w</pre><p>run <code>a  b<em>c</em>d</code>,ok</p>';
    expect(n(s)).toBe('<pre>x<a>y</a>z  w</pre><p>run <code>a  b<em>c</em>d</code>,ok</p>');
  });
  it('code element itself is spaced from words', () => expect(n('<p>call<code>f()</code>now</p>')).toBe('<p>call <code>f()</code> now</p>'));
  it('French keeps its own space before ; : ! ?', () => expect(n('<p>voir <a href="/x">ceci</a> : oui</p>', 'fr')).toBe('<p>voir <a href="/x">ceci</a> : oui</p>'));
  it('German closing quote is not spaced', () => {
    expect(n('<p>der „<a href="/x">Begriff</a>“ hier</p>', 'de')).toBe('<p>der „<a href="/x">Begriff</a>“ hier</p>');
    expect(n('<p>the <a href="/x">term</a>“quoted”</p>', 'en')).toBe('<p>the <a href="/x">term</a> “quoted”</p>');
  });
  it('letters of all 14 languages', () => {
    const words = ['Größe', 'été', 'año', 'città', 'één', 'żółć', 'ação', 'åäö', 'æøå', 'työstö', 'ődű', 'čřž'];
    for (const w of words) expect(n(`<p>${w}<a href="/x">${w}</a>${w}</p>`)).toBe(`<p>${w} <a href="/x">${w}</a> ${w}</p>`);
  });
  it('possessive and Hungarian suffix stay attached', () => {
    expect(n("<p><a href=\"/x\">Microns Hub</a>'s team</p>")).toBe("<p><a href=\"/x\">Microns Hub</a>'s team</p>");
    expect(n('<p><a href="/x">CNC</a>-vel</p>', 'hu')).toBe('<p><a href="/x">CNC</a>-vel</p>');
  });
  it('is idempotent', () => {
    const s = '<p>a,<a href="/x"> b </a>c<strong>d:</strong>e<strong>f</strong><a href="/y">g</a></p>';
    expect(n(n(s))).toBe(n(s));
  });
  it('never changes the tag sequence', () => {
    const s = '<div class="blog-post"><p>a,<a href="/x">b</a>c</p><table><thead><tr><th> h </th></tr></thead><tbody><tr><td>x<a href="/y">y</a></td></tr></tbody></table></div>';
    expect(tagSequence(n(s))).toEqual(tagSequence(s));
  });
});

describe('trimBlockEdges', () => {
  it('trims only block edges, never next to inline elements', () => {
    expect(trimBlockEdges('<p>  a <a href="/x">b</a> c  </p>')).toBe('<p>a <a href="/x">b</a> c</p>');
    expect(trimBlockEdges('<td>\n x </td>')).toBe('<td>x</td>');
  });
});

// Property test over the real corpus when a snapshot is available (SEO_CORPUS=/path/articles.json).
const corpus = process.env.SEO_CORPUS;
describe.skipIf(!corpus || !existsSync(corpus))('corpus property', () => {
  it('keeps tags and table structure, is idempotent', () => {
    const rows = JSON.parse(readFileSync(corpus as string, 'utf8')) as Array<{ content: string | null; language: string; slug: string }>;
    const strip = (h: string) => h.replace(/\s+/g, '');
    for (const r of rows) {
      const html = r.content ?? '';
      const out = n(html, r.language);
      expect(tagSequence(out), r.slug).toEqual(tagSequence(html));
      expect(n(out, r.language), r.slug).toBe(out);
      const tablesIn = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
      const tablesOut = out.match(/<table[\s\S]*?<\/table>/gi) ?? [];
      expect(tablesOut.length, r.slug).toBe(tablesIn.length);
      tablesIn.forEach((t, i) => expect(strip(tablesOut[i]), r.slug).toBe(strip(t)));
    }
  }, 300_000);
});
