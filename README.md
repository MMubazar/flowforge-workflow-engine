<div align="center">

# ⚡ FlowForge

**Visual workflow automation — drag nodes, connect them, watch them run.** 🎯

An original, self-hosted automation platform built to grow into an **AI email automation** engine.

</div>

---

## ✨ What is this?

A canvas where you build automations out of **nodes** 🧩

```
📥 Trigger  →  🧠 AI  →  ✍️ Transform  →  📧 Send  →  🪵 Log
```

Connect them, configure each one, hit **Run** — and watch every node light up live, with its
exact input and output. No black boxes. 🔍

## 🎯 Vision

> **Anyone should be able to wire up an automation in minutes — and understand exactly what it did.**

Three principles drive every decision:

| | Principle |
|---|---|
| 🔎 | **Observable** — every run shows per-node input, output, duration, retries and errors |
| 🧱 | **Extensible** — a new integration is one schema + one class. The engine never changes |
| 🔐 | **Safe by default** — secrets encrypted, user code sandboxed, outbound requests guarded |

## 🚀 Goals

- ✅ Visual DAG editor that feels like a real product, not a demo
- ✅ Async execution — queued, retried, timed out, never blocking a request
- ✅ Real triggers: webhooks 🌐 + cron schedules ⏰
- ✅ Encrypted credentials 🔑 with Google OAuth + auto token refresh
- ✅ Error branches 🔀 so failures are handled, not just reported
- ✅ Teams 👥 with owner/editor/viewer roles and real tenant isolation
- ✅ Templates 📦, import/export, ⌘K palette, click-to-insert data mapping
- ✅ Tested 🧪, Dockerised 🐳, observable 🔭 — logs, health, metrics
- 🌟 **The destination:** AI email agents — write, send, classify replies, follow up, book calls

## 🧩 How it works

```
   Browser 🖥️              API 🚪                    Worker ⚙️
  ┌─────────┐   REST    ┌──────────────┐  Redis   ┌──────────────┐
  │ Canvas  │ ────────► │ validate DAG │ ───────► │ run each node│
  │ Editor  │           │ save + queue │  queue   │ in topo order│
  └─────────┘ ◄──────── └──────────────┘ ◄─────── └──────────────┘
              Socket.IO      live events      Redis pub/sub
```

1. 🎨 **Build** — drag nodes, connect, configure
2. ✅ **Validate** — cycles, missing triggers, bad config all rejected *before* running
3. 📮 **Queue** — the run is accepted and handed to the worker
4. ⚙️ **Execute** — nodes run in topological order, with per-node timeout + retries
5. 📡 **Watch** — live status streams back to the canvas as each node finishes

## 🧠 Nodes available

| Triggers | Actions | Utilities |
|---|---|---|
| 🌐 Webhook | 🔗 HTTP Request | 🪵 Log Output |
| ⏰ Schedule (cron) | ✨ AI Model (Claude) | 💻 Code (sandboxed JS) |
| | 📧 Gmail Send | |
| | 📊 Sheets Append Row | |

## ⚡ Quick start

```bash
pnpm install
docker compose up -d                       # 🐘 Postgres + 🧰 Redis

cp apps/api/.env.example apps/api/.env
cp apps/worker/.env.example apps/worker/.env
cp apps/web/.env.local.example apps/web/.env.local

openssl rand -base64 32                    # 🔑 → CREDENTIALS_ENCRYPTION_KEY
openssl rand -base64 32                    # 🔐 → AUTH_SECRET (same value in api + web!)

pnpm db:migrate:deploy && pnpm db:seed     # 🗃️
pnpm dev                                   # 🚀 web + api + worker
```

👉 **http://localhost:3000** — all three processes must run.

First visit? Sign up 👤 and you become the owner of a new workspace. Seeded a demo?
`demo@flowforge.local` / `flowforge-demo` 🔓 (local only).

## 🏗️ Tech stack

| Layer | Built with |
|---|---|
| 🖥️ Web | Next.js 14 · TypeScript · Tailwind · React Flow · Zustand · React Query |
| 🚪 API | NestJS · Prisma · PostgreSQL · Zod |
| ⚙️ Worker | BullMQ · Redis · isolated-vm |
| 📡 Realtime | Socket.IO over Redis pub/sub |

## 👥 Teams

| Role | Can |
|---|---|
| 👑 Owner | Everything — members, delete workflows, workspace settings |
| ✏️ Editor | Build + run workflows, manage credentials |
| 👀 Viewer | Read workflows, inspect runs. Nothing else |

Every workflow, credential and execution belongs to a workspace 🏢 — another tenant's data
returns **404**, never 403 (a 403 would confirm the id exists).

## ⌨️ Editor niceties

`⌘K` command palette · copy/paste/duplicate · multi-select · grid snapping · one-click
auto-layout 🪄 · inline validation badges ⚠️ · click-to-insert expressions with a live
resolved preview 🔍 · import/export JSON 📄 · `?` for all shortcuts

## 🧪 Testing

```bash
pnpm test              # 🏃 260+ unit tests (shared + api)
pnpm test:integration  # 🐘 real Postgres + Redis, real HTTP  (needs TEST_DATABASE_URL)
pnpm test:e2e          # 🎭 Playwright, whole stack in a browser
```

Three layers: pure functions → the real Nest app over HTTP → a browser clicking through the
canvas. The E2E spec builds a workflow, connects it, runs it and reads the result. 🔍

## 🐳 Deploy

```bash
cp .env.prod.example .env.prod   # 🔑 fill in the secrets
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Three images (api ⚙️ · worker 🔧 · web 🖥️) plus a one-shot **migrate** job that api and
worker wait on — so nothing ever starts against an un-migrated database. 🛡️

## 🔭 Observability

📋 Structured JSON logs with a correlation id following a run across API *and* worker ·
❤️ `/health` (database, queue, version) · 📈 `/metrics` for Prometheus (token-gated, off by
default) · 📊 an insights card in the app · 🧰 Bull Board at `/admin/queues` (only when you
give it a password)

## 🔐 Security highlights

- 👤 **Auth** — Auth.js sessions signed with HS256; the API verifies the same token. Every
  route authenticated by default, capabilities enforced server-side
- 🔒 **Credentials** — AES-256-GCM, bound to their row, decrypted only in memory. No API returns a secret
- 🧪 **User code** — runs in a fresh V8 isolate: no `require`, no network, hard memory + time limits
- 🛡️ **Outbound calls** — SSRF guard blocks loopback, private ranges and cloud metadata, on every redirect hop
- 🙈 **Logs** — secrets redacted before anything is written or stored

## 🗺️ Roadmap

| Phase | Status | What |
|---|---|---|
| 1️⃣ | ✅ | Canvas, engine, 4 nodes, expressions |
| 2️⃣ | ✅ | Queue, worker, retries, live events, AI + Code + Gmail + Sheets |
| 3️⃣ | ✅ | Credentials, OAuth, schedules, webhooks, error branches |
| 4️⃣ | ✅ | Auth + teams, canvas UX, templates, data mapping |
| 5️⃣ | ✅ | Tests, Docker, observability |
| 🌟 | 🔮 | AI email agents — writer, classifier, follow-up, lead research |

## 📚 Docs

Full detail — env vars, every endpoint, retry semantics, expression syntax, credential
internals — lives in **[`docs/REFERENCE.md`](docs/REFERENCE.md)** 📖

---

<div align="center">

Built as an original implementation. No proprietary code, UI or assets from any existing product. 🤝

</div>
