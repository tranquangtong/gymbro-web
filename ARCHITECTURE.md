<!-- architecture: 085eb5a363850f5f292429a275aa2b756ab54540 -->
# GymBro Web Architecture

GymBro is a zero-build static ES-module PWA for daily nutrition, workout, and body-progress logging, backed by a Cloudflare Worker API + D1 database and Firebase Authentication.

## 1. Big picture

```text
  Browser (index.html + src/app.js + sw.js)
    ├── Local / offline cache: localStorage (preferences, snapshot, local repo)
    ├── Sign-in: Firebase Auth SDK (Google sign-in → Firebase ID token)
    └── Data & AI: src/data/backend.js ──► src/data/cloudflare.js (default)
                                       └── src/data/firebase.js (legacy Firestore)
                                                │
                                                ▼ HTTPS + Bearer <Firebase ID token>
  Cloudflare Worker API (worker/src/index.js)
    ├── worker/src/auth.js  ──► verifies Firebase ID token via Google JWKS
    ├── worker/src/store.js ──► Cloudflare D1 ("gymbro" DB, worker/migrations/)
    ├── /v1/ai/*            ──► Groq Chat Completions API (admin-only)
    └── Cron (03:17 UTC)    ──► purges expired meal photos (>7d) & soft-deleted rows (>60d)
```

Both the browser app (`src/app.js`) and the Worker (`worker/src/index.js`, `worker/src/store.js`) share pure domain logic and validation modules from `src/core/`.

## 2. Where to start reading

| If you want to see… | Start at |
|---|---|
| HTML shell, preloads, dialogs, and layout containers | `index.html` |
| App entry point, routing, state, and screen rendering | `src/app.js` |
| Shared data schemas, validation, and `LocalRepository` | `src/core/core.js` |
| Backend switch (Cloudflare vs. Firestore) | `src/config/backend-config.js`, `src/data/backend.js` |
| Cloudflare API client (`CloudflareRepository`) | `src/data/cloudflare.js` |
| Firebase Auth setup and legacy Firestore repository | `src/data/firebase.js`, `src/config/firebase-config.js` |
| Sync lifecycle, local-to-cloud transfer, and live polling | `src/data/sync.js`, `src/data/snapshot.js` |
| Access control, session expiry, and macro/energy targets | `src/data/access.js` |
| Dashboard charts, macro dials, and workout insights | `src/ui/dashboard.js` |
| Quick-add meal/workout modal and AI estimate UI | `src/ui/quick-ui.js`, `src/core/quick.js` |
| Exercise picker by muscle group (shared grouping with Giáo Án HLV) | `src/ui/exercise-library.js`, `muscleGroupOf` in `src/ui/coach-days.js` |
| Trainer/client views, admin user list, and coach notes | `src/ui/roles-ui.js`, `src/ui/notes-fab.js`, `src/ui/coach-plan.js` |
| Onboarding flow and role selection | `src/ui/onboarding.js` |
| PWA offline caching and update checks | `sw.js`, `src/ui/update-check.js` |
| Worker HTTP routes, CORS, Groq proxy, and daily cron | `worker/src/index.js` |
| Firebase ID token verification on the Worker | `worker/src/auth.js` |
| D1 queries, role/assignment checks, and record persistence | `worker/src/store.js` |
| D1 database schema evolution | `worker/migrations/0001_init.sql` through `0007_coach_plan_day_type.sql` |

## 3. Repository layout

