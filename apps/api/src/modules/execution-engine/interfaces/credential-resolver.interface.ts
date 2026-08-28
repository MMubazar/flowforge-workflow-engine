import type { CredentialResolver } from '@repo/shared';

/**
 * DI token for the credential resolver *factory*.
 *
 * The engine depends on the `CredentialResolver` interface from @repo/shared, never on an
 * implementation: Phase 1/2 bound a version that always refused, Phase 3 bound the
 * database-backed one, and Phase 4 made it tenant-scoped — without a single executor
 * changing.
 *
 * Why a factory: a resolver must be bound to one organization. Handing executors a
 * pre-scoped resolver makes reaching another tenant's credential structurally impossible
 * rather than a filter someone has to remember.
 */
export const CREDENTIAL_RESOLVER_FACTORY = 'CREDENTIAL_RESOLVER_FACTORY';

export interface CredentialResolverFactory {
  forOrganization(organizationId: string): CredentialResolver;
}

export type { CredentialResolver };
