# Continuous integration

The `FairShare CI / verify` job runs on branch pushes, pull requests and manual dispatch. It uses Node 24, `npm ci` and the committed npm lockfile. No database or Vercel credentials are required. The job checks the existing financial release guard tests, the application Vitest suite, TypeScript (through the production build), the build itself and the transitive entry-graph bundle report. Financial V2 is explicitly disabled. No deployment, database migration or production write is performed by this workflow.

## Local verification

Run `npm run check:ci` after installing the locked dependencies. To reproduce the secret-free hosted run, use a clean checkout without local `.env` files or exported production variables. Do not copy production credentials into GitHub Actions. The hosted runner uses blank Supabase configuration; application integration tests use existing mocks. Existing local replay SQL and browser/HTTP staging checks remain separate release requirements, not covered by this job.

## Repository setup

After the feature branch is intentionally pushed, confirm the first GitHub Actions run succeeds. When configuring branch protection on the release branch, select the actual `verify` status check reported by GitHub; require it before merging. Existing Vercel Git integration is independent of this workflow. Confirm branch and deployment settings separately before merging or pushing a production branch. No branch protection or remote settings are changed by this patch.

## Scope

The bundle report is informational and does not measure browser performance, request latency or Supabase request volume. Lint is not introduced as a blocking gate without a verified clean baseline. Database replay, hosted staging and actual deployment remain separate P12 release tasks.

## R5 performance closeout

R5.1 (7700972, perf(app): lazy-load history and profile pages) moved History and Profile into deferred page chunks. R5.2 (fdea785, perf(home): reuse derived bill totals across renders) reused Home bill totals and related derived data for a stable store snapshot. Its render regression test measured calculateBillTotals calls falling from 6 to 3 across two renders with unchanged data.

The R5.2 build report recorded initial JavaScript at 1,168.82 kB raw / 354.73 kB gzip, deferred JavaScript at 520.25 kB raw / 174.62 kB gzip, and the main chunk at 476.33 kB raw / 148.71 kB gzip. These are build artifact sizes, not runtime latency measurements. The R5.2 checkpoint passed 988/988 Vitest tests, the Quality Guard, and the production build and bundle report.

Browser performance measurement and Home, History, Profile and Reports browser smoke tests were not performed because the available browser tool could not verify the local URL. Track these checks in R7. No browser latency or Supabase request reduction is claimed from R5.
