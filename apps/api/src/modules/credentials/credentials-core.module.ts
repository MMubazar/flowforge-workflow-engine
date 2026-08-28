import { Module } from '@nestjs/common';
import { CREDENTIAL_RESOLVER_FACTORY } from '../execution-engine/interfaces/credential-resolver.interface';
import { CredentialEncryptionService } from './credential-encryption.service';
import { CredentialsService } from './credentials.service';
import { DatabaseCredentialResolver } from './database-credential-resolver';
import { GoogleOAuthService } from './google-oauth.service';

/**
 * Credential storage + resolution, with no HTTP surface.
 *
 * The engine imports this (it needs the resolver) and so does the worker; only the API
 * additionally loads CredentialsModule, which adds the controller and the OAuth routes.
 * Splitting it this way keeps the worker free of any endpoint that could return a
 * credential.
 */
@Module({
  providers: [
    CredentialEncryptionService,
    CredentialsService,
    GoogleOAuthService,
    DatabaseCredentialResolver,
    { provide: CREDENTIAL_RESOLVER_FACTORY, useExisting: DatabaseCredentialResolver },
  ],
  exports: [
    CREDENTIAL_RESOLVER_FACTORY,
    CredentialsService,
    GoogleOAuthService,
    CredentialEncryptionService,
  ],
})
export class CredentialsCoreModule {}
