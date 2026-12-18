# R4.2C — CAS recovery candidate

Recovered from user-provided staging catalog on 2026-12-15 (R42 CAS contract and security contract). Four function bodies and two trigger definitions are preserved verbatim except line endings and terminating semicolons. Table DDL and grants reconstructed from catalog columns, PKs, owners, RLS and ACL. This is not the original historical migration. No application rows included.

## Replay gate

- Use only a disposable local Supabase-compatible database named `fairshare_r42_replay`, owned by postgres, after approved baseline replay. Confirm host/container locally before execution; database name and opt-in are secondary safeguards, not proof of isolation. Do not execute against hosted staging or production.
- Requires existing auth.uid(), public.bills and fairshare_private schema, roles anon/authenticated/service_role and existing baseline guards. No existing CAS objects or bills rows allowed. No historical token backfill inferred.
- Run with psql `-X -v ON_ERROR_STOP=1 -v r42_local_replay=1 -d fairshare_r42_replay -f r22_cas_local_replay.psql` only after local target verification. A failure rolls back the transaction when psql exits.
- Run `r22_cas_verify_readonly.sql`; compare definitions, owners, ACL, RLS, PKs, triggers and nullable UUID column with staging. Check effective private table privileges and schema USAGE separately.
- Runtime gate still required: two synthetic accounts, create/update/delete, same request retry, changed request reuse, stale revision, foreign owner, anon denial, direct private denial, tombstone recreation, legacy direct writer token invalidation, payment metadata preservation and V2 rejection. Test concurrent writers and restore/replay independently.
- Historical backfill and rollback for populated databases are not recovered. Discard disposable DB after rehearsal only; no DROP script for existing deployments. No feature flag change.
- Missing Edge sources and broader authorization review remain open. No PostgreSQL execution performed in authoring sandbox.

## R4.4 rehearsal status (2026-12-17)

Status: PARTIAL. The approved local container `supabase_db_fairshare-a1-integration` was healthy, and `fairshare_r42_replay` was present with owner `postgres`. The supplied platform schema restore had previously failed under `postgres` at dump line 29 with `must be able to SET ROLE "supabase_admin"`; its transaction rollback was reported by the operator. On 2026-12-17, direct `supabase_admin` login succeeded and the same dump restored successfully with `psql -X -1 -v ON_ERROR_STOP=1`.

Local role catalog inspection found `postgres` is not a superuser and is not a member of `supabase_admin`. The existing `supabase_admin` role is a login superuser. No cluster-wide membership or privilege changes were made, and the dump was not rewritten. The baseline guard checks only that `public.bills` and `fairshare_private` are absent and that the effective role is `postgres`. It does not require a database name and does not reject restored `auth`, `storage` or `realtime` schemas. The baseline creates the application schema, financial revision/payment objects, functions, triggers, RLS and ACLs. It does not create the R22 CAS tables, column, functions or triggers.

The baseline attempt on `fairshare_r42_replay` stopped at its explicit opt-in guard before creating objects. The CAS attempt then stopped at its prerequisite check because `public.bills` was absent. Both attempts were transactional and left the target unchanged. The verified dependency order is platform dump, application baseline, local CAS replay, then CAS readonly verification. The later local-only baseline migration scripts `233_save_cas.sql`, `234_save_idempotency.sql`, `235_legacy_guards.sql`, `236_public_version_guard.sql`, `237_shared_projection.sql` and `238_authenticated_save_integration.sql` are guarded for the separate `fairshare_baseline_replay` database and were not run on `fairshare_r42_replay`; the full 20261205 baseline already contains the financial revision and payment objects those scripts depend on, while it does not contain the R22 CAS objects.

The verified replay inputs and checks were the supplied platform schema dump (external to this repository), `supabase/baseline/20261205_production_baseline.sql`, `docs/database/r4/recovery/r22_cas_local_replay.psql`, `docs/database/r4/recovery/r22_cas_verify_readonly.sql`, and the R4.4 replay guards and postconditions `r44_target_guard.sql`, `r44_baseline_postcondition.sql`, `r44_resume_guard.sql` and `r44_cas_postcondition.sql`. The Windows runner `r44_local_replay.cmd RESUME` was used for the recovered baseline/CAS verification. Its successful run reported `baseline_postcondition_pass`, `resume_guard_pass` and `cas_postcondition_pass`; the readonly verifier completed with `ROLLBACK` after catalog reporting. The recovered CAS catalog matched the staging contract for object names, owners, RLS, keys, nullable revision column, triggers and RPC ACLs. The external platform dump's local path is not recorded in the repository.

## Checkpoint and release gates (2026-12-17)

R4.4 runtime invocation `fairshare-r44-runtime-dbf504c2414547db99a523cccef440fd` completed with exit code 0 and reported all six runtime phases PASS. Its phase markers cover the target guard, sequential security/CAS, sequential rollback, financial triggers, financial rollback, lost-update concurrency, duplicate-request concurrency, cleanup and cleanup verification.

The sequential transaction asserted save/update, same-request replay, changed-request handling, stale revision rejection, foreign-owner isolation, anonymous and direct-private denial, tombstone recreation and legacy direct-writer invalidation. Its rollback verifier confirmed fixture rows and tombstones were absent. The financial transaction verified member account claim and verification persistence, then compared diagnostics around two updates. Presentation-only name update preserved fingerprint `0526f8160995cd0a49bb91c3961cb76e79d6ed45e0773904f7cf4c910b5ab8fe`, revision 1, token, claim and verification. The subsequent member identity update changed the fingerprint to `7668f331e632a96d60f657759b6a76f3c758b7f51573b067f0804a748420f2c4`, advanced revision to 2, invalidated the claim and removed verification and payment grant. Both financial and sequential rollback checks passed.

