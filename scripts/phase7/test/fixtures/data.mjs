// Synthetic source rows for the data-move tests (no row of a real database; e-mail addresses on the reserved .test
// domain; secret-shaped values built at run time). The set covers every column kind the transform handles: offsets,
// date-only timestamps, numeric rounding, booleans, JSON, arrays, enums, times, quotes and SQL punctuation in text,
// Greek and emoji, a text value longer than one statement, public object URLs of the project host, a forward
// self-reference, text primary keys with mixed case, hyphens and slashes, a bigint identity key, and the customers
// of the one-off linking.
import { email, liveRow, uuid } from './helpers.mjs';

export const PROJECT_ORIGIN = ['https://', 'cfjrtmtaitwzggzpkhxi', '.supabase.co'].join('');
export const PUBLIC_PREFIX = `${PROJECT_ORIGIN}/storage/v1/object/public/`;
export const DEFAULT_TENANT = '00000000-0000-0000-0000-000000000001';

/** A long text (about 230 KB, so it needs at least two appends) with every awkward character class. */
export function longText() {
  const chunk = "Ελληνικό κείμενο; 'quoted' \"double\" -- not a comment /* nor this */ emoji 😀 back\\slash\nline two\t";
  return chunk.repeat(2000);
}

export const USERS = {
  linked: uuid(1, 'b'),
  toLink: uuid(2, 'b'),
  partner: uuid(3, 'b'),
};

