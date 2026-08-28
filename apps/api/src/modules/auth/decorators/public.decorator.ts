import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'flowforge:isPublic';

/**
 * Marks a route as reachable without a session.
 *
 * The auth guard is registered globally, so authentication is the default and *not*
 * requiring it is the explicit, greppable exception — the safe direction for a mistake.
 * Only three kinds of route qualify: sign-in/sign-up, health, and the public webhooks.
 */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(IS_PUBLIC_KEY, true);
