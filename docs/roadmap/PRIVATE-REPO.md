# Making the repository private

Prepared by WP 11, decided in D-12 of [PLAN.md](PLAN.md): the owner switches, after the run. **Nothing here has been switched.**
Counted on 25 December 2026, 07:30 UTC, for the 30 days from 25 November.

## In short

- On the plan GitHub Free a private repository has **no environments and no environment secrets**. The deploy of the website
  reads its token from the environment `production`, so it would fail or run with another token of the same name. Prepare first, switch second.
- Two ways: **(a) GitHub Pro**, nothing in the repository changes; **(b) GitHub Free** with the prepared patch and two more repository secrets.
- **Proposal: (a).** With Pro the token of the live website stays readable only for runs of `main`. With (b) every workflow on every branch
  could read it, and `main` loses its branch protection.
- Minutes decide nothing: even this month of building fits into the free allowance of both plans.

## Forks, stars, watchers

0 forks, 0 stars, 0 watchers. So no public copy stays behind as a fork on GitHub, and no stars are lost. A copy that somebody
cloned or an archive took while it was public cannot be called back: the history up to that day stays public for whoever has it.

## Which jobs use an environment

| Workflow, job | `environment:` | Secrets the job reads (names as the file shows them) | Who starts it |
|---|---|---|---|
| `cf-site-production.yml`, `production` | `production` | `CLOUDFLARE_API_TOKEN` (named there as the environment's secret), `CLOUDFLARE_ACCOUNT_ID`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TURNSTILE_SITE_KEY` (named there as repository secrets) | every deploy of the site (`cf-deploy-main.yml`), or by hand |
| `cf-r2-cors.yml`, `cors` | `production` | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | by hand, when the upload rules of the buckets change |
| `cad-image.yml`, `push` | `cad-release` | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (both named there as the environment's) | by hand, for a new CAD image |
| `p7-data-copy.yml`, `copy` | `data-copy` | `P7_STORAGE_KEY`, `P7_SOURCE_DSN` (named there as the environment's), `XB_DB_DSN`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` (repository) | by hand; the move it was written for is done |

All other jobs read repository secrets. Those work the same in a private repository, on both plans.
When an environment and the repository have a secret of the same name, the environment's wins ([GitHub: secrets][secrets]). Without
environments the job silently takes the repository's. That is why route (b) uses new names.

## What GitHub says (read on 25 December 2026)

| | Free, private | Pro, private | Source |
|---|---|---|---|
| Environments | no; what was set is ignored, and comes back if the repository is public again | yes | [managing environments][env] |
| Environment secrets | no | yes | [environments, reference][envref] |
| "Only from branch `main`" for an environment | no | yes | [environments, reference][envref] |
| Required reviewers, wait timers | **no** | **no** (public repositories only) | [environments, reference][envref] |
| Branch protection | no | yes | [protected branches][protected] |
| Usage included per month | 12 USD = 2,000 minutes on Linux | 18 USD = 3,000 minutes | [billing][billing], [prices][prices] |
| Storage for artifacts | 500 MB | 1 GB | [billing][billing] |

- A Linux minute costs 0.006 USD, and every job is rounded up to a full minute ([prices][prices]). When the allowance is used up and no
  payment method is stored, runs are blocked; with one, they are billed ([billing][billing]).
- Also by switching to private: stars and watchers are deleted, public forks stay public ([visibility][visibility]).

## Minutes of the last 30 days

Public repositories pay nothing, so GitHub reports 0 billed minutes. **The figures are therefore calculated**: every job of
every run (370 runs), from its first to its last step, rounded up to a full minute. Waiting for an approval is not counted. Skipped jobs cost nothing.

| Workflow | Runs | Jobs | Minutes |
|---|---:|---:|---:|
| `cf-deploy-main.yml` (deploys; includes ops, site and the short audit it calls) | 128 | 454 | 1,113 |
| `auto-merge-claude.yml` | 137 | 166 | 166 |
| `seo-audit.yml` (nightly since 16 December, and by hand) | 15 | 26 | 57 |
| `xometry-scan.yml` | 52 | 26 | 26 |
| `article-images-apply.yml` | 8 | 3 | 16 |
| `p7-data-copy.yml` | 2 | 2 | 14 |
| `ops-diagnostics.yml` | 4 | 4 | 11 |
| `article-images-generate.yml` | 5 | 5 | 11 |
| `cad-image.yml` | 2 | 3 | 8 |
| `cf-ops.yml` (by hand) | 2 | 2 | 6 |
| `ops-sitemap-refresh.yml` | 5 | 5 | 5 |
| `cf-site-production.yml` (by hand) | 6 | 4 | 5 |
| `cf-preview.yml` | 1 | 1 | 3 |
| `cf-r2-cors.yml` | 1 | 2 | 2 |
| `site-index-setup.yml` | 1 | 1 | 1 |
| `cf-mail.yml` | 1 | 1 | 1 |
| **All** | **370** | **705** | **1,445** (8.67 USD) |

Nearly nine of ten minutes are deploys and merges of this month's building. On the quiet days, 19 to 23 December, it was 4 to 5 minutes a day.
Stored artifacts: 87 audit reports, 11 MB together. A pushed CAD image lies there for one day; its size was not measured.

## Fewer runs (proposal, not changed)

| Change | Saves | Costs |
|---|---|---|
| `xometry-scan.yml`: delete the `schedule:` block, keep the start by hand | 0 minutes today: since 11 December every scheduled run is skipped, because microns-ops has the scan (variable `XOMETRY_SCAN_SCHEDULE`). It ends about two empty runs a day, and it keeps up to 210 minutes a month (7 a day) from coming back when somebody deletes the variable | the way back is then a change in the file instead of the variable |
| `seo-audit.yml`: put the tests of the job `unit` into the first step of the job `audit` | 1 minute for every audit, because a job of 10 seconds is billed as a full minute: 87 in these 30 days (13 audits of its own, 74 after deploys) | nothing; the audit still starts only when the tests pass |
| `seo-audit.yml`: full audit on Monday, Wednesday and Friday instead of every night (`40 4 * * 1,3,5`) | about 80 of about 140 minutes a month (4.7 minutes a night, from 9 nights). Since WP 1.6 the job `record` comes on top, about 1 to 2 minutes a night (estimate) | a new fault on the site is found up to two days later, and the nightly repair and the daily digest work with older findings |

Proposal: the first two. The third only if the allowance ever gets tight, because 80 minutes are 0.48 USD.

## Route (a): GitHub Pro

1. GitHub → Settings → Billing and plans → upgrade the account to Pro. Price: [github.com/pricing](https://github.com/pricing).
2. Repository → Settings → Environments: look at `production`, `cad-release` and `data-copy`. "Deployment branches" must say `main` only.
   A required reviewer no longer holds a run back after the switch. The typed confirmation in each of these workflows stays.
3. Repository → Settings → General → Danger Zone → Change visibility → Private.
4. Settings → Billing → Budgets: set a limit for Actions if a payment method is stored.
5. Check: start "Deploy to Cloudflare on push to main" by hand. It must be green, and the website must open.

## Route (b): GitHub Free

1. Repository → Settings → Secrets and variables → Actions → **Repository secrets**: create `CLOUDFLARE_API_TOKEN_PRODUCTION` with the rights
   the head of `cf-site-production.yml` lists, plus "Workers R2 Storage: Edit" for `cf-r2-cors.yml`, and `CLOUDFLARE_API_TOKEN_CAD_RELEASE` (Containers write).
   GitHub never shows a stored value again: take the saved token, or create a new one at Cloudflare.
2. Apply the patch **while the repository is still public**, and let it deploy as usual:
   ```
   git apply docs/roadmap/PRIVATE-REPO.route-b.patch
   ```
   It reads the two new names, takes the `environment:` line out of the three jobs and changes the one test that asks for that line. All three jobs then refuse
   every branch but `main` in their first step; for `cad-image.yml` the patch adds that step. It stops a wrong choice in the menu "Run workflow",
   not somebody who changes the workflow file on his own branch. Only an environment stops that, so only route (a). Without the secrets the
   deploy stops before it builds and names what to set; the website stays as it is.
3. Check that this deploy is green. It then used only what a private repository on Free has as well.
4. Repository → Settings → General → Danger Zone → Change visibility → Private. Start the deploy once more.
5. `main` has no branch protection any more. The automatic merge still scans for secrets before it merges, but a direct push to `main` is no longer refused.

`p7-data-copy.yml` is not in the patch: its job is done. Proposal: delete the file and the environment `data-copy` in either route.

**Way back:** make the repository public again (GitHub then restores the environments), then `git apply -R` with the same patch.

## Why a patch and not a branch

The plan (WP 11, point 6) asked for route (b) as a branch without the prefix `claude/`. It is a patch file instead, on purpose: the package was built
without pushing, and a branch left behind `main` for weeks would have to be brought up to date before its merge. The patch is reviewed and versioned together with
this page. Its drawback: nothing warns when one of its five files changes, so run `git apply --check` first. Whoever wants the branch makes it from an up-to-date `main`:

```
git switch -c private-repo/route-b origin/main
git apply --index docs/roadmap/PRIVATE-REPO.route-b.patch
git commit -m "Private repository on GitHub Free: secrets without environments"
git push -u origin private-repo/route-b
```

It does not merge by itself. Merge it at step 2 of route (b), after the two secrets of step 1 exist.

## What was tested

The patch applies to this branch (`git apply --check`), all workflow files are valid YAML after it, `actionlint` 1.7.7 reports nothing in the four changed
ones, and the changed test passes. The new step of `cad-image.yml` was run in a shell: `main` passes, another branch is refused. No run was started with it. If a workflow changes before the patch is used, `git apply --3way` shows the place.

[env]: https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments
[envref]: https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments
[secrets]: https://docs.github.com/en/actions/reference/security/secrets
[protected]: https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches
[billing]: https://docs.github.com/en/billing/concepts/product-billing/github-actions
[prices]: https://docs.github.com/en/billing/reference/actions-runner-pricing
[visibility]: https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility
