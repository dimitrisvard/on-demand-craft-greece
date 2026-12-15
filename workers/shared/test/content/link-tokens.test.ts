// Phase 2.2: links hidden from the translation model as <lN> tokens, checked and restored.

import { describe, expect, it } from 'vitest';
import { checkLinkTokens, describeTokenErrors, hideLinks, restoreLinks, tokensToDrop } from '../../src/content/link-tokens';

const SRC = '<h2>Fits</h2><p>See <a data-link="article:abc" href="/en/blog/x">hemming edges</a> and <span data-link="article:def">bending</span>, <span class="n">plain</span> <a href="/en/quote"><strong>quote</strong></a>.</p>';

describe('hideLinks', () => {
  it('replaces every link element by a numbered token and hides all attributes', () => {
    const h = hideLinks(SRC);
    expect(h.html).toBe('<h2>Fits</h2><p>See <l1>hemming edges</l1> and <l2>bending</l2>, <span class="n">plain</span> <l3><strong>quote</strong></l3>.</p>');
    expect(h.html).not.toContain('href');
    expect(h.html).not.toContain('data-link');
    expect([...h.links.keys()]).toEqual([1, 2, 3]);
    expect(h.links.get(2)).toEqual({ open: '<span data-link="article:def">', name: 'span', inHeading: false });
  });

  it('round trip: restore(hide(x)) === x', () => {
    const h = hideLinks(SRC);
    expect(restoreLinks(h.html, h)).toBe(SRC);
    const inHead = '<h3>About <a href="/en/blog/y">y</a></h3>';
    const h2 = hideLinks(inHead);
    expect(h2.links.get(1)!.inHeading).toBe(true);
    expect(restoreLinks(h2.html, h2)).toBe(inHead);
  });
});

describe('checkLinkTokens', () => {
  const h = hideLinks(SRC);
  it('an intact translation, tokens moved within the sentence, has no errors', () => {
    expect(checkLinkTokens('<h2>Passungen</h2><p>Siehe <l2>Biegen</l2> und <l1>Falzkanten</l1>, <span class="n">x</span> <l3><strong>Angebot</strong></l3>.</p>', h)).toEqual([]);
  });
  it('missing, duplicated, unclosed, empty, nested, unknown and moved into a heading', () => {
    const errs = checkLinkTokens('<h2><l1>Passungen</l1></h2><p><l2>a <l9>b</l9></l2> <l3></l3> <l3>c</l3></p>', h);
    expect(errs).toEqual([
      { n: 1, problem: 'moved_into_heading' },
      { n: 3, problem: 'duplicated' },
      { n: 9, problem: 'unknown' },
    ]);
    expect(checkLinkTokens('<p><l1>a</l1> <l2>b <l3>c</l3></l2></p>', h)).toEqual([{ n: 3, problem: 'nested' }]);
    expect(checkLinkTokens('<p><l1>a</l1> <l2>b</l2> <l3> </l3></p>', h)).toEqual([{ n: 3, problem: 'empty' }]);
    expect(checkLinkTokens('<p><l1>a</l1> <l2>b <l3>c</l3></p>', h)).toEqual([{ n: 2, problem: 'unclosed' }, { n: 3, problem: 'nested' }]);
    expect(checkLinkTokens('<p><l1>a</l1></p>', h)).toEqual([{ n: 2, problem: 'missing' }, { n: 3, problem: 'missing' }]);
    expect(describeTokenErrors([{ n: 2, problem: 'moved_into_heading' }])).toBe('<l2>: moved into heading');
  });
  it('<l12> is not <l1>', () => {
    const many = hideLinks(Array.from({ length: 12 }, (_, i) => `<a href="/en/blog/a${i}">t${i}</a>`).join(' '));
    expect(checkLinkTokens(many.html, many)).toEqual([]);
    expect(checkLinkTokens(many.html.replace('<l12>t11</l12>', 't11'), many)).toEqual([{ n: 12, problem: 'missing' }]);
  });
});

describe('restoreLinks with dropped tokens', () => {
  it('a dropped or unknown token keeps its text and loses its tags', () => {
    const h = hideLinks(SRC);
    const translated = '<h2>Passungen</h2><p>Siehe <l1>Falzkanten</l1> und <l2>Biegen</l2> <l3><strong>Angebot</strong></l3> <l7>x</l7>.</p>';
    const errs = checkLinkTokens(translated, h);
    expect(errs).toEqual([{ n: 7, problem: 'unknown' }]);
    const out = restoreLinks(translated, h, tokensToDrop([{ n: 2, problem: 'unclosed' }]));
    expect(out).toBe('<h2>Passungen</h2><p>Siehe <a data-link="article:abc" href="/en/blog/x">Falzkanten</a> und Biegen <a href="/en/quote"><strong>Angebot</strong></a> x.</p>');
    expect(out).not.toMatch(/<\/?l\d/);
  });
});
