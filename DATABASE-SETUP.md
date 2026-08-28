# Database Setup

How to get PostgreSQL and Redis running for FlowForge on a local machine.

Two options:

- **Option A — local PostgreSQL** (below). Use this if PostgreSQL is already installed
  and other projects are using it. Creating a new database does **not** touch any
  existing database.
- **Option B — Docker** ([docker-compose.yml](docker-compose.yml)). Simpler, but it
  publishes port `5432`, so it will conflict with a local PostgreSQL already listening
  there. Stop the local service first, or skip to Option A.

---

## Option A — local PostgreSQL

### 1. Inspect what already exists

Before creating anything, confirm the name is free and nothing gets overwritten.

```bash
# All databases with sizes
sudo -u postgres psql -c "SELECT datname, pg_size_pretty(pg_database_size(datname)) AS size \
  FROM pg_database WHERE datistemplate = false ORDER BY datname;"

# All roles
sudo -u postgres psql -c "\du"

# Is the target name taken? Empty output = free.
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='ai-email-automation';"

# Service state and port
sudo systemctl status postgresql --no-pager
sudo -u postgres psql -c "SHOW port;"
```

### 2. Create the role and database

The name contains hyphens, so it must be double-quoted in every SQL statement.

```bash
sudo -u postgres psql -c "CREATE USER \"ai-email-automation\" WITH PASSWORD '<YOUR_PASSWORD>';"
sudo -u postgres psql -c "CREATE DATABASE \"ai-email-automation\" OWNER \"ai-email-automation\";"
sudo -u postgres psql -c "ALTER USER \"ai-email-automation\" CREATEDB;"
sudo -u postgres psql -d "ai-email-automation" -c "GRANT ALL ON SCHEMA public TO \"ai-email-automation\";"
```

`ALTER USER ... CREATEDB` is not optional: `prisma migrate dev` creates a temporary
*shadow database* on every run and fails without that privilege.

`GRANT ALL ON SCHEMA public` is required on PostgreSQL 15+, where `public` is no longer
writable by default.

### 3. Verify the connection

```bash
psql "postgresql://ai-email-automation:<YOUR_PASSWORD>@localhost:5432/ai-email-automation" \
  -c "SELECT current_database(), current_user;"
```

**Password special characters must be percent-encoded** in the URL. `@` in a raw password
splits the URL at the wrong place and produces:

```
psql: error: could not translate host name "123@localhost" to address
```

| Character | Encoded |
| --- | --- |
| `@` | `%40` |
| `:` | `%3A` |
| `/` | `%2F` |
| `#` | `%23` |
| `?` | `%3F` |

To avoid the encoding entirely, use an alphanumeric password:

```bash
sudo -u postgres psql -c "ALTER USER \"ai-email-automation\" WITH PASSWORD 'NewAlphanumericPass';"
```

---

## Environment file

Prisma reads `DATABASE_URL` from `apps/api/.env`. That file is **not** created by
`pnpm install` — create it manually or `prisma migrate` fails with:

```
Error code: P1012
error: Environment variable not found: DATABASE_URL.
```

```bash
cp apps/api/.env.example apps/api/.env
```

Then set `DATABASE_URL` in [apps/api/.env](apps/api/.env), using the **encoded** password:

```env
DATABASE_URL="postgresql://ai-email-automation:<ENCODED_PASSWORD>@localhost:5432/ai-email-automation?schema=public"
```

One `.env` serves both `apps/api` and `apps/worker`. Other keys worth filling in later
(all optional until the matching feature is used) are documented inline in
[apps/api/.env.example](apps/api/.env.example):

| Key | Needed for |
| --- | --- |
| `CREDENTIALS_ENCRYPTION_KEY` | Any stored credential. Generate with `openssl rand -base64 32` |
| `ANTHROPIC_API_KEY` | The AI Model node |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Gmail and Google Sheets nodes |

Losing or changing `CREDENTIALS_ENCRYPTION_KEY` makes every stored credential
permanently undecryptable.

---

## Redis

BullMQ (the execution queue) and the Socket.IO event fan-out both need Redis.

```bash
redis-cli ping   # expect: PONG
```

If it is not running:

```bash
sudo apt install redis-server -y
sudo systemctl enable --now redis-server
```

---

## Run the migrations

This is a pnpm workspace. Use `pnpm`, not `npm` — `npm` will not resolve the
`@repo/shared` workspace dependency.

From the repo root:

```bash
pnpm db:generate     # generate the Prisma client
pnpm db:migrate      # apply migrations (prompts for a migration name on first run)
pnpm db:seed         # optional starter data
```

Or from `apps/api` with the same script names.

Verify the tables landed:

```bash
sudo -u postgres psql -d "ai-email-automation" -c "\dt"
pnpm db:studio       # browse the data at http://localhost:5555
```

---

## Option B — Docker

```bash
pnpm infra:up        # docker compose up -d  (postgres + redis)
pnpm infra:down      # stop
```

This uses the credentials baked into [docker-compose.yml](docker-compose.yml)
(`flowforge` / `flowforge` / `flowforge`), so `DATABASE_URL` becomes:

```env
DATABASE_URL="postgresql://flowforge:flowforge@localhost:5432/flowforge?schema=public"
```

Data lives in the named volume `postgres-data` and survives `infra:down`.
`docker compose down -v` deletes it.

---

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Environment variable not found: DATABASE_URL` | `apps/api/.env` missing | `cp apps/api/.env.example apps/api/.env` |
| `could not translate host name "...@localhost"` | Unencoded `@` in the password | Percent-encode it (`%40`) |
| `P3014` / shadow database error | Role lacks `CREATEDB` | `ALTER USER "ai-email-automation" CREATEDB;` |
| `permission denied for schema public` | PostgreSQL 15+ default | `GRANT ALL ON SCHEMA public TO "ai-email-automation";` |
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL not running, or Docker/local port clash | `sudo systemctl status postgresql`, and check nothing else holds `5432` |
| `ECONNREFUSED 127.0.0.1:6379` | Redis not running | `sudo systemctl enable --now redis-server` |
| `syntax error at or near "-"` | Hyphenated name unquoted in SQL | Wrap it: `"ai-email-automation"` |

---

## Safety notes

- Creating a new role and database is **additive**. Databases in PostgreSQL are fully
  isolated from one another — other projects on the same instance are unaffected.
- `pnpm db:reset` (`prisma migrate reset --force`) **wipes all data** in
  `ai-email-automation`. It does not touch other databases, but there is no undo.
- `apps/api/.env` holds real secrets. Keep it out of version control.
