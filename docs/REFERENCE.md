# FlowForge — Technical Reference

Full operational and architectural detail. For the short overview, see
[`../README.md`](../README.md).

## Status: Phase 5 (testing + deployment + observability) — feature-complete

| Area | Delivered |
| --- | --- |
| Monorepo | pnpm workspaces: `apps/web`, `apps/api`, `apps/worker`, `packages/shared` |
| Frontend | Next.js 14 App Router, TypeScript strict, Tailwind, shadcn-style UI, `@xyflow/react`, Zustand, React Query, Framer Motion, Socket.IO client |
| Backend | NestJS, Prisma, PostgreSQL, Redis, BullMQ, Socket.IO, Zod |
| Worker | Dedicated process consuming the execution queue; the only process that runs user JavaScript |
| Engine | Graph validator, Kahn topological sort, input resolver, expression resolver, node registry, per-node timeout + retry, lifecycle events |
| Nodes | Webhook Trigger, **Schedule Trigger**, HTTP Request, Set Data, Log Output, AI Model, Code, Gmail Send Message, Google Sheets Append Row |
| History | `GET /workflows/:id/executions`, `GET /executions/:id`, execution list + timeline in the editor |
| Credentials | AES-256-GCM store, Google OAuth2 with automatic token refresh, HTTP header auth |
| Triggers | Public webhooks (production + armed test mode), cron schedules with reconciliation |
| Errors | Per-node `stop` / `continue` / `errorBranch`, error output ports, SKIPPED nodes |
| Auth | Auth.js v5 sessions (HS256, verified by the API), scrypt passwords, global route guard |
| Tenancy | User / Organization / Membership; workflows, credentials and executions scoped |
| Roles | owner / editor / viewer enforced by a shared capability table |
| Editor | ⌘K palette, copy/paste/duplicate, multi-select, snapping, auto-layout, inline validation |
| Templates | 4 built-in templates, clone, duplicate, import/export JSON |
| Mapping | Upstream data browser, click-to-insert expressions, live resolved preview |
| Testing | Vitest unit + integration suites, Playwright E2E; 260+ unit tests, 59 integration tests |
| Deployment | Three Dockerfiles, `docker-compose.prod.yml` with a gating one-shot migration job |
| Observability | Pino structured logs with correlation ids, `/health`, `/metrics` (Prometheus), `/metrics/summary`, Bull Board |

Known gaps, deliberately left: no rate limiting on the public webhook routes (put a proxy
in front), DNS-rebinding is not fully closed in the SSRF guard (needs connection pinning),
and fan-in merge strategies (`wait for all`) are not implemented.

## Architecture

```
  the outside world                    ┌──────────────── apps/web ─────────────────┐
  ────────────────                     │ React Flow · Zustand · React Query        │
  POST /webhook/:wf/:node ──┐          └──────┬─────────────────────────┬──────────┘
  cron (BullMQ scheduler) ──┤       REST      │                         │ Socket.IO
                            │                 ▼                         ▲
┌───────────────────────────┴───── apps/api ──────────────┐             │
│  WebhooksController · WorkflowsController · Schedules   │             │
│  CredentialsController  (metadata only, never a secret) │             │
│            ↓                                            │             │
│  ExecutionLauncherService                               │             │
│    → GraphValidator     (reject bad graphs, 422)        │             │
│    → ExecutionsService  (create PENDING execution)      │             │
│    → ExecutionQueue     (BullMQ producer)               │             │
│  ExecutionEventsGateway (Redis channels → rooms) ───────┼─────────────┘
└───────────────┬─────────────────────────────────────────┘
                │ Redis                      ▲ Redis pub/sub
                ▼                            │
┌────────────────────── apps/worker ─────────┴──────────┐
│  ExecutionProcessor → WorkflowExecutorService         │
│  ScheduleProcessor  → ExecutionLauncherService        │
│    → NodeRegistry → node executors                   │
│    → DatabaseCredentialResolver (decrypt + refresh)  │
│    → IsolatedVmCodeRunner (user JS, sandboxed)       │
└──────────────────────────────────────────────────────┘
```

Boundaries kept intact across all phases:

