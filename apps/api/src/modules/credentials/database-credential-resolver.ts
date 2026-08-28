import { Injectable, Logger } from '@nestjs/common';
import {
  CREDENTIAL_TYPES,
  CREDENTIAL_TYPE_LABELS,
  googleOAuth2DataSchema,
  type CredentialData,
  type CredentialResolver,
  type CredentialType,
} from '@repo/shared';
import { NodeExecutionError } from '../execution-engine/errors/node-execution.error';
import type { CredentialResolverFactory } from '../execution-engine/interfaces/credential-resolver.interface';
import { RedisService } from '../../redis/redis.service';
import { CredentialsService } from './credentials.service';
import { GoogleOAuthService } from './google-oauth.service';

/** Refresh this far ahead of expiry so a long node run cannot straddle it. */
const REFRESH_SKEW_MS = 120_000;
const LOCK_TTL_MS = 15_000;
const LOCK_WAIT_MS = 4_000;
const LOCK_POLL_MS = 200;

/**
 * The credential resolver: decrypts on demand and refreshes OAuth tokens.
 *
 * This is the class that replaced `UnavailableCredentialResolver`. Nothing in any node
 * executor changed — they always asked for a credential by id through the interface,
 * which is exactly what that seam was for.
 *
 * Secrets returned here are live values. They exist only in the caller's stack frame:
 * they are never cached on this instance (a cache would outlive a refresh and quietly
 * serve dead tokens), never logged, and never written to node results.
 *
 * Concurrent refresh is coordinated with a Redis lock, because two nodes — or two
 * workers — hitting an expired token at the same moment would otherwise both refresh.
 * Google tolerates that, but the second write would overwrite the first with an older
 * access token, so the loser waits and re-reads instead.
 */
@Injectable()
export class DatabaseCredentialResolver implements CredentialResolverFactory {
  private readonly logger = new Logger(DatabaseCredentialResolver.name);

  constructor(
    private readonly credentials: CredentialsService,
    private readonly google: GoogleOAuthService,
    private readonly redis: RedisService,
  ) {}

  /**
   * Binds the resolver to one organization (Phase 4).
   *
   * Executors receive the bound object, so `resolve(id)` can only ever reach a credential
   * in *this* tenant — cross-tenant access is impossible by construction rather than by a
   * filter someone has to remember to pass.
   */
  forOrganization(organizationId: string): CredentialResolver {
    return {
      resolve: (credentialId: string, expectedTypes?: readonly string[]) =>
        this.resolve(organizationId, credentialId, expectedTypes),
    };
  }

  private async resolve(
    organizationId: string,
    credentialId: string,
    expectedTypes?: readonly string[],
  ): Promise<CredentialData> {
    if (!this.credentials.isConfigured) {
      throw new NodeExecutionError(
        'Credentials are unavailable: CREDENTIALS_ENCRYPTION_KEY is not set on the server.',
        { code: 'CREDENTIALS_UNAVAILABLE', retryable: false },
      );
    }

    const credential = await this.load(credentialId, organizationId);

    if (expectedTypes && expectedTypes.length > 0 && !expectedTypes.includes(credential.type)) {
      const wanted = expectedTypes
        .map((type) => CREDENTIAL_TYPE_LABELS[type as CredentialType] ?? type)
        .join(' or ');
      throw new NodeExecutionError(
        `Credential "${credential.name}" is a ${
          CREDENTIAL_TYPE_LABELS[credential.type] ?? credential.type
        }, but this node needs a ${wanted}.`,
        { code: 'CREDENTIAL_TYPE_MISMATCH', retryable: false },
      );
    }

    if (credential.type === CREDENTIAL_TYPES.GOOGLE_OAUTH2) {
      return this.resolveGoogle(credentialId, organizationId, credential.name, credential.data);
    }

    return credential.data;
  }

  private async load(
    credentialId: string,
    organizationId: string,
  ): Promise<{ name: string; type: CredentialType; data: CredentialData }> {
    try {
      const credential = await this.credentials.readSecret(credentialId, organizationId);
      return { name: credential.name, type: credential.type, data: credential.data };
    } catch (error) {
      // A missing or undecryptable credential is a configuration problem: fail the
      // node with the reason, and never retry it.
      throw new NodeExecutionError(
        error instanceof Error
          ? error.message
          : `Credential "${credentialId}" could not be loaded`,
        { code: 'CREDENTIAL_UNAVAILABLE', retryable: false },
      );
    }
  }

  private async resolveGoogle(
    credentialId: string,
    organizationId: string,
    name: string,
    data: CredentialData,
  ): Promise<CredentialData> {
    const parsed = googleOAuth2DataSchema.safeParse(data);
    if (!parsed.success) {
      throw new NodeExecutionError(
        `Credential "${name}" is not a complete Google credential. Reconnect it.`,
        { code: 'CREDENTIAL_INVALID', retryable: false },
      );
    }

    if (!this.isExpiring(parsed.data.expiresAt)) {
      return parsed.data;
    }

    const lockKey = `flowforge:credential-refresh:${credentialId}`;
    const acquired = await this.redis.client.set(lockKey, '1', 'PX', LOCK_TTL_MS, 'NX');

    if (!acquired) {
      const fresh = await this.waitForRefresh(credentialId, organizationId);
      if (fresh) return fresh;
      // The lock holder died or is slow; refreshing anyway is safe (the old access
      // token stays valid for a short while) and better than failing the node.
      this.logger.warn(
        `Refresh lock for ${credentialId} was not released in time; refreshing anyway`,
      );
    }

    try {
      const refreshed = await this.google.refresh(parsed.data);
      await this.credentials.replaceSecret(
        credentialId,
        CREDENTIAL_TYPES.GOOGLE_OAUTH2,
        refreshed as unknown as CredentialData,
      );
      this.logger.log(`Refreshed Google access token for credential ${credentialId}`);
      return refreshed as unknown as CredentialData;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      const revoked = /invalid_grant/i.test(message);

      throw new NodeExecutionError(
        revoked
          ? `Google access for "${name}" was revoked or expired. Reconnect the credential.`
          : `Could not refresh the Google token for "${name}": ${message}`,
        {
          code: revoked ? 'CREDENTIAL_REVOKED' : 'CREDENTIAL_REFRESH_FAILED',
          // A network blip is worth another attempt; a revoked grant never is.
          retryable: !revoked,
          cause: error,
        },
      );
    } finally {
      if (acquired) await this.redis.client.del(lockKey).catch(() => undefined);
    }
  }

  /** Polls for the other holder's refreshed token. */
  private async waitForRefresh(
    credentialId: string,
    organizationId: string,
  ): Promise<CredentialData | null> {
    const deadline = Date.now() + LOCK_WAIT_MS;

    while (Date.now() < deadline) {
      await sleep(LOCK_POLL_MS);

      const credential = await this.credentials.readSecret(credentialId, organizationId);
      const parsed = googleOAuth2DataSchema.safeParse(credential.data);
      if (parsed.success && !this.isExpiring(parsed.data.expiresAt)) {
        return parsed.data as unknown as CredentialData;
      }
    }

    return null;
  }

  private isExpiring(expiresAt: string): boolean {
    const expiry = Date.parse(expiresAt);
    // An unparseable expiry is treated as expired: refreshing is cheap, sending a
    // dead token is not.
    if (Number.isNaN(expiry)) return true;
    return expiry - Date.now() <= REFRESH_SKEW_MS;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
