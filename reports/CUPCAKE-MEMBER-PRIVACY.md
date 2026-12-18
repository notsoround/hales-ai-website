# Cupcake privacy controls for members

December 18, 2026. Account app 2026.12.18-1. Hales Global Cooperation LLC confirmed the public contact, adult pilot scope, no sale, advertising or tracking, manual queue monitoring, removal from active systems within 30 calendar days and email confirmation. See the [policy](../public/cupcake-privacy.html) and [deletion instructions](../public/cupcake-delete-account.html) for backup, legal and processor exceptions.

## Release boundary

The prebuilt account release turns on VITE_CUPCAKE_MEMBER_PRIVACY with account sessions. The signed iPhone container loads the same account entry. Read both notices in a sandboxed sheet without leaving sign-in, losing an invitation or sending a referrer. Keep the separate experimental receipt and automatic closure switches off. The private legacy owner entry is unchanged.

The control for each AI feature lives in this document and starts off. It expires on reload, sign-out, account change or after four hours. Opting in requires repeating the original action. The client rechecks the account and decision immediately before transport, including after queue waits. A withdrawal prevents new requests here. Previously submitted jobs may finish. This does not retroactively update old tabs, provide server-wide consent records, control other API clients or authorize calls to a telephone. Live camera is unavailable in the iPhone container because the signed camera description only covers meal and receipt photos. Quick Tip stays unavailable without a verified upstream.

## Deletion operations

Activate authenticated POST privacy/delete/manual/status and privacy/delete/manual/request in the account service before publishing the client. The status action requires a current account context. A submission additionally requires the current password and typed confirmation. Users can review or retry status after an interrupted send. The receipt is private and reveals no other account. A receipt does not certify erasure. Never treat closing access alone as fulfillment. Monitor the private queue, verify delivery details, process deletion and address retention, processors and safe restore before confirming to the member. Preserve the queue across a rollback.

## Verification

Run the following with PLAYWRIGHT_BROWSER set separately to chromium and webkit. The browser fixtures are synthetic. They send no external messages, incur no AI usage and remove no member data.

    VITE_CUPCAKE_MEMBER_PRIVACY=true node tests/account-invitations.test.mjs
    node tests/account-manual-deletion.test.mjs
    CUPCAKE_TEST_MEMBER_PRIVACY=1 node tests/account-ai-sharing.test.mjs

Check both public addresses without cookies, the signed-out privacy sheet, authenticated empty deletion state, client version and CORS after deployment. Do not submit a real deletion on the reviewer account.

Design review 7.9/10. The old screen only closed access. Members can now request removal and recover the receipt after an interrupted response. Confirming the password and repeating an action after a new permission add friction but protect against accidental deletion or sending a private draft. Verify VoiceOver and camera and microphone prompts on an installed iPhone.
