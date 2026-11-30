# Collab config — GymBro Web

## Stack
- Vanilla JS ES modules (no npm deps, no build step), static PWA on GitHub Pages (`index.html`, `sw.js`)
- Auth: Firebase Authentication (Google). Data: Firestore (`firestore.rules`) → migrating to
  Cloudflare Worker + D1 (`worker/`, switch in `src/config/backend-config.js`, see `docs/cloudflare.md`)
- UI text and commit messages are in Vietnamese

## Commands
- Install: none (no dependencies)
- Test: `npm test` (node --test tests/*.test.mjs)
- Syntax check: `npm run check` (globs src/**, sw.js, scripts/, worker/src/)
- Run/dev: `npm run dev` → http://127.0.0.1:4173

## Roles (overrides global routing)
- lead: whoever the user is chatting with
- codex: logic in src/core/ + src/data/ + worker/, tests, reviewing every diff before merge
- agy: UI (src/ui/, src/app.js render code, assets/style.css, index.html), Vietnamese copy, docs/README, codebase research

## Permissions
- codex: may edit (worktree, -w)
- agy: may edit (worktree, -w; file edits only, lead runs check + test)
- Never touch: `.migration/`, personal history/JSON exports, secrets/tokens/service-account keys
- Do not edit existing `worker/migrations/*.sql`; add a new numbered file instead
- Pushing to main deploys the Worker (.github/workflows/deploy-worker.yml): only the lead pushes
- `scripts/photo-cleanup.mjs` runs hourly in CI and deletes photos: changes need codex review + a dry-run test

## Project rules
- Done = `npm run check` and `npm test` both pass
- New behaviour needs a test in `tests/*.test.mjs` (parser changes → quick.test.mjs)
- User-facing change: bump `version` in package.json (semver) and mention it in the commit (e.g. "v2.18.0")
- Keep the app dependency-free; Firebase SDK stays loaded from the official CDN
- Only allowlisted fields are written/exported/imported; keep schema changes in sync across
  `SCHEMAS` (src/core/core.js), `cleanRecord` (src/core/migration.js), `cleanFood` (src/core/quick.js),
  firestore.rules and `cleanForKind` (worker/src/store.js)
- Unknown kcal/macro = empty, not 0
- Lead commits on a branch and opens a PR (history uses squash-merged PRs)
- Layout: see README "Cấu trúc thư mục"; `src/core/` must not import from data/ or ui/ (Worker bundles it)

## Collaboration
- Lead plans, routes, checks results; steps in only when really needed (both teammates blocked,
  fix-up rounds used up, or tiny task) and says why.
- Blocked teammate: give the cause + a workaround and try it; `NEEDS USER:` for steps only the
  user can do (Firebase/Cloudflare console, secrets, deploys); `SUGGEST codex|agy:` when the other
  teammate has a better tool.
- agy edits UI → codex (or lead) runs `npm run check && npm test` before merge.
- A change touching both UI and logic: codex does src/core|data|worker first, then agy wires UI.
- **Testing scope** — Teammates test only the parts related to their changed files in the same turn. Skip unrelated tests and full-suite runs. Before merging, the lead only smoke-tests syntax and touched tests. This saves time and tokens.
- **Watching progress** — `<project root>/live.md` is the live newest-first log (`~/.ai-bridge/bin/ai-bridge ps` for one line). Git excludes it, and only `collab-clean` clears it; no watchers/subagents/terminals.

## Handoffs
- Location: next to the work, or repo root (`HANDOFF - <topic>.md`)
- Follow COLLAB-GLOBAL.md Handoff protocol (6 sections, marker on line 1, <= 80 lines).
- Checkpoint before: push to main (deploys Worker), new D1 migration / `firestore.rules` deploy,
  data migration or import into prod, changes to `scripts/photo-cleanup.mjs` (deletes photos)
- Promoted rules (DON'T seen twice) go to Project rules with a 1-line why.
