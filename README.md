# PulseGate — Self-Hosted API Gateway & Traffic Resilience Engine

PulseGate is a self-hosted API gateway and traffic resilience engine built on the MERN stack. It is designed to sit in front of upstream HTTP services to enforce per-route rate limiting, circuit breaking, SSRF protection, request/response observability, and safe traffic replay.

---

## Implemented vs. Planned Features

### Implemented (Current Progress)
- **Express 5 Backend Foundation**: Security headers via `helmet`, `CLIENT_URL`-restricted `cors`, `morgan` request logging, `256kb` JSON body limit, `X-Request-ID` correlation middleware, and graceful `SIGINT`/`SIGTERM` shutdown.
- **MongoDB / Mongoose Schemas**:
  - `Route`: Route definitions, nested `rateLimit` and `circuitBreaker` policies, `runtimeState` tracking, and integer/bounds schema validation.
  - `RequestLog`: Request/response audit schema with compound query indexes and a 7-day (`604800`s) TTL index on `createdAt`.
- **Validation & Centralized Error Handling**: Zod v4 request validation (`req.validated`, Express 5 `req.query` read-only safe) and unified JSON error responses (`AppError`, Mongoose validation/cast/duplicate-key errors, malformed JSON, and `404` handling).
- **SSRF Guardrails (`urlGuard`)**: Strict `http:`/`https:` protocol enforcement, credential rejection, exact 32-bit IPv4 and 128-bit `BigInt` IPv6 CIDR matching (including IPv4-mapped IPv6 `::ffff:0:0/96`), DNS resolution checks, and configurable local loopback allowance (`ALLOW_LOCAL_UPSTREAMS`) for local mock demos.
- **Route Management CRUD API & Idempotent Seed**: Full `/api/routes` CRUD, atomic `$min` token clamping on capacity reductions, `/api/routes/:id/reset-circuit`, cascade log deletion, and `npm run seed` for demo routes.
- **Built-in Mock Upstreams**: `/mock/echo`, `/mock/flaky`, and `/mock/slow` endpoints for local resilience testing.

### Planned
- **Step 4**: Atomic MongoDB token-bucket rate limiter, circuit breaker (`CLOSED` / `OPEN` / `HALF_OPEN`), async `RequestLog` batching, and `/gateway/:slug` proxy forwarding.
- **Step 5**: Metrics aggregation (`p50`/`p95`/`p99` latency, error/block rates), request replay, and automated integration test suite.
- **Step 6**: React.js observability dashboard (`client/`) for route management, live traffic logs, and circuit controls.

---

## Tech Stack

- **Backend**: Node.js, Express.js 5, Mongoose, Zod
- **Database**: MongoDB
- **Frontend**: React.js *(Planned)*
- **Security & Tooling**: Helmet, CORS, Morgan, Dotenv, Nodemon

---

## Architecture Overview

```text
PulseGate/
├── client/                         # React observability dashboard (Planned)
└── server/
    ├── .env.example
    ├── package.json
    └── src/
        ├── app.js                  # Express 5 app, X-Request-ID, middleware, route mounts
        ├── server.js               # DB connection, HTTP listener, graceful shutdown
        ├── seed.js                 # Idempotent demo route seeder
        ├── config/
        │   ├── env.js              # Zod-validated environment configuration
        │   └── db.js               # Mongoose connect/disconnect helpers
        ├── controllers/
        │   └── routeController.js  # Route CRUD, atomic $min token clamp, circuit reset
        ├── middleware/
        │   ├── validate.js         # Zod safeParse -> req.validated
        │   └── errorHandler.js     # Centralized unified JSON error responses
        ├── models/
        │   ├── Route.js            # Route config + runtimeState schema
        │   └── RequestLog.js       # Audit log schema with 7-day TTL
        ├── routes/
        │   ├── routeRoutes.js      # /api/routes endpoints
        │   └── mockRoutes.js       # /mock/echo, /mock/flaky, /mock/slow
        ├── utils/
        │   ├── AppError.js         # Operational error class
        │   ├── sanitize.js         # Header redaction & UTF-8 byte body truncation
        │   └── urlGuard.js         # SSRF URL & CIDR IP guard
        └── validators/
            └── routeValidator.js   # Zod schemas for route payloads & queries
```

**Request Flow (Current):**
`Incoming Request` → `X-Request-ID` → `helmet / cors / morgan / json` → `validate (Zod -> req.validated)` → `Controller / Mock Handler` → `errorHandler`

---

## Setup & Run Instructions

### Prerequisites
- Node.js 20+ (tested on Node v22)
- Local or remote MongoDB instance

### 1. Install Dependencies & Configure Environment
Run commands inside the `server/` directory:

```bash
cd server
npm install
cp .env.example .env
```

