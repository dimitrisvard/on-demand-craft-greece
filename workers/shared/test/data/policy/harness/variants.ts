// The two ways each policy test reaches the rules (see client.ts), and a describe helper that runs a block once per
// way, on a fresh seeded database per test.

import { afterEach, beforeEach, describe } from 'vitest';

import type { PolicyClient } from './client';
import { harnessClient } from './mini-engine';
import { restClient, restUnavailableReason } from './rest-client';
import { openTestDb, type TestDb } from './sqlite';
import { clock, seedBase } from './world';

export const REST_UNAVAILABLE = await restUnavailableReason(clock);

export interface Variant { name: string; make(t: TestDb): PolicyClient; skip: string | null }

export const VARIANTS: readonly Variant[] = [
  { name: 'minimal harness', make: (t) => harnessClient(t, clock), skip: null },
  { name: 'rest surface', make: (t) => restClient(t, clock), skip: REST_UNAVAILABLE },
];

export interface World { readonly t: TestDb; readonly client: PolicyClient }

/** Runs `body` once per variant; `world()` is a fresh database with the base rows, and its client, for each test. */
export function forEachVariant(title: string, body: (world: () => World) => void): void {
  for (const variant of VARIANTS) {
    const suite = variant.skip === null ? describe : describe.skip;
    suite(`${title} (${variant.name}${variant.skip === null ? '' : `: ${variant.skip}`})`, () => {
      let current: World | null = null;
      beforeEach(() => {
        const t = openTestDb();
        seedBase(t);
        current = { t, client: variant.make(t) };
      });
      afterEach(() => {
        current?.t.close();
        current = null;
      });
      body(() => {
        if (current === null) throw new Error('world used outside a test');
        return current;
      });
    });
  }
}
