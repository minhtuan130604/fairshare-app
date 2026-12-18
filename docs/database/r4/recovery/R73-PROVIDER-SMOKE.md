# R7.3 targeted provider verification

Base checkpoint: `02600ea4b6802d7c5f1dc7713b6df9b698413d23`.
This runbook prepares two **PENDING** hosted gates. It does not mark either PASS, change release requirements, or rerun R7.2.

## Scope and safeguards

- Only staging project `cjdxcsmhswjywlxgzcwv`. Existing flags-off release guard must pass (CAS enabled, all five Financial V2 flags disabled).
- Metadata-only preflight uses cached Supabase CLI 3.6.0 with its existing local login and explicit remote project; prints secret names/presence only, never raw metadata or secret values. It cannot verify the actual deployed Groq model or pricing.
- Each approved invocation makes at most one Edge POST to the selected function. Committed source has one Groq POST per successful authorization/reservation; deployed active metadata does not prove byte-for-byte source parity. No automatic retry or redirect. A timeout is indeterminate: inspect the staging logs before considering any further call.
- OCR uses a newly provisioned confirmed synthetic ordinary Auth user. Staging admin key is used only for provisioning and deletion of that exact Auth user; it is not sent to Edge endpoints or CLI. Account deletion and absence are verified. OCR usage/quota retention, audit rows and cascades are not directly verified; no direct SQL, broad cleanup, or policy edits.
- Translation logs in as an **existing authorized staging application admin account** with the application's public key. It uses the real authorization/quota reserve path; it does not grant admin roles, create/delete admin accounts, publish notifications, or use service-role auth to bypass checks. Only the new local session is logged out. Provider quota/accounting may be consumed. No notification data is explicitly written by the test.
- No hosted call is made unless the operator passes `--approve-provider-call` along with exactly one provider mode. Do not copy secrets into chat, repo, terminal command text or logs. Preflight needs no Auth Admin key.
- Old invocation 8I1wCw remains PENDING; no owner or object guesses and no deletion.
- The provider source sets max completion tokens to 8192 per call. Actual input/output token usage and cost depend on deployed model and account pricing, which are not exposed by the metadata. No exact monetary estimate or hard spend cap is claimed.

## Offline tests and read-only preflight (PowerShell)

```powershell
Set-Location C:\Projects\FairShare
node --test scripts/r73-provider-smoke.test.mjs
node scripts/r73-provider-smoke.mjs --preflight
```

Preflight checks the actual CLI secret-name inventory, deployed function status/JWT contract, public application configuration and fixture validity. It must end with `r73-preflight PASS` and `providerCalls:0`. A missing `GROQ_MODEL` override is informational, since source has an OCR default; `GROQ_TRANSLATION_MODEL` and `GROQ_API_KEY` are mandatory for translation. Do not change staging config automatically on failure.

## After explicit approval: OCR (one Edge request)

Copy the previously approved staging secret API key into the clipboard just before running. Do not use a production key.

```powershell
$env:FAIRSHARE_R73_ADMIN_KEY=(Get-Clipboard -Raw).Trim()
try { node scripts/r73-provider-smoke.mjs --ocr --approve-provider-call } finally { Remove-Item Env:FAIRSHARE_R73_ADMIN_KEY -ErrorAction SilentlyContinue }
```

Fixture `scripts/fixtures/r73-synthetic-receipt.jpg` is a generated fictitious receipt with no personal data. Expected: FAIRSHARE TEST CAFE, English, dining, Coffee ×2 at 45.50, Toast ×1 at 34.25, detected total 125.25; no additive tax/service/discount/rounding. Source receipt validation and specific numerical/name assertions must pass, followed by verified Auth cleanup. Exact user ID, request ID and fixture SHA-256 are in the temporary JSONL log, no credentials or provider response text.

## After explicit approval: Admin Translation (one Edge request)

Use an existing permitted **staging** application admin's email/password in the Windows credential prompt (not a Supabase API key).

```powershell
$cred = Get-Credential -Message "Existing FairShare staging application admin (email/password)"
if ($null -ne $cred) {
  $env:FAIRSHARE_R73_TRANSLATION_EMAIL = $cred.UserName
  $env:FAIRSHARE_R73_TRANSLATION_PASSWORD = $cred.GetNetworkCredential().Password
  try { node scripts/r73-provider-smoke.mjs --translation --approve-provider-call } finally {
    Remove-Item Env:FAIRSHARE_R73_TRANSLATION_EMAIL,Env:FAIRSHARE_R73_TRANSLATION_PASSWORD -ErrorAction SilentlyContinue
    Remove-Variable cred -ErrorAction SilentlyContinue
  }
}
```

English → Vietnamese synthetic maintenance notice; exactly one Vietnamese draft with nonempty title/description validated by source schema, both mention bảo trì and description preserves 09:00, UTC, R73. This is a targeted semantic/format smoke test, not exhaustive translation evaluation. A 403 means the supplied account is not permitted; stop rather than grant privileges.

## Evidence

Only the selected successful gate and its cleanup may be recorded as PASS. JSONL lives in the printed temporary directory. If any failure, return only the redacted runner summary, not secrets. Do not rerun on 429/timeout automatically. Provider-backed recognition/translation and old cleanup remain pending until independently confirmed. This runbook is not production certification.

## Hosted acceptance results — 2026-12-18

- Staging preflight: PASS (`fairshare-r73-provider-YIkjv5`).
- OCR provider recognition: PASS (`fairshare-r73-provider-ooWnN8`).
- OCR: 2 expected items, exact total 125.25, English, dining category.
- OCR synthetic Auth account cleanup and absence verification: PASS.
- Admin Translation provider verification: PASS (`fairshare-r73-provider-PBlMh9`).
- Translation: Vietnamese target, validated title, three preserved markers.
- Translation session cleanup: PASS.
- One successful Edge request per provider mode; no automatic retry.
- R7.3 offline focused tests: 7/7 PASS.
- Focused lint: 0 warnings, 0 errors.
- Repository Quality Guard: PASS, 112/112 lint warnings.
- Knip: no findings outside reviewed baseline.
- Existing R7.2 CI evidence: 989/989 Vitest tests PASS.
- Full application CI and browser/backend acceptance were not rerun for R7.3.
- Older invocation 8I1wCw cleanup remains PENDING.
- Financial V2 remains disabled; V2 rollout gates remain pending.
- No production deployment or production readiness certification.
