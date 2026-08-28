import { z } from 'zod';

/**
 * Environment is parsed once at boot. A missing DATABASE_URL should crash the
 * process immediately, not surface as a confusing runtime error later.
 */
const booleanFromEnv = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((value) => value === 'true' || value === '1');

/** Same, but defaulting to true — for flags that are on unless deliberately disabled. */
const booleanFromEnv2 = (defaultValue: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .default(defaultValue ? 'true' : 'false')
    .transform((value) => value === 'true' || value === '1');

const numberFromEnv = (fallback: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((value) => (value === undefined || value.trim() === '' ? fallback : Number(value)))
    .pipe(z.number().int().min(min).max(max));

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  API_PORT: numberFromEnv(4000, 1, 65_535),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),

  HTTP_NODE_ALLOW_PRIVATE_NETWORK: booleanFromEnv,
  HTTP_NODE_TIMEOUT_MS: numberFromEnv(15_000, 100, 60_000),
  HTTP_NODE_MAX_RESPONSE_BYTES: numberFromEnv(1_048_576, 1_024, 33_554_432),
  HTTP_NODE_MAX_REDIRECTS: numberFromEnv(3, 0, 10),

  /** BullMQ + the execution event bus (Phase 2). */
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),
  WORKER_CONCURRENCY: numberFromEnv(5, 1, 100),
  /**
   * Queue-level retries. These cover *infrastructure* failures (worker killed,
   * database blip) — a workflow that fails because a node failed is a completed
   * job with an ERROR execution and is never retried by the queue.
   */
  EXECUTION_JOB_ATTEMPTS: numberFromEnv(3, 1, 10),
  EXECUTION_JOB_BACKOFF_MS: numberFromEnv(2_000, 100, 120_000),
  EXECUTION_JOB_KEEP_COMPLETED: numberFromEnv(500, 0, 100_000),
  EXECUTION_JOB_KEEP_FAILED: numberFromEnv(1_000, 0, 100_000),

  /**
   * Platform-level key for the AI Model node. This is an operator credential, not
   * a user credential: it never appears in node configuration and is never sent to
   * the frontend. Per-user AI credentials arrive with the Phase 3 credential store.
   */
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_NODE_MAX_TOKENS_CEILING: numberFromEnv(64_000, 1, 128_000),

  /** Code node sandbox ceilings (isolated-vm), enforced on top of node config. */
  CODE_NODE_MAX_MEMORY_MB: numberFromEnv(128, 8, 512),
  CODE_NODE_MAX_TIMEOUT_MS: numberFromEnv(15_000, 100, 60_000),

  /* ---------------------------- Phase 3: credentials ---------------------- */

  /**
   * 32-byte AES-256-GCM key, base64. Required whenever credentials are used.
   * Generate with: openssl rand -base64 32
   *
   * Losing or rotating this key makes every stored credential undecryptable — which
   * is the point: the ciphertext is worthless without it.
   */
  CREDENTIALS_ENCRYPTION_KEY: z.string().optional(),

  /** Google OAuth2 client (Web application) for Gmail + Sheets credentials. */
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  /**
   * Must match the redirect URI registered in the Google Cloud console exactly,
   * e.g. http://localhost:4000/credentials/google/callback
   */
  GOOGLE_REDIRECT_URI: z.string().optional(),
  /** Where the OAuth callback sends the browser back to. Defaults to WEB_ORIGIN. */
  WEB_APP_URL: z.string().optional(),

  /* ------------------------- Phase 3: webhooks / schedule ---------------- */

  /** How long a test webhook stays armed after the editor asks for it. */
  WEBHOOK_TEST_TTL_SECONDS: numberFromEnv(120, 10, 3_600),
  /** Rejects oversized webhook bodies before they reach the engine. */
  WEBHOOK_MAX_BODY_BYTES: numberFromEnv(262_144, 1_024, 10_485_760),
  /** Default timezone for a new Schedule Trigger. */
  SCHEDULE_DEFAULT_TIMEZONE: z.string().default('UTC'),

  /* ------------------------------ Phase 4: auth -------------------------- */

  /**
   * Shared HS256 secret for session tokens. **Required** — there is deliberately no
   * "auth disabled" mode, because a multi-tenant system that can run without
   * authentication will eventually be run without it.
   *
   * The web app must use the identical value as AUTH_SECRET: it signs, the API verifies.
   *   openssl rand -base64 32
   */
  AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters'),
  /** Session lifetime. Matches the web app's Auth.js session maxAge. */
  AUTH_TOKEN_TTL_SECONDS: numberFromEnv(60 * 60 * 24 * 7, 300, 60 * 60 * 24 * 30),
  /** Set false to close public sign-up on a private instance. */
  AUTH_ALLOW_REGISTRATION: booleanFromEnv2(true),

  /* --------------------------- Phase 5: observability -------------------- */

  /** `json` forces structured output even in development. */
  LOG_FORMAT: z.enum(['pretty', 'json']).optional(),
  /** Appears on every log line; set per process (api / worker). */
  SERVICE_NAME: z.string().optional(),

  /**
   * Bearer token for GET /metrics. **Unset disables the endpoint** — an open metrics route
   * leaks execution volume and failure rates to anyone who can reach the port.
   */
  METRICS_TOKEN: z.string().optional(),

  /**
   * Bull Board credentials. Both must be set or the dashboard is not mounted: it can retry
   * and delete jobs, so an open one is a remote control panel.
   */
  BULL_BOARD_USER: z.string().optional(),
  BULL_BOARD_PASSWORD: z.string().optional(),
});

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): AppEnv {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return result.data;
}
