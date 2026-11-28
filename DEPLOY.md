# Deployment Guide

Covers every way to run TheRoommate — local bare-metal, local Docker stack, and production on Railway.

---

## Architecture overview

```
Browser
   │  HTTPS
   ▼
frontend (React SPA + nginx)  ── proxies /api and /user ──►  backend (Spring Boot, $PORT)
                                                               ├── PostgreSQL (one DB: core + budget tables)
                                                               ├── In-memory rate limiting (Bucket4j) + caching (Spring Cache)
                                                               ├── SMTP (optional) ──► email invites / verification
                                                               └── n8n webhook (optional) ──► receipt parsing
```

Rate-limit buckets and cache entries live in each backend instance's memory. No Redis is needed.

**Railway services in production**

| Service | Image | Notes |
|---------|-------|-------|
| `backend` | `backend/Dockerfile` | Spring Boot fat-JAR, Java 21 |
| `frontend` | `frontend/Dockerfile` | React CRA build served by nginx |
| `postgres` | Railway managed PostgreSQL | Single DB for all tables, including budget (`receipt_data`, `receipt_storage`, `user_budgets`) |

n8n is optional. Without `N8N_WEBHOOK_URL`, `POST /api/budget/upload` returns `400` with "Receipt upload is not configured on the server." Everything else in the budget page still works.

---

## 1 — Local: bare-metal (fastest iteration)

### Prerequisites
- Java 21 (temurin recommended)
- Node.js >= 20
- PostgreSQL 17 running locally (one database: `daroomate`)

### Backend

```bash
cd backend

export POSTGRESQL_HOST=localhost
export POSTGRESQL_PORT=5432
export POSTGRESQL_DATABASE=daroomate
export POSTGRESQL_USERNAME=postgres
export POSTGRESQL_PASSWORD=password
export JWT_KEY=your-super-secret-key-at-least-32-chars
export CORS_ALLOWED_ORIGINS=http://localhost:3000

mvn spring-boot:run
# API available at http://localhost:8085
```

### Frontend

```bash
cd frontend

echo "REACT_APP_BASE_API_URL=http://localhost:8085" > .env

npm install
npm start
# App available at http://localhost:3000
```

---

## 2 — Local: Docker stack (mirrors production)

The [`backend/docker-compose.yml`](backend/docker-compose.yml) spins up the API and one Postgres instance.
The compose file lives in `backend/` — **you must `cd backend` first**, it will not work from the repo root.
Source code is **volume-mounted** so Spring Boot DevTools auto-restarts on `.java` changes (~3–5 s, no image rebuild).

```bash
cd backend

# First run or after pom.xml changes
docker compose up --build

# Subsequent runs (fast — no rebuild)
docker compose up

# Tear down (data volumes preserved)
docker compose down

# Tear down AND wipe DB volumes
docker compose down -v
```

| Port (host) | Service |
|-------------|---------|
| `8085` | Spring Boot API |
| `5433` | PostgreSQL (daroomate) |

Frontend is **not** part of the compose file; run it separately with `npm start` in `frontend/`.

> **Email:** SMTP variables (`EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_ID`, `EMAIL_PASSWORD`) default to empty in docker-compose. Email features will silently fail until set.

---

## 3 — Production: Railway

Both services have a `railway.json` that points Railway at their respective `Dockerfile`.
Deploy is triggered by pushing to the linked Git branch (typically `main`).

### Backend deployment

1. Create a Railway project and add a **GitHub** source pointing to `backend/`.
2. Add one **PostgreSQL** service. It holds the core tables and the budget tables.
3. Point the backend at it. Either reference Railway's `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER` and `PGPASSWORD` variables on the backend service, or set the `POSTGRESQL_*` variables. `POSTGRESQL_*` wins when both are set, one variable at a time, so when switching to the `PG*` references delete every old `POSTGRESQL_*` variable. Otherwise a leftover host or user is paired with the new password. The host and password have no default: if neither form is set, startup fails with an error naming the missing variable.
4. Set the other required environment variables (see table below). Do not set `PORT`; Railway injects it and Spring Boot listens on it.
5. Railway reads `backend/railway.json` automatically and builds with `backend/Dockerfile`.
6. Health check: `GET /actuator/health/liveness` (timeout 60 s).

### Frontend deployment

1. Add a second Railway service pointing to `frontend/`.
2. Set variables on the frontend service:
   - `REACT_APP_BASE_API_URL` — backend URL. The browser does not call this host. nginx proxies `/api` and `/user` to it at container start, so the session cookie stays on the page's host. `up.railway.app` is a public suffix, and a cookie set on the API host is not sent from the page.
   - `REACT_APP_N8N_WEBHOOK_URL` — n8n webhook URL (optional; required for receipt parsing). This one is baked into the bundle at build time.
3. Railway reads `frontend/railway.json` and builds with `frontend/Dockerfile`.
4. Health check: `GET /health` (returns `200 OK` via nginx).

---

## Environment variable reference

### Backend (required)