Lost-update concurrency had writer A commit and writer B pass its stale-token assertion. Duplicate-request concurrency passed for both concurrent writers, and state and cleanup assertions passed. Cleanup verification confirmed fixture accounts, bills and request receipts were removed.

The earlier presentation fixture failure was due to fixture setup that coupled the member account identity to the identity-changing path, so the supposed presentation-only probe did not isolate a display-field change. The passing invocation uses a name-only JSON update and demonstrates unchanged financial diagnostics before testing an identity-changing edit separately. This conclusion is limited to the actual before/after probes and assertions in `r44_runtime_financial.sql`; it does not certify hosted behavior.

R2 database tests remain independent and are not needed to interpret this run. Hosted HTTP/RPC/RLS and Edge runtime behavior, two-account staging integration, browser smoke/performance and production release approval remain open. These local replay assertions are not a hosted release certification.

## R7.2 staging preflight (2026-12-17)

The ignored local `.env.financial-staging.local` points to `https://cjdxcsmhswjywlxgzcwv.supabase.co` and contains publishable credentials. Values were not displayed. Legacy CAS is enabled and all five Financial V2 flags are false. No explicit remote API port is configured; the Supabase HTTPS project endpoint uses the standard port 443. No existing test-account identifiers or availability evidence were found in the repository.

The local app started successfully with Vite mode `financial-staging`, bound to `127.0.0.1:5174` because `5173` was already occupied. The staging guard requires `FAIRSHARE_FINANCIAL_STAGING_ORIGIN=https://cjdxcsmhswjywlxgzcwv.supabase.co`; that process value was supplied for the check. The server was stopped after validation. Before integrated tests, an operator must confirm two existing staging accounts can authenticate and review HTTP/RPC authorization and RLS, all six Edge Function invocations, then browser smoke and performance. No hosted SQL, deployment, account creation or staging mutation was performed.

## R4.5 backend closeout (2026-12-17)

Backend source inventory, recovered CAS source and guarded local replay scope are complete. The recovered database replay and catalog contract checks, including the platform restore, application baseline, CAS definitions, owners, RLS, keys, triggers and RPC ACLs, passed as recorded above. Six Edge Function source entrypoints are present in the repository and listed in `../inventory.md`: `ocr-receipt`, `payment-qr`, `public-payment-qr`, `admin-translate-notification`, `fairshare-private-avatar` and `fairshare-private-qr`. Source presence does not establish hosted deployment state.

R4.5 remains closed with mandatory pre-production release gates open: financial presentation assertion, recovered CAS concurrency, hosted RPC/RLS/HTTP behavior and Edge runtime behavior. None is marked PASS. The R4.4 runtime harness remains incomplete and is not extended by this closeout.

## R7.2 final Edge gate closure (2026-12-18)

The flags-off staging release gate was evaluated from the existing acceptance evidence. The target remained `cjdxcsmhswjywlxgzcwv`, with Legacy CAS enabled and all five Financial V2 flags disabled. Previously passing evidence was preserved and the integration and browser phases were not rerun.

- **PASS** — private avatar and private QR owner-read and non-owner-denial behavior. The Edge runtime fixture covered exact owner storage paths and signed reads.
- **PASS** — OCR authentication and invalid-image validation. The unauthenticated request returned 401 and the authenticated invalid request returned 400 without a provider call.
- **PASS** — Admin Translation authorization and validation boundary. The non-admin request returned the expected denial or validation response without provider or quota reservation.
- **PENDING** — provider-backed OCR recognition and Admin Translation happy paths. The current targeted probes deliberately used authentication, validation and authorization-boundary inputs that do not call paid providers. They require a separate approved provider-enabled acceptance.
- **PASS** — deployment project and secret guards, function deployment verification, and the hosted browser acceptance recorded by invocation `fairshare-r72-run-7gEnZ5`. The associated browser record `fairshare-r72-browser-XwVXAy` contains 8/8 PASS cases, 40/40 navigation transitions, distinct identities, zero console/page errors, zero network failures and zero HTTP errors.
- **PASS** — synthetic account cleanup for the passing invocation. The runner recorded both account deletions as PASS.
- **NOT APPLICABLE for this flags-off release** — Financial V2 payment QR and public payment QR happy paths. The edge script intentionally returns BLOCKED when a valid V2 payment grant fixture would require enabling the disabled V2 flags. Invalid authorization and revoked-token denial probes were exercised. The happy paths remain a V2 rollout gate.
- **PENDING** — cleanup from the older invocation `fairshare-r72-run-8I1wCw`. Its runner record contains only phase summaries and no synthetic user IDs, bill ID, storage object paths, or ownership proof. No hosted lookup or deletion was attempted. Exact identifiers and an ownership-verifiable artifact record are required before targeted cleanup.

The release-relevant targeted acceptance is therefore closed for the flags-off surface except for the historical cleanup record above. No code, RLS, policy, schema, deployment, feature flag or release requirement was changed. A future V2 rollout must separately provide an approved isolated staging configuration and run the payment QR happy-path acceptance with V2 enabled under explicit approval.
