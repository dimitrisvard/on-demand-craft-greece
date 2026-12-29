// WP7-8a: the /functions/v1 router and registry (PHASE7_SPEC.md §4.11, F7-23) and the role gate: the 17 routed
// names, every dropped and unknown name answered 404 with the NOT_FOUND body, inherited property names never routed,
// OPTIONS, a throwing handler answered 503 (never 500), and per WP7-8a function: 401 without a session (also for an
// anonymous auth context), 403 for a customer and a partner, with the function's own bodies.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ADMIN_FN_ROLES, holdsRoleSet, PARTNER_ROLES, roleGate, STAFF_ROLES } from '../../../src/data-plane/functions/auth-gate';
import { DROPPED_FUNCTIONS, FUNCTIONS } from '../../../src/data-plane/functions/registry';
import { FUNCTION_NOT_FOUND, functionFor, handleFunctions, splitFunctionPath } from '../../../src/data-plane/functions/router';
import { fixArticleLinks, generateDailyArticle, generateSitemap, translateArticle } from '../../../src/data-plane/functions/content';
import { hnCollector, redditCollector } from '../../../src/data-plane/functions/collectors';
import { leadsApi } from '../../../src/data-plane/functions/leads';
import { sendCampaign } from '../../../src/data-plane/functions/campaign';
import { postToSocialMedia } from '../../../src/data-plane/functions/social';
import { opsEnv } from '../../helpers/ops';
import { answer, FakeEngine, fnContext, fnRequest, type Caller } from './harness-8a';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const ROUTED = [
  'article-review',
  'create-partner-auth-user',
  'extract-flat-pattern',
  'fix-article-links',
  'generate-daily-article',
  'generate-manufacturing-pdf',
  'generate-sitemap',
  'hn-collector',
  'leads-api',
  'order-review',
  'order-updates',
  'customer-area',
  'case-study',
  'supplier-enquiries',
  'post-to-social-media',
  'purchase-terms',
  'design-office',
  'design-office-review',
  'reddit-collector',
  'rfq-uploads',
  'save-article',
  'send-campaign',
  'send-user-email',
  'telegram-leads-bot',
  'telegram-tenders-bot',
  'translate-article',
  'update-partner-password',
  'xometry-review',
];

const DROPPED = [
  'admin-update-partner-password',
  'auto-translate-articles',
  'auto-update-sitemap',
  'check-replies',
  'fix-broken-tables',
  'gsc-index-url',
  'gsc-inspect-url',
  'gsc-performance',
  'gsc-sitemap-sync',
  'process-article-queue',
  'process-followups',
  'process-warmup',
  'send-confirmation-email',
  'send-internal-rfq-notification-email',
  'send-notification-email',
  'send-rfq-confirmation-email',
  'tender-collector',
];

const NOT_FOUND_TEXT = '{"code":"NOT_FOUND","message":"Requested function was not found"}';

/** The WP7-8a functions with the request the dashboard sends and the function's own 401/403 bodies. */
const WP8A: Array<{ name: string; path: string; init: RequestInit & { json?: unknown }; unauthenticated: unknown; forbidden: unknown }> = [
  { name: 'fix-article-links', path: 'fix-article-links', init: { method: 'POST', json: { fix_all: true } }, unauthenticated: { error: 'Authentication required' }, forbidden: { error: 'Staff access required' } },
  { name: 'save-article', path: 'save-article', init: { method: 'POST', json: { id: '00000000-0000-4000-8000-000000000001', fields: { title: 'x' } } }, unauthenticated: { error: 'Authentication required' }, forbidden: { error: 'Staff access required' } },
  { name: 'article-review', path: 'article-review', init: { method: 'POST', json: { op: 'list' } }, unauthenticated: { error: 'Authentication required' }, forbidden: { error: 'Staff access required' } },
  { name: 'generate-daily-article', path: 'generate-daily-article', init: { method: 'POST', json: {} }, unauthenticated: { error: 'Authentication required' }, forbidden: { error: 'Staff access required' } },
  { name: 'generate-sitemap', path: 'generate-sitemap?type=complete', init: { method: 'GET' }, unauthenticated: { error: 'Authentication required' }, forbidden: { error: 'Staff access required' } },
  { name: 'translate-article', path: 'translate-article', init: { method: 'POST', json: { article_id: '00000000-0000-4000-8000-000000000001', target_languages: ['de'] } }, unauthenticated: { error: 'Authentication required' }, forbidden: { error: 'Staff access required' } },
  { name: 'post-to-social-media', path: 'post-to-social-media', init: { method: 'POST', json: { article_id: '00000000-0000-4000-8000-000000000001' } }, unauthenticated: { error: 'Authentication required' }, forbidden: { error: 'Staff access required' } },
  { name: 'leads-api', path: 'leads-api/stats?days_back=7', init: { method: 'GET' }, unauthenticated: { error: 'unauthorized' }, forbidden: { error: 'forbidden' } },
  { name: 'hn-collector', path: 'hn-collector', init: { method: 'GET' }, unauthenticated: { error: 'unauthorized' }, forbidden: { error: 'forbidden' } },
  { name: 'reddit-collector', path: 'reddit-collector?subreddit=engineering', init: { method: 'GET' }, unauthenticated: { error: 'unauthorized' }, forbidden: { error: 'forbidden' } },
  { name: 'send-campaign', path: 'send-campaign', init: { method: 'POST', json: { campaign_id: '00000000-0000-4000-8000-000000000001' } }, unauthenticated: { error: 'unauthorized' }, forbidden: { error: 'forbidden' } },
];

