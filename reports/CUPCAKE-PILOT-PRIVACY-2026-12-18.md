# Cupcake pilot privacy and deletion

**Scope of this document.** This is the offline server-receipt experiment. The December 18 member release uses [page-session permissions and manual deletion](CUPCAKE-MEMBER-PRIVACY.md). Do not enable the experimental flags on the public build.

**Local candidate only · December 18, 2026**. The notice remains a review draft. No public policy, delivered email, enabled erasure worker, end-to-end deletion or Apple approval is implied.

## Decisions for Matt

1. Confirm who monitors the public feedback address `matt@hales.ai` for privacy requests and completion notices. Confirm Hales Global Cooperation LLC as the responsible operator and approve the publication date once the verified handling terms are in the notice.
2. Approve a realistic completion window in calendar days and the confirmation method. Approve retention exceptions and their durations for backups, processor records and necessary security or transaction evidence after the team verifies the actual limits. A receipt's lifetime says nothing about the erasure deadline.

## Before publishing

- The public candidates are [privacy](../public/cupcake-privacy.html) at `/cupcake-privacy.html` and [deletion and help](../public/cupcake-delete-account.html) at `/cupcake-delete-account.html`. They use the existing public feedback address and no third-party assets, analytics, scripts or account credentials. The email link opens a draft only. The same HTML appears in a script-free sheet inside both invitations, sign-in and Settings. The iPhone account web view restricts top-level navigation to the account, so the sheet leaves the current session and invitation in place.
- Verify the final build's active processors, downstream AI recipients, provider safeguards, recording settings, service and backup retention, locations, user controls and access. Reconcile the notice with the data review worksheet, signed app and store disclosures. Add any missing verified details, remove both draft labels and publish the final date. Permission to use health features or accept a pilot invitation cannot substitute for the separate AI sharing decision. See [Apple privacy guidance](https://developer.apple.com/app-store/review/guidelines/#privacy).
- The submission control defaults off. Before enabling it, test all erasure domains, backup restore safeguards, operator workflow and completion delivery against disposable accounts. Align the server disclosure and approved notice. Build with `VITE_CUPCAKE_ACCOUNT_SESSIONS=true` and `VITE_CUPCAKE_ACCOUNT_DELETION=true` only when the matching server gate is operational. Keep status checks available for outstanding requests. The existing close-access feature and email assistance alone cannot fulfill [Apple’s deletion guidance](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion).
- Check both final URLs signed out and privately. On the physical TestFlight build, verify the sheet, VoiceOver, account export and the deletion review under **Cupcake → Settings → Delete account and data**. The public link `/cupcake/account#delete-account` opens the gated review after sign-in. The link alone never submits a request. Keep public testing on hold until these checks pass.

## Browser and server contract

Under `/api/account/privacy/delete/`, the client uses JSON POST with `X-Cupcake-Request: account`, cookies and `X-Cupcake-Account-Context` for the active account. Signed-out status sends neither account context nor cookies. Redirects and caching are disabled.

- All actions carry `request_id` (UUID v4) and `receipt_token` (a `cd_` prefix and 32 random bytes, base64url without padding). The browser saves this capability locally before the request. The account ID, password and receipt never travel in the URL.
- `prepare` also carries `scope_version` equal to `account-delete-request-2026-11-07-v1`. The result requires the service receipt, matching identity and current disclosure fields including retention, timeline and completion notice. The browser rejects incomplete and source-only disclosures.
- `confirm` adds the current password and typed `DELETE MY ACCOUNT AND DATA` to the prepare fields. A success must match the account and request, close access and show a confirmed request. The browser then signs out. A dropped response requires a receipt check. The browser never automatically confirms again.
- `status` carries only the receipt capability and request ID. It returns the service receipt without identity or account contents. A request is separate from verified erasure. This version makes no final-erasure claim. The operator must deliver actual completion confirmation separately.

## Verification and UX

Local synthetic browser tests use loopback-only traffic. No real member, health record, deletion or email is involved. Run `node tests/account-invitations.test.mjs` and `node tests/account-deletion.test.mjs` with the default Chromium engine and again with `PLAYWRIGHT_BROWSER=webkit`. The suite covers no-script public pages, sign-in, both invitation types, Settings, disclosure, mismatched identity, server outage, lost confirmation, private status and a second account. Also run `node tests/account-closure.test.mjs`, TypeScript with `-p tsconfig.app.json --noEmit` and the Vite build with the submission switch both off and on.

**Provisional 7.9/10** for the local flow, with effort 7, clarity 8, trust 9, visual fit 8 and access 8. The previous flow offered access closure and internal drafts. This candidate lets members read the notice without losing signup progress and distinguishes a request from erasure. Reauthentication and a typed phrase add effort to protect against an accidental permanent action. The on-device review and completed removal remain unverified.