### 2. Environment Variables (`server/.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5000` | HTTP server port |
| `NODE_ENV` | `development` | `development`, `test`, or `production` |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/pulsegate` | MongoDB connection string (required) |
| `CLIENT_URL` | `http://localhost:5173` | Allowed CORS origin |
| `ALLOW_LOCAL_UPSTREAMS` | `true` | Allows loopback (`localhost`, `127.0.0.0/8`, `::1`) for local mock demos |
| `LOG_BATCH_SIZE` | `50` | Planned async log batch size |
| `LOG_FLUSH_INTERVAL_MS` | `2000` | Planned async log flush interval |

### 3. Seed Demo Routes & Start Server

```bash
cd server
npm run seed
npm run dev
```

`npm run seed` idempotently upserts `echo-demo`, `flaky-demo`, and `slow-demo`.

---

## Implemented API Endpoints

### Health
- `GET /api/health` — Returns service status, uptime in seconds, and MongoDB connection state.

### Route Management (`/api/routes`)
- `GET /api/routes?isActive=true|false&search=...` — List routes sorted by `createdAt` descending.
- `GET /api/routes/:id` — Fetch a single route by Mongo ObjectId.
- `POST /api/routes` — Create a new route (runs SSRF validation on `targetBaseUrl`).
- `PATCH /api/routes/:id` — Partially update route fields, nested `rateLimit`/`circuitBreaker` settings, and atomically clamp `runtimeState.tokens` via `$min` when capacity shrinks.
- `POST /api/routes/:id/reset-circuit` — Reset circuit breaker state to `CLOSED` and refill tokens to capacity.
- `DELETE /api/routes/:id?purgeLogs=true|false` — Delete route and cascade-delete associated `RequestLog` records by default.

### Mock Upstreams (`/mock`)
- `GET /mock` — Index of mock endpoints and query parameters.
- `ALL /mock/echo?status=200..599` — Echoes method, subpath, query, redacted headers, and body.
- `ALL /mock/flaky?failRate=0..1&failStatus=400..599&force=fail|ok` — Simulates intermittent upstream failures.
- `ALL /mock/slow?delayMs=0..15000` — Simulates slow upstream responses with premature-close timer cleanup.

---

## Screenshots / Demo

<img width="1359" height="604" alt="image" src="https://github.com/user-attachments/assets/28260c5e-9bde-496e-a4aa-5cd8ae81289d" />
<img width="1340" height="593" alt="image" src="https://github.com/user-attachments/assets/49891c68-0d04-41a5-b13f-4a5cbeb72395" />
<img width="1336" height="594" alt="image" src="https://github.com/user-attachments/assets/52552e3d-8b8d-43c9-9a81-12f340cecd74" />
<img width="1330" height="515" alt="image" src="https://github.com/user-attachments/assets/dcf153d1-3bde-4954-88e8-d3e1affa52a1" />
<img width="1356" height="571" alt="image" src="https://github.com/user-attachments/assets/2a28b2ea-519c-4d39-b55d-a39c0b9b7c91" />






---

## Known Limitations & Security Notes

- **DNS-Rebinding Protection**: `urlGuard` validates resolved DNS records when routes are created/updated, but outbound proxy IP pinning at request time is deferred until the Step 4 proxy engine is implemented.
- **`ALLOW_LOCAL_UPSTREAMS=true` Trade-Off**: Loopback addresses (`localhost`, `127.0.0.0/8`, `::1`) are permitted when `ALLOW_LOCAL_UPSTREAMS=true` so the built-in `/mock/*` upstreams work out of the box. Set `ALLOW_LOCAL_UPSTREAMS=false` in production deployments.
- **Automated Test Suite**: Ad-hoc verification scripts validate current checkpoints; a full automated integration test suite is scheduled for Step 5.
- **MongoDB State Latency Trade-Off**: Storing gateway token-bucket and circuit-breaker state in MongoDB prioritizes simplicity and single-datastore persistence over the sub-millisecond throughput of Redis/Lua at high RPS.

---

## AI Development Experience (Code0)

Code0 (`frigga.code0`) is used alongside implementation checkpoints to inspect architecture, trace request flows, and audit edge cases.

1. **Activity 1 — Route CRUD & SSRF Guard Audit**: Traced `POST /api/routes` and `PATCH /api/routes/:id` to verify nested update behavior, Zod stripping, and SSRF validation. Code0 confirmed sibling preservation on dot-path `$set` updates and caught 4 concrete improvements we independently verified and fixed: rejecting empty nested objects (e.g., `{ rateLimit: {} }`), enforcing integer counts on capacity/thresholds/timeouts, replacing the read-compare-write token clamping with atomic MongoDB `$min` (keeping asymmetric increase behavior intentionally so patching capacity upward cannot mint free burst tokens), and tightening IPv6/IPv4 special-use SSRF blocks plus always blocking `0.0.0.0/8`. Deferred DNS-rebinding IP pinning to the Step 4 proxy implementation and automated CRUD tests to Step 5.
2. **Activities 2–4**: *Planned for upcoming checkpoints (Gateway Proxy & Resilience Engine, Metrics & Replay, React Dashboard).*
