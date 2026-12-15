// Phase 2.4 item 5: the outbound-link validator.

import { describe, expect, it } from 'vitest';
import type { PoolEntry } from '../../src/content/links';
import { validateOutboundLinks } from '../../src/content/link-validate';

const POOL: Record<string, PoolEntry> = {
  'iso-2768': { id: 'iso-2768', url: 'https://www.iso.org/standard/1.html', status: 'active' },
  'iso-286': { id: 'iso-286', url: 'https://www.iso.org/standard/2.html', status: 'blocked_check' },
  'iso-old': { id: 'iso-old', url: 'https://www.iso.org/standard/3.html', status: 'dead' },
  'astm-a967': { id: 'astm-a967', url: 'https://www.astm.org/a967.html', status: 'active' },
};
const pool = (id: string) => POOL[id] ?? null;
const src = (id: string, text = 'the standard') => `<a href="${POOL[id]?.url ?? 'https://x.test'}" data-link="src:${id}" rel="noopener">${text}</a>`;

describe('validateOutboundLinks', () => {
  it('two sources in different later paragraphs, internal links and own-site addresses: no error', () => {
    const html = `<p>Intro <a href="/en/blog/x" data-link="article:abc">x</a>.</p><h2>Fits</h2><p>Per ${src('iso-2768')}.</p><ul><li>${src('iso-286')}</li></ul><p><a href="https://www.micronshub.eu/en/quote">quote</a></p>`;
    expect(validateOutboundLinks(html, pool)).toEqual([]);
  });

  it('every rule break is named', () => {
    expect(validateOutboundLinks(`<p>a</p><p><a href="https://competitor.test/x">x</a></p>`, pool)).toEqual([{ problem: 'hand_written_external', detail: 'https://competitor.test/x' }]);
    expect(validateOutboundLinks(`<p>${src('iso-2768')}</p>`, pool)).toEqual([{ problem: 'source_in_first_paragraph', detail: 'iso-2768' }]);
    expect(validateOutboundLinks(`<p>a</p><h2>${src('iso-2768')}</h2>`, pool)).toEqual([{ problem: 'source_in_heading', detail: 'iso-2768' }]);
    expect(validateOutboundLinks(`<p>a</p><p>${src('iso-2768')} ${src('iso-286')}</p>`, pool)).toEqual([{ problem: 'two_sources_in_paragraph', detail: 'iso-286' }]);
    expect(validateOutboundLinks(`<p>a</p><p>${src('iso-2768')}</p><p>${src('iso-2768')}</p>`, pool)).toEqual([{ problem: 'same_source_twice', detail: 'iso-2768' }]);
    expect(validateOutboundLinks(`<p>a</p><p>${src('nope')}</p>`, pool)).toEqual([{ problem: 'unknown_source', detail: 'nope' }]);
    expect(validateOutboundLinks(`<p>a</p><p>${src('iso-old')}</p>`, pool)).toEqual([{ problem: 'source_not_linkable', detail: 'iso-old' }]);
    expect(validateOutboundLinks(`<p>a</p><p>${src('iso-2768')}</p><p>${src('iso-286')}</p><p>${src('astm-a967')}</p>`, pool)).toEqual([{ problem: 'too_many_sources', detail: '3' }]);
  });
});