function fc(who: Caller, engine = new FakeEngine()) {
  return fnContext({ who, env: opsEnv(), engine });
}

describe('registry', () => {
  it('routes exactly the 17 names of §4.11 plus save-article, article-review, order-review, order-updates, case-study, customer-area, purchase-terms, supplier-enquiries, design-office, design-office-review and rfq-uploads and drops the other 17', () => {
    expect(Object.keys(FUNCTIONS).sort()).toEqual([...ROUTED].sort());
    expect([...DROPPED_FUNCTIONS].sort()).toEqual([...DROPPED].sort());
    for (const name of DROPPED_FUNCTIONS) expect(Object.hasOwn(FUNCTIONS, name)).toBe(false);
    expect(Object.isFrozen(FUNCTIONS)).toBe(true);
  });

  it('maps the WP7-8a names to their handlers; one Telegram handler serves both bot names', () => {
    expect(FUNCTIONS['fix-article-links']).toBe(fixArticleLinks);
    expect(FUNCTIONS['generate-daily-article']).toBe(generateDailyArticle);
    expect(FUNCTIONS['generate-sitemap']).toBe(generateSitemap);
    expect(FUNCTIONS['translate-article']).toBe(translateArticle);
    expect(FUNCTIONS['hn-collector']).toBe(hnCollector);
    expect(FUNCTIONS['reddit-collector']).toBe(redditCollector);
    expect(FUNCTIONS['leads-api']).toBe(leadsApi);
    expect(FUNCTIONS['send-campaign']).toBe(sendCampaign);
    expect(FUNCTIONS['post-to-social-media']).toBe(postToSocialMedia);
    expect(FUNCTIONS['telegram-leads-bot']).toBe(FUNCTIONS['telegram-tenders-bot']);
  });
});

describe('router paths', () => {
  it('splits the name from the rest of the path and ignores a query', () => {
    expect(splitFunctionPath('leads-api/stats')).toEqual({ name: 'leads-api', rest: '/stats' });
    expect(splitFunctionPath('leads-api/leads/abc?x=1')).toEqual({ name: 'leads-api', rest: '/leads/abc' });
    expect(splitFunctionPath('leads-api')).toEqual({ name: 'leads-api', rest: '' });
    expect(splitFunctionPath('leads-api/')).toEqual({ name: 'leads-api', rest: '/' });
    expect(splitFunctionPath('/hn-collector')).toEqual({ name: 'hn-collector', rest: '' });
    expect(splitFunctionPath('')).toEqual({ name: '', rest: '' });
  });

  it('never routes an inherited property name or a malformed name', () => {
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf', 'LEADS-API', 'leads-api%2F', '', '-x', 'a'.repeat(65)]) {
      expect(functionFor(name)).toBeNull();
    }
    expect(functionFor('leads-api')).toBe(leadsApi);
  });
});

