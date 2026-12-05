# Continuous integration

The `FairShare CI / verify` job runs on branch pushes, pull requests and manual dispatch. It uses Node 24, `npm ci` and the committed npm lockfile. No database or Vercel credentials are required. The job checks the existing financial release guard tests, the application Vitest suite, TypeScript (through the production build), the build itself and the transitive entry-graph bundle report. Financial V2 is explicitly disabled. No deployment, database migration or production write is performed by this workflow.

## Local verification

Run `npm run check:ci` after installing the locked dependencies. To reproduce the secret-free hosted run, use a clean checkout without local `.env` files or exported production variables. Do not copy production credentials into GitHub Actions. The hosted runner uses blank Supabase configuration; application integration tests use existing mocks. Existing local replay SQL and browser/HTTP staging checks remain separate release requirements, not covered by this job.

## Repository setup

After the feature branch is intentionally pushed, confirm the first GitHub Actions run succeeds. When configuring branch protection on the release branch, select the actual `verify` status check reported by GitHub; require it before merging. Existing Vercel Git integration is independent of this workflow. Confirm branch and deployment settings separately before merging or pushing a production branch. No branch protection or remote settings are changed by this patch.

## Scope

The bundle report is informational; it does not claim measured browser performance. Lint is not introduced as a blocking gate without a verified clean baseline. Database replay, hosted staging and actual deployment remain separate P12 release tasks.
