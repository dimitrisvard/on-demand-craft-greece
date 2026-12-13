import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isPopupRoute, isArticlePath, shownRecently, scrolledPastHalf, MIN_INTERVAL_MS,
} from '../../src/components/quote-popup/quotePopupRules.ts';

describe('quote popup rules', () => {
  it('never appears on the quote flow, legal pages or portal routes', () => {
    for (const p of ['/en/quote', '/quote', '/de/angebot', '/fr/devis', '/en/quote/success', '/en/quote-request',
      '/en/privacy-policy', '/en/legal-notice', '/de/impressum', '/cookie-policy', '/en/terms',
      '/dashboard', '/dashboard/rfq-inbox', '/customer/projects', '/partner/jobs', '/rfq/12', '/orders/3', '/login']) {
      assert.equal(isPopupRoute(p), false, p);
    }
  });
  it('may appear on ordinary public pages', () => {
    for (const p of ['/en', '/de/dienstleistungen/cnc-bearbeitung', '/en/blog', '/en/blog/some-article', '/en/about']) {
      assert.equal(isPopupRoute(p), true, p);
    }
  });
  it('recognises articles but not the blog index or categories', () => {
    assert.equal(isArticlePath('/en/blog/anodizing-guide'), true);
    assert.equal(isArticlePath('/sv/blogg/artikel'), true);
    assert.equal(isArticlePath('/fi/blogi/artikkeli'), true);
    assert.equal(isArticlePath('/en/blog'), false);
    assert.equal(isArticlePath('/en/blog/category/cnc'), false);
    assert.equal(isArticlePath('/en/blog/category'), false);
  });
  it('shows at most once per seven days', () => {
    const now = Date.UTC(2026, 11, 13);
    assert.equal(shownRecently(null, now), false);
    assert.equal(shownRecently('garbage', now), false);
    assert.equal(shownRecently(String(now - 1000), now), true);
    assert.equal(shownRecently(String(now - MIN_INTERVAL_MS + 1), now), true);
    assert.equal(shownRecently(String(now - MIN_INTERVAL_MS), now), false);
  });
  it('waits on articles until the reader is past half and past the first screen', () => {
    assert.equal(scrolledPastHalf(0, 900, 1200), false);
    assert.equal(scrolledPastHalf(500, 900, 4000), false);
    assert.equal(scrolledPastHalf(1200, 900, 4000), true);
    assert.equal(scrolledPastHalf(1000, 900, 6000), false);
  });
});
