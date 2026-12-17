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

Runtime results confirmed PASS are platform restore, application baseline replay, CAS replay, catalog verification, sequential security/CAS and sequential rollback on the recovered database. These results cover the replay files listed above and the separately run sequential runtime checks.

R2 database tests already passed in their `fairshare_baseline_replay` scope. Those results are independent of the newer R4.4 runtime checks and do not certify them.

The R4.4 financial presentation-only assertion has not passed, and its final cause is unverified. Concurrency tests have not run on the recovered database. Hosted HTTP and Edge runtime behavior also remain unverified. Treat these items as mandatory release gates before production. The R4.4 financial/concurrency harness is incomplete and is not a release certification.

## R4.5 backend closeout (2026-12-17)

Backend source inventory, recovered CAS source and guarded local replay scope are complete. The recovered database replay and catalog contract checks, including the platform restore, application baseline, CAS definitions, owners, RLS, keys, triggers and RPC ACLs, passed as recorded above. Six Edge Function source entrypoints are present in the repository and listed in `../inventory.md`: `ocr-receipt`, `payment-qr`, `public-payment-qr`, `admin-translate-notification`, `fairshare-private-avatar` and `fairshare-private-qr`. Source presence does not establish hosted deployment state.

R4.5 remains closed with mandatory pre-production release gates open: financial presentation assertion, recovered CAS concurrency, hosted RPC/RLS/HTTP behavior and Edge runtime behavior. None is marked PASS. The R4.4 runtime harness remains incomplete and is not extended by this closeout.
