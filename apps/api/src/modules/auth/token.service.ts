import { Injectable, Logger, UnauthorizedException, type OnModuleInit } from '@nestjs/common';
import { jwtClaimsSchema, type JwtClaims, type OrgRole } from '@repo/shared';
import { SignJWT, jwtVerify } from 'jose';
import { AppConfigService } from '../../config/app-config.service';

const ISSUER = 'flowforge';
const AUDIENCE = 'flowforge-api';

/**
 * Session tokens.
 *
 * The browser's tokens are minted by Auth.js in the web app; this service verifies them
 * with the shared `AUTH_SECRET`. That is why Auth.js is configured with a custom
 * `jwt.encode` producing a plain HS256 JWT instead of its default encrypted JWE — an
 * encrypted session cookie cannot be verified by a separate backend.
 *
 * It can also *issue* a token (`POST /auth/token`), which exists for non-browser clients
 * and for tests. Both paths produce the exact same claims, validated by one Zod schema, so
 * there is a single definition of what a session contains.
 */
@Injectable()
export class TokenService implements OnModuleInit {
  private readonly logger = new Logger(TokenService.name);
  private key: Uint8Array | undefined;

  constructor(private readonly config: AppConfigService) {}

  onModuleInit(): void {
    // Fail at boot, not on the first request.
    this.getKey();
    this.logger.log(`Session tokens: HS256, ${this.config.authTokenTtlSeconds}s lifetime`);
  }

  async issue(claims: {
    userId: string;
    email: string;
    name: string;
    orgId: string;
    orgName: string;
    role: OrgRole;
  }): Promise<{ token: string; expiresAt: string }> {
    const ttl = this.config.authTokenTtlSeconds;
    const expiresAt = new Date(Date.now() + ttl * 1_000);

    const token = await new SignJWT({
      email: claims.email,
      name: claims.name,
      orgId: claims.orgId,
      orgName: claims.orgName,
      role: claims.role,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1_000))
      .sign(this.getKey());

    return { token, expiresAt: expiresAt.toISOString() };
  }

  /**
   * Verifies signature, expiry and claim shape. Issuer/audience are *not* required,
   * because Auth.js-minted tokens do not set them — the shared secret plus the claim
   * schema is what authenticates them.
   */
  async verify(token: string): Promise<JwtClaims> {
    let payload: unknown;
    try {
      const result = await jwtVerify(token, this.getKey(), { algorithms: ['HS256'] });
      payload = result.payload;
    } catch (error) {
      throw new UnauthorizedException(
        error instanceof Error && error.name === 'JWTExpired'
          ? 'Your session has expired. Sign in again.'
          : 'Invalid session token',
      );
    }

    const parsed = jwtClaimsSchema.safeParse(payload);
    if (!parsed.success) {
      throw new UnauthorizedException('The session token is missing required claims');
    }

    return parsed.data;
  }

  private getKey(): Uint8Array {
    if (this.key) return this.key;

    const secret = this.config.authSecret;
    if (secret.length < 32) {
      throw new Error(
        'AUTH_SECRET must be at least 32 characters. Generate one with: openssl rand -base64 32',
      );
    }

    this.key = new TextEncoder().encode(secret);
    return this.key;
  }
}
