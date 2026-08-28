import {
  ForbiddenException,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CAPABILITIES, ORG_ROLE_LABELS, can, type Capability } from '@repo/shared';
import { CAPABILITY_KEY } from '../decorators/roles.decorator';
import type { AuthenticatedRequest } from '../decorators/current-auth.decorator';

/**
 * Enforces `@RequireCapability(...)`.
 *
 * Runs after JwtAuthGuard, so `request.auth` is present. A route with no declared
 * capability is readable by any member — which is why write routes must declare one, and
 * why the capability table lives in @repo/shared where the UI reads it too.
 */
@Injectable()
export class CapabilityGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const capability = this.reflector.getAllAndOverride<Capability>(CAPABILITY_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!capability) return true;
    if (context.getType() !== 'http') return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const auth = request.auth;
    if (!auth) return true; // public route: nothing to authorize

    if (!can(auth.role, capability)) {
      throw new ForbiddenException(
        `Your role (${ORG_ROLE_LABELS[auth.role]}) cannot do this. ` +
          `It requires ${ORG_ROLE_LABELS[CAPABILITIES[capability]]} or higher.`,
      );
    }

    return true;
  }
}