| Variable | Example | Description |
|----------|---------|-------------|
| `POSTGRESQL_HOST` (or `PGHOST`) | `postgres.railway.internal` | DB host |
| `POSTGRESQL_PORT` (or `PGPORT`) | `5432` | DB port |
| `POSTGRESQL_DATABASE` (or `PGDATABASE`) | `daroomate` | DB name |
| `POSTGRESQL_USERNAME` (or `PGUSER`) | `postgres` | DB user |
| `POSTGRESQL_PASSWORD` (or `PGPASSWORD`) | `...` | DB password |
| `JWT_KEY` | `<>=32 random chars>` | JWT signing secret — never reuse across envs |
| `CORS_ALLOWED_ORIGINS` | `https://yourfrontend.up.railway.app` | Comma-separated allowed origins |

### Backend (optional)

| Variable | Default | Description |
|----------|---------|-------------|
| `ACTIVE_PROFILE` | `dev` | Spring profile (`dev` / `prod`) |
| `PORT` | *(injected by Railway)* | HTTP port the JVM listens on |
| `CONTAINER_PORT` | `8085` | Port used when `PORT` is unset (Docker Compose) |
| `RATE_LIMIT_ENABLED` | `true` | Turns the in-memory rate limiter on or off |
| `EMAIL_HOST` | *(empty)* | SMTP host |
| `EMAIL_PORT` | `25` | SMTP port |
| `EMAIL_ID` | *(empty)* | SMTP sender address |
| `EMAIL_PASSWORD` | *(empty)* | SMTP password |
| `N8N_WEBHOOK_URL` | *(empty)* | n8n webhook base URL |
| `N8N_WEBHOOK_TOKEN` | *(empty)* | n8n webhook auth token |

### Frontend

| Variable | When it is read | Description |
|----------|-----------------|-------------|
| `REACT_APP_BASE_API_URL` | Container start | Backend URL used by nginx as the proxy target. No trailing path. |
| `REACT_APP_N8N_WEBHOOK_URL` | Image build | n8n webhook URL for receipt parsing (optional) |

> **Important:** `REACT_APP_N8N_WEBHOOK_URL` is baked into the static bundle. Changing it requires a rebuild. `REACT_APP_BASE_API_URL` is read when nginx starts. Changing it requires a redeploy of the frontend service, not a backend redeploy.

---

## Running tests

### Backend

```bash
cd backend
mvn test
# Uses H2 in-memory DB via src/test/resources/application-test.yml
# No external Postgres or Redis needed
```

### Frontend

```bash
cd frontend
npm test
```

---

## Health checks

| Endpoint | Description |
|----------|-------------|
| `GET /actuator/health` | Spring Boot health (all sub-indicators) |
| `GET /actuator/health/liveness` | Liveness probe (used by Railway) |
| `GET /actuator/health/readiness` | Readiness probe |
| `GET /health` | Frontend nginx — returns `200 OK` |

---

## CI / GitHub Actions

Workflows in `.github/workflows/`:

| Workflow | Trigger | What it does |
|----------|---------|-------------|
| `maven.yml` | push/PR | Compiles + runs unit tests |
| `config-safety-check.yml` | push/PR | Blocks `ddl-auto: drop`, detects hardcoded secrets |
| `dependency-security.yml` | push/PR | OWASP Dependency-Check (Maven) + `npm audit` |
| `code-security-scan.yml` | push/PR | Semgrep OWASP Top 10, SpotBugs, TruffleHog |
| `docker-security.yml` | push/PR | Hadolint + Trivy container scanning |
| `database-safety.yml` | push/PR | Blocks DROP/TRUNCATE in migrations |

---

## Known limitations / gotchas

- **Schema management:** Flyway is disabled; Hibernate uses `ddl-auto: update`.
  Schema drift between environments is possible. Consider enabling Flyway for production.
- **CSRF:** Currently `csrf.disable()` is active in `SecurityConfig`. The double-submit cookie
  pattern described in `SECURITY.md` / `AGENTS.md` is the intended target but not yet
  live in the filter chain. Re-enable before going to production.
- **WebSocket chat:** `WebSocketConfig.java` is commented out; `Message.jsx` is a placeholder.
  Chat is scaffolded but not functional.
- **Budget tables and n8n:** If n8n is attached again, it must write to the same PostgreSQL
  database as the backend (`receipt_data`, `receipt_storage`, `user_budgets`). Keep schemas in sync
  manually until a migration tool is added.
- **Per-instance limits and caches:** Rate-limit buckets and cache entries are held in memory.
  With more than one backend replica, each replica counts and caches on its own.
- **Client IP for rate limiting:** `X-Forwarded-For` is read from the right, skipping only hops on
  private, loopback, carrier-grade NAT (`100.64.0.0/10`) or IPv6 unique-local addresses. The first public
  address is the client; anything a client puts further left is ignored. If a proxy reaches the backend
  from a public address (for example nginx calling the backend's public URL), that proxy's address is
  what gets limited, so all users behind it share one bucket.
- **DataSeeder:** May auto-insert test data in `dev` profile environments.
  Check for duplicate-looking entries when debugging.
