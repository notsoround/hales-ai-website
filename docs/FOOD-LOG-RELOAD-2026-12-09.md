# Food log reload fix (2026-12-09, release 2026.12.09-3)

**Symptom:** after a meal photo was logged, the Food tab dial showed "Food log unavailable" with dashes. The server was fine (`food_history` answered in about 0.02 s with all meals); the browser's reload request failed or was cancelled, and the reload had cleared the last good data first.

**What changed (front end only; no backend, data, nginx or deploy-pinned file touched):**
- `src/components/cupcake/nutritionApi.ts`
  - `useNutritionData.reload` no longer clears history when a reload starts. It keeps the last good history for the same signed-in account and returns `refreshing` (reload over data already on screen), `stale` (the reload failed, last good data kept) and `historyError` (plain-language reason).
  - `loading` keeps its old meaning: nothing to show yet.
  - `loadNutritionHistoryRetrying` retries once (700 ms later) on a network error or abort. It never retries a server answer, a sign-out, or an account change, and it stops if the screen was superseded.
  - `loadNutritionHistory` now rethrows the original error so its type survives. `isTransientLoadError` and `foodLoadErrorText` hold the classification and wording.
- `src/components/cupcake/NutritionWorkspace.tsx` (`NoirFoodHero`)
  - Failed with nothing to show: the dial says the reason (not the bare "Food log unavailable") and offers Try again. The number stays a dash. A failed load never renders 0.
  - Numbers on screen: a small status line, "Refreshing…" or "Couldn’t refresh · showing your last saved log" with Try again. Existing classes only; no CSS change.
- `tests/food-log-reload.test.mjs` covers the retry rules, the wording, and the dial states (server-rendered, no browser needed).
- `appVersion.ts` bumped to `2026.12.09-3`.

**Not done on purpose:** no nginx access logging for `/api/account/` (Matt has not said yes). The three behind-main backend files on the droplet (`cupcake_food.py`, `cupcake_account_food_photo.py`, `cupcake_account_http.py`) are unrelated to this bug and untouched.
