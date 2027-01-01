# AGENTS

Canonical AI coding guidance for this repository. Keep this file as the source of truth; `CLAUDE.md` points here.

## Scope
- Monorepo with Spring Boot backend (`backend`), CRA frontend (`frontend`), and deployment assets (`deploy`). See `DEPLOY.md` for full deployment instructions.
- API boundary: `/user/**` (auth/public-ish) vs `/api/**` (authenticated) in `backend/src/main/java/com/roomate/app/config/security/SecurityConfig.java`.

## Big-Picture Architecture
- Backend layering is stable: `controller -> service -> repository -> entities`; app entry is `backend/src/main/java/com/roomate/app/StartOneApplication.java`.
- Core room domain is orchestrated in `backend/src/main/java/com/roomate/app/service/implementation/RoomServiceImplt.java` with `RoomEntity` and `RoomMemberEntity`.
- Room rules are enforced server-side (not UI): max 3 rooms/user, max 6 members/room, role-gated membership actions.
- Frontend state is centralized in `frontend/src/App.jsx`; pages are expected to mutate cached app data helpers rather than refetching broadly.
- **The frontend currently runs as a standalone Demo Mode** (see below). `frontend/src/apiClient.js` keeps the axios-style `get/post/put/patch/delete` surface but answers every call from `frontend/src/demo/demoStore.js`; it makes no network requests. `backend/` stays in the repo and in CI, but is offline in production.