| Path | What it is |
|---|---|
| `index.html` | Single-page app shell; loads `assets/style.css` and `src/app.js` directly as native ES modules. |
| `sw.js` | Service Worker; precaches app shell/modules (`CACHE_VERSION`), uses network-first for navigation and stale-while-revalidate for `src/` and `assets/`. |
| `manifest.webmanifest`, `_headers` | PWA manifest and static HTTP response headers (e.g. `Cache-Control: no-cache` for `sw.js`). |
| `assets/` | Global stylesheet (`assets/style.css`) and PWA icons (`assets/icons/`). |
| `src/app.js` | Main UI controller, hash router (`#dashboard`, `#eat`, `#gym`, `#history`, `#archive`, `#settings`, `#coach-plan`, `#admin`), and event wiring. |
| `src/config/` | Runtime backend selection (`backend-config.js`) and Firebase project config (`firebase-config.js`). |
| `src/core/` | Environment-agnostic domain logic shared by browser and Worker: schemas/validation (`core.js`), migration/cleaning (`migration.js`), meal/photo helpers (`media.js`, `photo-retention.js`), quick-entry parsing (`quick.js`), reconciliation (`reconcile.js`), walking (`walking.js`), and workout kcal estimation (`workout-kcal.js`). |
| `src/data/` | Storage, auth, and sync layer: `backend.js`, `cloudflare.js`, `firebase.js`, `sync.js`, `access.js`, `accounts.js`, `snapshot.js`, `local-extras.js`, `migrate-cloudflare.js`, `resume-retry.js`, `idle.js`, `timeout.js`, `errors.js`. |
| `src/ui/` | View renderers and browser helpers: `dashboard.js`, `calendar.js`, `quick-ui.js`, `roles-ui.js`, `notes-fab.js`, `coach-plan.js`, `coach-days.js`, `onboarding.js`, `account-menu.js`, `exercise-library.js`, `firebase-ui.js`, `update-check.js`, `dialog-viewport.js`, `inapp.js`, `boot-timing.js`, `lazy.js`. |
| `worker/src/` | Cloudflare Worker API (`index.js`), Firebase JWT verifier (`auth.js`), and D1 data access layer (`store.js`). |
| `worker/migrations/` | Sequential SQL migrations for the `gymbro` D1 database. |
| `worker/wrangler.toml` | Worker config, env vars (`FIREBASE_PROJECT_ID`, `GROQ_MODEL`, `ADMIN_EMAIL`, `ALLOWED_ORIGINS`), D1 binding (`DB`), and daily cron (`17 3 * * *`). |
| `web/wrangler.jsonc` | Cloudflare Workers Static Assets config serving `../dist` for the frontend. |
| `scripts/photo-cleanup.mjs` | Manual Node script to delete expired meal photos (>7 days) from legacy Firestore. |
| `firestore.rules`, `firebase.json` | Security rules and config for the legacy Firestore backend. |
| `tests/` | Node built-in test runner suites (`*.test.mjs`) covering core logic, sync, UI renderers, SW, Firestore rules, and Worker API (`worker-env.mjs`). |
| `.github/workflows/` | CI/CD for frontend (`deploy-web.yml`), Worker + D1 migrations (`deploy-worker.yml`), and manual Firestore photo cleanup (`cleanup-meal-photos.yml`). |
| `docs/` | Operational guides (`setup.md`, `cloudflare.md`, `photo-retention.md`). |

## 4. Processes and ports

- **Local web server**: `npm run dev` serves the repo root on `http://127.0.0.1:4173` via `python3 -m http.server 4173 --bind 127.0.0.1` (`package.json`).
- **Frontend hosting**: Deployed as Cloudflare Workers Static Assets (`web/wrangler.jsonc`) to `gymbro-web` (from `main`) and `gymbro-web-next` (from `next`) via `.github/workflows/deploy-web.yml`. GitHub Pages also serves the app from the repo root at `https://tranquangtong.github.io/gymbro-web/` until the switch-over steps in `docs/cloudflare.md` are done.
- **API Worker**: Deployed to `https://gymbro-api.tongquangtran.workers.dev` (`worker/wrangler.toml`) via `.github/workflows/deploy-worker.yml`.
- **Scheduled job**: Worker cron `17 3 * * *` (03:17 UTC daily) runs `scheduled()` in `worker/src/index.js` to purge expired meal photos and records soft-deleted more than 60 days ago.

## 5. Data and storage

- **Browser `localStorage`**: Stores user preferences (`gymbro.v1.preferences` in `src/app.js`), cached account snapshots (`src/data/snapshot.js`), remembered accounts (`src/data/accounts.js`), and offline/local-mode records (`LocalRepository` in `src/core/core.js`).
- **Browser Cache Storage**: `sw.js` caches static shell assets under `gymbro-shell:<scope>:<CACHE_VERSION>` and bypasses all `gymbro-api*.workers.dev` requests.
- **Cloudflare D1 (`gymbro`)**: Primary cloud database bound as `env.DB` in `worker/wrangler.toml`. Stores dated records (`WebMeals`, `WebWorkouts`, `WebProfile`, `Archive`, `CoachNotes`), libraries (`FoodLibrary`, `ExerciseLibrary`), meal photos, users/roles, trainer-client assignments, and coach plan sessions (`worker/src/store.js`).

## 6. External services

- **Firebase Authentication**: Google sign-in in the browser (`src/data/firebase.js`, SDK v13.1.0 from `gstatic.com`). The Worker verifies Firebase ID tokens against Google's JWKS endpoint (`worker/src/auth.js`).
- **Cloudflare Workers & D1**: Hosts both static frontend assets and the `/v1/*` JSON API.
- **Groq API**: `https://api.groq.com/openai/v1/chat/completions` (`worker/src/index.js`), proxied behind admin-only `/v1/ai/meal-estimate` and `/v1/ai/exercise-estimate` endpoints using `env.GROQ_API_KEY` and `env.GROQ_MODEL`.
- **Google Fonts**: `Barlow Condensed` and `Be Vietnam Pro` loaded in `index.html`.
- **Firestore (legacy)**: Still supported when `BACKEND.kind` is `'firebase'` (`src/data/firebase.js`) and cleaned manually via `scripts/photo-cleanup.mjs`.

## 7. Build and test commands

There is no bundler or compile step; `.github/workflows/deploy-web.yml` builds `dist/` by copying `index.html`, `sw.js`, `manifest.webmanifest`, `_headers`, `assets/`, and `src/`.

```sh
npm run dev     # Serve static app locally at http://127.0.0.1:4173
npm run check   # Syntax-check all JS/MJS files in src/, sw.js, scripts/, worker/src/
npm test        # Run all Node tests in tests/*.test.mjs
```
