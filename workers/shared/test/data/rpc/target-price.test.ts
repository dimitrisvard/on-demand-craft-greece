// The price a customer hopes for (flag quote.target_price, roadmap WP 9.4): what the server stores, who can read it, how a
// typed amount is read, and which files may touch the table. Every value is synthetic.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAmount, targetPriceOf, targetPriceText, typedTarget } from '../../../src/business/target-price';
import { ANON, attempt, makeWorld, user, type World } from './harness';
import { withoutIds } from '../../helpers/without-ids';

type Row = Record<string, unknown>;
const switchOn = (w: World, on = 1) => w.exec(`UPDATE "feature_flags" SET "enabled" = ${on} WHERE "key" = 'quote.target_price'`);
const PART = { name: 'Bracket', quantity: 2 };
const submit = async (w: World, target_price: unknown, parts: Row[] = [PART]) => {
  const [r] = (await w.rpc('create_public_rfq', { p_payload: { company_name: 'Example', country: 'DE', contact_email: 'ada@example.test', parts, target_price } }, w.ctx(ANON), 'rest')) as Row[];
  return { r, stored: w.rows('rfq_target_prices', '"rfq_id" = ?', r.id as string).map((x) => [x.amount, x.basis]) };
};

describe('create_public_rfq', () => {
  it('seeded off: nothing is stored whatever is sent', async () => {
    const w = makeWorld();
    expect(w.rows('feature_flags', '"key" = ?', 'quote.target_price')[0]).toMatchObject({ enabled: false });
    expect((await submit(w, { amount: 5, basis: 'total' })).stored).toEqual([]);
  });

  it('switched on: a valid price is stored beside the request, and the request row and the answer do not name it', async () => {
    const w = makeWorld();
    switchOn(w);
    const { r, stored } = await submit(w, { amount: 777.1234, basis: 'piece' });
    expect(stored).toEqual([[777.1234, 'piece']]);
    expect(withoutIds(JSON.stringify([r, w.rows('rfqs'), w.rows('business_events')]))).not.toContain('777');
    w.exec('DELETE FROM "rfqs"');
    expect(w.rows('rfq_target_prices')).toEqual([]);
  });

  it('anything else is dropped and the request still arrives', async () => {
    const w = makeWorld();
    switchOn(w);
    const bad = [undefined, null, 5, '5', [], {}, { amount: '5', basis: 'total' }, { amount: 0, basis: 'total' }, { amount: -1, basis: 'total' }, { amount: 1.23456, basis: 'total' }, { amount: 10_000_001, basis: 'total' }, { amount: 5 }, { amount: 5, basis: 'part' }, { amount: null, basis: 'total' }];
    for (const x of bad) expect((await submit(w, x)).stored, JSON.stringify(x)).toEqual([]);
    expect((await submit(w, { amount: 5, basis: 'piece' }, [PART, PART])).stored).toEqual([]);
    expect((await submit(w, { amount: 5, basis: 'total' }, [PART, PART])).stored).toEqual([[5, 'total']]);
  });

  it('staff read it; a customer, a partner and a visitor cannot read or write it, also not the owner of the request', async () => {
    const w = makeWorld();
    switchOn(w);
    const { r } = await submit(w, { amount: 5, basis: 'total' });
    const uid = 'd9400000-0000-4000-8000-000000000001';
    const customer = w.ctx(user(uid, 'ada@example.test'), { customerIds: [String(w.rows('rfqs')[0].customer_id)] });
    for (const ctx of [w.ctx(ANON), customer, w.ctx(user(uid), { partner: true, partnerIds: [uid] })]) {
      expect(await attempt(() => w.insert('rfq_target_prices', { rfq_id: r.id, amount: 1, basis: 'total' }, ctx))).toMatchObject({ error: {} });
      const changed = await attempt(() => w.update('rfq_target_prices', { amount: 1 }, { rfq_id: r.id }, ctx));
      expect(Array.isArray(changed) ? changed : []).toEqual([]);
    }
    expect(w.rows('rfq_target_prices')).toMatchObject([{ amount: 5 }]);
  });
});

