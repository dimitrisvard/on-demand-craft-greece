// The switch of the case studies (roadmap WP 7.4): seeded off, no text, refused without an approved text; the way through
// the dispatcher.
import { afterEach, beforeEach, expect, it } from 'vitest';
import { CASE_STUDY_TEXT_ID_RE } from '../../../shared/src/business/case-studies';
import { FLAG_REGISTRY } from '../../../shared/src/flags/registry';
import { createSqliteDriver } from '../../../shared/test/helpers/sqlite-driver';
import { dispatcherTick } from '../../src/cron/dispatcher';
import { missingNeeds } from '../../src/flags/needs';
import { caseWorld, consents, drain, linkOf, photo, PICTURE, press, study, TEXT_ID, visit, type CaseWorld } from './helpers';

let w: CaseWorld;
beforeEach(async () => { w = await caseWorld(); });
afterEach(() => w.sqlite.close());

it('the migrations bring the switch off, without a value, and no text', () => {
  const fresh = createSqliteDriver();
  expect(fresh.rows("SELECT enabled, value FROM feature_flags WHERE key = 'agent.case_studies'")).toEqual([{ enabled: 0, value: '{}' }]);
  expect(fresh.rows('SELECT id FROM case_study_texts')).toEqual([]);
  fresh.close();
});

it('the switch refuses until days are set and the id names a stored English text', async () => {
  const spec = FLAG_REGISTRY['agent.case_studies'];
  expect(spec.needs?.flatMap((n) => (n.kind === 'value_format' ? [n.pattern.source] : []))).toEqual([CASE_STUDY_TEXT_ID_RE.source]);
  const need = (value: Record<string, unknown>) => missingNeeds({ ...spec, needs: spec.needs.filter((n) => n.kind !== 'env') } as never, value, { env: w.env, db: w.db } as never);
  const texts = async (value: Record<string, unknown>) => (await need(value)).join(' | ');
  expect(await texts({ text_id: TEXT_ID })).toContain('after how many days');
  expect(await texts({ days: 21 })).toContain('Approve the consent text');
  expect(await texts({ days: 21, text_id: 'other' })).toContain('not stored yet');
  expect(await texts({ days: 21, text_id: 'Case.1' })).toContain('only small letters');
  expect(await texts({ days: 21, text_id: TEXT_ID })).not.toMatch(/text|days/);
});

it('the dispatcher asks, and drafts after a yes with photos', async () => {
  const tick = () => dispatcherTick(w.env, {} as ScheduledController, { ports: w.ports });
  expect(await tick()).toMatchObject({ case_studies_proposed: 1, case_studies_queued: 0, case_studies_offline: 0 });
  await press(w, 'ok', drain);
  await visit(w, linkOf(w), { do: 'yes', rights: '1', photo: [photo(PICTURE), photo(PICTURE)] });
  expect(consents(w)).toHaveLength(1);
  expect(await tick()).toMatchObject({ case_studies_proposed: 0, case_studies_queued: 1 });
  await drain(w);
  expect(study(w).status).toBe('drafted');
});
