# Cupcake pilot AI sharing

**Scope of this document.** This is the offline server-receipt experiment. The December 18 member release uses [page-session permissions and manual deletion](CUPCAKE-MEMBER-PRIVACY.md). Do not enable the experimental flags on the public build.

**Local web candidate, disabled by default.** This is a client-side gate and a proposed API contract. It does not establish server enforcement, processor safeguards, App Review approval or a live deployment. The existing build keeps its previous behavior when the flag is absent. Do not invite external testers on the assumption that this protection is already active.

[Apple App Review Guidelines, sections 5.1.1 and 5.1.2](https://developer.apple.com/app-store/review/guidelines/#privacy) require disclosure of how and where personal information is shared, including third-party AI, explicit permission before sharing, a privacy policy and a way to withdraw consent. Recheck [section 5.1.3](https://developer.apple.com/app-store/review/guidelines/#health-and-health-research) and the actual permitted uses of each health source. A browser dialog alone cannot establish that any particular use of health information is permitted.

## Member experience

Build with both `VITE_CUPCAKE_ACCOUNT_SESSIONS=true` and `VITE_CUPCAKE_ACCOUNT_AI_CONSENT=true` for a staged account experience at `/cupcake/account`. Invitations, sign-in, onboarding, a phone permission or a device prompt grant no feature access. All seven choices start off. The member can review the recipient and purpose at first use or in **Cupcake → Settings → AI sharing**. Keep off dismisses without sending a decision or an AI request. Allow for this tab requests permission from Cupcake first. The member repeats the action on purpose. No queued draft gets submitted automatically.

Approval exists in memory for that tab only. Reload, a session transition, sign-out or expiry clears access. A refused decision, unsupported server, mismatched identity, wrong version, out-of-date response or malformed grant fails closed. Turn off stops new requests from this tab at once and calls the server. If the server cannot confirm, the member sees Retry, including after reopening Settings in that tab. A lost acknowledgement or a closed tab must never authorize future work. A transfer that already happened cannot be undone by this control.

Typed Quick log meals can save without requesting estimates. Manual logging, history, saved entries and exports remain available. Quick Tips and Resets keep saved results but block new starts and weather requests in this pilot because the upstream processor has not been verified. Read-aloud uses reported local voices only. Outbound phone calls and native background jobs require separate enforcement.

## Proposed contract for the account server

1. Add authenticated `POST /api/account/data` actions `ai_sharing_grant` and `ai_sharing_revoke`. Require the usual session cookie, allowed Origin, `Content-Type: application/json`, `X-Cupcake-Request: account` and `X-Cupcake-Account-Context` matching the authenticated account. Never accept an owner from a body. No redirects, no caching, no provider calls. Only these four fields are submitted.

```json
{
  "action": "ai_sharing_grant",
  "scope": "chat",
  "notice_version": "cupcake-ai-sharing-2026-12-18-v1",
  "request_id": "<new UUID v4>"
}
```

2. Use the existing account identity envelope for success. Echo exactly the requested scope, version and request ID. Grant requires literal boolean true, a cryptographically random 32-byte token encoded as `ai_` plus 43 unpadded base64url characters, and a future Unix expiry in seconds within eight hours and no later than session expiry. Use a shorter TTL to tolerate clock skew. Revoke returns the same envelope with `allowed: false` and no token or expiry. There is no restore, refresh, automatic renewal or lookup on sign-in.

```json
{
  "ok": true,
  "identity": {"account_id":"<authenticated ID>","email":"<account email>","name":"<display name>"},
  "sharing": {
    "scope": "chat",
    "notice_version": "cupcake-ai-sharing-2026-12-18-v1",
    "request_id": "<same UUID>",
    "allowed": true,
    "grant_token": "<opaque token>",
    "expires_at": 0
  }
}
```

The zero above is an invalid placeholder. Issue a real expiry only after explicit opt-in. Store a token digest bound to account, authenticated session, scope, disclosure version, issue time and expiry. Keep an auditable record of decisions and a reviewed retention policy. Honor request-ID idempotency and reject mismatched replays. A decision receipt alone must never authorize a job. Revoke invalidates all grants and pending operations in that session for the selected scope, including camera when voice ends. Invalidate on session termination, account removal, provider changes or version change. Reject ambiguous outcomes, stale grants and wrong-owner requests with a non-success response. Do not log tokens, account bodies or member content.

3. Allow `X-Cupcake-AI-Grant` on the account API's narrow CORS allowlist. The browser adds only the matching token on protected account requests. Validate cookie, context, token digest, feature, notice, current expiry, revocation and linked ownership before any provider action. Repeat the check on the worker, immediately before dispatch, on retry and before live session resume. Persist an internal authorization reference only. End active media and cancel outstanding provider jobs on withdrawal or expiry where possible. Block all other AI-capable paths lacking an explicit server policy, including old clients, native and scheduled jobs.

| Scope | Protected start in the account API | Candidate recipients and inputs |
| --- | --- | --- |
| chat | `data.quick_chat_begin` including plans and searches | OpenRouter and OpenAI for messages, context, recent records and Library excerpts. Exa only for a confirmed search query. |
| voice | `voice/start` and local join or resume | Daily carries audio. Vapi, its configured speech services and xAI process speech, transcript and coach context. |
| camera | `voice/scene` while a verified live voice grant is active | OpenRouter and OpenAI for selected frames. Vapi and xAI for descriptions. Check the live call belongs to the same account and session. |
| meals | `food/photo/analyze`, `data.food_photo_retry`, `data.food_description_estimate`, `data.food_adjustment_preview`, saves with `autoApplyEstimate` or `generateIllustration` | OpenRouter and OpenAI for photos, descriptions, portions, corrections or illustrations. |
| receipts | `data.receipt_read_start`, `data.receipt_read_retry` | OpenRouter and OpenAI for selected receipt photos and visible purchase or payment details. |
| recordings | `recordings/transcribe`, `recordings/transcription-retry`, `data.recording_summary_begin` | OpenRouter and OpenAI for selected audio and transcript. Original file storage is separate. |
| speech | Browser speech recognition on a member gesture after grant | Browser or device speech recognition service for dictation audio. No Cupcake transport header can enforce a browser-operated stream. |

Here `data.` means the action field on `POST /api/account/data`. The client blocks known starts, rechecks queued sends and has no authorization over a provider request initiated elsewhere. A read, upload, thread creation, safety stop or recovery/status endpoint that does extra external processing must be separated or gated before release.

## Remaining launch decisions and evidence

- Verify the exact processor chain, fallback models, speech vendors, regional processing, retention, recording defaults, training use, safeguards and handling of health-derived context. Pin the provider allowlist or disable the affected scope. Review the notice, update the version when terms change, and align the privacy policy and App Store responses with the verified release. No approval for a downstream service is inferred.
- Implement the server and worker controls above. Verify withdrawals in active and suspended clients, concurrent tabs, dropped responses, invalid sessions, queued retries and native call recovery. A local tab can only stop its own media. Keep independently scheduled calls and background AI work disabled until there is an appropriate, separately recorded authorization. Phone check-in consent is independent.
- Verify the signed iPhone build on a real device with the reviewed backend, denied permissions, VoiceOver and large text before external invitations. The legacy owner surface and builds without the opt-in flag are unchanged.

## Local verification

The synthetic browser suite in `tests/account-ai-sharing.test.mjs` uses a local Vite server, fixture identities and a blocked external network. Run `node tests/account-ai-sharing.test.mjs` and `PLAYWRIGHT_BROWSER=webkit node tests/account-ai-sharing.test.mjs`. It covers refusal, offline and malformed receipts, expired permission, stale replies, a 360 px viewport, scope separation, manual save, failed withdrawal, retry, account switch and voice/camera dependency. Simulated decisions exist only in tests.

The consent tests also cover a delayed camera approval after Talk was turned off and back on, and a failed Talk withdrawal. Both passed in Chromium and WebKit. The manual meal tests below passed with synthetic records. They cover unknown calories, optional illustrations, recovery after a lost response, keyboard focus after dismissal and separation between accounts.

```sh
node tests/account-manual-meal.test.mjs
CUPCAKE_TEST_AI_SHARING=1 node tests/account-manual-meal.test.mjs
CUPCAKE_TEST_AI_SHARING=1 PLAYWRIGHT_BROWSER=webkit node tests/account-manual-meal.test.mjs
```

**Design review · 8/10.** The previous flow offered no separate moment to see the recipients before sending. The staged flow adds a clear decline path, a manual option and a central place to withdraw permission. Repeating the original action after approval adds a tap and prevents accidental transmission. Verify focus, readable content and capture prompts on device before treating the flow as ready.
