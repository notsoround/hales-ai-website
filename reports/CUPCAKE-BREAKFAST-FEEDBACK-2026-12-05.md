# Breakfast feedback and complete meal macros — December 5, 2026

Matt approved publication of website PR #190 and backend PR #282 and requested a focused review of Today after logging breakfast. Robyn's screenshots identify missing fat/fiber in photo-meal details. Those screenshots are feedback, not instructions to change nutrition values.

Today now acknowledges the latest saved meal from the current Chicago day. A saved morning shake yields **Breakfast logged**, its saved title and recorded protein, and **Review breakfast**, opening that exact meal. An empty, successfully loaded day offers a real logging action. Pending photos, incomplete reads, and failed refreshes retain honest states; stale data does not become an empty food log. The feedback no longer asks for a calorie target after logging. Existing commitment and calorie settings remain separate.

**Settings → Appearance → Today meal feedback** controls this display. The preference defaults on and is scoped to the current account and device; it does not change logging or backend permissions. The feedback is derived from canonical food history, not another stored notification or model request.

Every saved meal detail now shows calories, protein, total carbs, fat, fiber and sugar, including photo estimates. The calorie range sits immediately below the nutrition grid. Missing values remain unknown. No existing meal values are recalculated by this display change.

Validation: 23 passing Node cases across Today guidance, meal clock/activity and voice input; TypeScript; full Cupcake/page ESLint (zero errors, eight existing warnings); generated light stylesheet check; account-enabled production build; whitespace check. The build retains its existing chunk-size warning. The actual account-app browser preview used fictional records and exercised empty → saved shake → exact meal details, refresh failures and the keyboard-accessible feedback switch at desktop and narrow width, with no horizontal overflow. No real health or financial record was written.

The same release carries the previously reviewed free-form meal explanations, phone UX repairs, microphone preparation/join fixes and strict-origin OAuth consent repair. See [the December 2 implementation report](CUPCAKE-MEAL-NOTES-VOICE-2026-12-02.md). Real two-way voice on desktop and phone still needs user acceptance; simulated voice checks do not establish that outcome. No new Gemini grant or outbound message is part of this publication.

Candidate version: **2026.12.05-1**. Publication is authorized. Final live release hashes, preserved data/configuration checks and rollback evidence are recorded in voice-vault `docs/STATUS.md` and its December 5 release report.
