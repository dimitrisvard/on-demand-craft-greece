// T2 profile 'data' of microns-ops (Phase 7, PHASE7_SPEC.md §5.5): real workerd through `wrangler dev` with the
// generated site, ops and mail configs on local D1 (migrations applied before the Workers start) and the local R2
// bucket microns-storage, a random AUTH_JWT_SECRET per run (the production token path), the stub server for the
// providers, and the Local Explorer for crons, R2 and e-mail. Run with T2_PROFILE=data (npm run
// test:integration:data); the harness (globalSetup) belongs to workers/site/test/integration. Collects exactly
// test/t2-data/**/*.data.ts, a name no other config collects.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/t2-data/**/*.data.ts'],
    environment: 'node',
    globalSetup: [fileURLToPath(new URL('../site/test/integration/global-setup.mjs', import.meta.url))],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 180_000,
  },
});
