// Plain text of leads (browser test, remark 9: I&#x27;m and &#x2F; in the lead feed).

import { describe, expect, it } from 'vitest';
import { decodeEntities, plainLead, plainPostText } from '../../src/business/post-text';

describe('text of a post', () => {
  it.each([
    ['I&#x27;m looking for a CNC shop', "I'm looking for a CNC shop"],
    ['https:&#x2F;&#x2F;example.test&#x2F;a', 'https://example.test/a'],
    ['Q&amp;A: 10 &#177;0.05&nbsp;mm', 'Q&A: 10 \u00b10.05 mm'],
    ['I&amp;#x27;m, twice &amp;amp; encoded', "I'm, twice & encoded"],
    ['It&#146;s &#8220;fine&#8221; &frac12;', 'It\u2019s \u201cfine\u201d \u00bd'],
    ['line&#10;end&#x200B;', 'line\nend'],
    ['\u{1F600} &#x1F600;', '\u{1F600} \u{1F600}'],
    ['R&D & AT&T; a &copyx; &unknown; &#; &#xZZ;', 'R&D & AT&T; a &copyx; &unknown; &#; &#xZZ;'],
    ['a &constructor; b', 'a &constructor; b'],
    ["I'm plain", "I'm plain"],
    ['', ''],
  ])('%s', (raw, plain) => {
    expect(plainPostText(raw)).toBe(plain);
    expect(plainPostText(plain)).toBe(plain);
  });

  it('a number that is no character becomes a space', () => {
    expect(decodeEntities('a&#0;b&#x0;c&#8;d&#xD800;e&#x110000;f&#99999999999999999999;g')).toBe('a b c d e f g');
  });

  it('tags somebody wrote as text stay text', () => {
    expect(plainPostText('&lt;script&gt;alert(1)&lt;&#x2F;script&gt;')).toBe('<script>alert(1)</script>');
  });
});

describe('plainLead', () => {
  it('title, text and author; other fields, addresses and empty values stay as they are', () => {
    const row = { id: 'x', title: 'I&#x27;m', body: null, author: 'a&amp;b', source_url: 'https://example.test/?a=1&amp;b=2', score: 3 };
    expect(plainLead(row)).toEqual({ ...row, title: "I'm", author: 'a&b' });
    expect(row.title).toBe('I&#x27;m');
  });
});
