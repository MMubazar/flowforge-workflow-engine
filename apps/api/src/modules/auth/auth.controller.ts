import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  loginSchema,
  registerSchema,
  type AuthSessionDto,
  type LoginInput,
  type RegisterInput,
} from '@repo/shared';
import { zodBody } from '../../common/pipes/zod-validation.pipe';
import { AuthService } from './auth.service';
import { CurrentAuth, type AuthContext } from './decorators/current-auth.decorator';
import { Public } from './decorators/public.decorator';
import { TokenService } from './token.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
  ) {}

  @Public()
  @Post('register')
  async register(
    @Body(zodBody(registerSchema)) body: RegisterInput,
  ): Promise<AuthSessionDto> {
    return this.auth.register(body);
  }

  /**
   * Credential verification for the web app's Auth.js provider. Returns claims, not a
   * token: Auth.js mints the session so the cookie stays under its control.
   */
  @Public()
  @Post('login')
  // Nest answers POST with 201 by default. Signing in creates nothing, so 200 is the
  // honest status — and an API that claims to have created something has not.
  @HttpCode(HttpStatus.OK)
  async login(@Body(zodBody(loginSchema)) body: LoginInput): Promise<AuthSessionDto> {
    return this.auth.login(body);
  }

  /**
   * Issues a signed token directly. For non-browser clients (scripts, tests, a future
   * CLI) — the browser never needs this, because Auth.js already holds a session.
   */
  @Public()
  @Post('token')
  async token(
    @Body(zodBody(loginSchema)) body: LoginInput,
  ): Promise<{ token: string; expiresAt: string; session: AuthSessionDto }> {
    const session = await this.auth.login(body);
    const { token, expiresAt } = await this.tokens.issue({
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
      orgId: session.organization.id,
      orgName: session.organization.name,
      role: session.role,
    });

    return { token, expiresAt, session };
  }

  /** Re-reads the session, so a role change or rename lands without re-signing in. */
  @Get('me')
  async me(@CurrentAuth() auth: AuthContext): Promise<AuthSessionDto> {
    return this.auth.currentSession(auth.userId, auth.organizationId);
  }
}
