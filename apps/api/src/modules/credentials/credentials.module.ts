import { Module } from '@nestjs/common';
import { CredentialsCoreModule } from './credentials-core.module';
import { CredentialsController } from './credentials.controller';

/** API-process only: adds the HTTP surface on top of CredentialsCoreModule. */
@Module({
  imports: [CredentialsCoreModule],
  controllers: [CredentialsController],
})
export class CredentialsModule {}