describe('router answers', () => {
  it.each(DROPPED)('dropped function %s answers 404 NOT_FOUND', async (name) => {
    const res = await handleFunctions(fnRequest(name, { method: 'POST', json: {} }), name, fc('staff'));
    const a = await answer(res);
    expect(a.status).toBe(404);
    expect(a.text).toBe(NOT_FOUND_TEXT);
    expect(a.type).toMatch(/^application\/json/);
  });

  it.each(['no-such-function', 'constructor', '__proto__', 'toString', ''])('unknown name %j answers 404 NOT_FOUND', async (name) => {
    const res = await handleFunctions(fnRequest(name || 'x', { method: 'GET' }), name, fc('admin'));
    expect(await answer(res)).toMatchObject({ status: 404, text: NOT_FOUND_TEXT });
    expect(FUNCTION_NOT_FOUND).toEqual(JSON.parse(NOT_FOUND_TEXT));
  });

  it('OPTIONS to a routed name answers 204 without a role check; to an unknown name 404', async () => {
    const res = await handleFunctions(fnRequest('leads-api/stats', { method: 'OPTIONS' }), 'leads-api/stats', fc('anon'));
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    const unknown = await handleFunctions(fnRequest('nope', { method: 'OPTIONS' }), 'nope', fc('anon'));
    expect(unknown.status).toBe(404);
  });

  it('a handler that throws answers 503 {"error":"Temporarily unavailable"}, never 500', async () => {
    const engine = new FakeEngine();
    engine.failNext = new Error('database gone');
    const res = await handleFunctions(fnRequest('leads-api/stats', { method: 'GET' }), 'leads-api/stats', fc('staff', engine));
    expect(await answer(res)).toMatchObject({ status: 503, text: '{"error":"Temporarily unavailable"}' });
  });
});

describe('role gate per WP7-8a function', () => {
  for (const f of WP8A) {
    it(`${f.name}: no session -> 401 with its own body`, async () => {
      for (const who of ['anon', 'anon_ctx'] as const) {
        const engine = new FakeEngine();
        const res = await handleFunctions(fnRequest(f.path, f.init), f.path, fc(who, engine));
        const a = await answer(res);
        expect(a.status).toBe(401);
        expect(a.body).toEqual(f.unauthenticated);
        expect(a.type).toMatch(/^application\/json/);
        expect(engine.calls).toEqual([]);
      }
    });

    it(`${f.name}: customer and partner sessions -> 403 with its own body`, async () => {
      for (const who of ['customer', 'partner'] as const) {
        const engine = new FakeEngine();
        const res = await handleFunctions(fnRequest(f.path, f.init), f.path, fc(who, engine));
        const a = await answer(res);
        expect(a.status).toBe(403);
        expect(a.body).toEqual(f.forbidden);
        expect(engine.calls).toEqual([]);
      }
    });
  }
});

describe('roleGate', () => {
  it('STAFF = AuthContext.staff (incl. the tenant super_admin); STAFF_OR_PARTNER adds partners; ADMIN_FN reads the roles', () => {
    const staff = fc('staff');
    const tenantSuper = fc('tenant_super_admin');
    const partner = fc('partner');
    const customer = fc('customer');
    expect(roleGate(staff, 'STAFF', { unauthenticated: 1, forbidden: 2 })).toBeNull();
    expect(roleGate(tenantSuper, 'STAFF', { unauthenticated: 1, forbidden: 2 })).toBeNull();
    expect(roleGate(partner, 'STAFF', { unauthenticated: 1, forbidden: 2 })?.status).toBe(403);
    expect(roleGate(partner, 'STAFF_OR_PARTNER', { unauthenticated: 1, forbidden: 2 })).toBeNull();
    expect(roleGate(customer, 'STAFF_OR_PARTNER', { unauthenticated: 1, forbidden: 2 })?.status).toBe(403);
    expect(roleGate(staff, 'ADMIN_FN', { unauthenticated: 1, forbidden: 2 })).toBeNull();
    // the tenant super_admin holds no user_roles row of ADMIN_FN
    expect(roleGate(tenantSuper, 'ADMIN_FN', { unauthenticated: 1, forbidden: 2 })?.status).toBe(403);
    expect(holdsRoleSet(partner.auth!, 'ADMIN_FN')).toBe(false);
    expect(STAFF_ROLES).toEqual(['admin', 'sales_rep', 'production_manager', 'accountant']);
    expect(ADMIN_FN_ROLES).toEqual(['admin', 'sales_rep', 'production_manager', 'accountant']);
    expect(PARTNER_ROLES).toEqual(['partner_seller', 'supplier']);
  });

  it('a user principal without an auth context is refused 401', async () => {
    const c = { ...fc('staff'), auth: null };
    const res = roleGate(c, 'STAFF', { unauthenticated: { error: 'u' }, forbidden: { error: 'f' } });
    expect(res?.status).toBe(401);
    expect(await res?.json()).toEqual({ error: 'u' });
  });
});
