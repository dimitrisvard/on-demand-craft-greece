// The sections of the search index (src/site-index/sections.ts): what a page is split into and what is left out.

import { describe, expect, it } from 'vitest';
import { SECTION_CHARS, sectionsOf } from '../../src/site-index/sections';

const words = (n: number, w = 'Wort'): string => Array.from({ length: n }, (_, i) => `${w}${i}.`).join(' ');

describe('sectionsOf', () => {
  it('starts a section at every H2; the H1 is not text; H3 is a line; entities are decoded', () => {
    expect(sectionsOf('<h1>Title</h1><p>Lead &amp; more.</p><h2>One <em>part</em></h2><p>A&nbsp;b.<br>c</p><h3>Sub</h3><ul><li>x</li><li>y</li></ul><h2>Empty</h2><h2>Two</h2><p>5 &lt; 6 µm</p>')).toEqual([
      { heading: '', text: 'Lead & more.' },
      { heading: 'One part', text: 'A b.\nc\nSub\nx\ny' },
      { heading: 'Two', text: '5 < 6 µm' },
    ]);
  });

  it('leaves out navigation, scripts, the legal line, and lists of links', () => {
    const html = `<nav aria-label="breadcrumb"><p><a href="/">Home</a></p></nav><header><h1>T</h1><p>Lead.</p></header>
      <section id="a"><h2>A</h2><p>See <a href="/x">the guide</a> for the limits of thin walls.</p><p><a href="/q">Get a quote</a> <a href="/c">Talk to us</a></p></section>
      <section id="related"><h2>Related</h2><ul><li><a href="/1">First page</a></li><li><a href="/2">Second page</a></li></ul></section>
      <script>var x = '<h2>no</h2>';</script><nav><ul><li>Services<ul><li><a href="/s">S</a></li></ul></li></ul></nav><p class="legal">Company, Street 1</p>`;
    expect(sectionsOf(html)).toEqual([
      { heading: '', text: 'Lead.' },
      { heading: 'A', text: 'See the guide for the limits of thin walls.' },
    ]);
  });

  it('a section without an id is text like any other', () => {
    expect(sectionsOf('<section><h2>B</h2><p>Text.</p></section>')).toEqual([{ heading: 'B', text: 'Text.' }]);
  });

  it('a table row is one line, and a part that starts inside a table repeats the head row', () => {
    const row = (i: number) => `<tr><td><p>Grade ${i}</p></td><td>${words(12)}</td></tr>`;
    const out = sectionsOf(`<h2>T</h2><table><thead><tr><th>Grade</th><th>Use</th></tr></thead><tbody>${Array.from({ length: 30 }, (_, i) => row(i)).join('')}</tbody></table><p>After.</p>`);
    expect(out.length).toBeGreaterThan(1);
    for (const s of out) expect(s.text.startsWith('Grade | Use\nGrade ')).toBe(true);
    expect(out[0].text.split('\n')[1]).toBe(`Grade 0 | ${words(12)}`);
    expect(out.at(-1)!.text.endsWith('\nAfter.')).toBe(true);
    expect(out.map((s) => s.text).join('\n').match(/Grade \d+ \|/g)).toHaveLength(30);
  });

  it('long text is cut at sentence ends below the limit and loses no word', () => {
    const text = words(2000);
    const out = sectionsOf(`<h2>L</h2><p>${text}</p><p>${words(300, 'x')}</p>`);
    for (const s of out.slice(0, -1)) {
      expect(s.text.length).toBeLessThanOrEqual(SECTION_CHARS);
      expect(s.text.endsWith('.')).toBe(true);
    }
    expect(out.map((s) => s.text).join(' ').replace(/\s+/g, ' ')).toBe(`${text} ${words(300, 'x')}`);
  });

  it('a part ends early before a sub-heading; a short rest joins the part before it', () => {
    const out = sectionsOf(`<h2>H</h2><p>${words(120)}</p><h3>Next</h3><p>${words(60)}</p>`);
    expect(out).toHaveLength(2);
    expect(out[1].text.startsWith('Next\n')).toBe(true);
    expect(sectionsOf(`<h2>H</h2><p>${words(170)}</p><h3>Next</h3><p>short</p>`)).toHaveLength(1);
  });

  it.each(['<', '<!--', '<p ', '<nav>', '<h2>', '<a>', '<td>', '<table><tr>', '</a', 'x '])('stays fast on 1 MB of %s', (part) => {
    const started = performance.now();
    sectionsOf(part.repeat(Math.ceil(1_000_000 / part.length)));
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
