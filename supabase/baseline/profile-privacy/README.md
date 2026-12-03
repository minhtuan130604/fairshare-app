# P3.1C — Profile Privacy checkpoint

Export: 2026-12-03T14:58:31.522974Z; PostgreSQL 17.11; frontend commit `11ebf07` (feature/neo-blue-redesign).

This directory is an archival schema delta, not a deployable migration or a data backup. Do not execute it against production. The SQL reference is reconstructed from exported metadata, assumes the preceding baseline, and has not been executed against a clean database. It deliberately ends in ROLLBACK. The metadata JSON is the authoritative captured definition. Column-level revocations and historical data migration are not fully represented by this schema reference; SQL 72 performed the data cleanup and SQL 80 the final RLS change. Do not use this as a replacement for the original migration history.

## Verified results (user-supplied execution logs)
- Frontend 393/393 tests, 35/35 suites, TypeScript and build pass.
- SQL 72: 37 bills, 2 groups in 1 profile, 20 identical ledgers, 17 existing validation failures unchanged, 4 current reports migrated, 1 stale report not reactivated.
- SQL 73–75: 14/14 configuration checks, 11/11 trigger checks, no test fixtures left.
- SQL 76–77: 14/14 public capability checks, no test fixtures left.
- SQL 79–83: 17/17 RLS trial, permanent owner-only RLS applied, 11/11 post-migration runtime checks.
- SQL 84–85: 42/42 backup records match migration, six security checks, 37 revision reconstructions, 4 report reconstructions, 1 group cleanup reproduction. No actual restore tested.
- SQL 86: 3 tables, 9 new-table columns, 8 functions, 3 policies, 2 triggers, 6 constraints, 3 indexes.

## Remaining risks / handoff
- Keep 42 recovery rows private; do not export their contents or commit them. Review retention and delete when recovery is no longer needed; reconstruction is not an actual restore.
- Friendship acceptance can be forged through legacy direct writes; identity RPC scope is not proof of consent. Notification spoofing, support validation and grants (including MAINTAIN on other tables) belong to package 2.
- Authenticated shared bills may expose guest/manual payment data and arbitrary nested payloads. Snapshot filter only covers known fields and linked UUIDs; not a general privacy sanitizer. Payment consent persists across revisions/currencies and may revive after re-sharing. Public token concurrency, malformed projections, identity binding and browser E2E remain open (package 4/6).
- 19 bills rejected by ledger (12 unassigned items, 5 orphan assignments, 1 invalid payer, 1 unsupported currency/split mode); not all are corrupt. No automatic financial repair applied.
- Frontend commit not confirmed deployed; old clients may lose cross-profile reads and legacy links. Do not claim production certification. No fresh database restore/replay verified. Preserve unrelated worktree changes.

Next: package 2, Friendship Security. Inventory source write paths and existing data constraints before enforcing transitions.
