# Threat model

What mixer protects, from whom, and what is deliberately not defended. Read it before judging a security risk or adding an endpoint. This repository is public: keep principles here, never keys, live settings or an unfixed hole. Reasons for single choices: D45 and D46 in [08-decisions.md](08-decisions.md).

## What matters, in order

1. **Nobody acts as someone else.** A session, a vote or an admin action belongs to the Steam account that signed in.
2. **Results stay true.** Official statistics are not replaced by a demo; a wrong import can be undone.
3. **Groups stay apart.** One group cannot read another's private fields, block it or change it.
4. **The free tiers last.** A user cannot burn the quota of the database or of an outside API.

## Who is trusted

| Who | May |
| --- | --- |
| Site admin (`ADMIN_STEAM_IDS`) | everything |
| Group admin | their own group |
| Member | their own votes, sign-up and membership |
| Signed-in guest, visitor | public pages only |
| FACEIT webhook, Vercel cron | their one route, with a secret |

The browser is never trusted. Every write goes through server code that checks the session and the role again; the publishable database key only reads what realtime needs.

## What we defend against

- A copied session cookie, a forged Steam answer, a redirect to a foreign site.
- An id of another group's mix, map or player put into a request.
- A repeated or forged webhook.
- Statistics made up in the browser: demo events come from the user and must stay reversible.
- Foreign scripts: the CSP in `lib/csp.ts`.

## What we accept

- Nicks, votes, line-ups and mix results are not secret inside the group.
- The app is for friends: a member who annoys others is removed, not blocked by technology.
- An outage of Steam, FACEIT, Leetify or Discord may switch a feature off, but must not lose data.

## When to stop and ask Artur

Sign-in and roles, database policies and grants, a new outside service, personal data beyond the Steam profile, any use of Leetify data beyond display.
