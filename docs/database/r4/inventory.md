# R4.1 — Backend inventory

Source archive: `9f3104e7d914b39262be49229d8cf46668776910`. Static inventory only; not a deploy manifest or live database certification. Never execute the files as a batch. Preserve original bytes and historical migrations.

## Historical SQL files

| Path | Classification | SHA-256 (archive bytes) |
|---|---|---|
| `docs/database/p5/p5-security-delta.sql` | Archival P5 delta (already applied historically) | `ed04d8ef0d8a1e8df64921b4b993c016c56cca7d4d29e1ef6de1693516da81ff` |
| `supabase/baseline/01_application.sql` | Archive 03/12 application | `8cefc09e0d1f4e725848e1878ee04dec77c04faf79d83d2cf41e1a6d0bf922e2` |
| `supabase/baseline/02_managed_configuration.sql` | Archive 03/12 managed config | `df72db192f7c6fe90bafea612120187e2b6c272af1ca0ae807781289fc16b005` |
| `supabase/baseline/03_verify_structure.sql` | Archive 03/12 read-only check | `4836bbdd4468003c2c3b22c4d38cee45fdcfa5a007e84ceb552b4fae0553196b` |
| `supabase/baseline/20261205_production_baseline.sql` | 05/12 isolated baseline candidate | `98b98b52ef1c52e1549e2f687ea07628c74fa2fb2d94a47b0c204d191bab0abf` |
| `supabase/baseline/20261205_schema_parity.sql` | 05/12 read-only parity (psql, local only) | `444e64fa1419853d84f7c826ba44ced4f12d9bb310f78aaa9121a754d58e094c` |
| `supabase/baseline/233_save_cas.sql` | Local CAS install/self-test | `7d116b6b6437e7089952331950a20264b99c7550c3b8ef495818721554b54609` |
| `supabase/baseline/234_save_idempotency.sql` | Local idempotency install | `8b38a90ff9a2456f62b6368e5d6c09e91bc9bde7d09985648185f287d2c75e04` |
| `supabase/baseline/235_legacy_guards.sql` | Local legacy guard install | `d589779dce7c0ab217303e1e7858e8507371d68f1bdbf12fcd9c64a8ffdfb481` |
| `supabase/baseline/236_public_version_guard.sql` | Local public version guard install | `5d726f986dff205e45ca364977d82bf883dcfd63f326d5c524e41092d7b882fc` |
| `supabase/baseline/237_shared_projection.sql` | Local shared projection install | `0c5fb4b7e0fe839eba676d6301b47552a88ea5320083c2429ac5e5a8f17d12c5` |
| `supabase/baseline/238_authenticated_save_integration.sql` | Local integration test | `d5f2e7688077ba29f7885b6edb5ae34e15be31410d3973370f74249629c29b53` |
| `supabase/baseline/243_migration_provenance_rehearsal.sql` | Synthetic local rehearsal (writes rolled back) | `ec6159ad6b4a1a755ba0a93ddd0c72ec27775649f3a3c11ec8057bd5a150a035` |
| `supabase/baseline/244_production_candidate_screen.sql` | Read-only aggregate candidate screen | `0076ff414fe0a2ee6e20759dc7577231b77ac8432e5b299c6fa72c963d35e662` |
| `supabase/baseline/251_release_closed_gate.sql` | Local read-only release gate | `3af751617937e61a735f18fd26091e2e477eb4d58114e9ee8281e65ca3900f35` |
| `supabase/baseline/252_admin_audit.sql` | Admin audit migration candidate | `1715f171f6fea1b4762c18ba6f008829a571488743ab7b1ecce55791bfb1091e` |
| `supabase/baseline/256_admin_notifications_v2.sql` | Notifications migration candidate | `b74dda0fb0537414c11b8e7fb2bd013b17c1bc31e458a3d873dec7b9fea2b773` |
| `supabase/baseline/257_admin_notifications_replay.sql` | Local notification regression | `3884afbca1e366252f264cf2baf6b88a36af8bae6acab3de88291c35a89b5d91` |
| `supabase/baseline/258_admin_translation_quota.sql` | Translation quota migration candidate | `8b62feba4eefe55eb51422fa1689546f45a4dd361710214b4c5f47c496c2dde3` |
| `supabase/baseline/259_admin_translation_replay.sql` | Local quota regression | `78c51fa2d75fa5217a27b6db4dacb6789cfb9fa07ccd65461ce67c4f9d5354b5` |
| `supabase/baseline/260_admin_role_management.sql` | Role migration candidate | `f8facce8ca5a41c2a3d9ae7fca00d787ef2b5b321e6613a3c6382d6844b96701` |
| `supabase/baseline/261_admin_role_replay.sql` | Local role regression | `5ee0991aff3d389169fcf558492dfcdb5395267a899313583f33d87deb25e23a` |
| `supabase/baseline/262_admin_activity_analytics.sql` | Activity migration candidate | `f3ff5e24cec377d692b68fe146ec88c881f898470c1814ecda10dade1ee2453e` |
| `supabase/baseline/263_admin_activity_replay.sql` | Local activity regression | `10f6f25cc17899f0ac1d7ee4a976be6de4ab13b4be1a9ec388b32bfd7884416e` |
| `supabase/baseline/264_support_queue_management.sql` | Support migration candidate | `933bb63f3298609b84b6b7120a9b2f879324a84b3563ecfdbdc53066b394bcc8` |
| `supabase/baseline/265_support_queue_replay.sql` | Local support regression | `7c0dcf7d1774a6eef879fbb45322b97d189b8a6451e5330aa28fda7729f8b74b` |
| `supabase/baseline/266_admin_integration_replay.sql` | Local cross-module regression | `356112696092663377f3447290170b5877082a7ceae8780426e4666491f38148` |
| `supabase/baseline/270_first_sign_in_guide.sql` | Pip migration candidate | `c1b517dca6bfd6db968527d8e2ef6e2db7de66b86f88ca16dcaadf9686aaaeb2` |
| `supabase/baseline/271_bill_guides_by_mode.sql` | Pip migration candidate | `a53c80e4fbf19b8897309700269d31fcb39d2dd8526e3c4479faaab71aa0edae` |
| `supabase/baseline/272_signup_pip_session_handoff.sql` | Pip migration candidate | `e9dcbd73fc949be2fd335199dd2e0feb78b8b5eeee5ce1cf9fffd9d19f25b140` |
| `supabase/baseline/273_spending_reports_pip_guide.sql` | Pip migration candidate | `e2c656ae92a6bcff66cd0daefc9f04c4a794d48efdad554307931d761efee1ee` |
| `supabase/baseline/profile-privacy/01_schema_reference.sql` | Archival privacy reference (rollback) | `19d0b20c549334b80e1ddf5a7f52d182dec289755967dc22c75fe4607f44a4ae` |
| `supabase/schema.sql` | Legacy schema; do not bootstrap | `5d6b9e5fa38956e5a26e599a4da58a67ab24a4c4a7d3af0e9cc9813ee359adab` |
| `supabase_bill_summary.sql` | Legacy schema; do not bootstrap | `8117428c185a5043edab299a5c90d6e69b74b70052d135742b14b56b6edc855f` |
| `supabase_profiles_schema.sql` | Legacy schema; do not bootstrap | `2501d8fcc83d792a7cb05fdd83a17955f27594db3dd4f691f509a3f1ea7b02cd` |
| `supabase_schema.sql` | Legacy schema; do not bootstrap | `2430cf913771fd7594c07d898cf4729f2485b45d5107ecbe5c516187c096d7b3` |

