import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { OrgRole } from '@repo/shared';
import type { Request } from 'express';

/** The authenticated caller, attached by JwtAuthGuard. */
export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  organizationId: string;
  organizationName: string;
  role: OrgRole;
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
}

/**
 * `@CurrentAuth() auth: AuthContext` in a controller.
 *
 * Every scoped service takes the organizationId as an argument rather than reading an
 * ambient "current user": that is what lets the worker call the same services with a
 * context that came from a job payload instead of an HTTP request.
 */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.auth) {
      // Unreachable behind the guard; a loud failure beats a silent undefined scope.
      throw new Error('CurrentAuth used on a route that is not authenticated');
    }
    return request.auth;
  },
);