- **Workflow definition ≠ execution runtime** — the engine never reads the database; it
  receives a graph and an execution id. That is what let it move into the worker in
  Phase 2 without a rewrite.
- **Client state ≠ server state** — Zustand owns the editor graph, React Query owns
  everything persisted. The execution UI store is an explicitly documented *projection*
  of server state for canvas colouring.
- **Node configuration ≠ credentials** — configs reference a `credentialId`, never a
  secret. Secrets are AES-256-GCM encrypted at rest, decrypted only in the process about
  to make the call, and no API endpoint returns one. The AI node's key is a *platform*
  credential read from the server environment.
- **Trigger transport ≠ trigger execution** — the webhook routes and the cron scheduler
  own delivery; the trigger executors just emit the run's starting data. Every entry
  point (Run button, webhook, schedule) goes through one `ExecutionLauncherService`.
- **Node configuration ≠ runtime policy** — `data.config` is what a node *does*;
  `data.runtime` (timeout, retries, backoff) is how the engine *runs* it.
- **Transport ≠ engine** — the engine emits events through an `ExecutionEventPublisher`
  interface. The worker never imports Socket.IO; the API never imports the queue consumer.
- **No `switch (node.type)`** — the engine resolves executors through `NodeRegistry`.
- **Scope is an argument, never ambient** — every repository and service method takes an
  `organizationId`. There is no "current user" global, which is what lets the worker call
  the same services with a scope that came from a job payload.
- **One engine core, three consumers** — expression resolution, topological sort and graph
  validation are pure functions in `@repo/shared`. The API, the worker *and the browser*
  run the same code, so the editor's inline validation and live preview cannot disagree
  with what the server does.

### Authentication (Phase 4)

```
browser ──sign in──► Next.js (Auth.js) ──POST /auth/login──► API (scrypt verify)
   │                      │
   │  httpOnly cookie ◄───┘  session = HS256 JWT signed with AUTH_SECRET
   │
   └──GET /api/session-token──► raw token ──Authorization: Bearer──► API (jose verify)
                                          └──socket auth.token────► Socket.IO gateway
```

Auth.js is configured with a custom `jwt.encode`/`decode` producing a **plain HS256 JWT**
instead of its default encrypted JWE — a JWE cannot be verified by a separate backend. The
API verifies it with the same secret and the same Zod claim schema.

**Known trade-off:** `/api/session-token` hands the token to client JavaScript so the
cross-origin API and the WebSocket can authenticate from a header (rather than a cookie,
which would add a CSRF surface). An XSS bug could therefore exfiltrate a session. The
hardening step is a BFF — proxying API calls through Next.js route handlers so the token
never leaves the server, including a WebSocket tunnel. Documented rather than glossed over.

### Roles and capabilities

`CAPABILITIES` in `@repo/shared` maps a capability to the minimum role. The API's
`CapabilityGuard` enforces it; the web app's `usePermissions()` reads the same table to
disable controls — so a greyed-out button and a 403 always agree.

| Capability | Minimum role |
| --- | --- |
| `VIEW` | viewer |
| `EDIT_WORKFLOW`, `RUN_WORKFLOW`, `MANAGE_CREDENTIALS`, `IMPORT_WORKFLOW` | editor |
| `DELETE_WORKFLOW`, `MANAGE_MEMBERS`, `MANAGE_ORGANIZATION` | owner |

Cross-tenant access returns **404, not 403** — a 403 would confirm that an id exists. An
organization can never be left with zero owners: demotion and removal of the last owner are
both refused.

### Adding a node type

1. Add the type to `NODE_TYPES`, a Zod config schema, and a `NodeDefinition` in
   `packages/shared`.
2. Write one executor implementing `INodeExecutor`.
3. Add it to the `nodeExecutors` array in
   `apps/api/src/modules/execution-engine/execution-engine.module.ts`.
4. Add a config form to `NODE_CONFIG_FORMS` in the web app.

The canvas, validator, engine, queue and API need no changes.

## Prerequisites

