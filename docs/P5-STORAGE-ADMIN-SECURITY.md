# P5 — Storage & Admin Security checkpoint

Date: 2026-12-04. Application checkpoint ca36dae (deployed); subsequent P5.5C regression-test commit hash pending confirmation.

## Evidence
- SQL-145: 9/9 configuration checks; P5.2 smoke 7/7.
- SQL-148: 9/9 configuration checks; SQL-149: 21/21 simulated database-role checks, not HTTP end-to-end authorization.
- P5.3: 13/13 runtime smoke checks; P5.4B: 11/11 runtime smoke checks.
- P5.5B: 14/14 Storage HTTP API checks before and after SQL-151; S15 changed from CROSS_ACCOUNT_LIST_VISIBLE to NO_FIXTURE_VISIBLE.
- SQL-152: 6/6 configuration checks.
- SQL-154/155/156: zero p55_test fixtures; 14 objects = 11 actual images + 3 zero-byte empty-folder placeholders; all bucket access modes preserved.
- P5.5C: 13/13 targeted tests, 522/522 full suite, 46/46 test files, TypeScript and production build passed. React act warning absent in latest log. Main JS 875.58 kB / gzip 267.96 kB; chunk warning deferred to P8.
- Final Vercel smoke: 8/8 reported passed by operator.

## Archive scope
`p5-security-delta.sql` reconstructs final-state changes corresponding to SQL-144, 146, 147 and 151, using exact deployed policy predicates and RPC bodies from SQL-156. Existing QR restrictions, private bucket policies and other RPCs are prerequisites, not recreated. ACL for the two changed RPCs matches snapshot (postgres owner, authenticated and service_role execute, no PUBLIC/anon execute). This is a consolidated reconstruction, not original chronological SQL or a complete schema migration. No production execution requested. Keep under docs until migration baseline/history is reconciled in P9. Snapshot JSON contains definitions/configuration only, not user records or credentials.

## Release gates still open
- Isolated staging tests: admin self/other-admin deletion, ordinary user deletion, valid broadcast; verify authorization through HTTP as appropriate. Confirm actual deletion behavior with storage/FK dependencies. No destructive production tests.
- Reconcile full schema migration history (including P4 SQL-141 and earlier changes); validate replay in isolated staging.
- Storage lifecycle/orphan management, image content signature checks if required, internal staging tool session guard, operational admin RBAC/audit/invitation, redesign and localization.
- Payment V2 cutover, legacy API retirement, final QR access verification across accounts.
- Rotate exposed test account passwords if not already done.

P5 functional scope complete; documentation commit/push pending. Production release gates remain open.
