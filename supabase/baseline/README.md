# FairShare reconstructed database baseline — 2026-12-03

Checkpoint: 782e7e5. Source: SQL 52 metadata (431 rows). This is an archival candidate, NOT a migration ready to push. Do not execute against production or run db reset on a linked production database. No user rows or admin memberships included. Keep old schema.sql until baseline restoration is verified; it is obsolete and must not be used to bootstrap.

## Files
- 01_application.sql: 10 tables, 75 columns, 32 constraints, 17 indexes (12 constraint-backed, five standalone), 23 functions, 27 public policies, two triggers, explicit table/function ACLs. Run on a fresh isolated Supabase PostgreSQL 17+ stack as postgres. The managed auth.users, extensions schema and roles must already exist.
- 02_managed_configuration.sql: three empty bucket definitions, seven storage policies and three Realtime memberships. Run only on a fresh isolated stack after application SQL. No storage objects copied.
- 03_verify_structure.sql: read-only structural checks, not authorization regression tests.
- metadata.json: full captured metadata, including public schema ACLs and six default ACL entries. Managed schema/default ACLs and managed extensions other than pgcrypto are intentionally not overwritten; compare local platform defaults before declaring parity.

## History already included in snapshot
Excessive grants revocation; admin RPC grants; fixed search paths; admin membership authorization; bills direct writes revocation; share ownership/self-share; RLS recursion helper. Do not replay these changes onto this snapshot. No migration history has been modified.

## Known limitations and outstanding work
Generated from catalog metadata, not pg_dump. No live restore performed. Verify object ownership, default grants, managed dependencies and full authorization tests before promotion to supabase/migrations. Auth configuration, OAuth, secrets, cron jobs, platform settings, storage data and user data are not reconstructed. Admin membership requires explicit secure provisioning in a new environment. Existing privacy/security risks are deliberately preserved, including broad profile reads, notification writes, avatar bucket policy, and MAINTAIN grants for client roles on some tables; resolve in scoped hardening, not silently in baseline. Prior SQL 39, 46, 48, 49 runtime tests passed on production role simulation; their full scripts are not included in this archive. Replay on isolated fixtures before release.
