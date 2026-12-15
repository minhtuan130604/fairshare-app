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
