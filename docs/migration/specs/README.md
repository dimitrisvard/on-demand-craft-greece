# Build specs (Phases 2-7)

Public sections of the build specifications that drive the coding of each phase. Each spec ends before its private appendix; security detail is kept out of this public repository.

| File | Phase | Status |
|---|---|---|
| [PHASE2_SPEC.md](PHASE2_SPEC.md) | 2 API port | Built (commit 614847c) |
| [PHASE4_SPEC.md](PHASE4_SPEC.md) | 4 Agent layer | Built and gated locally 2026-10-07 (commit: see git log); deploys are owner steps (PLAN.md §5.4) |
| [PHASE5_SPEC.md](PHASE5_SPEC.md) | 5 Consolidate compute | Built and gated locally 2026-10-09 (commit: see git log); changes made during the build (BA5-1…BA5-10), the gate status and the owner steps are recorded in PLAN.md §5.5; deploys and the switch-over are owner steps |
| [PHASE36_SPEC.md](PHASE36_SPEC.md) | 3 and 6 code parts | Built and gated locally 2026-10-09 (commit: see git log); deviations (DV36-n), build amendments (BA36-n), defaults, gate status and follow-ups are recorded in PLAN.md §5.3 and §5.6, which are current where they differ from this spec. The access-model migration of P6-2 is delivered to the owner privately and committed with its policy tests after the owner has applied it. Every owner step is in [MANUAL_STEPS.md](../MANUAL_STEPS.md); deploys, DNS and database applies are owner steps |
| [PHASE7_SPEC.md](PHASE7_SPEC.md) | 7 Supabase replaced by a compatible data plane on D1, R2 and Workers | Built 2026-12-07 on `claude/microns-cloudflare-migration-j6ffpt` and gated locally 2026-12-08 after an adversarial verification (commit: see git log); owner-accepted deviations DV7-1…DV7-45 (§11.1) and build amendments BA7-1…BA7-39 (§11.4) are current where they differ from the earlier sections; gate G7 results, the verification summary, the build record and the follow-ups are in PLAN.md §5.7. Owner-only notes are delivered out of band and are not in this repository. Owner steps: the Phase 7 section of [MANUAL_STEPS.md](../MANUAL_STEPS.md), executed with [COWORK_RUNBOOK.md](../COWORK_RUNBOOK.md); deploys, DNS, the data move and the Supabase and Vercel shutdown are owner steps |

Paths starting with a scratch directory refer to working notes of the build sessions and are not part of the repository.
