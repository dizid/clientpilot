# ClientPilot data access review (T-1171, 2027-01-01, read-only)

## Result in short
No way found to read or change another user's data without knowing a secret random ID, and no way to give yourself a paid plan. One low-severity cross-user read and a few missing size limits are listed below.

## Rules and index files
- The repo had no `firestore.rules`, `storage.rules`, root `firebase.json` or `firestore.indexes.json`. The only Firebase config was `e2e/firebase.json` (auth emulator).
- Live checks: the Firestore API is not enabled on `clientpilot-dizid`; both default Storage bucket names and the default Realtime Database URL answer 404. So Firebase holds sign-in accounts only.
- The app code has no Firestore or Storage calls (`src/lib/firebase.ts` uses Auth only). No composite Firestore indexes are needed.
- This PR adds deny-all rules as a safety net. Not deployed.

## Data paths (browser → function → what protects it)
All functions below verify the Firebase ID token (`lib/auth.mts`) and use parameterized SQL. Postgres row level security is off, so these filters are the only protection.

| Function | Access | Guard |
|---|---|---|
| get-user, get-profile, get-stats, get-generations, get-targets | read | own `user_id` |
| get-pieces | read | `p.user_id`; joined target is not filtered (finding 1) |
| get-piece-status, get-generation-status | read | `id` + `user_id` |
| save-profile | upsert | own `user_id`, fixed columns |
| save-target | insert | own `user_id` |
| update-piece, delete-piece | write | `id` + `user_id` |
| generate, regenerate-piece | insert / update | own `user_id`; `target_id` not checked (finding 1) |
| import-profile, import-target | no writes (rate limit row only) | login + hourly limit |
| create-checkout | `users.stripe_customer_id` | login, two allowed prices |
| *-background | write | shared internal secret |
| stripe-webhook | `users.plan` | Stripe signature, customer match |

## Role / plan escalation: none found
`users.plan` is written only by `stripe-webhook.mts` and by `create-checkout.mts` (after Stripe confirms a live Pro subscription). No request body field reaches it. The free-tier counter is raised in one atomic statement.

## Findings (paths are under `netlify/functions/`)

1. **Low: another user's target can be read if its ID is known.** `generate.mts:36-37,77-80` stores any well-formed `target_id` without checking the owner. `get-pieces.mts:24,34` then returns that target's name, niche and platform, and `regenerate-piece-background.mts:87-89` puts the whole target, including pain point, into the AI prompt. IDs are random UUIDs and no endpoint shows another user's IDs, so this is hard to exploit. Fix: in `generate.mts` return 404 unless `SELECT 1 FROM targets WHERE id = $1 AND user_id = $2` finds a row; add `AND t.user_id = p.user_id` (get-pieces) and `AND t.user_id = g.user_id` (regenerate).
2. **Medium (cost, not data): paid plans have only hourly AI limits.** `lib/rate-limit.mts:13-17`: 30 generations and 60 rewrites per hour, no daily or monthly cap, also for the one-time Lifetime plan. One account running all day could cost tens of dollars per day in AI (rough estimate, not measured). Fix: add a daily cap.
3. **Low: targets are unlimited.** `save-target.mts:37` has field limits but no row cap or rate limit, and `get-targets.mts:14` returns all rows. A signed-in user can grow the database without end. Fix: cap targets per user.
4. **Low: lists have no paging.** get-pieces and get-generations return everything; growth is bounded only by finding 2.
5. **Low: a timed-out generation can refund twice.** `get-generation-status.mts:78-83` updates without a status condition, so parallel polls each lower the free counter (it never goes below 0).
6. **Info: rate limits can be overshot by parallel requests** (`lib/rate-limit.mts:25-29`, count then insert).
7. **Info: the database schema is not in the repo**, only in Neon and described in `CLAUDE.md`.

## Postgres indexes
Existing indexes cover the `user_id` filters. Three optional ones are in `docs/db/T-1171-indexes.sql` (not applied).

## Not done
No `firebase deploy`, no database writes, no application code changes, no penetration testing. Sign-in provider settings were out of scope.
