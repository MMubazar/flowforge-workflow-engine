import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import {
  CREDENTIAL_TYPES,
  GOOGLE_OAUTH_SCOPES,
  googleOAuth2DataSchema,
  type CredentialSummaryDto,
  type GoogleOAuth2Data,
} from '@repo/shared';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AppConfigService } from '../../config/app-config.service';
import { RedisService } from '../../redis/redis.service';
import { CredentialsService } from './credentials.service';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

const STATE_TTL_SECONDS = 600;
const REQUEST_TIMEOUT_MS = 15_000;

/** Google's token response. Parsed, not cast — it crosses a trust boundary. */
const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
  token_type: z.string().optional(),
});

const userInfoSchema = z.object({
  email: z.string().optional(),
});

/**
 * Google OAuth2 authorization-code flow for Gmail + Sheets credentials.
 *
 * Why the user never sees a token: the browser only ever handles an opaque `state`
 * value. The code-for-token exchange happens server-side with the client secret, and
 * the resulting tokens go straight into the encrypted credential store.
 *
 * `state` is a random value held in Redis with a TTL and deleted on use, which makes
 * it single-use CSRF protection rather than a guessable round-trip parameter. The
 * credential name travels with it server-side, so a tampered callback cannot rename
 * or retarget the credential.
 *
 * `access_type=offline` + `prompt=consent` are required to reliably get a refresh
 * token — without them Google returns one only on a user's first ever consent, which
 * silently produces credentials that stop working in an hour.
 */
@Injectable()
export class GoogleOAuthService {
  private readonly logger = new Logger(GoogleOAuthService.name);

  constructor(
    private readonly config: AppConfigService,
    private readonly redis: RedisService,
    private readonly credentials: CredentialsService,
  ) {}

  get isConfigured(): boolean {
    return this.config.googleOAuth !== undefined;
  }

  async buildAuthorizeUrl(
    organizationId: string,
    name: string,
  ): Promise<{ authorizeUrl: string; state: string }> {
    const oauth = this.requireConfig();

    const state = randomBytes(24).toString('base64url');
    // The organization travels with the state, server-side: the callback is a public
    // browser redirect, so nothing about the tenant may come from the request.
    await this.redis.client.set(
      stateKey(state),
      JSON.stringify({ name, organizationId }),
      'EX',
      STATE_TTL_SECONDS,
    );

    const url = new URL(GOOGLE_AUTH_URL);
    url.searchParams.set('client_id', oauth.clientId);
    url.searchParams.set('redirect_uri', oauth.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', GOOGLE_OAUTH_SCOPES.join(' '));
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('include_granted_scopes', 'true');
    url.searchParams.set('state', state);

    return { authorizeUrl: url.toString(), state };
  }

  async handleCallback(code: string, state: string): Promise<CredentialSummaryDto> {
    const oauth = this.requireConfig();

    // Single use: consuming the state here also invalidates a replayed callback.
    const stored = await this.redis.getDelete(stateKey(state));
    if (!stored) {
      throw new BadRequestException(
        'This sign-in link has expired or was already used. Start the connection again.',
      );
    }

    const { name, organizationId } = parseStatePayload(stored);

    const tokens = await this.exchange({
      grant_type: 'authorization_code',
      code,
      client_id: oauth.clientId,
      client_secret: oauth.clientSecret,
      redirect_uri: oauth.redirectUri,
    });

    if (!tokens.refresh_token) {
      throw new BadRequestException(
        'Google did not return a refresh token. Remove this app from your Google account ' +
          'permissions and connect again so consent is re-issued.',
      );
    }

    const accountEmail = await this.fetchAccountEmail(tokens.access_token);

    const data: GoogleOAuth2Data = googleOAuth2DataSchema.parse({
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: expiresAtFrom(tokens.expires_in),
      scope: tokens.scope ?? GOOGLE_OAUTH_SCOPES.join(' '),
      tokenType: tokens.token_type ?? 'Bearer',
      accountEmail,
    });

    const credential = await this.credentials.createGoogleCredential(organizationId, name, data);
    this.logger.log(`Connected Google credential ${credential.id} (${accountEmail || 'unknown'})`);
    return credential;
  }

  /**
   * Exchanges the refresh token for a new access token.
   *
   * Google keeps the refresh token valid across refreshes and does not return it
   * again, so the stored one is carried forward. A revoked grant surfaces as
   * `invalid_grant`, which is reported as "reconnect" rather than a retryable error.
   */
  async refresh(data: GoogleOAuth2Data): Promise<GoogleOAuth2Data> {
    const oauth = this.requireConfig();

    const tokens = await this.exchange({
      grant_type: 'refresh_token',
      refresh_token: data.refreshToken,
      client_id: oauth.clientId,
      client_secret: oauth.clientSecret,
    });

    return googleOAuth2DataSchema.parse({
      ...data,
      accessToken: tokens.access_token,
      expiresAt: expiresAtFrom(tokens.expires_in),
      scope: tokens.scope ?? data.scope,
      tokenType: tokens.token_type ?? data.tokenType,
    });
  }

  private async exchange(params: Record<string, string>): Promise<z.infer<typeof tokenResponseSchema>> {
    let response: Response;
    try {
      response = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(params).toString(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new ServiceUnavailableException(
        `Could not reach Google's token endpoint: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }

    const text = await response.text();

    if (!response.ok) {
      // Google's error body names the problem (invalid_grant, redirect_uri_mismatch…)
      // and contains no secret of ours, so it is worth surfacing.
      throw new BadRequestException(
        `Google rejected the token request (${response.status}): ${summarize(text)}`,
      );
    }

    let payload: unknown;
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      throw new ServiceUnavailableException('Google returned a malformed token response');
    }

    const parsed = tokenResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new ServiceUnavailableException(
        `Google's token response was missing expected fields: ${parsed.error.issues
          .map((issue) => issue.path.join('.'))
          .join(', ')}`,
      );
    }

    return parsed.data;
  }

  /** Best-effort: the credential is still usable without a display email. */
  private async fetchAccountEmail(accessToken: string): Promise<string> {
    try {
      const response = await fetch(GOOGLE_USERINFO_URL, {
        headers: { authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!response.ok) return '';

      const parsed = userInfoSchema.safeParse((await response.json()) as unknown);
      return parsed.success ? (parsed.data.email ?? '') : '';
    } catch {
      return '';
    }
  }

  private requireConfig(): { clientId: string; clientSecret: string; redirectUri: string } {
    const oauth = this.config.googleOAuth;
    if (!oauth) {
      throw new ServiceUnavailableException(
        'Google sign-in is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and ' +
          'GOOGLE_REDIRECT_URI on the server.',
      );
    }
    return oauth;
  }
}

function stateKey(state: string): string {
  return `flowforge:oauth:google:${state}`;
}

function parseStatePayload(raw: string): { name: string; organizationId: string } {
  try {
    return z
      .object({ name: z.string().min(1), organizationId: z.string().min(1) })
      .parse(JSON.parse(raw) as unknown);
  } catch {
    throw new BadRequestException('The sign-in state was malformed. Start again.');
  }
}

function expiresAtFrom(expiresInSeconds: number): string {
  return new Date(Date.now() + expiresInSeconds * 1_000).toISOString();
}

function summarize(body: string): string {
  return body.length > 300 ? `${body.slice(0, 300)}…` : body;
}

export const GOOGLE_CREDENTIAL_TYPE = CREDENTIAL_TYPES.GOOGLE_OAUTH2;
