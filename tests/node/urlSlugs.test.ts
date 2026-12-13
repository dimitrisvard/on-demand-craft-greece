import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error plain .mjs helper without types
import { collectUrlSlugs, renderModule } from '../../scripts/rebuild/gen-url-slugs.mjs';

describe('src/i18n-url-slugs.ts', () => {
  it('matches the url_slug_* keys of every locale file', () => {
    const current = readFileSync(new URL('../../src/i18n-url-slugs.ts', import.meta.url), 'utf8');
    assert.equal(current, renderModule(collectUrlSlugs()), 'run: node scripts/rebuild/gen-url-slugs.mjs');
  });
});