/** The fixture source: live tables, auth users and storage objects. */
export function fixtureSet(schema) {
  const L = (table, seq, o) => liveRow(schema, table, seq, o);
  const authUsers = [
    { id: USERS.linked, email: email('linked.customer'), encrypted_password: ['$2a', '10', 'x'.repeat(53)].join('$'), email_confirmed_at: '2026-01-01T00:00:00+00:00', confirmed_at: '2026-01-01T00:00:00+00:00', last_sign_in_at: null, raw_user_meta_data: { first_name: 'Ada' }, raw_app_meta_data: { provider: 'email', providers: ['email'] }, created_at: '2026-01-01T00:00:00+00:00', updated_at: '2026-01-02T00:00:00+00:00', deleted_at: null },
    { id: USERS.toLink, email: email('Mixed.Case'), encrypted_password: ['$2a', '06', 'y'.repeat(53)].join('$'), email_confirmed_at: null, confirmed_at: null, last_sign_in_at: '2026-03-04T05:06:07.5+00:00', raw_user_meta_data: {}, raw_app_meta_data: { provider: 'email', providers: ['email'] }, created_at: '2026-01-03T00:00:00+00:00', updated_at: '2026-01-03T00:00:00+00:00', deleted_at: null },
    { id: USERS.partner, email: email('partner.shop'), encrypted_password: ['$2a', '10', 'z'.repeat(53)].join('$'), email_confirmed_at: null, confirmed_at: null, last_sign_in_at: null, raw_user_meta_data: {}, raw_app_meta_data: { provider: 'email', providers: ['email'] }, created_at: '2026-01-04T00:00:00+00:00', updated_at: '2026-01-04T00:00:00+00:00', deleted_at: null },
  ];
  const tables = {
    tenants: [
      L('tenants', 1, { id: DEFAULT_TENANT, slug: 'micronshub', name: 'Microns Hub', created_at: '2025-01-01T00:00:00+00:00' }),
      L('tenants', 2, { id: uuid(2, 'c'), slug: 'demo-shop', name: 'Demo Shop', logo_url: `${PUBLIC_PREFIX}tenant-demo-shop/logo/logo.png`, created_at: '2025-02-01T00:00:00+00:00' }),
    ],
    production_partners: [
      L('production_partners', 1, { company_name: 'Partner Works', contact_name: 'P. Partner', email: email('PARTNER.shop'), specializations: ['laser', 'bending'] }),
    ],
    customers: [
      L('customers', 1, { id: uuid(11, 'd'), email: email('linked.customer'), user_id: USERS.linked, first_name: 'Ada', created_at: '2026-01-01T00:00:01+00:00' }),
      L('customers', 2, { id: uuid(12, 'd'), email: email('mixed.case'), user_id: null, created_at: '2026-01-01T00:00:02+00:00' }),
      L('customers', 3, { id: uuid(13, 'd'), email: email('partner.shop'), user_id: null, created_at: '2026-01-01T00:00:03+00:00' }),
      L('customers', 4, { id: uuid(14, 'd'), email: email('nobody.here'), user_id: null, created_at: '2026-01-01T00:00:04+00:00' }),
    ],
    user_roles: [
      L('user_roles', 1, { user_id: USERS.linked, role: 'customer' }),
      L('user_roles', 2, { user_id: USERS.toLink, role: 'customer' }),
      L('user_roles', 3, { user_id: USERS.partner, role: 'partner_seller' }),
    ],
    articles: [
      L('articles', 1, {
        id: uuid(21, 'd'), title: 'Long article', slug: 'long-article', content: longText(), author_id: USERS.linked,
        featured_image: `${PUBLIC_PREFIX}article-images/hero.webp`,
        meta_description: `See ${PUBLIC_PREFIX}article-images/a.png and ${PUBLIC_PREFIX}article-images/b.png`,
        created_at: '2026-02-22T09:01:54.50318+02:00', updated_at: '2026-12-01',
      }),
      L('articles', 2, {
        id: uuid(22, 'd'), title: "O'Brien; DROP -- /* */", slug: 'quotes', content: 'Short with a private link ' + `${PROJECT_ORIGIN}/storage/v1/object/sign/rfq-files/x.pdf`,
        created_at: '2026-02-23T00:00:00Z', updated_at: '2026-02-23 10:30:00.1234567+00',
      }),
    ],
    materials: [
      L('materials', 1, { id: uuid(31, 'd'), name: 'Steel S235', category: 'steel' }),
    ],
    stock_items: [
      // The first row's parent is the third row (a reference to a later row in export order).
      L('stock_items', 1, { id: uuid(41, 'd'), material_id: uuid(31, 'd'), parent_stock_id: uuid(43, 'd'), width_mm: 12.345, height_mm: -12.345, quantity: 1.005, unit_cost: 0.12345, created_at: '2026-03-01T00:00:00+00:00' }),
      L('stock_items', 2, { id: uuid(42, 'd'), material_id: uuid(31, 'd'), parent_stock_id: uuid(41, 'd'), quantity: 2, created_at: '2026-03-02T00:00:00+00:00' }),
      L('stock_items', 3, { id: uuid(43, 'd'), material_id: uuid(31, 'd'), status: 'available', origin: 'remnant', quantity: 3, created_at: '2026-03-03T00:00:00+00:00' }),
    ],
    app_settings: [
      L('app_settings', 1, { key: 'site_name', value: 'Microns', is_secret: false }),
      L('app_settings', 2, { key: 'telegram_token', value: ['tok', 'en', '-', 'synthetic'].join(''), is_secret: true }),
    ],
    capabilities_registry: [
      L('capabilities_registry', 1, { key: 'Laser-Cutting', label: 'Laser' }),
      L('capabilities_registry', 2, { key: 'cnc/milling', label: 'CNC' }),
      L('capabilities_registry', 3, { key: 'bending', label: 'Bending' }),
      L('capabilities_registry', 4, { key: 'Bending-2', label: 'Bending 2' }),
    ],
    gsc_index_log: [
      L('gsc_index_log', 1, { id: 7, url: 'https://www.example.test/a', response: { ok: true, n: [1, 2] } }),
      L('gsc_index_log', 2, { id: 10, url: 'https://www.example.test/b', response: null }),
    ],
    marketing_settings: [
      L('marketing_settings', 1, { sending_window_start: '08:30:00', active_days: [1, 3, 5] }),
    ],
    tenders: [
      L('tenders', 1, { country_code: 'GR', country_name: 'Greece', portal_name: 'Portal', title: 'Tender', publication_date: '2026-11-01', cpv_codes: ['42000000', '43000000'], matched_keywords: ['laser', 'κοπή'], raw_data: { url: `${PUBLIC_PREFIX}docs/t.pdf`, nested: [{ x: `${PUBLIC_PREFIX}docs/u.pdf` }] } }),
    ],
  };
  const objects = [
    { bucket: 'sitemaps', name: 'sitemap-complete.xml', size: 11, mimetype: 'application/xml', cache_control: 'max-age=3600', updated_at: '2026-11-30T10:00:00+00:00' },
    { bucket: 'rfq-files', name: 'quotes/a b/Ω drawing.pdf', size: 5, mimetype: 'application/pdf', cache_control: null, updated_at: '2026-11-30T10:00:00+00:00' },
    { bucket: 'rfq-files', name: 'quotes//double.pdf', size: 3, mimetype: 'application/pdf', cache_control: null, updated_at: '2026-11-30T10:00:00+00:00' },
    { bucket: 'tenant-demo-shop', name: 'logo/logo.png', size: 4, mimetype: 'image/png', cache_control: null, updated_at: '2026-11-30T10:00:00+00:00' },
  ];
  return { tables, authUsers, objects };
}