## Demo Mode (frontend)
- `frontend/src/demo/demoFixtures.js`: `createInitialDemoState(now)` seeds Maya Patel (`maya@oakstreet.demo`) with Oak Street (`OAK-3F19`, head roommate, 3 members) and Cedar House (`CED-8A22`, roommate), plus a joinable Maple Loft (`MAP-4B71`). Chores, utilities, events and budget entries are dated relative to `now` so pages are never empty.
- `frontend/src/demo/demoStore.js`: localStorage state under `theroommate_demo_state_v1` (in-memory fallback when storage throws, re-seeds on corrupt JSON). `handleDemoRequest` implements every `/user/*` and `/api/*` route the pages call, with the backend's DTO shapes and rules (3 rooms/user, 6 members/room, head roommate cannot leave, equal/custom utility splits, recurring chores). Errors reject axios-style (`err.response.status`, `err.response.data.message`). When a page calls a new endpoint, add a route here or it rejects with 404. The rules are hand-copied from `RoomServiceImplt`/`ChoreServiceImplt`/`UtilityServiceImplt`; the parity table at the top of `demoStore.test.js` maps each route to its backend method, so update it (and its tests) when a backend rule changes.
- Session: `theroommate_demo_session` only (the old live app's `appAuth` does not count). `AuthProvider` calls `initDemoSession()` synchronously before other providers read caches: without a session it clears leftover client caches (`appAuth`, `appUser`, ...); with a session seeded on an earlier day (`seededAt`) it re-seeds. `login()`/`logout()` call `startDemoSession()`/`exitDemoSession()`; launching without a running session from today always starts from a fresh seed.
- `/login`, `/register` and `/verify` all render the Demo Mode gate (`frontend/src/webpages/auth/Login.jsx`) with a single **Launch Interactive Demo** button.
- `frontend/src/component/DemoBanner.jsx` sits under the signed-in navbar. **Reset Demo Data** calls `resetDemo()` from `useAppData()`, which re-seeds the store, clears client caches (`app*`, `budget-*`, `hasSeenOnboarding`) and bumps `demoVersion`, the key on `<main>`, so the current page remounts. **Exit Demo** ends the session and routes to `/`.
- Member matching in the UI uses `member.userId === user.email`, so seeded members set both `userId` and `email` to the email, and chores use the email in `assignedToMemberName`.

## Auth and Request Flow
- `/user/login` (`AuthController`) returns token and sets HttpOnly `jwt` cookie.
- `JwtAuthenticationFilter` validates JWT from `jwt` cookie only (stateless, no bearer fallback).
- **CSRF Status (⚠️ currently disabled)**: `SecurityConfig` has `csrf.disable()` active. The intended approach
  is a double-submit cookie pattern (`CookieCsrfTokenRepository`): token in public `XSRF-TOKEN` cookie,
  sent via `X-CSRF-TOKEN` header on state-changing requests. See `CSRF_PROTECTION.md` for the plan.
  Re-enable before production hardening.
  - Excluded endpoints (when re-enabled): `/user/login`, `/user/register`, `/user/logout`, `/user/status`, `/user/verify`.
- This section describes the backend. In Demo Mode the frontend does not call it: auth state comes from the local demo session, and there is no cookie, JWT or CSRF handling in `apiClient.js`. Restoring the live backend means swapping `apiClient.js` back to an axios instance (`withCredentials: true`, base URL from `REACT_APP_BASE_API_URL`) and restoring the `/user/status` check in `AuthProvider`.
- `frontend/src/component/userProfileRedirection.jsx` still uses Auth0 hooks; treat this as mixed/legacy auth context.

## Developer Workflows
- Backend local: `cd backend && mvn spring-boot:run` (requires one Postgres; no Redis).
- Backend docker stack: `cd backend && docker compose up` (API 8085, Postgres→5433).
- Backend tests: `cd backend && mvn test` (H2 + `test` profile from `backend/src/test/resources/application-test.yml`).
- Frontend local: `cd frontend && npm start` (no backend needed); build: `npm run build`; tests: `npm test -- --watchAll=false`. Install with `npm ci --legacy-peer-deps`.
- Frontend tests use Jest with React 19 `createRoot` + `act` (no Testing Library). `package.json` maps `react-router/dom` for Jest 27, and test files importing the router polyfill `TextEncoder` from `util` before requiring it.
- Deterministic checks (run in CI by `.github/workflows/harness.yml`; the Maven build runs the backend layering test):
  - `npm --prefix frontend run lint`: ESLint, zero warnings allowed. Rules are in `frontend/.eslintrc.js`; ESLint replaces rule options rather than merging them, so spread CRA's entries back in when overriding one.
  - `node scripts/harness-check.mjs [baseRef]`: checks committed lines added since `baseRef` (default `origin/main`) against the boundaries and banned patterns in `harness.json`. It reads `harness.json` from `baseRef`, so a rule change takes effect after it merges. Older violations are only reported when their lines change.
  - `node --test scripts/harness-check.test.mjs scripts/lint-rules.test.mjs`: proves each rule catches a violation. A new `harness.json` rule needs a case here. It also fails if the backend boundaries in `harness.json` and `LayeringArchitectureTest` differ, so change both together.
  - `LayeringArchitectureTest` (in `mvn test`): scans every backend import and inline full class name for `controller -> service -> repository -> entities`. Its `KNOWN_VIOLATIONS`, like the one in `harness-check.test.mjs`, should only shrink.
- Production: only the frontend is deployed (Railway, `frontend/railway.json`, static nginx). `backend/railway.json` remains for when the backend comes back online.

## Project-Specific Conventions
- Service implementation names are intentionally inconsistent (`*Implt`, `*Impl`, `UserServiceImplementation`); match existing naming in touched area.
- Controllers commonly use broad `try/catch` and return `ResponseEntity`; domain errors are often mapped via `UserApiError`.
- Prefer DTO-first contracts in `backend/src/main/java/com/roomate/app/dto`; avoid exposing entities unless an endpoint already does.
- Frontend role checks should use `frontend/src/constants/roles.jsx` constants, not raw role strings.
- Preserve eager vs lazy app-data loading behavior in `frontend/src/App.jsx` when adding UI data fetches.

## Integrations and Operational Notes
- **Security**: CSRF is currently disabled (see Auth section above); rate limiting is in-memory Bucket4j.
- Rate limiting is `RateLimitingFilter`: per client IP (rightmost `X-Forwarded-For` entry past private/loopback/CGNAT/ULA proxy hops, else remote address; buckets in a Caffeine cache capped at 10,000 with 2 min idle expiry), 5 req/min on `/user/login|register|verify`, 100 req/min elsewhere, `/actuator` skipped. Toggle with `app.rate-limit.enabled` (`RATE_LIMIT_ENABLED`); the test profile turns it off.
- Spring Cache (`CacheConfig`) is Caffeine-backed, bounded (1,000 entries per cache), and per instance: `roomChores`/`roomUtilities` (2 min TTL), `userChores`/`userUtilities` (1 min TTL). Cache names must match the `@Cacheable`/`@CacheEvict` names in `ChoreServiceImplt` and `UtilityServiceImplt`.
- Email invite/verification relies on SMTP env vars (`EMAIL_*`) via `RoomInviteMailSender` and `UserServiceImplementation`.
- **Single Postgres**: core and budget tables (`receipt_data`, `receipt_storage`, `user_budgets`) share one database and Spring Boot's auto-configured datasource and transaction manager. If n8n is reattached it must write to this same database; keep schemas in sync manually until Flyway is enabled.
- **n8n** (optional): `N8N_WEBHOOK_URL` and `N8N_WEBHOOK_TOKEN` env vars wire the receipt-parser flow. When unset, `POST /api/budget/upload` returns 400 with a message. Frontend uses `REACT_APP_N8N_WEBHOOK_URL` at build time.
- WebSocket chat is scaffolded but inactive (`backend/src/main/java/com/roomate/app/websocket/WebSocketConfig.java` is commented; `frontend/src/webpages/Message.jsx` is placeholder).
- `DataSeeder` may auto-insert local test user/room data; account for this when debugging duplicate-looking data.
- JPA is `ddl-auto: update` and Flyway is disabled, so schema drift between environments is possible.

## Environment Variables (high-impact)
- Backend required: all five `POSTGRESQL_*` (host/port/database/username/password) or Railway's `PG*` equivalents (`PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`), never a mix (`DatasourceEnvironmentValidator` fails startup on a partial or blank `POSTGRESQL_*` set), and `JWT_KEY` (>=32 chars).
- Backend email (optional, needed for invites): `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_ID`, `EMAIL_PASSWORD`.
- Backend optional: `ACTIVE_PROFILE` (`prod`/`dev`), `PORT` (Railway-injected) then `CONTAINER_PORT` (default `8085`), `RATE_LIMIT_ENABLED` (default `true`), `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_TOKEN`, `CORS_ALLOWED_ORIGINS`.
- Frontend: none in Demo Mode. nginx only substitutes `PORT`.
- Full variable table: see `DEPLOY.md`.

