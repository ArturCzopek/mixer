---
name: verify
description: Check a mixer change by running the app and trying to break it. Use before saying a change works and before a push to main (which deploys to Production); not for docs-only changes.
---

1. `npm run format:check && npm run lint && npm run typecheck && npm test && npm run build`.
2. Screens: `npm run dev`, then `node scripts/verify-demo.mjs`. It opens `/demo` in every mix state on a phone and a desktop, without any keys, fails on a browser error or a page wider than the screen, and saves screenshots. Look at them yourself.
3. Database: migrations run on PGlite in `npm test`. PGlite does not catch an ambiguous PostgREST embed: name the foreign key for every embed of `mixes` and `mix_participants`.
4. Server actions and webhooks: test the refusal too (guest, member of another group, former member, a repeated webhook).
5. Try to break it: 9 or 11 players, two admins clicking at once, a tie in the vote, a missing FACEIT profile, a long nick.

Without Supabase keys the signed-in pages cannot be checked. Say so instead of assuming they work. Never point a local run at the Production database to verify a change.

Report the commands you ran, what they showed and what you did not check.
