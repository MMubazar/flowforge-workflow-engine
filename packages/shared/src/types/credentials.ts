/**
 * Credentials are NOT implemented in Phase 1 (AES-256-GCM storage, OAuth2 and
 * token refresh land in Phase 3). These interfaces exist now so node configs and
 * executors can reference credentials by id from day one, and Phase 3 becomes an
 * additive change instead of a rewrite of every node.
 *
 * Invariants that hold from Phase 1 onward:
 *  - a node config stores a `credentialId`, never a secret value;
 *  - decrypted credentials only ever live in memory inside an executor;
 *  - credential values never reach node results, logs, or the frontend.
 */
export interface CredentialAwareConfig {
  credentialId: string | null;
}

/** Opaque bag of secret values, resolved server-side at execution time. */
export type CredentialData = Record<string, string>;

export interface CredentialResolver {
  /**
   * Resolves a credential for use inside a single node execution.
   *
   * `expectedTypes` is how a node states what it can actually use: passing a Google
   * credential to the HTTP node's header auth (or vice versa) fails with a readable
   * message instead of a confusing 401 from a third party. The resolver is also
   * responsible for refreshing an expired OAuth token before returning it.
   *
   * The returned values are live secrets: use them within the call and never persist,
   * log, or return them from a node.
   */
  resolve(credentialId: string, expectedTypes?: readonly string[]): Promise<CredentialData>;
}