- Node.js **>= 20.11** (native `fetch`, `AbortSignal.any`)
- pnpm **>= 9** — `npm install -g pnpm` (or `corepack enable pnpm`)
- PostgreSQL 14+ and Redis (**6.2+ recommended** by BullMQ; 6.0 works with a warning)
- A C++ toolchain only if `isolated-vm` has no prebuilt binary for your platform

## Install

```bash
pnpm install

# start PostgreSQL + Redis
docker compose up -d

# environment
cp apps/api/.env.example apps/api/.env
cp apps/worker/.env.example apps/worker/.env
cp apps/web/.env.local.example apps/web/.env.local

# database (migrations are checked in)
pnpm db:migrate:deploy
pnpm db:seed

pnpm dev   # builds shared + api, then runs web + api + worker
```

- Web: http://localhost:3000
- API: http://localhost:4000 (health: `GET /health`)
- Socket.IO: `ws://localhost:4000/executions`

**All three processes must run.** The API accepts and queues runs; the worker executes
them. With no worker, executions stay `PENDING` — which the editor shows as
"Waiting for a worker" rather than pretending to run.

## Environment variables

`apps/api/.env` and `apps/worker/.env` (the worker needs the same values)

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | — | **Required** |
| `REDIS_URL` | — | **Required** — queue + event bus |
| `API_PORT` | `4000` | API port |
| `WEB_ORIGIN` | `http://localhost:3000` | CORS + Socket.IO origin |
| `AUTH_SECRET` | — | **Required.** 32+ chars; must match the web app's `AUTH_SECRET` |
| `AUTH_TOKEN_TTL_SECONDS` | `604800` | Session lifetime |
| `AUTH_ALLOW_REGISTRATION` | `true` | Set false to close public sign-up |
| `CREDENTIALS_ENCRYPTION_KEY` | unset | **Required for credentials.** 32 bytes, base64 |
| `GOOGLE_CLIENT_ID` / `_SECRET` / `_REDIRECT_URI` | unset | Google OAuth2 client |
| `WEB_APP_URL` | `WEB_ORIGIN` | Where the OAuth callback returns the browser |
| `WEBHOOK_TEST_TTL_SECONDS` | `120` | How long a test webhook stays armed |
| `WEBHOOK_MAX_BODY_BYTES` | `262144` | Webhook payload ceiling (413 above it) |
| `SCHEDULE_DEFAULT_TIMEZONE` | `UTC` | Default for a new Schedule Trigger |
| `WORKER_CONCURRENCY` | `5` | Concurrent executions per worker |
| `EXECUTION_JOB_ATTEMPTS` | `3` | Queue-level retries (infrastructure only) |
| `EXECUTION_JOB_BACKOFF_MS` | `2000` | Base delay, exponential |
| `EXECUTION_JOB_KEEP_COMPLETED` / `_FAILED` | `500` / `1000` | Job retention |
| `ANTHROPIC_API_KEY` | unset | Platform key for the AI Model node; unset disables it |
| `AI_NODE_MAX_TOKENS_CEILING` | `64000` | Hard cap over the node's own `maxTokens` |
| `CODE_NODE_MAX_MEMORY_MB` | `128` | Sandbox memory ceiling |
| `CODE_NODE_MAX_TIMEOUT_MS` | `15000` | Sandbox time ceiling |
| `HTTP_NODE_ALLOW_PRIVATE_NETWORK` | `false` | **Disables the SSRF guard** — local dev only |
| `HTTP_NODE_TIMEOUT_MS` / `_MAX_RESPONSE_BYTES` / `_MAX_REDIRECTS` | `15000` / `1048576` / `3` | HTTP node limits |

`apps/web/.env.local`

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | Browser-facing API base URL (REST + Socket.IO). Inlined at **build** time |
| `API_URL` | Optional. API URL for server-to-server calls (sign-in) when it differs from the browser's — e.g. `http://api:4000` in Docker |
| `AUTH_SECRET` | **Must be byte-identical to the API's** — web signs, API verifies |