## RPC contract candidates

Literal names matching public SQL definitions plus the explicit CAS gap and three dynamic paymentPrivacy suffixes. Includes frontend and Edge source; not an exhaustive AST call graph. Signatures are historical CREATE FUNCTION declarations, not proof of effective deployed signatures, grants, or argument compatibility. Repeated definitions across snapshots are intentional.

| RPC | Source references | SQL declaration(s): path and arguments |
|---|---|---|
| `admin_delete_user` | `src/pages/AdminPage.tsx` | `docs/database/p5/p5-security-delta.sql: (target_user_id uuid)`<br>`supabase/baseline/01_application.sql: (target_user_id uuid)`<br>`supabase/baseline/20261205_production_baseline.sql: (target_user_id uuid)`<br>`supabase/baseline/20261205_schema_parity.sql: (target_user_id uuid)`<br>`supabase/baseline/252_admin_audit.sql: (target_user_id uuid)` |
| `fairshare_acknowledge_notification` | `src/lib/adminExpansionService.ts` | `supabase/baseline/256_admin_notifications_v2.sql: (p_notification_id uuid)` |
| `fairshare_admin_activity_metrics` | `src/lib/adminExpansionService.ts` | `supabase/baseline/262_admin_activity_analytics.sql: (p_days integer DEFAULT 30)` |
| `fairshare_admin_audit_recent` | `src/lib/adminAuditService.ts` | `supabase/baseline/252_admin_audit.sql: (p_limit integer DEFAULT 100)` |
| `fairshare_admin_broadcast_v2` | `src/lib/adminExpansionService.ts` | `supabase/baseline/256_admin_notifications_v2.sql: (p_request_id uuid, p_i18n jsonb, p_source_locale text, p_fallback_locale text, p_scope text, p_recipient_ids uuid[], p_display_type text)` |
| `fairshare_admin_reply_support` | `src/lib/adminExpansionService.ts` | `supabase/baseline/264_support_queue_management.sql: (p_id uuid,p_expected_status text,p_reply text)` |
| `fairshare_admin_set_role` | `src/lib/adminExpansionService.ts` | `supabase/baseline/260_admin_role_management.sql: (p_target_user_id uuid,p_expected_role text,p_new_role text)` |
| `fairshare_admin_support_queue` | `src/lib/adminExpansionService.ts` | `supabase/baseline/264_support_queue_management.sql: (p_type text,p_status text DEFAULT NULL,p_priority text DEFAULT NULL,p_limit integer DEFAULT 30,p_offset integer DEFAULT 0)` |
| `fairshare_admin_triage_support` | `src/lib/adminExpansionService.ts` | `supabase/baseline/264_support_queue_management.sql: (p_id uuid,p_expected_status text,p_expected_priority text,p_status text,p_priority text)` |
| `fairshare_claim_first_sign_in_bill_guide` | `src/components/guide/PipGuide.tsx` | `supabase/baseline/271_bill_guides_by_mode.sql: (p_kind text)`<br>`supabase/baseline/272_signup_pip_session_handoff.sql: (p_kind text)`<br>`supabase/baseline/273_spending_reports_pip_guide.sql: (p_kind text)` |
| `fairshare_complete_ocr` | `supabase/functions/ocr-receipt/index.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_user_id uuid, p_usage_id uuid, p_success boolean, p_error_code text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_user_id uuid, p_usage_id uuid, p_success boolean, p_error_code text)` |
| `fairshare_create_payment_public_bill_link_with_qr` | `src/components/summary/ShareModal.tsx` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_recipient_member_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_recipient_member_id text)` |
| `fairshare_create_public_bill_link` | `src/components/summary/ShareModal.tsx` | `supabase/baseline/01_application.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_production_baseline.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text)`<br>`supabase/baseline/236_public_version_guard.sql: (p_bill_id text)` |
| `fairshare_get_account_identities` | `src/lib/accountIdentity.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_account_ids uuid[])`<br>`supabase/baseline/20261205_schema_parity.sql: (p_account_ids uuid[])`<br>`supabase/baseline/profile-privacy/01_schema_reference.sql: (p_account_ids uuid[])` |
| `fairshare_get_financial_payment_ledger_v2` | `src/lib/secureFinancialPayments.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text)` |
| `fairshare_get_friend_profiles` | `src/lib/socialCache.ts` | `supabase/baseline/20261205_production_baseline.sql: ()`<br>`supabase/baseline/20261205_schema_parity.sql: ()`<br>`supabase/baseline/profile-privacy/01_schema_reference.sql: ()` |
| `fairshare_get_payment_details` | `src/lib/paymentPrivacy.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_transfer_key text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_transfer_key text)`<br>`supabase/baseline/profile-privacy/01_schema_reference.sql: (p_bill_id text, p_transfer_key text)` |
| `fairshare_get_payment_details_v2` | `src/lib/paymentPrivacy.ts (dynamic suffix)`<br>`supabase/functions/payment-qr/index.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_transfer_key text, p_revision_token uuid)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_transfer_key text, p_revision_token uuid)` |
| `fairshare_get_payment_ledger` | `src/lib/securePayments.ts` | `supabase/baseline/01_application.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_production_baseline.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text)` |
| `fairshare_get_payment_ledger_v2` | `src/lib/securePayments.ts`<br>`supabase/functions/payment-qr/index.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text)` |
| `fairshare_get_payment_permissions` | `src/lib/paymentPrivacy.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text)`<br>`supabase/baseline/profile-privacy/01_schema_reference.sql: (p_bill_id text)` |
| `fairshare_get_payment_permissions_v2` | `src/lib/paymentPrivacy.ts (dynamic suffix)` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_revision_token uuid)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_revision_token uuid)` |
| `fairshare_get_public_bill` | `src/pages/PublicBillPage.tsx` | `supabase/baseline/01_application.sql: (p_bill_id text, p_token text)`<br>`supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_token text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_token text)`<br>`supabase/baseline/236_public_version_guard.sql: (p_bill_id text, p_token text)` |
| `fairshare_get_public_payment_details` | `src/pages/PublicBillPage.tsx` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text)` |
| `fairshare_get_shared_bill` | `src/store/useBillStore.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text)` |
| `fairshare_get_verified_bill_members` | `src/lib/billIdentity.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text)` |
| `fairshare_list_bill_share_access` | `src/components/summary/BillShareAccess.tsx` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_after uuid DEFAULT NULL::uuid)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_after uuid DEFAULT NULL::uuid)` |
| `fairshare_list_history_light` | `src/store/useBillStore.ts` | `supabase/baseline/01_application.sql: ()`<br>`supabase/baseline/20261205_production_baseline.sql: ()`<br>`supabase/baseline/20261205_schema_parity.sql: ()` |
| `fairshare_list_received_share_refs` | `src/store/useNotificationStore.ts` | `supabase/baseline/20261205_production_baseline.sql: ()`<br>`supabase/baseline/20261205_schema_parity.sql: ()` |
| `fairshare_mutate_legacy_bill_r22` | `src/lib/legacyMutationClient.ts` | **Missing definition in archived SQL** |
| `fairshare_record_activity_day` | `src/lib/adminExpansionService.ts` | `supabase/baseline/262_admin_activity_analytics.sql: ()` |
| `fairshare_release_signup_guide_session` | `src/store/useAuthStore.ts` | `supabase/baseline/272_signup_pip_session_handoff.sql: ()`<br>`supabase/baseline/273_spending_reports_pip_guide.sql: ()` |
| `fairshare_remove_bill_share` | `src/components/summary/BillShareAccess.tsx`<br>`src/store/useBillStore.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_share_id uuid)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_share_id uuid)` |
| `fairshare_remove_friendship` | `src/lib/friendshipService.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_friendship_id uuid)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_friendship_id uuid)` |
| `fairshare_reserve_admin_translation` | `supabase/functions/admin-translate-notification/index.ts` | `supabase/baseline/258_admin_translation_quota.sql: (p_user_id uuid)` |
| `fairshare_reserve_ocr` | `supabase/functions/ocr-receipt/index.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_user_id uuid, p_request_id uuid)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_user_id uuid, p_request_id uuid)` |
| `fairshare_resolve_public_payment_qr` | `supabase/functions/public-payment-qr/index.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_token text, p_from_member_id text, p_to_member_id text)` |
| `fairshare_respond_friend_request` | `src/lib/friendshipService.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_request_id uuid, p_status text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_request_id uuid, p_status text)` |
| `fairshare_revoke_bill_member` | `src/lib/billIdentity.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_member_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_member_id text)` |
| `fairshare_revoke_public_bill_links` | `src/components/summary/ShareModal.tsx` | `supabase/baseline/01_application.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_production_baseline.sql: (p_bill_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text)` |
| `fairshare_save_bill` | `src/store/useBillStore.ts` | `supabase/baseline/01_application.sql: (p_bill_id text, p_title text, p_data jsonb, p_summary jsonb)`<br>`supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_title text, p_data jsonb, p_summary jsonb)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_title text, p_data jsonb, p_summary jsonb)`<br>`supabase/baseline/235_legacy_guards.sql: (p_bill_id text, p_title text, p_data jsonb, p_summary jsonb)` |
| `fairshare_save_financial_bill_v2` | `src/store/useBillStore.ts` | `supabase/baseline/233_save_cas.sql: (p_bill_id text, p_title text, p_data jsonb, p_expected_save_revision uuid)`<br>`supabase/baseline/234_save_idempotency.sql: (p_bill_id text,p_title text,p_data jsonb,p_expected_save_revision uuid,p_request_id uuid)` |
| `fairshare_search_accounts` | `src/components/members/MemberManager.tsx`<br>`src/components/summary/ShareRecipientPicker.tsx` | `supabase/baseline/01_application.sql: (p_query text, p_limit integer DEFAULT 8)`<br>`supabase/baseline/20261205_production_baseline.sql: (p_query text, p_limit integer DEFAULT 8)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_query text, p_limit integer DEFAULT 8)` |
| `fairshare_send_friend_request` | `src/lib/friendshipService.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_email text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_email text)` |
| `fairshare_set_financial_payment_status_v2` | `src/lib/secureFinancialPayments.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid)` |
| `fairshare_set_payment_permission` | `src/lib/paymentPrivacy.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_payer_user_id uuid, p_allowed boolean)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_payer_user_id uuid, p_allowed boolean)`<br>`supabase/baseline/profile-privacy/01_schema_reference.sql: (p_bill_id text, p_payer_user_id uuid, p_allowed boolean)` |
| `fairshare_set_payment_permission_v2` | `src/lib/paymentPrivacy.ts (dynamic suffix)` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_payer_user_id uuid, p_revision_token uuid, p_allowed boolean)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_payer_user_id uuid, p_revision_token uuid, p_allowed boolean)` |
| `fairshare_set_payment_status` | `src/lib/securePayments.ts` | `supabase/baseline/01_application.sql: (p_bill_id text, p_transfer_key text, p_action text)`<br>`supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_transfer_key text, p_action text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_transfer_key text, p_action text)` |
| `fairshare_set_payment_status_v2` | `src/lib/securePayments.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_transfer_key text, p_action text, p_revision_token uuid)` |
| `fairshare_set_username` | `src/pages/ProfilePage.tsx`<br>`src/store/useProfileStore.ts` | `supabase/baseline/01_application.sql: (p_username text)`<br>`supabase/baseline/20261205_production_baseline.sql: (p_username text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_username text)` |
| `fairshare_share_bill` | `src/store/useBillStore.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_receiver_ids uuid[])`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_receiver_ids uuid[])` |
| `fairshare_verify_bill_member` | `src/lib/billIdentity.ts` | `supabase/baseline/20261205_production_baseline.sql: (p_bill_id text, p_member_id text)`<br>`supabase/baseline/20261205_schema_parity.sql: (p_bill_id text, p_member_id text)` |
| `get_admin_overview_stats` | `src/lib/adminOverviewService.ts` | `supabase/baseline/01_application.sql: ()`<br>`supabase/baseline/20261205_production_baseline.sql: ()`<br>`supabase/baseline/20261205_schema_parity.sql: ()` |
| `get_admin_users_list_v2` | `src/lib/adminOverviewService.ts` | `docs/database/p5/p5-security-delta.sql: ()`<br>`supabase/baseline/20261205_production_baseline.sql: ()`<br>`supabase/baseline/20261205_schema_parity.sql: ()` |
| `is_app_admin` | `src/hooks/useAdminAuth.ts`<br>`src/lib/adminOverviewService.ts` | `supabase/baseline/01_application.sql: ()`<br>`supabase/baseline/20261205_production_baseline.sql: ()`<br>`supabase/baseline/20261205_schema_parity.sql: ()` |

