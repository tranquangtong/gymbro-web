# Collab config — GymBro Web

## Stack
- Vanilla JS ES modules (no npm deps, no build step); static PWA (`index.html`, `sw.js`) on GitHub Pages
  + a Cloudflare Workers Static Assets copy (`web/wrangler.jsonc`)
- Auth: Firebase Authentication (Google) only, `firestore.rules` deny-all; data: Cloudflare Worker + D1
  (`worker/`, `src/config/backend-config.js`, `docs/cloudflare.md`)
- UI text and commit messages are in Vietnamese

## Commands
- Install: none · Dev: `npm run dev` → http://127.0.0.1:4173
- Test: `npm test` (node --test tests/*.test.mjs) · Syntax: `npm run check`

## Roles
- lead: whoever the user is chatting with
- codex: logic in src/core/ + src/data/ + worker/, tests, Playwright `--chromium` checks, reviewing every diff before merge
- agy: UI (src/ui/, src/app.js render code, assets/style.css, index.html), Vietnamese copy, docs/README, codebase research

## Permissions
- codex: may edit (Agents Collab worktree) · agy: may edit (Agents Collab worktree; file edits only, lead runs check + test)
- Never touch: `.migration/`, `worker/.dev.vars`, personal history/JSON exports, secrets/tokens/service-account keys
- Do not edit existing `worker/migrations/*.sql`; add a new numbered file instead
- Pushing to main deploys (deploy-web.yml: web on main/next; deploy-worker.yml: worker/ + src/core/): only the lead pushes
- `scripts/photo-cleanup.mjs` deletes old Firestore photos (manual workflow, dry-run default): changes need codex review + a dry-run test

## Project rules
- Done = `npm run check` and `npm test` both pass
- New behaviour needs a test in `tests/*.test.mjs` (parser changes → quick.test.mjs)
- User-facing change: bump version in package.json + CACHE_VERSION in sw.js (semver) and mention it in the commit (e.g. "v2.40.0")
- Keep the app dependency-free; Firebase SDK stays loaded from the official CDN
- Only allowlisted fields are written/exported/imported; keep schema changes in sync across `SCHEMAS`
  (src/core/core.js), `cleanRecord` (src/core/migration.js), `cleanFood` (src/core/quick.js), `cleanForKind` (worker/src/store.js)
- Unknown kcal/macro = empty, not 0
- Lead may commit and push straight to `main` (user-approved 2026-11-30; push = deploy), after check + test pass;
  branch + PR stays optional for big/risky changes
- Layout: see README "Cấu trúc thư mục"; `src/core/` must not import from data/ or ui/ (Worker bundles it)

## Collaboration
- Lead plans, routes, checks results; steps in only when really needed (both teammates blocked
  or fix-up rounds used up) and says why.
- Blocked teammate: give the cause + a workaround and try it; `NEEDS USER:` for steps only the user can do
  (Firebase/Cloudflare console, secrets, deploys); `SUGGEST codex|agy:` when the other teammate has a better tool.
- **Testing scope** — Teammates test only the parts related to their changed files in the same turn. Skip unrelated
  tests and full-suite runs. Before merging, the lead only smoke-tests syntax and touched tests.
- **Watching progress** — use Collab Live in Agents Collab.
- agy edits UI → codex (or lead) runs `npm run check` + the touched tests before merge.
- A change touching both UI and logic: codex does src/core|data|worker first, then agy wires UI.

## Handoffs
- Location: next to the work, or repo root (`HANDOFF - <topic>.md`). Keep handoffs under 80 lines and record the scope, results, checks, and follow-up work.
- Checkpoint before: push to main/next (deploys), new D1 migration / `firestore.rules` deploy, prod data import,
  backend switch in `backend-config.js`, `scripts/photo-cleanup.mjs` changes, repo visibility/hosting change.
- Promoted rules (DON'T seen twice) go to Project rules with a 1-line why.

<!-- Không xoá dòng này và dòng bên dưới -->
<!-- GROQ API ACCOUNT: tongtq.9a3@gmail.com -->

<!-- antigem-collab:start -->
## Agents Collab settings

- Git worktrees: enabled
- Relevant tests: required
- Cross-review: disabled
- Routing: custom
  - Code / Backend / Scripts: CODEX (balanced)
  - UI / Webview / Docs: CLAUDE (balanced)
  - Tests & Build: CLAUDE (lean)
  - Diff / Bug Review: CODEX (lean)
  - Research / Bulk Read: AGY (fast)
  - Document / Config / File Search: OPENCODE (fast)
  - Hard Bug / Refactor: AGY (top)

### Role models

- AGY: fast = "MODEL_PLACEHOLDER_M527", lean = "MODEL_PLACEHOLDER_M526", balanced = "MODEL_PLACEHOLDER_M534", top = "MODEL_PLACEHOLDER_M533", deep = "MODEL_PLACEHOLDER_M437"
- CLAUDE: fast = "haiku" ("low"), lean = "haiku" ("low"), balanced = "sonnet" ("medium"), top = "opus" ("medium"), deep = "opus" ("high")
- CODEX: fast = "gpt-6.1-terra" ("low"), lean = "gpt-6.1-terra" ("medium"), balanced = "gpt-6.2-sol" ("medium"), top = "gpt-6.2-sol" ("medium"), deep = "gpt-6.2-sol" ("high")
- OPENCODE: fast = "opencode/deepseek-v4.1-flash-free" ("low"), lean = "opencode/deepseek-v4.1-flash-free" ("low"), balanced = "opencode/deepseek-v4.1-flash-free", top = "opencode/deepseek-v4.1-flash-free", deep = "opencode/deepseek-v4.1-flash-free"
<!-- antigem-collab:end -->