### Phase 5 additions (`apps/api/.env`, `apps/worker/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `LOG_FORMAT` | `pretty` in dev | `json` forces structured output. Production is JSON regardless |
| `LOG_LEVEL` | `info` | `silent` \| `trace` … `fatal` |
| `SERVICE_NAME` | `api` | Stamped on every log line; set to `worker` in the worker |
| `APP_VERSION` | `dev` | Reported by `/health` — tells you which build answered |
| `METRICS_TOKEN` | — | Bearer token for `GET /metrics`. **Unset disables the endpoint** |
| `BULL_BOARD_USER` / `BULL_BOARD_PASSWORD` | — | Queue dashboard at `/admin/queues`. **Both** required or it is not mounted |
| `TEST_DATABASE_URL` | — | Enables the integration suite. It **truncates every table** |
| `TEST_REDIS_URL` | `redis://127.0.0.1:6379` | Redis for the integration suite |

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Build shared + api, then run web + api + worker in parallel |
| `pnpm dev:web` / `dev:api` / `dev:worker` | Run one app |
| `pnpm build` | Build every package |
| `pnpm typecheck` | TypeScript across every package |
| `pnpm lint` / `pnpm format` | ESLint / Prettier |
| `pnpm db:migrate:deploy` | Apply checked-in migrations (use this first) |
| `pnpm db:migrate` | `prisma migrate dev` — for creating new migrations |
| `pnpm db:seed` / `db:studio` / `db:reset` | Seed / inspect / reset the database |
| `pnpm infra:up` / `infra:down` | Docker Compose (local Postgres + Redis) |
| `pnpm test` | Every unit suite (shared + api). Integration tests skip without `TEST_DATABASE_URL` |
| `pnpm test:unit` | Unit tests only |
| `pnpm test:integration` | API integration tests against a real Postgres + Redis |
| `pnpm test:e2e` | Playwright, against a running stack |
| `pnpm test:all` | `test` then `test:e2e` |