## Edge Functions

| Name | Source entrypoint |
|---|---|
| `ocr-receipt` | `supabase/functions/ocr-receipt/index.ts` |
| `payment-qr` | `supabase/functions/payment-qr/index.ts` |
| `public-payment-qr` | `supabase/functions/public-payment-qr/index.ts` |
| `admin-translate-notification` | `supabase/functions/admin-translate-notification/index.ts` |
| `fairshare-private-avatar` | `supabase/functions/fairshare-private-avatar/index.ts` (recovered source tree) |
| `fairshare-private-qr` | `supabase/functions/fairshare-private-qr/index.ts` (recovered source tree) |

## Reconciliation gate

1. Run `r41_catalog_readonly.sql` in the SQL Editor of the explicitly selected staging project first. It returns catalog metadata only; no application rows, function bodies, policy expressions, tokens or secrets. Review schema, signatures, effective grants, RLS, Storage and Realtime against the inventory. No automatic PASS criteria yet.
2. Compare the recovered CAS source against the staging contract. Verify Edge deployments separately; SQL cannot inventory runtime deployment state.
3. Compare named arguments and types, overloads, grants, SECURITY DEFINER and search_path; review policy expressions and function bodies separately in a trusted environment. Metadata does not establish authorization behavior.
4. Plan isolated replay with explicit target/backup, preserve all historical SQL, and do not squash or apply any migration on production without separate approval. Finance V2 remains off; CAS staging only.
5. Keep the R4.5 financial assertion, recovered CAS concurrency, hosted RPC/RLS/HTTP and Edge runtime checks as mandatory release gates. Record unresolved gaps rather than treating source recovery or local replay as a release gate pass.
