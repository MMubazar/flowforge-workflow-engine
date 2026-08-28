import { SetMetadata } from '@nestjs/common';
import type { Capability } from '@repo/shared';

export const CAPABILITY_KEY = 'flowforge:capability';

/**
 * Declares the capability a route requires, e.g. `@RequireCapability('RUN_WORKFLOW')`.
 *
 * Capabilities (rather than roles) are named at the call site so the required *role* can
 * be changed in one shared table without editing controllers — and so the UI, which reads
 * the same table to disable buttons, can never disagree with the API.
 */
export const RequireCapability = (capability: Capability): MethodDecorator & ClassDecorator =>
  SetMetadata(CAPABILITY_KEY, capability);