describe('a typed amount', () => {
  const read = (lang: string, typed: string) => parseAmount(typed, lang);
  it('is read as the language writes it, and both signs work where they cannot be mistaken', () => {
    expect(['1.250', '1.250,50', '12,5', '12.5', '1 250,5', '1.250.000', '€ 12,50', '12,50 EUR', '0,125', '7'].map((s) => read('de', s))).toEqual([1250, 1250.5, 12.5, 12.5, 1250.5, 1_250_000, 12.5, 12.5, 0.125, 7]);
    expect(['1,250', '1,250.50', '12,5', '12.5', '1.250', '0.0125'].map((s) => read('en', s))).toEqual([1250, 1250.5, 12.5, 12.5, 1.25, 0.0125]);
    expect(['1 250,5', '1\u202f250,50', '1250'].map((s) => read('fr', s))).toEqual([1250.5, 1250.5, 1250]);
  });
  it('is refused when it is no amount', () => {
    for (const s of ['', 'abc', '-5', '0', '0,00', '12,34567', '1.2.3', '1,2,3', '12..5', '5-10', '1e5', '20000000', ',5', '12.50.00', '1.25,000.5']) for (const l of ['en', 'de']) expect(read(l, s), `${l} ${s}`).toBeNull();
  });
  it('reads back what the language itself writes, in all 14 languages', () => {
    for (const l of ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs']) for (const n of [1250, 12.5, 1234567.89, 0.25]) {
      expect(read(l, new Intl.NumberFormat(l, { minimumFractionDigits: 2 }).format(n)), `${l} ${n}`).toBe(n);
    }
  });
  it('per piece only with one part', () => {
    expect(typedTarget('5', 'piece', 1, 'en')).toEqual({ amount: 5, basis: 'piece' });
    expect(typedTarget('5', 'piece', 2, 'en')).toBeNull();
    expect(typedTarget('5', undefined, 2, 'en')).toEqual({ amount: 5, basis: 'total' });
    expect(targetPriceOf({ amount: 5, basis: 'total', extra: 1 }, 1)).toEqual({ amount: 5, basis: 'total' });
  });
  it('the words for staff', () => {
    expect(targetPriceText({ amount: 1250.5, basis: 'piece' })).toBe('EUR 1,250.50 per piece, without VAT');
    expect(targetPriceText({ amount: 0.0125, basis: 'total' })).toBe('EUR 0.0125 for the whole request, without VAT');
  });
});

// Pricing, quote drafts, partner questions, the shared page and the public pages must never read it: only these files name it.
it('no other file names the table or the field', () => {
  const root = resolve(__dirname, '../../../../..');
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'locales') walk(path); } else if (/\.(?:ts|tsx|js|mjs)$/.test(e.name) && /rfq_target_prices|target_price\b|targetPrice|TargetPrice/.test(readFileSync(path, 'utf8'))) found.push(relative(root, path));
    }
  };
  for (const dir of ['src', 'api', 'middleware', 'workers/ops/src', 'workers/site/src', 'workers/shared/src']) walk(join(root, dir));
  expect(found.sort()).toEqual([
    'src/components/quote-form/MultiStepQuoteForm.tsx', 'src/components/quote-form/TargetPrice.tsx', 'src/components/quote-form/steps/StepContactDelivery.tsx', 'src/components/quote-form/steps/StepReviewSubmit.tsx',
    'src/components/quote-form/types.ts', 'src/components/quote-form/validation.ts', 'src/components/rfq/TargetPriceCard.tsx', 'src/lib/agentDb.ts', 'src/pages/RfqDetails.tsx',
    'workers/ops/src/data-plane/rfq-notify.ts', 'workers/shared/src/business/target-price.ts', 'workers/shared/src/data/policy/rules.ts', 'workers/shared/src/data/rpc/public-rfq.ts', 'workers/shared/src/data/schema.generated.ts', 'workers/shared/src/flags/registry.ts',
  ]);
});
