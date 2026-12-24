# mixer: project notes for Claude

CS2 10-man mix organizer for a ~15-person friend group; multi-group data model (groups, group admins, D18). Owner talks in Polish; **code and docs are in English**; the UI is English by default with a Polish toggle (every UI string in `lib/i18n/dict.ts`, D34).

**Work plan: `docs/07-roadmap.md`.** Owner actions and the next-session starting point: `TODO.md` (keep it updated). Pick the next unblocked task by ID, meet its "Done when", tick it off in the roadmap in the same change.
Read `docs/` before making design changes. The decision log (`docs/08-decisions.md`) explains the constraints.

## Hard constraints

- Free tiers only (Vercel Hobby + Supabase free). Keep the daily keep-alive cron.
- **Leetify API data must never be stored or used in balancing**; original metrics retain their names and scales, with "Data Provided by Leetify" attribution. D42 permits a separately labelled, display-only mean of the visible rating window at the owner's explicit request.
- Balancing uses FACEIT data (ELO + 30-day form rating, not K/D) + our own mix stats (`docs/04-team-balancing.md`).
- One database (Supabase Postgres); document-style data goes in `jsonb` (`match_payloads`), no second DB.
- Demos are never uploaded to our server: parse in the browser, send stats JSON only.
- Mixes are played on a private FACEIT Club queue (D17): no map veto in the app; stats come from the FACEIT API; demos are an optional manual extra.
- All DB writes go through server code with the service role; browsers only read realtime tables.

## Commands
`npm run dev` · `npm test` · `npm run lint` · `npm run typecheck` · `npm run format:check` · `npm run build`. Run all before pushing (CI runs the same).

## Conventions
- Next.js 16 App Router: check `node_modules/next/dist/docs/` before using APIs you're unsure of (see @AGENTS.md).
- Look: 2003 Steam / CS 1.6 **olive VGUI** (roadmap UI-0). Rules in `DESIGN.md`, product context in `PRODUCT.md`; build screens from `components/vgui/` (bevel, well, tabs, SkillBar); the showcase at `/demo` shows every mix state.
- UI: Tailwind v4 + the VGUI primitives in `components/vgui/`, `cn()` from `@/lib/utils`. No shadcn/ui (dropped 2026-09-26, unused).
- Push finished, green work straight to `main` (no PRs needed). Vercel deploys `main` to Production and new migrations run there, so run the `verify` skill first.

- `lib/balance` and `lib/demo` are pure TS with unit tests; keep them free of I/O.
- SteamID64 is always a `string`.
- Our rating is called **Mixer Rating**, never "HLTV rating".

## Finish the work, ask rarely

Artur describes the goal; you carry the work to the end and report the result. Do not stop for approval of a plan, a file list or a test choice. For larger work say in a few Polish sentences what exists, what changes and why, then go on.

Stop and ask first only for: the balancing algorithm, the data model, security ([docs/SECURITY.md](docs/SECURITY.md)), a new outside service or cost, and product decisions. When you must ask, bring the options and your recommendation, and finish meanwhile everything that does not depend on the answer.

## Working with Codex

Codex leads the project. Claude is an equal partner and may work independently when Artur asks. Whoever works with Artur in a session plans, implements, verifies, and pushes; the other may review on request. Follow [AGENTS.md](AGENTS.md) for shared rules.
