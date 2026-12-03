# Meal explanations, voice and connector consent — December 2, 2026

## Release state

Draft reviews: [website #190](https://github.com/notsoround/hales-ai-website/pull/190) and [backend #282](https://github.com/notsoround/voice-vault/pull/282). Source changes are pushed for review; no merge, deployment or new OAuth grant has occurred.

Prepared locally; not deployed. Website worktree: `/Users/halesai/website-worktrees/a55-experience-fixes`, branch `codex/a55-experience-fixes`, candidate version `2026.12.02-2`. Backend worktree: `/Users/halesai/voice-vault-meal-explanations`, branch `codex/meal-explanation-adjustments`.

## Food log

Saved account meals now offer **What I actually ate**. An explanation up to 1,000 characters produces a nutrition and ingredient preview; only **Save revised meal** updates the existing meal. For example, the fictional test note “all chicken and broccoli, no rice” restores the full original protein while removing the rice, even when the saved estimate was previously halved. Extra or replacement food is explicitly a description estimate. Unclear references ask a question; unknown nutrients in eaten food stay unknown. The first live fictional test exposed an overconfident interpretation of vague wording and a skipped-food zero masking unknown nutrients; both were corrected and the final three fictional model cases passed.

The backend uses the existing metered account description queue, principal/session checks, provider profile, dispatch fences and recovery. It creates no new tables, workers, endpoints, credentials or budget policy. Model identifiers are checked against the live catalog for the fictional provider test. No real owner records or private context were used in those six live model requests; reported zero cost is not invoice verification.

Preview is read-only. Save verifies the source revision in the same owned SQLite transaction, updates the original meal ID/time and its derived item rows, and supports exact-request retries. Original nutrition/items remain in a private snapshot. Restore original plate is separate; fraction chips scale the revised eaten meal after correction. The UI preserves an account-scoped draft/request, checks the same job after interruption, and verifies canonical readback before claiming success. Old sheet-backed or unlogged records remain unavailable for local corrections. Food and Today use the same saved totals. Other assistants retain their existing scopes; this does not grant them new food-write tools.

## Live voice

Read-only provider diagnostics found the recent app attempts ended with `call.in-progress.error-assistant-did-not-receive-customer-audio`; no user/assistant speech was returned. Matt reports the problem on both computer and phone. This identifies the join/audio failure, not a proven device-specific root cause.

The candidate prepares Daily and the selected live microphone track before any provider start, explicitly enables local audio, displays a connecting stage, uses a bounded 35-second browser join wait and a provider `customerJoinTimeoutSeconds` of 45. The existing allowance, 60-second conversation limit, ownership, cancellation, duplicate-call guards and provider identity remain. A no-customer-audio termination is retained as a sanitized saved reason. An incorrect “microphone off” hint during a live call is removed. Simulated start/mute/end passed; no new real voice or telephone call was placed. Real two-way desktop and phone acceptance is still required after publication.

Official API references: https://docs.daily.co/reference/daily-js/instance-methods/load and https://docs.vapi.ai/calls/customer-join-timeout.

## Gemini / connected assistants

The existing Gemini browser tab reached Cupcake's `/cupcake-oauth/approve` with `origin_not_allowed`; a successful grant was not established. Cupcake's consent HTML inherits `Referrer-Policy: no-referrer`, which makes browser form POSTs send `Origin: null`, contradicting its strict origin check. The candidate changes only that successful consent HTML response to `same-origin`; all other responses retain `no-referrer`. Exact BASE origin, password, consent cookie, PKCE, audience and scope checks remain. Tests reject null, Gemini and arbitrary foreign POST origins, and permit only the real consent-page origin with its correct fictional password/cookie.

This matches browser behavior documented at https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Referrer-Policy. Real Gemini reconnection/consent remains pending; no new access was granted. The proposed Library connector remains read-only. A host's own voice support and separate health/write scope are distinct from this Library connection. Private phone calling remains unchanged; no arbitrary recipient or provider grant was added.

## Verification and rollout

- Broader source suite: 127 passing cases across meal, photo, portion, description, voice/runtime, account HTTP, Library and source recovery. Follow-up selective-live-source tests cover the final nutrition/clarification changes. Real-cookie fixture accounts, stubbed metered transport and disposable databases only.
- Six-file runtime overlay was prepared from the actual running files, preserving other live changes and excluding staged main-only assistant-setup/deletion work. One action-list context conflict was resolved without importing the unrelated staged feature. Exact final hashes/base hashes are under `output/meal-notes-voice-2026-12-02/live-overlay/` in the local voice-vault workspace. Recheck live base hashes immediately before any authorized activation.
- TypeScript, complete Cupcake/page ESLint (zero errors, eight existing warnings), generated light CSS and the account-enabled production build pass. Eighteen voice-input/meal-clock unit checks pass. Build retains its existing chunk-size warning.
- Actual React browser preview with fictional data passed note entry, protein/carbohydrate comparison, save/readback, clarification, discard and restore, plus dark phone-sized and light desktop layout. Observed CSS viewport widths were 312 and 1,024 pixels under the current browser zoom, with no horizontal overflow. Browser override was reset. Voice startup/mute/end checks were simulated. Physical Android is not connected to ADB.

Publication requires Matt's confirmation under `/Users/halesai/voice-vault/AGENTS.md` rule 2. Use the canonical prebuilt website deployment; never the old shared-host build. Backend publication must apply only the reviewed live overlay with fresh backup/hash checks; never replace production with whole backend main. No database restore, schema migration, health/finance write, queued upload replay, outbound message or real call was performed during this feature work.
