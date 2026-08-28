import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from './env.schema';

/**
 * Typed accessor over ConfigService so no service has to remember env var names
 * or deal with `string | undefined`.
 */
@Injectable()
export class AppConfigService {
  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  private get<K extends keyof AppEnv>(key: K): AppEnv[K] {
    return this.config.get(key, { infer: true });
  }

  get nodeEnv(): AppEnv['NODE_ENV'] {
    return this.get('NODE_ENV');
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }

  get port(): number {
    return this.get('API_PORT');
  }

  get webOrigin(): string {
    return this.get('WEB_ORIGIN');
  }

  get httpNode(): {
    allowPrivateNetwork: boolean;
    timeoutMs: number;
    maxResponseBytes: number;
    maxRedirects: number;
  } {
    return {
      allowPrivateNetwork: this.get('HTTP_NODE_ALLOW_PRIVATE_NETWORK'),
      timeoutMs: this.get('HTTP_NODE_TIMEOUT_MS'),
      maxResponseBytes: this.get('HTTP_NODE_MAX_RESPONSE_BYTES'),
      maxRedirects: this.get('HTTP_NODE_MAX_REDIRECTS'),
    };
  }

  get redisUrl(): string {
    return this.get('REDIS_URL');
  }

  get queue(): {
    concurrency: number;
    attempts: number;
    backoffMs: number;
    keepCompleted: number;
    keepFailed: number;
  } {
    return {
      concurrency: this.get('WORKER_CONCURRENCY'),
      attempts: this.get('EXECUTION_JOB_ATTEMPTS'),
      backoffMs: this.get('EXECUTION_JOB_BACKOFF_MS'),
      keepCompleted: this.get('EXECUTION_JOB_KEEP_COMPLETED'),
      keepFailed: this.get('EXECUTION_JOB_KEEP_FAILED'),
    };
  }

  /** Undefined when no platform key is configured — the AI node then fails fast. */
  get anthropicApiKey(): string | undefined {
    const key = this.get('ANTHROPIC_API_KEY');
    return key && key.length > 0 ? key : undefined;
  }

  get aiNodeMaxTokensCeiling(): number {
    return this.get('AI_NODE_MAX_TOKENS_CEILING');
  }

  get codeNode(): { maxMemoryMb: number; maxTimeoutMs: number } {
    return {
      maxMemoryMb: this.get('CODE_NODE_MAX_MEMORY_MB'),
      maxTimeoutMs: this.get('CODE_NODE_MAX_TIMEOUT_MS'),
    };
  }

  /** Undefined when no key is configured — credential use then fails fast. */
  get credentialsEncryptionKey(): string | undefined {
    const key = this.get('CREDENTIALS_ENCRYPTION_KEY');
    return key && key.length > 0 ? key : undefined;
  }

  get googleOAuth():
    | { clientId: string; clientSecret: string; redirectUri: string }
    | undefined {
    const clientId = this.get('GOOGLE_CLIENT_ID');
    const clientSecret = this.get('GOOGLE_CLIENT_SECRET');
    const redirectUri = this.get('GOOGLE_REDIRECT_URI');

    if (!clientId || !clientSecret || !redirectUri) return undefined;
    return { clientId, clientSecret, redirectUri };
  }

  /** Where the OAuth callback returns the browser. */
  get webAppUrl(): string {
    return this.get('WEB_APP_URL') ?? this.webOrigin;
  }

  get webhook(): { testTtlSeconds: number; maxBodyBytes: number } {
    return {
      testTtlSeconds: this.get('WEBHOOK_TEST_TTL_SECONDS'),
      maxBodyBytes: this.get('WEBHOOK_MAX_BODY_BYTES'),
    };
  }

  get scheduleDefaultTimezone(): string {
    return this.get('SCHEDULE_DEFAULT_TIMEZONE');
  }

  get authSecret(): string {
    return this.get('AUTH_SECRET');
  }

  get authTokenTtlSeconds(): number {
    return this.get('AUTH_TOKEN_TTL_SECONDS');
  }

  get allowRegistration(): boolean {
    return this.get('AUTH_ALLOW_REGISTRATION');
  }

  /** Undefined disables the Prometheus endpoint entirely. */
  get metricsToken(): string | undefined {
    const token = this.get('METRICS_TOKEN');
    return token && token.length > 0 ? token : undefined;
  }

  /** Undefined means the queue dashboard is not mounted. */
  get bullBoard(): { user: string; password: string } | undefined {
    const user = this.get('BULL_BOARD_USER');
    const password = this.get('BULL_BOARD_PASSWORD');
    if (!user || !password) return undefined;
    return { user, password };
  }
}
