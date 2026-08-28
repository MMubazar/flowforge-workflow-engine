import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import type { AuthenticatedRequest } from '../decorators/current-auth.decorator';
import { TokenService } from '../token.service';

/**
 * Registered globally, so every route requires a session unless it is marked `@Public()`.
 *
 * The token is read from the Authorization header. Cookies are deliberately not accepted:
 * the API is cross-origin from the web app, and an API that authenticates from a cookie is
 * an API with a CSRF surface. The browser sends the Auth.js-signed token explicitly.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    // Non-HTTP contexts (the Socket.IO gateway) are handled by their own guard.
    if (context.getType() !== 'http') return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearer(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException('Sign in to continue');
    }

    const claims = await this.tokens.verify(token);

    request.auth = {
      userId: claims.sub,
      email: claims.email,
      name: claims.name,
      organizationId: claims.orgId,
      organizationName: claims.orgName,
      role: claims.role,
    };

    return true;
  }
}

export function extractBearer(header: string | undefined): string | null {
  if (!header) return null;

  const [scheme, value] = header.split(' ');
  if (!scheme || !value) return null;
  if (scheme.toLowerCase() !== 'bearer') return null;

  return value.trim().length > 0 ? value.trim() : null;
}
