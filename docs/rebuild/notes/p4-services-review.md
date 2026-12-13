# Review of step p4-services

The full review (what was fixed, what was verified, what is open, checks with results) is the "Review"
section at the end of `docs/rebuild/notes/p4-services.md`.

Short version:
- Fixed: lead-time / "instant quote" claims in the head title, meta description and Service JSON-LD of the
  service templates (React and Worker share `serviceHeadMeta`); claim-filter holes for sv/da/nb/cs lead-time
  forms, abbreviations before numbers and competitor comparisons; ItemList JSON-LD parity; Finnish service
  URLs with ö 404 on direct load; InPageNav observer churn and clipped focus outline. 5 new tests.
- Owner actions: rewrite the `service_pages` rows (lead times, envelopes, "free DFM", quantities, prices,
  certifications), M-09 lead-time table, M-14 3D printing photo, confirm the selection-table guidance.
- Checks: worker vitest 1,586 pass; worker typecheck clean; app tsc 77 (baseline); vite build OK;
  test:node 3/3.