## API

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/workflows` | `{ name, nodes?, edges? }` |
| `GET` | `/workflows` | List (editor Load dialog) |
| `GET` | `/workflows/:id` | — |
| `PUT` | `/workflows/:id` | `{ name?, nodes?, edges? }` |
| `POST` | `/workflows/:id/run` | `{ input?: object }` → `{ execution }`, **PENDING** (queued) |
| `GET` | `/workflows/:id/executions` | `?limit=&offset=` → `{ items, total, limit, offset }` |
| `GET` | `/executions/:id` | Full execution with per-node results |
| `GET` | `/health` | **Public.** Database, queue, version, registered node types |
| `GET` | `/metrics` | **Public, token-gated.** Prometheus text format; disabled unless `METRICS_TOKEN` is set |
| `GET` | `/metrics/summary` | Tenant-scoped execution metrics (`?windowMinutes=`) — powers the dashboard card |
| `GET` | `/workflows/:id/schedules` | Schedule Triggers + next fire time from the queue |
| `GET` | `/workflows/:id/webhooks` | Webhook Triggers + their production/test paths |
| `POST` | `/workflows/:id/nodes/:nodeId/webhook-test` | Arms the test URL (editor) |
| `GET`/`POST`/… | `/webhook/:workflowId/:nodeId` | **Public.** Production webhook → 202 |
| `GET`/`POST`/… | `/webhook-test/:workflowId/:nodeId` | **Public.** Test webhook, must be armed |
| `POST` | `/schedules/preview` | `{ cron, timezone, count? }` → next fire times |
| `POST` | `/auth/register` | **Public.** Creates a user + organization; first user adopts orphaned data |
| `POST` | `/auth/login` | **Public.** Verifies credentials, returns claims (used by Auth.js) |
| `POST` | `/auth/token` | **Public.** Issues a signed token for non-browser clients |
| `GET` | `/auth/me` | Re-reads the session (role changes land without re-signing in) |
| `GET`/`PATCH` | `/organization` | Workspace; PATCH requires owner |
| `GET` | `/organization/members` | Any member |
| `POST`/`PATCH`/`DELETE` | `/organization/members[/:userId]` | Owner only |
| `GET` | `/templates` | Built-in template catalogue |
| `POST` | `/templates/:id/instantiate` | Clones a template into the caller's workspace |
| `DELETE` | `/workflows/:id` | Owner only |
| `POST` | `/workflows/:id/duplicate` | Copy, with schedules switched off |
| `GET` | `/workflows/:id/export` | Portable JSON, credential references stripped |
| `POST` | `/workflows/import` | Validated against the versioned export schema |
| `GET` | `/credentials` | Metadata only — **never** returns a secret |
| `POST` | `/credentials` | `{ name, type: "httpHeaderAuth", data }` |
| `PATCH`/`DELETE` | `/credentials/:id` | Rename / replace the secret / delete |
| `POST` | `/credentials/google/authorize` | `{ name }` → Google consent URL |
| `GET` | `/credentials/google/callback` | Google redirects the browser here |

An unexecutable graph is rejected with **422** *before* an execution row is created.
If Redis is unreachable the run returns **503** and the execution is recorded as ERROR
rather than left PENDING forever.

## Real-time events

Namespace `/executions`. The client emits `subscribe:workflow` with `{ workflowId }` and
receives every event under the single name `execution:event`:

```
execution.started · node.started · node.succeeded · node.failed · execution.finished
```

Path: worker → Redis pub/sub → API gateway → Socket.IO room → browser. Payloads are
validated with the shared Zod schema on **both** ends, so a version skew between
processes is a dropped event with a warning, never a malformed UI.

## Credentials

```bash
openssl rand -base64 32   # -> CREDENTIALS_ENCRYPTION_KEY
```

Two types today: **Google account** (OAuth2, used by Gmail and Sheets) and **HTTP header
auth** (a fixed header, used by the HTTP node and to protect a webhook).

- Stored as `v1.<iv>.<authTag>.<ciphertext>`, AES-256-GCM, fresh 12-byte IV per write.
- The AES additional authenticated data is `<credentialId>:<type>`, so ciphertext is
  bound to its row: moving it to another credential, or changing a row's `type` to make a
  different node accept it, fails to decrypt.
- Google access tokens are refreshed ~2 minutes before expiry, coordinated by a Redis
  lock so two workers cannot both refresh and clobber each other. A revoked grant
  (`invalid_grant`) is reported as "reconnect the credential" and never retried.
- A node states which types it accepts; a mismatch fails before any outbound call.

## Triggers

| Trigger | How it fires | Notes |
| --- | --- | --- |
| Run button | `POST /workflows/:id/run` | Activates **every** trigger, so scheduled and webhook workflows stay testable by hand |
| Webhook | `POST /webhook/:workflowId/:nodeId` | Public, 202 + execution id; optional shared-secret header; payload validated against the node's configured fields |
| Webhook (test) | `/webhook-test/...` | Inert until armed from the editor; single-use; the payload is streamed back to the editor over Socket.IO |
| Schedule | BullMQ job scheduler | Cron + IANA timezone; reconciled on every save; inactive by default |

Only the trigger that fired activates — the others are recorded as SKIPPED, so a workflow
with both a webhook and a schedule never runs both branches from one event.

## Error policies

Set per node in the editor's **Runtime** tab:

| Policy | Behaviour |
| --- | --- |
| `stop` (default) | The execution fails. Downstream nodes are skipped. |
| `continue` | The error is emitted on the node's **main** output as `json.error`, and the workflow keeps going. |
| `errorBranch` | The error is emitted on the node's red **error** output; the main branch is skipped. |

Nodes that can fail mid-flow have two output ports. Activation follows the edges: a node
runs only if data arrived on a connected port, so an untaken branch produces SKIPPED
nodes rather than phantom runs. An execution whose failures were all *handled* finishes
**SUCCESS** — the run did what its author designed; the per-node ERROR records are the
record of what happened.

## Retries and timeouts

Two independent mechanisms, deliberately not conflated:

| | Node-level (engine) | Queue-level (BullMQ) |
| --- | --- | --- |
| Configured by | `data.runtime` per node (Runtime tab) | `EXECUTION_JOB_*` env vars |
| Covers | transient node failures: timeouts, dropped connections, 429/5xx | infrastructure failures: worker killed, database blip |
| Does **not** cover | bad expressions, invalid config, 4xx, model refusals | anything a node did |
| Backoff | `backoffMs × 2^(attempt-1)` | exponential from `EXECUTION_JOB_BACKOFF_MS` |

A node failing is a **successful job**: the engine records an ERROR execution and the
queue does not retry it. Retrying a failed "send email" node could duplicate a side
effect, and retrying a bad expression would change nothing.

Every node runs under a hard deadline (`runtime.timeoutMs`). Cancellation is
cooperative: executors that accept `context.signal` (HTTP, Google, AI) abort
immediately; the Code node's isolate enforces its own, slightly earlier deadline so the
user gets the specific message.

## Editor

| Feature | Notes |
| --- | --- |
| ⌘K palette | Every canvas action has one definition, shared with the toolbar and shortcuts |
| Copy / paste / duplicate | Re-ids nodes *and* renames labels — expressions address nodes by name, so a duplicate name would be invalid |
| Multi-select | Shift-drag box select, ⌘-click to add, bulk delete/duplicate |
| Snapping | 16px grid, toggled; the background switches to lines while on |
| Auto-layout | Columns from the shared `computeLayers` (the same traversal the engine orders execution by), rows preserve existing vertical order |
| Inline validation | Runs the shared validator on every edit; amber badge per node, count in the toolbar |
| Import / export | Versioned document; credential references stripped and schedules deactivated |
| Data mapping | Upstream browser with values from the last run, click-to-insert at the caret, live resolved preview through the shared resolver |

Keyboard: `⌘K` palette · `⌘S` save · `⌘Z`/`⌘⇧Z` undo/redo · `⌘C`/`⌘V`/`⌘D` copy/paste/duplicate ·
`⌘A` select all · `Backspace` delete · `?` shortcut help. All shortcuts are ignored while
typing in a field.

## Templates

Static data in `@repo/shared`, typed against the same node schemas the validator enforces —
so a template cannot drift from the engine. Instantiating is a normal workflow create in the
caller's organization; there is no link back, so editing a clone never mutates a template.

Templates ship with credential references empty and schedules inactive, which is why each
one lists what the user must still supply. They are therefore *structurally* valid but not
yet runnable, and the editor shows exactly which fields are missing.

## Expressions

```
{{ $node["Webhook Trigger"].json.email }}
{{ $node["Webhook Trigger"].json.user.email }}
{{ $node["Webhook Trigger"].json.items[0].id }}
Hello {{ $node["Webhook Trigger"].json.name }}
```

Intentionally restricted: no `eval`, no `new Function`, no arbitrary JavaScript. The
expression is tokenized into a node reference plus a property path. A string that is
exactly one expression keeps the referenced value's type; otherwise it is interpolated.
Unresolvable references fail the node with a readable message naming the available keys.

For real JavaScript, use the **Code** node — which runs in a sandbox, not in the engine.

## Data contract

Every node consumes and produces `{ json: Record<string, unknown> }`:

```json
{ "json": { "email": "test@example.com", "name": "John" } }        // Webhook Trigger
{ "json": { "status": 200, "body": {} } }                          // HTTP Request
{ "json": { "name": "John", "source": "website" } }                // Set Data
{ "json": { "text": "...", "model": "...", "usage": {} } }         // AI Model
{ "json": { "messageId": "...", "threadId": "...", "to": "..." } }  // Gmail Send
```

## Security

- **User JavaScript** runs only in the worker, in an `isolated-vm` isolate: fresh per
  run, hard memory cap, isolate-enforced timeout, and no `require` / `fetch` / timers /
  `process` / host globals. Data enters as the `input` global and leaves as a copied
  return value. `vm2` is never used. The API binds a code runner that always refuses, so
  "no user JS in the web-facing process" is structural, not a convention.
- **SSRF** — the HTTP node validates protocol, rejects deny-listed hostnames, resolves
  DNS and checks every address against loopback/private/link-local/CGNAT/metadata
  ranges, and re-validates every redirect hop. Known limitation: this is a pre-flight
  check, so DNS rebinding is not fully closed (connection pinning is a later change).
  **Production deployments must also restrict egress at the network level.**
- **Secrets** — AES-256-GCM at rest with row-bound AAD; decrypted only in memory, inside
  the process making the call; no endpoint returns credential data, not even to its owner.
  A redaction pass runs before anything is logged or persisted, request headers are never
  logged, and the AI key lives only in the server environment.
- **Public endpoints** — the webhook routes are the only unauthenticated, internet-facing
  routes. They check method, body size, arming, shared secret (constant-time) and payload
  shape *before* creating an execution, and a missing node is reported identically to a
  missing workflow so ids cannot be enumerated. A misconfigured secret guard fails closed.
  They are not rate-limited yet — put them behind a proxy that is.

## Testing

Three layers, each testing what the layer below structurally cannot.

| Layer | Where | Runs against | Command |
| --- | --- | --- | --- |
| Unit | `packages/shared/src/**/*.test.ts`, `apps/api/test/unit/*.spec.ts` | Nothing external | `pnpm test:unit` |
| Integration | `apps/api/test/integration/*.spec.ts` | Real Postgres + Redis, real Nest app over HTTP | `pnpm test:integration` |
| E2E | `apps/web/e2e/*.spec.ts` | The whole stack in a browser | `pnpm test:e2e` |

### Unit

Pure functions and single classes: the topological sort (including determinism and cycle
reporting), the expression resolver (**including explicit proof that `{{ 1 + 1 }}` and
`{{ process.env.SECRET }}` throw** rather than evaluate), graph validation, every one of the
nine node executors, the engine's error policies / retries / timeouts / activation, the
webhook payload schema builder, cron parsing, the capability matrix, the templates, and the
security primitives (scrypt, AES-256-GCM including AAD binding and tamper detection, the
redactor, the SSRF address classifier).

Executors are tested through a helper (`apps/api/test/helpers/node-context.ts`) that builds a
*real* `NodeExecutionContext` using the actual config schemas and the actual expression
resolver — only the logger and the credential store are substituted. A test that passes
against a fake config parser proves nothing about production.

Vitest transforms the API with **SWC**, not esbuild: NestJS needs real
`emitDecoratorMetadata`, which esbuild does not emit at all, and without it dependency
injection cannot resolve a single constructor parameter.

### Integration

Boots the actual `AppModule` and drives it with supertest. Covers workflow CRUD, validation
(400 for a malformed request, 422 for an unexecutable workflow), roles, execution
persistence and retrieval, the public webhook endpoints, and registration/sign-in.

The suite is **opt-in and destructive** — it truncates every table between tests, and
refuses to start unless the database name contains `test`/`ci`/`tmp`/`throwaway`:

```bash
createdb flowforge_test
DATABASE_URL="postgresql://…/flowforge_test" pnpm db:migrate:deploy

TEST_DATABASE_URL="postgresql://…/flowforge_test" \
TEST_REDIS_URL="redis://localhost:6379/9" \
  pnpm test:integration
```

Without `TEST_DATABASE_URL` every integration file skips, and the suite name says why.

The tenancy assertions are the ones worth keeping: a cross-tenant read, update, delete and
run all return **404, never 403** — a 403 would confirm the id exists.

### E2E

```bash
docker compose up -d && pnpm dev          # all three processes must be running
pnpm test:e2e
```

The global setup checks `/health` (and that Redis is reachable, or a queued run would never
finish) and registers the test account, then the spec does the whole flow through the UI:
sign in → new workflow → add Webhook Trigger, Set Data and Log Output from the palette →
connect them by dragging handles → configure an expression → save → run with input → watch
the execution reach `SUCCESS` → open the node's result and see the resolved value. Two
further specs check that an unexecutable workflow is refused with a reason, and that the
editor is behind auth.

Playwright reuses an existing dev server if one is listening, and starts one otherwise.

## Deployment

### Images

| Image | Dockerfile | Notes |
| --- | --- | --- |
| `flowforge-api` | `apps/api/Dockerfile` | Carries `prisma/` so the same image can run migrations |
| `flowforge-worker` | `apps/worker/Dockerfile` | Builds `isolated-vm` in a discarded stage; no compiler at runtime |
| `flowforge-web` | `apps/web/Dockerfile` | Next.js `standalone` output; `NEXT_PUBLIC_API_URL` is a **build arg** |

All three build from the repository root (they need the workspace), install with
`--filter <app>...` so only that app's dependency graph is fetched, and finish with
`pnpm deploy --prod` to produce a pruned runtime tree. They run as `node`, not root.

### Stack

```bash
cp .env.prod.example .env.prod            # fill in every REQUIRED value
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Compose refuses to start when a required secret is missing rather than booting with a
default that looks like it works.

### Migration strategy

`prisma migrate deploy` runs in a dedicated one-shot `migrate` service; `api` and `worker`
depend on it with `condition: service_completed_successfully`.

That single line is the whole strategy, and it buys three things:

1. **No process ever starts against an un-migrated schema.** Not "usually" — the container
   cannot start until the migration exited 0.
2. **No race between replicas.** Running migrations on application start means N replicas
   racing to apply the same migration; one job cannot race itself.
3. **A failed migration fails the deploy**, loudly, before any traffic is served.

For zero-downtime, follow the ordinary expand/contract discipline: deploy the additive
migration and the code that tolerates both shapes, then remove the old column in a later
release. `prisma migrate dev` is a development command and must never run against
production — it can reset the database.

Rollback: keep the previous image tag, and never make a migration destructive in the same
release that stops using the column.

## Observability

### Logging

Pino, with `AsyncLocalStorage` for correlation. Every line carries `service`, `env` and
whatever context is in scope — `requestId` for an HTTP request, `executionId` / `nodeId` /
`nodeName` inside a run — so one grep follows a workflow across the API and the worker.

- An inbound `x-request-id` is honoured (and echoed back); otherwise one is generated.
- One line per HTTP request: method, matched route, status, duration. The *route* is logged,
  not the raw URL, so cardinality stays bounded and ids stay out of the logs.
- Two independent redaction layers: pino's `redact` paths, and `redactSecrets` walking every
  structured value. Authorization headers, cookies, tokens, API keys and passwords cannot
  reach the log even from a careless `logger.log({ headers })`.
- `LOG_FORMAT=json` in production (default), pretty in development.

### Health

`GET /health` (public) reports database and queue reachability, queue counts, the AI
provider flag, registered node types, uptime, and `APP_VERSION`. Status is `ok` only when
both the database and the queue answer; otherwise `degraded`. Both Docker images use it as
their `HEALTHCHECK`.

### Metrics

`GET /metrics` returns Prometheus text format, instance-wide, and is **disabled unless
`METRICS_TOKEN` is set** — an open metrics endpoint leaks execution volume and failure
rates to anyone who can reach the port. A scraper cannot hold a user session, which is why
it authenticates separately.

`GET /metrics/summary` is the tenant-scoped version any member can read; it powers the
dashboard card on the workflows page.

Both are computed from the executions table plus live queue counts — there is no separate
metrics store to fall out of sync, and no counter that resets on restart. The numbers:

| Metric | Why it is there |
| --- | --- |
| `executionsPerMinute`, `total`, `succeeded`, `failed` | Volume and outcome |
| `successRate` / `errorRate` | Over *finished* runs only, so a full queue does not read as failure |
| `averageDurationMs` | How long work takes |
| `averageQueueLatencyMs` | The one metric that says "add another worker" rather than "fix a workflow" |
| `slowestNodes` | Where the time actually goes, per node name |
| `queue` | Live BullMQ counts (waiting / active / failed / delayed) |

### Queue dashboard

Bull Board at `/admin/queues`, behind HTTP Basic with a constant-time comparison. **Not
mounted at all** unless both `BULL_BOARD_USER` and `BULL_BOARD_PASSWORD` are set: it can
retry and delete jobs, so an unauthenticated one is a remote control panel.


## Roadmap

Phases 1–5 are complete. What a Phase 6 would sensibly take on:

- **Rate limiting** on the public webhook routes, and connection pinning to close DNS
  rebinding in the SSRF guard.
- **Fan-in strategies** — merge / append / wait-for-all. Everything needed lives in
  `InputResolverService`; nothing else in the engine would change.
- **AI email agents** — the destination the platform was built toward: a writer, a reply
  classifier, follow-up sequencing and lead research, composed from the existing nodes.
- **Operational depth** — OpenTelemetry traces alongside the Pino context, per-tenant
  quotas, and an audit log of credential use.
